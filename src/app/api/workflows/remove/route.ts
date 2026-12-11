import { z } from "zod";
import { handle } from "@/lib/api";
import { getRepository } from "@/lib/db";
import { removeFromLaunch } from "@/lib/services/launch";

export const maxDuration = 300;

const Body = z.object({ ids: z.array(z.string()).min(1).max(300), deletePrintify: z.boolean().default(false), confirm: z.literal(true) });

export const POST = handle(async (req: Request) => {
  const b = Body.parse(await req.json());
  return removeFromLaunch(await getRepository(), b.ids, b.deletePrintify);
});
