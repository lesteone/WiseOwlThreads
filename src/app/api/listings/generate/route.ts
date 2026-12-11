import { z } from "zod";
import { handle } from "@/lib/api";
import { getRepository } from "@/lib/db";
import { generateListing } from "@/lib/services/listings";

export const maxDuration = 120;

export const POST = handle(async (req: Request) => {
  const { designId, templateId, replaceListingId } = z.object({ designId: z.string(), templateId: z.string().optional(), replaceListingId: z.string().optional() }).parse(await req.json());
  return generateListing(await getRepository(), designId, templateId, replaceListingId);
});
