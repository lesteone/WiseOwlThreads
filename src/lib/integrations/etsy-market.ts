import "server-only";
import { config } from "../config";
import type { Competition, MarketKeywordStat, MarketSnapshot } from "../types";
import { nowISO } from "../utils";

/**
 * Read-only Etsy market research via the public Open API v3 endpoint
 * `findAllListingsActive`. Needs only the app key (no OAuth, no shop access).
 * Measures supply (listing counts), prices and competitor tags — NOT demand.
 */
const BASE = "https://api.etsy.com/v3/application";
const SAMPLE_PER_KEYWORD = 100; // Etsy's max page size for this endpoint
const MAX_KEYWORDS = 3; // keep well within Etsy's per-second/day rate limits

// Rule-of-thumb thresholds on the median keyword's active listing count.
const COMPETITION_THRESHOLDS = { low: 10_000, medium: 100_000 }; // calibrated on real apparel keywords (Dec 2026)

export class EtsyApiError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

interface EtsyPrice {
  amount: number;
  divisor: number;
  currency_code: string;
}
interface EtsyListing {
  listing_id: number;
  title?: string;
  price?: EtsyPrice;
  tags?: string[];
  num_favorers?: number;
}
interface EtsySearchResponse {
  count: number;
  results: EtsyListing[];
}

function headers() {
  return { "x-api-key": `${config.etsy.apiKey}:${config.etsy.secret}`, Accept: "application/json" };
}

async function searchActive(keyword: string): Promise<EtsySearchResponse> {
  const url = `${BASE}/listings/active?${new URLSearchParams({ keywords: keyword, limit: String(SAMPLE_PER_KEYWORD), sort_on: "score" })}`;
  const res = await fetch(url, { headers: headers(), cache: "no-store" });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    if (res.status === 401 || res.status === 403)
      throw new EtsyApiError(`Etsy rejected the app key (${res.status}). Check ETSY_API_KEY and ETSY_SHARED_SECRET.`, res.status);
    if (res.status === 429) throw new EtsyApiError("Etsy rate limit reached. Wait a minute and try again.", 429);
    throw new EtsyApiError(`Etsy API error ${res.status}${body.error ? `: ${body.error}` : ""}`, res.status);
  }
  return (await res.json()) as EtsySearchResponse;
}

const quantile = (sorted: number[], q: number) => {
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos), hi = Math.ceil(pos);
  return Math.round((sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo)) * 100) / 100;
};

export function competitionFromCount(count: number): Competition {
  return count < COMPETITION_THRESHOLDS.low ? "low" : count < COMPETITION_THRESHOLDS.medium ? "medium" : "high";
}

export async function fetchEtsyMarketData(keywords: string[]): Promise<MarketSnapshot> {
  const terms = Array.from(new Set(keywords.map((k) => k.trim().toLowerCase()).filter(Boolean))).slice(0, MAX_KEYWORDS);
  if (!terms.length) throw new EtsyApiError("This idea has no keywords to research.", 400);

  const stats: MarketKeywordStat[] = [];
  const listings = new Map<number, EtsyListing>(); // dedupe across keywords
  for (const keyword of terms) {
    const r = await searchActive(keyword); // sequential: gentle on rate limits
    stats.push({ keyword, activeListings: r.count ?? 0 });
    for (const l of r.results ?? []) listings.set(l.listing_id, l);
  }

  const sample = [...listings.values()];
  const currencyCounts = new Map<string, number>();
  for (const l of sample) if (l.price) currencyCounts.set(l.price.currency_code, (currencyCounts.get(l.price.currency_code) ?? 0) + 1);
  const currency = [...currencyCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  // Only compare prices in the dominant currency (Etsy returns sellers' own currencies).
  const prices = sample
    .filter((l) => l.price && l.price.currency_code === currency && l.price.divisor > 0)
    .map((l) => l.price!.amount / l.price!.divisor)
    .sort((a, b) => a - b);

  const tagCounts = new Map<string, number>();
  for (const l of sample) for (const t of new Set((l.tags ?? []).map((x) => x.toLowerCase().trim()))) if (t) tagCounts.set(t, (tagCounts.get(t) ?? 0) + 1);
  const favs = sample.map((l) => l.num_favorers).filter((n): n is number => typeof n === "number");

  const counts = stats.map((s) => s.activeListings).sort((a, b) => a - b);
  return {
    source: "etsy",
    fetchedAt: nowISO(),
    keywords: stats,
    sampleSize: sample.length,
    currency,
    price: prices.length
      ? { min: prices[0], p25: quantile(prices, 0.25), median: quantile(prices, 0.5), p75: quantile(prices, 0.75), max: prices[prices.length - 1] }
      : null,
    avgFavorites: favs.length ? Math.round(favs.reduce((a, b) => a + b, 0) / favs.length) : null,
    topTags: [...tagCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 15).map(([tag, count]) => ({ tag, count })),
    competition: competitionFromCount(quantile(counts, 0.5)),
  };
}
