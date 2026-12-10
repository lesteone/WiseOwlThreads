import { getIntegrationStatuses, isOpenAIEnabled } from "@/lib/config";
import { getRepositoryOrRedirect } from "@/lib/db";
import { seasonStatus } from "@/lib/seasonal";
import type { Season } from "@/lib/types";
import { BatchBuilder } from "./batch-builder";

export const metadata = { title: "Batch Builder" };

export default async function BatchPage() {
  const repo = await getRepositoryOrRedirect();
  const [trends, settings] = await Promise.all([repo.trends.list(), repo.settings.get()]);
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
    />
  );
}
