import { getRepositoryOrRedirect } from "@/lib/db";
import { getIntegrationStatuses, isPrintifyEnabled } from "@/lib/config";
import { syncPrintifyStatus } from "@/lib/services/printify";
import type { ProductType } from "@/lib/types";
import { LaunchCenter } from "./launch-center";

export const metadata = { title: "Product Launch" };

export default async function LaunchPage() {
  const repo = await getRepositoryOrRedirect();
  const [loaded, designs, listings, settings] = await Promise.all([repo.workflows.list(), repo.designs.list(), repo.listings.list(), repo.settings.get()]);
  // Refresh products whose Etsy listing hasn't been confirmed yet (a few calls at most).
  const pending = isPrintifyEnabled() ? loaded.filter((w) => { const r = w.steps.find((s) => s.key === "etsy_draft")?.ref; return r && !r.etsyUrl && (r.publishRequestedAt || r.publishedAt); }).slice(0, 10) : [];
  const synced = new Map((await Promise.all(pending.map((w) => syncPrintifyStatus(repo, w.id).then((r) => r.workflow).catch(() => null)))).filter((w): w is NonNullable<typeof w> => !!w).map((w) => [w.id, w]));
  const workflows = loaded.map((w) => synced.get(w.id) ?? w);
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
