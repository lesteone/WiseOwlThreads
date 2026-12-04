import type { AppSettings, DesignBrief, ListingTemplate, TrendIdea } from "./types";

/**
 * SAMPLE DATA — all trend ideas here are SIMULATED (source: "simulated").
 * Scores, competition and reasoning are illustrative, not market research.
 */

export const BUILT_IN_TEMPLATES: ListingTemplate[] = [
  { id: "tpl_general", name: "General apparel", category: "All products", tone: "friendly, confident, concise", structure: "Hook sentence → what the design is → 'Why you'll love it' bullets → sizing & care → soft call to action.", builtIn: true },
  { id: "tpl_gift", name: "Giftable", category: "Gift-driven niches", tone: "warm, thoughtful, occasion-focused", structure: "Who it's for → the moment it's perfect for → bullets → sizing & care → gift note.", builtIn: true },
  { id: "tpl_funny", name: "Funny & sarcastic", category: "Humor", tone: "playful, witty, a little dry", structure: "Punchline opener → relatable scenario → bullets → sizing & care → cheeky sign-off.", builtIn: true },
  { id: "tpl_outdoors", name: "Outdoors & adventure", category: "Nature / outdoors", tone: "adventurous, grounded, evocative", structure: "Scene-setting opener → design story → bullets incl. layering → sizing & care.", builtIn: true },
  { id: "tpl_drinkware", name: "Drinkware", category: "Tumblers", tone: "practical, upbeat", structure: "Hook → design → capacity/use bullets → care (hand wash) → gift angle.", builtIn: true },
];

export const DEFAULT_SETTINGS: AppSettings = {
  brand: {
    name: "Northbound Goods",
    tagline: "Original graphics for everyday adventures",
    voice: "warm, witty, never cheesy",
    website: "",
    supportEmail: "",
  },
  image: { variations: 4, quality: "high", transparent: true, size: "1024x1536" },
  defaultStyles: ["vintage-distressed", "retro", "minimalist"],
  defaultProducts: ["tshirt", "sweatshirt", "hoodie"],
  defaultTemplateId: "tpl_general",
  templates: BUILT_IN_TEMPLATES,
  printProvider: "none",
  printify: { shopId: null, templates: {} },
};

const daysAgo = (d: number) => new Date(Date.now() - d * 86400000).toISOString();

export const SAMPLE_TRENDS: Omit<TrendIdea, "id">[] = [
  {
    title: "National Park Road Trip Badges", audience: "Road-trippers and RV families", niche: "Outdoors",
    concept: "Vintage circular badge with layered mountains, a setting sun and an arched 'Take the Long Way' headline.",
    suggestedArtwork: "Mountain sunset badge with pine silhouettes", phrases: ["Take the Long Way", "Adventure Awaits", "Wander Often"],
    palette: ["#F2E8CF", "#E07A5F", "#3D405B", "#81B29A"], style: "vintage-distressed", aesthetic: "Vintage", season: "summer",
    keywords: ["road trip shirt", "national park tee", "adventure shirt", "camping gift", "rv life shirt"],
    opportunityScore: 82, competition: "medium",
    reasoning: "Simulated: evergreen outdoors demand peaks before summer travel; badge styles convert well on tees and tumblers. Avoid real park names/logos (some are protected).",
    source: "simulated", saved: true, createdAt: daysAgo(6),
  },
  {
    title: "Retro Teacher Era", audience: "Elementary and middle-school teachers", niche: "Teachers",
    concept: "70s sunset stripes behind bold rounded type reading 'In My Teacher Era' with a tiny apple accent.",
    suggestedArtwork: "Retro sunset arch with apple", phrases: ["In My Teacher Era", "Teach Love Inspire", "Fueled by Coffee and Curriculum"],
    palette: ["#FFF3E2", "#F4A259", "#5B8E7D", "#BC4B51"], style: "retro", aesthetic: "Retro", season: "fall",
    keywords: ["teacher shirt", "back to school tee", "teacher gift", "retro teacher", "teacher appreciation"],
    opportunityScore: 77, competition: "high",
    reasoning: "Simulated: very strong back-to-school and appreciation-week demand but crowded. Differentiate with distinctive illustration rather than phrase alone.",
    source: "simulated", saved: false, createdAt: daysAgo(5),
  },
  {
    title: "Night Shift Nurse Club", audience: "ER and ICU nurses", niche: "Nurses",
    concept: "Varsity-style 'Night Shift Club' lettering with a crescent moon and coffee cup.",
    suggestedArtwork: "Moon + coffee cup emblem", phrases: ["Night Shift Club", "Powered by Caffeine and Compassion", "Scrub Life"],
    palette: ["#0B132B", "#F5F3F4", "#E63946", "#FFB703"], style: "varsity", aesthetic: "Bold", season: "evergreen",
    keywords: ["nurse sweatshirt", "night shift nurse", "nurse gift", "er nurse shirt", "nursing student gift"],
    opportunityScore: 88, competition: "medium",
    reasoning: "Simulated: identity-driven profession niche with year-round gifting and Nurses Week spike. Sweatshirts suit 12-hour shifts.",
    source: "simulated", saved: true, createdAt: daysAgo(4),
  },
  {
    title: "Plant Lady Era", audience: "Houseplant collectors", niche: "Gardening",
    concept: "Hand-drawn botanical wreath framing 'Plant Lady Era' in elegant serif type.",
    suggestedArtwork: "Monstera and pothos wreath", phrases: ["Plant Lady Era", "Grow Through It", "Dirt Therapy"],
    palette: ["#FEFAE0", "#DDA15E", "#BC6C25", "#283618"], style: "nature", aesthetic: "Botanical", season: "spring",
    keywords: ["plant lady shirt", "plant mom gift", "gardening tee", "botanical shirt", "houseplant gift"],
    opportunityScore: 74, competition: "medium",
    reasoning: "Simulated: spring gardening season and Mother's Day overlap. Botanical line art prints cleanly on light garments.",
    source: "simulated", saved: false, createdAt: daysAgo(4),
  },
  {
    title: "Just One More Chapter", audience: "Fantasy and romance readers", niche: "Book lovers",
    concept: "Gothic crescent moon rising over a stack of books with 'Just One More Chapter' in blackletter.",
    suggestedArtwork: "Moon over stacked books", phrases: ["Just One More Chapter", "Book Club Social", "Plot Twist Enthusiast"],
    palette: ["#1B1B1E", "#D8DBE2", "#A9BCD0", "#58A4B0"], style: "gothic", aesthetic: "Dark academia", season: "fall",
    keywords: ["book lover shirt", "reading sweatshirt", "bookish gift", "dark academia", "book club shirt"],
    opportunityScore: 85, competition: "medium",
    reasoning: "Simulated: strong social-media-driven reading community; dark academia aesthetic performs well on sweatshirts in fall/winter.",
    source: "simulated", saved: false, createdAt: daysAgo(3),
  },
  {
    title: "Reel Cool Dad", audience: "Fathers who fish", niche: "Fishing",
    concept: "Distressed vintage badge with a jumping bass and 'Reel Cool Dad' arched lettering.",
    suggestedArtwork: "Jumping bass over lake sunset", phrases: ["Reel Cool Dad", "Hooked on Weekends", "Gone Fishin'"],
    palette: ["#EDE0D4", "#9C6644", "#7F5539", "#B08968"], style: "vintage-distressed", aesthetic: "Americana", season: "summer",
    keywords: ["fishing dad shirt", "fathers day gift", "reel cool dad", "fishing tee", "gift for dad"],
    opportunityScore: 79, competition: "high",
    reasoning: "Simulated: Father's Day is a major gifting moment; the pun is widely used so artwork quality is the differentiator.",
    source: "simulated", saved: false, createdAt: daysAgo(3),
  },
  {
    title: "Decaf Is a Lie", audience: "Remote workers and coffee snobs", niche: "Coffee",
    concept: "Bold sarcastic typography with a retro coffee cup doodle and steam squiggles.",
    suggestedArtwork: "Retro coffee cup with steam", phrases: ["Decaf Is a Lie", "Espresso Yourself", "But First, Coffee Math"],
    palette: ["#F1FAEE", "#A8DADC", "#457B9D", "#1D3557"], style: "funny-sarcastic", aesthetic: "Retro", season: "evergreen",
    keywords: ["coffee shirt", "funny coffee tee", "coffee lover gift", "sarcastic shirt", "coffee tumbler"],
    opportunityScore: 71, competition: "high",
    reasoning: "Simulated: perennial niche that cross-sells well to tumblers. Very saturated — test small.",
    source: "simulated", saved: false, createdAt: daysAgo(2),
  },
  {
    title: "Ghouls Night Out", audience: "Spooky-season friend groups", niche: "Halloween",
    concept: "Cute ghost trio holding drinks under 'Ghouls Night Out' bubbly lettering.",
    suggestedArtwork: "Three cute ghosts with party hats", phrases: ["Ghouls Night Out", "Stay Spooky", "Witch Better Have My Candy"],
    palette: ["#FFE5EC", "#FFB3C6", "#FB6F92", "#3A0CA3"], style: "cute-illustration", aesthetic: "Cute", season: "halloween",
    keywords: ["halloween shirt", "ghost sweatshirt", "girls trip shirt", "spooky season", "cute halloween tee"],
    opportunityScore: 90, competition: "medium",
    reasoning: "Simulated: group purchases (matching shirts) raise order value; list by late August to catch early shoppers.",
    source: "simulated", saved: true, createdAt: daysAgo(1),
  },
  {
    title: "Run Club Varsity", audience: "Local run club members", niche: "Fitness",
    concept: "Collegiate arched 'Run Club' lettering with an athletic numeral and small sneaker icon.",
    suggestedArtwork: "Varsity numerals and sneaker", phrases: ["Run Club", "Do It Tired", "Miles & Smiles"],
    palette: ["#F2E8CF", "#BC4B51", "#1D3557", "#F4A259"], style: "varsity", aesthetic: "Varsity", season: "spring",
    keywords: ["run club shirt", "running sweatshirt", "marathon gift", "varsity running", "runner gift"],
    opportunityScore: 81, competition: "low",
    reasoning: "Simulated: social run clubs are growing; varsity style differentiates from performance-wear listings.",
    source: "simulated", saved: false, createdAt: daysAgo(1),
  },
  {
    title: "Dog Hair Don't Care", audience: "Dog moms", niche: "Dog lovers",
    concept: "Playful hand-lettered phrase surrounded by tiny paw prints and a sleepy dog.",
    suggestedArtwork: "Sleepy dog curled under the text", phrases: ["Dog Hair Don't Care", "My Therapist Has Paws", "Walk Snack Nap Repeat"],
    palette: ["#FFF3E2", "#F4A259", "#5B8E7D", "#3D405B"], style: "cute-illustration", aesthetic: "Cute", season: "evergreen",
    keywords: ["dog mom shirt", "dog lover gift", "funny dog tee", "dog hair shirt", "pet lover gift"],
    opportunityScore: 76, competition: "high",
    reasoning: "Simulated: massive evergreen niche; consider breed-specific variants for long-tail keywords.",
    source: "simulated", saved: false, createdAt: daysAgo(0),
  },
];

export const SAMPLE_BRIEFS: { name: string; brief: DesignBrief; status: "saved" | "approved"; tags: string[]; daysAgo: number }[] = [
  {
    name: "Take the Long Way", status: "approved", tags: ["outdoors", "road trip", "badge"], daysAgo: 5,
    brief: { concept: "Vintage mountain sunset badge for road-trippers", text: "Take the Long Way", niche: "Outdoors", audience: "Road-trippers", style: "vintage-distressed", palette: ["#F2E8CF", "#E07A5F", "#3D405B", "#81B29A"], complexity: "moderate", productType: "tshirt", placement: "front-center", instructions: "" },
  },
  {
    name: "Night Shift Club", status: "saved", tags: ["nurse", "varsity"], daysAgo: 3,
    brief: { concept: "Varsity lettering for night shift nurses", text: "Night Shift Club", niche: "Nurses", audience: "ER nurses", style: "varsity", palette: ["#F5F3F4", "#E63946", "#0B132B", "#FFB703"], complexity: "moderate", productType: "sweatshirt", placement: "front-center", instructions: "" },
  },
  {
    name: "Just One More Chapter", status: "saved", tags: ["books", "gothic", "dark academia"], daysAgo: 2,
    brief: { concept: "Gothic moon over books", text: "Just One More Chapter", niche: "Book lovers", audience: "Fantasy readers", style: "gothic", palette: ["#D8DBE2", "#A9BCD0", "#1B1B1E", "#58A4B0"], complexity: "detailed", productType: "hoodie", placement: "front-center", instructions: "" },
  },
  {
    name: "Ghouls Night Out", status: "approved", tags: ["halloween", "cute"], daysAgo: 1,
    brief: { concept: "Cute ghost character for spooky season", text: "Ghouls Night Out", niche: "Halloween", audience: "Friend groups", style: "cute-illustration", palette: ["#FFE5EC", "#FB6F92", "#3A0CA3", "#FFB3C6"], complexity: "simple", productType: "sweatshirt", placement: "front-center", instructions: "" },
  },
  {
    name: "Decaf Is a Lie", status: "saved", tags: ["coffee", "funny"], daysAgo: 0,
    brief: { concept: "Sarcastic coffee typography", text: "Decaf Is a Lie", niche: "Coffee", audience: "Coffee lovers", style: "funny-sarcastic", palette: ["#F1FAEE", "#A8DADC", "#E63946", "#1D3557"], complexity: "simple", productType: "tumbler", placement: "wrap", instructions: "" },
  },
];
