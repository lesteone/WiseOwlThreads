import { z } from "zod";
import { handle } from "@/lib/api";
import { getRepository } from "@/lib/db";
import { applyCleanup, scanCleanup } from "@/lib/services/cleanup";

export const maxDuration = 300;

const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("scan"), keepDays: z.number().int().min(0).max(90).default(3) }),
  z.object({
    action: z.literal("apply"),
    confirm: z.literal(true),
    keepDays: z.number().int().min(0).max(90).default(3),
    printifyIds: z.array(z.string()).max(60).default([]),
    designIds: z.array(z.string()).max(60).default([]),
    orphans: z.object({ listings: z.array(z.string()).max(500), mockups: z.array(z.string()).max(500), workflows: z.array(z.string()).max(500) }).optional(),
  }),
]);

/** scan: lists what's no longer needed (changes nothing). apply: deletes the ticked items after re-checking each. */
export const POST = handle(async (req: Request) => {
  const b = Body.parse(await req.json());
  const repo = await getRepository();
  return b.action === "scan" ? scanCleanup(repo, b.keepDays) : applyCleanup(repo, b);
});
