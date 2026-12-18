import { Store } from "lucide-react";
import { headers } from "next/headers";
import { buttonClass } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { getRepositoryOrRedirect } from "@/lib/db";
import { EtsyApiError } from "@/lib/integrations/etsy-market";
import { etsyRedirectUri, loadShopDashboard, ShopNotConfiguredError, type ShopDashboard } from "@/lib/services/etsy-shop";
import { ShopView } from "./shop-view";

export const metadata = { title: "Etsy Shop" };
export const dynamic = "force-dynamic";

type SP = Promise<{ connected?: string; etsy_error?: string; select?: string; edit?: string }>;

export default async function ShopPage({ searchParams }: { searchParams: SP }) {
  const repo = await getRepositoryOrRedirect();
  const sp = await searchParams;
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  const callbackUrl = etsyRedirectUri(host ? `${h.get("x-forwarded-proto") ?? "https"}://${host}/` : undefined);
  let data: ShopDashboard | null = null;
  let problem: string | null = null;
  let notConfigured = false;
  try {
    data = await loadShopDashboard(repo);
  } catch (e) {
    if (e instanceof ShopNotConfiguredError) notConfigured = true;
    else if (e instanceof EtsyApiError) problem = e.message;
    else throw e;
  }

  if (!data) {
    return (
      <>
        <PageHeader eyebrow="Etsy" title="Etsy Shop" description="Your live Etsy listings, views, favorites and sales." />
        {sp.etsy_error && <Card className="mb-5 border-red-200 bg-red-50 p-4 text-sm text-red-700">{sp.etsy_error}</Card>}
        {problem ? (
          <Card className="border-red-200 bg-red-50 p-5 text-sm text-red-700">Couldn&apos;t load your shop from Etsy: {problem}</Card>
        ) : (
          notConfigured && (
            <EmptyState
              icon={<Store className="size-5" />}
              title="Connect your Etsy shop"
              description="Sign in with Etsy so MerchFlow can see your listings, drafts and orders. It only changes a listing (deactivating it) when you ask it to."
              action={<a href="/api/integrations/etsy/connect" className={buttonClass("primary")}>Connect Etsy shop</a>}
            />
          )
        )}
        <CallbackHint url={callbackUrl} />
      </>
    );
  }
  const preselect = (sp.select ?? "").split(",").map((x) => Number(x.trim())).filter((n) => Number.isInteger(n) && n > 0).slice(0, 300);
  return <ShopView data={data} justConnected={sp.connected === "1"} error={sp.etsy_error ?? null} callbackUrl={callbackUrl} preselect={preselect} openEditor={sp.edit === "titles" || sp.edit === "codes" ? sp.edit : null} />;
}

function CallbackHint({ url }: { url: string }) {
  return (
    <p className="mt-6 text-xs text-zinc-500">
      First time? In your Etsy developer app (etsy.com/developers → Your apps → your app), add this callback URL: <code className="select-all rounded bg-zinc-100 px-1.5 py-0.5 text-zinc-700">{url}</code>
    </p>
  );
}
