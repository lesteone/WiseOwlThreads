"use client";
import { CheckCircle2, Layers, Loader2, RefreshCw, Rocket, Send, Sparkles, Trash2, Wand2, XCircle } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { Artwork } from "@/components/ui/artwork";
import { Badge } from "@/components/ui/badge";
import { Button, buttonClass } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { cn } from "@/components/ui/cn";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { PageHeader } from "@/components/ui/page-header";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/client-api";
import { seasonLabel, seasonStatus } from "@/lib/seasonal";
import { PRODUCT_TYPES, type Design, type DesignBrief, type DesignStyle, type Listing, type PrintPlacement, type ProductType, type Season, type TrendIdea } from "@/lib/types";
import { labelFor } from "@/lib/utils";

type Status = "queued" | "designing" | "review" | "approving" | "approved" | "writing" | "listed" | "reviewed" | "sending" | "sent" | "error";
interface Item {
  key: string;
  title: string;
  brief: DesignBrief;
  trendId?: string | null;
  status: Status;
  designs: Design[];
  designId?: string;
  listing?: Listing;
  error?: string;
}

const STORAGE = "mf_batch_v1";
const PALETTES = [
  ["#1f2937", "#f5f0e6", "#c2410c", "#0f766e"], ["#0b132b", "#f5f3f4", "#e63946", "#ffb703"], ["#fefae0", "#dda15e", "#bc6c25", "#283618"],
  ["#ffe5ec", "#fb6f92", "#3a0ca3", "#ffb3c6"], ["#f1faee", "#a8dadc", "#457b9d", "#1d3557"], ["#1b1b1e", "#d8dbe2", "#a9bcd0", "#58a4b0"],
];
const PLACEMENTS: Record<string, { id: PrintPlacement; label: string }[]> = {
  tumbler: [{ id: "front-center", label: "One side (front)" }, { id: "wrap", label: "Full wrap" }],
  mousepad: [{ id: "full-surface", label: "Full surface" }],
  default: [{ id: "front-center", label: "Front center" }, { id: "left-chest", label: "Left chest" }, { id: "full-back", label: "Full back" }],
};

/** Runs `fn` over items with limited concurrency. */
async function pool<T>(xs: T[], limit: number, fn: (x: T) => Promise<void>) {
  const queue = [...xs];
  await Promise.all(Array.from({ length: Math.min(limit, queue.length) }, async () => { while (queue.length) await fn(queue.shift()!); }));
}

export function BatchBuilder({ ideas, aiLive, printify, defaultStyle }: { ideas: TrendIdea[]; aiLive: boolean; printify: { ready: boolean; templates: string[] } | null; defaultStyle: DesignStyle }) {
  const toast = useToast();
  const [items, setItems] = useState<Item[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [productType, setProductType] = useState<ProductType>("tumbler");
  const [placement, setPlacement] = useState<PrintPlacement>("front-center");
  const [variations, setVariations] = useState(1);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [custom, setCustom] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const itemsRef = useRef(items);
  itemsRef.current = items;

  // Survive a page refresh mid-batch.
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE) ?? "null");
      if (saved?.items?.length) { setItems(saved.items.map((i: Item) => (["designing", "approving", "writing", "sending"].includes(i.status) ? { ...i, status: i.listing ? "listed" : i.designs.length ? "review" : "queued" } : i))); setProductType(saved.productType ?? "tumbler"); }
    } catch {}
    setLoaded(true);
  }, []);
  useEffect(() => { if (loaded) localStorage.setItem(STORAGE, JSON.stringify({ items, productType })); }, [items, productType, loaded]);

  const patch = (key: string, p: Partial<Item>) => setItems((xs) => xs.map((x) => (x.key === key ? { ...x, ...p } : x)));
  const placements = PLACEMENTS[productType] ?? PLACEMENTS.default;
  useEffect(() => { if (!placements.some((p) => p.id === placement)) setPlacement(placements[0].id); }, [productType]); // eslint-disable-line react-hooks/exhaustive-deps

  const customLines = custom.split("\n").map((l) => l.trim()).filter(Boolean);
  const total = picked.size + customLines.length;

  function start() {
    const base = { niche: "", audience: "", complexity: "moderate" as const, productType, placement, instructions: "" };
    const fromIdeas: Item[] = ideas.filter((t) => picked.has(t.id)).map((t) => ({
      key: crypto.randomUUID(), title: t.phrases[0] || t.title, trendId: t.id, status: "queued", designs: [],
      brief: { ...base, concept: `${t.concept} Artwork: ${t.suggestedArtwork}.`, text: t.phrases[0] ?? "", niche: t.niche, audience: t.audience, style: t.style, palette: t.palette },
    }));
    const fromCustom: Item[] = customLines.map((line, i) => {
      const [text, concept] = line.split("|").map((x) => x.trim());
      return { key: crypto.randomUUID(), title: text, status: "queued", designs: [], brief: { ...base, text, concept: concept || `Original design built around the phrase "${text}"`, style: defaultStyle, palette: PALETTES[i % PALETTES.length] } };
    });
    const next = [...fromIdeas, ...fromCustom];
    setItems(next);
    void runDesigns(next);
  }

  async function runDesigns(list: Item[]) {
    setBusy("designs");
    await pool(list, 2, async (it) => {
      patch(it.key, { status: "designing", error: undefined });
      try {
        const r = await api<{ designs: Design[] }>("/api/designs/generate", { body: { brief: it.brief, count: variations, name: it.title.slice(0, 80), trendId: it.trendId ?? null } });
        patch(it.key, { status: "review", designs: r.designs, designId: r.designs[0]?.id });
      } catch (e) {
        patch(it.key, { status: "error", error: (e as Error).message });
      }
    });
    setBusy(null);
    toast("Designs ready for review");
  }

  async function remove(it: Item) {
    setItems((xs) => xs.filter((x) => x.key !== it.key));
    if (!it.listing) await Promise.all(it.designs.map((d) => api(`/api/designs/${d.id}`, { method: "DELETE" }).catch(() => undefined)));
  }

  async function approveAll() {
    const list = itemsRef.current.filter((i) => i.status === "review" && i.designId);
    setBusy("approve");
    await pool(list, 3, async (it) => {
      patch(it.key, { status: "approving" });
      try {
        await api(`/api/designs/${it.designId}`, { method: "PATCH", body: { status: "approved" } });
        // Discard the variations that weren't picked.
        await Promise.all(it.designs.filter((d) => d.id !== it.designId).map((d) => api(`/api/designs/${d.id}`, { method: "DELETE" }).catch(() => undefined)));
        patch(it.key, { status: "approved", designs: it.designs.filter((d) => d.id === it.designId) });
      } catch (e) {
        patch(it.key, { status: "error", error: (e as Error).message });
      }
    });
    setBusy(null);
  }

  async function writeListings() {
    const list = itemsRef.current.filter((i) => i.status === "approved");
    setBusy("listings");
    await pool(list, 2, async (it) => {
      patch(it.key, { status: "writing", error: undefined });
      try {
        const listing = await api<Listing>("/api/listings/generate", { body: { designId: it.designId } });
        patch(it.key, { status: "listed", listing });
      } catch (e) {
        patch(it.key, { status: "approved", error: (e as Error).message });
      }
    });
    setBusy(null);
    toast("Listings written. Read them, then mark them reviewed");
  }

  async function markReviewed(list: Item[]) {
    setBusy("review");
    await pool(list, 3, async (it) => {
      try {
        const l = it.listing!;
        const listing = await api<Listing>(`/api/listings/${l.id}`, { method: "PATCH", body: { etsyTitle: l.etsyTitle, etsyTags: l.etsyTags, status: "reviewed" } });
        patch(it.key, { status: "reviewed", listing, error: undefined });
      } catch (e) {
        patch(it.key, { error: (e as Error).message });
      }
    });
    setBusy(null);
  }

  async function sendToPrintify() {
    const list = itemsRef.current.filter((i) => i.status === "reviewed");
    setBusy("printify");
    await pool(list, 2, async (it) => {
      patch(it.key, { status: "sending", error: undefined });
      try {
        await api("/api/integrations/printify/products", { body: { designId: it.designId, productType } });
        patch(it.key, { status: "sent" });
      } catch (e) {
        patch(it.key, { status: "reviewed", error: (e as Error).message });
      }
    });
    setBusy(null);
    toast("Unpublished Printify products created");
  }

  const count = (s: Status | Status[]) => items.filter((i) => ([] as Status[]).concat(s).includes(i.status)).length;
  const hasTemplate = !!printify?.templates.includes(productType);
  const product = labelFor(PRODUCT_TYPES, productType);

  if (!loaded) return null;

  return (
    <>
      <PageHeader
        eyebrow="Create"
        title="Batch Builder"
        description={`Turn a set of ideas into finished ${product.toLowerCase()} listings in one pass: designs → your approval → listing copy → your review → unpublished Printify products. Publishing stays a separate, confirmed step in the Launch Center.`}
        actions={items.length > 0 && <Button variant="ghost" disabled={!!busy} onClick={() => { if (confirm("Start a new batch? Designs and listings already created stay in My Designs and the Launch Center.")) setItems([]); }}>Start new batch</Button>}
      />

      {items.length === 0 ? (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
          <Card>
            <CardHeader title="1. Pick ideas" description="Timely ideas from Trend Radar (saved first, out-of-season hidden), and/or your own phrases." />
            <div className="max-h-[420px] divide-y divide-zinc-100 overflow-y-auto border-y border-zinc-100">
              {ideas.length === 0 && <p className="p-5 text-sm text-zinc-500">No in-season ideas yet. <Link href="/trends" className="text-brand-600">Generate some in Trend Radar</Link>, or type your own below.</p>}
              {ideas.map((t) => {
                const st = seasonStatus(t.season as Season);
                return (
                  <label key={t.id} className="flex cursor-pointer items-start gap-3 px-5 py-3 hover:bg-zinc-50">
                    <input type="checkbox" className="mt-1 accent-brand-600" checked={picked.has(t.id)} onChange={() => setPicked((s) => { const n = new Set(s); if (n.has(t.id)) n.delete(t.id); else n.add(t.id); return n; })} />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2 text-sm font-medium">{t.phrases[0] || t.title}{t.saved && <Badge tone="brand">Saved</Badge>}<Badge tone={t.season === "evergreen" ? "neutral" : st.status === "now" ? "green" : "blue"}>{seasonLabel(t.season)}</Badge></div>
                      <p className="truncate text-xs text-zinc-500">{t.niche} · {t.concept}</p>
                    </div>
                    {t.market && <span className="shrink-0 text-[11px] text-zinc-400">{t.market.competition} comp.</span>}
                  </label>
                );
              })}
            </div>
            <div className="p-5">
              <Field label="Your own phrases (one per line, optional)" hint='Write "Phrase | concept" to describe the artwork, e.g. "Running on Coffee and Chaos | retro coffee cup with steam swirls". Brand names, characters and logos are blocked.'>
                <Textarea rows={5} value={custom} onChange={(e) => setCustom(e.target.value)} placeholder={"Built Not Bought | vintage garage sign with wrench and pistons\nSunday Driver | retro road trip badge with winding road"} />
              </Field>
            </div>
          </Card>
          <Card className="h-fit">
            <CardHeader title="2. Product" />
            <div className="space-y-4 p-5 pt-0">
              <Field label="Product type">
                <Select value={productType} onChange={(e) => setProductType(e.target.value as ProductType)}>{PRODUCT_TYPES.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</Select>
              </Field>
              <Field label="Placement">
                <Select value={placement} onChange={(e) => setPlacement(e.target.value as PrintPlacement)}>{placements.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</Select>
              </Field>
              <Field label="Variations per idea" hint="You pick the best one of each. More variations cost more.">
                <Select value={variations} onChange={(e) => setVariations(Number(e.target.value))}>{[1, 2, 3].map((n) => <option key={n} value={n}>{n}</option>)}</Select>
              </Field>
              {printify && !hasTemplate && <p className="rounded-xl bg-amber-50 p-3 text-xs text-amber-800">No Printify template for {product.toLowerCase()}s yet. Choose one in <Link href="/settings" className="underline">Settings → Integrations</Link> before the Printify step.</p>}
              <div className="rounded-xl bg-zinc-50 p-3 text-xs text-zinc-600">
                <strong>{total}</strong> idea{total === 1 ? "" : "s"} × {variations} = <strong>{total * variations}</strong> image{total * variations === 1 ? "" : "s"}{aiLive ? " from OpenAI (billed to your account)" : " from the built-in simulator"}.
              </div>
              <Button className="w-full" disabled={!total} onClick={start}><Wand2 className="size-4" />Create {total || ""} designs</Button>
            </div>
          </Card>
        </div>
      ) : (
        <>
          <Card className="sticky top-2 z-10 mb-5 flex flex-col gap-3 p-4 lg:flex-row lg:items-center">
            <div className="flex flex-1 flex-wrap gap-x-4 gap-y-1 text-xs text-zinc-600">
              <span><strong>{items.length}</strong> {product.toLowerCase()}s</span>
              <span>{count(["review"])} to review</span>
              <span>{count(["approved"])} approved</span>
              <span>{count(["listed"])} listings to check</span>
              <span>{count(["reviewed"])} ready for Printify</span>
              <span>{count(["sent"])} in Printify</span>
              {count("error") > 0 && <span className="text-red-600">{count("error")} failed</span>}
            </div>
            <div className="flex flex-wrap gap-2">
              {count("review") > 0 && <Button size="sm" disabled={!!busy} loading={busy === "approve"} onClick={approveAll}><CheckCircle2 className="size-4" />Approve {count("review")} designs</Button>}
              {count("approved") > 0 && <Button size="sm" disabled={!!busy} loading={busy === "listings"} onClick={writeListings}><Sparkles className="size-4" />Write {count("approved")} listings</Button>}
              {count("listed") > 0 && <Button size="sm" disabled={!!busy} loading={busy === "review"} onClick={() => markReviewed(itemsRef.current.filter((i) => i.status === "listed"))}><CheckCircle2 className="size-4" />I&apos;ve read them: mark {count("listed")} reviewed</Button>}
              {count("reviewed") > 0 && printify?.ready && hasTemplate && <Button size="sm" disabled={!!busy} loading={busy === "printify"} onClick={sendToPrintify}><Send className="size-4" />Send {count("reviewed")} to Printify</Button>}
              {count("sent") > 0 && <Link href="/launch" className={buttonClass("dark", "sm")}><Rocket className="size-4" />Publish in Launch Center</Link>}
            </div>
          </Card>
          {count("review") > 0 && <p className="mb-3 text-xs text-zinc-500">Pick the best variation for each, remove the ones you don&apos;t want or regenerate them, then approve. Only approved designs get listings.</p>}

          <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
            {items.map((it) => (
              <Card key={it.key} className={cn("flex flex-col overflow-hidden", it.status === "error" && "border-red-200")}>
                <div className="relative bg-[conic-gradient(#f4f4f5_25%,#fff_0_50%,#f4f4f5_0_75%,#fff_0)] bg-[length:16px_16px]">
                  {it.designs.length ? (
                    <Artwork src={it.designs.find((d) => d.id === it.designId)?.imageUrl ?? it.designs[0].imageUrl} alt={it.title} className="aspect-[3/2] w-full object-contain" />
                  ) : (
                    <div className="flex aspect-[3/2] items-center justify-center text-sm text-zinc-400">{it.status === "designing" ? <><Loader2 className="mr-2 size-4 animate-spin" />Designing…</> : it.status === "error" ? <XCircle className="size-6 text-red-400" /> : "Queued"}</div>
                  )}
                  <span className="absolute left-2 top-2"><StatusPill s={it.status} /></span>
                </div>
                {it.designs.length > 1 && it.status === "review" && (
                  <div className="flex gap-2 border-b border-zinc-100 p-2">
                    {it.designs.map((d) => (
                      <button key={d.id} onClick={() => patch(it.key, { designId: d.id })} className={cn("rounded-lg ring-2", d.id === it.designId ? "ring-brand-500" : "ring-transparent")}>
                        <Artwork src={d.imageUrl} alt="" className="h-12 w-16 rounded-lg object-contain" />
                      </button>
                    ))}
                  </div>
                )}
                <div className="flex flex-1 flex-col gap-2 p-4">
                  <p className="font-medium">{it.title}</p>
                  {it.error && <p className="rounded-lg bg-red-50 p-2 text-xs text-red-700">{it.error}</p>}
                  {it.listing && (
                    <div className="space-y-2">
                      <Input value={it.listing.etsyTitle} disabled={it.status !== "listed"} onChange={(e) => patch(it.key, { listing: { ...it.listing!, etsyTitle: e.target.value.slice(0, 140) } })} aria-label="Etsy title" className="text-xs" />
                      <div className="flex flex-wrap gap-1">{it.listing.etsyTags.map((t) => <span key={t} className="rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] text-zinc-600">{t}</span>)}</div>
                      <details className="text-xs text-zinc-600"><summary className="cursor-pointer text-zinc-500">Description</summary><p className="mt-1 whitespace-pre-line">{it.listing.description}</p></details>
                    </div>
                  )}
                  <div className="mt-auto flex flex-wrap gap-1 pt-2">
                    {(it.status === "review" || it.status === "error") && !it.listing && (
                      <Button size="sm" variant="secondary" disabled={!!busy && busy !== "designs"} onClick={async () => { await Promise.all(it.designs.map((d) => api(`/api/designs/${d.id}`, { method: "DELETE" }).catch(() => undefined))); patch(it.key, { designs: [], designId: undefined }); void runDesigns([it]); }}><RefreshCw className="size-3.5" />Regenerate</Button>
                    )}
                    {it.status === "listed" && <Button size="sm" variant="secondary" onClick={() => markReviewed([it])}>Mark reviewed</Button>}
                    {it.designId && it.status !== "designing" && <Link href={`/designs/${it.designId}`} className={buttonClass("ghost", "sm")}>Open</Link>}
                    {["review", "error", "queued", "approved", "listed"].includes(it.status) && <Button size="sm" variant="ghost" onClick={() => remove(it)} aria-label="Remove from batch"><Trash2 className="size-3.5" /></Button>}
                  </div>
                </div>
              </Card>
            ))}
          </div>
        </>
      )}
    </>
  );
}

function StatusPill({ s }: { s: Status }) {
  const map: Record<Status, [string, "neutral" | "blue" | "green" | "amber" | "red" | "brand"]> = {
    queued: ["Queued", "neutral"], designing: ["Designing", "blue"], review: ["Pick & approve", "amber"], approving: ["Approving", "blue"], approved: ["Approved", "green"],
    writing: ["Writing listing", "blue"], listed: ["Check listing", "amber"], reviewed: ["Reviewed", "green"], sending: ["Sending", "blue"], sent: ["In Printify", "brand"], error: ["Failed", "red"],
  };
  const [label, tone] = map[s];
  return <Badge tone={tone} icon={["designing", "approving", "writing", "sending"].includes(s) ? <Loader2 className="size-3 animate-spin" /> : s === "sent" ? <Layers className="size-3" /> : undefined}>{label}</Badge>;
}
