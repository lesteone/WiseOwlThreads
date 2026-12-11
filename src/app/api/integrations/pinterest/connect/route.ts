import { NextResponse } from "next/server";
import { isPinterestEnabled } from "@/lib/config";
import { encrypt } from "@/lib/crypto";
import { getRepository, UnauthorizedError } from "@/lib/db";
import { authorizeUrl, createState } from "@/lib/integrations/pinterest";
import { pinterestRedirectUri } from "@/lib/services/social";

const OAUTH_COOKIE = "mf_pinterest_oauth";

/** Starts Pinterest's OAuth sign-in. */
export async function GET(req: Request) {
  try {
    await getRepository();
  } catch (e) {
    if (e instanceof UnauthorizedError) return NextResponse.redirect(new URL("/login", req.url));
    throw e;
  }
  if (!isPinterestEnabled()) return NextResponse.redirect(new URL("/social?pinterest_error=Pinterest+app+keys+are+not+configured", req.url));
  const redirectUri = pinterestRedirectUri(req.url);
  const state = createState();
  const res = NextResponse.redirect(authorizeUrl(redirectUri, state));
  res.cookies.set(OAUTH_COOKIE, encrypt({ state, redirectUri, at: Date.now() }), {
    httpOnly: true,
    secure: new URL(req.url).protocol === "https:",
    sameSite: "lax",
    path: "/api/integrations/pinterest",
    maxAge: 600,
  });
  return res;
}
