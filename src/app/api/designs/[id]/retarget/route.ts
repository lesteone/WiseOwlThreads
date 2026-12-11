import { z } from "zod";
import { handle } from "@/lib/api";
import { getRepository } from "@/lib/db";
import { retargetDesign } from "@/lib/services/listings";
import { PRINT_PLACEMENTS, PRODUCT_TYPES, type PrintPlacement, type ProductType } from "@/lib/types";

export const maxDuration = 120;

const Body = z.object({
  productType: z.enum(PRODUCT_TYPES.map((p) => p.id) as [string, ...string[]]),
  placement: z.enum(PRINT_PLACEMENTS.map((p) => p.id) as [string, ...string[]]),
});

export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const b = Body.parse(await req.json());
  return retargetDesign(await getRepository(), id, b.productType as ProductType, b.placement as PrintPlacement);
});
