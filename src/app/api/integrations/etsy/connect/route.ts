import { NextResponse } from "next/server";
import { isEtsyMarketEnabled } from "@/lib/config";
import { encrypt } from "@/lib/crypto";
import { getRepository, UnauthorizedError } from "@/lib/db";
import { authorizeUrl, createPkce } from "@/lib/integrations/etsy-shop";
import { etsyRedirectUri } from "@/lib/services/etsy-shop";

const OAUTH_COOKIE = "mf_etsy_oauth";

/** Starts Etsy's OAuth sign-in (PKCE). Read-only scopes. */
export async function GET(req: Request) {
  try {
    await getRepository(); // must be signed in to MerchFlow
  } catch (e) {
    if (e instanceof UnauthorizedError) return NextResponse.redirect(new URL("/login", req.url));
    throw e;
  }
  if (!isEtsyMarketEnabled()) return NextResponse.redirect(new URL("/shop?etsy_error=Etsy+app+keys+are+not+configured", req.url));

  const redirectUri = etsyRedirectUri(req.url);
  const { verifier, challenge, state } = createPkce();
  const res = NextResponse.redirect(authorizeUrl(redirectUri, state, challenge));
  res.cookies.set(OAUTH_COOKIE, encrypt({ state, verifier, redirectUri, at: Date.now() }), {
    httpOnly: true,
    secure: new URL(req.url).protocol === "https:",
    sameSite: "lax",
    path: "/api/integrations/etsy",
    maxAge: 600,
  });
  return res;
}
