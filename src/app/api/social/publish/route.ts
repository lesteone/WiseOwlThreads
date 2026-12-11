import { z } from "zod";
import { handle } from "@/lib/api";
import { getRepository } from "@/lib/db";
import { PinterestApiError } from "@/lib/integrations/pinterest";
import { UserFacingError } from "@/lib/services/designs";
import { publishPins } from "@/lib/services/social";

export const maxDuration = 300;

const Body = z.object({ ids: z.array(z.string().max(64)).min(1).max(50), confirm: z.literal(true) });

/** Creates pins on Pinterest for approved posts. Requires an explicit confirmation from the user. */
export const POST = handle(async (req: Request) => {
  const { ids } = Body.parse(await req.json());
  try {
    return { results: await publishPins(await getRepository(), ids) };
  } catch (e) {
    // Pinterest 401/403 must not look like a MerchFlow sign-out.
    if (e instanceof PinterestApiError) throw new UserFacingError(e.message, e.status === 401 || e.status === 403 ? 409 : 502);
    throw e;
  }
});
