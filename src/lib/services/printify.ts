import "server-only";
import { config, isPrintifyEnabled } from "../config";
import type { Repository } from "../db";
import {
  createProduct,
  getPrintAreaSizes,
  getProduct,
  publishProduct,
  uploadImage,
  type CreateProductInput,
  type PrintifyPrintArea,
  type PrintifyProduct,
} from "../integrations/printify";
import { PRODUCT_TYPES, type Design, type LaunchWorkflow, type Listing, type PrintifyRef, type PrintPlacement, type ProductType, type WorkflowStepKey } from "../types";
import { nowISO, slugify } from "../utils";
import { printReadyPng } from "./artwork";
import { UserFacingError } from "./designs";

const PRINTIFY_STEP: WorkflowStepKey = "etsy_draft";

type AreaSizes = Record<string, { width: number; height: number }>;
type ImageSize = { width: number; height: number };

/**
 * Where the artwork goes inside the template's print area. Printify uses 0–1
 * coordinates and `scale` relative to the print area's WIDTH, so the scale is
 * chosen to fit the whole image ("contain") — otherwise a tall design on a
 * wide tumbler wrap would be cropped top and bottom.
 */
function placementFor(placement: PrintPlacement, positions: string[], areas: AreaSizes = {}, image?: ImageSize) {
  const want = placement === "full-back" ? "back" : placement === "sleeve" ? (positions.find((p) => p.includes("sleeve")) ?? "front") : "front";
  const position = positions.includes(want) ? want : positions.includes("front") ? "front" : positions[0];
  const area = areas[position];
  let contain = 1;
  if (area && image && image.width > 0 && image.height > 0) contain = Math.min(1, (area.height / area.width) / (image.height / image.width));
  if (placement === "left-chest" && position === "front") return { position, x: 0.72, y: 0.22, scale: Math.min(0.3, contain), angle: 0 };
  // A wide wrap area (tumbler) with a non-wrap design: keep it on the front side, not around the whole cup.
  const wrapArea = area && area.width > area.height * 1.2;
  const scale = wrapArea && placement !== "wrap" && placement !== "full-surface" ? Math.min(contain, 0.6) : contain;
  return { position, x: 0.5, y: 0.5, scale: Math.round(scale * 1000) / 1000, angle: 0 };
}

/** Branding placements (custom neck/inside labels) carry over from the template; all other template artwork is dropped. */
const isLabelPosition = (position: string) => /neck|label|tag/i.test(position);

/**
 * Copies the template's print areas: label placements keep the template's
 * images (your brand label), the target placement gets the new artwork, and
 * the template's own design artwork (front/back/sleeves) is NOT copied.
 */
/**
 * All-over-print totes print on ONE tall panel (about 1:2) that folds at the bag's
 * bottom seam: the top half becomes one side, the bottom half the other side
 * (upside down on the flat panel). Centring art on it puts it on the seam, so
 * the art goes on each half instead, the lower copy rotated 180°.
 */
export function foldedPanelImages(imageId: string, area: { width: number; height: number }, image?: ImageSize, margin = 0.8) {
  const half = area.height / 2 / area.width; // height of one side relative to the panel width
  const imgAspect = image && image.width > 0 ? image.height / image.width : 1;
  const scale = Math.round(Math.min(margin, (half * margin) / imgAspect) * 1000) / 1000;
  return [
    { id: imageId, x: 0.5, y: 0.25, scale, angle: 0 },
    { id: imageId, x: 0.5, y: 0.75, scale, angle: 180 },
  ];
}
export const isFoldedPanel = (area?: { width: number; height: number }) => !!area && area.height >= area.width * 1.8;

const findPosition = (positions: string[], side: "front" | "back") => positions.find((p) => p === side) ?? positions.find((p) => p.startsWith(`${side}_`) && !/chest|center_chest|embroider/i.test(p));
/** Largest scale (relative to the area's width) that keeps the image inside the area. */
const containScale = (area?: { width: number; height: number }, image?: ImageSize) =>
  area && image && image.width > 0 && image.height > 0 ? Math.min(1, area.height / area.width / (image.height / image.width)) : 1;

/**
 * Small logo on the left chest plus the full design big on the back (hoodies).
 * The back art sits a little above centre, as it would be printed by hand.
 * Returns null when the blank has no separate front and back print areas.
 */
export function chestAndBackImages(imageId: string, positions: string[], areas: AreaSizes = {}, image?: ImageSize) {
  const front = findPosition(positions, "front");
  const back = findPosition(positions, "back");
  if (!front || !back) return null;
  const chestScale = Math.round(Math.min(0.3, containScale(areas[front], image)) * 1000) / 1000;
  const backArea = areas[back];
  const backScale = Math.round(containScale(backArea, image) * 0.97 * 1000) / 1000;
  const heightFraction = backArea && image && image.width > 0 ? (backScale * (image.height / image.width) * backArea.width) / backArea.height : 1;
  const backY = Math.round((0.5 - Math.max(0, 1 - heightFraction) * 0.25) * 1000) / 1000;
  return [
    { position: front, images: [{ id: imageId, x: 0.72, y: 0.22, scale: chestScale, angle: 0 }] },
    { position: back, images: [{ id: imageId, x: 0.5, y: backY, scale: backScale, angle: 0 }] },
  ];
}

/** Hoodies get the big design on the back and a chest logo on the front, unless another placement was chosen. */
export const placementForProduct = (productType: ProductType, placement: PrintPlacement): PrintPlacement =>
  productType === "hoodie" && placement === "front-center" ? "chest-and-back" : placement;

export function buildPrintAreas(template: PrintifyProduct, imageId: string, placement: PrintPlacement, areaSizes: AreaSizes = {}, image?: ImageSize, opts: { foldedTote?: boolean } = {}): CreateProductInput["print_areas"] {
  const areas: PrintifyPrintArea[] = template.print_areas.length
    ? template.print_areas
    : [{ variant_ids: template.variants.map((v) => v.id), placeholders: [{ position: "front", images: [] }] }];
  return areas.map((area) => {
    const positions = area.placeholders.map((p) => p.position);
    // A template only lists the spots it prints on (often just the front); the catalog knows every spot on the blank.
    const allPositions = [...new Set([...positions, ...Object.keys(areaSizes)])];
    const both = placement === "chest-and-back" ? chestAndBackImages(imageId, allPositions, areaSizes, image) : null;
    if (both) {
      const used = new Set(both.map((b) => b.position));
      const labels = area.placeholders
        .filter((p) => !used.has(p.position) && isLabelPosition(p.position))
        .map((p) => ({ position: p.position, images: p.images.map(({ id, x, y, scale, angle }) => ({ id, x, y, scale, angle })) }))
        .filter((p) => p.images.length);
      return { variant_ids: area.variant_ids, placeholders: [...labels, ...both] };
    }
    const target = placementFor(placement, positions.length ? positions : ["front"], areaSizes, image);
    const placeholders = area.placeholders
      .filter((p) => p.position !== target.position && isLabelPosition(p.position))
      .map((p) => ({ position: p.position, images: p.images.map(({ id, x, y, scale, angle }) => ({ id, x, y, scale, angle })) }))
      .filter((p) => p.images.length);
    const size = areaSizes[target.position];
    const images = opts.foldedTote && isFoldedPanel(size)
      ? foldedPanelImages(imageId, size, image)
      : [{ id: imageId, x: target.x, y: target.y, scale: target.scale, angle: target.angle }];
    placeholders.push({ position: target.position, images });
    return { variant_ids: area.variant_ids, placeholders };
  });
}

/**
 * Keeps the template's per-size price ladder (e.g. 2XL costs more) but shifts it
 * so the cheapest enabled variant matches the listing's suggested price.
 * Never prices a variant below Printify's production cost.
 */
export function buildVariants(template: PrintifyProduct, targetPrice: number | null): CreateProductInput["variants"] {
  const enabled = template.variants.filter((v) => v.is_enabled);
  const base = enabled.length ? Math.min(...enabled.map((v) => v.price)) : 0;
  const delta = targetPrice && base ? Math.round(targetPrice * 100) - base : 0;
  return template.variants.map((v) => ({
    id: v.id,
    is_enabled: v.is_enabled,
    price: Math.max(v.price + delta, v.cost ? v.cost + 1 : 1),
  }));
}

const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
/** Plain-text listing copy → simple HTML paragraphs (Printify stores descriptions as HTML). */
export const toHtml = (text: string) =>
  text
    .split(/\n{2,}/)
    .map((para) => `<p>${escapeHtml(para.trim()).replace(/\n/g, "<br>")}</p>`)
    .join("");

async function load(repo: Repository, workflowId: string) {
  const wf = await repo.workflows.get(workflowId);
  if (!wf) throw new UserFacingError("Workflow not found", 404);
  const design = await repo.designs.get(wf.designId);
  if (!design) throw new UserFacingError("Design not found", 404);
  const listings = await repo.listings.list();
  const listing = (wf.listingId && listings.find((l) => l.id === wf.listingId)) || listings.find((l) => l.designId === design.id) || null;
  return { wf, design, listing };
}

function requireReady(wf: LaunchWorkflow, listing: Listing | null) {
  const done = (k: WorkflowStepKey) => wf.steps.find((s) => s.key === k)?.status === "complete";
  if (!done("design_approved")) throw new UserFacingError("Approve the design before sending it to Printify.");
  if (!listing) throw new UserFacingError("Generate listing copy for this design first.");
  if (!done("listing_reviewed")) throw new UserFacingError("Review the listing copy before sending it to Printify.");
}

/** Uploads the artwork and creates an UNPUBLISHED Printify product from the chosen template. */
export async function createPrintifyDraft(repo: Repository, workflowId: string, productType: ProductType, useListingPrice = false) {
  if (!isPrintifyEnabled()) throw new UserFacingError("Printify isn't connected.");
  const { wf, design, listing } = await load(repo, workflowId);
  requireReady(wf, listing);
  const step = wf.steps.find((s) => s.key === PRINTIFY_STEP);
  if (step?.ref) throw new UserFacingError("A Printify draft already exists for this design. Reopen the step to create another.");

  const settings = await repo.settings.get();
  const shopId = settings.printify?.shopId;
  const templateId = settings.printify?.templates?.[productType];
  if (!shopId) throw new UserFacingError("Choose your Printify shop in Settings → Integrations.");
  if (!templateId) throw new UserFacingError(`Pick a Printify template product for ${PRODUCT_TYPES.find((p) => p.id === productType)?.label ?? productType} in Settings → Integrations.`);

  const template = await getProduct(shopId, templateId);
  const areaSizes = await getPrintAreaSizes(template.blueprint_id, template.print_provider_id).catch(() => ({}));
  const png = await printReadyPng(design as Design);
  const meta = await (await import("sharp")).default(png).metadata();
  const printSize = { width: meta.width ?? design.width, height: meta.height ?? design.height };
  const upload = await uploadImage(`${slugify(design.name) || "design"}-${design.id}.png`, { contents: png });

  // Default: keep the template's own prices. Only shift to the listing's suggestion when asked.
  const price = useListingPrice ? (listing!.pricing.find((p) => p.productType === productType)?.price ?? null) : null;
  const product = await createProduct(shopId, {
    title: listing!.etsyTitle.slice(0, 140),
    description: toHtml(listing!.description),
    tags: listing!.etsyTags.slice(0, 13),
    blueprint_id: template.blueprint_id,
    print_provider_id: template.print_provider_id,
    variants: buildVariants(template, price),
    print_areas: buildPrintAreas(template, upload.id, placementForProduct(productType, design.brief.placement), areaSizes, printSize, { foldedTote: productType === "tote" }),
  });

  const ref: PrintifyRef = {
    provider: "printify",
    shopId,
    productId: product.id,
    productType,
    previewUrl: product.images?.find((i) => i.is_default)?.src ?? product.images?.[0]?.src ?? null,
    publishedAt: null,
  };
  const now = nowISO();
  // Uploading to Printify is the artwork export, and Printify renders the product mockups.
  const viaPrintify = new Set<WorkflowStepKey>(["artwork_exported", "mockups_created"]);
  const steps = wf.steps.map((s) =>
    s.key === PRINTIFY_STEP
      ? { ...s, status: "complete" as const, approvedAt: now, ref }
      : viaPrintify.has(s.key) && s.status !== "complete"
        ? { ...s, status: "complete" as const, approvedAt: now, note: "Done via Printify" }
        : s,
  );
  return repo.workflows.update(wf.id, { steps, listingId: listing!.id, updatedAt: now });
}

export type PrintifyPublishState = "live" | "publishing" | "not_started";

/**
 * Asks Printify for the product's real state and records it. "live" only when
 * Printify reports the Etsy listing (product.external); a request that never
 * started is rolled back so MerchFlow never claims a listing that doesn't exist.
 */
export async function syncPrintifyStatus(repo: Repository, workflowId: string): Promise<{ workflow: LaunchWorkflow; state: PrintifyPublishState }> {
  const wf = await repo.workflows.get(workflowId);
  if (!wf) throw new UserFacingError("Workflow not found", 404);
  const ref = wf.steps.find((s) => s.key === PRINTIFY_STEP)?.ref;
  if (!ref) throw new UserFacingError("This design has no Printify product yet.");
  const product = await getProduct(ref.shopId, ref.productId);
  const etsyUrl = product.external?.handle && /^https?:\/\//.test(product.external.handle) ? product.external.handle : product.external?.id ? `https://www.etsy.com/listing/${product.external.id}` : null;
  const state: PrintifyPublishState = etsyUrl ? "live" : product.is_locked ? "publishing" : "not_started";
  const now = nowISO();
  const nextRef = {
    ...ref,
    previewUrl: product.images?.find((i) => i.is_default)?.src ?? ref.previewUrl ?? null,
    etsyUrl,
    publishedAt: etsyUrl ? (ref.publishedAt ?? now) : null,
  };
  const steps = wf.steps.map((s) => {
    if (s.key === PRINTIFY_STEP) return { ...s, ref: nextRef };
    if (s.key !== "published") return s;
    if (state === "live" && s.status !== "complete") return { ...s, status: "complete" as const, approvedAt: now, note: `Live on Etsy: ${etsyUrl}` };
    // Undo a "published" that was recorded from Printify's acknowledgement alone.
    if (state !== "live" && s.status === "complete" && /via Printify/i.test(s.note ?? "")) return { ...s, status: "pending" as const, approvedAt: null, note: null };
    return s;
  });
  return { workflow: (await repo.workflows.update(wf.id, { steps, updatedAt: now }))!, state };
}

/**
 * Asks Printify to publish the draft to the connected Etsy shop, then checks
 * for a few seconds whether publishing actually started. Called only from the
 * Launch Center's confirmation dialog, with `confirm: true`.
 */
export async function publishPrintifyDraft(repo: Repository, workflowId: string, confirm: boolean) {
  if (!confirm) throw new UserFacingError("Publishing requires explicit confirmation.");
  if (!isPrintifyEnabled()) throw new UserFacingError("Printify isn't connected.");
  const { wf } = await load(repo, workflowId);
  const step = wf.steps.find((s) => s.key === PRINTIFY_STEP);
  const ref = step?.ref;
  if (!ref) throw new UserFacingError("Create the Printify draft first.");
  const missing = requiredBeforePublish(wf).filter((s) => s.status !== "complete");
  if (missing.length) throw new UserFacingError("Complete and approve every earlier step before publishing.");

  await publishProduct(ref.shopId, ref.productId);
  const steps = wf.steps.map((s) => (s.key === PRINTIFY_STEP ? { ...s, ref: { ...ref, publishRequestedAt: nowISO() } } : s));
  await repo.workflows.update(wf.id, { steps, updatedAt: nowISO() });

  let result = await syncPrintifyStatus(repo, wf.id);
  for (let i = 0; i < 3 && result.state === "not_started"; i++) {
    await new Promise((r) => setTimeout(r, 4000));
    result = await syncPrintifyStatus(repo, wf.id);
  }
  return result;
}

/** Steps that must be complete before "published". The Shopify draft is optional while Shopify isn't connected. */
export function requiredBeforePublish(wf: LaunchWorkflow, shopifyConnected = !!config.shopify.domain && !!config.shopify.token) {
  return wf.steps.filter((s) => s.key !== "published" && (shopifyConnected || s.key !== "shopify_draft"));
}
