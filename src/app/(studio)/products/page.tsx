import { Package } from "lucide-react";
import Link from "next/link";
import { Artwork } from "@/components/ui/artwork";
import { Badge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { StatusBadge } from "@/components/status-badge";
import { getRepositoryOrRedirect } from "@/lib/db";
import { PRODUCT_TYPES } from "@/lib/types";
import { labelFor } from "@/lib/utils";

export const metadata = { title: "Products" };

export default async function ProductsPage() {
  const repo = await getRepositoryOrRedirect();
  const [designs, listings, workflows, mockups] = await Promise.all([repo.designs.list(), repo.listings.list(), repo.workflows.list(), repo.mockups.list()]);
  const products = listings
    .filter((l, i, all) => all.findIndex((x) => x.designId === l.designId) === i) // latest listing per design
    .map((l) => {
      const wf = workflows.find((w) => w.designId === l.designId);
      const st = (k: string) => wf?.steps.find((s) => s.key === k)?.status === "complete";
      const prices = l.pricing.map((p) => p.price);
      return { listing: l, design: designs.find((d) => d.id === l.designId)!, published: st("published"), shopify: st("shopify_draft"), etsy: st("etsy_draft"), mockups: mockups.filter((m) => m.designId === l.designId).length, min: Math.min(...prices), max: Math.max(...prices) };
    })
    .filter((p) => p.design);

  return (
    <>
      <PageHeader eyebrow="Catalog" title="Products" description="Every design with a listing, and where it is in your stores." actions={<Link href="/listings" className={buttonClass("primary")}>Create listing</Link>} />
      {products.length === 0 ? (
        <EmptyState icon={<Package className="size-5" />} title="No products yet" description="Generate a listing for a design to turn it into a product." action={<Link href="/listings" className={buttonClass("primary")}>Open Listing Builder</Link>} />
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full min-w-[860px] text-sm">
            <thead className="border-b border-zinc-100 text-left text-xs text-zinc-500">
              <tr><th className="p-3 pl-4">Product</th><th className="p-3">Variants</th><th className="p-3">Price</th><th className="p-3">Mockups</th><th className="p-3">Listing</th><th className="p-3">Shopify</th><th className="p-3">Etsy</th><th className="p-3">Status</th></tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {products.map((p) => (
                <tr key={p.listing.id} className="hover:bg-zinc-50/60">
                  <td className="p-3 pl-4">
                    <Link href={`/listings?listing=${p.listing.id}`} className="flex items-center gap-3">
                      <Artwork src={p.design.imageUrl} alt="" className="size-12 shrink-0 rounded-lg" />
                      <div className="min-w-0"><div className="max-w-xs truncate font-medium">{p.listing.shopifyTitle}</div><div className="text-xs text-zinc-400">{p.design.name}</div></div>
                    </Link>
                  </td>
                  <td className="p-3 text-xs text-zinc-600">{p.listing.pricing.map((x) => labelFor(PRODUCT_TYPES, x.productType)).join(", ")}</td>
                  <td className="p-3 tabular-nums">{Number.isFinite(p.min) ? (p.min === p.max ? `$${p.min.toFixed(2)}` : `$${p.min.toFixed(2)}–$${p.max.toFixed(2)}`) : "—"}</td>
                  <td className="p-3 tabular-nums">{p.mockups}</td>
                  <td className="p-3"><StatusBadge status={p.listing.status} /></td>
                  <td className="p-3">{p.shopify ? <Badge tone="green">Draft created</Badge> : <Badge>Not synced</Badge>}</td>
                  <td className="p-3">{p.etsy ? <Badge tone="green">Draft created</Badge> : <Badge>Not synced</Badge>}</td>
                  <td className="p-3">{p.published ? <Badge tone="green">Published</Badge> : <Link href="/launch" className="text-xs font-medium text-brand-600">In launch →</Link>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </>
  );
}
