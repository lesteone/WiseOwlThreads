import { getRepositoryOrRedirect } from "@/lib/db";
import { cleanDesignName } from "@/lib/names";
import { isLiveWorkflow } from "@/lib/services/launch";
import { DesignLibrary } from "./design-library";

export const metadata = { title: "My Designs" };

export default async function DesignsPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const repo = await getRepositoryOrRedirect();
  const [loaded, listings, workflows] = await Promise.all([repo.designs.list(), repo.listings.list(), repo.workflows.list()]);
  // Older copies carried product types in their names ("Owl · Phone case · Water bottle"): tidy them once.
  const designs = await Promise.all(loaded.map(async (d) => {
    const name = cleanDesignName(d.name);
    if (name === d.name) return d;
    await repo.designs.update(d.id, { name }).catch(() => null);
    return { ...d, name };
  }));
  const listingCounts: Record<string, number> = {};
  for (const l of listings) listingCounts[l.designId] = (listingCounts[l.designId] ?? 0) + 1;
  const live: string[] = [];
  const inPrintify: string[] = [];
  for (const w of workflows) {
    if (isLiveWorkflow(w)) live.push(w.designId);
    else if (w.steps.find((s) => s.key === "etsy_draft")?.ref) inPrintify.push(w.designId);
  }
  return <DesignLibrary designs={designs.filter((d) => d.status !== "draft")} drafts={designs.filter((d) => d.status === "draft").length} listingCounts={listingCounts} live={live} inPrintify={inPrintify} initialStatus={(await searchParams).status ?? ""} />;
}
