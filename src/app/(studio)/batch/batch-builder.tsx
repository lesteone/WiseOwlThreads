"use client";
import { CheckCircle2, FolderOpen, ImageUp, Layers, Loader2, RefreshCw, Rocket, Send, Sparkles, Tag, Trash2, Wand2, XCircle } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { Artwork } from "@/components/ui/artwork";
import { Badge } from "@/components/ui/badge";
import { Button, buttonClass } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { cn } from "@/components/ui/cn";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { PageHeader } from "@/components/ui/page-header";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/client-api";
import { seasonLabel, seasonStatus } from "@/lib/seasonal";
import { artworkShape, isApparelType, PRODUCT_CATEGORIES, PRODUCT_TYPES, productInfo, type ArtworkShape, type Design, type DesignBrief, type DesignStyle, type Listing, type PrintPlacement, type ProductType, type Season, type TrendIdea } from "@/lib/types";
import { labelFor } from "@/lib/utils";
import { UploadModal } from "./upload-modal";
import { cleanDesignName } from "@/lib/names";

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
  /** Came from My Designs: removing it from the batch or approving never deletes library designs. */
  imported?: boolean;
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
const APPAREL_PLACEMENTS: { id: PrintPlacement; label: string }[] = [{ id: "front-center", label: "Front center" }, { id: "left-chest", label: "Left chest" }, { id: "full-back", label: "Full back" }, { id: "chest-and-back", label: "Chest logo + big back" }];
const STORAGE_LEGACY_TYPE = "tumbler" as ProductType;

/** Safari says "Load failed", Chrome "Failed to fetch": the request was cut off (screen locked, app switched, network blip). */
const isDropped = (e: unknown) => e instanceof TypeError || /load failed|failed to fetch|networkerror|network connection was lost/i.test((e as Error)?.message ?? "");
const DROPPED = "Connection lost before this finished (screen locked or app switched?). Tap the button again to continue.";
const projectIdFor = (key: string) => `prj_b${key.toLowerCase()}`;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Keeps the screen on while a long batch step runs (iOS cuts requests when it locks). */
function useWakeLock(active: boolean) {
  useEffect(() => {
    if (!active || typeof navigator === "undefined" || !("wakeLock" in navigator)) return;
    let lock: { release: () => Promise<void> } | null = null;
    let cancelled = false;
    const take = () => (navigator as unknown as { wakeLock: { request: (t: "screen") => Promise<{ release: () => Promise<void> }> } }).wakeLock.request("screen").then((l) => { if (cancelled) void l.release(); else lock = l; }).catch(() => undefined);
    void take();
    const again = () => { if (document.visibilityState === "visible") void take(); };
    document.addEventListener("visibilitychange", again);
    return () => { cancelled = true; document.removeEventListener("visibilitychange", again); void lock?.release().catch(() => undefined); };
  }, [active]);
}

/** Runs `fn` over items with limited concurrency. */
async function pool<T>(xs: T[], limit: number, fn: (x: T) => Promise<void>) {
  const queue = [...xs];
  await Promise.all(Array.from({ length: Math.min(limit, queue.length) }, async () => { while (queue.length) await fn(queue.shift()!); }));
}

export function BatchBuilder({ ideas, aiLive, printify, defaultStyle, library, listedIds = [] }: { ideas: TrendIdea[]; aiLive: boolean; printify: { ready: boolean; templates: string[] } | null; defaultStyle: DesignStyle; library: Design[]; listedIds?: string[] }) {
  const listed = useMemo(() => new Set(listedIds), [listedIds]);
  const unlisted = library.filter((d) => !listed.has(d.id));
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
  const [importing, setImporting] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [retargeting, setRetargeting] = useState(false);
  const [tagging, setTagging] = useState(false);
  /** Your own tags, added to every listing written in this batch (for the chosen product, or all). */
  const [myTags, setMyTags] = useState<{ tags: string[]; productType: ProductType | "all" } | null>(null);
  const myTagsRef = useRef(myTags);
  myTagsRef.current = myTags;
  const itemsRef = useRef(items);
  itemsRef.current = items;
  useWakeLock(!!busy);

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
      if (saved?.myTags?.tags?.length) setMyTags(saved.myTags);
      // Designs that were still generating when the page closed may have finished on the server.
      const pending = (saved?.items ?? []).filter((i: Item) => !i.designs?.length && ["designing", "queued", "error"].includes(i.status));
      if (pending.length) void Promise.all(pending.map((i: Item) => recover(i)));
    } catch {}
    setLoaded(true);
  }, []);
  useEffect(() => { if (loaded) localStorage.setItem(STORAGE, JSON.stringify({ items, productTypes, myTags })); }, [items, productTypes, myTags, loaded]);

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

  /** Looks for designs the server saved for this item (e.g. after a dropped connection). */
  async function findSaved(it: Item): Promise<Design[]> {
    try {
      return await api<Design[]>(`/api/designs?projectId=${encodeURIComponent(projectIdFor(it.key))}`);
    } catch {
      return [];
    }
  }
  async function recover(it: Item) {
    const found = await findSaved(it);
    if (found.length) patch(it.key, { status: "review", designs: found, designId: found[0].id, error: undefined });
    else if (it.status === "designing") patch(it.key, { status: "queued" });
  }

  async function generateOne(it: Item) {
    patch(it.key, { status: "designing", error: undefined });
    const body = { brief: it.brief, count: variations, name: it.title.slice(0, 80), trendId: it.trendId ?? null, projectId: projectIdFor(it.key) };
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const r = await api<{ designs: Design[] }>("/api/designs/generate", { body });
        patch(it.key, { status: "review", designs: r.designs, designId: r.designs[0]?.id });
        return;
      } catch (e) {
        if (!isDropped(e)) { patch(it.key, { status: "error", error: (e as Error).message }); return; }
        // The server usually keeps going after the connection drops: wait for its result before retrying.
        for (let waited = 0; waited < 150_000; waited += 10_000) {
          await sleep(10_000);
          const found = await findSaved(it);
          if (found.length) { patch(it.key, { status: "review", designs: found, designId: found[0].id }); return; }
        }
      }
    }
    patch(it.key, { status: "error", error: DROPPED });
  }

  async function runDesigns(list: Item[]) {
    setBusy("designs");
    await pool(list, 2, generateOne);
    setBusy(null);
    const left = itemsRef.current.filter((i) => i.status === "error").length;
    toast(left ? `Designs ready for review. ${left} didn't finish; use "Retry" to try them again.` : "Designs ready for review", left ? "error" : "success");
  }

  /** Adds designs from My Designs (variations of one idea are grouped so you pick one). */
  function importDesigns(all: Design[], also: ProductType[]) {
    const remakes = all.filter((d) => listed.has(d.id));
    if (remakes.length) void remake(remakes, also);
    const ds = all.filter((d) => !listed.has(d.id));
    if (!ds.length) { setImporting(false); return; }
    const byProject = new Map<string, Design[]>();
    for (const d of ds) byProject.set(d.projectId, [...(byProject.get(d.projectId) ?? []), d]);
    const add: Item[] = [...byProject.values()].map((group) => {
      const d = group.find((x) => x.status === "approved") ?? group[0];
      const own = d.brief.productType;
      return {
        key: crypto.randomUUID(), title: cleanDesignName(d.name), trendId: null, imported: true,
        status: group.some((x) => x.status === "approved") ? "approved" : "review",
        designs: group, designId: d.id, productType: own, brief: d.brief,
        shareWith: also.filter((pt) => pt !== own && artworkShape(pt) === artworkShape(own)),
      };
    });
    // Approved ones that should also go on other products: copy now.
    setItems((xs) => [...xs, ...add]);
    setImporting(false);
    toast(`Added ${add.length} design${add.length === 1 ? "" : "s"}. Approve the ones waiting for review, then write listings.`);
    const ready = add.filter((i) => i.status === "approved" && i.shareWith?.length);
    if (ready.length) void (async () => { setBusy("approve"); for (const it of ready) await shareArtwork(it); setBusy(null); })();
  }

  /**
   * Fresh listings from designs that already have one (e.g. to replace products):
   * copies the artwork to each picked product of the same shape (or its own
   * product if none is picked). The original design and listing stay as they are.
   */
  async function remake(ds: Design[], also: ProductType[]) {
    setImporting(false);
    setBusy("approve");
    let made = 0;
    const failed: string[] = [];
    for (const d of ds) {
      const own = d.brief.productType;
      const targets = also.filter((pt) => artworkShape(pt) === artworkShape(own));
      for (const pt of targets.length ? targets : [own]) {
        try {
          if (d.status !== "approved") await api(`/api/designs/${d.id}`, { method: "PATCH", body: { status: "approved" } });
          const copy = await api<Design>(`/api/designs/${d.id}/copy`, { body: { productType: pt, placement: placementFor(pt) } });
          setItems((xs) => [...xs, { key: crypto.randomUUID(), title: cleanDesignName(d.name), trendId: null, status: "approved", designs: [copy], designId: copy.id, productType: pt, brief: copy.brief }]);
          made++;
        } catch (e) {
          failed.push(`${d.name}: ${isDropped(e) ? "connection lost" : (e as Error).message}`);
        }
      }
    }
    setBusy(null);
    toast(failed.length ? `Remade ${made}; ${failed.length} failed (${failed[0]})` : `Remade ${made} design${made === 1 ? "" : "s"} as new listings. Next: Write listings.`, failed.length ? "error" : "success");
  }

  async function remove(it: Item) {
    setItems((xs) => xs.filter((x) => x.key !== it.key));
    if (!it.listing && !it.imported) await Promise.all(it.designs.map((d) => api(`/api/designs/${d.id}`, { method: "DELETE" }).catch(() => undefined)));
  }

  async function approveAll() {
    const list = itemsRef.current.filter((i) => i.status === "review" && i.designId);
    setBusy("approve");
    await pool(list, 3, async (it) => {
      patch(it.key, { status: "approving" });
      try {
        await api(`/api/designs/${it.designId}`, { method: "PATCH", body: { status: "approved" } });
        // Discard the variations that weren't picked.
        if (!it.imported) await Promise.all(it.designs.filter((d) => d.id !== it.designId).map((d) => api(`/api/designs/${d.id}`, { method: "DELETE" }).catch(() => undefined)));
        patch(it.key, { status: "approved", designs: it.designs.filter((d) => d.id === it.designId) });
        await shareArtwork({ ...it, status: "approved" });
      } catch (e) {
        patch(it.key, { status: "error", error: isDropped(e) ? DROPPED : (e as Error).message });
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

  /** Moves not-yet-sent items to another product and rewrites their listings for it. */
  async function changeProduct(from: ProductType, to: ProductType) {
    const list = itemsRef.current.filter((i) => i.productType === from && i.designId && i.status !== "sent" && i.status !== "sending");
    setRetargeting(false);
    setBusy("retarget");
    let ok = 0;
    await pool(list, 3, async (it) => {
      const prev = it.status;
      patch(it.key, { status: it.listing ? "writing" : prev, error: undefined });
      try {
        const r = await api<{ design: Design; listing: Listing | null }>(`/api/designs/${it.designId}/retarget`, { body: { productType: to, placement: placementFor(to) } });
        patch(it.key, {
          productType: to, brief: r.design.brief, designs: it.designs.map((d) => (d.id === r.design.id ? r.design : d)),
          listing: r.listing ?? undefined, status: r.listing ? "listed" : prev,
          shareWith: (it.shareWith ?? []).filter((pt) => pt !== to && artworkShape(pt) === artworkShape(to)),
        });
        ok++;
      } catch (e) {
        patch(it.key, { status: prev, error: (e as Error).message });
      }
    });
    setBusy(null);
    toast(`${ok} of ${list.length} changed to ${labelFor(PRODUCT_TYPES, to)}${ok ? "; their listings were rewritten, so give them a quick read" : ""}.`, ok === list.length ? "success" : "error");
  }

  /** Keeps the items as they are and adds a copy of each design for another product (any shape: uploads keep their own proportions). */
  async function addProduct(from: ProductType, to: ProductType) {
    const all = itemsRef.current;
    const list = all.filter((i) => i.productType === from && i.designId && !["queued", "designing", "review", "approving", "error"].includes(i.status) && !all.some((x) => x.productType === to && x.title === i.title));
    setRetargeting(false);
    setBusy("retarget");
    const made: Item[] = [];
    let failed = 0;
    await pool(list, 3, async (it) => {
      try {
        const copy = await api<Design>(`/api/designs/${it.designId}/copy`, { body: { productType: to, placement: placementFor(to) } });
        made.push({ key: crypto.randomUUID(), title: it.title, trendId: it.trendId, status: "approved", designs: [copy], designId: copy.id, productType: to, brief: copy.brief, imported: it.imported });
      } catch {
        failed++;
      }
    });
    setItems((xs) => [...xs, ...made]);
    setBusy(null);
    toast(`Added ${made.length} ${labelFor(PRODUCT_TYPES, to).toLowerCase()} version${made.length === 1 ? "" : "s"}${failed ? `; ${failed} failed` : ""}. The originals are unchanged. Press "Write ${made.length} listings" next.`, failed ? "error" : "success");
  }

  /** Writes (or rewrites) an item's listing, then applies your own tags and picks up the AI's name for uploads. */
  async function writeOne(it: Item, replace?: Listing) {
    let listing = await api<Listing>("/api/listings/generate", { body: { designId: it.designId, ...(replace ? { replaceListingId: replace.id, templateId: replace.templateId } : {}) } });
    const mine = myTagsRef.current;
    if (mine?.tags.length && (mine.productType === "all" || mine.productType === it.productType)) {
      listing = await api<Listing>(`/api/listings/${listing.id}`, { method: "PATCH", body: { etsyTags: mergeTags(mine.tags, listing.etsyTags) } });
    }
    const upd: Partial<Item> = { status: "listed", listing };
    if (it.designs.find((d) => d.id === it.designId)?.tags.includes("upload")) {
      const d = await api<Design>(`/api/designs/${it.designId}`).catch(() => null);
      if (d) Object.assign(upd, { title: cleanDesignName(d.name), brief: d.brief, designs: it.designs.map((x) => (x.id === d.id ? d : x)) });
    }
    patch(it.key, upd);
  }

  async function writeListings() {
    const list = itemsRef.current.filter((i) => i.status === "approved");
    setBusy("listings");
    await pool(list, 3, async (it) => {
      patch(it.key, { status: "writing", error: undefined });
      try {
        await writeOne(it);
      } catch (e) {
        patch(it.key, { status: "approved", error: isDropped(e) ? DROPPED : (e as Error).message });
      }
    });
    setBusy(null);
    toast("Listings written. Read them, then mark them reviewed");
  }

  /** Fresh copy for listings not yet in Printify (the old copy is replaced). */
  async function rewriteListings() {
    const list = itemsRef.current.filter((i) => (i.status === "listed" || i.status === "reviewed") && i.listing);
    if (!confirm(`Rewrite ${list.length} listing${list.length === 1 ? "" : "s"}? The current titles, descriptions and tags (including any edits) are replaced, and they'll need reviewing again. Your own tags from "Add tags" are kept.`)) return;
    setBusy("rewrite");
    let failed = 0;
    await pool(list, 3, async (it) => {
      const prev = it.status;
      patch(it.key, { status: "writing", error: undefined });
      try {
        await writeOne(it, it.listing);
      } catch (e) {
        failed++;
        patch(it.key, { status: prev, error: isDropped(e) ? DROPPED : (e as Error).message });
      }
    });
    setBusy(null);
    toast(failed ? `${list.length - failed} rewritten, ${failed} failed.` : `${list.length} listings rewritten. Read them, then mark them reviewed.`, failed ? "error" : "success");
  }

  /** Adds your tags first on existing listings, keeping as many generated tags as fit (Etsy max 13). */
  async function addTags(tags: string[], productType: ProductType | "all", remember: boolean) {
    setTagging(false);
    if (remember) setMyTags({ tags, productType });
    const list = itemsRef.current.filter((i) => i.listing && i.status !== "sent" && i.status !== "sending" && (productType === "all" || i.productType === productType));
    setBusy("tags");
    let failed = 0, dropped = 0;
    await pool(list, 4, async (it) => {
      const merged = mergeTags(tags, it.listing!.etsyTags);
      dropped += it.listing!.etsyTags.filter((t) => !merged.some((m) => m.toLowerCase() === t.toLowerCase())).length;
      try {
        const listing = await api<Listing>(`/api/listings/${it.listing!.id}`, { method: "PATCH", body: { etsyTags: merged } });
        patch(it.key, { listing, error: undefined });
      } catch (e) {
        failed++;
        patch(it.key, { error: (e as Error).message });
      }
    });
    setBusy(null);
    toast(`Added your tags to ${list.length - failed} listing${list.length - failed === 1 ? "" : "s"}${dropped ? `; ${dropped} generated tags were dropped in total to stay within Etsy's 13` : ""}${remember ? ". New listings in this batch get them too" : ""}.${failed ? ` ${failed} failed.` : ""}`, failed ? "error" : "success");
  }

  async function markReviewed(list: Item[]) {
    setBusy("review");
    await pool(list, 3, async (it) => {
      try {
        const l = it.listing!;
        const listing = await api<Listing>(`/api/listings/${l.id}`, { method: "PATCH", body: { etsyTitle: l.etsyTitle, etsyTags: l.etsyTags, status: "reviewed" } });
        patch(it.key, { status: "reviewed", listing, error: undefined });
      } catch (e) {
        patch(it.key, { error: isDropped(e) ? DROPPED : (e as Error).message });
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
        const msg = (e as Error).message;
        // A retry after a dropped connection: the product was in fact created.
        if (/already exists/i.test(msg)) patch(it.key, { status: "sent", error: undefined });
        else patch(it.key, { status: "reviewed", error: isDropped(e) ? DROPPED : msg });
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
        actions={items.length > 0 && <><Button variant="secondary" disabled={!!busy} onClick={() => setUploading(true)}><ImageUp className="size-4" />Upload images</Button><Button variant="secondary" disabled={!!busy} onClick={() => setImporting(true)}><FolderOpen className="size-4" />Add existing designs</Button><Button variant="ghost" disabled={!!busy} onClick={() => { if (confirm("Start a new batch? Designs and listings already created stay in My Designs and the Launch Center.")) setItems([]); }}>Start new batch</Button></>}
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
          <div className="space-y-5">
          <Card className="flex flex-col gap-3 p-5 text-sm">
            <div><p className="font-medium">Already have designs?</p><p className="text-zinc-500">Upload your own artwork or photos from your computer (with optional background removal or a cartoon / anime redraw){library.length > 0 ? <>, or bring in designs from My Designs. {unlisted.length ? `${unlisted.length} design${unlisted.length === 1 ? "" : "s"} there ${unlisted.length === 1 ? "has" : "have"} no listing yet.` : ""}</> : "."}</p></div>
            <Button variant="secondary" onClick={() => setUploading(true)}><ImageUp className="size-4" />Upload images</Button>
            {library.length > 0 && <Button variant="secondary" onClick={() => setImporting(true)}><FolderOpen className="size-4" />Add existing designs</Button>}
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
              {!busy && items.some((i) => !i.designs.length && (i.status === "queued" || i.status === "error")) && (
                <Button size="sm" variant="secondary" onClick={() => runDesigns(itemsRef.current.filter((i) => !i.designs.length && (i.status === "queued" || i.status === "error")))}><RefreshCw className="size-4" />Retry {items.filter((i) => !i.designs.length && (i.status === "queued" || i.status === "error")).length} unfinished designs</Button>
              )}
              {items.some((i) => i.listing && i.status !== "sent") && <Button size="sm" variant="secondary" disabled={!!busy} loading={busy === "tags"} onClick={() => setTagging(true)}><Tag className="size-4" />Add tags</Button>}
              {count(["listed", "reviewed"]) > 0 && <Button size="sm" variant="secondary" disabled={!!busy} loading={busy === "rewrite"} onClick={rewriteListings}><RefreshCw className="size-4" />Rewrite {count(["listed", "reviewed"])} listings</Button>}
              {items.some((i) => i.status !== "sent" && i.designId) && <Button size="sm" variant="secondary" disabled={!!busy} loading={busy === "retarget"} onClick={() => setRetargeting(true)}><Layers className="size-4" />Add or change product</Button>}
              {count("review") > 0 && <Button size="sm" disabled={!!busy} loading={busy === "approve"} onClick={approveAll}><CheckCircle2 className="size-4" />Approve {count("review")} designs</Button>}
              {count("approved") > 0 && <Button size="sm" disabled={!!busy} loading={busy === "listings"} onClick={writeListings}><Sparkles className="size-4" />Write {count("approved")} listings</Button>}
              {count("listed") > 0 && <Button size="sm" disabled={!!busy} loading={busy === "review"} onClick={() => markReviewed(itemsRef.current.filter((i) => i.status === "listed"))}><CheckCircle2 className="size-4" />I&apos;ve read them: mark {count("listed")} reviewed</Button>}
              {sendable > 0 && printify?.ready && <Button size="sm" disabled={!!busy} loading={busy === "printify"} onClick={sendToPrintify}><Send className="size-4" />Send {sendable} to Printify</Button>}
              {count("sent") > 0 && <Link href="/launch" className={buttonClass("dark", "sm")}><Rocket className="size-4" />Publish in Launch Center</Link>}
            </div>
          </Card>
          {busy === "designs" && <p className="mb-3 rounded-xl bg-blue-50 p-3 text-xs text-blue-800">Each design takes about a minute. Keep this page open and your screen on until they finish. If the connection drops, MerchFlow picks up the finished designs and retries the rest.</p>}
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
                      !it.imported && <Button size="sm" variant="secondary" disabled={!!busy && busy !== "designs"} onClick={async () => { await Promise.all(it.designs.map((d) => api(`/api/designs/${d.id}`, { method: "DELETE" }).catch(() => undefined))); patch(it.key, { designs: [], designId: undefined }); void runDesigns([it]); }}><RefreshCw className="size-3.5" />Regenerate</Button>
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
      {importing && (
        <ImportModal
          library={library.filter((d) => !items.some((i) => i.designs.some((x) => x.id === d.id)))}
          listed={listed}
          productTypes={productTypes}
          onToggleType={toggleType}
          onClose={() => setImporting(false)}
          onAdd={importDesigns}
        />
      )}
      {tagging && <TagsModal items={items} current={myTags} onClose={() => setTagging(false)} onApply={addTags} onForget={() => { setMyTags(null); setTagging(false); toast("New listings won't get your tags automatically any more."); }} />}
      {retargeting && <RetargetModal items={items} onClose={() => setRetargeting(false)} onApply={(from, to, keep) => (keep ? addProduct(from, to) : changeProduct(from, to))} />}
      {uploading && (
        <UploadModal
          productTypes={productTypes}
          onToggleType={toggleType}
          placementFor={placementFor}
          onClose={() => setUploading(false)}
          onAdded={importDesigns}
        />
      )}
    </>
  );
}

/** Your tags first, then generated ones, without duplicates, up to Etsy's 13. */
function mergeTags(mine: string[], generated: string[]) {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const t of [...mine, ...generated]) {
    const k = t.trim().toLowerCase();
    if (!k || seen.has(k)) continue;
    seen.add(k);
    out.push(t.trim());
  }
  return out.slice(0, 13);
}

function TagsModal({ items, current, onClose, onApply, onForget }: { items: Item[]; current: { tags: string[]; productType: ProductType | "all" } | null; onClose: () => void; onApply: (tags: string[], productType: ProductType | "all", remember: boolean) => void; onForget: () => void }) {
  const [text, setText] = useState(current?.tags.join(", ") ?? "");
  const [productType, setProductType] = useState<ProductType | "all">(current?.productType ?? "all");
  const [remember, setRemember] = useState(true);
  const types = [...new Set(items.filter((i) => i.listing && i.status !== "sent").map((i) => i.productType))];
  const affected = items.filter((i) => i.listing && i.status !== "sent" && (productType === "all" || i.productType === productType)).length;
  const tags = [...new Set(text.split(/[,\n]/).map((t) => t.trim().replace(/\s+/g, " ")).filter(Boolean))];
  const tooLong = tags.filter((t) => t.length > 20);
  const badChars = tags.filter((t) => !/^[\p{L}\p{N} '\-™©®]+$/u.test(t));
  const problems = tooLong.length || badChars.length || tags.length > 13;
  return (
    <Modal open onClose={onClose} title="Add your own tags" footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button disabled={!tags.length || !!problems} onClick={() => onApply(tags, productType, remember)}>Add {tags.length || ""} tag{tags.length === 1 ? "" : "s"} to {affected} listing{affected === 1 ? "" : "s"}</Button></>}>
      <div className="space-y-4 p-5 text-sm">
        <Field label="Your tags" hint="Separate with commas or new lines. Etsy allows 13 tags of up to 20 characters (letters, numbers, spaces, - and ').">
          <Textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} placeholder="wise owl threads, gift for mom, retro phone case" />
        </Field>
        {tags.length > 0 && <div className="flex flex-wrap gap-1">{tags.map((t) => <span key={t} className={cn("rounded px-1.5 py-0.5 text-[11px]", t.length > 20 || badChars.includes(t) ? "bg-red-50 text-red-700" : "bg-brand-50 text-brand-700")}>{t}{t.length > 20 ? ` (${t.length}/20)` : ""}</span>)}</div>}
        {tooLong.length > 0 && <p className="text-xs text-red-600">Shorten {tooLong.length === 1 ? "this tag" : "these tags"} to 20 characters or fewer.</p>}
        {badChars.length > 0 && <p className="text-xs text-red-600">Etsy tags can only use letters, numbers, spaces, hyphens and apostrophes.</p>}
        {tags.length > 13 && <p className="text-xs text-red-600">That&apos;s {tags.length} tags; Etsy allows 13.</p>}
        <Field label="Add to">
          <Select value={productType} onChange={(e) => setProductType(e.target.value as ProductType | "all")}>
            <option value="all">All listings in this batch</option>
            {types.map((pt) => <option key={pt} value={pt}>Only {labelFor(PRODUCT_TYPES, pt).toLowerCase()} listings</option>)}
          </Select>
        </Field>
        <label className="flex items-start gap-2 text-xs text-zinc-600"><input type="checkbox" className="mt-0.5 accent-brand-600" checked={remember} onChange={(e) => setRemember(e.target.checked)} />Also add them to listings written or rewritten later in this batch</label>
        <p className="text-xs text-zinc-500">Your tags go first and the generated tags are kept after them. If the total goes over 13, the last generated tags are dropped. Listings already in Printify aren&apos;t changed.</p>
        {current && <button type="button" className="text-xs text-brand-600" onClick={onForget}>Stop adding &quot;{current.tags.join(", ")}&quot; to new listings</button>}
      </div>
    </Modal>
  );
}

function RetargetModal({ items, onClose, onApply }: { items: Item[]; onClose: () => void; onApply: (from: ProductType, to: ProductType, keep: boolean) => void }) {
  const [keep, setKeep] = useState(true);
  const movable = items.filter((i) => i.designId && i.status !== "sent" && i.status !== "sending");
  const counts = new Map<ProductType, number>();
  for (const i of movable) counts.set(i.productType, (counts.get(i.productType) ?? 0) + 1);
  const froms = [...counts.keys()];
  const [from, setFrom] = useState<ProductType>(froms[0]);
  const [to, setTo] = useState<ProductType>(PRODUCT_TYPES.find((p) => p.id !== froms[0])!.id);
  const withListing = movable.filter((i) => i.productType === from && i.listing).length;
  const n = counts.get(from) ?? 0;
  return (
    <Modal open onClose={onClose} title="Add or change product" footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button disabled={from === to || !n} onClick={() => onApply(from, to, keep)}>{keep ? `Add ${n} ${labelFor(PRODUCT_TYPES, to).toLowerCase()} versions` : `Change ${n} to ${labelFor(PRODUCT_TYPES, to)}`}</Button></>}>
      <div className="space-y-4 p-5 text-sm">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Items set to"><Select value={from} onChange={(e) => setFrom(e.target.value as ProductType)}>{froms.map((pt) => <option key={pt} value={pt}>{labelFor(PRODUCT_TYPES, pt)} ({counts.get(pt)})</option>)}</Select></Field>
          <Field label="Product"><Select value={to} onChange={(e) => setTo(e.target.value as ProductType)}>{PRODUCT_TYPES.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</Select></Field>
        </div>
        <div className="space-y-2">
          <label className="flex items-start gap-2"><input type="radio" className="mt-1 accent-brand-600" checked={keep} onChange={() => setKeep(true)} /><span><span className="font-medium">Keep them and also add {labelFor(PRODUCT_TYPES, to).toLowerCase()}s</span><br /><span className="text-xs text-zinc-500">Each design gets a second item for the new product with its own listing. The {labelFor(PRODUCT_TYPES, from).toLowerCase()}s stay as they are. Designs that already have a {labelFor(PRODUCT_TYPES, to).toLowerCase()} item in this batch are skipped.</span></span></label>
          <label className="flex items-start gap-2"><input type="radio" className="mt-1 accent-brand-600" checked={!keep} onChange={() => setKeep(false)} /><span><span className="font-medium">Move them to {labelFor(PRODUCT_TYPES, to).toLowerCase()}s</span><br /><span className="text-xs text-zinc-500">For items set to the wrong product by mistake.</span></span></label>
        </div>
        {!keep && <p className="text-xs text-zinc-500">Same artwork, new product. {withListing ? `The ${withListing} listing${withListing === 1 ? "" : "s"} already written get rewritten for the new product (the old copy is replaced), so check them again afterwards. ` : ""}Items already sent to Printify aren&apos;t changed.</p>}
      </div>
    </Modal>
  );
}

const STATUS_LABEL: Record<string, string> = { draft: "Draft", saved: "Saved", approved: "Approved" };

function ImportModal({ library: everything, listed, productTypes, onToggleType, onClose, onAdd }: { library: Design[]; listed: Set<string>; productTypes: ProductType[]; onToggleType: (pt: ProductType) => void; onClose: () => void; onAdd: (ds: Design[], also: ProductType[]) => void }) {
  const [filter, setFilter] = useState<string>("all");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [showListed, setShowListed] = useState(false);
  const [search, setSearch] = useState("");
  const library = everything.filter((d) => showListed || !listed.has(d.id));
  const term = search.trim().toLowerCase();
  const shown = library.filter((d) => (filter === "all" || d.status === filter) && (!term || d.name.toLowerCase().includes(term) || labelFor(PRODUCT_TYPES, d.brief.productType).toLowerCase().includes(term)));
  const statuses = ["all", ...Array.from(new Set(library.map((d) => d.status)))];
  const remaking = everything.filter((d) => picked.has(d.id) && listed.has(d.id)).length;
  const allShown = shown.length > 0 && shown.every((d) => picked.has(d.id));
  const ideas = new Set(library.filter((d) => picked.has(d.id)).map((d) => d.projectId)).size;
  return (
    <Modal
      open
      wide
      onClose={onClose}
      title="Add existing designs"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button disabled={!picked.size} onClick={() => onAdd(library.filter((d) => picked.has(d.id)), productTypes)}>Add {ideas || ""} to batch</Button>
        </>
      }
    >
      <div className="space-y-4 p-5">
        <div className="flex flex-wrap items-center gap-3">
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search designs or product, e.g. tote" aria-label="Search designs" className="h-9 w-64 rounded-xl border border-zinc-200 bg-white px-3 text-sm" />
          <label className="flex items-center gap-2 text-xs text-zinc-600"><input type="checkbox" className="accent-brand-600" checked={showListed} onChange={(e) => setShowListed(e.target.checked)} />Include designs that already have a listing (to remake them as new products)</label>
        </div>
        {library.length === 0 ? (
          <p className="text-sm text-zinc-500">Every design in My Designs already has a listing or is in this batch. Tick the box above to remake listed ones.</p>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex gap-1 rounded-xl bg-zinc-100 p-1 text-xs">
                {statuses.map((st) => <button key={st} onClick={() => setFilter(st)} className={cn("rounded-lg px-3 py-1.5", filter === st ? "bg-white font-medium shadow-sm" : "text-zinc-500")}>{st === "all" ? "All" : STATUS_LABEL[st] ?? st} <span className="text-zinc-400">{st === "all" ? library.length : library.filter((d) => d.status === st).length}</span></button>)}
              </div>
              <button className="text-xs font-medium text-brand-600" onClick={() => setPicked((s) => { const n = new Set(s); for (const d of shown) { if (allShown) n.delete(d.id); else n.add(d.id); } return n; })}>{allShown ? "Clear" : "Select all"} {filter === "all" ? "" : (STATUS_LABEL[filter] ?? filter).toLowerCase()}</button>
            </div>
            <div className="grid max-h-[46vh] grid-cols-3 gap-2 overflow-y-auto sm:grid-cols-5 lg:grid-cols-6">
              {shown.map((d) => (
                <button key={d.id} onClick={() => setPicked((s) => { const n = new Set(s); if (n.has(d.id)) n.delete(d.id); else n.add(d.id); return n; })} className={cn("relative overflow-hidden rounded-xl border-2 bg-[conic-gradient(#f4f4f5_25%,#fff_0_50%,#f4f4f5_0_75%,#fff_0)] bg-[length:12px_12px] text-left", picked.has(d.id) ? "border-brand-500" : "border-transparent")}>
                  <Artwork src={d.imageUrl} alt={d.name} className="aspect-square w-full object-contain" />
                  <span className="block truncate bg-white/90 px-1.5 py-1 text-[10px]">{d.name}</span>
                  <span className="absolute left-1 top-1 rounded bg-white/90 px-1 text-[9px] text-zinc-600">{labelFor(PRODUCT_TYPES, d.brief.productType)}{listed.has(d.id) ? " · listed" : ""}</span>
                  {picked.has(d.id) && <CheckCircle2 className="absolute right-1 top-1 size-4 rounded-full bg-white text-brand-600" />}
                </button>
              ))}
            </div>
            <div>
              <p className="mb-1.5 text-xs font-medium text-zinc-700">Also put each design on (optional)</p>
              <div className="flex flex-wrap gap-1.5">
                {PRODUCT_TYPES.map((p) => <button key={p.id} type="button" onClick={() => onToggleType(p.id)} className={cn("rounded-lg border px-2.5 py-1 text-xs", productTypes.includes(p.id) ? "border-brand-500 bg-brand-50 text-brand-700" : "border-zinc-200 text-zinc-600")}>{p.label}</button>)}
              </div>
              {remaking > 0 && <p className="mt-1.5 rounded-lg bg-blue-50 p-2 text-[11px] text-blue-800">{remaking} already-listed design{remaking === 1 ? "" : "s"} will be remade: a fresh copy for each picked product of the same shape (or its own product if none is picked), each with a new listing and Printify product. The old listing isn&apos;t changed.</p>}
              <p className="mt-1.5 text-[11px] text-zinc-500">Each design is listed for its own product, plus any picked product with the same artwork shape (e.g. tumbler art also on mugs; tee art also on tank tops). Variations of the same idea are grouped: you pick one. Nothing is deleted from My Designs.</p>
            </div>
          </>
        )}
      </div>
    </Modal>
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
