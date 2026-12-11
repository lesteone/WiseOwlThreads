// ─────────────────────────────────────────────────────────────
// Domain model for MerchFlow Studio.
// Shared by server (repositories, API routes) and client (UI).
// ─────────────────────────────────────────────────────────────

export const DESIGN_STYLES = [
  { id: "vintage-distressed", label: "Vintage distressed" },
  { id: "retro", label: "Retro" },
  { id: "western", label: "Western" },
  { id: "minimalist", label: "Minimalist" },
  { id: "streetwear", label: "Streetwear" },
  { id: "gothic", label: "Gothic" },
  { id: "funny-sarcastic", label: "Funny and sarcastic" },
  { id: "varsity", label: "Varsity" },
  { id: "cute-illustration", label: "Cute illustrations" },
  { id: "nature", label: "Nature" },
  { id: "abstract", label: "Abstract" },
  { id: "typography", label: "Typography-based" },
] as const;
export type DesignStyle = (typeof DESIGN_STYLES)[number]["id"];

export const PRODUCT_CATEGORIES = ["Apparel", "Drinkware", "Accessories", "Home"] as const;
export type ProductCategory = (typeof PRODUCT_CATEGORIES)[number];
/** Shape of the artwork a product prints best: wide = landscape, tall = portrait. */
export type ArtworkShape = "wide" | "tall" | "square";

/**
 * Product types MerchFlow can design and list. Each one maps to a Printify
 * template (Settings → Integrations); `search` seeds the Printify catalog search
 * and `placement` is the default print placement for non-apparel items.
 */
export const PRODUCT_TYPES = [
  { id: "tshirt", label: "T-shirt", category: "Apparel", shape: "tall", basePrice: 24.99, search: "unisex tee", placement: "front-center" },
  { id: "tanktop", label: "Tank top", category: "Apparel", shape: "tall", basePrice: 29.99, search: "tank top", placement: "front-center" },
  { id: "longsleeve", label: "Long sleeve tee", category: "Apparel", shape: "tall", basePrice: 29.99, search: "long sleeve tee", placement: "front-center" },
  { id: "sweatshirt", label: "Sweatshirt", category: "Apparel", shape: "tall", basePrice: 39.99, search: "crewneck sweatshirt", placement: "front-center" },
  { id: "hoodie", label: "Hoodie", category: "Apparel", shape: "tall", basePrice: 49.99, search: "hooded sweatshirt", placement: "front-center" },
  { id: "hat", label: "Hat", category: "Apparel", shape: "wide", basePrice: 26.99, search: "hat", placement: "front-center" },
  { id: "socks", label: "Socks", category: "Apparel", shape: "tall", basePrice: 16.99, search: "socks", placement: "full-surface" },
  { id: "tumbler", label: "Tumbler", category: "Drinkware", shape: "wide", basePrice: 29.99, search: "tumbler 20oz", placement: "wrap" },
  { id: "mug", label: "Mug", category: "Drinkware", shape: "wide", basePrice: 16.99, search: "mug 11oz", placement: "wrap" },
  { id: "waterbottle", label: "Water bottle", category: "Drinkware", shape: "tall", basePrice: 29.99, search: "bottle", placement: "front-center" },
  { id: "cancooler", label: "Can cooler / beverage holder", category: "Drinkware", shape: "square", basePrice: 14.99, search: "can cooler", placement: "wrap" },
  { id: "phonecase", label: "Phone case", category: "Accessories", shape: "tall", basePrice: 24.99, search: "phone case", placement: "full-surface" },
  { id: "tote", label: "Tote / shopping bag", category: "Accessories", shape: "square", basePrice: 22.99, search: "tote bag", placement: "front-center" },
  { id: "pouch", label: "Accessory pouch", category: "Accessories", shape: "tall", basePrice: 19.99, search: "accessory pouch", placement: "full-surface" },
  { id: "mousepad", label: "Mouse pad", category: "Accessories", shape: "wide", basePrice: 17.99, search: "mouse pad", placement: "full-surface" },
  { id: "gamingmousepad", label: "Gaming mouse pad", category: "Accessories", shape: "wide", basePrice: 24.99, search: "gaming mouse pad", placement: "full-surface" },
  { id: "deskmat", label: "Desk mat", category: "Accessories", shape: "wide", basePrice: 24.99, search: "desk mat", placement: "full-surface" },
  { id: "sticker", label: "Sticker", category: "Accessories", shape: "square", basePrice: 4.99, search: "kiss-cut stickers", placement: "full-surface" },
  { id: "keychain", label: "Keychain", category: "Accessories", shape: "square", basePrice: 12.99, search: "keychain", placement: "full-surface" },
  { id: "magnet", label: "Magnet", category: "Accessories", shape: "square", basePrice: 7.99, search: "magnet", placement: "full-surface" },
  { id: "poster", label: "Poster", category: "Home", shape: "tall", basePrice: 19.99, search: "vertical poster", placement: "full-surface" },
  { id: "pillow", label: "Pillow", category: "Home", shape: "square", basePrice: 29.99, search: "square pillow", placement: "full-surface" },
  { id: "blanket", label: "Blanket", category: "Home", shape: "tall", basePrice: 49.99, search: "fleece blanket", placement: "full-surface" },
  { id: "coaster", label: "Coaster", category: "Home", shape: "square", basePrice: 12.99, search: "coaster", placement: "full-surface" },
  { id: "puzzle", label: "Puzzle", category: "Home", shape: "wide", basePrice: 29.99, search: "puzzle", placement: "full-surface" },
] as const satisfies readonly { id: string; label: string; category: ProductCategory; shape: ArtworkShape; basePrice: number; search: string; placement: string }[];
export type ProductType = (typeof PRODUCT_TYPES)[number]["id"];
export const productInfo = (id: ProductType) => PRODUCT_TYPES.find((p) => p.id === id) ?? PRODUCT_TYPES[0];
export const artworkShape = (id: ProductType): ArtworkShape => productInfo(id).shape;
export const SHAPE_SIZE: Record<ArtworkShape, "1536x1024" | "1024x1536" | "1024x1024"> = { wide: "1536x1024", tall: "1024x1536", square: "1024x1024" };
export const isApparelType = (id: ProductType) => productInfo(id).category === "Apparel" && id !== "hat" && id !== "socks";

export const PRINT_PLACEMENTS = [
  { id: "front-center", label: "Front center" },
  { id: "left-chest", label: "Left chest" },
  { id: "full-back", label: "Full back" },
  { id: "chest-and-back", label: "Chest logo + big back" },
  { id: "sleeve", label: "Sleeve" },
  { id: "wrap", label: "Wraparound (tumbler)" },
  { id: "full-surface", label: "Full surface (mouse pad / tote)" },
] as const;
export type PrintPlacement = (typeof PRINT_PLACEMENTS)[number]["id"];

export const COMPLEXITY = ["simple", "moderate", "detailed"] as const;
export type Complexity = (typeof COMPLEXITY)[number];

export const SEASONS = [
  "evergreen", "winter", "valentines", "st-patricks", "easter", "spring", "mothers-day", "graduation", "fathers-day",
  "summer", "july-4th", "back-to-school", "fall", "halloween", "thanksgiving", "holiday", "new-year",
] as const;
export type Season = (typeof SEASONS)[number];

export type DataSource = "simulated" | "ai-generated" | "verified";
export type Competition = "low" | "medium" | "high";

export interface TrendIdea {
  id: string;
  title: string;
  audience: string;
  niche: string;
  concept: string;
  suggestedArtwork: string;
  phrases: string[];
  palette: string[]; // hex colors
  style: DesignStyle;
  aesthetic: string;
  season: Season;
  keywords: string[];
  opportunityScore: number; // 0–100
  competition: Competition;
  reasoning: string;
  /** "simulated" = sample/mock, "ai-generated" = model brainstorm (unverified), "verified" = backed by real market data */
  source: DataSource;
  /** Live marketplace measurements (competition, prices). Demand is not included. */
  market?: MarketSnapshot | null;
  saved: boolean;
  createdAt: string;
}

export interface MarketKeywordStat {
  keyword: string;
  /** Total active Etsy listings matching the keyword (Etsy's reported count). */
  activeListings: number;
}

/** Measured from the Etsy Open API at `fetchedAt`. */
export interface MarketSnapshot {
  source: "etsy";
  fetchedAt: string;
  keywords: MarketKeywordStat[];
  /** Listings sampled for price/tag analysis (Etsy's top results per keyword). */
  sampleSize: number;
  currency: string | null;
  price: { min: number; p25: number; median: number; p75: number; max: number } | null;
  avgFavorites: number | null;
  topTags: { tag: string; count: number }[];
  /** Derived from the median keyword listing count using fixed thresholds. */
  competition: Competition;
}

export interface DesignBrief {
  concept: string;
  text: string;
  niche: string;
  audience: string;
  style: DesignStyle;
  palette: string[];
  complexity: Complexity;
  productType: ProductType;
  placement: PrintPlacement;
  instructions: string;
  /** Set on a design made from another one for a different product (e.g. the tote version of a hoodie design). */
  derivedFrom?: string;
  /** Uploaded images: the AI has looked at the image and filled in concept/text/niche (so listings describe the art, not the file name). */
  described?: boolean;
}

export interface DesignProject {
  id: string;
  name: string;
  trendId?: string | null;
  brief: DesignBrief;
  createdAt: string;
  updatedAt: string;
}

/** Ways to redraw an uploaded photo. Generic looks only: never a named artist, studio or franchise. */
export const PHOTO_STYLES = [
  { id: "none", label: "Keep as is", prompt: "" },
  { id: "cartoon", label: "Cartoon", prompt: "a bold, clean cartoon illustration with thick outlines, flat colours and simple cel shading" },
  { id: "anime", label: "Anime", prompt: "an anime-style illustration with crisp line art, cel shading, large expressive eyes and vibrant colours" },
  { id: "comic", label: "Comic book", prompt: "a comic-book illustration with bold inked outlines, halftone dot shading and punchy colours" },
  { id: "pop-art", label: "Pop art", prompt: "a pop-art illustration with bold flat colour blocks, thick black outlines and halftone dots" },
  { id: "caricature", label: "Caricature", prompt: "a friendly, funny caricature with exaggerated proportions (big head, small body), clean outlines and bright colours" },
  { id: "chibi", label: "Chibi / kawaii", prompt: "a cute chibi kawaii character with an oversized head, tiny body, soft pastel colours and clean outlines" },
  { id: "watercolor", label: "Watercolour", prompt: "a soft watercolour painting with loose brush strokes and gentle colour bleeds that fade out at the edges" },
  { id: "vector", label: "Flat vector", prompt: "a flat vector illustration made of simple shapes with a limited colour palette and no gradients" },
  { id: "line-art", label: "Line art", prompt: "clean black line art only, no colour fills or shading, suitable for one-colour screen printing" },
  { id: "sketch", label: "Pencil sketch", prompt: "a detailed graphite pencil sketch with cross-hatched shading and no paper texture" },
  { id: "vintage", label: "Vintage retro", prompt: "a vintage retro illustration with a limited four-colour palette, slight distressed print texture and 1970s poster feel" },
  { id: "stencil", label: "Stencil / pop portrait", prompt: "a high-contrast two-tone stencil portrait in black and one accent colour, like a street-art print" },
] as const;
export type PhotoStyle = (typeof PHOTO_STYLES)[number]["id"];
export type UploadBackground = "keep" | "plain" | "ai";

export type DesignStatus = "draft" | "saved" | "approved" | "rejected" | "archived";

export interface Design {
  id: string;
  projectId: string;
  name: string;
  prompt: string;
  brief: DesignBrief;
  imageUrl: string;
  format: "svg" | "png";
  width: number;
  height: number;
  transparent: boolean;
  /** "upload" = your own image, used as uploaded (or with only a plain background removed). */
  provider: "mock" | "openai" | "upload";
  /** draft = generated but not yet kept; saved = in library */
  status: DesignStatus;
  tags: string[];
  createdAt: string;
  updatedAt: string;
}

export interface PriceSuggestion {
  productType: ProductType;
  price: number;
  compareAt?: number | null;
  rationale: string;
}

export interface SocialCaption {
  platform: "instagram" | "pinterest" | "tiktok" | "facebook";
  text: string;
}

export type ListingStatus = "draft" | "reviewed" | "ready";

export interface Listing {
  id: string;
  designId: string;
  templateId: string;
  etsyTitle: string;
  shopifyTitle: string;
  description: string;
  etsyTags: string[]; // Etsy allows max 13, each ≤ 20 chars
  seoKeywords: string[];
  metaDescription: string;
  altText: string;
  pricing: PriceSuggestion[];
  attributes: Record<string, string>;
  socialCaptions: SocialCaption[];
  provider: "mock" | "openai";
  status: ListingStatus;
  createdAt: string;
  updatedAt: string;
}

export interface ListingTemplate {
  id: string;
  name: string;
  category: string; // niche or product category
  tone: string;
  structure: string; // guidance for description sections
  builtIn: boolean;
}

export const WORKFLOW_STEPS = [
  { key: "design_created", label: "Design created" },
  { key: "design_approved", label: "Design approved" },
  { key: "artwork_exported", label: "Artwork exported" },
  { key: "mockups_created", label: "Mockups created" },
  { key: "listing_generated", label: "Listing copy generated" },
  { key: "listing_reviewed", label: "Listing reviewed" },
  { key: "shopify_draft", label: "Shopify draft created" },
  { key: "etsy_draft", label: "Etsy draft (Printify)" },
  { key: "published", label: "Published" },
] as const;
export type WorkflowStepKey = (typeof WORKFLOW_STEPS)[number]["key"];

export interface WorkflowStep {
  key: WorkflowStepKey;
  status: "pending" | "complete";
  approvedAt?: string | null;
  note?: string | null;
  /** External object this step created, e.g. the Printify draft product. */
  ref?: PrintifyRef | null;
}

export interface PrintifyRef {
  provider: "printify";
  shopId: number;
  productId: string;
  productType: ProductType;
  previewUrl?: string | null;
  /** When the user confirmed publishing and MerchFlow asked Printify to push it to Etsy. */
  publishRequestedAt?: string | null;
  /** Set only once Printify reports the Etsy listing exists (product.external). */
  publishedAt?: string | null;
  etsyUrl?: string | null;
}

export interface LaunchWorkflow {
  id: string;
  designId: string;
  listingId?: string | null;
  steps: WorkflowStep[];
  createdAt: string;
  updatedAt: string;
}

export interface Mockup {
  id: string;
  designId: string;
  productType: ProductType;
  colorVariant: string; // garment/product color name
  colorHex: string;
  provider: "placeholder" | "printify" | "printful";
  createdAt: string;
}

export interface AppSettings {
  brand: { name: string; tagline: string; voice: string; website: string; supportEmail: string };
  image: { variations: number; quality: "low" | "medium" | "high"; transparent: boolean; size: "1024x1536" | "1024x1024" | "1536x1024" };
  defaultStyles: DesignStyle[];
  defaultProducts: ProductType[];
  defaultTemplateId: string;
  templates: ListingTemplate[];
  printProvider: "none" | "printify" | "printful" | "gelato";
  /** Printify shop (connected to Etsy) and, per product type, an existing Printify product to copy blueprint/variants/prices from. */
  printify: { shopId: number | null; templates: Partial<Record<ProductType, string>> };
}

/** Read-only integration status reported by the server. Never contains secrets. */
export interface IntegrationStatus {
  id: "openai" | "supabase" | "shopify" | "etsy" | "print" | "pinterest";
  name: string;
  configured: boolean;
  mode: "live" | "mock" | "not-connected";
  detail: string;
  envVars: string[];
}

// ── Social Planner ───────────────────────────────────────────

export const SOCIAL_PLATFORMS = [
  { id: "pinterest", label: "Pinterest" },
  { id: "instagram", label: "Instagram" },
  { id: "tiktok", label: "TikTok" },
] as const;
export type SocialPlatform = (typeof SOCIAL_PLATFORMS)[number]["id"];

/** One planned social post for one live Etsy listing. Drafts only: nothing is posted without an explicit, confirmed action. */
export interface SocialPost {
  id: string;
  platform: SocialPlatform;
  listingId: number;
  listingTitle: string;
  listingUrl: string;
  imageUrl: string | null;
  section: string;
  /** Pin title (Pinterest) or hook line (Instagram/TikTok). */
  title: string;
  /** Pin description or caption, without hashtags. */
  text: string;
  hashtags: string[];
  /** Pinterest: board name, alt text and search keywords. */
  board: string;
  altText: string;
  keywords: string[];
  /** TikTok/Reels: what to film. */
  videoIdea: string;
  status: "draft" | "approved" | "posted";
  /** ISO date-time (UTC) the post is planned for. */
  scheduledFor: string | null;
  postedAt: string | null;
  externalUrl: string | null;
  /** When it was last included in a Pinterest CSV export. */
  exportedAt: string | null;
  /** True when written by the built-in simulator instead of the AI model. */
  simulated: boolean;
  createdAt: string;
  updatedAt: string;
}

/** Server-only. Pinterest tokens are encrypted and never sent to the browser. */
export interface SocialStore {
  posts: SocialPost[];
  pinterest: { username: string; connectedAt: string; scopes: string[]; tokens: string; sandbox: boolean } | null;
}
