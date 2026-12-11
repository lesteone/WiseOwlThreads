import { headers } from "next/headers";
import { isOpenAIEnabled } from "@/lib/config";
import { getRepositoryOrRedirect } from "@/lib/db";
import { UserFacingError } from "@/lib/services/designs";
import { loadSocialListings, pinterestRedirectUri, pinterestStatus, type SocialListing } from "@/lib/services/social";
import { SocialPlanner } from "./social-planner";

export const metadata = { title: "Social Planner" };
export const dynamic = "force-dynamic";

type SP = Promise<{ pinterest_connected?: string; pinterest_error?: string }>;

export default async function SocialPage({ searchParams }: { searchParams: SP }) {
  const repo = await getRepositoryOrRedirect();
  const sp = await searchParams;
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  const callbackUrl = pinterestRedirectUri(host ? `${h.get("x-forwarded-proto") ?? "https"}://${host}/` : undefined);
  let listings: SocialListing[] = [];
  let problem: string | null = null;
  try {
    listings = await loadSocialListings(repo);
  } catch (e) {
    if (e instanceof UserFacingError) problem = e.message;
    else problem = `Couldn't load your Etsy listings: ${e instanceof Error ? e.message : "unknown error"}`;
  }
  const [store, pinterest] = await Promise.all([repo.social.get(), pinterestStatus(repo)]);
  return (
    <SocialPlanner
      listings={listings}
      initialPosts={store.posts}
      pinterest={pinterest}
      problem={problem}
      aiLive={isOpenAIEnabled()}
      callbackUrl={callbackUrl}
      flash={sp.pinterest_connected ? { tone: "success", text: "Pinterest connected." } : sp.pinterest_error ? { tone: "error", text: sp.pinterest_error } : null}
    />
  );
}
