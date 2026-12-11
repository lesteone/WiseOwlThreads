"use client";
import { BookImage, CheckCircle2, LayoutGrid, List, Search, Sparkles, Trash2 } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { Artwork } from "@/components/ui/artwork";
import { Badge } from "@/components/ui/badge";
import { Button, buttonClass } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "@/components/ui/cn";
import { EmptyState } from "@/components/ui/empty-state";
import { Input, Select } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { PageHeader } from "@/components/ui/page-header";
import { useToast } from "@/components/ui/toast";
import { StatusBadge } from "@/components/status-badge";
import { api } from "@/lib/client-api";
import { DESIGN_STYLES, PRODUCT_TYPES, type Design, type ProductType } from "@/lib/types";
import { formatDate, labelFor } from "@/lib/utils";

const AGES = [{ id: "", label: "Any age" }, { id: "3", label: "Older than 3 days" }, { id: "7", label: "Older than a week" }, { id: "14", label: "Older than 2 weeks" }, { id: "30", label: "Older than a month" }];

export function DesignLibrary({ designs: initial, drafts, listingCounts: initialCounts, live: liveIds, inPrintify: printifyIds, initialStatus }: { designs: Design[]; drafts: number; listingCounts: Record<string, number>; live: string[]; inPrintify: string[]; initialStatus: string }) {
  const toast = useToast();
  const [designs, setDesigns] = useState(initial);
  const [q, setQ] = useState("");
  const [status, setStatus] = useState(initialStatus);
  const [style, setStyle] = useState("");
  const [niche, setNiche] = useState("");
  const [sort, setSort] = useState("newest");
  const [view, setView] = useState<"grid" | "list">("grid");
  const [product, setProduct] = useState<ProductType | "">("");
  const [age, setAge] = useState("");
  const [listed, setListed] = useState<"" | "listed" | "unlisted" | "live" | "not-live">("");
  const [listingCounts, setListingCounts] = useState(initialCounts);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [cleanup, setCleanup] = useState<"designs" | "listings" | null>(null);
  const live = useMemo(() => new Set(liveIds), [liveIds]);
  const inPrintify = useMemo(() => new Set(printifyIds), [printifyIds]);
  const products = Array.from(new Set(designs.map((d) => d.brief.productType)));

  const niches = Array.from(new Set(designs.map((d) => d.brief.niche).filter(Boolean))).sort();
  const filtered = useMemo(() => {
    const t = q.toLowerCase();
    return designs
      .filter((d) => (!status || d.status === status) && (!style || d.brief.style === style) && (!niche || d.brief.niche === niche) && (!product || d.brief.productType === product))
      .filter((d) => !age || Date.now() - new Date(d.createdAt).getTime() > Number(age) * 86_400_000)
      .filter((d) => !listed || (listed === "live" ? live.has(d.id) : listed === "not-live" ? !live.has(d.id) : listed === "listed" ? (listingCounts[d.id] ?? 0) > 0 : !(listingCounts[d.id] ?? 0)))
      .filter((d) => !t || [d.name, d.prompt, d.brief.text, d.brief.niche, ...d.tags].join(" ").toLowerCase().includes(t))
      .sort((a, b) => (sort === "newest" ? b.createdAt.localeCompare(a.createdAt) : sort === "oldest" ? a.createdAt.localeCompare(b.createdAt) : sort === "updated" ? b.updatedAt.localeCompare(a.updatedAt) : a.name.localeCompare(b.name)));
  }, [designs, q, status, style, niche, sort, product, age, listed, live, listingCounts]);
  const selectable = filtered.filter((d) => !live.has(d.id));
  const allPicked = selectable.length > 0 && selectable.every((d) => picked.has(d.id));
  const toggle = (id: string) => setPicked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const pickedDesigns = designs.filter((d) => picked.has(d.id));
  const Check = ({ d, className }: { d: Design; className?: string }) => live.has(d.id)
    ? <span title="On Etsy: can't be deleted here" className={cn("rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700", className)}>On Etsy</span>
    : <input type="checkbox" aria-label={`Select ${d.name}`} className={cn("size-4 accent-brand-600", className)} checked={picked.has(d.id)} onChange={() => toggle(d.id)} />;

  async function remove(d: Design) {
    if (!confirm(`Delete "${d.name}"? Its listings and mockups will be removed too.`)) return;
    try {
      await api(`/api/designs/${d.id}`, { method: "DELETE" });
      setDesigns((xs) => xs.filter((x) => x.id !== d.id));
      toast("Design deleted");
    } catch (e) {
      toast((e as Error).message, "error");
    }
  }

  return (
    <>
      <PageHeader
        eyebrow="Library"
        title="My Designs"
        description={`${designs.length} saved designs${drafts ? ` · ${drafts} unsaved drafts in Design Studio` : ""}`}
        actions={<Link href="/studio" className={buttonClass("primary")}><Sparkles className="size-4" />New design</Link>}
      />

      <Card className="mb-6 flex flex-col gap-2 p-3 lg:flex-row lg:flex-wrap lg:items-center">
        <div className="relative flex-1 lg:min-w-[260px]">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-zinc-400" />
          <Input placeholder="Search name, prompt, tags…" value={q} onChange={(e) => setQ(e.target.value)} className="pl-9" />
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:flex lg:flex-wrap">
          <Select value={status} onChange={(e) => setStatus(e.target.value)} className="lg:w-36" aria-label="Status">
            <option value="">All statuses</option>
            <option value="saved">Needs approval</option>
            <option value="approved">Approved</option>
            <option value="rejected">Rejected</option>
            <option value="archived">Archived</option>
          </Select>
          <Select value={style} onChange={(e) => setStyle(e.target.value)} className="lg:w-36" aria-label="Style">
            <option value="">All styles</option>
            {DESIGN_STYLES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
          </Select>
          <Select value={niche} onChange={(e) => setNiche(e.target.value)} className="lg:w-36" aria-label="Niche">
            <option value="">All niches</option>
            {niches.map((n) => <option key={n}>{n}</option>)}
          </Select>
          <Select value={product} onChange={(e) => setProduct(e.target.value as ProductType | "")} className="lg:w-36" aria-label="Product">
            <option value="">All products</option>
            {products.map((p) => <option key={p} value={p}>{labelFor(PRODUCT_TYPES, p)}</option>)}
          </Select>
          <Select value={listed} onChange={(e) => setListed(e.target.value as typeof listed)} className="lg:w-40" aria-label="Listing">
            <option value="">Any listing state</option>
            <option value="not-live">Not on Etsy</option>
            <option value="unlisted">No listing yet</option>
            <option value="listed">Has listing copy</option>
            <option value="live">On Etsy</option>
          </Select>
          <Select value={age} onChange={(e) => setAge(e.target.value)} className="lg:w-40" aria-label="Age">
            {AGES.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
          </Select>
          <Select value={sort} onChange={(e) => setSort(e.target.value)} className="lg:w-36" aria-label="Sort">
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
            <option value="updated">Recently updated</option>
            <option value="name">Name A–Z</option>
          </Select>
        </div>
        <div className="flex rounded-xl bg-zinc-100 p-1">
          {(["grid", "list"] as const).map((v) => (
            <button key={v} onClick={() => setView(v)} className={cn("rounded-lg p-1.5", view === v ? "bg-white shadow-sm" : "text-zinc-500")} aria-label={`${v} view`}>
              {v === "grid" ? <LayoutGrid className="size-4" /> : <List className="size-4" />}
            </button>
          ))}
        </div>
      </Card>

      <div className="mb-4 flex flex-wrap items-center gap-3 text-sm">
        <label className="flex items-center gap-2 text-zinc-600"><input type="checkbox" className="size-4 accent-brand-600" checked={allPicked} disabled={!selectable.length} onChange={() => setPicked((s) => { const n = new Set(s); for (const d of selectable) { if (allPicked) n.delete(d.id); else n.add(d.id); } return n; })} />Select all shown ({selectable.length})</label>
        {picked.size > 0 && <span className="text-xs text-zinc-500">{picked.size} selected · <button className="text-brand-600" onClick={() => setPicked(new Set())}>Clear</button></span>}
        <div className="ml-auto flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" disabled={!picked.size} onClick={() => setCleanup("listings")}>Delete listing copy only</Button>
          <Button size="sm" variant="danger" disabled={!picked.size} onClick={() => setCleanup("designs")}><Trash2 className="size-4" />Delete designs{picked.size ? ` (${picked.size})` : ""}</Button>
        </div>
      </div>
      {cleanup && (
        <CleanupModal
          mode={cleanup}
          designs={pickedDesigns}
          listingCounts={listingCounts}
          inPrintify={inPrintify}
          onClose={() => setCleanup(null)}
          onDone={(ids) => {
            if (cleanup === "designs") setDesigns((xs) => xs.filter((x) => !ids.includes(x.id)));
            else setListingCounts((c) => { const n = { ...c }; for (const id of ids) delete n[id]; return n; });
            setPicked(new Set());
            setCleanup(null);
          }}
        />
      )}
      {filtered.length === 0 ? (
        <EmptyState icon={<BookImage className="size-5" />} title={designs.length ? "No designs match" : "Your library is empty"} description={designs.length ? "Try different filters or search terms." : "Generate artwork in Design Studio and save your favorites here."} action={!designs.length && <Link href="/studio" className={buttonClass("primary")}>Open Design Studio</Link>} />
      ) : view === "grid" ? (
        <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
          {filtered.map((d) => (
            <Card key={d.id} className={cn("group relative overflow-hidden transition hover:shadow-md", picked.has(d.id) && "ring-2 ring-brand-500")}>
              <Check d={d} className="absolute left-2 top-2 z-10" />
              <Link href={`/designs/${d.id}`}><Artwork src={d.imageUrl} alt={d.name} className="aspect-[5/6]" /></Link>
              <div className="space-y-2 p-3.5">
                <div className="flex items-start justify-between gap-2">
                  <Link href={`/designs/${d.id}`} className="truncate text-sm font-semibold hover:text-brand-700">{d.name}</Link>
                  <StatusBadge status={d.status} />
                </div>
                <div className="text-xs text-zinc-500">{labelFor(PRODUCT_TYPES, d.brief.productType)} · {labelFor(DESIGN_STYLES, d.brief.style)}</div>
                <div className="flex flex-wrap gap-1">{d.tags.slice(0, 3).map((t) => <Badge key={t}>{t}</Badge>)}</div>
                <div className="flex items-center justify-between pt-1 text-[11px] text-zinc-400">
                  <span>{formatDate(d.createdAt)} · {listingCounts[d.id] ?? 0} listing{listingCounts[d.id] === 1 ? "" : "s"}</span>
                  <button onClick={() => remove(d)} className="rounded p-1 opacity-0 transition hover:bg-red-50 hover:text-red-600 group-hover:opacity-100" aria-label="Delete"><Trash2 className="size-3.5" /></button>
                </div>
              </div>
            </Card>
          ))}
        </div>
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead className="border-b border-zinc-100 text-left text-xs text-zinc-500">
              <tr><th className="w-8 p-3 pl-4" /><th className="p-3">Design</th><th className="p-3">Style</th><th className="p-3">Niche</th><th className="p-3">Status</th><th className="p-3">Listings</th><th className="p-3">Created</th><th className="p-3" /></tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {filtered.map((d) => (
                <tr key={d.id} className="hover:bg-zinc-50/60">
                  <td className="p-3 pl-4"><Check d={d} /></td>
                  <td className="p-3">
                    <Link href={`/designs/${d.id}`} className="flex items-center gap-3">
                      <Artwork src={d.imageUrl} alt="" className="size-12 shrink-0 rounded-lg" />
                      <div className="min-w-0"><div className="truncate font-medium">{d.name}</div><div className="truncate text-xs text-zinc-400">{d.tags.join(", ")}</div></div>
                    </Link>
                  </td>
                  <td className="p-3 text-zinc-600">{labelFor(DESIGN_STYLES, d.brief.style)}</td>
                  <td className="p-3 text-zinc-600">{d.brief.niche || "—"}</td>
                  <td className="p-3"><StatusBadge status={d.status} /></td>
                  <td className="p-3 tabular-nums">{listingCounts[d.id] ?? 0}</td>
                  <td className="p-3 text-zinc-500">{formatDate(d.createdAt)}</td>
                  <td className="p-3 text-right"><button onClick={() => remove(d)} className="rounded p-1.5 text-zinc-400 hover:bg-red-50 hover:text-red-600" aria-label="Delete"><Trash2 className="size-4" /></button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </>
  );
}

function CleanupModal({ mode, designs, listingCounts, inPrintify, onClose, onDone }: { mode: "designs" | "listings"; designs: Design[]; listingCounts: Record<string, number>; inPrintify: Set<string>; onClose: () => void; onDone: (ids: string[]) => void }) {
  const toast = useToast();
  const [deletePrintify, setDeletePrintify] = useState(true);
  const [running, setRunning] = useState(false);
  const [ok, setOk] = useState(false);
  const listings = designs.reduce((n, d) => n + (listingCounts[d.id] ?? 0), 0);
  const printify = designs.filter((d) => inPrintify.has(d.id)).length;
  async function run() {
    setRunning(true);
    const ids = designs.map((d) => d.id);
    let done = 0, skipped = 0, deleted = 0, gone = 0;
    const errors: string[] = [];
    try {
      for (let i = 0; i < ids.length; i += 25) {
        const r = await api<{ done: number; skipped: number; printifyDeleted: number; listingsDeleted: number; errors: string[] }>("/api/designs/cleanup", { body: { ids: ids.slice(i, i + 25), mode, deletePrintify, confirm: true } });
        done += r.done; skipped += r.skipped; deleted += r.printifyDeleted; gone += r.listingsDeleted; errors.push(...r.errors);
      }
    } catch (e) {
      errors.push((e as Error).message);
    }
    setRunning(false);
    toast(`${mode === "designs" ? `Deleted ${done} design${done === 1 ? "" : "s"}` : `Deleted listing copy for ${done} design${done === 1 ? "" : "s"}`} (${gone} listing${gone === 1 ? "" : "s"})${deleted ? `, ${deleted} unpublished Printify product${deleted === 1 ? "" : "s"}` : ""}.${skipped ? ` ${skipped} skipped (on Etsy or publishing).` : ""}${errors.length ? ` ${errors.length} failed: ${errors[0]}` : ""}`, errors.length ? "error" : "success");
    onDone(ids);
  }
  return (
    <Modal open onClose={() => { if (!running) onClose(); }} title={mode === "designs" ? `Delete ${designs.length} design${designs.length === 1 ? "" : "s"}` : `Delete listing copy for ${designs.length} design${designs.length === 1 ? "" : "s"}`} footer={<><Button variant="ghost" disabled={running} onClick={onClose}>Cancel</Button><Button variant="danger" disabled={!ok} loading={running} onClick={run}><Trash2 className="size-4" />{mode === "designs" ? "Delete designs" : "Delete listing copy"}</Button></>}>
      <div className="space-y-3 p-5 text-sm">
        <div className="flex gap-1 overflow-x-auto pb-1">{designs.slice(0, 12).map((d) => <Artwork key={d.id} src={d.imageUrl} alt={d.name} className="size-12 shrink-0 rounded-lg" />)}{designs.length > 12 && <span className="self-center px-2 text-xs text-zinc-500">+{designs.length - 12}</span>}</div>
        {mode === "designs" ? (
          <p className="text-zinc-600">Permanently deletes the artwork, its <strong>{listings} listing{listings === 1 ? "" : "s"}</strong>, mockups and Launch Center entries. This can&apos;t be undone.</p>
        ) : (
          <p className="text-zinc-600">Deletes the <strong>{listings} listing{listings === 1 ? "" : "s"}</strong> written for these designs and keeps the designs, so you can write fresh ones later. This can&apos;t be undone.</p>
        )}
        {printify > 0 && (
          <label className="flex items-start gap-2 rounded-xl bg-zinc-50 p-3">
            <input type="checkbox" className="mt-0.5 accent-brand-600" checked={deletePrintify} onChange={(e) => setDeletePrintify(e.target.checked)} />
            <span>Also delete their <strong>{printify} unpublished Printify product{printify === 1 ? "" : "s"}</strong>.</span>
          </label>
        )}
        <p className="flex items-center gap-1.5 text-xs text-emerald-700"><CheckCircle2 className="size-3.5" />Anything on Etsy (or being published) is never deleted.</p>
        <label className="flex items-start gap-2 text-xs text-zinc-700"><input type="checkbox" className="mt-0.5 accent-red-600" checked={ok} onChange={(e) => setOk(e.target.checked)} />I understand this permanently deletes them.</label>
      </div>
    </Modal>
  );
}
