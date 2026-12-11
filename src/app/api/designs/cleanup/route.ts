import { z } from "zod";
import { handle } from "@/lib/api";
import { getRepository } from "@/lib/db";
import { cleanupDesigns } from "@/lib/services/launch";

export const maxDuration = 300;

const Body = z.object({
  ids: z.array(z.string()).min(1).max(100),
  mode: z.enum(["designs", "listings"]),
  deletePrintify: z.boolean().default(false),
  confirm: z.literal(true),
});

export const POST = handle(async (req: Request) => {
  const b = Body.parse(await req.json());
  return cleanupDesigns(await getRepository(), b.ids, b.mode, b.deletePrintify);
});
