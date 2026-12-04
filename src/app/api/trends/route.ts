import { z } from "zod";
import { describeAIError, getAIProvider } from "@/lib/ai";
import { handle } from "@/lib/api";
import { getRepository } from "@/lib/db";
import { UserFacingError } from "@/lib/services/designs";
import { nowISO, uid } from "@/lib/utils";

export const GET = handle(async () => (await getRepository()).trends.list());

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
  return repo.trends.insertMany(drafts.map((d) => ({ ...d, id: uid("trd"), saved: false, createdAt: nowISO() })));
});
