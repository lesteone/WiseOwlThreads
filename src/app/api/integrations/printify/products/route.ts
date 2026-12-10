import { z } from "zod";
import { handle } from "@/lib/api";
import { getRepository } from "@/lib/db";
import { PrintifyApiError } from "@/lib/integrations/printify";
import { UserFacingError } from "@/lib/services/designs";
import { createPrintifyDraft } from "@/lib/services/printify";
import { getWorkflowForDesign } from "@/lib/services/workflow";
import { PRODUCT_TYPES } from "@/lib/types";

export const maxDuration = 60;

const Body = z.object({ workflowId: z.string().min(1).optional(), designId: z.string().min(1).optional(), productType: z.enum(PRODUCT_TYPES.map((p) => p.id) as [string, ...string[]]), useListingPrice: z.boolean().optional() });

/** Creates an UNPUBLISHED Printify product for an approved design + reviewed listing. */
export const POST = handle(async (req: Request) => {
  const repo = await getRepository();
  const { workflowId: wfId, designId, productType, useListingPrice } = Body.parse(await req.json());
  const workflowId = wfId ?? (designId ? (await getWorkflowForDesign(repo, designId))?.id : undefined);
  if (!workflowId) throw new UserFacingError("Approve the design first.");
  try {
    return await createPrintifyDraft(repo, workflowId, productType as (typeof PRODUCT_TYPES)[number]["id"], !!useListingPrice);
  } catch (e) {
    if (e instanceof PrintifyApiError) throw new UserFacingError(e.message, e.status === 429 ? 429 : 502);
    throw e;
  }
});
