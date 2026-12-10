import { getIntegrationStatuses, isOpenAIEnabled } from "@/lib/config";
import { getRepositoryOrRedirect } from "@/lib/db";
import { seasonStatus } from "@/lib/seasonal";
import type { Season } from "@/lib/types";
import { BatchBuilder } from "./batch-builder";

export const metadata = { title: "Batch Builder" };

export default async function BatchPage() {
  const repo = await getRepositoryOrRedirect();
  const [trends, settings, designs, listings] = await Promise.all([repo.trends.list(), repo.settings.get(), repo.designs.list(), repo.listings.list()]);
  const listed = new Set(listings.map((l) => l.designId));
  // Designs that still need a listing (newest first).
  // Designs that still need a listing, plus listed ones (which can be remade as fresh listings), newest first.
  const library = designs
    .filter((d) => ["draft", "saved", "approved"].includes(d.status))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const listedIds = library.filter((d) => listed.has(d.id)).map((d) => d.id);
  const rank = { now: 0, soon: 1, off: 2 } as const;
  const ideas = trends
    .filter((t) => seasonStatus(t.season as Season).status !== "off")
    .sort((a, b) => Number(b.saved) - Number(a.saved) || rank[seasonStatus(a.season as Season).status] - rank[seasonStatus(b.season as Season).status] || b.opportunityScore - a.opportunityScore);
  const printifyLive = getIntegrationStatuses().find((i) => i.id === "print")?.mode === "live";
  return (
    <BatchBuilder
      ideas={ideas}
      aiLive={isOpenAIEnabled()}
      printify={printifyLive ? { ready: !!settings.printify?.shopId, templates: Object.keys(settings.printify?.templates ?? {}) } : null}
      defaultStyle={settings.defaultStyles[0] ?? "typography"}
      library={library}
      listedIds={listedIds}
    />
  );
}
