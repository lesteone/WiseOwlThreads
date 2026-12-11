import { listingWindowText, SEASON_INFO, seasonStatus, sellingCalendar } from "../seasonal";
import {
  DESIGN_STYLES,
  isApparelType,
  PRODUCT_TYPES,
  type AppSettings,
  type Competition,
  type Design,
  type DesignStyle,
  type Listing,
  type ListingTemplate,
  type ProductType,
  type Season,
  type TrendIdea,
} from "../types";
import { hashString, labelFor, pick, seededRandom, titleCase } from "../utils";

export type ListingDraft = Omit<Listing, "id" | "designId" | "templateId" | "status" | "createdAt" | "updatedAt">;

const clampTag = (t: string) => t.toLowerCase().replace(/[^a-z0-9 &'-]/g, "").trim().slice(0, 20).trim();

/** Template-driven listing copy used when no text model is configured. */
export function mockListing(design: Design, template: ListingTemplate, settings: AppSettings): ListingDraft {
  const b = design.brief;
  const r = seededRandom(hashString(design.id + template.id));
  const product = labelFor(PRODUCT_TYPES, b.productType);
  const style = labelFor(DESIGN_STYLES, b.style);
  const phrase = b.text?.trim() ? titleCase(b.text.trim()) : titleCase(design.name);
  const niche = b.niche || "everyday";
  const audience = b.audience || "anyone with great taste";
  const productLower = product.toLowerCase();

  const isApparel = isApparelType(b.productType);
  const etsyTitle = [
    `${phrase} ${product}`,
    `${titleCase(style)} ${titleCase(niche)} ${isApparel ? "Apparel" : "Gift"}`,
    `Gift for ${titleCase(audience.split(",")[0])}`,
    isApparel ? "Unisex Graphic Tee" : `Original ${product} Design`,
  ]
    .join(", ")
    .slice(0, 140);
  const shopifyTitle = `${phrase} — ${style} ${product}`;

  const openers = [
    `Some ${productLower}s just get it. This one says "${phrase}" so you don't have to.`,
    `Made for ${audience} who like their style with a point of view.`,
    `A ${style.toLowerCase()} design for the ${niche.toLowerCase()} crowd — easy to wear, hard to ignore.`,
  ];
  const description = [
    pick(openers, r),
    `${b.concept.charAt(0).toUpperCase() + b.concept.slice(1)}. We designed it in-house in a ${style.toLowerCase()} style${b.palette.length ? " with a carefully limited color palette" : ""}, so it looks great on its own or layered under a jacket.`,
    `Why you'll love it:\n• Original artwork by ${settings.brand.name}\n• Soft, comfortable everyday fit\n• Printed on demand just for you — less waste\n• Makes an easy gift for ${audience.toLowerCase()}`,
    `Sizing & care: Unisex sizing — check the size chart in the photos. Machine wash cold inside out, tumble dry low, do not iron directly on the print.`,
    template.category.toLowerCase().includes("gift") ? `Gift-ready: add a note at checkout and we'll keep the receipt out of the package.` : `Questions? Message us any time — we're happy to help you pick the right size.`,
  ].join("\n\n");

  const baseTags = [
    `${niche} ${isApparel ? "shirt" : productLower}`, `${niche} gift`, `${style} ${isApparel ? "shirt" : "gift"}`, `${phrase}`.slice(0, 20), isApparel ? "graphic tee" : productLower, isApparel ? "unisex shirt" : "unique gift",
    `gift for ${audience.split(" ")[0]}`, `${b.style.replace("-", " ")} ${isApparel ? "tee" : "gift"}`, "funny gift", isApparel ? "trendy shirt" : "gift for her",
    `${niche} lover`, "birthday gift", "original design", isApparel ? "aesthetic shirt" : `${productLower} gift`, isApparel ? "comfort tee" : "gift idea",
  ];
  const etsyTags = Array.from(new Set(baseTags.map(clampTag).filter((t) => t.length > 2))).slice(0, 13);
  while (etsyTags.length < 13) etsyTags.push(clampTag(`${niche} ${etsyTags.length}`));

  const seoKeywords = Array.from(
    new Set([`${phrase.toLowerCase()} ${productLower}`, `${niche.toLowerCase()} ${productLower}`, `${style.toLowerCase()} graphic tee`, `gift for ${audience.toLowerCase()}`, `${niche.toLowerCase()} gift ideas`, `unique ${productLower}`, `${b.style.replace("-", " ")} apparel`, "print on demand apparel"]),
  );

  const metaDescription = `${phrase} ${productLower} in a ${style.toLowerCase()} style. Original ${niche.toLowerCase()} design, soft unisex fit, printed on demand. Shop ${settings.brand.name}.`.slice(0, 160);
  const altText = `${style} ${productLower} graphic reading "${phrase}" with ${b.palette.length ? "a " + b.palette.length + "-color palette" : "bold artwork"}`.slice(0, 125);

  const pricing = PRODUCT_TYPES.filter((p) => settings.defaultProducts.includes(p.id) || p.id === b.productType).map((p) => {
    const bump = b.complexity === "detailed" ? 2 : 0;
    const price = Math.round((p.basePrice + bump) * 100) / 100;
    return {
      productType: p.id as ProductType,
      price,
      compareAt: Math.round(price * 1.25 * 100) / 100 - 0.01,
      rationale: `Typical POD base cost + shipping leaves ~35–45% margin at ${price.toFixed(2)}; compare-at supports sale framing. (Estimate — verify with your provider's costs.)`,
    };
  });

  return {
    etsyTitle,
    shopifyTitle,
    description,
    etsyTags,
    seoKeywords,
    metaDescription,
    altText,
    pricing,
    attributes: {
      "Primary product": product,
      Style: style,
      Niche: titleCase(niche),
      Recipient: titleCase(audience),
      "Print method": isApparel ? "DTG (direct-to-garment)" : "Printed on demand",
      Fit: isApparel ? "Unisex, true to size" : "N/A",
      Care: isApparel ? "Machine wash cold, inside out" : "See product care instructions",
      Occasion: "Birthday, Everyday, Holiday gift",
    },
    socialCaptions: [
      { platform: "instagram", text: `New drop: "${phrase}" ✨ ${style} vibes for ${audience.toLowerCase()}. Link in bio. #${niche.replace(/\s+/g, "")} #graphictee #smallbusiness` },
      { platform: "pinterest", text: `${phrase} ${product} — ${style.toLowerCase()} ${niche.toLowerCase()} gift idea for ${audience.toLowerCase()}.` },
      { platform: "tiktok", text: `POV: you finally found a shirt that says "${phrase}" 😌 #${niche.replace(/\s+/g, "")}tok #shirtdrop` },
      { platform: "facebook", text: `Meet our newest design, "${phrase}". Original art, printed on demand, made for ${audience.toLowerCase()}.` },
    ],
    provider: "mock",
  };
}

// ── Trend ideas ────────────────────────────────────────────────
const NICHE_POOL: Record<string, { audiences: string[]; phrases: string[]; artwork: string[]; aesthetics: string[] }> = {
  "Teachers": { audiences: ["Elementary teachers", "Teacher appreciation gift buyers"], phrases: ["Running on Coffee and Patience", "Teach Love Inspire", "It's a Good Day to Learn"], artwork: ["apple with tiny books", "pencil banner", "retro chalkboard"], aesthetics: ["Cozy", "Retro"] },
  "Dog lovers": { audiences: ["Dog moms", "New puppy owners"], phrases: ["Dog Hair Don't Care", "My Therapist Has Paws", "Walk Snack Nap Repeat"], artwork: ["paw-print badge", "sleepy dog silhouette", "dog bone frame"], aesthetics: ["Cute", "Minimal"] },
  "Outdoors": { audiences: ["Hikers", "Campers", "National park road-trippers"], phrases: ["Take a Hike", "The Mountains Are Calling", "Stay Wild"], artwork: ["mountain sunset badge", "pine forest circle", "trail map lines"], aesthetics: ["Vintage", "Earthy"] },
  "Nurses": { audiences: ["ER nurses", "Nursing students"], phrases: ["Night Shift Club", "Powered by Caffeine and Compassion", "Scrub Life"], artwork: ["stethoscope heart", "coffee cup + moon", "retro cross badge"], aesthetics: ["Retro", "Bold"] },
  "Book lovers": { audiences: ["Book club members", "Fantasy readers"], phrases: ["Just One More Chapter", "Book Club Social", "Plot Twist Enthusiast"], artwork: ["stacked books with flowers", "open book moon", "library stamp"], aesthetics: ["Dark academia", "Cottagecore"] },
  "Fishing": { audiences: ["Weekend anglers", "Dads who fish"], phrases: ["Reel Cool Dad", "Hooked on Weekends", "Gone Fishin'"], artwork: ["bass jumping badge", "lure illustration", "lake sunset"], aesthetics: ["Vintage", "Americana"] },
  "Gardening": { audiences: ["Plant parents", "Backyard gardeners"], phrases: ["Plant Lady Era", "Grow Through It", "Dirt Therapy"], artwork: ["botanical wreath", "watering can bloom", "seed packet layout"], aesthetics: ["Cottagecore", "Botanical"] },
  "Coffee": { audiences: ["Remote workers", "Coffee snobs"], phrases: ["But First, Coffee Math", "Espresso Yourself", "Decaf Is a Lie"], artwork: ["retro coffee cup", "steam typography", "bean constellation"], aesthetics: ["Retro", "Minimal"] },
  "Fitness": { audiences: ["Gym regulars", "Run club members"], phrases: ["Run Club", "Leg Day Survivor", "Do It Tired"], artwork: ["varsity numerals", "sneaker line art", "barbell badge"], aesthetics: ["Varsity", "Streetwear"] },
  "Halloween": { audiences: ["Spooky season fans", "Witchy aesthetic shoppers"], phrases: ["Stay Spooky", "Witch Better Have My Candy", "Ghouls Night Out"], artwork: ["moon and bats", "cute ghost trio", "tarot card frame"], aesthetics: ["Gothic", "Cute"] },
};

const NICHE_STYLE: Record<string, DesignStyle[]> = {
  Teachers: ["retro", "typography", "cute-illustration"], "Dog lovers": ["cute-illustration", "funny-sarcastic", "minimalist"],
  Outdoors: ["vintage-distressed", "nature", "minimalist"], Nurses: ["retro", "funny-sarcastic", "varsity"],
  "Book lovers": ["gothic", "typography", "minimalist"], Fishing: ["vintage-distressed", "western", "nature"],
  Gardening: ["nature", "cute-illustration", "retro"], Coffee: ["retro", "funny-sarcastic", "typography"],
  Fitness: ["varsity", "streetwear", "typography"], Halloween: ["gothic", "cute-illustration", "vintage-distressed"],
};

const PALETTES = [
  ["#F2E8CF", "#E07A5F", "#3D405B", "#81B29A"], ["#FFF3E2", "#F4A259", "#5B8E7D", "#BC4B51"], ["#1B1B1E", "#D8DBE2", "#A9BCD0", "#58A4B0"],
  ["#FEFAE0", "#DDA15E", "#BC6C25", "#283618"], ["#FFE5EC", "#FFB3C6", "#FB6F92", "#3A0CA3"], ["#0B132B", "#F5F3F4", "#E63946", "#FFB703"],
  ["#EDE0D4", "#9C6644", "#7F5539", "#B08968"], ["#F1FAEE", "#A8DADC", "#457B9D", "#1D3557"],
];

export type TrendDraft = Omit<TrendIdea, "id" | "saved" | "createdAt">;

export function mockTrends(opts: { niche?: string; season?: string; aesthetic?: string; audience?: string; count?: number; salt?: string }): TrendDraft[] {
  const r = seededRandom(hashString(JSON.stringify(opts) + (opts.salt ?? Date.now())));
  const cal = sellingCalendar();
  const timely = [...cal.now, ...cal.soon].map((x) => x.season).filter((x) => x !== "halloween");
  const halloweenOk = opts.season === "halloween" || seasonStatus("halloween").status !== "off";
  const niches = Object.keys(NICHE_POOL).filter((n) => (!opts.niche || n.toLowerCase() === opts.niche.toLowerCase()) && (n !== "Halloween" || halloweenOk || !!opts.niche));
  const nicheList = niches.length ? niches : Object.keys(NICHE_POOL);
  const out: TrendDraft[] = [];
  for (let i = 0; i < (opts.count ?? 4); i++) {
    const niche = pick(nicheList, r);
    const pool = NICHE_POOL[niche];
    const style = pick(NICHE_STYLE[niche], r);
    const phrase = pick(pool.phrases, r);
    const season: Season = (opts.season as Season) || (niche === "Halloween" ? "halloween" : (timely.length && r() < 0.5 ? pick(timely, r) : "evergreen"));
    const score = Math.round(55 + r() * 40);
    const competition: Competition = score > 85 ? "medium" : pick(["low", "medium", "high"] as Competition[], r);
    const audience = opts.audience || pick(pool.audiences, r);
    out.push({
      title: `${phrase} — ${labelFor(DESIGN_STYLES, style)} ${niche.replace(/s$/, "")} design`,
      audience,
      niche,
      concept: `A ${labelFor(DESIGN_STYLES, style).toLowerCase()} graphic built around "${phrase}" featuring a ${pick(pool.artwork, r)}.`,
      suggestedArtwork: pick(pool.artwork, r),
      phrases: [phrase, ...pool.phrases.filter((p) => p !== phrase).slice(0, 2)],
      palette: pick(PALETTES, r),
      style,
      aesthetic: opts.aesthetic || pick(pool.aesthetics, r),
      season,
      keywords: [`${niche.toLowerCase()} shirt`, `${phrase.toLowerCase()}`, `gift for ${audience.toLowerCase().split(" ").slice(-1)[0]}`, `${style.replace("-", " ")} tee`],
      opportunityScore: score,
      competition,
      reasoning: `${season !== "evergreen" ? `Timing: list during ${listingWindowText(season)} (peak ${SEASON_INFO[season].peak}). ` : ""}Simulated estimate: ${niche} is a gift-driven niche with repeat buyers; "${phrase}" is phrase-led and easy to adapt across tees, sweatshirts and tumblers. ${competition === "low" ? "Few close matches in this exact style combination." : "Popular phrasing, so differentiation must come from the artwork style."} Validate with real search data before investing heavily.`,
      source: "simulated",
    });
  }
  return out;
}

/** Simulated theme collection: fills a few phrase/layout patterns with the theme. Clearly generic; the real AI does better. */
export function mockThemeIdeas(theme: string, count: number): { text: string; concept: string }[] {
  const t = titleCase(theme.trim() || "Weekend Projects");
  const patterns: [string, string][] = [
    [`Powered by ${t}`, `bold retro badge with a lightning bolt and ${theme} icons`],
    [`${t} Club`, `vintage circular club emblem with ${theme} illustration and banner ribbon`],
    [`Just One More ${t}`, `playful hand-lettered phrase with a small ${theme} doodle`],
    [`${t} Season`, `sunset gradient landscape scene with ${theme} silhouettes`],
    [`Fueled by Coffee and ${t}`, `coffee cup and ${theme} elements in distressed screen-print style`],
    [`Certified ${t} Enthusiast`, `stamp-style certificate seal with ${theme} line art`],
    [`Born to ${t}`, `old-school tattoo flash style with ${theme} motif and banner`],
    [`${t} Therapy`, `minimal line drawing of ${theme} with calm pastel palette`],
    [`Est. ${t} Dept.`, `worn workshop sign with ${theme} tools and rivets`],
    [`Keep Calm and ${t}`, `modern typographic stack with ${theme} icon accents`],
    [`${t} Life`, `retro 70s wavy text with ${theme} illustration`],
    [`Weekend Plans: ${t}`, `checklist-style typography with a ${theme} sketch`],
  ];
  return Array.from({ length: count }, (_, i) => {
    const [text, concept] = patterns[i % patterns.length];
    return { text: text.slice(0, 60), concept };
  });
}

// ── Social posts (simulator) ─────────────────────────────────

export interface SocialSource {
  listingId: number;
  title: string;
  tags: string[];
  section: string;
  theme: string;
  price: number;
}

export interface SocialDraft {
  listingId: number;
  platform: "pinterest" | "instagram" | "tiktok";
  title: string;
  text: string;
  hashtags: string[];
  altText: string;
  keywords: string[];
  videoIdea: string;
}

const hashify = (s: string) => "#" + s.toLowerCase().replace(/[^a-z0-9]+/g, "");

export function mockSocialPosts(sources: SocialSource[], platforms: SocialDraft["platform"][], shopName: string): SocialDraft[] {
  const out: SocialDraft[] = [];
  for (const s of sources) {
    const name = s.title.split(/\s[-–|·]\s|,/)[0].trim().slice(0, 60);
    const item = s.section.replace(/s?( & .*)?$/, "").toLowerCase();
    const fans = s.theme === "Gift Ideas" ? "anyone who likes something a little different" : `anyone who loves ${s.theme.toLowerCase()}`;
    const style = s.theme === "Gift Ideas" ? "" : `${s.theme.toLowerCase()} `;
    const kw = [...new Set([...s.tags.slice(0, 6), `${s.theme} gift`.toLowerCase(), item])].slice(0, 8);
    const tags = [...new Set([s.theme, s.section, "Etsy finds", "gift idea", ...s.tags.slice(0, 6)].map(hashify))].filter((t) => t.length > 2).slice(0, 12);
    for (const p of platforms) {
      if (p === "pinterest")
        out.push({
          listingId: s.listingId, platform: p, hashtags: [], keywords: kw, videoIdea: "",
          title: `${name} | ${style}${item} gift`.slice(0, 100),
          text: `${name}: an original ${style}${item} design, printed to order. A fun gift for ${fans}. Tap through to see sizes and colours in the ${shopName} Etsy shop.`,
          altText: `${name} design shown on a ${item}.`,
        });
      if (p === "instagram")
        out.push({
          listingId: s.listingId, platform: p, keywords: [], videoIdea: "", altText: `${name} design shown on a ${item}.`, hashtags: tags,
          title: `${name} 🔥`,
          text: `New drop: ${name}. Original ${style}art on a ${item}, made to order just for you.\n\nWho are you tagging? 👇\n\nLink in bio → ${shopName} on Etsy.`,
        });
      if (p === "tiktok")
        out.push({
          listingId: s.listingId, platform: p, keywords: [], altText: "", hashtags: tags.slice(0, 5),
          title: `POV: you finally found ${style}merch that isn't boring`,
          text: `${name} ${item} 👀 Link in bio.`,
          videoIdea: `7–10s clip: start close on the design, pull back to show the ${item} in use (garage, desk or outdoors), on-screen text with the hook, trending audio.`,
        });
    }
  }
  return out;
}
