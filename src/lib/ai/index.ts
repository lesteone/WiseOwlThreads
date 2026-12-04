import "server-only";
import OpenAI from "openai";
import { z } from "zod";
import { config, isOpenAIEnabled } from "../config";
import type { AppSettings, Design, DesignBrief, ListingTemplate, ProductType } from "../types";
import { generateMockArtwork, PRINT_H, PRINT_W } from "./mock-artwork";
import { mockListing, mockTrends, type ListingDraft, type TrendDraft } from "./mock-text";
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
}

// ── Mock ─────────────────────────────────────────────────────
const mockProvider: AIProvider = {
  id: "mock",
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
};

// ── OpenAI ───────────────────────────────────────────────────
const ListingSchema = z.object({
  etsyTitle: z.string().transform((s) => s.slice(0, 140)),
  shopifyTitle: z.string(),
  description: z.string(),
  etsyTags: z.array(z.string()).transform((t) => Array.from(new Set(t.map((x) => x.toLowerCase().trim().slice(0, 20)))).slice(0, 13)),
  seoKeywords: z.array(z.string()),
  metaDescription: z.string().transform((s) => s.slice(0, 160)),
  altText: z.string(),
  pricing: z.array(
    z.object({
      productType: z.enum(["tshirt", "sweatshirt", "hoodie", "tumbler", "mousepad", "tote"]),
      price: z.coerce.number(),
      compareAt: z.coerce.number().nullable().optional(),
      rationale: z.string().default(""),
    }),
  ),
  attributes: z.record(z.string(), z.coerce.string()),
  socialCaptions: z.array(z.object({ platform: z.enum(["instagram", "pinterest", "tiktok", "facebook"]), text: z.string() })),
});

const TrendSchema = z.object({
  ideas: z.array(
    z.object({
      title: z.string(),
      audience: z.string(),
      niche: z.string(),
      concept: z.string(),
      suggestedArtwork: z.string(),
      phrases: z.array(z.string()),
      palette: z.array(z.string()),
      style: z.enum(["vintage-distressed", "retro", "western", "minimalist", "streetwear", "gothic", "funny-sarcastic", "varsity", "cute-illustration", "nature", "abstract", "typography"]),
      aesthetic: z.string(),
      season: z.enum(["evergreen", "spring", "summer", "fall", "winter", "halloween", "holiday", "valentines"]),
      keywords: z.array(z.string()),
      opportunityScore: z.coerce.number().min(0).max(100),
      competition: z.enum(["low", "medium", "high"]),
      reasoning: z.string(),
    }),
  ),
});

function openaiProvider(): AIProvider {
  const client = new OpenAI({ apiKey: config.openai.apiKey });

  async function json<T>(schema: z.ZodType<T>, system: string, user: string): Promise<T> {
    const res = await client.chat.completions.create({
      model: config.openai.textModel,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
    });
    const raw = res.choices[0]?.message?.content ?? "{}";
    return schema.parse(JSON.parse(raw));
  }

  return {
    id: "openai",
    async generateArtwork(brief, opts) {
      const prompt = buildImagePrompt(brief, opts.refinement);
      const [w, h] = opts.size.split("x").map(Number);
      // Generate in parallel single-image calls: more robust across models than n>1.
      const results = await Promise.all(
        Array.from({ length: opts.count }, () =>
          client.images.generate({
            model: config.openai.imageModel,
            prompt,
            size: opts.size,
            quality: opts.quality,
            background: opts.transparent ? "transparent" : "auto",
            output_format: "png",
          }),
        ),
      );
      return results.flatMap((res) =>
        (res.data ?? [])
          .filter((d) => d.b64_json)
          .map((d) => ({ data: Buffer.from(d.b64_json!, "base64"), format: "png" as const, width: w, height: h, transparent: opts.transparent, prompt })),
      );
    },
    async generateListing(design, template, settings) {
      const parsed = await json(ListingSchema, buildListingSystemPrompt(template, settings), buildListingUserPrompt(design));
      return { ...parsed, pricing: parsed.pricing.map((p) => ({ ...p, productType: p.productType as ProductType, compareAt: p.compareAt ?? null })), provider: "openai" };
    },
    async generateTrends(filters) {
      const system = `You brainstorm print-on-demand apparel design opportunities. You do NOT have access to live sales or search data, so present scores as rough judgement, and say so in "reasoning". Never suggest trademarked brands, characters, sports teams, celebrities or copyrighted phrases. Return JSON: {"ideas": [...]}.`;
      const user = JSON.stringify({
        count: filters.count ?? 4,
        filters,
        fields: "title, audience, niche, concept, suggestedArtwork, phrases[3], palette[4 hex], style (enum), aesthetic, season (enum), keywords[5], opportunityScore 0-100, competition low|medium|high, reasoning",
      });
      const parsed = await json(TrendSchema, system, user);
      return parsed.ideas.map((i) => ({ ...i, source: "ai-generated" as const }));
    },
  };
}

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
    if (err.status === 403) return "This OpenAI organization may need verification to use the selected image model (403).";
    return `OpenAI error ${err.status}: ${err.message}`;
  }
  if (err instanceof z.ZodError) return "The AI response did not match the expected format. Try again.";
  return err instanceof Error ? err.message : "Unknown AI error";
}
