import "server-only";
import OpenAI, { toFile } from "openai";
import { z } from "zod";
import { config, isOpenAIEnabled } from "../config";
import { labelFor } from "../utils";
import { DESIGN_STYLES, PRODUCT_TYPES, SEASONS, type AppSettings, type Design, type DesignBrief, type ListingTemplate, type ProductType } from "../types";
import { generateMockArtwork, PRINT_H, PRINT_W } from "./mock-artwork";
import { mockListing, mockSocialPosts, mockThemeIdeas, mockTrends, type ListingDraft, type SocialDraft, type SocialSource, type TrendDraft } from "./mock-text";
export type { SocialDraft, SocialSource } from "./mock-text";
import { calendarForPrompt } from "../seasonal";
import { keyedBackgroundPrompt, pickKeyColor, removeKeyedBackground, removePlainBackground } from "./background";
import { buildImagePrompt, buildListingSystemPrompt, buildListingUserPrompt } from "./prompts";

/**
 * AI provider abstraction. Every AI call in the app goes through this module,
 * so swapping providers (or adding one) never touches UI or routes.
 */
export interface GeneratedImage {
  data: Buffer;
  format: "svg" | "png";
  width: number;
  height: number;
  transparent: boolean;
  prompt: string;
}

export interface ArtworkOptions {
  count: number;
  quality: AppSettings["image"]["quality"];
  size: AppSettings["image"]["size"];
  transparent: boolean;
  refinement?: string;
  salt?: string;
}

export interface AIProvider {
  id: "mock" | "openai";
  generateArtwork(brief: DesignBrief, opts: ArtworkOptions): Promise<GeneratedImage[]>;
  generateListing(design: Design, template: ListingTemplate, settings: AppSettings): Promise<ListingDraft>;
  generateTrends(filters: { niche?: string; season?: string; aesthetic?: string; audience?: string; count?: number }): Promise<TrendDraft[]>;
  /** Several distinct design ideas (phrase + artwork concept) that share one theme. */
  generateThemeIdeas(theme: string, count: number): Promise<ThemeIdea[]>;
  /** Social post copy for live listings, one per listing per platform. */
  generateSocialPosts(sources: SocialSource[], platforms: SocialDraft["platform"][], settings: AppSettings): Promise<SocialDraft[]>;
  /** Better Etsy titles (and optionally tags) for live listings. */
  suggestTitles(items: TitleSource[], opts: { withTags: boolean; carCodes: boolean }): Promise<TitleSuggestion[]>;
  /** Looks at an uploaded image and describes it for listings. Null when there's no vision model (simulated mode). */
  describeImage(image: Buffer, hint: { productType: ProductType; note?: string }): Promise<ImageDescription | null>;
  /** Redraws / cuts out an uploaded photo following `prompt` (background removal, cartoon style…). */
  editImage(image: Buffer, opts: EditImageOptions): Promise<GeneratedImage>;
}

export interface TitleSource {
  id: number;
  title: string;
  tags: string[];
  product: string;
  description: string;
  /** Main listing photo (used to recognise car generations). */
  image?: string | null;
}
export interface TitleSuggestion {
  id: number;
  title: string;
  tags?: string[];
  /** Car model code the AI recognised in the photo (e.g. "E30"), when asked to. */
  code?: string | null;
}

const TitleSuggestionsSchema = z
  .object({ listings: z.array(z.object({ id: z.union([z.number(), z.string()]), title: z.string().optional().default(""), tags: z.array(z.string()).optional(), code: z.string().nullish() }).loose()).optional().default([]) })
  .loose()
  .transform((o) => o.listings.map((l) => ({ id: Number(l.id), title: l.title.trim().slice(0, 140), tags: l.tags?.map((t) => t.trim().toLowerCase().slice(0, 20)).filter(Boolean).slice(0, 13), code: l.code?.trim().toUpperCase().slice(0, 8) || null })).filter((l) => l.id && l.title));

export interface ImageDescription {
  name: string;
  concept: string;
  text: string;
  niche: string;
  audience: string;
  style: DesignBrief["style"];
  keywords: string[];
}

export const ImageDescriptionSchema = z
  .object({
    name: z.string().optional().default(""),
    concept: z.string().optional().default(""),
    text: z.string().optional().default(""),
    niche: z.string().optional().default(""),
    audience: z.string().optional().default(""),
    style: z.string().optional().default(""),
    keywords: z.array(z.string()).optional().default([]),
  })
  .loose()
  .transform((d) => ({
    name: d.name.trim().slice(0, 60),
    concept: d.concept.trim().slice(0, 400),
    text: d.text.trim().slice(0, 80),
    niche: d.niche.trim().slice(0, 60),
    audience: d.audience.trim().slice(0, 80),
    style: (DESIGN_STYLES.some((s) => s.id === d.style) ? d.style : "retro") as DesignBrief["style"],
    keywords: d.keywords.map((k) => k.trim().toLowerCase()).filter(Boolean).slice(0, 10),
  }));

export interface EditImageOptions {
  prompt: string;
  size: ArtworkOptions["size"];
  quality: ArtworkOptions["quality"];
  transparent: boolean;
  /** The photo's main colours, so a chroma key (when needed) avoids them. */
  palette: string[];
}

export interface ThemeIdea {
  text: string;
  concept: string;
}

export const ThemeIdeasSchema = z
  .object({ ideas: z.array(z.object({ text: z.string().optional().default(""), concept: z.string().optional().default("") }).loose()).optional().default([]) })
  .loose()
  .transform((o) => o.ideas.map((i) => ({ text: i.text.trim().slice(0, 60), concept: i.concept.trim().slice(0, 300) })).filter((i) => i.concept || i.text));

// ── Mock ─────────────────────────────────────────────────────
const mockProvider: AIProvider = {
  id: "mock",
  async suggestTitles(items) {
    // Simulated: only tidies obvious problems (file-name words, other products' names, stray separators).
    return items.map((i) => ({ id: i.id, title: i.title.replace(/\b(IMG|DSC|PXL)[ _-]?\d+\b|\b(upload(ed)?|final|copy)\b/gi, "").replace(/\s{2,}/g, " ").trim() }));
  },
  async describeImage() {
    return null;
  },
  async editImage(image, opts) {
    // No OpenAI key: a simple local filter stands in, clearly labelled as simulated.
    const sharp = (await import("sharp")).default;
    let data: Buffer = await sharp(image).median(5).modulate({ saturation: 1.35 }).sharpen().png().toBuffer();
    const cut = opts.transparent ? await removePlainBackground(data) : { data, removed: false };
    data = cut.data;
    const m = await sharp(data).metadata();
    return { data, format: "png", width: m.width ?? 0, height: m.height ?? 0, transparent: cut.removed, prompt: `[Simulated: no OpenAI key, local filter only] ${opts.prompt}` };
  },
  async generateArtwork(brief, opts) {
    const salt = opts.salt ?? String(Date.now());
    return Array.from({ length: opts.count }, (_, i) => ({
      data: Buffer.from(generateMockArtwork(brief, i, salt + (opts.refinement ?? ""))),
      format: "svg" as const,
      width: PRINT_W,
      height: PRINT_H,
      transparent: true,
      prompt: buildImagePrompt(brief, opts.refinement),
    }));
  },
  async generateListing(design, template, settings) {
    return mockListing(design, template, settings);
  },
  async generateTrends(filters) {
    return mockTrends(filters);
  },
  async generateThemeIdeas(theme, count) {
    return mockThemeIdeas(theme, count);
  },
  async generateSocialPosts(sources, platforms, settings) {
    return mockSocialPosts(sources, platforms, settings.brand.name || "our");
  },
};

// ── OpenAI ───────────────────────────────────────────────────
// Models sometimes return near-miss values ("Vintage", "christmas", "#fff").
// Normalise them instead of rejecting the whole response.
const norm = (v: unknown) => String(v ?? "").toLowerCase().trim().replace(/['’.]/g, "").replace(/[\s_/]+/g, "-").replace(/-+/g, "-");
function lenientEnum<T extends string>(values: readonly T[], fallback: T, aliases: Record<string, T> = {}) {
  return z.unknown().optional().transform((v): T => {
    const n = norm(v);
    if ((values as readonly string[]).includes(n)) return n as T;
    if (aliases[n]) return aliases[n];
    return values.find((x) => n.includes(x) || x.includes(n) || x.split("-").some((part) => part.length > 3 && n.includes(part))) ?? fallback;
  });
}
const strArray = (max?: number) =>
  z.unknown().optional().transform((v) => {
    const arr = Array.isArray(v) ? v : typeof v === "string" ? v.split(/[,;\n]/) : [];
    const out = arr.map((x) => String(x ?? "").trim()).filter(Boolean);
    return max ? out.slice(0, max) : out;
  });
// .optional(): in zod 4 a missing key otherwise fails even for z.unknown().
const text = z.unknown().optional().transform((v) => (v == null ? "" : String(v)));

const STYLE_IDS = DESIGN_STYLES.map((s) => s.id);
const PRODUCT_IDS = PRODUCT_TYPES.map((p) => p.id);
const PLATFORMS = ["instagram", "pinterest", "tiktok", "facebook"] as const;

const PRODUCT_ALIASES: Record<string, ProductType> = { "t-shirt": "tshirt", tee: "tshirt", "t-shirts": "tshirt", shirt: "tshirt", crewneck: "sweatshirt", "mouse-pad": "mousepad", "tote-bag": "tote", tumblers: "tumbler", hoodies: "hoodie", sweatshirts: "sweatshirt", tank: "tanktop", mugs: "mug", "coffee-mug": "mug", "phone-case": "phonecase", "phone-cases": "phonecase", "gaming-mouse-pad": "gamingmousepad", "desk-mat": "deskmat", "can-cooler": "cancooler", koozie: "cancooler", "beverage-holder": "cancooler", "water-bottle": "waterbottle", bottle: "waterbottle", stickers: "sticker", posters: "poster", "throw-pillow": "pillow", "accessory-pouch": "pouch", "shopping-bag": "tote", "jigsaw-puzzle": "puzzle", cap: "hat", "baseball-cap": "hat", "tank-top": "tanktop", "tank-tops": "tanktop", tanks: "tanktop", "long-sleeve": "longsleeve", "long-sleeve-tee": "longsleeve", "long-sleeve-shirt": "longsleeve", "long-sleeve-t-shirt": "longsleeve" };
const toProductType = (v: unknown): ProductType | null => {
  const n = norm(v);
  return (PRODUCT_IDS as readonly string[]).includes(n) ? (n as ProductType) : (PRODUCT_ALIASES[n] ?? null);
};

export const ListingSchema = z.object({
  etsyTitle: text.transform((s) => s.slice(0, 140)),
  shopifyTitle: text,
  description: text,
  etsyTags: strArray().transform((t) => Array.from(new Set(t.map((x) => x.toLowerCase().trim().slice(0, 20)))).slice(0, 13)),
  seoKeywords: strArray(30),
  metaDescription: text.transform((s) => s.slice(0, 160)),
  altText: text,
  pricing: z
    .array(z.object({ productType: z.unknown().optional(), price: z.coerce.number().catch(0), compareAt: z.coerce.number().nullable().optional().catch(null), rationale: text }))
    .catch([])
    .transform((rows) =>
      rows
        .flatMap((r) => {
          const productType = toProductType(r.productType);
          return productType ? [{ ...r, productType }] : []; // drop products we don't sell
        })
        .filter((r) => r.price > 0),
    ),
  attributes: z.record(z.string(), z.unknown()).catch({}).transform((a) => Object.fromEntries(Object.entries(a).map(([k, v]) => [k, Array.isArray(v) ? v.join(", ") : String(v ?? "")]))),
  socialCaptions: z
    .array(z.object({ platform: z.unknown(), text }))
    .catch([])
    .transform((rows) => rows.flatMap((r) => { const p = norm(r.platform); const platform = PLATFORMS.find((x) => p.includes(x)); return platform && r.text ? [{ platform, text: r.text }] : []; })),
});

const HEX = /^#[0-9a-f]{6}$/i;
const TrendIdeaSchema = z.object({
  title: text,
  audience: text,
  niche: text,
  concept: text,
  suggestedArtwork: text,
  phrases: strArray(5),
  palette: strArray().transform((p) => {
    const hex = p.map((c) => (c.startsWith("#") ? c : `#${c}`)).map((c) => (/^#[0-9a-f]{3}$/i.test(c) ? `#${[...c.slice(1)].map((x) => x + x).join("")}` : c)).filter((c) => HEX.test(c));
    const fill = ["#1f2937", "#f5f0e6", "#c2410c", "#0f766e"];
    return [...hex, ...fill].slice(0, Math.max(4, Math.min(hex.length, 5)));
  }),
  style: lenientEnum(STYLE_IDS, "typography", { vintage: "vintage-distressed", distressed: "vintage-distressed", funny: "funny-sarcastic", sarcastic: "funny-sarcastic", humor: "funny-sarcastic", cute: "cute-illustration", kawaii: "cute-illustration", illustration: "cute-illustration", collegiate: "varsity", outdoors: "nature", boho: "nature", y2k: "retro", grunge: "gothic", goth: "gothic", minimal: "minimalist", urban: "streetwear", cowboy: "western", text: "typography" }),
  aesthetic: text,
  season: lenientEnum(SEASONS, "evergreen", { autumn: "fall", christmas: "holiday", xmas: "holiday", holidays: "holiday", valentine: "valentines", "valentines-day": "valentines", "all-year": "evergreen", "year-round": "evergreen", "independence-day": "july-4th", "fourth-of-july": "july-4th", "4th-of-july": "july-4th", "new-years": "new-year", "new-years-eve": "new-year", nye: "new-year", "mothers-day": "mothers-day", "fathers-day": "fathers-day", "st-patricks-day": "st-patricks", "saint-patricks-day": "st-patricks", "back-to-school": "back-to-school", grad: "graduation" }),
  keywords: strArray(8),
  opportunityScore: z.coerce.number().optional().catch(50).transform((v) => { const n = v ?? 50; return Math.round(Math.min(100, Math.max(0, n <= 1 && n > 0 ? n * 100 : n))); }),
  competition: lenientEnum(["low", "medium", "high"] as const, "medium", { moderate: "medium", mid: "medium" }),
  reasoning: text,
});
export const TrendSchema = z
  .object({ ideas: z.array(z.unknown()) })
  .transform(({ ideas }) => ideas.flatMap((i) => { const r = TrendIdeaSchema.safeParse(i); return r.success && r.data.title && r.data.keywords.length ? [r.data] : []; }));

/**
 * Model names differ between OpenAI accounts and change over time. If the
 * configured model doesn't exist (or the account can't use it), try these in
 * order and remember the first one that works for the life of the server.
 */
const IMAGE_FALLBACKS = ["gpt-image-2", "gpt-image-1.5", "gpt-image-1", "gpt-image-1-mini"];
const TEXT_FALLBACKS = ["gpt-4.1-mini", "gpt-4o-mini", "gpt-4.1", "gpt-4o"];
const workingModel: { image?: string; text?: string } = {};
/** Image models that rejected background: "transparent" (handled with a chroma key instead). */
const noTransparency = new Set<string>();

function isModelUnavailable(err: unknown) {
  if (!(err instanceof OpenAI.APIError)) return false;
  const msg = `${err.code ?? ""} ${err.message ?? ""}`.toLowerCase();
  return err.status === 404 || msg.includes("model_not_found") || msg.includes("does not exist") || msg.includes("do not have access to model") || (err.status === 400 && msg.includes("invalid model"));
}

export class ModelAccessError extends Error {}

async function listModels(client: OpenAI): Promise<string[]> {
  const ids: string[] = [];
  try {
    for await (const m of client.models.list()) ids.push(m.id);
  } catch {
    /* listing can be disallowed for restricted keys */
  }
  return ids;
}

/**
 * Models this key can see for the given kind, best first: plain stable names
 * (e.g. "gpt-image-2") before dated snapshots and named variants, newest
 * version first; text prefers "mini" models (cheap and fast for JSON copy).
 */
export function rankDiscovered(ids: string[], kind: "image" | "text"): string[] {
  const version = (id: string) => Number(id.match(/(\d+(?:\.\d+)?)/)?.[1] ?? 0);
  if (kind === "image") {
    const imgs = ids.filter((id) => /^gpt-image-/i.test(id));
    const plain = imgs.filter((id) => /^gpt-image-\d+(\.\d+)?$/i.test(id)).sort((a, b) => version(b) - version(a));
    const mini = imgs.filter((id) => /^gpt-image-\d+(\.\d+)?-mini$/i.test(id)).sort((a, b) => version(b) - version(a));
    const rest = imgs.filter((id) => !plain.includes(id) && !mini.includes(id) && !/\d{4}-\d{2}-\d{2}/.test(id)).sort((a, b) => version(b) - version(a));
    return [...plain, ...mini, ...rest];
  }
  const text = ids.filter((id) => /^gpt-\d/i.test(id) && !/image|audio|realtime|tts|transcribe|search|codex|\d{4}-\d{2}-\d{2}/i.test(id));
  return [...text.filter((id) => /mini$/i.test(id)), ...text.filter((id) => !/mini|nano/i.test(id))].sort((a, b) => Number(/mini$/.test(b)) - Number(/mini$/.test(a)) || version(b) - version(a));
}

function noModelError(kind: "image" | "text", tried: string[], available: string[]) {
  const relevant = available.filter((id) => (kind === "image" ? /image|dall-e/i.test(id) : /^(gpt|o\d)/i.test(id) && !/image|audio|realtime|tts|transcribe|search/i.test(id))).sort();
  console.error(`[ai] no usable ${kind} model. Tried ${tried.join(", ")}. Key can list ${available.length} models; ${kind}-capable: ${relevant.join(", ") || "none"}.`);
  return new ModelAccessError(
    kind === "image"
      ? relevant.length
        ? `Your OpenAI key can't use ${tried.join(" / ")}. Image models it can see: ${relevant.join(", ")}. Set OPENAI_IMAGE_MODEL in Vercel to one of those and redeploy.`
        : `Your OpenAI key can't use any image model (tried ${tried.join(", ")}; it can see ${available.length} models, none for images). Check platform.openai.com: Settings → Organization → General → "Verify Organization" (required for GPT Image models), and Settings → Projects → your project → Limits, where "Allowed models" may exclude image models.`
      : `Your OpenAI key can't use ${tried.join(" / ")}. Text models it can see: ${relevant.slice(0, 12).join(", ") || "none"}. Set OPENAI_TEXT_MODEL in Vercel to one of those and redeploy.`,
  );
}

/**
 * Tries the remembered/configured model, then known fallbacks, then models the
 * key itself lists. The first that works is remembered for this server instance.
 */
async function withModelFallback<T>(client: OpenAI, kind: "image" | "text", configured: string, fallbacks: string[], run: (model: string) => Promise<T>): Promise<T> {
  const tried = new Set<string>();
  const attempt = async (models: string[]): Promise<{ ok: true; out: T } | { ok: false }> => {
    for (const model of models) {
      if (tried.has(model)) continue;
      tried.add(model);
      try {
        const out = await run(model);
        if (workingModel[kind] !== model) {
          if (model !== configured) console.warn(`[ai] ${kind} model "${configured}" unavailable; using "${model}". Set OPENAI_${kind.toUpperCase()}_MODEL=${model} to skip the search.`);
          workingModel[kind] = model;
        }
        return { ok: true, out };
      } catch (e) {
        if (!isModelUnavailable(e)) throw e;
      }
    }
    return { ok: false };
  };
  const first = await attempt([workingModel[kind] ?? configured, configured, ...fallbacks]);
  if (first.ok) return first.out;
  const available = await listModels(client);
  const second = await attempt(rankDiscovered(available, kind).slice(0, 4));
  if (second.ok) return second.out;
  throw noModelError(kind, [...tried], available);
}

function openaiProvider(): AIProvider {
  const client = new OpenAI({ apiKey: config.openai.apiKey });

  async function json<T>(schema: z.ZodType<T>, system: string, user: string): Promise<T> {
    const res = await withModelFallback(client, "text", config.openai.textModel, TEXT_FALLBACKS, (model) =>
      client.chat.completions.create({
        model,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
      }),
    );
    const raw = res.choices[0]?.message?.content ?? "{}";
    let data: unknown;
    try {
      data = JSON.parse(raw);
    } catch {
      console.error("[ai] response was not JSON:", raw.slice(0, 500));
      throw new z.ZodError([{ code: "custom", path: [], message: "Response was not valid JSON", input: raw }]);
    }
    const parsed = schema.safeParse(data);
    if (!parsed.success) {
      console.error("[ai] response failed validation:", JSON.stringify(parsed.error.issues).slice(0, 2000));
      throw parsed.error;
    }
    return parsed.data;
  }

  async function carCodeTitles(items: TitleSource[]): Promise<TitleSuggestion[]> {
    const system = `You recognise classic and modern car generations in artwork for an Etsy seller who sells original car illustrations.
For each listing you get its current title and its main photo (in the same order). Look at the car in the photo.
- If it is clearly a BMW model you can recognise, give its chassis code: e.g. 2002 (use "2002"), E9, E21, E24, E28, E30, E34, E36, E39, E46, E60, E90/E92, F80, G80, Z3 or Z4. For an M version add the code only (e.g. "E30", never "M3").
- Then return the current title with that code added ONCE in a natural place near the start (e.g. "Retro Sunset Racer" → "Retro E30 Sunset Racer"). Keep every other word, the order and the length (max 140 characters).
- Never add the word BMW, any logo name, "M3", "M Power" or other trademarks; never remove anything else.
- If you aren't confident, or the car isn't a BMW, or there's no car, return the title exactly unchanged and "code": null.
- If the title already contains a chassis code, return it unchanged with that code.
Reply with JSON: {"listings":[{"id": number, "code": string|null, "title": string}]}`;
    const out: TitleSuggestion[] = [];
    for (let i = 0; i < items.length; i += 8) {
      const chunk = items.slice(i, i + 8);
      const content: OpenAI.Chat.Completions.ChatCompletionContentPart[] = [{ type: "text", text: JSON.stringify({ listings: chunk.map((x) => ({ id: x.id, title: x.title })) }) }];
      for (const x of chunk) {
        content.push({ type: "text", text: `Photo for listing ${x.id}:` });
        if (x.image) content.push({ type: "image_url", image_url: { url: x.image, detail: "low" } });
        else content.push({ type: "text", text: "(no photo)" });
      }
      const res = await withModelFallback(client, "text", config.openai.textModel, TEXT_FALLBACKS, (model) =>
        client.chat.completions.create({ model, response_format: { type: "json_object" }, messages: [{ role: "system", content: system }, { role: "user", content }] }),
      );
      const parsed = TitleSuggestionsSchema.safeParse(JSON.parse(res.choices[0]?.message?.content ?? "{}"));
      if (parsed.success) out.push(...parsed.data.map((s) => (s.code ? s : { ...s, title: chunk.find((c) => c.id === s.id)?.title ?? s.title })));
    }
    return out;
  }

  return {
    id: "openai",
    async suggestTitles(items, { withTags, carCodes }) {
      if (carCodes) return carCodeTitles(items);
      const system = `You improve Etsy listing titles for a print-on-demand shop. For each listing write a better title:
- At most 140 characters; lead with what the design shows (its words / subject / style), then the product it's on, then 1-3 gift or occasion phrases buyers search for.
- Name ONLY that listing's own product (given as "product"); never mention any other product type.
- Never use file-name-like words (IMG, DSC, scan, upload, final, copy, v2) or the word "design" twice.
- Title Case, no ALL-CAPS words, no emoji, at most one each of & % : characters, no brand names, characters, celebrities or trademarks.
- Keep strong search phrases from the current title and tags when they are accurate.${withTags ? `
- Also give 13 tags: each at most 20 characters, lowercase, no duplicates, phrases shoppers type, only about this listing's product.` : ""}
Reply with JSON: {"listings":[{"id": number, "title": string${withTags ? ', "tags": string[]' : ""}}]}`;
      const out: TitleSuggestion[] = [];
      for (let i = 0; i < items.length; i += 15) {
        const chunk = items.slice(i, i + 15).map((x) => ({ ...x, description: x.description.slice(0, 400) }));
        out.push(...(await json(TitleSuggestionsSchema, system, JSON.stringify({ listings: chunk }))));
      }
      return out;
    },
    async describeImage(image, hint) {
      const sharp = (await import("sharp")).default;
      const small = await sharp(image).resize({ width: 768, height: 768, fit: "inside", withoutEnlargement: true }).flatten({ background: "#ffffff" }).jpeg({ quality: 85 }).toBuffer();
      const system = `You look at artwork a seller uploaded for a print-on-demand ${labelFor(PRODUCT_TYPES, hint.productType)} and describe it so a copywriter can write the Etsy listing. Reply with JSON only:
{"name": "a short, catchy product name for the artwork, 2-6 words, Title Case, no product type, e.g. \"Retro Roller Skate Blossoms\"",
 "concept": "1-2 sentences describing exactly what the artwork shows: subject, pose, colours, art style, mood",
 "text": "any words printed in the artwork, exactly as written, or empty",
 "niche": "the interest or niche it appeals to, e.g. \"dog lovers\", \"retro roller skating\"",
 "audience": "who would buy it, e.g. \"women who love 70s style\"",
 "style": one of ${DESIGN_STYLES.map((s) => s.id).join("|")},
 "keywords": ["5-10 search phrases shoppers would type"]}
Describe only what is visible. If it shows a recognisable brand, logo, character or celebrity, don't name it; describe it generically. Never use the file name or words like "upload", "image" or "photo" in the name.`;
      const res = await withModelFallback(client, "text", config.openai.textModel, TEXT_FALLBACKS, (model) =>
        client.chat.completions.create({
          model,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: system },
            { role: "user", content: [
              { type: "text", text: hint.note ? `Seller's note: ${hint.note}` : "Describe this artwork." },
              { type: "image_url", image_url: { url: `data:image/jpeg;base64,${small.toString("base64")}`, detail: "low" } },
            ] },
          ],
        }),
      );
      const parsed = ImageDescriptionSchema.safeParse(JSON.parse(res.choices[0]?.message?.content ?? "{}"));
      return parsed.success && parsed.data.name && parsed.data.concept ? parsed.data : null;
    },
    async editImage(image, opts) {
      const [w, h] = opts.size.split("x").map(Number);
      const key = pickKeyColor(opts.palette);
      const keyedPrompt = `${opts.prompt.replace(/,? ?on a fully transparent background/i, "")} ${keyedBackgroundPrompt(key)}`;
      const keyed = (model: string) => opts.transparent && noTransparency.has(model);
      const call = async (model: string) =>
        client.images.edit({
          model,
          image: await toFile(image, "photo.png", { type: "image/png" }),
          prompt: keyed(model) ? keyedPrompt : opts.prompt,
          size: opts.size,
          quality: opts.quality,
          ...(keyed(model) ? {} : { background: opts.transparent ? ("transparent" as const) : ("auto" as const) }),
          output_format: "png",
        });
      const one = async (model: string) => {
        try {
          return { res: await call(model), keyed: keyed(model) };
        } catch (e) {
          if (opts.transparent && !noTransparency.has(model) && e instanceof OpenAI.APIError && /transparent/i.test(e.message)) {
            noTransparency.add(model);
            return { res: await call(model), keyed: true };
          }
          throw e;
        }
      };
      const { res, keyed: wasKeyed } = await withModelFallback(client, "image", config.openai.imageModel, IMAGE_FALLBACKS, one);
      const b64 = res.data?.[0]?.b64_json;
      if (!b64) throw new Error("The image model returned no image.");
      let data: Buffer = Buffer.from(b64, "base64");
      if (wasKeyed) data = await removeKeyedBackground(data, key.hex);
      return { data, format: "png", width: w, height: h, transparent: opts.transparent, prompt: wasKeyed ? keyedPrompt : opts.prompt };
    },
    async generateArtwork(brief, opts) {
      const prompt = buildImagePrompt(brief, opts.refinement);
      const [w, h] = opts.size.split("x").map(Number);
      // Some models (e.g. gpt-image-2) can't output transparency: for those, paint
      // on a flat key colour chosen away from the palette and remove it afterwards.
      const key = pickKeyColor(brief.palette);
      const keyedPrompt = `${prompt.replace(/Isolated design on a fully transparent background,?/i, "Isolated design,")} ${keyedBackgroundPrompt(key)}`;
      const keyed = (model: string) => opts.transparent && noTransparency.has(model);
      const call = (model: string) =>
        client.images.generate({
          model,
          prompt: keyed(model) ? keyedPrompt : prompt,
          size: opts.size,
          quality: opts.quality,
          ...(keyed(model) ? {} : { background: opts.transparent ? ("transparent" as const) : ("auto" as const) }),
          output_format: "png",
        });
      const one = async (model: string) => {
        try {
          return { res: await call(model), keyed: keyed(model) };
        } catch (e) {
          if (opts.transparent && !noTransparency.has(model) && e instanceof OpenAI.APIError && /transparent/i.test(e.message)) {
            noTransparency.add(model);
            return { res: await call(model), keyed: true };
          }
          throw e;
        }
      };
      // First image settles which model works; the rest run in parallel on it
      // (single-image calls are more robust across models than n>1).
      const first = await withModelFallback(client, "image", config.openai.imageModel, IMAGE_FALLBACKS, one);
      const rest = await Promise.all(Array.from({ length: opts.count - 1 }, () => one(workingModel.image ?? config.openai.imageModel)));
      const out: GeneratedImage[] = [];
      for (const { res, keyed: wasKeyed } of [first, ...rest]) {
        for (const d of res.data ?? []) {
          if (!d.b64_json) continue;
          let data: Buffer = Buffer.from(d.b64_json, "base64");
          if (wasKeyed) data = await removeKeyedBackground(data, key.hex);
          out.push({ data, format: "png", width: w, height: h, transparent: opts.transparent, prompt: wasKeyed ? keyedPrompt : prompt });
        }
      }
      return out;
    },
    async generateListing(design, template, settings) {
      const parsed = await json(ListingSchema, buildListingSystemPrompt(template, settings), buildListingUserPrompt(design));
      return { ...parsed, pricing: parsed.pricing.map((p) => ({ ...p, productType: p.productType as ProductType, compareAt: p.compareAt ?? null })), provider: "openai" };
    },
    async generateTrends(filters) {
      const count = filters.count ?? 4;
      const system = `You brainstorm print-on-demand apparel and accessory design opportunities for an Etsy seller.

SELLING CALENDAR
${calendarForPrompt()}
Unless the user's filters name a season, make roughly half the ideas target the NOW/SOON seasons (prefer ones with the most selling time left) and the rest evergreen. Never return an out-of-season idea unless filters.season asks for it. In "reasoning", say when to list it and why the timing works.
`
        + ` You do NOT have access to live sales or search data, so present scores as rough judgement, and say so in "reasoning". Never suggest trademarked brands, characters, sports teams, car makers, celebrities or copyrighted phrases.
Return ONLY a JSON object of the form {"ideas": [ ... ]} with exactly ${count} ideas. Each idea has these keys:
- title, audience, niche, concept, suggestedArtwork, aesthetic, reasoning: strings
- phrases: array of 3 short original slogan strings
- palette: array of 4 hex colours like "#1f2937"
- style: exactly one of ${STYLE_IDS.map((x) => `"${x}"`).join(", ")}
- season: exactly one of ${SEASONS.map((x) => `"${x}"`).join(", ")}
- keywords: array of 5 Etsy search phrases a buyer would type (2–4 words each, lowercase)
- opportunityScore: integer 0–100
- competition: "low", "medium" or "high"`;
      const user = JSON.stringify({ count, filters });
      const ideas = await json(TrendSchema, system, user);
      if (!ideas.length) throw new z.ZodError([{ code: "custom", path: ["ideas"], message: "No usable ideas", input: null }]);
      return ideas.map((i) => ({ ...i, source: "ai-generated" as const }));
    },
    async generateThemeIdeas(theme, count) {
      const system = `You write design ideas for a print-on-demand Etsy shop (tumblers, tees, tank tops, long sleeves, hoodies). The user gives ONE theme. Return ${count} DIFFERENT designs that clearly belong to that theme as a matching collection, but each with its own angle: vary the joke or sentiment, the subject of the illustration and the layout.
Rules:
- "text": a short original phrase printed on the product (2–6 words), or "" for an illustration-only design (at most 1 in 5).
- "concept": one sentence describing the artwork (subject, style, composition) for an image model.
- 100% original: never name or depict trademarked brands, logos, car makers or models, chassis codes, sports teams, characters, celebrities or real people, and never use well-known copyrighted slogans.
- No two ideas may share the same phrase or main subject.
Return ONLY JSON: {"ideas":[{"text":"...","concept":"..."}]}`;
      const ideas = await json(ThemeIdeasSchema, system, JSON.stringify({ theme, count }));
      if (!ideas.length) throw new z.ZodError([{ code: "custom", path: ["ideas"], message: "No usable ideas", input: null }]);
      return ideas.slice(0, count);
    },
    async generateSocialPosts(sources, platforms, settings) {
      const shop = settings.brand.name || "our shop";
      const system = `You write social media posts that promote live Etsy listings of ${shop}, a small print-on-demand shop. Brand voice: ${settings.brand.voice || "friendly, playful, enthusiast"}.
For EVERY listing in the input, write one post for EACH of these platforms: ${platforms.join(", ")}.
Platform rules:
- pinterest: "title" is a keyword-rich pin title people would search for (max 90 chars, no hashtags, no emoji). "text" is the pin description: 2–3 natural sentences (200–400 chars) that work the item's search phrases in, say it is an original design printed to order, and end with a soft call to action. "keywords": 5–8 lowercase search phrases. "altText": one plain sentence describing the product image for screen readers. "hashtags": [].
- instagram: "title" is a short scroll-stopping hook (max 60 chars, emoji ok). "text" is the caption WITHOUT hashtags: 2–4 short lines, a question or tag-a-friend prompt, and "Link in bio" (never paste URLs). "hashtags": 10–15 relevant community hashtags mixing big and niche tags. "altText": one sentence.
- tiktok: "title" is the on-screen hook text (max 70 chars). "text" is a 1–2 line caption without hashtags. "hashtags": 4–6. "videoIdea": one or two sentences on what to film in 7–15 seconds using the product (setting, shot, reveal) that a solo seller can shoot on a phone.
Rules:
- Use the listing's "theme" and "section" to pitch it to the right community (e.g. car enthusiasts, gamers, cosy winter lovers) and as a gift.
- Never mention or tag trademarked brands, car makers, model names, chassis codes, sports teams, characters or celebrities, even if a tag hints at one.
- Do not invent facts (materials, sizes, discounts, shipping times, reviews). Do not include prices or URLs.
- Vary wording across listings; no two posts may share a title.
Return ONLY JSON: {"posts":[{"listingId":123,"platform":"pinterest","title":"","text":"","hashtags":[],"altText":"","keywords":[],"videoIdea":""}]}`;
      const user = JSON.stringify({ listings: sources.map((s) => ({ listingId: s.listingId, title: s.title, tags: s.tags, section: s.section, theme: s.theme })) });
      const posts = await json(SocialPostsSchema, system, user);
      const ids = new Set(sources.map((s) => s.listingId));
      return posts.filter((p) => ids.has(p.listingId) && platforms.includes(p.platform) && (p.title || p.text));
    },
  };
}

const SOCIAL_PLATFORM_IDS = ["pinterest", "instagram", "tiktok"] as const;
export const SocialPostsSchema = z
  .object({
    posts: z
      .array(
        z
          .object({
            listingId: z.coerce.number(),
            platform: lenientEnum(SOCIAL_PLATFORM_IDS, "instagram"),
            title: text,
            text: text,
            hashtags: strArray(15),
            altText: text,
            keywords: strArray(10),
            videoIdea: text,
          })
          .loose(),
      )
      .optional()
      .default([]),
  })
  .loose()
  .transform((o) =>
    o.posts.map((p) => ({
      ...p,
      title: p.title.trim().slice(0, 100),
      text: p.text.trim().slice(0, 2000),
      altText: p.altText.trim().slice(0, 500),
      videoIdea: p.videoIdea.trim().slice(0, 500),
      hashtags: p.hashtags.map((h) => "#" + h.replace(/^#+/, "").replace(/\s+/g, "")).filter((h) => h.length > 1),
      keywords: p.keywords.map((k) => k.replace(/^#+/, "").toLowerCase()),
    })),
  );

let cached: AIProvider | null = null;
export function getAIProvider(): AIProvider {
  if (!isOpenAIEnabled()) return mockProvider;
  return (cached ??= openaiProvider());
}

export function describeAIError(err: unknown): string {
  if (err instanceof OpenAI.APIError) {
    if (err.status === 401) return "OpenAI rejected the API key (401). Check OPENAI_API_KEY.";
    if (err.status === 429) return "OpenAI rate limit or quota reached (429). Try again shortly or check billing.";
    if (err.status === 400) return `OpenAI rejected the request: ${err.message}`;
    if (err.status === 403) return `OpenAI denied access (403): ${err.message}. GPT Image models need a verified organization (platform.openai.com → Settings → Organization → General → Verify Organization).`;
    return `OpenAI error ${err.status}: ${err.message}`;
  }
  if (err instanceof z.ZodError) return "The AI response did not match the expected format. Try again.";
  return err instanceof Error ? err.message : "Unknown AI error";
}
