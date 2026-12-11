import "server-only";
import { randomBytes } from "crypto";
import { config } from "../config";

/**
 * Pinterest API v5 (developers.pinterest.com). Server-only.
 * With PINTEREST_SANDBOX=true (apps still on Trial access) every call goes to
 * the sandbox host, where pins and boards are only visible to you.
 */
export const PINTEREST_SCOPES = ["user_accounts:read", "boards:read", "boards:write", "pins:read", "pins:write"];

const base = () => (config.pinterest.sandbox ? "https://api-sandbox.pinterest.com/v5" : "https://api.pinterest.com/v5");

export class PinterestApiError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

export interface PinterestTokens {
  access_token: string;
  refresh_token: string;
  /** epoch ms */
  expires_at: number;
  refresh_expires_at: number | null;
  scope: string;
}

export function createState() {
  return randomBytes(24).toString("base64url");
}

export function authorizeUrl(redirectUri: string, state: string) {
  const q = new URLSearchParams({ client_id: config.pinterest.appId, redirect_uri: redirectUri, response_type: "code", scope: PINTEREST_SCOPES.join(","), state });
  return `https://www.pinterest.com/oauth/?${q}`;
}

async function tokenRequest(body: Record<string, string>): Promise<PinterestTokens> {
  const auth = Buffer.from(`${config.pinterest.appId}:${config.pinterest.secret}`).toString("base64");
  const res = await fetch(`${base()}/oauth/token`, {
    method: "POST",
    headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams(body),
    cache: "no-store",
  });
  const data = (await res.json().catch(() => ({}))) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    refresh_token_expires_in?: number;
    scope?: string;
    message?: string;
    error_description?: string;
  };
  if (!res.ok || !data.access_token) throw new PinterestApiError(`Pinterest sign-in failed (${res.status})${data.message || data.error_description ? `: ${data.message ?? data.error_description}` : ""}`, res.status);
  return {
    access_token: data.access_token,
    refresh_token: data.refresh_token ?? body.refresh_token ?? "",
    expires_at: Date.now() + (data.expires_in ?? 2592000) * 1000,
    refresh_expires_at: data.refresh_token_expires_in ? Date.now() + data.refresh_token_expires_in * 1000 : null,
    scope: data.scope ?? "",
  };
}

export const exchangeCode = (code: string, redirectUri: string) => tokenRequest({ grant_type: "authorization_code", code, redirect_uri: redirectUri });
export const refreshTokens = (refreshToken: string) => tokenRequest({ grant_type: "refresh_token", refresh_token: refreshToken });

async function call<T>(path: string, token: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const res = await fetch(`${base()}${path}`, {
    method: init?.method ?? "GET",
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json", ...(init?.body ? { "Content-Type": "application/json" } : {}) },
    body: init?.body ? JSON.stringify(init.body) : undefined,
    cache: "no-store",
  });
  const data = (await res.json().catch(() => ({}))) as T & { message?: string; code?: number };
  if (!res.ok) {
    let msg = data.message ?? "";
    if (res.status === 403 && data.code === 29) msg = "Your Pinterest app is on Trial access, which can't create public pins. Set PINTEREST_SANDBOX=true, or apply for Standard access.";
    if (res.status === 429) msg = "Pinterest rate limit reached. Wait a while and try again.";
    throw new PinterestApiError(`Pinterest API error ${res.status}${msg ? `: ${msg}` : ""}`, res.status);
  }
  return data;
}

export const getUserAccount = (token: string) => call<{ username: string; account_type?: string }>("/user_account", token);

export interface PinterestBoard {
  id: string;
  name: string;
}

export async function listBoards(token: string): Promise<PinterestBoard[]> {
  const out: PinterestBoard[] = [];
  let bookmark: string | null = null;
  for (let i = 0; i < 10; i++) {
    const q: string = `?page_size=100${bookmark ? `&bookmark=${encodeURIComponent(bookmark)}` : ""}`;
    const r: { items: PinterestBoard[]; bookmark?: string | null } = await call(`/boards${q}`, token);
    out.push(...r.items.map((b) => ({ id: b.id, name: b.name })));
    bookmark = r.bookmark ?? null;
    if (!bookmark) break;
  }
  return out;
}

export const createBoard = (token: string, name: string, description: string) =>
  call<PinterestBoard>("/boards", token, { method: "POST", body: { name, description, privacy: "PUBLIC" } });

export interface NewPin {
  boardId: string;
  title: string;
  description: string;
  link: string;
  altText: string;
  imageUrl: string;
}

export const createPin = (token: string, p: NewPin) =>
  call<{ id: string }>("/pins", token, {
    method: "POST",
    body: {
      board_id: p.boardId,
      title: p.title.slice(0, 100),
      description: p.description.slice(0, 500),
      link: p.link,
      alt_text: p.altText.slice(0, 500),
      media_source: { source_type: "image_url", url: p.imageUrl },
    },
  });

export const pinUrl = (id: string) => (config.pinterest.sandbox ? null : `https://www.pinterest.com/pin/${id}/`);
