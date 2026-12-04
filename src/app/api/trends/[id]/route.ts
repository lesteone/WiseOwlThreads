import { z } from "zod";
import { handle } from "@/lib/api";
import { getRepository } from "@/lib/db";

type Ctx = { params: Promise<{ id: string }> };

export const PATCH = handle(async (req: Request, { params }: Ctx) => {
  const { id } = await params;
  const patch = z.object({ saved: z.boolean() }).parse(await req.json());
  return (await getRepository()).trends.update(id, patch);
});

export const DELETE = handle(async (_req: Request, { params }: Ctx) => {
  const { id } = await params;
  return { ok: await (await getRepository()).trends.remove(id) };
});
