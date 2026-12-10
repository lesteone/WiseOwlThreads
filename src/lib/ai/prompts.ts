import { DESIGN_STYLES, PRINT_PLACEMENTS, PRODUCT_TYPES, type AppSettings, type Design, type DesignBrief, type ListingTemplate } from "../types";
import { labelFor } from "../utils";
import { IP_SAFETY_INSTRUCTIONS } from "./safety";

const STYLE_GUIDANCE: Record<string, string> = {
  "vintage-distressed": "vintage screen-print look, subtle worn/distressed texture, limited 3–4 spot colors, badge or emblem composition",
  retro: "1970s retro aesthetic, sunset stripes, rounded bold type, warm limited palette",
  western: "western Americana, rope/star ornaments, slab-serif lettering, desert motifs",
  minimalist: "minimal line art, generous negative space, small refined typography, 1–2 colors",
  streetwear: "bold streetwear graphic, oversized condensed type, high contrast, layered outlines",
  gothic: "dark gothic illustration, crescent moons, ornate frames, blackletter typography",
  "funny-sarcastic": "punchy humorous typography-led design, clean bold lettering, simple doodle accents",
  varsity: "collegiate varsity lettering with outlines, arched text, athletic numerals",
  "cute-illustration": "cute kawaii illustration, rounded shapes, soft pastel palette, friendly characters",
  nature: "outdoorsy nature illustration, mountains, pines, sun, badge layout",
  abstract: "abstract geometric shapes, balanced composition, modern art print feel",
  typography: "typography-only composition, mixed type weights and styles, strong hierarchy",
};

export function buildImagePrompt(brief: DesignBrief, refinement?: string): string {
  const product = labelFor(PRODUCT_TYPES, brief.productType);
  const placement = labelFor(PRINT_PLACEMENTS, brief.placement);
  const parts = [
    brief.productType === "tumbler"
      ? `Original graphic for a 20oz sublimation tumbler (${placement.toLowerCase()} print). Wide horizontal composition that reads well when curved around a cup; keep text and key elements in the middle 60%, nothing important near the left/right edges where the wrap seam is.`
      : brief.productType === "mousepad"
        ? "Original graphic for a rectangular mouse pad / desk mat. Wide horizontal composition."
        : `Original apparel graphic for a ${product.toLowerCase()} (${placement.toLowerCase()} print).`,
    `Concept: ${brief.concept}.`,
    brief.text ? `Include this exact text, spelled correctly: "${brief.text}".` : "No text.",
    brief.niche && `Niche: ${brief.niche}.`,
    brief.audience && `Target audience: ${brief.audience}.`,
    `Style: ${labelFor(DESIGN_STYLES, brief.style)} — ${STYLE_GUIDANCE[brief.style] ?? ""}.`,
    brief.palette.length ? `Color palette: ${brief.palette.join(", ")}.` : "",
    `Complexity: ${brief.complexity}.`,
    brief.productType === "tumbler" || brief.productType === "mousepad"
      ? "Isolated design on a fully transparent background, no cup or product mockup, no background scene, crisp clean shapes and bold readable text suitable for sublimation printing."
      : "Isolated design on a fully transparent background, no garment, no mockup, no background scene, centered with clean edges, crisp vector-like shapes suitable for DTG and screen printing.",
    IP_SAFETY_INSTRUCTIONS,
    brief.instructions && `Additional instructions: ${brief.instructions}`,
    refinement && `Refinement: ${refinement}`,
  ];
  return parts.filter(Boolean).join(" ");
}

export function buildListingSystemPrompt(template: ListingTemplate, settings: AppSettings) {
  return `You are an ecommerce copywriter for a print-on-demand apparel brand called "${settings.brand.name}".
Brand voice: ${settings.brand.voice}. Template: "${template.name}" (${template.category}). Tone: ${template.tone}.
Description structure: ${template.structure}
Rules:
- Natural, persuasive, readable copy. No keyword stuffing, no ALL CAPS, no false claims (e.g. "organic") unless stated.
- Never mention or imply trademarked brands, characters, sports leagues or celebrities.
- Etsy title ≤ 140 characters; front-load the most relevant phrase.
- Exactly 13 Etsy tags, each ≤ 20 characters, lowercase, no duplicates.
- Shopify meta description ≤ 160 characters.
- Return ONLY JSON matching the requested schema.`;
}

export function buildListingUserPrompt(design: Design) {
  const b = design.brief;
  return JSON.stringify({
    task: "Write a complete product listing for this apparel design.",
    design: {
      name: design.name,
      concept: b.concept,
      text_on_design: b.text,
      niche: b.niche,
      audience: b.audience,
      style: labelFor(DESIGN_STYLES, b.style),
      colors: b.palette,
      primary_product: labelFor(PRODUCT_TYPES, b.productType),
      tags: design.tags,
    },
    schema: {
      etsyTitle: "string",
      shopifyTitle: "string",
      description: "string (plain text, paragraphs separated by blank lines, may include '• ' bullet lines)",
      etsyTags: "string[13]",
      seoKeywords: "string[8-12]",
      metaDescription: "string",
      altText: "string (describe the artwork for accessibility, ≤ 125 chars)",
      pricing: "[{productType: one of tshirt|sweatshirt|hoodie|tumbler|mousepad|tote, price: number, compareAt: number|null, rationale: string}]",
      attributes: "Record<string,string> e.g. Material, Fit, Print method, Care, Occasion, Recipient",
      socialCaptions: "[{platform: instagram|pinterest|tiktok|facebook, text: string}]",
    },
  });
}
