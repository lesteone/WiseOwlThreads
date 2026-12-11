import { z } from "zod";
import { handle } from "@/lib/api";
import { getRepository } from "@/lib/db";
import { EtsyApiError } from "@/lib/integrations/etsy-market";
import { deactivateShopListings, organizeIntoSections, replaceListingPhotos } from "@/lib/services/etsy-shop";
import { UserFacingError } from "@/lib/services/designs";

export const maxDuration = 300;

const Deactivate = z.object({ action: z.literal("deactivate"), listingIds: z.array(z.number().int().positive()).min(1).max(100), deletePrintify: z.boolean().optional(), confirm: z.literal(true) });
const Organize = z.object({ action: z.literal("organize"), plan: z.array(z.object({ listingId: z.number().int().positive(), section: z.string().trim().min(1).max(24) })).min(1).max(300), confirm: z.literal(true) });
const Photos = z.object({ action: z.literal("photos"), listingIds: z.array(z.number().int().positive()).min(1).max(25), confirm: z.literal(true) });
const Body = z.discriminatedUnion("action", [Deactivate, Organize, Photos]);

/** Changes listings on Etsy. Every action requires an explicit confirm from the UI. */
export const POST = handle(async (req: Request) => {
  const body = Body.parse(await req.json());
  const repo = await getRepository();
  try {
    if (body.action === "organize") return await organizeIntoSections(repo, body.plan);
    if (body.action === "photos") return { results: await replaceListingPhotos(repo, body.listingIds) };
    return { results: await deactivateShopListings(repo, body.listingIds, !!body.deletePrintify) };
  } catch (e) {
    if (e instanceof EtsyApiError) throw new UserFacingError(e.message, e.status === 401 || e.status === 403 ? 409 : 502);
    throw e;
  }
});
