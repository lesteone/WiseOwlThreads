import { PRODUCT_TYPES, type ProductType } from "./types";

const LABELS = PRODUCT_TYPES.flatMap((p) => [p.label, p.id, p.search]).filter(Boolean).map((s) => s.toLowerCase());

/**
 * Design names never carry product types: "Night Owl · Phone case · Water bottle"
 * → "Night Owl". (Older copies for other products appended the product label.)
 */
export function cleanDesignName(name: string): string {
  const parts = name.split(" · ").map((s) => s.trim()).filter(Boolean);
  const kept = parts.filter((p, i) => i === 0 || !(LABELS.includes(p.toLowerCase()) || /^v\d+$/i.test(p)));
  return kept.join(" · ") || name.trim();
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Product names that never describe artwork, so they're safe to strip from another product's title. */
const PHRASES: Partial<Record<ProductType, string[]>> = {
  tshirt: ["t-shirt", "tee shirt"], tanktop: ["tank top"], longsleeve: ["long sleeve tee", "long sleeve shirt"], sweatshirt: ["sweatshirt"], hoodie: ["hoodie"],
  tumbler: ["tumbler"], waterbottle: ["water bottle"], cancooler: ["can cooler", "beverage holder", "koozie"], phonecase: ["phone case"],
  tote: ["tote bag", "shopping bag"], pouch: ["accessory pouch"], mousepad: ["mouse pad"], gamingmousepad: ["gaming mouse pad"], deskmat: ["desk mat"],
};

/**
 * Removes other products' names from a listing title (e.g. "Phone Case" in a
 * water bottle listing). The listing's own product is left alone.
 */
export function stripOtherProducts(title: string, own: ProductType): string {
  const ownPhrases = PHRASES[own] ?? [];
  const others = (Object.entries(PHRASES) as [ProductType, string[]][])
    .filter(([id]) => id !== own)
    .flatMap(([, ps]) => ps)
    .filter((o) => !ownPhrases.some((mine) => mine.includes(o)))
    .sort((a, b) => b.length - a.length);
  let t = title;
  for (const o of others) t = t.replace(new RegExp(`(^|[^a-z0-9])${esc(o)}s?(?=[^a-z0-9]|$)`, "gi"), "$1");
  if (t === title) return title;
  return t
    .replace(/\s*([,|–—])\s*(?:[,|–—]\s*)+/g, " $1 ")
    .replace(/\s+,/g, ",")
    .replace(/\s{2,}/g, " ")
    .replace(/^[\s,|–—-]+|[\s,|–—-]+$/g, "")
    .trim() || title;
}

/** Etsy's title rules that are easy to trip over; returns a reason, or null when fine. */
export function titleProblem(title: string): string | null {
  const t = title.trim();
  if (!t) return "Title is empty.";
  if (t.length > 140) return `Title is ${t.length} characters; Etsy allows 140.`;
  if (/[$^`]/.test(t)) return "Etsy titles can't contain $, ^ or `.";
  for (const c of ["&", "%", ":"]) if (t.split(c).length - 1 > 1) return `Etsy allows "${c}" only once in a title.`;
  return null;
}

