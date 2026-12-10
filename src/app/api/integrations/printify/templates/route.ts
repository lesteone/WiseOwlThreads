import { z } from "zod";
import { handle } from "@/lib/api";
import { isPrintifyEnabled } from "@/lib/config";
import { getRepository } from "@/lib/db";
import { PrintifyApiError } from "@/lib/integrations/printify";
import { UserFacingError } from "@/lib/services/designs";
import { createTemplateFromCatalog } from "@/lib/services/printify-catalog";
import { PRODUCT_TYPES, type ProductType } from "@/lib/types";

export const maxDuration = 60;

const Body = z.object({
  productType: z.enum(PRODUCT_TYPES.map((p) => p.id) as [ProductType, ...ProductType[]]),
  blueprintId: z.number().int().positive(),
  providerId: z.number().int().positive(),
  colors: z.array(z.string()).max(100).optional(),
  markup: z.number().min(1.1).max(5).default(2),
});

/** Creates an UNPUBLISHED template product in Printify from a catalog blank and selects it for the product type. */
export const POST = handle(async (req: Request) => {
  if (!isPrintifyEnabled()) throw new UserFacingError("Printify isn't connected.");
  const body = Body.parse(await req.json());
  try {
    return await createTemplateFromCatalog(await getRepository(), body);
  } catch (e) {
    if (e instanceof PrintifyApiError) throw new UserFacingError(e.message, e.status === 429 ? 429 : 502);
    throw e;
  }
});
