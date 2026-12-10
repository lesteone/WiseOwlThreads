import "server-only";
import type { Repository } from "../db";
import {
  createProduct,
  getProduct,
  listBlueprintProviders,
  listBlueprints,
  listCatalogVariants,
  updateProduct,
  uploadImage,
  type CatalogVariant,
} from "../integrations/printify";
import { productInfo, type ProductType } from "../types";
import { UserFacingError } from "./designs";

/** Printify allows at most 100 variants per product. */
const MAX_VARIANTS = 100;
const isLabel = (position: string) => /neck|label|tag/i.test(position);

/** Ranks catalog blanks by how many search words their title/brand/model contain. */
export async function searchCatalog(query: string, limit = 40) {
  const words = query.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 1);
  if (!words.length) return [];
  const list = await listBlueprints();
  return list
    .map((b) => {
      const title = b.title.toLowerCase();
      const hay = `${title} ${b.brand ?? ""} ${b.model ?? ""}`.toLowerCase();
      const hits = words.filter((w) => hay.includes(w) || hay.includes(w.replace(/s$/, ""))).length;
      return { b, score: hits * 10 + (words.every((w) => title.includes(w.replace(/s$/, ""))) ? 5 : 0) - title.length / 100 };
    })
    .filter((x) => x.score >= 10 * Math.ceil(words.length / 2))
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ b }) => ({ id: b.id, title: b.title.replace(/\\/g, "/"), brand: b.brand ?? "", model: b.model ?? "", image: b.images?.[0] ?? null }));
}

function summarise(variants: CatalogVariant[]) {
  const options: Record<string, string[]> = {};
  for (const v of variants) for (const [k, val] of Object.entries(v.options)) if (!(options[k] ??= []).includes(val)) options[k].push(val);
  const positions: Record<string, { width: number; height: number }> = {};
  for (const v of variants) for (const p of v.placeholders) positions[p.position] ??= { width: p.width, height: p.height };
  return { options, positions: Object.entries(positions).map(([position, s]) => ({ position, ...s })) };
}

/** Print providers that make this blank, with their colours/sizes and print areas. */
export async function blueprintOptions(blueprintId: number) {
  const providers = (await listBlueprintProviders(blueprintId)).slice(0, 10);
  const out = await Promise.all(
    providers.map(async (p) => {
      try {
        const r = await listCatalogVariants(blueprintId, p.id);
        return { id: p.id, title: p.title, variantCount: r.variants.length, ...summarise(r.variants) };
      } catch {
        return null;
      }
    }),
  );
  return out.filter((x): x is NonNullable<typeof x> => !!x && x.variantCount > 0);
}

/** Price in cents ending in .99, at `markup` × cost and at least $3 above cost. */
export const priceFor = (costCents: number, markup: number) => Math.max(Math.ceil((costCents * markup) / 100) * 100 - 1, costCents + 300);

/** "MERCHFLOW TEMPLATE" placeholder art, shaped like the print area. */
async function placeholderPng(width: number, height: number) {
  const sharp = (await import("sharp")).default;
  const w = 1200;
  const h = Math.max(300, Math.min(3000, Math.round((w * height) / Math.max(1, width))));
  const fs = Math.round(Math.min(w, h) / 9);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><text x="50%" y="48%" font-size="${fs}" font-family="sans-serif" font-weight="bold" text-anchor="middle" fill="#888">MERCHFLOW</text><text x="50%" y="${48 + 100 * (fs * 1.2) / h}%" font-size="${Math.round(fs * 0.7)}" font-family="sans-serif" text-anchor="middle" fill="#888">TEMPLATE</text></svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

/**
 * Creates an UNPUBLISHED "MerchFlow template" product in the user's Printify
 * shop from a catalog blank, prices it at cost × markup, and selects it as the
 * template for the product type. Never published.
 */
export async function createTemplateFromCatalog(
  repo: Repository,
  input: { productType: ProductType; blueprintId: number; providerId: number; colors?: string[]; markup: number },
) {
  const settings = await repo.settings.get();
  const shopId = settings.printify?.shopId;
  if (!shopId) throw new UserFacingError("Choose your Printify shop first.");
  const info = productInfo(input.productType);
  const catalog = await listCatalogVariants(input.blueprintId, input.providerId);
  let variants = catalog.variants;
  if (!variants.length) throw new UserFacingError("This print provider has no variants for that blank.");

  // Colour filter, then keep within Printify's 100-variant limit by dropping whole colours.
  if (input.colors?.length && variants.some((v) => v.options.color)) variants = variants.filter((v) => input.colors!.includes(v.options.color));
  if (!variants.length) throw new UserFacingError("Pick at least one colour.");
  const beforeCap = variants.length;
  if (variants.length > MAX_VARIANTS) {
    if (variants.some((v) => v.options.color)) {
      const keep: string[] = [];
      for (const c of [...new Set(variants.map((v) => v.options.color))]) {
        if (variants.filter((v) => [...keep, c].includes(v.options.color)).length > MAX_VARIANTS) break;
        keep.push(c);
      }
      variants = keep.length ? variants.filter((v) => keep.includes(v.options.color)) : variants.slice(0, MAX_VARIANTS);
    } else variants = variants.slice(0, MAX_VARIANTS);
  }

  const { positions } = summarise(variants);
  const target = positions.find((p) => p.position === "front") ?? positions.find((p) => !isLabel(p.position)) ?? positions[0];
  if (!target) throw new UserFacingError("This blank has no print area.");
  const upload = await uploadImage(`merchflow-template-${input.productType}.png`, { contents: await placeholderPng(target.width, target.height) });

  const created = await createProduct(shopId, {
    title: `MerchFlow template – ${info.label} (do not publish)`,
    description: "Blank template used by MerchFlow Studio to create new products. Keep it unpublished.",
    tags: [],
    blueprint_id: input.blueprintId,
    print_provider_id: input.providerId,
    // Placeholder price until Printify tells us the cost (set right below).
    variants: variants.map((v) => ({ id: v.id, price: Math.round(info.basePrice * 100), is_enabled: true })),
    print_areas: [{ variant_ids: variants.map((v) => v.id), placeholders: [{ position: target.position, images: [{ id: upload.id, x: 0.5, y: 0.5, scale: 0.5, angle: 0 }] }] }],
  });

  const product = await getProduct(shopId, created.id);
  const enabled = product.variants.filter((v) => v.is_enabled);
  const priced = enabled.map((v) => ({ id: v.id, price: v.cost ? priceFor(v.cost, input.markup) : v.price, is_enabled: true }));
  let pricingNote: string | null = null;
  try {
    await updateProduct(shopId, created.id, { variants: priced });
  } catch (e) {
    pricingNote = `Created, but setting prices failed (${(e as Error).message}). Check the prices in Printify.`;
  }

  const templates = { ...(settings.printify?.templates ?? {}), [input.productType]: created.id };
  await repo.settings.save({ ...settings, printify: { shopId, templates } });

  const costs = enabled.map((v) => v.cost ?? 0).filter(Boolean);
  const prices = priced.map((v) => v.price);
  return {
    productId: created.id,
    title: product.title,
    variants: enabled.length,
    /** Variants left out to stay within Printify's 100-variant limit. */
    droppedVariants: beforeCap - variants.length,
    cost: costs.length ? { min: Math.min(...costs) / 100, max: Math.max(...costs) / 100 } : null,
    price: { min: Math.min(...prices) / 100, max: Math.max(...prices) / 100 },
    pricingNote,
  };
}
