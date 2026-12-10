import { z } from "zod";
import { handle } from "@/lib/api";
import { getRepository } from "@/lib/db";
import { generateDesigns } from "@/lib/services/designs";
import { BriefSchema } from "@/lib/validation";

export const maxDuration = 300; // high-quality image generation can take a couple of minutes (Vercel)

const Body = z.object({
  brief: BriefSchema,
  count: z.number().int().min(1).max(6).default(4),
  refinement: z.string().max(500).optional(),
  projectId: z.string().nullish(),
  trendId: z.string().nullish(),
  name: z.string().max(80).optional(),
});

export const POST = handle(async (req: Request) => {
  const body = Body.parse(await req.json());
  return generateDesigns(await getRepository(), body);
});
