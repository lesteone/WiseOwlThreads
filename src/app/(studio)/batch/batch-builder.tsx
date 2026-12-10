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
import { artworkShape, isApparelType, PRODUCT_CATEGORIES, PRODUCT_TYPES, productInfo, type ArtworkShape, type Design, type DesignBrief, type DesignStyle, type Listing, type PrintPlacement, type ProductType, type Season, type TrendIdea } from "@/lib/types";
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
  /** The product this design (and its listing / Printify product) is for. */
  productType: ProductType;
  /** Other products that re-use this artwork once it's approved (each becomes its own listing). */
  shareWith?: ProductType[];
}

const STORAGE = "mf_batch_v1";
const PALETTES = [
  ["#1f2937", "#f5f0e6", "#c2410c", "#0f766e"], ["#0b132b", "#f5f3f4", "#e63946", "#ffb703"], ["#fefae0", "#dda15e", "#bc6c25", "#283618"],
  ["#ffe5ec", "#fb6f92", "#3a0ca3", "#ffb3c6"], ["#f1faee", "#a8dadc", "#457b9d", "#1d3557"], ["#1b1b1e", "#d8dbe2", "#a9bcd0", "#58a4b0"],
];
const DRINK_PLACEMENTS: { id: PrintPlacement; label: string }[] = [{ id: "front-center", label: "One side (front)" }, { id: "wrap", label: "Full wrap" }];
const WRAPPABLE: ProductType[] = ["tumbler", "mug", "cancooler"];
const SHAPES: ArtworkShape[] = ["wide", "tall", "square"];
const SHAPE_LABEL: Record<ArtworkShape, string> = { wide: "wide", tall: "upright", square: "square" };
const APPAREL_PLACEMENTS: { id: PrintPlacement; label: string }[] = [{ id: "front-center", label: "Front center" }, { id: "left-chest", label: "Left chest" }, { id: "full-back", label: "Full back" }];
const STORAGE_LEGACY_TYPE = "tumbler" as ProductType;

/** Runs `fn` over items with limited concurrency. */
async function pool<T>(xs: T[], limit: number, fn: (x: T) => Promise<void>) {
  const queue = [...xs];
  await Promise.all(Array.from({ length: Math.min(limit, queue.length) }, async () => { while (queue.length) await fn(queue.shift()!); }));
}

export function BatchBuilder({ ideas, aiLive, printify, defaultStyle }: { ideas: TrendIdea[]; aiLive: boolean; printify: { ready: boolean; templates: string[] } | null; defaultStyle: DesignStyle }) {
  const toast = useToast();
  const [items, setItems] = useState<Item[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [productTypes, setProductTypes] = useState<ProductType[]>(["tumbler"]);
  const [tumblerPlacement, setTumblerPlacement] = useState<PrintPlacement>("front-center");
  const [apparelPlacement, setApparelPlacement] = useState<PrintPlacement>("front-center");
  const [theme, setTheme] = useState("");
  const [themeCount, setThemeCount] = useState(6);
  const [suggesting, setSuggesting] = useState(false);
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
      if (saved?.items?.length) {
        const legacy: ProductType = saved.productType ?? STORAGE_LEGACY_TYPE;
        setItems(saved.items.map((i: Item) => {
          const it = { ...i, productType: i.productType ?? legacy };
          return ["designing", "approving", "writing", "sending"].includes(it.status) ? { ...it, status: it.listing ? "listed" : it.designs.length ? "review" : "queued" } : it;
        }));
      }
      if (saved?.productTypes?.length) setProductTypes(saved.productTypes);
    } catch {}
    setLoaded(true);
  }, []);
  useEffect(() => { if (loaded) localStorage.setItem(STORAGE, JSON.stringify({ items, productTypes })); }, [items, productTypes, loaded]);

  const patch = (key: string, p: Partial<Item>) => setItems((xs) => xs.map((x) => (x.key === key ? { ...x, ...p } : x)));
  const placementFor = (pt: ProductType): PrintPlacement => (WRAPPABLE.includes(pt) ? tumblerPlacement : isApparelType(pt) ? apparelPlacement : (productInfo(pt).placement as PrintPlacement));
  // In catalogue order, split into the artwork shapes needed: one design per shape, re-used across its products.
  const chosen = PRODUCT_TYPES.map((p) => p.id).filter((id) => productTypes.includes(id));
  const groups = SHAPES.map((sh) => chosen.filter((t) => artworkShape(t) === sh)).filter((g) => g.length);
  const toggleType = (pt: ProductType) => setProductTypes((xs) => (xs.includes(pt) ? xs.filter((x) => x !== pt) : [...xs, pt]));

  const customLines = custom.split("\n").map((l) => l.trim()).filter(Boolean);
  const total = picked.size + customLines.length;

  async function suggest() {
    setSuggesting(true);
    try {
      const r = await api<{ ideas: { text: string; concept: string }[]; dropped: number }>("/api/batch/ideas", { body: { theme, count: themeCount } });
      const lines = r.ideas.map((i) => `${i.text || "(no text)"} | ${i.concept}`);
      setCustom((c) => [c.trim(), ...lines].filter(Boolean).join("\n"));
      toast(`Added ${lines.length} ideas for "${theme}". Edit or delete any line before creating designs.${r.dropped ? ` ${r.dropped} dropped for naming brands.` : ""}`);
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setSuggesting(false);
    }
  }

  function start() {
    const base = { niche: "", audience: "", complexity: "moderate" as const, instructions: "" };
    const seeds: { title: string; trendId?: string; brief: Omit<DesignBrief, "productType" | "placement"> }[] = [
      ...ideas.filter((t) => picked.has(t.id)).map((t) => ({
        title: t.phrases[0] || t.title, trendId: t.id,
        brief: { ...base, concept: `${t.concept} Artwork: ${t.suggestedArtwork}.`, text: t.phrases[0] ?? "", niche: t.niche, audience: t.audience, style: t.style, palette: t.palette },
      })),
      ...customLines.map((line, i) => {
        const [rawText, concept] = line.split("|").map((x) => x.trim());
        const text = /^\(no text\)$/i.test(rawText) ? "" : rawText;
        return { title: text || (concept ?? "").slice(0, 60), brief: { ...base, text, concept: concept || `Original design built around the phrase "${text}"`, niche: theme.trim(), style: defaultStyle, palette: PALETTES[i % PALETTES.length] } };
      }),
    ];
    const next: Item[] = seeds.flatMap((sd) => groups.map((g) => ({
      key: crypto.randomUUID(), title: sd.title, trendId: sd.trendId ?? null, status: "queued" as const, designs: [],
      productType: g[0], shareWith: g.slice(1),
      brief: { ...sd.brief, productType: g[0], placement: placementFor(g[0]) },
    })));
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
        await shareArtwork({ ...it, status: "approved" });
      } catch (e) {
        patch(it.key, { status: "error", error: (e as Error).message });
      }
    });
    setBusy(null);
  }

  /** Creates one approved copy of the artwork per extra product, each as its own batch item. */
  async function shareArtwork(it: Item) {
    const rest = it.shareWith ?? [];
    if (!rest.length || !it.designId) return;
    const made: Item[] = [];
    const failed: ProductType[] = [];
    for (const pt of rest) {
      try {
        const copy = await api<Design>(`/api/designs/${it.designId}/copy`, { body: { productType: pt, placement: placementFor(pt) } });
        made.push({ key: crypto.randomUUID(), title: it.title, trendId: it.trendId, status: "approved", designs: [copy], designId: copy.id, productType: pt, brief: copy.brief });
      } catch {
        failed.push(pt);
      }
    }
    setItems((xs) => {
      const i = xs.findIndex((x) => x.key === it.key);
      const parent = { ...xs[i], shareWith: failed, error: failed.length ? `Couldn't copy to ${failed.map((f) => labelFor(PRODUCT_TYPES, f)).join(", ")}. Use "Retry copies" to try again.` : undefined };
      return [...xs.slice(0, i), parent, ...made, ...xs.slice(i + 1)];
    });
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
    const list = itemsRef.current.filter((i) => i.status === "reviewed" && hasTemplate(i.productType));
    setBusy("printify");
    await pool(list, 2, async (it) => {
      patch(it.key, { status: "sending", error: undefined });
      try {
        await api("/api/integrations/printify/products", { body: { designId: it.designId, productType: it.productType } });
        patch(it.key, { status: "sent" });
      } catch (e) {
        patch(it.key, { status: "reviewed", error: (e as Error).message });
      }
    });
    setBusy(null);
    toast("Unpublished Printify products created");
  }

  const count = (s: Status | Status[]) => items.filter((i) => ([] as Status[]).concat(s).includes(i.status)).length;
  const hasTemplate = (pt: ProductType) => !!printify?.templates.includes(pt);
  const missingTemplates = (items.length ? Array.from(new Set(items.map((i) => i.productType))) : chosen).filter((pt) => !hasTemplate(pt));
  const sendable = items.filter((i) => i.status === "reviewed" && hasTemplate(i.productType)).length;
  const productNames = chosen.map((pt) => labelFor(PRODUCT_TYPES, pt).toLowerCase());
  const images = total * groups.length * variations;

  if (!loaded) return null;

  return (
    <>
      <PageHeader
        eyebrow="Create"
        title="Batch Builder"
        description={`Turn a theme or a set of ideas into finished listings for several products in one pass: designs → your approval → listing copy → your review → unpublished Printify products. Publishing stays a separate, confirmed step in the Launch Center.`}
        actions={items.length > 0 && <Button variant="ghost" disabled={!!busy} onClick={() => { if (confirm("Start a new batch? Designs and listings already created stay in My Designs and the Launch Center.")) setItems([]); }}>Start new batch</Button>}
      />

      {items.length === 0 ? (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
          <Card>
            <CardHeader title="1. Pick ideas" description="Start from a theme, pick timely ideas from Trend Radar, and/or type your own phrases." />
            <div className="flex flex-col gap-2 border-t border-zinc-100 p-5 sm:flex-row sm:items-end">
              <Field label="Theme" hint='e.g. "90s tuner car culture", "weekend garage mechanic", "cozy winter cabin". The AI drafts matching designs below for you to edit.' className="flex-1">
                <Input value={theme} onChange={(e) => setTheme(e.target.value)} placeholder="90s tuner car culture" onKeyDown={(e) => { if (e.key === "Enter" && theme.trim().length > 1) void suggest(); }} />
              </Field>
              <Field label="How many">
                <Select value={themeCount} onChange={(e) => setThemeCount(Number(e.target.value))}>{[4, 6, 8, 10, 12].map((n) => <option key={n} value={n}>{n}</option>)}</Select>
              </Field>
              <Button variant="secondary" disabled={theme.trim().length < 2} loading={suggesting} onClick={suggest} className="sm:mb-[22px]"><Sparkles className="size-4" />Suggest designs</Button>
            </div>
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
              <Field label="Designs to make (one per line)" hint='"Phrase | artwork concept", e.g. "Running on Coffee and Chaos | retro coffee cup with steam swirls". Use "(no text)" for illustration-only. Brand names, characters and logos are blocked.'>
                <Textarea rows={Math.min(14, Math.max(5, customLines.length + 1))} value={custom} onChange={(e) => setCustom(e.target.value)} placeholder={"Built Not Bought | vintage garage sign with wrench and pistons\nSunday Driver | retro road trip badge with winding road"} />
              </Field>
            </div>
          </Card>
          <Card className="h-fit">
            <CardHeader title="2. Products" description="Each design becomes a separate listing for every product you pick." />
            <div className="space-y-4 p-5 pt-0">
              {PRODUCT_CATEGORIES.map((cat) => (
                <div key={cat}>
                  <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-zinc-400">{cat}</p>
                  <div className="flex flex-wrap gap-1.5">
                    {PRODUCT_TYPES.filter((p) => p.category === cat).map((p) => (
                      <button key={p.id} type="button" onClick={() => toggleType(p.id)} aria-pressed={productTypes.includes(p.id)} title={printify && !hasTemplate(p.id) ? "No Printify template yet (Settings → Integrations)" : undefined} className={cn("rounded-lg border px-2.5 py-1 text-xs font-medium", productTypes.includes(p.id) ? "border-brand-500 bg-brand-50 text-brand-700" : "border-zinc-200 text-zinc-600 hover:border-zinc-300", printify && !hasTemplate(p.id) && !productTypes.includes(p.id) && "border-dashed text-zinc-400")}>
                        {p.label}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
              {printify && <p className="text-[11px] text-zinc-400">Dashed = no Printify template yet. You can still design and write listings for it.</p>}
              {groups.length > 1 && <p className="text-xs text-zinc-500">These products need {groups.map((g) => SHAPE_LABEL[artworkShape(g[0])]).join(", ")} artwork, so each idea gets {groups.length} designs, each re-used across the products of that shape.</p>}
              {chosen.some((pt) => WRAPPABLE.includes(pt)) && (
                <Field label="Drinkware placement">
                  <Select value={tumblerPlacement} onChange={(e) => setTumblerPlacement(e.target.value as PrintPlacement)}>{DRINK_PLACEMENTS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</Select>
                </Field>
              )}
              {chosen.some((pt) => isApparelType(pt)) && (
                <Field label="Apparel placement">
                  <Select value={apparelPlacement} onChange={(e) => setApparelPlacement(e.target.value as PrintPlacement)}>{APPAREL_PLACEMENTS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</Select>
                </Field>
              )}
              <Field label="Variations per idea" hint="You pick the best one of each. More variations cost more.">
                <Select value={variations} onChange={(e) => setVariations(Number(e.target.value))}>{[1, 2, 3].map((n) => <option key={n} value={n}>{n}</option>)}</Select>
              </Field>
              {printify && missingTemplates.length > 0 && <p className="rounded-xl bg-amber-50 p-3 text-xs text-amber-800">No Printify template for {missingTemplates.map((pt) => labelFor(PRODUCT_TYPES, pt).toLowerCase()).join(", ")} yet. Choose one in <Link href="/settings" className="underline">Settings → Integrations</Link> before the Printify step.</p>}
              <div className="rounded-xl bg-zinc-50 p-3 text-xs text-zinc-600">
                <strong>{total}</strong> idea{total === 1 ? "" : "s"}{groups.length > 1 ? ` × ${groups.length} artwork shapes` : ""} × {variations} = <strong>{images}</strong> image{images === 1 ? "" : "s"}{aiLive ? " from OpenAI (billed to your account)" : " from the built-in simulator"}.
                {chosen.length > 0 && total > 0 && <> Makes <strong>{total * chosen.length}</strong> listings ({productNames.join(", ")}).</>}
              </div>
              <Button className="w-full" disabled={!total || !chosen.length} onClick={start}><Wand2 className="size-4" />Create {total ? total * groups.length : ""} designs</Button>
            </div>
          </Card>
        </div>
      ) : (
        <>
          <Card className="sticky top-2 z-10 mb-5 flex flex-col gap-3 p-4 lg:flex-row lg:items-center">
            <div className="flex flex-1 flex-wrap gap-x-4 gap-y-1 text-xs text-zinc-600">
              <span><strong>{items.length + items.reduce((n, i) => n + (i.shareWith?.length ?? 0), 0)}</strong> listings</span>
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
              {sendable > 0 && printify?.ready && <Button size="sm" disabled={!!busy} loading={busy === "printify"} onClick={sendToPrintify}><Send className="size-4" />Send {sendable} to Printify</Button>}
              {count("sent") > 0 && <Link href="/launch" className={buttonClass("dark", "sm")}><Rocket className="size-4" />Publish in Launch Center</Link>}
            </div>
          </Card>
          {count("review") > 0 && <p className="mb-3 text-xs text-zinc-500">Pick the best variation for each, remove the ones you don&apos;t want or regenerate them, then approve. Only approved designs get listings. Approving also copies the art to the other products listed on its card.</p>}
          {printify && missingTemplates.length > 0 && count("reviewed") > 0 && <p className="mb-3 rounded-xl bg-amber-50 p-3 text-xs text-amber-800">Choose a Printify template for {missingTemplates.map((pt) => labelFor(PRODUCT_TYPES, pt).toLowerCase()).join(", ")} in <Link href="/settings" className="underline">Settings → Integrations</Link> to send those.</p>}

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
                  <div className="flex flex-wrap items-center gap-1 text-xs text-zinc-500">
                    <Badge tone="neutral">{labelFor(PRODUCT_TYPES, it.productType)}</Badge>
                    {!!it.shareWith?.length && <span>+ also on {it.shareWith.map((pt) => labelFor(PRODUCT_TYPES, pt)).join(", ")} when approved</span>}
                  </div>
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
                    {["approved", "listed", "reviewed", "sent"].includes(it.status) && !!it.shareWith?.length && <Button size="sm" variant="secondary" disabled={!!busy} onClick={() => shareArtwork(it)}><RefreshCw className="size-3.5" />Retry copies</Button>}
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
