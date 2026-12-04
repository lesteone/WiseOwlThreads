import { z } from "zod";
import { handle } from "@/lib/api";
import { getRepository } from "@/lib/db";
import { deleteDesign, updateDesign, UserFacingError } from "@/lib/services/designs";

type Ctx = { params: Promise<{ id: string }> };

export const GET = handle(async (_req: Request, { params }: Ctx) => {
  const design = await (await getRepository()).designs.get((await params).id);
  if (!design) throw new UserFacingError("Design not found", 404);
  return design;
});

const Patch = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  status: z.enum(["draft", "saved", "approved", "rejected", "archived"]).optional(),
  tags: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
});

export const PATCH = handle(async (req: Request, { params }: Ctx) =>
  updateDesign(await getRepository(), (await params).id, Patch.parse(await req.json())),
);

export const DELETE = handle(async (_req: Request, { params }: Ctx) => ({ ok: await deleteDesign(await getRepository(), (await params).id) }));
