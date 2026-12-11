import { NextResponse, type NextRequest } from "next/server";
import { decrypt } from "@/lib/crypto";
import { getRepository, UnauthorizedError } from "@/lib/db";
import { exchangeCode, getUserAccount } from "@/lib/integrations/pinterest";
import { savePinterestConnection } from "@/lib/services/social";

const OAUTH_COOKIE = "mf_pinterest_oauth";

function back(req: NextRequest, params: Record<string, string>) {
  const res = NextResponse.redirect(new URL(`/social?${new URLSearchParams(params)}`, req.url));
  res.cookies.set(OAUTH_COOKIE, "", { path: "/api/integrations/pinterest", maxAge: 0 });
  return res;
}

/** Pinterest redirects here after the account owner approves (or declines) access. */
export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  if (q.get("error")) return back(req, { pinterest_error: q.get("error_description") ?? q.get("error") ?? "Access was not granted." });
  let saved: { state: string; redirectUri: string; at: number };
  try {
    saved = decrypt(req.cookies.get(OAUTH_COOKIE)?.value ?? "");
  } catch {
    return back(req, { pinterest_error: "The sign-in session expired. Please try connecting again." });
  }
  const code = q.get("code");
  if (!code || q.get("state") !== saved.state || Date.now() - saved.at > 600_000) {
    return back(req, { pinterest_error: "The sign-in response didn't match. Please try connecting again." });
  }
  try {
    const repo = await getRepository();
    const tokens = await exchangeCode(code, saved.redirectUri);
    const account = await getUserAccount(tokens.access_token);
    await savePinterestConnection(repo, account.username, tokens);
    return back(req, { pinterest_connected: "1" });
  } catch (e) {
    if (e instanceof UnauthorizedError) return NextResponse.redirect(new URL("/login", req.url));
    console.error(e);
    return back(req, { pinterest_error: e instanceof Error ? e.message : "Couldn't connect to Pinterest." });
  }
}
