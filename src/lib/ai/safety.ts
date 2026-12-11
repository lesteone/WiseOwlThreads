/**
 * Lightweight IP guardrail. Blocks prompts that reference well-known protected
 * brands, characters or franchises before they reach an image model.
 * This is a first line of defence, not legal clearance — always review artwork.
 */
const BLOCKED_TERMS = [
  // brands
  "nike", "adidas", "supreme", "gucci", "louis vuitton", "chanel", "coca-cola", "coca cola", "pepsi", "starbucks",
  "harley-davidson", "harley davidson", "nfl", "nba", "mlb", "nhl", "ncaa", "olympic", "apple logo", "ferrari", "jordan brand",
  "carhartt", "yeti", "stanley cup", "patagonia",
  // vehicles: brand names, model names and badges are trademarks
  "bmw", "bimmer", "m power", "mercedes", "benz", "amg", "audi", "porsche", "volkswagen", "vw", "toyota", "supra", "lexus",
  "honda", "acura", "nissan", "gt-r", "subaru", "wrx", "mazda", "miata", "mitsubishi", "lancer",
  "ford", "mustang", "bronco", "chevrolet", "chevy", "corvette", "camaro", "dodge", "mopar", "hemi",
  "jeep", "ram trucks", "tesla", "lamborghini", "maserati", "bugatti", "mclaren", "aston martin", "bentley", "rolls-royce",
  "land rover", "range rover", "mini cooper", "volvo", "kia", "hyundai", "ducati", "kawasaki", "yamaha", "suzuki",
  "e30", "e36", "e46", "e90", "e92", "f80", "f82", "f87", "g80", "g82", "m3", "m4", "m5",
  // entertainment
  "disney", "mickey", "minnie", "pixar", "marvel", "spider-man", "spiderman", "avengers", "batman", "superman", "dc comics",
  "star wars", "jedi", "darth vader", "yoda", "pokemon", "pikachu", "hello kitty", "sanrio", "nintendo", "mario", "zelda",
  "harry potter", "hogwarts", "lord of the rings", "game of thrones", "simpsons", "looney tunes", "bugs bunny", "snoopy",
  "peanuts", "sesame street", "barbie", "taylor swift", "swiftie", "eras tour", "grinch", "dr. seuss", "dr seuss",
  "frida kahlo", "stranger things", "friends tv", "the office", "bluey", "paw patrol", "minecraft", "fortnite", "sonic the hedgehog",
];

export interface SafetyResult {
  ok: boolean;
  matches: string[];
}

export function checkPromptSafety(...parts: (string | undefined | null)[]): SafetyResult {
  const text = ` ${parts.filter(Boolean).join(" ").toLowerCase()} `;
  const matches = BLOCKED_TERMS.filter((t) => {
    const re = new RegExp(`(^|[^a-z0-9])${t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z0-9]|$)`);
    return re.test(text);
  });
  return { ok: matches.length === 0, matches };
}

export const IP_SAFETY_INSTRUCTIONS =
  "Create 100% original artwork. Do not depict or reference copyrighted characters, trademarked logos, sports league marks, celebrity likenesses, protected brand names, or copy any existing artwork.";
