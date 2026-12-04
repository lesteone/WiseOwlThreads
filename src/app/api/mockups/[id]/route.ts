import { handle } from "@/lib/api";
import { getRepository } from "@/lib/db";

export const DELETE = handle(async (_req: Request, { params }: { params: Promise<{ id: string }> }) => ({
  ok: await (await getRepository()).mockups.remove((await params).id),
}));
