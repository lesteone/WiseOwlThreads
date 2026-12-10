import "server-only";
import { config, isEtsyMarketEnabled, isPrintifyEnabled } from "../config";
import { decrypt, encrypt } from "../crypto";
import type { Repository } from "../db";
import { EtsyApiError } from "../integrations/etsy-market";
import { listProducts, listShops } from "../integrations/printify";
import {
  attachImages,
  deactivateListing,
  getActiveListings,
  getReceipts,
  getShop,
  getShopListings,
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
  connection: { connected: boolean; connectedAt?: string; needsReconnect?: boolean; canEdit?: boolean };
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

function toRow(l: EtsyShopListing, sold: { units: number; sales: number } | null | undefined, linked: Set<string> | null): ShopListingRow {
  const img = [...(l.images ?? [])].sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0))[0];
  return {
    id: l.listing_id,
    title: l.title,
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
  };
}

export class ShopNotConfiguredError extends Error {}

/** Etsy listing ids that a Printify product (in any Etsy-connected Printify shop) is linked to. */
async function printifyLinkedListingIds(): Promise<Set<string> | null> {
  if (!isPrintifyEnabled()) return null;
  try {
    const shops = (await listShops()).filter((s) => s.sales_channel === "etsy");
    const ids = new Set<string>();
    for (const s of shops) for (const p of await listProducts(s.id)) if (p.external?.id) ids.add(String(p.external.id));
    return ids;
  } catch (e) {
    console.error("Printify link check failed", e);
    return null; // don't guess: show no Printify column rather than a wrong one
  }
}

export const canEditListings = (conn: EtsyConnection | null) => !!conn?.scopes.includes("listings_w");

/**
 * Deactivates the given ACTIVE listings of the connected shop. Only called from
 * an explicit, confirmed user action. Returns per-listing results.
 */
export async function deactivateShopListings(repo: Repository, listingIds: number[]) {
  const conn = await getEtsyConnection(repo);
  if (!conn) throw new EtsyApiError("Connect your Etsy shop first.", 401);
  if (!canEditListings(conn)) throw new EtsyApiError("Reconnect Etsy to allow MerchFlow to deactivate listings.", 403);
  const active = new Set((await getShopListings(conn.shopId, conn.accessToken, ["active"])).map((l) => l.listing_id));
  const results: { id: number; ok: boolean; error?: string }[] = [];
  for (const id of listingIds) {
    if (!active.has(id)) { results.push({ id, ok: false, error: "Not an active listing in your shop." }); continue; }
    try {
      const l = await deactivateListing(conn.shopId, id, conn.accessToken);
      results.push({ id, ok: l.state === "inactive", error: l.state === "inactive" ? undefined : `Etsy reports it as ${l.state}.` });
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

  const [shop, linked] = await Promise.all([getShop(shopId), printifyLinkedListingIds()]);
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
    connection: { connected: !!conn, connectedAt: conn?.connectedAt, needsReconnect: !conn && rec?.status === "error", canEdit: canEditListings(conn) },
    sales,
    fetchedAt: new Date().toISOString(),
  };
}
