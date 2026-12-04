import "server-only";
import { describeAIError, getAIProvider } from "../ai";
import type { Repository } from "../db";
import type { Listing } from "../types";
import { nowISO, uid } from "../utils";
import { UserFacingError } from "./designs";
import { completeStep, resetStep } from "./workflow";

export async function generateListing(repo: Repository, designId: string, templateId?: string): Promise<Listing> {
  const design = await repo.designs.get(designId);
  if (!design) throw new UserFacingError("Design not found", 404);
  const settings = await repo.settings.get();
  const template = settings.templates.find((t) => t.id === (templateId || settings.defaultTemplateId)) ?? settings.templates[0];
  let draft;
  try {
    draft = await getAIProvider().generateListing(design, template, settings);
  } catch (e) {
    throw new UserFacingError(describeAIError(e), 502);
  }
  const now = nowISO();
  const listing = await repo.listings.insert({ ...draft, id: uid("lst"), designId, templateId: template.id, status: "draft", createdAt: now, updatedAt: now });
  if (design.status === "draft") await repo.designs.update(designId, { status: "saved", updatedAt: now });
  await completeStep(repo, designId, "listing_generated", { listingId: listing.id });
  return listing;
}

export async function saveListing(repo: Repository, id: string, patch: Partial<Listing>) {
  const existing = await repo.listings.get(id);
  if (!existing) throw new UserFacingError("Listing not found", 404);
  const { id: _i, designId: _d, createdAt: _c, ...editable } = patch;
  if (editable.etsyTags) editable.etsyTags = editable.etsyTags.map((t) => t.trim().slice(0, 20)).filter(Boolean).slice(0, 13);
  if (editable.etsyTitle) editable.etsyTitle = editable.etsyTitle.slice(0, 140);
  const updated = await repo.listings.update(id, { ...editable, updatedAt: nowISO() });
  if (editable.status === "reviewed" || editable.status === "ready") await completeStep(repo, existing.designId, "listing_reviewed", { listingId: id });
  if (editable.status === "draft") await resetStep(repo, existing.designId, "listing_reviewed");
  return updated;
}
