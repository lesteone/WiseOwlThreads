import { z } from "zod";
import { handle } from "@/lib/api";
import { getRepository } from "@/lib/db";
import { makeProductFromDesign } from "@/lib/services/product-spinoff";
import { PRODUCT_TYPES } from "@/lib/types";

export const maxDuration = 300; // may generate new artwork

type Ctx = { params: Promise<{ id: string }> };
const productIds = PRODUCT_TYPES.map((p) => p.id) as [string, ...string[]];

/** Makes another product (tote, desk mat…) from this design, with its own listing copy. Nothing is published. */
export const POST = handle(async (req: Request, { params }: Ctx) => {
  const { id } = await params;
  const { productType } = z.object({ productType: z.enum(productIds) }).parse(await req.json());
  const repo = await getRepository();
  const r = await makeProductFromDesign(repo, id, productType as (typeof PRODUCT_TYPES)[number]["id"]);
  const settings = await repo.settings.get();
  return { ...r, hasTemplate: !!settings.printify?.templates?.[r.design.brief.productType] };
});
