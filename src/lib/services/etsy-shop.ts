import "server-only";
import { config, isEtsyMarketEnabled, isPrintifyEnabled } from "../config";
import { decrypt, encrypt } from "../crypto";
import type { Repository } from "../db";
import { EtsyApiError } from "../integrations/etsy-market";
import { titleProblem } from "../names";
import { deleteProduct, getBlueprint, getProduct, listProducts, listShops, updateProduct } from "../integrations/printify";
import {
  attachImages,
  createSection,
  deactivateListing,
  getSections,
  setListingSection,
  getActiveListings,
  getReceipts,
  getShop,
  getShopListings,
  getListingImages,
  uploadListingImage,
  deleteListingImage,
  updateListingText,
  refreshTokens,
  type EtsyMoney,
  type EtsyReceipt,
  type EtsyShop,
  type EtsyShopListing,
  type EtsyTokens,
} from "../integrations/etsy-shop";

/**
 * Callback URL registered on the Etsy app. Must be identical when starting the
 * sign-in and when exchanging the code. Prefers an explicit ETSY_REDIRECT_URI,
 * then Vercel's stable production domain (not the per-deployment URL).
 */
export function etsyRedirectUri(requestUrl?: string) {
  const explicit = process.env.ETSY_REDIRECT_URI?.trim();
  if (explicit) return explicit;
  const prod = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  if (prod) return `https://${prod}/api/integrations/etsy/callback`;
  const origin = requestUrl ? new URL(requestUrl).origin : "http://localhost:3000";
  return `${origin}/api/integrations/etsy/callback`;
}

export interface EtsyConnection {
  shopId: number;
  shopName: string;
  userId: number;
  connectedAt: string;
  accessToken: string;
  scopes: string[];
}

interface StoredConfig {
  shopId: number;
  shopName: string;
  userId: number;
  connectedAt: string;
  scopes: string[];
  tokens: string; // encrypted EtsyTokens
}

export async function saveEtsyConnection(repo: Repository, shop: EtsyShop, userId: number, tokens: EtsyTokens, scopes: string[]) {
  const cfg: StoredConfig = { shopId: shop.shop_id, shopName: shop.shop_name, userId, connectedAt: new Date().toISOString(), scopes, tokens: encrypt(tokens) };
  await repo.credentials.save("etsy", { config: cfg as unknown as Record<string, unknown>, status: "connected" });
}

/** Returns a usable access token, refreshing (and re-saving) it when it is about to expire. */
export async function getEtsyConnection(repo: Repository): Promise<EtsyConnection | null> {
  const rec = await repo.credentials.get("etsy");
  if (!rec || rec.status !== "connected") return null;
  const cfg = rec.config as unknown as StoredConfig;
  let tokens: EtsyTokens;
  try {
    tokens = decrypt<EtsyTokens>(cfg.tokens);
  } catch {
    await repo.credentials.save("etsy", { config: { ...cfg, tokens: "" } as unknown as Record<string, unknown>, status: "error" });
    return null; // server secret changed: the user reconnects
  }
  if (tokens.expires_at - Date.now() < 120_000) {
    try {
      tokens = await refreshTokens(tokens.refresh_token);
    } catch (e) {
      if (e instanceof EtsyApiError && e.status >= 400 && e.status < 500) {
        await repo.credentials.save("etsy", { config: { ...cfg, tokens: "" } as unknown as Record<string, unknown>, status: "error" });
        return null; // revoked or expired refresh token (90 days): reconnect
      }
      throw e;
    }
    await repo.credentials.save("etsy", { config: { ...cfg, tokens: encrypt(tokens) } as unknown as Record<string, unknown>, status: "connected" });
  }
  return { shopId: cfg.shopId, shopName: cfg.shopName, userId: cfg.userId, connectedAt: cfg.connectedAt, accessToken: tokens.access_token, scopes: cfg.scopes ?? [] };
}

// ── Dashboard view model ─────────────────────────────────────

export interface ShopListingRow {
  id: number;
  title: string;
  url: string;
  image: string | null;
  state: string;
  price: number;
  currency: string;
  quantity: number;
  views: number;
  favorites: number;
  updatedAt: string;
  createdAt: string | null;
  tags: string[];
  /** From receipts in the sales window; null when the shop isn't connected. */
  unitsSold: number | null;
  sales: number | null;
  /** Whether a product in your Printify shop is linked to this listing; null when Printify isn't set up. */
  printify: "linked" | "not_linked" | null;
  /** Shop section the listing is filed in (null = none). */
  sectionId: number | null;
  /** Shop section this listing belongs in, worked out from its Printify blank or title. */
  suggestedSection: string;
}

/**
 * Shop sections by product type, most specific first. Matched against the
 * Printify blank's name when the listing is linked, otherwise its title.
 */
const SECTION_RULES: [string, RegExp][] = [
  ["Water Bottles", /water bottle|\bbottle\b/i],
  ["Tumblers", /tumbler/i],
  ["Mugs", /\bmugs?\b/i],
  ["Can Coolers", /can cooler|koozie|beverage holder|drink holder|stubby/i],
  ["Phone Cases", /phone case|\bcases?\b.*phone|iphone|samsung/i],
  ["Mouse Pads & Desk Mats", /mouse ?pad|desk mat|mousepad/i],
  ["Puzzles", /puzzle/i],
  ["Tote Bags", /tote/i],
  ["Accessory Pouches", /pouch/i],
  ["Stickers", /sticker/i],
  ["Hats", /\bhat\b|\bcap\b|beanie|snapback|trucker/i],
  ["Tank Tops", /tank top|\btank\b/i],
  ["Long Sleeve Tees", /long ?sleeve/i],
  ["Hoodies & Sweatshirts", /hoodie|hooded|sweatshirt|crewneck/i],
  ["T-Shirts", /t-?shirt|\btee\b|\bshirt\b/i],
  ["Socks", /socks?\b/i],
  ["Posters & Wall Art", /poster|canvas|wall art/i],
  ["Pillows & Blankets", /pillow|blanket/i],
  ["Coasters & Magnets", /coaster|magnet|keychain/i],
];
export function sectionFor(...texts: (string | null | undefined)[]): string {
  for (const t of texts) {
    if (!t) continue;
    const hit = SECTION_RULES.find(([, re]) => re.test(t));
    if (hit) return hit[0];
  }
  return "Other";
}

export interface ShopSales {
  windowDays: number;
  currency: string;
  orders30: number;
  sales30: number;
  orders: number;
  sales: number;
  units: number;
  avgOrder: number | null;
  /** Orders per week, oldest first. */
  weekly: { weekStart: string; orders: number; sales: number }[];
  recent: { id: number; date: string; items: number; total: number; shipped: boolean; status: string }[];
}

export interface ShopDashboard {
  shop: { id: number; name: string; url: string; icon: string | null; currency: string; activeListings: number; favorites: number; totalSold: number; reviewAverage: number | null; reviewCount: number | null; onVacation: boolean };
  listings: ShopListingRow[];
  connection: { connected: boolean; connectedAt?: string; needsReconnect?: boolean; canEdit?: boolean; canOrganize?: boolean };
  sections: { id: number; title: string; count: number }[];
  sales: ShopSales | null;
  fetchedAt: string;
}

const money = (m: EtsyMoney | undefined) => (m && m.divisor ? m.amount / m.divisor : 0);
const round2 = (n: number) => Math.round(n * 100) / 100;
const EXCLUDED = new Set(["canceled", "fully refunded"]);
export const SALES_WINDOW_DAYS = 90;

export function summariseReceipts(receipts: EtsyReceipt[], now = Date.now(), windowDays = SALES_WINDOW_DAYS) {
  const valid = receipts.filter((r) => !EXCLUDED.has((r.status ?? "").toLowerCase()));
  const perListing = new Map<number, { units: number; sales: number }>();
  let units = 0;
  let sales = 0;
  let orders30 = 0;
  let sales30 = 0;
  const cutoff30 = now / 1000 - 30 * 86400;
  const weeks = Math.ceil(windowDays / 7);
  const weekly = Array.from({ length: weeks }, (_, i) => ({ weekStart: new Date(now - (weeks - i) * 7 * 86400000).toISOString(), orders: 0, sales: 0 }));
  for (const r of valid) {
    // Item sales only (excludes shipping and tax), so it lines up with listing prices.
    const items = r.transactions.reduce((s, t) => s + money(t.price) * t.quantity, 0);
    sales += items;
    if (r.created_timestamp >= cutoff30) { orders30++; sales30 += items; }
    const w = weeks - 1 - Math.floor((now / 1000 - r.created_timestamp) / (7 * 86400));
    if (w >= 0 && w < weeks) { weekly[w].orders++; weekly[w].sales += items; }
    for (const t of r.transactions) {
      units += t.quantity;
      if (t.listing_id == null) continue;
      const p = perListing.get(t.listing_id) ?? { units: 0, sales: 0 };
      p.units += t.quantity;
      p.sales += money(t.price) * t.quantity;
      perListing.set(t.listing_id, p);
    }
  }
  return {
    perListing,
    summary: {
      windowDays,
      currency: valid[0]?.grandtotal?.currency_code ?? "USD",
      orders30,
      sales30: round2(sales30),
      orders: valid.length,
      sales: round2(sales),
      units,
      avgOrder: valid.length ? round2(sales / valid.length) : null,
      weekly: weekly.map((w) => ({ ...w, sales: round2(w.sales) })),
      // No buyer names or addresses are read or shown.
      recent: valid.slice(0, 10).map((r) => ({
        id: r.receipt_id,
        date: new Date(r.created_timestamp * 1000).toISOString(),
        items: r.transactions.reduce((s, t) => s + t.quantity, 0),
        total: round2(money(r.grandtotal)),
        shipped: r.is_shipped,
        status: r.status,
      })),
    } satisfies ShopSales,
  };
}

/** Etsy returns titles HTML-encoded ("Slidin&#39;"). */
const decodeEntities = (t: string) => t.replace(/&#39;|&#039;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">");

function toRow(l: EtsyShopListing, sold: { units: number; sales: number } | null | undefined, linked: Map<string, PrintifyLink> | null): ShopListingRow {
  const img = [...(l.images ?? [])].sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0))[0];
  return {
    id: l.listing_id,
    title: decodeEntities(l.title),
    url: l.url,
    image: img?.url_570xN ?? img?.url_170x135 ?? null,
    state: l.state,
    price: money(l.price),
    currency: l.price?.currency_code ?? "USD",
    quantity: l.quantity,
    views: l.views ?? 0,
    favorites: l.num_favorers ?? 0,
    updatedAt: new Date(l.updated_timestamp * 1000).toISOString(),
    createdAt: l.original_creation_timestamp ? new Date(l.original_creation_timestamp * 1000).toISOString() : null,
    tags: l.tags ?? [],
    unitsSold: sold === null ? null : (sold?.units ?? 0),
    sales: sold === null ? null : round2(sold?.sales ?? 0),
    printify: linked ? (linked.has(String(l.listing_id)) ? "linked" : "not_linked") : null,
    sectionId: l.shop_section_id ?? null,
    suggestedSection: sectionFor(linked?.get(String(l.listing_id))?.blank, decodeEntities(l.title)),
  };
}

export class ShopNotConfiguredError extends Error {}

type PrintifyLink = { shopId: number; productId: string; blank: string | null };
const blankNames = new Map<number, string>();

/** Etsy listing id → the Printify product linked to it (in any Etsy-connected Printify shop), with its blank's name. */
async function printifyLinks(): Promise<Map<string, PrintifyLink> | null> {
  if (!isPrintifyEnabled()) return null;
  try {
    const shops = (await listShops()).filter((s) => s.sales_channel === "etsy");
    const links = new Map<string, PrintifyLink>();
    for (const s of shops) {
      const products = (await listProducts(s.id)).filter((p) => p.external?.id);
      const missing = [...new Set(products.map((p) => p.blueprint_id))].filter((id) => !blankNames.has(id));
      await Promise.all(missing.map((id) => getBlueprint(id).then((b) => blankNames.set(id, b.title)).catch(() => undefined)));
      for (const p of products) links.set(String(p.external!.id), { shopId: s.id, productId: p.id, blank: blankNames.get(p.blueprint_id) ?? null });
    }
    return links;
  } catch (e) {
    console.error("Printify link check failed", e);
    return null; // don't guess: show no Printify column rather than a wrong one
  }
}

export const canEditListings = (conn: EtsyConnection | null) => !!conn?.scopes.includes("listings_w");
export const canOrganize = (conn: EtsyConnection | null) => canEditListings(conn) && !!conn?.scopes.includes("shops_w");

/**
 * Deactivates the given ACTIVE listings of the connected shop. Only called from
 * an explicit, confirmed user action. Returns per-listing results.
 */
export async function deactivateShopListings(repo: Repository, listingIds: number[], deletePrintify = false) {
  const conn = await getEtsyConnection(repo);
  if (!conn) throw new EtsyApiError("Connect your Etsy shop first.", 401);
  if (!canEditListings(conn)) throw new EtsyApiError("Reconnect Etsy to allow MerchFlow to deactivate listings.", 403);
  const active = new Set((await getShopListings(conn.shopId, conn.accessToken, ["active"])).map((l) => l.listing_id));
  const links = deletePrintify ? await printifyLinks() : null;
  const results: { id: number; ok: boolean; error?: string; printifyDeleted?: boolean }[] = [];
  for (const id of listingIds) {
    if (!active.has(id)) { results.push({ id, ok: false, error: "Not an active listing in your shop." }); continue; }
    try {
      const l = await deactivateListing(conn.shopId, id, conn.accessToken);
      const ok = l.state === "inactive";
      // Only remove the Printify product once Etsy has really taken the listing down.
      let printifyDeleted: boolean | undefined;
      const link = links?.get(String(id));
      if (ok && link) printifyDeleted = await deleteProduct(link.shopId, link.productId).then(() => true, () => false);
      results.push({ id, ok, printifyDeleted, error: ok ? undefined : `Etsy reports it as ${l.state}.` });
    } catch (e) {
      results.push({ id, ok: false, error: e instanceof Error ? e.message : "Failed" });
    }
  }
  return results;
}

/** Loads the shop overview: public data always; orders, drafts and inactive listings when connected. */
export async function loadShopDashboard(repo: Repository): Promise<ShopDashboard> {
  if (!isEtsyMarketEnabled()) throw new ShopNotConfiguredError("Etsy app keys are not configured.");
  const rec = await repo.credentials.get("etsy");
  const conn = await getEtsyConnection(repo);
  const shopId = conn?.shopId ?? (Number(config.etsy.shopId) || null);
  if (!shopId) throw new ShopNotConfiguredError("Connect your Etsy shop to see it here.");

  const [shop, linked, sectionList] = await Promise.all([getShop(shopId), printifyLinks(), getSections(shopId).catch(() => [])]);
  let listings: EtsyShopListing[];
  let sales: ShopSales | null = null;
  let perListing: Map<number, { units: number; sales: number }> | null = null;

  if (conn) {
    const since = Math.floor(Date.now() / 1000) - SALES_WINDOW_DAYS * 86400;
    const [all, receipts] = await Promise.all([
      getShopListings(shopId, conn.accessToken, ["active", "draft", "inactive", "sold_out", "expired"]),
      getReceipts(shopId, conn.accessToken, since),
    ]);
    listings = await attachImages(all);
    const s = summariseReceipts(receipts);
    sales = s.summary;
    perListing = s.perListing;
  } else {
    listings = await attachImages(await getActiveListings(shopId));
  }

  return {
    shop: {
      id: shop.shop_id,
      name: shop.shop_name,
      url: shop.url,
      icon: shop.icon_url_fullxfull,
      currency: shop.currency_code,
      activeListings: shop.listing_active_count,
      favorites: shop.num_favorers,
      totalSold: shop.transaction_sold_count,
      reviewAverage: shop.review_average,
      reviewCount: shop.review_count,
      onVacation: shop.is_vacation,
    },
    listings: listings.map((l) => toRow(l, perListing ? (perListing.get(l.listing_id) ?? { units: 0, sales: 0 }) : null, linked)),
    connection: { connected: !!conn, connectedAt: conn?.connectedAt, needsReconnect: !conn && rec?.status === "error", canEdit: canEditListings(conn), canOrganize: canOrganize(conn) },
    sections: sectionList.map((x) => ({ id: x.shop_section_id, title: x.title, count: x.active_listing_count })),
    sales,
    fetchedAt: new Date().toISOString(),
  };
}

/**
 * Files the given active listings into shop sections by product type, creating
 * any missing sections. Only called from an explicit, confirmed user action.
 */
export async function organizeIntoSections(repo: Repository, plan: { listingId: number; section: string }[]) {
  const conn = await getEtsyConnection(repo);
  if (!conn) throw new EtsyApiError("Connect your Etsy shop first.", 401);
  if (!canOrganize(conn)) throw new EtsyApiError("Reconnect Etsy to allow MerchFlow to manage shop sections.", 403);
  const sections = new Map((await getSections(conn.shopId)).map((x) => [x.title.toLowerCase(), x.shop_section_id]));
  const created: string[] = [];
  const results: { id: number; ok: boolean; section: string; error?: string }[] = [];
  for (const { listingId, section } of plan) {
    try {
      let sid = sections.get(section.toLowerCase());
      if (!sid) {
        sid = (await createSection(conn.shopId, section, conn.accessToken)).shop_section_id;
        sections.set(section.toLowerCase(), sid);
        created.push(section);
      }
      await setListingSection(conn.shopId, listingId, sid, conn.accessToken);
      results.push({ id: listingId, ok: true, section });
    } catch (e) {
      results.push({ id: listingId, ok: false, section, error: e instanceof Error ? e.message : "Failed" });
    }
  }
  return { created, results };
}

const MAX_PHOTOS = 10; // Etsy's limit per listing

/**
 * Replaces the photos of the given ACTIVE, Printify-linked listings with the
 * product's current Printify mockups (the ones selected for publishing, main
 * one first). Each upload overwrites the photo at that position; any extra old
 * photos after the last new one are removed. Only called from an explicit,
 * confirmed user action. Titles, prices and everything else stay as they are.
 */
export async function replaceListingPhotos(repo: Repository, listingIds: number[]) {
  const conn = await getEtsyConnection(repo);
  if (!conn) throw new EtsyApiError("Connect your Etsy shop first.", 401);
  if (!canEditListings(conn)) throw new EtsyApiError("Reconnect Etsy to allow MerchFlow to change listings.", 403);
  const links = await printifyLinks();
  if (!links) throw new EtsyApiError("Printify isn't connected, so there are no mockups to copy.", 409);
  const active = new Set((await getShopListings(conn.shopId, conn.accessToken, ["active"])).map((l) => l.listing_id));
  const results: { id: number; ok: boolean; photos?: number; removed?: number; leftOver?: number; error?: string }[] = [];
  for (const id of listingIds) {
    const link = links.get(String(id));
    if (!active.has(id)) { results.push({ id, ok: false, error: "Not an active listing in your shop." }); continue; }
    if (!link) { results.push({ id, ok: false, error: "Not linked to a Printify product." }); continue; }
    try {
      const product = await getProduct(link.shopId, link.productId);
      const picked = (product.images ?? []).filter((i) => i.is_selected_for_publishing !== false);
      const ordered = [...picked.filter((i) => i.is_default), ...picked.filter((i) => !i.is_default)].slice(0, MAX_PHOTOS);
      if (!ordered.length) { results.push({ id, ok: false, error: "The Printify product has no mockups selected." }); continue; }
      // Download everything first so a failed download never leaves a half-replaced listing.
      const files = await Promise.all(
        ordered.map(async (img, i) => {
          const res = await fetch(img.src, { cache: "no-store" });
          if (!res.ok) throw new Error(`Couldn't download Printify mockup ${i + 1} (${res.status}).`);
          return Buffer.from(await res.arrayBuffer());
        }),
      );
      for (let i = 0; i < files.length; i++) await uploadListingImage(conn.shopId, id, conn.accessToken, files[i], `${link.productId}-${i + 1}.jpg`, i + 1);
      // Extra old photos after the new ones: best effort, the new photos are already in place.
      let removed = 0;
      let leftOver = 0;
      for (const old of (await getListingImages(id).catch(() => [])).filter((x) => x.rank > files.length)) {
        try {
          await deleteListingImage(conn.shopId, id, old.listing_image_id, conn.accessToken);
          removed++;
        } catch {
          leftOver++;
        }
      }
      results.push({ id, ok: true, photos: files.length, removed, leftOver });
    } catch (e) {
      results.push({ id, ok: false, error: e instanceof Error ? e.message : "Failed" });
      if (e instanceof EtsyApiError && (e.status === 401 || e.status === 403 || e.status === 429)) break;
    }
  }
  return results;
}

export interface TitleChange {
  listingId: number;
  title?: string;
  tags?: string[];
}

/**
 * AI suggestions for better titles (and optionally tags) for active listings.
 * Read-only: nothing is changed on Etsy or Printify.
 */
export async function suggestListingTitles(repo: Repository, listingIds: number[], withTags: boolean, carCodes = false) {
  const conn = await getEtsyConnection(repo);
  if (!conn) throw new EtsyApiError("Connect your Etsy shop first.", 401);
  const wanted = new Set(listingIds);
  const listings = (await getShopListings(conn.shopId, conn.accessToken, ["active"])).filter((l) => wanted.has(l.listing_id));
  const links = carCodes ? null : await printifyLinks();
  const { getAIProvider, describeAIError } = await import("../ai");
  const { stripOtherProducts } = await import("../names");
  const items = listings.map((l) => ({
    id: l.listing_id,
    title: l.title,
    tags: l.tags ?? [],
    product: links?.get(String(l.listing_id))?.blank ?? sectionFor(l.title),
    description: (l.description ?? "").replace(/\s+/g, " "),
    image: [...(l.images ?? [])].sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99))[0]?.url_570xN ?? null,
  }));
  let out;
  try {
    out = await getAIProvider().suggestTitles(items, { withTags: withTags && !carCodes, carCodes });
  } catch (e) {
    throw new EtsyApiError(describeAIError(e), 502);
  }
  // Same guard as for new listings: never another product's name in the title.
  const { PRODUCT_TYPES } = await import("../types");
  if (carCodes) return out;
  return out.map((s) => {
    const src = items.find((i) => i.id === s.id);
    const own = PRODUCT_TYPES.find((p) => src && new RegExp(p.label.split(" /")[0], "i").test(`${src.product} ${src.title}`))?.id;
    return { ...s, title: own ? stripOtherProducts(s.title, own) : s.title };
  });
}

/**
 * Saves new titles/tags to Etsy for active listings, then mirrors them on the
 * linked Printify product (so a later Printify publish doesn't bring the old
 * title back) and on MerchFlow's own listing copy. Only called from an
 * explicit, confirmed user action.
 */
export async function updateListingTitles(repo: Repository, changes: TitleChange[]) {
  const conn = await getEtsyConnection(repo);
  if (!conn) throw new EtsyApiError("Connect your Etsy shop first.", 401);
  if (!canEditListings(conn)) throw new EtsyApiError("Reconnect Etsy to allow MerchFlow to change listings.", 403);
  const active = new Set((await getShopListings(conn.shopId, conn.accessToken, ["active"])).map((l) => l.listing_id));
  const links = await printifyLinks();
  const workflows = await repo.workflows.list();
  const results: { id: number; ok: boolean; printify?: boolean; error?: string }[] = [];
  for (const c of changes) {
    const title = c.title?.trim().replace(/\s+/g, " ");
    const tags = c.tags ? [...new Set(c.tags.map((t) => t.trim().toLowerCase()).filter(Boolean))].slice(0, 13) : undefined;
    if (!active.has(c.listingId)) { results.push({ id: c.listingId, ok: false, error: "Not an active listing in your shop." }); continue; }
    const problem = title !== undefined ? titleProblem(title) : null;
    if (problem) { results.push({ id: c.listingId, ok: false, error: problem }); continue; }
    if (tags?.some((t) => t.length > 20)) { results.push({ id: c.listingId, ok: false, error: "Tags can be at most 20 characters." }); continue; }
    try {
      await updateListingText(conn.shopId, c.listingId, conn.accessToken, { title, tags });
    } catch (e) {
      results.push({ id: c.listingId, ok: false, error: e instanceof Error ? e.message : "Failed" });
      if (e instanceof EtsyApiError && (e.status === 401 || e.status === 403 || e.status === 429)) break;
      continue;
    }
    // Mirror on Printify and in MerchFlow (best effort: Etsy already has the new text).
    let printify: boolean | undefined;
    const link = links?.get(String(c.listingId));
    if (link) printify = await updateProduct(link.shopId, link.productId, { ...(title ? { title } : {}), ...(tags ? { tags } : {}) }).then(() => true, () => false);
    const wf = link && workflows.find((w) => w.steps.find((s) => s.key === "etsy_draft")?.ref?.productId === link.productId);
    if (wf?.listingId) await repo.listings.update(wf.listingId, { ...(title ? { etsyTitle: title } : {}), ...(tags ? { etsyTags: tags } : {}), updatedAt: new Date().toISOString() }).catch(() => null);
    results.push({ id: c.listingId, ok: true, printify });
  }
  return results;
}
