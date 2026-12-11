import "server-only";
import { config } from "../config";

/**
 * Thin Printify REST client (https://api.printify.com/v1). Server-only: the
 * personal access token comes from PRINT_PROVIDER_API_KEY and never reaches
 * the browser. Nothing here publishes on its own — `publishProduct` is only
 * called from a route that requires explicit user confirmation.
 */
const BASE = "https://api.printify.com/v1";

export class PrintifyApiError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

export interface PrintifyShop {
  id: number;
  title: string;
  sales_channel: string;
}

export interface PrintifyImageRef {
  id: string;
  x: number;
  y: number;
  scale: number;
  angle: number;
  name?: string;
  type?: string;
  height?: number;
  width?: number;
}
export interface PrintifyPlaceholder {
  position: string;
  images: PrintifyImageRef[];
}
export interface PrintifyPrintArea {
  variant_ids: number[];
  placeholders: PrintifyPlaceholder[];
  background?: string;
}
export interface PrintifyVariant {
  id: number;
  title?: string;
  price: number; // cents
  cost?: number; // cents
  is_enabled: boolean;
  is_available?: boolean;
}
export interface PrintifyProduct {
  id: string;
  title: string;
  description: string;
  tags: string[];
  blueprint_id: number;
  print_provider_id: number;
  visible?: boolean;
  is_locked?: boolean;
  external?: { id: string; handle?: string } | null;
  variants: PrintifyVariant[];
  print_areas: PrintifyPrintArea[];
  images?: { src: string; is_default?: boolean; position?: string; is_selected_for_publishing?: boolean; variant_ids?: number[] }[];
  created_at?: string;
}
export interface PrintifyUpload {
  id: string;
  file_name: string;
  height: number;
  width: number;
  preview_url: string;
}

async function call<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  if (!config.print.apiKey) throw new PrintifyApiError("Printify isn't connected (PRINT_PROVIDER_API_KEY is empty).", 400);
  const res = await fetch(`${BASE}${path}`, {
    method: init.method ?? "GET",
    headers: {
      Authorization: `Bearer ${config.print.apiKey}`,
      "Content-Type": "application/json",
      Accept: "application/json",
      "User-Agent": "MerchFlowStudio",
    },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    cache: "no-store",
  });
  const text = await res.text();
  const data = text ? (JSON.parse(text) as unknown) : null;
  if (!res.ok) {
    if (res.status === 401 || res.status === 403) throw new PrintifyApiError(`Printify rejected the token (${res.status}). Check PRINT_PROVIDER_API_KEY and its scopes.`, res.status);
    if (res.status === 429) throw new PrintifyApiError("Printify rate limit reached. Wait a minute and try again.", 429);
    const d = data as { message?: string; error?: string; errors?: { reason?: string } } | null;
    const reason = d?.errors?.reason ?? d?.message ?? d?.error ?? "";
    throw new PrintifyApiError(`Printify API error ${res.status}${reason ? `: ${reason}` : ""}`, res.status);
  }
  return data as T;
}

export const listShops = () => call<PrintifyShop[]>("/shops.json");

export async function listProducts(shopId: number, limit = 50): Promise<PrintifyProduct[]> {
  const out: PrintifyProduct[] = [];
  for (let page = 1; page <= 20; page++) {
    const r = await call<{ data: PrintifyProduct[]; last_page: number }>(`/shops/${shopId}/products.json?limit=${limit}&page=${page}`);
    out.push(...r.data);
    if (page >= r.last_page) break;
  }
  return out;
}

export const getProduct = (shopId: number, productId: string) => call<PrintifyProduct>(`/shops/${shopId}/products/${encodeURIComponent(productId)}.json`);

/** Print area sizes (px) per position for a blueprint + print provider, from the first variant that lists them. */
export async function getPrintAreaSizes(blueprintId: number, printProviderId: number): Promise<Record<string, { width: number; height: number }>> {
  const r = await call<{ variants: { placeholders?: { position: string; width: number; height: number }[] }[] }>(
    `/catalog/blueprints/${blueprintId}/print_providers/${printProviderId}/variants.json`,
  );
  const out: Record<string, { width: number; height: number }> = {};
  for (const v of r.variants) for (const p of v.placeholders ?? []) out[p.position] ??= { width: p.width, height: p.height };
  return out;
}

export const getBlueprint = (id: number) => call<{ id: number; title: string; brand?: string; model?: string }>(`/catalog/blueprints/${id}.json`);

/** Upload artwork to the Printify media library, either from a public URL or as base64 contents. */
export function uploadImage(fileName: string, source: { url: string } | { contents: Buffer }) {
  const body = "url" in source ? { file_name: fileName, url: source.url } : { file_name: fileName, contents: source.contents.toString("base64") };
  return call<PrintifyUpload>("/uploads/images.json", { method: "POST", body });
}

export interface CreateProductInput {
  title: string;
  description: string;
  tags: string[];
  blueprint_id: number;
  print_provider_id: number;
  variants: { id: number; price: number; is_enabled: boolean }[];
  print_areas: { variant_ids: number[]; placeholders: { position: string; images: { id: string; x: number; y: number; scale: number; angle: number }[] }[] }[];
}

/** Creates an UNPUBLISHED product in the Printify shop (nothing appears on Etsy). */
export const createProduct = (shopId: number, input: CreateProductInput) => call<PrintifyProduct>(`/shops/${shopId}/products.json`, { method: "POST", body: input });

/** Pushes the product to the shop's sales channel (Etsy). Only call after explicit user confirmation. */
export const publishProduct = (shopId: number, productId: string) =>
  call<unknown>(`/shops/${shopId}/products/${encodeURIComponent(productId)}/publish.json`, {
    method: "POST",
    body: { title: true, description: true, images: true, variants: true, tags: true, keyFeatures: true, shipping_template: true },
  });

// ── Catalog (blanks) ─────────────────────────────────────────

export interface CatalogBlueprint {
  id: number;
  title: string;
  brand?: string;
  model?: string;
  images?: string[];
}
export interface CatalogVariant {
  id: number;
  title: string;
  options: Record<string, string>;
  placeholders: { position: string; width: number; height: number }[];
}

let blueprintCache: { at: number; list: CatalogBlueprint[] } | null = null;
/** The whole Printify catalog (~3,000 blanks), cached for 6 hours per server instance. */
export async function listBlueprints(): Promise<CatalogBlueprint[]> {
  if (blueprintCache && Date.now() - blueprintCache.at < 6 * 3600_000) return blueprintCache.list;
  const list = await call<CatalogBlueprint[]>("/catalog/blueprints.json");
  blueprintCache = { at: Date.now(), list };
  return list;
}

export const listBlueprintProviders = (blueprintId: number) => call<{ id: number; title: string }[]>(`/catalog/blueprints/${blueprintId}/print_providers.json`);

export const listCatalogVariants = (blueprintId: number, providerId: number) =>
  call<{ id: number; title: string; variants: CatalogVariant[] }>(`/catalog/blueprints/${blueprintId}/print_providers/${providerId}/variants.json`);

/** Updates an existing (unpublished) product, e.g. its variant prices. */
export const updateProduct = (shopId: number, productId: string, body: Partial<CreateProductInput>) =>
  call<PrintifyProduct>(`/shops/${shopId}/products/${encodeURIComponent(productId)}.json`, { method: "PUT", body });

/** Deletes a product from the Printify shop (it does not touch the Etsy listing). */
export const deleteProduct = (shopId: number, productId: string) => call<unknown>(`/shops/${shopId}/products/${encodeURIComponent(productId)}.json`, { method: "DELETE" });
