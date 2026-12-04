import { getRepositoryOrRedirect } from "@/lib/db";
import { DesignLibrary } from "./design-library";

export const metadata = { title: "My Designs" };

export default async function DesignsPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const repo = await getRepositoryOrRedirect();
  const [designs, listings] = await Promise.all([repo.designs.list(), repo.listings.list()]);
  const listingCounts: Record<string, number> = {};
  for (const l of listings) listingCounts[l.designId] = (listingCounts[l.designId] ?? 0) + 1;
  return <DesignLibrary designs={designs.filter((d) => d.status !== "draft")} drafts={designs.filter((d) => d.status === "draft").length} listingCounts={listingCounts} initialStatus={(await searchParams).status ?? ""} />;
}
