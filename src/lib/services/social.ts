import "server-only";
import { describeAIError, getAIProvider, type SocialSource } from "../ai";
import { checkPromptSafety } from "../ai/safety";
import { config, isEtsyMarketEnabled, isOpenAIEnabled, isPinterestEnabled } from "../config";
import { decrypt, encrypt } from "../crypto";
import type { Repository } from "../db";
import { attachImages, getActiveListings } from "../integrations/etsy-shop";
import {
  createBoard,
  createPin,
  listBoards,
  PinterestApiError,
  pinUrl,
  refreshTokens,
  type PinterestTokens,
} from "../integrations/pinterest";
import type { SocialPlatform, SocialPost, SocialStore } from "../types";
import { DEFAULT_SETTINGS } from "../sample-data";
import { nowISO, uid } from "../utils";
import { UserFacingError } from "./designs";
import { getEtsyConnection, sectionFor } from "./etsy-shop";

const MAX_POSTS = 1500;

// ── Live listings the planner can promote ───────────────────

export interface SocialListing {
  id: number;
  title: string;
  url: string;
  image: string | null;
  /** Largest image, used as the pin's media. */
  imageFull: string | null;
  price: number;
  favorites: number;
  views: number;
  tags: string[];
  section: string;
  theme: string;
  board: string;
  /** Protected names found in the title or tags. Such listings are not promoted. */
  brandRisk: string[];
}

const decode = (t: string) => t.replace(/&#39;|&#039;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">");

const THEMES: [string, RegExp][] = [
  ["90s Car Culture", /\bcars?\b|90s|drift|rally|turbo|boost|nos\b|nitrous|hatchback|gear ?(box|shift)|shift happens|coupe|slidin|rear-wheel|tuner|garage|mechanic|motor/i],
  ["Cozy Cabin Winter", /winter|cabin|cozy|cosy|pine|snow|trail|moonlit/i],
];
export function themeOf(...texts: string[]) {
  const t = texts.join(" ");
  return THEMES.find(([, re]) => re.test(t))?.[0] ?? "Gift Ideas";
}

const BOARD_GROUPS: [string, RegExp][] = [
  ["Drinkware", /tumbler|mug|bottle|cooler/i],
  ["Desk Setup", /mouse|desk/i],
  ["Apparel", /hat|tee|t-shirt|tank|sleeve|hoodie|sweatshirt|sock/i],
  ["Accessories", /tote|phone|pouch|sticker|keychain|magnet/i],
  ["Home & Gifts", /puzzle|poster|pillow|blanket|coaster/i],
];
/** One Pinterest board per theme × product group, e.g. "90s Car Culture Drinkware". */
export function boardFor(theme: string, section: string) {
  const group = BOARD_GROUPS.find(([, re]) => re.test(section))?.[0] ?? "Finds";
  return theme === "Gift Ideas" ? `Gift Ideas: ${group}` : `${theme} ${group}`;
}

export async function loadSocialListings(repo: Repository): Promise<SocialListing[]> {
  if (!isEtsyMarketEnabled()) throw new UserFacingError("Etsy isn't set up yet. Add the Etsy app keys and connect your shop on the Etsy Shop page.", 409);
  const conn = await getEtsyConnection(repo).catch(() => null);
  const shopId = conn?.shopId ?? (Number(config.etsy.shopId) || null);
  if (!shopId) throw new UserFacingError("Connect your Etsy shop on the Etsy Shop page first.", 409);
  const listings = await attachImages(await getActiveListings(shopId));
  return listings
    .filter((l) => l.state === "active")
    .map((l) => {
      const title = decode(l.title);
      const img = [...(l.images ?? [])].sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0))[0];
      const section = sectionFor(title);
      const theme = themeOf(title, (l.tags ?? []).join(" "));
      return {
        id: l.listing_id,
        title,
        url: l.url,
        image: img?.url_570xN ?? null,
        imageFull: img?.url_fullxfull ?? img?.url_570xN ?? null,
        price: l.price?.divisor ? l.price.amount / l.price.divisor : 0,
        favorites: l.num_favorers ?? 0,
        views: l.views ?? 0,
        tags: l.tags ?? [],
        section,
        theme,
        board: boardFor(theme, section),
        brandRisk: checkPromptSafety(title, ...(l.tags ?? [])).matches,
      };
    });
}

/** Clean product link for social posts, tagged so Etsy Stats can attribute visits. */
export function socialLink(url: string, platform: SocialPlatform) {
  try {
    const u = new URL(url);
    return `${u.origin}${u.pathname}?utm_source=${platform}&utm_medium=social&utm_campaign=merchflow`;
  } catch {
    return url;
  }
}

// ── Drafting ────────────────────────────────────────────────

export async function generateSocialPosts(repo: Repository, listingIds: number[], platforms: SocialPlatform[]) {
  const [all, saved, store, conn] = await Promise.all([loadSocialListings(repo), repo.settings.get(), repo.social.get(), getEtsyConnection(repo).catch(() => null)]);
  // Name the real Etsy shop unless the user has set their own brand name.
  const settings = saved.brand.name && saved.brand.name !== DEFAULT_SETTINGS.brand.name ? saved : { ...saved, brand: { ...saved.brand, name: conn?.shopName ?? saved.brand.name } };
  const wanted = new Set(listingIds);
  const picked = all.filter((l) => wanted.has(l.id));
  const skipped: { id: number; reason: string }[] = [];
  for (const id of listingIds) if (!all.some((l) => l.id === id)) skipped.push({ id, reason: "No longer an active listing." });
  const ok = picked.filter((l) => {
    if (!l.brandRisk.length) return true;
    skipped.push({ id: l.id, reason: `Names a protected brand (${l.brandRisk.join(", ")}), so it isn't promoted.` });
    return false;
  });
  if (!ok.length) return { created: [] as SocialPost[], skipped, simulated: !isOpenAIEnabled() };

  const sources: SocialSource[] = ok.map((l) => ({ listingId: l.id, title: l.title, tags: l.tags, section: l.section, theme: l.theme, price: l.price }));
  let drafts;
  try {
    drafts = await getAIProvider().generateSocialPosts(sources, platforms, settings);
  } catch (e) {
    throw new UserFacingError(describeAIError(e), 502);
  }
  const simulated = !isOpenAIEnabled();
  const now = nowISO();
  const created: SocialPost[] = [];
  for (const d of drafts) {
    const l = ok.find((x) => x.id === d.listingId)!;
    // Drop protected names that slipped through; skip the post if the copy itself names one.
    const hashtags = d.hashtags.filter((h) => checkPromptSafety(h.replace(/^#/, "")).ok);
    const keywords = d.keywords.filter((k) => checkPromptSafety(k).ok);
    if (!checkPromptSafety(d.title, d.text, d.altText, d.videoIdea).ok) {
      skipped.push({ id: l.id, reason: `The ${d.platform} copy named a protected brand, so it was discarded. Try again.` });
      continue;
    }
    if (created.some((p) => p.listingId === d.listingId && p.platform === d.platform)) continue;
    created.push({
      id: uid("soc"),
      platform: d.platform,
      listingId: l.id,
      listingTitle: l.title,
      listingUrl: l.url,
      imageUrl: l.imageFull,
      section: l.section,
      title: d.title,
      text: d.text,
      hashtags,
      board: d.platform === "pinterest" ? l.board : "",
      altText: d.altText,
      keywords,
      videoIdea: d.videoIdea,
      status: "draft",
      scheduledFor: null,
      postedAt: null,
      externalUrl: null,
      exportedAt: null,
      simulated,
      createdAt: now,
      updatedAt: now,
    });
  }
  // Re-drafting replaces earlier DRAFTS for the same listing and platform; approved and posted ones stay.
  const replaced = new Set(created.map((p) => `${p.listingId}:${p.platform}`));
  const kept = store.posts.filter((p) => p.status !== "draft" || !replaced.has(`${p.listingId}:${p.platform}`));
  await saveStore(repo, { ...store, posts: [...created, ...kept] });
  return { created, skipped, simulated };
}

async function saveStore(repo: Repository, store: SocialStore) {
  let posts = store.posts;
  if (posts.length > MAX_POSTS) {
    // Forget the oldest posted items first.
    const posted = posts.filter((p) => p.status === "posted").sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    const drop = new Set(posted.slice(0, posts.length - MAX_POSTS).map((p) => p.id));
    posts = posts.filter((p) => !drop.has(p.id)).slice(0, MAX_POSTS);
  }
  await repo.social.save({ ...store, posts });
}

export type PostPatch = Partial<Pick<SocialPost, "title" | "text" | "hashtags" | "board" | "altText" | "keywords" | "videoIdea" | "status" | "scheduledFor">>;

export async function updatePosts(repo: Repository, changes: { id: string; patch: PostPatch }[]) {
  const store = await repo.social.get();
  const byId = new Map(changes.map((c) => [c.id, c.patch]));
  const now = nowISO();
  const posts = store.posts.map((p) => {
    const patch = byId.get(p.id);
    if (!patch) return p;
    const next = { ...p, ...patch, updatedAt: now };
    if (patch.status === "posted" && !p.postedAt) next.postedAt = now;
    if (patch.status && patch.status !== "posted") next.postedAt = p.status === "posted" ? null : p.postedAt;
    return next;
  });
  await saveStore(repo, { ...store, posts });
  return posts.filter((p) => byId.has(p.id));
}

export async function deletePosts(repo: Repository, ids: string[]) {
  const store = await repo.social.get();
  const drop = new Set(ids);
  await saveStore(repo, { ...store, posts: store.posts.filter((p) => !drop.has(p.id)) });
  return { deleted: ids.length };
}

// ── Pinterest CSV (bulk create) ─────────────────────────────

const PIN_CSV_LIMIT = 200; // Pinterest's per-file maximum
/** Pinterest only accepts publish dates a short way ahead; later pins wait for a later export. */
const CSV_HORIZON_MS = 14 * 86400000;
const csvCell = (v: string) => (/[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

/**
 * Builds a file for Pinterest → Settings → Bulk create Pins from APPROVED pins.
 * Publish dates are written in UTC; a blank date publishes on upload.
 */
export async function exportPinterestCsv(repo: Repository, opts: { includeExported: boolean }) {
  const store = await repo.social.get();
  const now = Date.now();
  const inWindow = (p: SocialPost) => !p.scheduledFor || Date.parse(p.scheduledFor) <= now + CSV_HORIZON_MS;
  const rows = store.posts
    .filter((p) => p.platform === "pinterest" && p.status === "approved" && p.imageUrl && (opts.includeExported || !p.exportedAt) && inWindow(p))
    .sort((a, b) => (a.scheduledFor ?? "").localeCompare(b.scheduledFor ?? ""))
    .slice(0, PIN_CSV_LIMIT);
  if (!rows.length) throw new UserFacingError("No approved pins to export. Approve some Pinterest drafts first.", 400);
  const header = ["Title", "Media URL", "Pinterest board", "Thumbnail", "Description", "Link", "Publish date", "Keywords"];
  const lines = [header.join(",")];
  for (const p of rows) {
    const when = p.scheduledFor && Date.parse(p.scheduledFor) > now + 15 * 60_000 ? new Date(p.scheduledFor).toISOString().slice(0, 19) : "";
    lines.push([p.title.slice(0, 100), p.imageUrl!, p.board, "", p.text.slice(0, 500), socialLink(p.listingUrl, "pinterest"), when, p.keywords.join(", ")].map(csvCell).join(","));
  }
  const exported = new Set(rows.map((r) => r.id));
  const at = nowISO();
  await saveStore(repo, { ...store, posts: store.posts.map((p) => (exported.has(p.id) ? { ...p, exportedAt: at } : p)) });
  const remaining = store.posts.filter((p) => p.platform === "pinterest" && p.status === "approved" && !p.exportedAt && !exported.has(p.id)).length;
  return { csv: lines.join("\r\n") + "\r\n", count: rows.length, remaining };
}

// ── Pinterest API connection ────────────────────────────────

export function pinterestRedirectUri(requestUrl?: string) {
  const explicit = process.env.PINTEREST_REDIRECT_URI?.trim();
  if (explicit) return explicit;
  const prod = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  if (prod) return `https://${prod}/api/integrations/pinterest/callback`;
  const origin = requestUrl ? new URL(requestUrl).origin : "http://localhost:3000";
  return `${origin}/api/integrations/pinterest/callback`;
}

export async function savePinterestConnection(repo: Repository, username: string, tokens: PinterestTokens) {
  const store = await repo.social.get();
  await repo.social.save({
    ...store,
    pinterest: { username, connectedAt: nowISO(), scopes: tokens.scope.split(/[ ,]+/).filter(Boolean), tokens: encrypt(tokens), sandbox: config.pinterest.sandbox },
  });
}

export async function disconnectPinterest(repo: Repository) {
  const store = await repo.social.get();
  await repo.social.save({ ...store, pinterest: null });
}

/** Usable access token (refreshed when close to expiry), or null when not connected. */
async function pinterestToken(repo: Repository): Promise<string | null> {
  const store = await repo.social.get();
  if (!store.pinterest || !isPinterestEnabled()) return null;
  let tokens: PinterestTokens;
  try {
    tokens = decrypt<PinterestTokens>(store.pinterest.tokens);
  } catch {
    await repo.social.save({ ...store, pinterest: null });
    return null;
  }
  if (tokens.expires_at - Date.now() < 5 * 60_000) {
    try {
      tokens = await refreshTokens(tokens.refresh_token);
    } catch (e) {
      if (e instanceof PinterestApiError && e.status >= 400 && e.status < 500) {
        await repo.social.save({ ...store, pinterest: null });
        return null; // revoked or expired: reconnect
      }
      throw e;
    }
    await repo.social.save({ ...store, pinterest: { ...store.pinterest, tokens: encrypt(tokens) } });
  }
  return tokens.access_token;
}

/**
 * Creates pins on Pinterest for APPROVED, not-yet-posted posts. Only called from
 * an explicit, confirmed user action. Missing boards are created. Sequential.
 */
export async function publishPins(repo: Repository, ids: string[]) {
  const token = await pinterestToken(repo);
  if (!token) throw new UserFacingError("Connect your Pinterest account first.", 409);
  const store = await repo.social.get();
  const wanted = new Set(ids);
  const posts = store.posts.filter((p) => wanted.has(p.id));
  const boards = new Map((await listBoards(token)).map((b) => [b.name.toLowerCase(), b.id]));
  const results: { id: string; ok: boolean; url?: string | null; error?: string }[] = [];
  const done = new Map<string, string | null>();
  for (const p of posts) {
    if (p.platform !== "pinterest") { results.push({ id: p.id, ok: false, error: "Not a Pinterest post." }); continue; }
    if (p.status !== "approved") { results.push({ id: p.id, ok: false, error: p.status === "posted" ? "Already posted." : "Approve it first." }); continue; }
    if (!p.imageUrl) { results.push({ id: p.id, ok: false, error: "The listing has no image." }); continue; }
    try {
      const boardName = p.board.trim() || "Etsy Finds";
      let boardId = boards.get(boardName.toLowerCase());
      if (!boardId) {
        boardId = (await createBoard(token, boardName, `${boardName} from our Etsy shop. Original designs, printed to order.`)).id;
        boards.set(boardName.toLowerCase(), boardId);
      }
      const pin = await createPin(token, { boardId, title: p.title, description: p.text, link: socialLink(p.listingUrl, "pinterest"), altText: p.altText, imageUrl: p.imageUrl });
      const url = pinUrl(pin.id);
      done.set(p.id, url);
      results.push({ id: p.id, ok: true, url });
    } catch (e) {
      results.push({ id: p.id, ok: false, error: e instanceof Error ? e.message : "Failed" });
      if (e instanceof PinterestApiError && (e.status === 401 || e.status === 429 || e.status === 403)) break; // stop the run
    }
  }
  if (done.size) {
    const fresh = await repo.social.get();
    const at = nowISO();
    await saveStore(repo, { ...fresh, posts: fresh.posts.map((p) => (done.has(p.id) ? { ...p, status: "posted", postedAt: at, externalUrl: done.get(p.id) ?? null, updatedAt: at } : p)) });
  }
  return results;
}

/** What the page may show about the Pinterest connection (no tokens). */
export async function pinterestStatus(repo: Repository) {
  const store = await repo.social.get();
  return {
    appConfigured: isPinterestEnabled(),
    sandbox: config.pinterest.sandbox,
    connected: !!store.pinterest && isPinterestEnabled(),
    username: store.pinterest?.username ?? null,
    connectedAt: store.pinterest?.connectedAt ?? null,
  };
}
export type PinterestStatus = Awaited<ReturnType<typeof pinterestStatus>>;
