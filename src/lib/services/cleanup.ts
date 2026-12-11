import "server-only";
import { config, isEtsyMarketEnabled, isPrintifyEnabled } from "../config";
import type { Repository } from "../db";
import { activeListingIds, getActiveListings, getShopListings } from "../integrations/etsy-shop";
import { deleteProduct, getProduct, listProducts, type PrintifyProduct } from "../integrations/printify";
import type { Design, LaunchWorkflow, ProductType } from "../types";
import { deleteDesign } from "./designs";
import { getEtsyConnection } from "./etsy-shop";

export type CleanupGroup = "etsy-gone" | "never-published" | "not-on-etsy" | "unsaved-draft";

export interface CleanupItem {
  id: string;
  title: string;
  image: string | null;
  createdAt: string;
  lastActivity: string;
  productType?: ProductType | null;
  group: CleanupGroup;
  reason: string;
  listings?: number;
  mockups?: number;
}

export interface CleanupScan {
  etsy: { mode: "connected" | "public" | "off"; kept: number; note?: string };
  printify: { on: boolean; total: number };
  keepDays: number;
  printifyItems: CleanupItem[];
  designItems: CleanupItem[];
  orphans: { listings: string[]; mockups: string[]; workflows: string[] };
  kept: { live: number; recent: number; templates: number; publishing: number };
}

const DAY = 86_400_000;
const listingIdFromUrl = (url?: string | null) => url?.match(/listing\/(\d+)/)?.[1] ?? null;

/**
 * Etsy listing ids that still matter: active, draft and sold-out ones. With the
 * shop connected this comes straight from Etsy (exact); otherwise from the public
 * active list, which can lag a little (so it only ever errs on keeping things).
 */
type EtsyState = { ids: Set<string> | null; gone: Set<string> | null; mode: CleanupScan["etsy"]["mode"]; note?: string };

async function etsyKeep(repo: Repository): Promise<EtsyState> {
  if (!isEtsyMarketEnabled()) return { ids: null, gone: null, mode: "off", note: "Etsy isn't set up, so products linked to Etsy are all kept." };
  const conn = await getEtsyConnection(repo).catch(() => null);
  if (conn) {
    const [keep, gone] = await Promise.all([
      getShopListings(conn.shopId, conn.accessToken, ["active", "draft", "sold_out"]),
      getShopListings(conn.shopId, conn.accessToken, ["inactive", "expired"]),
    ]);
    return { ids: new Set(keep.map((l) => String(l.listing_id))), gone: new Set(gone.map((l) => String(l.listing_id))), mode: "connected" };
  }
  const shopId = Number(config.etsy.shopId) || null;
  if (!shopId) return { ids: null, gone: null, mode: "off", note: "Connect your Etsy shop (Etsy Shop page) so the scan can tell which Printify products are no longer on Etsy." };
  const ls = await getActiveListings(shopId);
  return { ids: new Set(ls.map((l) => String(l.listing_id))), gone: null, mode: "public", note: "Checked against your public Etsy listings. Connect your shop on the Etsy Shop page so Etsy drafts are protected too." };
}

/** Public mode only sees the first 100 active listings: ask Etsy directly about any id not in that list before calling it gone. */
async function confirmGone(etsy: EtsyState, ids: (string | null | undefined)[]) {
  if (etsy.mode !== "public" || !etsy.ids) return;
  const unknown = ids.filter((id): id is string => !!id && !etsy.ids!.has(id));
  if (!unknown.length) return;
  for (const id of await activeListingIds(unknown)) etsy.ids.add(id);
}

/**
 * Whether an Etsy listing is really no longer needed: Etsy reports it deactivated
 * or expired, or it can't be found at all and the product is older than the keep
 * window (brand-new listings can be Etsy drafts or still publishing).
 */
function etsyGone(etsy: EtsyState, listingId: string, createdAt: string | null | undefined, keepMs: number) {
  if (!etsy.ids || etsy.ids.has(listingId)) return false;
  if (etsy.gone?.has(listingId)) return true;
  return !createdAt || Date.now() - new Date(createdAt).getTime() > keepMs;
}

function isTemplate(p: PrintifyProduct, templateIds: Set<string>) {
  return templateIds.has(p.id) || /template/i.test(p.title);
}

/** Looks through Etsy, Printify and MerchFlow and lists what's no longer needed. Changes nothing. */
export async function scanCleanup(repo: Repository, keepDays: number): Promise<CleanupScan> {
  const now = Date.now();
  const recent = (iso?: string | null) => !!iso && now - new Date(iso).getTime() < keepDays * DAY;
  const [settings, designs, listings, mockups, workflows, etsy] = await Promise.all([
    repo.settings.get(), repo.designs.list(), repo.listings.list(), repo.mockups.list(), repo.workflows.list(), etsyKeep(repo),
  ]);
  const kept = { live: 0, recent: 0, templates: 0, publishing: 0 };
  const templateIds = new Set(Object.values(settings.printify?.templates ?? {}).filter(Boolean) as string[]);

  // ── Printify ──
  const shopId = settings.printify?.shopId ?? null;
  const printifyOn = isPrintifyEnabled() && !!shopId;
  const products = printifyOn ? await listProducts(shopId!) : [];
  await confirmGone(etsy, [...products.map((p) => p.external?.id ? String(p.external.id) : null), ...workflows.map((w) => listingIdFromUrl(w.steps.find((s) => s.key === "etsy_draft")?.ref?.etsyUrl))]);
  const livePrintify = new Set<string>();
  const printifyItems: CleanupItem[] = [];
  for (const p of products) {
    if (isTemplate(p, templateIds)) { kept.templates++; livePrintify.add(p.id); continue; }
    if (p.is_locked) { kept.publishing++; livePrintify.add(p.id); continue; }
    const img = p.images?.find((i) => i.is_default)?.src ?? p.images?.[0]?.src ?? null;
    const base = { id: p.id, title: p.title, image: img, createdAt: p.created_at ?? "", lastActivity: p.created_at ?? "" };
    if (p.external?.id) {
      const id = String(p.external.id);
      if (etsyGone(etsy, id, p.created_at, keepDays * DAY)) printifyItems.push({ ...base, group: "etsy-gone", reason: etsy.gone?.has(id) ? "Deactivated or expired on Etsy" : "Its Etsy listing no longer exists" });
      else if (etsy.ids && !etsy.ids.has(id)) { kept.recent++; livePrintify.add(p.id); }
      else { kept.live++; livePrintify.add(p.id); }
    } else if (recent(p.created_at)) {
      kept.recent++;
      livePrintify.add(p.id);
    } else {
      printifyItems.push({ ...base, group: "never-published", reason: "Never published to Etsy" });
    }
  }

  // ── MerchFlow ──
  const wfByDesign = new Map<string, LaunchWorkflow>(workflows.map((w) => [w.designId, w]));
  const designItems: CleanupItem[] = [];
  for (const d of designs) {
    const wf = wfByDesign.get(d.id);
    const ref = wf?.steps.find((s) => s.key === "etsy_draft")?.ref ?? null;
    const mine = listings.filter((l) => l.designId === d.id);
    const last = [d.updatedAt, d.createdAt, wf?.updatedAt, ...mine.map((l) => l.updatedAt)].filter(Boolean).sort().pop()!;
    const etsyId = listingIdFromUrl(ref?.etsyUrl);
    const onEtsy = (ref?.productId && livePrintify.has(ref.productId)) || (etsyId && !etsyGone(etsy, etsyId, ref?.publishedAt ?? d.updatedAt, keepDays * DAY)) || (!etsy.ids && (ref?.etsyUrl || ref?.publishedAt));
    if (onEtsy) { kept.live++; continue; }
    if (recent(last) || (ref?.publishRequestedAt && recent(ref.publishRequestedAt))) { kept.recent++; continue; }
    const item = { id: d.id, title: d.name, image: d.imageUrl, createdAt: d.createdAt, lastActivity: last, productType: d.brief.productType, listings: mine.length, mockups: mockups.filter((m) => m.designId === d.id).length };
    if (d.status === "draft") designItems.push({ ...item, group: "unsaved-draft", reason: "Unsaved variation from Design Studio" });
    else if (ref?.etsyUrl || ref?.publishedAt || wf?.steps.find((s) => s.key === "published")?.status === "complete") designItems.push({ ...item, group: "etsy-gone", reason: "Was on Etsy; that listing is no longer active" });
    else designItems.push({ ...item, group: "not-on-etsy", reason: ref ? "In Printify but never published" : mine.length ? "Listing written but never published" : "Never listed" });
  }

  const ids = new Set(designs.map((d) => d.id));
  return {
    etsy: { mode: etsy.mode, kept: etsy.ids?.size ?? 0, note: etsy.note },
    printify: { on: printifyOn, total: products.length },
    keepDays,
    printifyItems,
    designItems,
    orphans: {
      listings: listings.filter((l) => !ids.has(l.designId)).map((l) => l.id),
      mockups: mockups.filter((m) => !ids.has(m.designId)).map((m) => m.id),
      workflows: workflows.filter((w) => !ids.has(w.designId)).map((w) => w.id),
    },
    kept,
  };
}

/**
 * Deletes what the user ticked, re-checking each item first: anything on Etsy
 * (active, draft or sold out), being published, or a template is skipped.
 */
export async function applyCleanup(repo: Repository, input: { printifyIds: string[]; designIds: string[]; keepDays: number; orphans?: CleanupScan["orphans"] }) {
  const keepMs = Math.max(1, input.keepDays) * DAY;
  const etsy = await etsyKeep(repo);
  const settings = await repo.settings.get();
  const templateIds = new Set(Object.values(settings.printify?.templates ?? {}).filter(Boolean) as string[]);
  const shopId = settings.printify?.shopId ?? null;
  const out = { printifyDeleted: 0, designsDeleted: 0, orphansDeleted: 0, skipped: 0, errors: [] as string[] };
  const livePrintify = new Set<string>();

  for (const id of input.printifyIds) {
    if (!shopId) break;
    try {
      const p = await getProduct(shopId, id).catch((e) => { if ((e as { status?: number }).status === 404) return null; throw e; });
      if (!p) continue;
      if (p.external?.id) await confirmGone(etsy, [String(p.external.id)]);
      const onEtsy = p.external?.id && !etsyGone(etsy, String(p.external.id), p.created_at, keepMs);
      if (onEtsy || p.is_locked || isTemplate(p, templateIds)) { out.skipped++; livePrintify.add(id); continue; }
      await deleteProduct(shopId, id);
      out.printifyDeleted++;
    } catch (e) {
      out.errors.push(`Printify ${id}: ${(e as Error).message}`);
    }
  }

  if (input.designIds.length) {
    const workflows = await repo.workflows.list();
    for (const id of input.designIds) {
      const d: Design | null = await repo.designs.get(id);
      if (!d) continue;
      const ref = workflows.find((w) => w.designId === id)?.steps.find((s) => s.key === "etsy_draft")?.ref ?? null;
      const etsyId = listingIdFromUrl(ref?.etsyUrl);
      await confirmGone(etsy, [etsyId]);
      if ((etsyId && !etsyGone(etsy, etsyId, ref?.publishedAt ?? d.updatedAt, keepMs)) || (ref?.productId && livePrintify.has(ref.productId))) { out.skipped++; continue; }
      if (ref?.productId && shopId) {
        // Its Printify product goes too, unless that one is live.
        const p = await getProduct(ref.shopId ?? shopId, ref.productId).catch(() => null);
        if (p?.external?.id) await confirmGone(etsy, [String(p.external.id)]);
        if (p && ((p.external?.id && !etsyGone(etsy, String(p.external.id), p.created_at, keepMs)) || p.is_locked)) { out.skipped++; continue; }
        if (p && !isTemplate(p, templateIds)) await deleteProduct(ref.shopId ?? shopId, ref.productId).then(() => out.printifyDeleted++, () => undefined);
      }
      try {
        await deleteDesign(repo, id);
        out.designsDeleted++;
      } catch (e) {
        out.errors.push(`${d.name}: ${(e as Error).message}`);
      }
    }
  }

  if (input.orphans) {
    const designIds = new Set((await repo.designs.list()).map((d) => d.id));
    for (const id of input.orphans.listings) { const l = await repo.listings.get(id); if (l && !designIds.has(l.designId) && (await repo.listings.remove(id))) out.orphansDeleted++; }
    for (const id of input.orphans.mockups) { const m = await repo.mockups.get(id); if (m && !designIds.has(m.designId) && (await repo.mockups.remove(id))) out.orphansDeleted++; }
    for (const id of input.orphans.workflows) { const w = await repo.workflows.get(id); if (w && !designIds.has(w.designId) && (await repo.workflows.remove(id))) out.orphansDeleted++; }
  }
  return out;
}
