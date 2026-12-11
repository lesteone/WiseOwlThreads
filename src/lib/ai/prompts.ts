import { artworkShape, DESIGN_STYLES, isApparelType, PRINT_PLACEMENTS, PRODUCT_TYPES, type ProductType, type AppSettings, type Design, type DesignBrief, type ListingTemplate } from "../types";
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

const DRINK_WRAP = "keep text and key elements in the middle 60%, nothing important near the left/right edges where the wrap seam is";
function productBrief(pt: ProductType, product: string, placement: string): string {
  const p = product.toLowerCase();
  switch (pt) {
    case "tumbler": return `Original graphic for a 20oz sublimation tumbler (${placement.toLowerCase()} print). Wide horizontal composition that reads well when curved around a cup; ${DRINK_WRAP}.`;
    case "mug": return `Original graphic for a ceramic coffee mug (${placement.toLowerCase()} print). Wide horizontal composition that reads well on a curved mug; ${DRINK_WRAP}.`;
    case "cancooler": return "Original graphic for a can cooler / beverage holder sleeve. Compact, bold composition that reads from a distance; keep key elements centered.";
    case "waterbottle": return "Original graphic for a slim water bottle. Tall, narrow composition with key elements centered.";
    case "phonecase": return "Original graphic for a phone case back. Tall portrait composition; keep the top-left corner area free of important details (camera cut-out) and keep text away from the edges.";
    case "sticker": case "magnet": case "keychain": case "coaster": return `Original graphic for a ${p}. Compact, self-contained badge-like composition with a clear silhouette and bold, simple shapes that read at small sizes.`;
    case "mousepad": case "gamingmousepad": case "deskmat": return `Original graphic for a rectangular ${p}. Wide horizontal composition that fills the surface; keep text away from the edges.`;
    case "puzzle": return "Original illustration for a jigsaw puzzle. Wide horizontal, detail-rich scene that fills the whole frame.";
    case "poster": case "blanket": return `Original artwork for a ${p}. Tall portrait composition that fills the frame.`;
    case "pillow": return "Original graphic for a square throw pillow. Centered square composition.";
    default:
      return isApparelType(pt) ? `Original apparel graphic for a ${p} (${placement.toLowerCase()} print).` : `Original graphic for a ${p} (${placement.toLowerCase()} print), sized to the ${artworkShape(pt)} print area.`;
  }
}

export function buildImagePrompt(brief: DesignBrief, refinement?: string): string {
  const product = labelFor(PRODUCT_TYPES, brief.productType);
  const placement = labelFor(PRINT_PLACEMENTS, brief.placement);
  const parts = [
    productBrief(brief.productType, product, placement),
    `Concept: ${brief.concept}.`,
    brief.text ? `Include this exact text, spelled correctly: "${brief.text}".` : "No text.",
    brief.niche && `Niche: ${brief.niche}.`,
    brief.audience && `Target audience: ${brief.audience}.`,
    `Style: ${labelFor(DESIGN_STYLES, brief.style)} — ${STYLE_GUIDANCE[brief.style] ?? ""}.`,
    brief.palette.length ? `Color palette: ${brief.palette.join(", ")}.` : "",
    `Complexity: ${brief.complexity}.`,
    isApparelType(brief.productType)
      ? "Isolated design on a fully transparent background, no garment, no mockup, no background scene, centered with clean edges, crisp vector-like shapes suitable for DTG and screen printing."
      : `Isolated design on a fully transparent background, no ${product.toLowerCase()} or product mockup, no background scene, crisp clean shapes and bold readable text that stays legible when printed small.`,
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
    task: `Write a complete product listing for this design on a ${labelFor(PRODUCT_TYPES, b.productType).toLowerCase()}. Base the title on what the artwork shows (concept / text_on_design), never on file-name-like words such as IMG, DSC, scan, upload, final or copy. Mention only this product (${labelFor(PRODUCT_TYPES, b.productType).toLowerCase()}); never name any other product type (no "phone case" on a water bottle, etc.).`,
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
      pricing: `[{productType: one of ${PRODUCT_TYPES.map((p) => p.id).join("|")}, price: number, compareAt: number|null, rationale: string}]`,
      attributes: "Record<string,string> e.g. Material, Fit, Print method, Care, Occasion, Recipient",
      socialCaptions: "[{platform: instagram|pinterest|tiktok|facebook, text: string}]",
    },
  });
}
