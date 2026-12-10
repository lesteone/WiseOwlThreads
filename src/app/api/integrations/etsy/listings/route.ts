import { z } from "zod";
import { handle } from "@/lib/api";
import { getRepository } from "@/lib/db";
import { EtsyApiError } from "@/lib/integrations/etsy-market";
import { deactivateShopListings } from "@/lib/services/etsy-shop";
import { UserFacingError } from "@/lib/services/designs";

export const maxDuration = 60;

const Body = z.object({ action: z.literal("deactivate"), listingIds: z.array(z.number().int().positive()).min(1).max(50), confirm: z.literal(true) });

/** Deactivates chosen listings on Etsy. Requires an explicit confirm from the UI. */
export const POST = handle(async (req: Request) => {
  const { listingIds } = Body.parse(await req.json());
  try {
    const results = await deactivateShopListings(await getRepository(), listingIds);
    return { results };
  } catch (e) {
    if (e instanceof EtsyApiError) throw new UserFacingError(e.message, e.status === 401 || e.status === 403 ? 409 : 502);
    throw e;
  }
});
