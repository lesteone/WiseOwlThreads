import "server-only";
import { cleanDesignName } from "../names";
import type { Repository } from "../db";
import { artworkShape, isApparelType, productInfo, type Design, type Listing, type PrintPlacement, type ProductType } from "../types";
import { copyDesignForProduct, generateDesigns, updateDesign, UserFacingError } from "./designs";
import { generateListing } from "./listings";

/** Placement for a design moved to another product: apparel keeps the source's choice, other items use their natural placement. */
function placementFor(src: Design, productType: ProductType): PrintPlacement {
  if (isApparelType(productType)) return isApparelType(src.brief.productType) ? src.brief.placement : "front-center";
  return productInfo(productType).placement;
}

/**
 * Makes `productType` from an existing design: the same artwork when the product
 * takes the same shape (tall/wide/square), otherwise new artwork from the same
 * brief in the right shape. The new design is approved and gets its own listing
 * copy, so Product Launch can create and publish it like any other. Idempotent:
 * returns the existing one if this product was already made from the design.
 */
export async function makeProductFromDesign(repo: Repository, sourceId: string, productType: ProductType): Promise<{ design: Design; listing: Listing | null; mode: "copied" | "new-artwork" | "existing" }> {
  const src = await repo.designs.get(sourceId);
  if (!src) throw new UserFacingError("Design not found", 404);
  if (src.brief.productType === productType) throw new UserFacingError(`This design is already a ${productInfo(productType).label.toLowerCase()}.`);
  const rootId = src.brief.derivedFrom ?? src.id;
  const designs = await repo.designs.list();
  const existing = designs.find((d) => d.brief.productType === productType && (d.brief.derivedFrom === rootId || d.id === rootId) && d.status !== "archived" && d.status !== "rejected");
  const listings = await repo.listings.list();
  if (existing) return { design: existing, listing: listings.find((l) => l.designId === existing.id) ?? null, mode: "existing" };

  const placement = placementFor(src, productType);
  const base = cleanDesignName(src.name);
  let design: Design;
  let mode: "copied" | "new-artwork";
  // Your own uploads are always re-used as they are: never replaced by new AI artwork.
  if (artworkShape(productType) === artworkShape(src.brief.productType) || src.tags.includes("upload")) {
    if (src.status !== "approved") await updateDesign(repo, src.id, { status: "approved" });
    design = (await copyDesignForProduct(repo, src.id, productType, placement))!;
    await repo.designs.update(design.id, { brief: { ...design.brief, derivedFrom: rootId } });
    design = { ...design, brief: { ...design.brief, derivedFrom: rootId } };
    mode = "copied";
  } else {
    const { designs: made } = await generateDesigns(repo, { brief: { ...src.brief, productType, placement, derivedFrom: rootId }, count: 1, name: base });
    design = (await updateDesign(repo, made[0].id, { status: "approved" })) ?? made[0];
    mode = "new-artwork";
  }
  const listing = await generateListing(repo, design.id);
  return { design, listing, mode };
}
