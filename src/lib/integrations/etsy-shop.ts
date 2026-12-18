import "server-only";
import { createHash, randomBytes } from "crypto";
import { config } from "../config";
import { EtsyApiError } from "./etsy-market";

/**
 * Etsy Open API v3 — the seller's own shop. Public shop data needs only the app
 * key; orders, drafts and inactive listings need an OAuth 2.0 (PKCE) token the
 * shop owner grants. Reads shop data; the only writes are deactivating a listing
 * and filing listings into shop sections (listings_w, shops_w), each only when the
 * user explicitly asks for it.
 */
const API = "https://api.etsy.com/v3";
export const ETSY_SCOPES = ["shops_r", "shops_w", "listings_r", "listings_w", "transactions_r"];

export interface EtsyMoney {
  amount: number;
  divisor: number;
  currency_code: string;
}
export interface EtsyShop {
  shop_id: number;
  shop_name: string;
  user_id: number;
  url: string;
  currency_code: string;
  listing_active_count: number;
  num_favorers: number;
  transaction_sold_count: number;
  review_average: number | null;
  review_count: number | null;
  icon_url_fullxfull: string | null;
  is_vacation: boolean;
}
export interface EtsyImage {
  listing_id: number;
  url_170x135: string;
  url_570xN: string;
  url_fullxfull?: string;
  rank?: number;
}
export interface EtsyShopListing {
  listing_id: number;
  shop_section_id?: number | null;
  title: string;
  state: string;
  url: string;
  price: EtsyMoney;
  quantity: number;
  views: number;
  num_favorers: number;
  tags: string[];
  description?: string;
  updated_timestamp: number;
  original_creation_timestamp?: number;
  images?: EtsyImage[];
}
export interface EtsyTransaction {
  listing_id: number | null;
  title: string;
  quantity: number;
  price: EtsyMoney;
}
export interface EtsyReceipt {
  receipt_id: number;
  status: string;
  is_shipped: boolean;
  created_timestamp: number;
  grandtotal: EtsyMoney;
  transactions: EtsyTransaction[];
}
export interface EtsyTokens {
  access_token: string;
  refresh_token: string;
  expires_at: number; // epoch ms
}

function headers(accessToken?: string): Record<string, string> {
  const h: Record<string, string> = { "x-api-key": `${config.etsy.apiKey}:${config.etsy.secret}`, Accept: "application/json" };
  if (accessToken) h.Authorization = `Bearer ${accessToken}`;
  return h;
}

async function get<T>(path: string, accessToken?: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API}${path}`, { ...init, headers: { ...headers(accessToken), ...(init?.headers as Record<string, string>) }, cache: "no-store" });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string; error_description?: string };
    const reason = body.error_description ?? body.error ?? "";
    if (res.status === 401) throw new EtsyApiError(`Etsy rejected the request (401)${reason ? `: ${reason}` : ""}`, 401);
    if (res.status === 403) throw new EtsyApiError(`Etsy denied access (403)${reason ? `: ${reason}` : ""}`, 403);
    if (res.status === 429) throw new EtsyApiError("Etsy rate limit reached. Wait a minute and try again.", 429);
    throw new EtsyApiError(`Etsy API error ${res.status}${reason ? `: ${reason}` : ""}`, res.status);
  }
  return (await res.json()) as T;
}

// ── Public (app key only) ────────────────────────────────────

export const getShop = (shopId: number) => get<EtsyShop>(`/application/shops/${shopId}`);

/** Active listings, up to 300. */
export async function getActiveListings(shopId: number): Promise<EtsyShopListing[]> {
  const out: EtsyShopListing[] = [];
  for (let offset = 0; offset < 300; offset += 100) {
    let r: { count: number; results: EtsyShopListing[] };
    try {
      r = await get<{ count: number; results: EtsyShopListing[] }>(`/application/shops/${shopId}/listings/active?limit=100&offset=${offset}`);
    } catch (e) {
      // Without the shop connected, Etsy only pages through the first 100.
      if (offset > 0 && e instanceof EtsyApiError && e.status === 400) break;
      throw e;
    }
    out.push(...r.results);
    if (out.length >= r.count || r.results.length < 100) break;
  }
  return out;
}

/** Adds `images` to listings that lack them (batch endpoint, 100 ids per call). */
/** Which of these listing ids are currently active on Etsy (batch endpoint, works without the shop connected). */
export async function activeListingIds(ids: string[]): Promise<Set<string>> {
  const out = new Set<string>();
  const uniq = [...new Set(ids)].filter((id) => /^\d+$/.test(id));
  for (let i = 0; i < uniq.length; i += 100) {
    const r = await get<{ results: { listing_id: number; state?: string }[] }>(`/application/listings/batch?listing_ids=${uniq.slice(i, i + 100).join(",")}`);
    for (const l of r.results) if (!l.state || l.state === "active") out.add(String(l.listing_id));
  }
  return out;
}

export async function attachImages(listings: EtsyShopListing[]): Promise<EtsyShopListing[]> {
  const missing = listings.filter((l) => !l.images?.length).map((l) => l.listing_id);
  const images = new Map<number, EtsyImage[]>();
  for (let i = 0; i < missing.length; i += 100) {
    const ids = missing.slice(i, i + 100).join(",");
    const r = await get<{ results: { listing_id: number; images?: EtsyImage[] }[] }>(`/application/listings/batch?listing_ids=${ids}&includes=Images`);
    for (const l of r.results) if (l.images) images.set(l.listing_id, l.images);
  }
  return listings.map((l) => (l.images?.length ? l : { ...l, images: images.get(l.listing_id) ?? [] }));
}

// ── OAuth 2.0 with PKCE ──────────────────────────────────────

export function createPkce() {
  const verifier = randomBytes(48).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const state = randomBytes(24).toString("base64url");
  return { verifier, challenge, state };
}

export function authorizeUrl(redirectUri: string, state: string, challenge: string) {
  const q = new URLSearchParams({
    response_type: "code",
    redirect_uri: redirectUri,
    scope: ETSY_SCOPES.join(" "),
    client_id: config.etsy.apiKey,
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
  });
  // Encode spaces as %20 (not "+") in the scope list, as in Etsy's examples.
  return `https://www.etsy.com/oauth/connect?${q.toString().replace(/\+/g, "%20")}`;
}

async function tokenRequest(params: Record<string, string>): Promise<EtsyTokens> {
  const res = await fetch(`${API}/public/oauth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams({ client_id: config.etsy.apiKey, ...params }),
    cache: "no-store",
  });
  const body = (await res.json().catch(() => ({}))) as { access_token?: string; refresh_token?: string; expires_in?: number; error?: string; error_description?: string };
  if (!res.ok || !body.access_token || !body.refresh_token) {
    throw new EtsyApiError(`Etsy sign-in failed${body.error_description ? `: ${body.error_description}` : body.error ? `: ${body.error}` : ` (${res.status})`}`, res.status || 400);
  }
  return { access_token: body.access_token, refresh_token: body.refresh_token, expires_at: Date.now() + (body.expires_in ?? 3600) * 1000 };
}

export const exchangeCode = (code: string, verifier: string, redirectUri: string) =>
  tokenRequest({ grant_type: "authorization_code", redirect_uri: redirectUri, code, code_verifier: verifier });

export const refreshTokens = (refreshToken: string) => tokenRequest({ grant_type: "refresh_token", refresh_token: refreshToken });

/** Etsy access tokens are prefixed with the numeric user id: "12345678.abc…". */
export const userIdFromToken = (accessToken: string) => Number(accessToken.split(".")[0]) || null;

// ── Private (OAuth) ──────────────────────────────────────────

export async function getShopForUser(userId: number, accessToken: string): Promise<EtsyShop> {
  const r = await get<EtsyShop | { count: number; results: EtsyShop[] }>(`/application/users/${userId}/shops`, accessToken);
  const shop = "results" in r ? r.results[0] : r;
  if (!shop?.shop_id) throw new EtsyApiError("This Etsy account doesn't have a shop.", 404);
  return shop;
}

/** All listings in the given states (active, inactive, draft, sold_out, expired), up to 300 each. */
export async function getShopListings(shopId: number, accessToken: string, states: string[]): Promise<EtsyShopListing[]> {
  const out: EtsyShopListing[] = [];
  for (const state of states) {
    for (let offset = 0; offset < 300; offset += 100) {
      const r = await get<{ count: number; results: EtsyShopListing[] }>(`/application/shops/${shopId}/listings?state=${state}&limit=100&offset=${offset}&includes=Images`, accessToken);
      out.push(...r.results);
      if (offset + r.results.length >= r.count || r.results.length < 100) break;
    }
  }
  return out;
}

/** Receipts (orders) created after `sinceSec`, newest first, up to `max`. */
export async function getReceipts(shopId: number, accessToken: string, sinceSec: number, max = 1000): Promise<EtsyReceipt[]> {
  const out: EtsyReceipt[] = [];
  for (let offset = 0; offset < max; offset += 100) {
    const r = await get<{ count: number; results: EtsyReceipt[] }>(
      `/application/shops/${shopId}/receipts?limit=100&offset=${offset}&min_created=${sinceSec}&sort_on=created&sort_order=desc`,
      accessToken,
    );
    out.push(...r.results);
    if (offset + r.results.length >= r.count || r.results.length < 100) break;
  }
  return out;
}

/**
 * Sets an existing listing to "inactive" (hidden from buyers, kept in Shop
 * Manager with its photos and reviews; the owner can reactivate it on Etsy).
 * Needs the listings_w scope.
 */
export const deactivateListing = (shopId: number, listingId: number, accessToken: string) =>
  get<EtsyShopListing>(`/application/shops/${shopId}/listings/${listingId}`, accessToken, {
    method: "PATCH",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ state: "inactive" }),
  });

/** Changes an existing listing's title and/or tags (listings_w). Everything else stays as it is. */
export function updateListingText(shopId: number, listingId: number, accessToken: string, change: { title?: string; tags?: string[] }) {
  const body = new URLSearchParams();
  if (change.title !== undefined) body.set("title", change.title);
  if (change.tags !== undefined) body.set("tags", change.tags.join(","));
  return get<EtsyShopListing>(`/application/shops/${shopId}/listings/${listingId}`, accessToken, {
    method: "PATCH",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
}

export interface EtsySection {
  shop_section_id: number;
  title: string;
  rank: number;
  active_listing_count: number;
}

/** Shop sections (the categories buyers see in the shop). Public. */
export const getSections = async (shopId: number) => (await get<{ results: EtsySection[] }>(`/application/shops/${shopId}/sections`)).results;

/** Creates a shop section (shops_w). Etsy titles are at most 24 characters. */
export const createSection = (shopId: number, title: string, accessToken: string) =>
  get<EtsySection>(`/application/shops/${shopId}/sections`, accessToken, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ title: title.slice(0, 24) }),
  });

/** Files a listing into a shop section (listings_w). */
export const setListingSection = (shopId: number, listingId: number, sectionId: number, accessToken: string) =>
  get<EtsyShopListing>(`/application/shops/${shopId}/listings/${listingId}`, accessToken, {
    method: "PATCH",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ shop_section_id: String(sectionId) }),
  });

// ── Listing photos (listings_w) ──────────────────────────────

export interface EtsyListingImage {
  listing_image_id: number;
  rank: number;
  created_timestamp: number;
}

export const getListingImages = async (listingId: number) => (await get<{ results: EtsyListingImage[] }>(`/application/listings/${listingId}/images`)).results;

/** Uploads a photo at `rank`, replacing the photo already in that position. */
export function uploadListingImage(shopId: number, listingId: number, accessToken: string, data: Buffer, fileName: string, rank: number) {
  const form = new FormData();
  form.append("image", new Blob([new Uint8Array(data)], { type: "image/jpeg" }), fileName);
  form.append("rank", String(rank));
  form.append("overwrite", "true");
  return get<EtsyListingImage>(`/application/shops/${shopId}/listings/${listingId}/images`, accessToken, { method: "POST", body: form });
}

export async function deleteListingImage(shopId: number, listingId: number, imageId: number, accessToken: string) {
  const res = await fetch(`${API}/application/shops/${shopId}/listings/${listingId}/images/${imageId}`, { method: "DELETE", headers: headers(accessToken), cache: "no-store" });
  if (!res.ok && res.status !== 404) throw new EtsyApiError(`Etsy couldn't remove an old photo (${res.status}).`, res.status);
}
