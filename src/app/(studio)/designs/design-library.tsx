"use client";
import { BookImage, LayoutGrid, List, Search, Sparkles, Trash2 } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { Artwork } from "@/components/ui/artwork";
import { Badge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "@/components/ui/cn";
import { EmptyState } from "@/components/ui/empty-state";
import { Input, Select } from "@/components/ui/field";
import { PageHeader } from "@/components/ui/page-header";
import { useToast } from "@/components/ui/toast";
import { StatusBadge } from "@/components/status-badge";
import { api } from "@/lib/client-api";
import { DESIGN_STYLES, type Design } from "@/lib/types";
import { formatDate, labelFor } from "@/lib/utils";

export function DesignLibrary({ designs: initial, drafts, listingCounts, initialStatus }: { designs: Design[]; drafts: number; listingCounts: Record<string, number>; initialStatus: string }) {
  const toast = useToast();
  const [designs, setDesigns] = useState(initial);
  const [q, setQ] = useState("");
  const [status, setStatus] = useState(initialStatus);
  const [style, setStyle] = useState("");
  const [niche, setNiche] = useState("");
  const [sort, setSort] = useState("newest");
  const [view, setView] = useState<"grid" | "list">("grid");

  const niches = Array.from(new Set(designs.map((d) => d.brief.niche).filter(Boolean))).sort();
  const filtered = useMemo(() => {
    const t = q.toLowerCase();
    return designs
      .filter((d) => (!status || d.status === status) && (!style || d.brief.style === style) && (!niche || d.brief.niche === niche))
      .filter((d) => !t || [d.name, d.prompt, d.brief.text, d.brief.niche, ...d.tags].join(" ").toLowerCase().includes(t))
      .sort((a, b) => (sort === "newest" ? b.createdAt.localeCompare(a.createdAt) : sort === "oldest" ? a.createdAt.localeCompare(b.createdAt) : sort === "updated" ? b.updatedAt.localeCompare(a.updatedAt) : a.name.localeCompare(b.name)));
  }, [designs, q, status, style, niche, sort]);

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

      <Card className="mb-6 flex flex-col gap-2 p-3 lg:flex-row lg:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-zinc-400" />
          <Input placeholder="Search name, prompt, tags…" value={q} onChange={(e) => setQ(e.target.value)} className="pl-9" />
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:flex">
          <Select value={status} onChange={(e) => setStatus(e.target.value)} className="lg:w-40" aria-label="Status">
            <option value="">All statuses</option>
            <option value="saved">Needs approval</option>
            <option value="approved">Approved</option>
            <option value="rejected">Rejected</option>
            <option value="archived">Archived</option>
          </Select>
          <Select value={style} onChange={(e) => setStyle(e.target.value)} className="lg:w-44" aria-label="Style">
            <option value="">All styles</option>
            {DESIGN_STYLES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
          </Select>
          <Select value={niche} onChange={(e) => setNiche(e.target.value)} className="lg:w-40" aria-label="Niche">
            <option value="">All niches</option>
            {niches.map((n) => <option key={n}>{n}</option>)}
          </Select>
          <Select value={sort} onChange={(e) => setSort(e.target.value)} className="lg:w-40" aria-label="Sort">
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

      {filtered.length === 0 ? (
        <EmptyState icon={<BookImage className="size-5" />} title={designs.length ? "No designs match" : "Your library is empty"} description={designs.length ? "Try different filters or search terms." : "Generate artwork in Design Studio and save your favorites here."} action={!designs.length && <Link href="/studio" className={buttonClass("primary")}>Open Design Studio</Link>} />
      ) : view === "grid" ? (
        <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
          {filtered.map((d) => (
            <Card key={d.id} className="group overflow-hidden transition hover:shadow-md">
              <Link href={`/designs/${d.id}`}><Artwork src={d.imageUrl} alt={d.name} className="aspect-[5/6]" /></Link>
              <div className="space-y-2 p-3.5">
                <div className="flex items-start justify-between gap-2">
                  <Link href={`/designs/${d.id}`} className="truncate text-sm font-semibold hover:text-brand-700">{d.name}</Link>
                  <StatusBadge status={d.status} />
                </div>
                <div className="text-xs text-zinc-500">{labelFor(DESIGN_STYLES, d.brief.style)} · {d.brief.niche || "—"}</div>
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
              <tr><th className="p-3 pl-4">Design</th><th className="p-3">Style</th><th className="p-3">Niche</th><th className="p-3">Status</th><th className="p-3">Listings</th><th className="p-3">Created</th><th className="p-3" /></tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {filtered.map((d) => (
                <tr key={d.id} className="hover:bg-zinc-50/60">
                  <td className="p-3 pl-4">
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
