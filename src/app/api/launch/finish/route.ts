import { z } from "zod";
import { handle } from "@/lib/api";
import { getRepository } from "@/lib/db";
import { PrintifyApiError } from "@/lib/integrations/printify";
import { UserFacingError } from "@/lib/services/designs";
import { finishWorkflow } from "@/lib/services/launch";

export const maxDuration = 300;

/**
 * Completes every remaining step for one design. Publishing to Etsy happens only
 * with `publish: true` AND `confirm: true`, sent from the "Finish & publish all"
 * confirmation dialog.
 */
const Body = z.object({ workflowId: z.string().min(1), publish: z.boolean().default(false), confirm: z.boolean().optional() });

export const POST = handle(async (req: Request) => {
  const { workflowId, publish, confirm } = Body.parse(await req.json());
  if (publish && confirm !== true) throw new UserFacingError("Publishing requires explicit confirmation.");
  try {
    return await finishWorkflow(await getRepository(), workflowId, publish);
  } catch (e) {
    if (e instanceof PrintifyApiError) throw new UserFacingError(e.message, e.status === 429 ? 429 : 502);
    throw e;
  }
});
