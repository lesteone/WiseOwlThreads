import { NextResponse, type NextRequest } from "next/server";
import { decrypt } from "@/lib/crypto";
import { getRepository, UnauthorizedError } from "@/lib/db";
import { EtsyApiError } from "@/lib/integrations/etsy-market";
import { ETSY_SCOPES, exchangeCode, getShopForUser, userIdFromToken } from "@/lib/integrations/etsy-shop";
import { saveEtsyConnection } from "@/lib/services/etsy-shop";

const OAUTH_COOKIE = "mf_etsy_oauth";

function back(req: NextRequest, params: Record<string, string>) {
  const res = NextResponse.redirect(new URL(`/shop?${new URLSearchParams(params)}`, req.url));
  res.cookies.set(OAUTH_COOKIE, "", { path: "/api/integrations/etsy", maxAge: 0 });
  return res;
}

/** Etsy redirects here after the shop owner approves (or declines) access. */
export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  if (q.get("error")) return back(req, { etsy_error: q.get("error_description") ?? q.get("error") ?? "Access was not granted." });

  const raw = req.cookies.get(OAUTH_COOKIE)?.value;
  let saved: { state: string; verifier: string; redirectUri: string; at: number };
  try {
    saved = decrypt(raw ?? "");
  } catch {
    return back(req, { etsy_error: "The sign-in session expired. Please try connecting again." });
  }
  const code = q.get("code");
  if (!code || q.get("state") !== saved.state || Date.now() - saved.at > 600_000) {
    return back(req, { etsy_error: "The sign-in response didn't match. Please try connecting again." });
  }

  try {
    const repo = await getRepository();
    const tokens = await exchangeCode(code, saved.verifier, saved.redirectUri);
    const userId = userIdFromToken(tokens.access_token);
    if (!userId) throw new EtsyApiError("Etsy returned an unexpected token.", 502);
    const shop = await getShopForUser(userId, tokens.access_token);
    await saveEtsyConnection(repo, shop, userId, tokens, ETSY_SCOPES);
    return back(req, { connected: "1" });
  } catch (e) {
    if (e instanceof UnauthorizedError) return NextResponse.redirect(new URL("/login", req.url));
    console.error(e);
    return back(req, { etsy_error: e instanceof Error ? e.message : "Couldn't connect to Etsy." });
  }
}
