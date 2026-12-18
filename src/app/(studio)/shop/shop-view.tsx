"use client";
import { AlertTriangle, CheckCircle2, EyeOff, Type, ImageUp, FolderTree, Search, ExternalLink, Eye, Heart, Link2Off, RefreshCw, ShoppingBag, Star, Store } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Button, buttonClass } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { cn } from "@/components/ui/cn";
import { Modal } from "@/components/ui/modal";
import { PageHeader } from "@/components/ui/page-header";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/client-api";
import type { ShopDashboard, ShopListingRow } from "@/lib/services/etsy-shop";
import { formatDate, timeAgo } from "@/lib/utils";
import { TitleEditor } from "./title-editor";

const SORTS = {
  views: { label: "Most views", fn: (a: ShopListingRow, b: ShopListingRow) => b.views - a.views },
  favorites: { label: "Most favorites", fn: (a: ShopListingRow, b: ShopListingRow) => b.favorites - a.favorites },
  sold: { label: "Most sold (90 days)", fn: (a: ShopListingRow, b: ShopListingRow) => (b.unitsSold ?? 0) - (a.unitsSold ?? 0) || b.views - a.views },
  price: { label: "Highest price", fn: (a: ShopListingRow, b: ShopListingRow) => b.price - a.price },
  updated: { label: "Recently updated", fn: (a: ShopListingRow, b: ShopListingRow) => b.updatedAt.localeCompare(a.updatedAt) },
} as const;
type SortKey = keyof typeof SORTS;

const STATE_TONE: Record<string, BadgeTone> = { active: "green", draft: "neutral", inactive: "amber", sold_out: "red", expired: "red" };

export function ShopView({ data, justConnected, error, callbackUrl, preselect = [], openEditor = null }: { data: ShopDashboard; justConnected: boolean; error: string | null; callbackUrl: string; preselect?: number[]; openEditor?: "titles" | "codes" | null }) {
  const router = useRouter();
  const toast = useToast();
  const [sort, setSort] = useState<SortKey>(data.sales ? "sold" : "views");
  const [state, setState] = useState("all");
  const [busy, setBusy] = useState(false);
  // A link like /shop?select=123,456 opens with just those listings shown and selected.
  const [picked, setPicked] = useState<Set<number>>(() => new Set(preselect.filter((id) => data.listings.some((l) => l.id === id))));
  const [onlyPicked, setOnlyPicked] = useState(preselect.length > 0);
  const linked = useMemo(() => new Set(preselect), [preselect]);
  const [deactivating, setDeactivating] = useState(false);
  const [query, setQuery] = useState("");
  const [confirmDeactivate, setConfirmDeactivate] = useState(false);
  const [confirmPhotos, setConfirmPhotos] = useState(false);
  // A link like /shop?select=1,2&edit=codes opens the title editor straight away.
  const [editingTitles, setEditingTitles] = useState(!!openEditor && preselect.length > 0 && !!data.connection.canEdit);
  const [photoBusy, setPhotoBusy] = useState<{ done: number; total: number } | null>(null);
  const [deletePrintify, setDeletePrintify] = useState(false);
  const [organizing, setOrganizing] = useState(false);
  const [orgBusy, setOrgBusy] = useState(false);
  const { shop, sales, connection } = data;
  const fmt = (n: number, currency = shop.currency) => new Intl.NumberFormat("en-US", { style: "currency", currency }).format(n);

  const orphans = data.listings.filter((l) => l.state === "active" && l.printify === "not_linked");
  const states = useMemo(() => ["all", ...Array.from(new Set(data.listings.map((l) => l.state))), ...(orphans.length ? ["not_in_printify"] : [])], [data.listings, orphans.length]);
  const inState = (l: ShopListingRow, s: string) => s === "all" || (s === "not_in_printify" ? l.state === "active" && l.printify === "not_linked" : l.state === s);
  const q = query.trim().toLowerCase();
  const rows = useMemo(() => data.listings.filter((l) => (!onlyPicked || linked.has(l.id)) && inState(l, state) && (!q || l.title.toLowerCase().includes(q) || l.suggestedSection.toLowerCase().includes(q))).sort(SORTS[sort].fn), [data.listings, state, sort, q, onlyPicked, linked]);
  const sectionName = new Map(data.sections.map((x) => [x.id, x.title]));
  // Active listings not yet in the section that matches their product type.
  const toFile = data.listings.filter((l) => l.state === "active" && sectionName.get(l.sectionId ?? -1)?.toLowerCase() !== l.suggestedSection.toLowerCase());
  const plan = Object.entries(toFile.reduce<Record<string, number>>((m, l) => ({ ...m, [l.suggestedSection]: (m[l.suggestedSection] ?? 0) + 1 }), {})).sort((a, b) => b[1] - a[1]);
  const shownActive = rows.filter((l) => l.state === "active");
  const allShownPicked = shownActive.length > 0 && shownActive.every((l) => picked.has(l.id));

  async function organize() {
    setOrgBusy(true);
    try {
      const r = await api<{ created: string[]; results: { id: number; ok: boolean; error?: string }[] }>("/api/integrations/etsy/listings", { body: { action: "organize", plan: toFile.map((l) => ({ listingId: l.id, section: l.suggestedSection })), confirm: true } });
      const failed = r.results.filter((x) => !x.ok);
      toast(failed.length ? `Filed ${r.results.length - failed.length}; ${failed.length} failed: ${failed[0].error}` : `Filed ${r.results.length} listings into sections${r.created.length ? ` (new: ${r.created.join(", ")})` : ""}`, failed.length ? "error" : "success");
      setOrganizing(false);
      router.refresh();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setOrgBusy(false);
    }
  }
  const selectable = connection.connected;
  const togglePick = (id: number) => setPicked((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  async function deactivate() {
    const chosen = data.listings.filter((l) => picked.has(l.id));
    if (!chosen.length) return;
    setDeactivating(true);
    try {
      const r = await api<{ results: { id: number; ok: boolean; error?: string; printifyDeleted?: boolean }[] }>("/api/integrations/etsy/listings", { method: "POST", body: { action: "deactivate", listingIds: chosen.map((l) => l.id), deletePrintify, confirm: true } });
      const ok = r.results.filter((x) => x.ok).length;
      const removed = r.results.filter((x) => x.printifyDeleted).length;
      const failed = r.results.filter((x) => !x.ok);
      toast(failed.length ? `Deactivated ${ok}; ${failed.length} failed: ${failed[0].error}` : `Deactivated ${ok} listing${ok === 1 ? "" : "s"} on Etsy${deletePrintify ? `; deleted ${removed} Printify product${removed === 1 ? "" : "s"}` : ""}`, failed.length ? "error" : "success");
      setPicked(new Set());
      setConfirmDeactivate(false);
      router.refresh();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setDeactivating(false);
    }
  }
  const photoTargets = data.listings.filter((l) => picked.has(l.id) && l.state === "active" && l.printify === "linked");
  async function replacePhotos() {
    const ids = photoTargets.map((l) => l.id);
    setPhotoBusy({ done: 0, total: ids.length });
    let ok = 0;
    const failed: string[] = [];
    try {
      // A few at a time: each listing downloads and uploads several photos.
      for (let i = 0; i < ids.length; i += 3) {
        const r = await api<{ results: { id: number; ok: boolean; error?: string }[] }>("/api/integrations/etsy/listings", { method: "POST", body: { action: "photos", listingIds: ids.slice(i, i + 3), confirm: true } });
        ok += r.results.filter((x) => x.ok).length;
        failed.push(...r.results.filter((x) => !x.ok).map((x) => x.error ?? "Failed"));
        setPhotoBusy({ done: Math.min(i + 3, ids.length), total: ids.length });
      }
      toast(failed.length ? `Updated photos on ${ok}; ${failed.length} failed: ${failed[0]}` : `Updated photos on ${ok} listing${ok === 1 ? "" : "s"}. Etsy can take a few minutes to show them.`, failed.length ? "error" : "success");
      setPicked(new Set());
      setConfirmPhotos(false);
      router.refresh();
    } catch (e) {
      toast(`${(e as Error).message}${ok ? ` (${ok} were updated before this)` : ""}`, "error");
    } finally {
      setPhotoBusy(null);
    }
  }
  const totalViews = data.listings.filter((l) => l.state === "active").reduce((s, l) => s + l.views, 0);
  const topSellers = sales ? [...data.listings].filter((l) => (l.unitsSold ?? 0) > 0).sort((a, b) => (b.sales ?? 0) - (a.sales ?? 0)).slice(0, 5) : [];
  const maxWeek = sales ? Math.max(1, ...sales.weekly.map((w) => w.sales)) : 1;

  async function disconnect() {
    if (!confirm("Disconnect your Etsy shop from MerchFlow? You can reconnect any time.")) return;
    setBusy(true);
    try {
      await api("/api/integrations/etsy/disconnect", { method: "POST" });
      toast("Etsy shop disconnected");
      router.replace("/shop");
      router.refresh();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader
        eyebrow="Etsy"
        title={shop.name}
        description={connection.connected ? `Connected ${connection.connectedAt ? timeAgo(connection.connectedAt) : ""} · updated ${timeAgo(data.fetchedAt)}` : "Public shop data. Connect to add orders, sales and drafts."}
        actions={
          <>
            <Button variant="secondary" onClick={() => router.refresh()}><RefreshCw className="size-4" />Refresh</Button>
            <a href={shop.url} target="_blank" rel="noreferrer" className={buttonClass("secondary")}><ExternalLink className="size-4" />View on Etsy</a>
            {connection.connected ? (
              <Button variant="ghost" onClick={disconnect} loading={busy}><Link2Off className="size-4" />Disconnect</Button>
            ) : (
              <a href="/api/integrations/etsy/connect" className={buttonClass("primary")}><Store className="size-4" />{connection.needsReconnect ? "Reconnect Etsy" : "Connect Etsy shop"}</a>
            )}
          </>
        }
      />

      {justConnected && connection.connected && <Card className="mb-5 flex items-center gap-2 border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800"><CheckCircle2 className="size-4" />Your Etsy shop is connected. MerchFlow reads your shop and only changes a listing when you ask it to.</Card>}
      {orphans.length > 0 && (
        <Card className="mb-5 flex flex-col gap-3 border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 sm:flex-row sm:items-center">
          <AlertTriangle className="size-4 shrink-0" />
          <p className="flex-1">{orphans.length} active listing{orphans.length > 1 ? "s aren't" : " isn't"} linked to a product in your Printify shop, so Printify won&apos;t fulfil orders for {orphans.length > 1 ? "them" : "it"}.</p>
          {connection.connected ? (
            <Button variant="secondary" onClick={() => { setState("not_in_printify"); setPicked(new Set(orphans.map((l) => l.id))); }}>Review and select them</Button>
          ) : (
            <a href="/api/integrations/etsy/connect" className={buttonClass("secondary")}>Connect Etsy to deactivate them</a>
          )}
        </Card>
      )}
      {error && <Card className="mb-5 border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</Card>}
      {connection.connected && toFile.length > 0 && (
        <Card className="mb-5 flex flex-col gap-3 p-4 text-sm sm:flex-row sm:items-center">
          <FolderTree className="size-4 shrink-0 text-brand-600" />
          <p className="flex-1">{toFile.length} active listing{toFile.length === 1 ? " isn't" : "s aren't"} in a shop section for {toFile.length === 1 ? "its" : "their"} product type. Sections let customers browse your shop by product (Tumblers, Mouse Pads, Totes…).</p>
          {connection.canOrganize ? (
            <Button variant="secondary" onClick={() => setOrganizing(true)}>Organize into sections</Button>
          ) : (
            <a href="/api/integrations/etsy/connect" className={buttonClass("secondary")} title="MerchFlow needs permission to manage shop sections">Reconnect Etsy to organize</a>
          )}
        </Card>
      )}
      {connection.needsReconnect && <Card className="mb-5 border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">Etsy access expired or was revoked. Reconnect to see orders and sales again.</Card>}
      {shop.onVacation && <Card className="mb-5 border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">Your shop is in vacation mode.</Card>}

      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-5">
        <Kpi label="Active listings" value={shop.activeListings.toLocaleString()} />
        <Kpi label="Views (active listings)" value={totalViews.toLocaleString()} icon={<Eye className="size-4" />} />
        <Kpi label="Shop favorites" value={shop.favorites.toLocaleString()} icon={<Heart className="size-4" />} />
        <Kpi label="All-time sales" value={shop.totalSold.toLocaleString()} icon={<ShoppingBag className="size-4" />} />
        <Kpi label="Reviews" value={shop.reviewAverage ? `${shop.reviewAverage.toFixed(2)} ★` : "—"} sub={shop.reviewCount ? `${shop.reviewCount} reviews` : undefined} icon={<Star className="size-4" />} />
      </div>

      {sales ? (
        <div className="mb-6 grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <Card>
            <CardHeader title="Sales" description={`Item sales, excluding shipping and tax. Cancelled and fully refunded orders are left out. Last ${sales.windowDays} days.`} />
            <div className="grid grid-cols-2 gap-3 p-5 pt-0 sm:grid-cols-4">
              <Kpi flat label="Orders · 30d" value={String(sales.orders30)} />
              <Kpi flat label="Sales · 30d" value={fmt(sales.sales30, sales.currency)} />
              <Kpi flat label={`Sales · ${sales.windowDays}d`} value={fmt(sales.sales, sales.currency)} sub={`${sales.orders} orders · ${sales.units} items`} />
              <Kpi flat label="Avg order" value={sales.avgOrder != null ? fmt(sales.avgOrder, sales.currency) : "—"} />
            </div>
            <div className="px-5 pb-5">
              <p className="mb-2 text-xs text-zinc-500">Weekly item sales</p>
              <div className="flex h-24 items-end gap-1" role="img" aria-label="Weekly item sales">
                {sales.weekly.map((w) => (
                  <div key={w.weekStart} className="group relative flex-1">
                    <div className="w-full rounded-t bg-brand-500/80 group-hover:bg-brand-600" style={{ height: `${Math.max(2, (w.sales / maxWeek) * 88)}px` }} />
                    <span className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 hidden -translate-x-1/2 whitespace-nowrap rounded bg-zinc-900 px-2 py-1 text-[10px] text-white group-hover:block">
                      Week of {formatDate(w.weekStart, { month: "short", day: "numeric" })}: {fmt(w.sales, sales.currency)} · {w.orders} orders
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </Card>
          <Card>
            <CardHeader title="Top sellers" description={`By item sales, last ${sales.windowDays} days`} />
            {topSellers.length ? (
              <ul className="divide-y divide-zinc-100">
                {topSellers.map((l) => (
                  <li key={l.id} className="flex items-center gap-3 px-5 py-2.5">
                    <Thumb src={l.image} />
                    <a href={l.url} target="_blank" rel="noreferrer" className="min-w-0 flex-1 truncate text-sm hover:text-brand-700">{l.title}</a>
                    <span className="text-xs text-zinc-500 tabular-nums">{l.unitsSold} sold</span>
                    <span className="w-20 text-right text-sm font-medium tabular-nums">{fmt(l.sales ?? 0, sales.currency)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-5 pb-5 text-sm text-zinc-500">No orders in the last {sales.windowDays} days.</p>
            )}
          </Card>
        </div>
      ) : (
        <Card className="mb-6 flex flex-col gap-3 p-5 text-sm sm:flex-row sm:items-center">
          <ShoppingBag className="size-5 shrink-0 text-brand-600" />
          <div className="flex-1 text-zinc-600">
            <p className="font-medium text-zinc-900">See orders, sales and drafts</p>
            <p>Connect your Etsy shop. First add this callback URL to your Etsy app: <code className="select-all rounded bg-zinc-100 px-1.5 py-0.5 text-xs text-zinc-700">{callbackUrl}</code></p>
          </div>
          <a href="/api/integrations/etsy/connect" className={buttonClass("primary")}>Connect Etsy shop</a>
        </Card>
      )}

      <Card className="overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-zinc-100 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex gap-1 overflow-x-auto rounded-xl bg-zinc-100 p-1 text-sm">
            {states.map((s) => (
              <button key={s} onClick={() => setState(s)} className={cn("whitespace-nowrap rounded-lg px-3 py-1.5 capitalize", state === s ? "bg-white font-medium shadow-sm" : "text-zinc-500")}>
                {s === "not_in_printify" ? "Not in Printify" : s.replace("_", " ")} <span className="text-zinc-400">{data.listings.filter((l) => inState(l, s)).length}</span>
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
          <label className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-zinc-400" />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search, e.g. bottle, tote" aria-label="Search listings" className="h-9 w-48 rounded-xl border border-zinc-200 bg-white pl-8 pr-3 text-sm" />
          </label>
          {onlyPicked && <Button variant="ghost" size="sm" onClick={() => setOnlyPicked(false)}>Showing {linked.size} linked listings · Show all</Button>}
          {selectable && shownActive.length > 0 && (
            <Button variant="ghost" size="sm" onClick={() => setPicked((p) => { const n = new Set(p); for (const l of shownActive) { if (allShownPicked) n.delete(l.id); else n.add(l.id); } return n; })}>{allShownPicked ? "Unselect shown" : `Select ${shownActive.length} shown`}</Button>
          )}
          {selectable && picked.size > 0 && (connection.canEdit ? (
            <>
              <Button variant="secondary" onClick={() => setEditingTitles(true)} title="Change titles (and tags) on Etsy, by hand or with AI suggestions"><Type className="size-4" />Edit titles ({data.listings.filter((l) => picked.has(l.id) && l.state === "active").length})</Button>
              <Button variant="secondary" disabled={!photoTargets.length} onClick={() => setConfirmPhotos(true)} loading={!!photoBusy} title="Replace the Etsy photos with the product's current Printify mockups"><ImageUp className="size-4" />Update photos ({photoTargets.length})</Button>
              <Button variant="secondary" onClick={() => { setDeletePrintify(false); setConfirmDeactivate(true); }} loading={deactivating}><EyeOff className="size-4" />Deactivate selected ({picked.size})</Button>
            </>
          ) : (
            <a href="/api/integrations/etsy/connect" className={buttonClass("secondary")} title="MerchFlow needs one extra Etsy permission to deactivate listings"><Store className="size-4" />Reconnect Etsy to deactivate</a>
          ))}
          <select value={sort} onChange={(e) => setSort(e.target.value as SortKey)} className="h-9 rounded-xl border border-zinc-200 bg-white px-3 text-sm" aria-label="Sort listings">
            {(Object.keys(SORTS) as SortKey[]).filter((k) => k !== "sold" || sales).map((k) => <option key={k} value={k}>{SORTS[k].label}</option>)}
          </select>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] text-sm">
            <thead className="border-b border-zinc-100 text-left text-xs text-zinc-500">
              <tr>
                {selectable && <th className="w-8 p-3 pl-4"><span className="sr-only">Select</span></th>}
                <th className="p-3 pl-4">Listing</th><th className="p-3">Status</th>{rows.some((l) => l.printify) && <th className="p-3">Printify</th>}<th className="p-3">Section</th><th className="p-3 text-right">Price</th><th className="p-3 text-right">Views</th><th className="p-3 text-right">Favorites</th>
                {sales && <><th className="p-3 text-right">Sold · {sales.windowDays}d</th><th className="p-3 text-right">Sales · {sales.windowDays}d</th></>}
                <th className="p-3">Updated</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {rows.map((l) => (
                <tr key={l.id} className={cn("hover:bg-zinc-50/60", picked.has(l.id) && "bg-brand-50/50")}>
                  {selectable && <td className="p-3 pl-4">{l.state === "active" && <input type="checkbox" checked={picked.has(l.id)} onChange={() => togglePick(l.id)} aria-label={`Select ${l.title}`} className="size-4 rounded border-zinc-300" />}</td>}
                  <td className="p-3 pl-4">
                    <a href={l.url} target="_blank" rel="noreferrer" className="flex items-center gap-3">
                      <Thumb src={l.image} />
                      <span className="max-w-md truncate font-medium hover:text-brand-700">{l.title}</span>
                    </a>
                  </td>
                  <td className="p-3"><Badge tone={STATE_TONE[l.state] ?? "neutral"}>{l.state.replace("_", " ")}</Badge></td>
                  {rows.some((x) => x.printify) && <td className="p-3">{l.printify === "linked" ? <Badge tone="green">Linked</Badge> : l.printify === "not_linked" ? <Badge tone="amber" title="No product in your Printify shop is linked to this listing">Not linked</Badge> : null}</td>}
                  <td className="p-3 text-xs">{l.sectionId && sectionName.get(l.sectionId) ? <span className="text-zinc-700">{sectionName.get(l.sectionId)}</span> : <span className="text-zinc-400" title="Suggested section">→ {l.suggestedSection}</span>}</td>
                  <td className="p-3 text-right tabular-nums">{fmt(l.price, l.currency)}</td>
                  <td className="p-3 text-right tabular-nums">{l.views.toLocaleString()}</td>
                  <td className="p-3 text-right tabular-nums">{l.favorites.toLocaleString()}</td>
                  {sales && <><td className="p-3 text-right tabular-nums">{l.unitsSold ?? 0}</td><td className="p-3 text-right tabular-nums">{fmt(l.sales ?? 0, sales.currency)}</td></>}
                  <td className="p-3 text-xs text-zinc-500">{formatDate(l.updatedAt)}</td>
                </tr>
              ))}
              {!rows.length && <tr><td colSpan={11} className="p-8 text-center text-zinc-500">No listings here.</td></tr>}
            </tbody>
          </table>
        </div>
      </Card>

      {sales && sales.recent.length > 0 && (
        <Card className="mt-6 overflow-hidden">
          <CardHeader title="Recent orders" description="Totals include shipping and tax. Buyer details are not loaded." />
          <table className="w-full text-sm">
            <thead className="border-y border-zinc-100 text-left text-xs text-zinc-500"><tr><th className="p-3 pl-5">Date</th><th className="p-3">Order</th><th className="p-3 text-right">Items</th><th className="p-3 text-right">Total</th><th className="p-3">Shipping</th></tr></thead>
            <tbody className="divide-y divide-zinc-100">
              {sales.recent.map((o) => (
                <tr key={o.id}>
                  <td className="p-3 pl-5">{formatDate(o.date)}</td>
                  <td className="p-3 text-xs text-zinc-500">#{o.id}</td>
                  <td className="p-3 text-right tabular-nums">{o.items}</td>
                  <td className="p-3 text-right tabular-nums">{fmt(o.total, sales.currency)}</td>
                  <td className="p-3">{o.shipped ? <Badge tone="green">Shipped</Badge> : <Badge tone="amber">To ship</Badge>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
      {editingTitles && <TitleEditor carCodes={openEditor === "codes"} listings={data.listings.filter((l) => picked.has(l.id) && l.state === "active")} onClose={() => setEditingTitles(false)} onSaved={() => router.refresh()} />}
      {confirmPhotos && (
        <Modal open onClose={() => !photoBusy && setConfirmPhotos(false)} title={`Update photos on ${photoTargets.length} listing${photoTargets.length === 1 ? "" : "s"}?`} footer={<><Button variant="ghost" disabled={!!photoBusy} onClick={() => setConfirmPhotos(false)}>Cancel</Button><Button onClick={replacePhotos} disabled={!photoTargets.length} loading={!!photoBusy}><ImageUp className="size-4" />{photoBusy ? `Updating ${photoBusy.done}/${photoBusy.total}…` : `Update ${photoTargets.length}`}</Button></>}>
          <div className="space-y-3 p-5 text-sm">
            <ul className="max-h-60 list-disc space-y-0.5 overflow-y-auto pl-5 text-xs text-zinc-600">{photoTargets.map((l) => <li key={l.id}>{l.title}</li>)}</ul>
            <p className="text-zinc-600">Replaces each listing&apos;s photos on Etsy with the product&apos;s current mockups from Printify (the ones selected for publishing, main photo first). Old photos beyond those are removed. Title, description, price, tags and reviews stay as they are.</p>
            {picked.size > photoTargets.length && <p className="text-xs text-amber-700">{picked.size - photoTargets.length} selected listing{picked.size - photoTargets.length === 1 ? " isn't" : "s aren't"} active and linked to Printify, so {picked.size - photoTargets.length === 1 ? "it's" : "they're"} skipped.</p>}
          </div>
        </Modal>
      )}
      {confirmDeactivate && (
        <Modal open onClose={() => !deactivating && setConfirmDeactivate(false)} title={`Deactivate ${picked.size} listing${picked.size === 1 ? "" : "s"} on Etsy?`} footer={<><Button variant="ghost" disabled={deactivating} onClick={() => setConfirmDeactivate(false)}>Cancel</Button><Button onClick={deactivate} loading={deactivating}><EyeOff className="size-4" />Deactivate {picked.size}</Button></>}>
          <div className="space-y-3 p-5 text-sm">
            <ul className="max-h-60 list-disc space-y-0.5 overflow-y-auto pl-5 text-xs text-zinc-600">{data.listings.filter((l) => picked.has(l.id)).map((l) => <li key={l.id}>{l.title}</li>)}</ul>
            <p className="text-zinc-600">They&apos;re hidden from buyers right away and stay in Etsy Shop Manager (Inactive) with their photos and reviews. You can reactivate them there; Etsy charges its usual listing fee to renew.</p>
            {data.listings.some((l) => picked.has(l.id) && l.printify === "linked") && (
              <label className="flex items-start gap-2 rounded-xl border border-zinc-200 p-3"><input type="checkbox" className="mt-0.5 accent-brand-600" checked={deletePrintify} onChange={(e) => setDeletePrintify(e.target.checked)} /><span>Also <strong>delete</strong> the linked Printify products ({data.listings.filter((l) => picked.has(l.id) && l.printify === "linked").length}). Use this when you&apos;re replacing them; it can&apos;t be undone. Your designs in MerchFlow are kept.</span></label>
            )}
          </div>
        </Modal>
      )}
      {organizing && (
        <Modal open onClose={() => !orgBusy && setOrganizing(false)} title="Organize your shop into sections" footer={<><Button variant="ghost" disabled={orgBusy} onClick={() => setOrganizing(false)}>Cancel</Button><Button onClick={organize} loading={orgBusy}><FolderTree className="size-4" />File {toFile.length} listings</Button></>}>
          <div className="space-y-3 p-5 text-sm">
            <p className="text-zinc-600">Each active listing goes into the section for its product type, worked out from its Printify product (or its title). Missing sections are created. Nothing else about the listings changes.</p>
            <ul className="divide-y divide-zinc-100 rounded-xl border border-zinc-200">
              {plan.map(([name, n]) => <li key={name} className="flex justify-between px-3 py-2"><span>{name}{!data.sections.some((x) => x.title.toLowerCase() === name.toLowerCase()) && <span className="ml-2 text-xs text-brand-600">new section</span>}</span><span className="tabular-nums text-zinc-500">{n}</span></li>)}
            </ul>
            <p className="text-xs text-zinc-500">Tip: run this again after publishing new products to file them too.</p>
          </div>
        </Modal>
      )}
    </>
  );
}

function Kpi({ label, value, sub, icon, flat }: { label: string; value: string; sub?: string; icon?: React.ReactNode; flat?: boolean }) {
  return (
    <div className={cn(flat ? "rounded-xl bg-zinc-50 p-3" : "rounded-2xl border border-zinc-200/80 bg-white p-4 shadow-sm")}>
      <div className="flex items-center justify-between text-xs text-zinc-500">{label}{icon && <span className="text-zinc-400">{icon}</span>}</div>
      <div className="mt-1 font-display text-xl font-semibold tabular-nums">{value}</div>
      {sub && <div className="text-[11px] text-zinc-400">{sub}</div>}
    </div>
  );
}

function Thumb({ src }: { src: string | null }) {
  // eslint-disable-next-line @next/next/no-img-element
  return src ? <img src={src} alt="" className="size-11 shrink-0 rounded-lg border border-zinc-100 object-cover" loading="lazy" /> : <div className="size-11 shrink-0 rounded-lg bg-zinc-100" />;
}
