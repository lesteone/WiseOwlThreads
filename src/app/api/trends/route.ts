import { z } from "zod";
import { describeAIError, getAIProvider } from "@/lib/ai";
import { handle } from "@/lib/api";
import { isEtsyMarketEnabled } from "@/lib/config";
import { fetchEtsyMarketData } from "@/lib/integrations/etsy-market";
import { getRepository } from "@/lib/db";
import { UserFacingError } from "@/lib/services/designs";
import { nowISO, uid } from "@/lib/utils";

export const maxDuration = 60;

export const GET = handle(async () => (await getRepository()).trends.list());

/** Bulk delete: `?source=simulated` removes the built-in sample ideas (saved ones are kept). */
export const DELETE = handle(async (req: Request) => {
  const source = new URL(req.url).searchParams.get("source");
  if (source !== "simulated") throw new UserFacingError("Only sample ideas can be removed in bulk.");
  const repo = await getRepository();
  const samples = (await repo.trends.list()).filter((t) => t.source === "simulated" && !t.saved);
  for (const t of samples) await repo.trends.remove(t.id);
  return { removed: samples.length };
});

const GenerateSchema = z.object({
  niche: z.string().optional(),
  season: z.string().optional(),
  aesthetic: z.string().optional(),
  audience: z.string().optional(),
  count: z.number().int().min(1).max(8).default(4),
});

/** Generate additional ideas (simulated or AI-brainstormed — never "verified"). */
export const POST = handle(async (req: Request) => {
  const repo = await getRepository();
  const filters = GenerateSchema.parse(await req.json().catch(() => ({})));
  let drafts;
  try {
    drafts = await getAIProvider().generateTrends(filters);
  } catch (e) {
    throw new UserFacingError(describeAIError(e), 502);
  }
  const created = await repo.trends.insertMany(drafts.map((d) => ({ ...d, id: uid("trd"), saved: false, createdAt: nowISO() })));
  if (!isEtsyMarketEnabled()) return created;
  // Attach live Etsy competition/price data right away (sequential: gentle on rate limits).
  // A failure here never loses the ideas; they can be researched later with "Etsy data".
  const out = [];
  for (const t of created) {
    try {
      const market = await fetchEtsyMarketData(t.keywords);
      out.push((await repo.trends.update(t.id, { market, competition: market.competition })) ?? t);
    } catch (e) {
      console.error("[trends] Etsy market data failed:", e instanceof Error ? e.message : e);
      out.push(t);
    }
  }
  return out;
});
