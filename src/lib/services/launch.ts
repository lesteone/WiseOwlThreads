import "server-only";
import { isPrintifyEnabled } from "../config";
import type { Repository } from "../db";
import { productInfo, type LaunchWorkflow, type WorkflowStepKey } from "../types";
import { updateDesign, UserFacingError } from "./designs";
import { generateListing, saveListing } from "./listings";
import { createPrintifyDraft, publishPrintifyDraft, syncPrintifyStatus, type PrintifyPublishState } from "./printify";

export type FinishResult = { workflow: LaunchWorkflow; state: PrintifyPublishState | "draft_ready"; did: string[] };

const done = (wf: LaunchWorkflow, k: WorkflowStepKey) => wf.steps.find((s) => s.key === k)?.status === "complete";

/**
 * Takes one design through every remaining launch step in order: approve the
 * design, write its listing if missing, mark the listing reviewed, create the
 * Printify product from the template for the design's product type, and (only
 * when `publish` is set, which the route allows only with an explicit
 * confirmation) publish it to Etsy. Steps already done are skipped, so it's
 * safe to run again after a failure.
 */
export async function finishWorkflow(repo: Repository, workflowId: string, publish: boolean): Promise<FinishResult> {
  if (!isPrintifyEnabled()) throw new UserFacingError("Printify isn't connected.");
  const did: string[] = [];
  const reload = async () => {
    const wf = await repo.workflows.get(workflowId);
    if (!wf) throw new UserFacingError("Workflow not found", 404);
    return wf;
  };
  let wf = await reload();
  const design = await repo.designs.get(wf.designId);
  if (!design) throw new UserFacingError("Design not found", 404);

  if (!done(wf, "design_approved") || design.status !== "approved") {
    await updateDesign(repo, design.id, { status: "approved" });
    did.push("approved design");
  }

  let listing = (wf.listingId ? await repo.listings.get(wf.listingId) : null) ?? (await repo.listings.list()).find((l) => l.designId === design.id) ?? null;
  if (!listing) {
    listing = await generateListing(repo, design.id);
    did.push("wrote listing");
  }
  wf = await reload();
  if (!done(wf, "listing_reviewed") || listing.status === "draft") {
    await saveListing(repo, listing.id, { status: "reviewed" });
    did.push("marked listing reviewed");
  }

  wf = await reload();
  const ref = wf.steps.find((s) => s.key === "etsy_draft")?.ref;
  if (!ref) {
    const settings = await repo.settings.get();
    const productType = design.brief.productType;
    if (!settings.printify?.templates?.[productType]) throw new UserFacingError(`No Printify template for ${productInfo(productType).label.toLowerCase()}. Add one in Settings → Integrations.`);
    wf = (await createPrintifyDraft(repo, workflowId, productType)) ?? (await reload());
    did.push("created Printify product");
  }

  if (!publish) return { workflow: await reload(), state: "draft_ready", did };

  // Already live or already sent: just refresh, never publish twice.
  const current = wf.steps.find((s) => s.key === "etsy_draft")?.ref;
  if (current?.etsyUrl || current?.publishRequestedAt) {
    const r = await syncPrintifyStatus(repo, workflowId);
    if (r.state !== "not_started") return { ...r, did };
  }
  const r = await publishPrintifyDraft(repo, workflowId, true);
  did.push("published");
  return { ...r, did };
}

/**
 * Takes products out of the Launch Center (their workflow record). Designs and
 * listings stay in My Designs / Listing Builder. Never touches anything that is
 * published: rows marked published or whose Printify product is on Etsy are skipped.
 * With deletePrintify, also deletes their *unpublished* Printify draft products.
 */
/** True when a product is on Etsy or on its way there: never removed or deleted by clean-up tools. */
export function isLiveWorkflow(wf: LaunchWorkflow | null | undefined) {
  if (!wf) return false;
  const ref = wf.steps.find((s) => s.key === "etsy_draft")?.ref ?? null;
  return wf.steps.find((s) => s.key === "published")?.status === "complete" || !!ref?.etsyUrl || !!ref?.publishedAt || !!ref?.publishRequestedAt;
}

/**
 * Deletes a workflow's Printify product if it's still unpublished.
 * "live" = it's on Etsy or being published (left alone).
 */
export async function deleteUnpublishedPrintify(wf: LaunchWorkflow): Promise<"deleted" | "none" | "live"> {
  const ref = wf.steps.find((s) => s.key === "etsy_draft")?.ref ?? null;
  if (!ref?.productId) return "none";
  const { deleteProduct, getProduct } = await import("../integrations/printify");
  const p = await getProduct(ref.shopId, ref.productId).catch((e) => { if ((e as { status?: number }).status === 404) return null; throw e; });
  if (!p) return "none";
  if (p.external?.id || p.is_locked) return "live";
  await deleteProduct(ref.shopId, ref.productId);
  return "deleted";
}

/**
 * Takes products out of the Launch Center (their workflow record). Designs and
 * listings stay in My Designs / Listing Builder. Never touches anything that is
 * published: rows marked published or whose Printify product is on Etsy are skipped.
 * With deletePrintify, also deletes their *unpublished* Printify draft products.
 */
export async function removeFromLaunch(repo: Repository, ids: string[], deletePrintify: boolean) {
  let removed = 0, skipped = 0, printifyDeleted = 0;
  const errors: string[] = [];
  for (const id of ids) {
    const wf = await repo.workflows.get(id);
    if (!wf) continue;
    if (isLiveWorkflow(wf)) { skipped++; continue; }
    if (deletePrintify) {
      try {
        const r = await deleteUnpublishedPrintify(wf);
        if (r === "live") { skipped++; continue; }
        if (r === "deleted") printifyDeleted++;
      } catch (e) {
        errors.push((e as Error).message);
        continue;
      }
    }
    await repo.workflows.remove(id);
    removed++;
  }
  return { removed, skipped, printifyDeleted, errors };
}

/**
 * My Designs clean-up. mode "designs": deletes the designs with their listings,
 * mockups and launch entry. mode "listings": deletes only their listing copy
 * (the design stays). Anything on Etsy or publishing is skipped. With
 * deletePrintify, their unpublished Printify products are deleted too.
 */
export async function cleanupDesigns(repo: Repository, ids: string[], mode: "designs" | "listings", deletePrintify: boolean) {
  const { deleteDesign } = await import("./designs");
  const { getWorkflowForDesign } = await import("./workflow");
  let done = 0, skipped = 0, printifyDeleted = 0, listingsDeleted = 0;
  const errors: string[] = [];
  const allListings = await repo.listings.list();
  for (const id of ids) {
    const design = await repo.designs.get(id);
    if (!design) continue;
    const wf = await getWorkflowForDesign(repo, id);
    if (isLiveWorkflow(wf)) { skipped++; continue; }
    let printifyGone = false;
    if (deletePrintify && wf) {
      try {
        const r = await deleteUnpublishedPrintify(wf);
        if (r === "live") { skipped++; continue; }
        if (r === "deleted") { printifyDeleted++; printifyGone = true; }
      } catch (e) {
        errors.push(`${design.name}: ${(e as Error).message}`);
        continue;
      }
    }
    const mine = allListings.filter((l) => l.designId === id);
    if (mode === "designs") {
      await deleteDesign(repo, id);
      listingsDeleted += mine.length;
    } else {
      for (const l of mine) await repo.listings.remove(l.id);
      listingsDeleted += mine.length;
      if (wf) {
        const reset = new Set<WorkflowStepKey>(["listing_generated", "listing_reviewed", ...(printifyGone ? (["etsy_draft"] as const) : [])]);
        await repo.workflows.update(wf.id, { listingId: null, steps: wf.steps.map((s) => (reset.has(s.key) ? { ...s, status: "pending" as const, approvedAt: null, ...(s.key === "etsy_draft" ? { ref: null } : {}) } : s)), updatedAt: new Date().toISOString() });
      }
    }
    done++;
  }
  return { done, skipped, printifyDeleted, listingsDeleted, errors };
}
