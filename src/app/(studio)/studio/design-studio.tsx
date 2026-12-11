"use client";
import { Check, Download, FileText, ImagePlus, Plus, RefreshCw, Save, ShieldAlert, Sparkles, Trash2, Wand2, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Artwork } from "@/components/ui/artwork";
import { Badge } from "@/components/ui/badge";
import { Button, buttonClass } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "@/components/ui/cn";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { useToast } from "@/components/ui/toast";
import { StatusBadge } from "@/components/status-badge";
import { api } from "@/lib/client-api";
import { COMPLEXITY, DESIGN_STYLES, PRINT_PLACEMENTS, PRODUCT_TYPES, type Design, type DesignBrief } from "@/lib/types";
import { titleCase } from "@/lib/utils";

const PRESETS = [
  ["#F2E8CF", "#E07A5F", "#3D405B", "#81B29A"],
  ["#FFF3E2", "#F4A259", "#5B8E7D", "#BC4B51"],
  ["#0B132B", "#F5F3F4", "#E63946", "#FFB703"],
  ["#FEFAE0", "#DDA15E", "#BC6C25", "#283618"],
  ["#FFE5EC", "#FFB3C6", "#FB6F92", "#3A0CA3"],
  ["#111111", "#FFFFFF", "#9CA3AF"],
];

interface Props {
  initialBrief: DesignBrief;
  initialProject: { id: string; name: string } | null;
  initialDesigns: Design[];
  initialSelected: string | null;
  trendId: string | null;
  trendLabel: string | null;
  defaultCount: number;
  aiLive: boolean;
}

export function DesignStudio(p: Props) {
  const toast = useToast();
  const router = useRouter();
  const [brief, setBrief] = useState<DesignBrief>(p.initialBrief);
  const [projectId, setProjectId] = useState<string | null>(p.initialProject?.id ?? null);
  const [designs, setDesigns] = useState<Design[]>(p.initialDesigns);
  const [selectedId, setSelectedId] = useState<string | null>(p.initialSelected);
  const [count, setCount] = useState(p.defaultCount);
  const [busy, setBusy] = useState<false | "generate" | "refine">(false);
  const [refineOpen, setRefineOpen] = useState(false);
  const [refinement, setRefinement] = useState("");
  const [pendingCount, setPendingCount] = useState(0);
  const selected = designs.find((d) => d.id === selectedId) ?? null;

  const set = <K extends keyof DesignBrief>(k: K, v: DesignBrief[K]) => setBrief((b) => ({ ...b, [k]: v }));

  async function generate(opts: { refinement?: string; n?: number } = {}) {
    const n = opts.n ?? count;
    setBusy(opts.refinement ? "refine" : "generate");
    setPendingCount(n);
    try {
      const res = await api<{ projectId: string; designs: Design[] }>("/api/designs/generate", {
        body: { brief, count: n, refinement: opts.refinement, projectId, trendId: p.trendId },
      });
      setProjectId(res.projectId);
      setDesigns((d) => [...res.designs, ...d]);
      setSelectedId(res.designs[0]?.id ?? null);
      if (!projectId) router.replace(`/studio?project=${res.projectId}`, { scroll: false });
      toast(`${res.designs.length} variation${res.designs.length === 1 ? "" : "s"} generated`);
      setRefineOpen(false);
      setRefinement("");
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(false);
      setPendingCount(0);
    }
  }

  async function patch(d: Design, body: Partial<Design>, msg: string) {
    try {
      const updated = await api<Design>(`/api/designs/${d.id}`, { method: "PATCH", body });
      setDesigns((xs) => xs.map((x) => (x.id === d.id ? updated : x)));
      toast(msg);
      return updated;
    } catch (e) {
      toast((e as Error).message, "error");
    }
  }

  async function remove(d: Design) {
    if (!confirm(`Delete "${d.name}"? This also removes its listings and mockups.`)) return;
    await api(`/api/designs/${d.id}`, { method: "DELETE" });
    setDesigns((xs) => xs.filter((x) => x.id !== d.id));
    if (selectedId === d.id) setSelectedId(designs.find((x) => x.id !== d.id)?.id ?? null);
    toast("Design deleted");
  }

  async function createListing(d: Design) {
    if (d.status === "draft") await patch(d, { status: "saved" }, "Saved to My Designs");
    router.push(`/listings?design=${d.id}`);
  }

  function startNew() {
    setProjectId(null);
    setDesigns([]);
    setSelectedId(null);
    router.replace("/studio", { scroll: false });
  }

  return (
    <div className="grid gap-6 xl:grid-cols-[420px_1fr]">
      {/* ── Brief form ── */}
      <div>
        <div className="mb-5">
          <p className="mb-1.5 text-xs font-semibold uppercase tracking-[0.14em] text-brand-600">Create</p>
          <h1 className="font-display text-2xl font-semibold tracking-tight">Design Studio</h1>
          <p className="mt-1 text-sm text-zinc-500">
            {p.initialProject ? <>Project: <strong className="text-zinc-800">{p.initialProject.name}</strong></> : p.trendLabel ? <>From trend: <strong className="text-zinc-800">{p.trendLabel}</strong></> : "Describe your design and generate print-ready variations."}
          </p>
        </div>

        <Card className="space-y-4 p-5">
          <Field label="Design concept" counter={`${brief.concept.length}/1000`}>
            <Textarea rows={3} maxLength={1000} value={brief.concept} onChange={(e) => set("concept", e.target.value)} placeholder="e.g. Vintage badge with layered mountains and a setting sun for road-trippers" />
          </Field>
          <Field label="Text to include" hint="Exact wording printed on the design. Leave empty for no text.">
            <Input maxLength={120} value={brief.text} onChange={(e) => set("text", e.target.value)} placeholder="Take the Long Way" />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Niche"><Input value={brief.niche} onChange={(e) => set("niche", e.target.value)} placeholder="Outdoors" /></Field>
            <Field label="Target audience"><Input value={brief.audience} onChange={(e) => set("audience", e.target.value)} placeholder="Road-trippers" /></Field>
          </div>

          <div>
            <span className="mb-1.5 block text-xs font-medium text-zinc-600">Design style</span>
            <div className="grid grid-cols-3 gap-1.5">
              {DESIGN_STYLES.map((s) => (
                <button key={s.id} type="button" onClick={() => set("style", s.id)} className={cn("rounded-lg border px-2 py-1.5 text-[11.5px] font-medium transition", brief.style === s.id ? "border-brand-500 bg-brand-50 text-brand-700" : "border-zinc-200 text-zinc-600 hover:border-zinc-300")}>
                  {s.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <span className="mb-1.5 flex items-center justify-between text-xs font-medium text-zinc-600">
              Color palette <span className="font-normal text-zinc-400">{brief.palette.length}/8</span>
            </span>
            <div className="flex flex-wrap items-center gap-2">
              {brief.palette.map((c, i) => (
                <div key={i} className="group relative">
                  <input type="color" value={c} onChange={(e) => set("palette", brief.palette.map((x, j) => (j === i ? e.target.value.toUpperCase() : x)))} className="size-9 cursor-pointer rounded-lg border border-zinc-200 bg-white p-0.5" aria-label={`Color ${i + 1}`} />
                  <button type="button" onClick={() => set("palette", brief.palette.filter((_, j) => j !== i))} className="absolute -right-1.5 -top-1.5 hidden rounded-full bg-zinc-900 p-0.5 text-white group-hover:block" aria-label="Remove color">
                    <X className="size-2.5" />
                  </button>
                </div>
              ))}
              {brief.palette.length < 8 && (
                <button type="button" onClick={() => set("palette", [...brief.palette, "#888888"])} className="flex size-9 items-center justify-center rounded-lg border border-dashed border-zinc-300 text-zinc-400 hover:text-zinc-700" aria-label="Add color">
                  <Plus className="size-4" />
                </button>
              )}
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {PRESETS.map((pr, i) => (
                <button key={i} type="button" onClick={() => set("palette", pr)} className="flex overflow-hidden rounded-md border border-zinc-200 hover:ring-2 hover:ring-brand-200" aria-label="Apply palette preset">
                  {pr.map((c) => <span key={c} className="h-4 w-3.5" style={{ background: c }} />)}
                </button>
              ))}
            </div>
          </div>

          <div>
            <span className="mb-1.5 block text-xs font-medium text-zinc-600">Artwork complexity</span>
            <div className="grid grid-cols-3 rounded-xl bg-zinc-100 p-1">
              {COMPLEXITY.map((c) => (
                <button key={c} type="button" onClick={() => set("complexity", c)} className={cn("rounded-lg py-1.5 text-xs font-medium", brief.complexity === c ? "bg-white text-zinc-900 shadow-sm" : "text-zinc-500")}>
                  {titleCase(c)}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <Field label="Product type">
              <Select value={brief.productType} onChange={(e) => set("productType", e.target.value as DesignBrief["productType"])}>
                {PRODUCT_TYPES.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
              </Select>
            </Field>
            <Field label="Print placement">
              <Select value={brief.placement} onChange={(e) => set("placement", e.target.value as DesignBrief["placement"])}>
                {PRINT_PLACEMENTS.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
              </Select>
            </Field>
          </div>

          <Field label="Additional instructions">
            <Textarea rows={2} value={brief.instructions} onChange={(e) => set("instructions", e.target.value)} placeholder="e.g. Keep lines thick for DTG, avoid tiny details" />
          </Field>

          <div className="flex items-center gap-2 border-t border-zinc-100 pt-4">
            <Select value={count} onChange={(e) => setCount(Number(e.target.value))} className="w-28" aria-label="Variations">
              {[1, 2, 3, 4, 6].map((n) => <option key={n} value={n}>{n} {n === 1 ? "variation" : "variations"}</option>)}
            </Select>
            <Button className="flex-1" size="lg" onClick={() => generate()} loading={busy === "generate"} disabled={!!busy || brief.concept.trim().length < 3}>
              <Sparkles className="size-4" />Generate designs
            </Button>
          </div>
          <p className="flex items-start gap-1.5 text-[11px] leading-relaxed text-zinc-400">
            <ShieldAlert className="mt-0.5 size-3 shrink-0" />
            Original artwork only — prompts referencing protected brands, characters or logos are blocked. {p.aiLive ? "Generated with OpenAI on a transparent background." : "Simulated mode: placeholder vector artwork (add OPENAI_API_KEY for real generation)."}
          </p>
        </Card>
      </div>

      {/* ── Gallery ── */}
      <div className="min-w-0 space-y-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <h2 className="font-display text-lg font-semibold">Gallery</h2>
            <Badge>{designs.length}</Badge>
          </div>
          {projectId && <Button variant="ghost" size="sm" onClick={startNew}><Plus className="size-4" />New project</Button>}
        </div>

        {selected ? (
          <Card className="overflow-hidden">
            <div className="grid lg:grid-cols-[minmax(0,1fr)_300px]">
              <Artwork src={selected.imageUrl} alt={selected.name} className="aspect-[5/6] max-h-[70vh] w-full lg:aspect-auto lg:min-h-[560px]" />
              <div className="flex flex-col gap-4 border-t border-zinc-100 p-5 lg:border-l lg:border-t-0">
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="font-display text-base font-semibold leading-snug">{selected.name}</h3>
                    <StatusBadge status={selected.status} />
                  </div>
                  <p className="mt-1 text-xs text-zinc-500">
                    {selected.width}×{selected.height}px · {selected.format.toUpperCase()} · {selected.transparent ? "Transparent" : "Opaque"} · {selected.provider === "openai" ? "OpenAI" : selected.provider === "upload" ? "Your upload" : "Simulated"}
                  </p>
                  {selected.format === "png" && selected.width < 4000 && (
                    <p className="mt-2 rounded-lg bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-800">Upscale to ~4500×5400 (300 DPI) before sending to a print provider.</p>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {selected.status === "draft" ? (
                    <Button onClick={() => patch(selected, { status: "saved" }, "Saved to My Designs")}><Save className="size-4" />Save</Button>
                  ) : selected.status !== "approved" ? (
                    <Button onClick={() => patch(selected, { status: "approved" }, "Design approved")}><Check className="size-4" />Approve</Button>
                  ) : (
                    <Button variant="secondary" disabled><Check className="size-4" />Approved</Button>
                  )}
                  <a href={`/api/designs/${selected.id}/download`} className={buttonClass("secondary")}><Download className="size-4" />Download</a>
                  <Button variant="secondary" onClick={() => generate()} disabled={!!busy}><RefreshCw className="size-4" />Regenerate</Button>
                  <Button variant="secondary" onClick={() => setRefineOpen(true)} disabled={!!busy}><Wand2 className="size-4" />Refine</Button>
                  <Button variant="dark" className="col-span-2" onClick={() => createListing(selected)}><FileText className="size-4" />Create listing</Button>
                </div>
                <details className="group text-xs">
                  <summary className="cursor-pointer text-zinc-500 hover:text-zinc-800">View prompt</summary>
                  <p className="mt-2 max-h-48 overflow-auto rounded-lg bg-zinc-50 p-3 leading-relaxed text-zinc-600">{selected.prompt}</p>
                </details>
                <div className="mt-auto flex items-center justify-between border-t border-zinc-100 pt-3">
                  {selected.status !== "draft" ? <Link href={`/designs/${selected.id}`} className="text-xs font-medium text-brand-600">Open in library →</Link> : <span />}
                  <Button variant="ghost" size="sm" className="text-red-600 hover:bg-red-50 hover:text-red-700" onClick={() => remove(selected)}><Trash2 className="size-4" />Delete</Button>
                </div>
              </div>
            </div>
          </Card>
        ) : (
          !busy && (
            <div className="flex aspect-[16/10] flex-col items-center justify-center rounded-2xl border border-dashed border-zinc-300 bg-white/60 text-center">
              <div className="mb-3 flex size-14 items-center justify-center rounded-2xl bg-gradient-to-br from-brand-100 to-fuchsia-100 text-brand-600"><ImagePlus className="size-6" /></div>
              <h3 className="font-display font-semibold">Your artwork will appear here</h3>
              <p className="mt-1 max-w-xs text-sm text-zinc-500">Fill in the brief and generate. You'll be able to save, refine, download and turn designs into listings.</p>
            </div>
          )
        )}

        {(designs.length > 0 || busy) && (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 2xl:grid-cols-4">
            {Array.from({ length: pendingCount }).map((_, i) => (
              <div key={`p${i}`} className="shimmer aspect-[5/6] rounded-xl bg-zinc-100" />
            ))}
            {designs.map((d) => (
              <button key={d.id} onClick={() => setSelectedId(d.id)} className={cn("group overflow-hidden rounded-xl border-2 bg-white text-left transition", d.id === selectedId ? "border-brand-500 shadow-md" : "border-transparent hover:border-zinc-200")}>
                <Artwork src={d.imageUrl} alt={d.name} className="aspect-[5/6]" />
                <div className="flex items-center justify-between gap-2 px-2.5 py-2">
                  <span className="truncate text-xs font-medium">{d.name}</span>
                  {d.status !== "draft" && <StatusBadge status={d.status} />}
                </div>
              </button>
            ))}
          </div>
        )}
      </div>

      <Modal open={refineOpen} onClose={() => setRefineOpen(false)} title="Refine the prompt" footer={
        <>
          <Button variant="ghost" onClick={() => setRefineOpen(false)}>Cancel</Button>
          <Button onClick={() => generate({ refinement, n: Math.min(count, 4) })} loading={busy === "refine"} disabled={!refinement.trim()}><Wand2 className="size-4" />Generate refined</Button>
        </>
      }>
        <div className="space-y-3 p-5">
          <p className="text-sm text-zinc-500">Describe what to change. New variations are added to this project — your originals are kept.</p>
          <Textarea rows={4} autoFocus value={refinement} onChange={(e) => setRefinement(e.target.value)} placeholder="e.g. Make the mountains more detailed, use thicker lettering, remove the sun rays" />
          <div className="flex flex-wrap gap-1.5">
            {["Bolder, thicker lines", "Simplify for screen printing", "More whitespace", "Add a subtle distressed texture", "Larger text"].map((s) => (
              <button key={s} onClick={() => setRefinement((r) => (r ? r + ". " : "") + s)} className="rounded-full border border-zinc-200 px-2.5 py-1 text-xs text-zinc-600 hover:border-brand-300 hover:text-brand-700">{s}</button>
            ))}
          </div>
          <p className="text-xs text-zinc-400">Tip: you can also edit the brief on the left and press Generate.</p>
        </div>
      </Modal>
    </div>
  );
}
