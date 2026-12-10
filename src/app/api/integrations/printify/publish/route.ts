import { z } from "zod";
import { handle } from "@/lib/api";
import { getRepository } from "@/lib/db";
import { PrintifyApiError } from "@/lib/integrations/printify";
import { UserFacingError } from "@/lib/services/designs";
import { publishPrintifyDraft, syncPrintifyStatus } from "@/lib/services/printify";

export const maxDuration = 60;

/** Publishes to Etsy via Printify. `confirm: true` is mandatory — sent only from the confirmation dialog. */
const Body = z.object({ workflowId: z.string().min(1), confirm: z.literal(true) });
const CheckBody = z.object({ workflowId: z.string().min(1), check: z.literal(true) });

export const POST = handle(async (req: Request) => {
  const repo = await getRepository();
  const raw = await req.json();
  // Read-only status check: { workflowId, check: true }
  const check = CheckBody.safeParse(raw);
  if (check.success) {
    try {
      return await syncPrintifyStatus(repo, check.data.workflowId);
    } catch (e) {
      if (e instanceof PrintifyApiError) throw new UserFacingError(e.message, e.status === 429 ? 429 : 502);
      throw e;
    }
  }
  const parsed = Body.safeParse(raw);
  if (!parsed.success) throw new UserFacingError("Publishing requires explicit confirmation.");
  try {
    return await publishPrintifyDraft(repo, parsed.data.workflowId, parsed.data.confirm);
  } catch (e) {
    if (e instanceof PrintifyApiError) throw new UserFacingError(e.message, e.status === 429 ? 429 : 502);
    throw e;
  }
});
