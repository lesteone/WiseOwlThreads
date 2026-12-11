import "server-only";
import { describeAIError, getAIProvider } from "../ai";
import type { Repository } from "../db";
import type { Design, Listing } from "../types";
import { nowISO, uid } from "../utils";
import { UserFacingError } from "./designs";
import { ensureDescribed } from "./uploads";
import { cleanDesignName, stripOtherProducts } from "../names";
import { completeStep, getWorkflowForDesign, resetStep } from "./workflow";

export async function generateListing(repo: Repository, designId: string, templateId?: string, replaceListingId?: string): Promise<Listing> {
  const found = await repo.designs.get(designId);
  if (!found) throw new UserFacingError("Design not found", 404);
  let design = await ensureDescribed(repo, found);
  const tidy = cleanDesignName(design.name);
  if (tidy !== design.name) design = (await repo.designs.update(design.id, { name: tidy, updatedAt: nowISO() })) ?? { ...design, name: tidy };
  const settings = await repo.settings.get();
  const template = settings.templates.find((t) => t.id === (templateId || settings.defaultTemplateId)) ?? settings.templates[0];
  let draft;
  try {
    draft = await getAIProvider().generateListing(design, template, settings);
  } catch (e) {
    throw new UserFacingError(describeAIError(e), 502);
  }
  const now = nowISO();
  draft = { ...draft, etsyTitle: stripOtherProducts(draft.etsyTitle, design.brief.productType), shopifyTitle: stripOtherProducts(draft.shopifyTitle, design.brief.productType) };
  const listing = await repo.listings.insert({ ...draft, id: uid("lst"), designId, templateId: template.id, status: "draft", createdAt: now, updatedAt: now });
  if (design.status === "draft") await repo.designs.update(designId, { status: "saved", updatedAt: now });
  await completeStep(repo, designId, "listing_generated", { listingId: listing.id });
  if (replaceListingId && replaceListingId !== listing.id) {
    const old = await repo.listings.get(replaceListingId);
    if (old?.designId === designId) {
      await repo.listings.remove(old.id);
      await resetStep(repo, designId, "listing_reviewed");
    }
  }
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

/**
 * Moves a design that isn't in Printify yet to another product (e.g. it was
 * added as a tumbler by mistake): updates its brief and rewrites its listing
 * copy for the new product (the old listing is removed once the new one exists).
 */
export async function retargetDesign(repo: Repository, designId: string, productType: Design["brief"]["productType"], placement: Design["brief"]["placement"]) {
  const design = await repo.designs.get(designId);
  if (!design) throw new UserFacingError("Design not found", 404);
  const wf = await getWorkflowForDesign(repo, designId);
  if (wf?.steps.some((s) => s.ref)) throw new UserFacingError(`"${design.name}" is already in Printify. Use "Make this design on other products" instead.`, 409);
  const now = nowISO();
  const brief = { ...design.brief, productType, placement };
  const updated = (await repo.designs.update(designId, { brief, updatedAt: now }))!;
  const project = await repo.projects.get(design.projectId);
  if (project) await repo.projects.update(project.id, { brief: { ...project.brief, productType, placement }, updatedAt: now });
  const old = (await repo.listings.list()).filter((l) => l.designId === designId);
  let listing: Listing | null = null;
  if (old.length) {
    listing = await generateListing(repo, designId, old[0].templateId);
    for (const l of old) await repo.listings.remove(l.id);
    await resetStep(repo, designId, "listing_reviewed");
  }
  return { design: updated, listing };
}
