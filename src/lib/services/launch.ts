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
export async function removeFromLaunch(repo: Repository, ids: string[], deletePrintify: boolean) {
  const { deleteProduct, getProduct } = await import("../integrations/printify");
  let removed = 0, skipped = 0, printifyDeleted = 0;
  const errors: string[] = [];
  for (const id of ids) {
    const wf = await repo.workflows.get(id);
    if (!wf) continue;
    const ref = wf.steps.find((s) => s.key === "etsy_draft")?.ref ?? null;
    const published = wf.steps.find((s) => s.key === "published")?.status === "complete" || !!ref?.etsyUrl || !!ref?.publishedAt || !!ref?.publishRequestedAt;
    if (published) { skipped++; continue; }
    if (deletePrintify && ref?.productId) {
      try {
        const p = await getProduct(ref.shopId, ref.productId).catch((e) => { if ((e as { status?: number }).status === 404) return null; throw e; });
        if (p && (p.external?.id || p.is_locked)) { skipped++; continue; } // on Etsy or being published: leave it
        if (p) { await deleteProduct(ref.shopId, ref.productId); printifyDeleted++; }
      } catch (e) {
        errors.push(`${ref.productId}: ${(e as Error).message}`);
        continue;
      }
    }
    await repo.workflows.remove(id);
    removed++;
  }
  return { removed, skipped, printifyDeleted, errors };
}
