import { getRepositoryOrRedirect } from "@/lib/db";
import { getIntegrationStatuses } from "@/lib/config";
import { LaunchCenter } from "./launch-center";

export const metadata = { title: "Product Launch" };

export default async function LaunchPage() {
  const repo = await getRepositoryOrRedirect();
  const [workflows, designs, listings] = await Promise.all([repo.workflows.list(), repo.designs.list(), repo.listings.list()]);
  const integ = getIntegrationStatuses();
  const rows = workflows
    .map((w) => ({ workflow: w, design: designs.find((d) => d.id === w.designId)!, listing: listings.find((l) => l.id === w.listingId) ?? listings.find((l) => l.designId === w.designId) ?? null }))
    .filter((r) => r.design);
  return <LaunchCenter rows={rows} shopifyConfigured={integ.find((i) => i.id === "shopify")!.configured} etsyConfigured={integ.find((i) => i.id === "etsy")!.configured} />;
}
