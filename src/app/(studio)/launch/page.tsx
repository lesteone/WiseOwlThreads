import { getRepositoryOrRedirect } from "@/lib/db";
import { getIntegrationStatuses } from "@/lib/config";
import type { ProductType } from "@/lib/types";
import { LaunchCenter } from "./launch-center";

export const metadata = { title: "Product Launch" };

export default async function LaunchPage() {
  const repo = await getRepositoryOrRedirect();
  const [workflows, designs, listings, settings] = await Promise.all([repo.workflows.list(), repo.designs.list(), repo.listings.list(), repo.settings.get()]);
  const integ = getIntegrationStatuses();
  const rows = workflows
    .map((w) => ({ workflow: w, design: designs.find((d) => d.id === w.designId)!, listing: listings.find((l) => l.id === w.listingId) ?? listings.find((l) => l.designId === w.designId) ?? null }))
    .filter((r) => r.design);
  const printifyLive = integ.find((i) => i.id === "print")!.mode === "live";
  const printify = printifyLive
    ? { ready: !!settings.printify?.shopId, productTypes: Object.keys(settings.printify?.templates ?? {}) as ProductType[] }
    : null;
  return <LaunchCenter rows={rows} shopifyConfigured={integ.find((i) => i.id === "shopify")!.configured} printify={printify} />;
}
