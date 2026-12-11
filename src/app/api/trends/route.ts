import { z } from "zod";
import { describeAIError, getAIProvider } from "@/lib/ai";
import { handle } from "@/lib/api";
import { isEtsyMarketEnabled } from "@/lib/config";
import { fetchEtsyMarketData } from "@/lib/integrations/etsy-market";
import { getRepository } from "@/lib/db";
import { UserFacingError } from "@/lib/services/designs";
import { nowISO, uid } from "@/lib/utils";

export const maxDuration = 300;

/** Stop starting Etsy research after this long, so the request always finishes; the rest can use "Etsy data" later. */
const RESEARCH_BUDGET_MS = 45_000;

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
  const started = Date.now();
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
  // Attach live Etsy competition/price data right away, two ideas at a time, within a time
  // budget. A failure or a skipped idea never loses it; it can be researched later with "Etsy data".
  const out = [...created];
  let next = 0;
  const worker = async () => {
    while (next < created.length && Date.now() - started < RESEARCH_BUDGET_MS) {
      const i = next++;
      const t = created[i];
      try {
        const market = await fetchEtsyMarketData(t.keywords);
        out[i] = (await repo.trends.update(t.id, { market, competition: market.competition })) ?? t;
      } catch (e) {
        console.error("[trends] Etsy market data failed:", e instanceof Error ? e.message : e);
      }
    }
  };
  await Promise.all([worker(), worker()]);
  return out;
});
