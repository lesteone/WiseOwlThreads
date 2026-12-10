import { z } from "zod";
import { handle } from "@/lib/api";
import { getRepository } from "@/lib/db";
import { copyDesignForProduct } from "@/lib/services/designs";
import { PRINT_PLACEMENTS, PRODUCT_TYPES, type PrintPlacement, type ProductType } from "@/lib/types";

const Body = z.object({
  productType: z.enum(PRODUCT_TYPES.map((p) => p.id) as [ProductType, ...ProductType[]]),
  placement: z.enum(PRINT_PLACEMENTS.map((p) => p.id) as [PrintPlacement, ...PrintPlacement[]]).optional(),
});

/** Re-uses an approved design's artwork on another product type (new approved design record). */
export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const { productType, placement } = Body.parse(await req.json());
  return copyDesignForProduct(await getRepository(), id, productType, placement);
});
