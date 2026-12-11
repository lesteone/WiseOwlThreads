"use client";
import { AlertTriangle, Check, Copy, FileText, Layers, Plus, RefreshCw, Save, Sparkles, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { Artwork } from "@/components/ui/artwork";
import { Badge } from "@/components/ui/badge";
import { Button, buttonClass } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { cn } from "@/components/ui/cn";
import { EmptyState } from "@/components/ui/empty-state";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { PageHeader } from "@/components/ui/page-header";
import { TagInput } from "@/components/ui/tag-input";
import { useToast } from "@/components/ui/toast";
import { StatusBadge } from "@/components/status-badge";
import { api } from "@/lib/client-api";
import { DESIGN_STYLES, PRODUCT_TYPES, type Design, type Listing, type ListingTemplate } from "@/lib/types";
import { labelFor, timeAgo, titleCase } from "@/lib/utils";

interface Props {
  designs: Design[];
  initialListings: Listing[];
  templates: ListingTemplate[];
  defaultTemplateId: string;
  initialDesignId: string | null;
  initialListingId: string | null;
  aiLive: boolean;
}

export function ListingBuilder(p: Props) {
  const toast = useToast();
  const [listings, setListings] = useState(p.initialListings);
  const [designId, setDesignId] = useState(p.initialDesignId);
  const [templateId, setTemplateId] = useState(p.defaultTemplateId);
  const [generating, setGenerating] = useState(false);
  const [q, setQ] = useState("");
  const design = p.designs.find((d) => d.id === designId) ?? null;
  const forDesign = listings.filter((l) => l.designId === designId);
  const [listingId, setListingId] = useState<string | null>(p.initialListingId ?? forDesign[0]?.id ?? null);
  const listing = listings.find((l) => l.id === listingId && l.designId === designId) ?? forDesign[0] ?? null;

  useEffect(() => {
    if (designId) window.history.replaceState(null, "", `/listings?design=${designId}`);
  }, [designId]);

  async function generate() {
    if (!design) return;
    setGenerating(true);
    try {
      const l = await api<Listing>("/api/listings/generate", { body: { designId: design.id, templateId } });
      setListings((xs) => [l, ...xs]);
      setListingId(l.id);
      toast("Listing generated — review and edit before saving");
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setGenerating(false);
    }
  }

  const filteredDesigns = p.designs.filter((d) => !q || d.name.toLowerCase().includes(q.toLowerCase()));

  return (
    <>
      <PageHeader eyebrow="Sell" title="Listing Builder" description="Generate complete Etsy and Shopify listings from a design, then edit every word before saving." />
      {p.designs.length === 0 ? (
        <EmptyState icon={<FileText className="size-5" />} title="No saved designs yet" description="Save a design in Design Studio, then come back to build its listing." action={<Link href="/studio" className={buttonClass("primary")}>Open Design Studio</Link>} />
      ) : (
        <div className="grid gap-6 xl:grid-cols-[280px_minmax(0,1fr)]">
          {/* design picker */}
          <Card className="h-fit p-3 xl:sticky xl:top-6">
            <Input placeholder="Find a design…" value={q} onChange={(e) => setQ(e.target.value)} className="mb-2" />
            <ul className="scrollbar-thin max-h-[30vh] space-y-1 overflow-y-auto xl:max-h-[70vh]">
              {filteredDesigns.map((d) => {
                const ls = listings.filter((l) => l.designId === d.id);
                return (
                  <li key={d.id}>
                    <button onClick={() => { setDesignId(d.id); setListingId(null); }} className={cn("flex w-full items-center gap-3 rounded-xl p-2 text-left transition", d.id === designId ? "bg-brand-50 ring-1 ring-brand-200" : "hover:bg-zinc-50")}>
                      <Artwork src={d.imageUrl} alt="" className="size-11 shrink-0 rounded-lg" />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-medium">{d.name}</div>
                        <div className="text-[11px] text-zinc-500">{ls.length ? <StatusBadge status={ls[0].status} /> : "No listing yet"}</div>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          </Card>

          {design && (
            <div className="min-w-0 space-y-5">
              <Card className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center">
                <Artwork src={design.imageUrl} alt={design.name} className="size-24 shrink-0 rounded-xl" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2"><h2 className="truncate font-display text-lg font-semibold">{design.name}</h2><StatusBadge status={design.status} /></div>
                  <p className="text-sm text-zinc-500">{labelFor(DESIGN_STYLES, design.brief.style)} · {design.brief.niche || "No niche"} · {labelFor(PRODUCT_TYPES, design.brief.productType)}</p>
                  {forDesign.length > 1 && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {forDesign.map((l, i) => (
                        <button key={l.id} onClick={() => setListingId(l.id)} className={cn("rounded-lg border px-2 py-0.5 text-xs", l.id === listing?.id ? "border-brand-400 bg-brand-50 text-brand-700" : "border-zinc-200 text-zinc-600")}>
                          Version {forDesign.length - i} · {timeAgo(l.updatedAt)}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                <div className="flex flex-col gap-2 sm:w-64">
                  <Select value={templateId} onChange={(e) => setTemplateId(e.target.value)} aria-label="Template">
                    {p.templates.map((t) => <option key={t.id} value={t.id}>{t.name} — {t.category}</option>)}
                  </Select>
                  <Button onClick={generate} loading={generating} variant={listing ? "secondary" : "primary"}>
                    {listing ? <><RefreshCw className="size-4" />Generate new version</> : <><Sparkles className="size-4" />Generate listing</>}
                  </Button>
                </div>
              </Card>

              {generating && !listing && <div className="shimmer h-96 rounded-2xl bg-zinc-100" />}
              {!listing && !generating && (
                <EmptyState icon={<Sparkles className="size-5" />} title="No listing for this design yet" description={`Pick a template and generate. ${p.aiLive ? "Copy is written by OpenAI." : "Simulated mode uses built-in templates — add an OpenAI key for AI-written copy."}`} />
              )}
              {listing && (
                <ListingEditor
                  key={listing.id + listing.updatedAt}
                  listing={listing}
                  design={design}
                  designs={p.designs}
                  onSaved={(l) => setListings((xs) => xs.map((x) => (x.id === l.id ? l : x)))}
                  onDeleted={(id) => { setListings((xs) => xs.filter((x) => x.id !== id)); setListingId(null); }}
                />
              )}
            </div>
          )}
        </div>
      )}
    </>
  );
}

function Counter({ value, max }: { value: number; max: number }) {
  return <span className={cn(value > max && "font-medium text-red-600")}>{value}/{max}</span>;
}

function CopyBtn({ text }: { text: string }) {
  const toast = useToast();
  return (
    <button type="button" onClick={() => navigator.clipboard.writeText(text).then(() => toast("Copied", "info"))} className="rounded-md p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700" aria-label="Copy">
      <Copy className="size-3.5" />
    </button>
  );
}

function stuffingWarnings(description: string, keywords: string[]) {
  const text = description.toLowerCase();
  const words = text.split(/\s+/).filter(Boolean).length || 1;
  return keywords
    .map((k) => ({ k, n: k.length > 3 ? text.split(k.toLowerCase()).length - 1 : 0 }))
    .filter(({ n }) => n >= 3 || n / words > 0.03)
    .map(({ k, n }) => `"${k}" appears ${n}× — consider varying the wording.`);
}

function ListingEditor({ listing, design, designs, onSaved, onDeleted }: { listing: Listing; design: Design | null; designs: Design[]; onSaved: (l: Listing) => void; onDeleted: (id: string) => void }) {
  const toast = useToast();
  const [draft, setDraft] = useState<Listing>(listing);
  const [saving, setSaving] = useState(false);
  const dirty = JSON.stringify(draft) !== JSON.stringify(listing);
  const set = <K extends keyof Listing>(k: K, v: Listing[K]) => setDraft((d) => ({ ...d, [k]: v }));
  const warnings = useMemo(() => stuffingWarnings(draft.description, draft.seoKeywords), [draft.description, draft.seoKeywords]);
  const wordCount = draft.description.split(/\s+/).filter(Boolean).length;

  useEffect(() => {
    const h = (e: BeforeUnloadEvent) => { if (dirty) e.preventDefault(); };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);

  async function save(status?: Listing["status"]) {
    setSaving(true);
    try {
      const { id, designId, createdAt, updatedAt, provider, ...body } = draft;
      void designId; void createdAt; void updatedAt; void provider;
      const saved = await api<Listing>(`/api/listings/${id}`, { method: "PATCH", body: { ...body, status: status ?? draft.status } });
      onSaved(saved);
      toast(status === "ready" ? "Listing marked ready to publish" : "Listing saved");
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setSaving(false);
    }
  }
  async function remove() {
    if (!confirm("Delete this listing version?")) return;
    await api(`/api/listings/${listing.id}`, { method: "DELETE" });
    onDeleted(listing.id);
    toast("Listing deleted");
  }

  return (
    <div className="space-y-5">
      {/* sticky action bar */}
      <div className="sticky top-14 z-20 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-zinc-200 bg-white/90 px-4 py-2.5 backdrop-blur lg:top-2">
        <div className="flex items-center gap-2 text-sm">
          <StatusBadge status={draft.status} />
          <Badge tone={listing.provider === "openai" ? "brand" : "amber"}>{listing.provider === "openai" ? "Written by OpenAI" : "Simulated copy"}</Badge>
          {dirty && <span className="text-xs text-amber-700">Unsaved changes</span>}
        </div>
        <div className="flex gap-2">
          <Button variant="ghost" size="sm" onClick={remove}><Trash2 className="size-4" /></Button>
          <Select value={draft.status} onChange={(e) => set("status", e.target.value as Listing["status"])} className="h-8 w-32 text-xs" aria-label="Status">
            <option value="draft">Draft</option>
            <option value="reviewed">Reviewed</option>
            <option value="ready">Ready</option>
          </Select>
          <Button size="sm" variant="secondary" onClick={() => save()} loading={saving} disabled={!dirty}><Save className="size-4" />Save</Button>
          {draft.status !== "ready" && <Button size="sm" onClick={() => save("ready")} loading={saving}>Approve & mark ready</Button>}
        </div>
      </div>

      <Card>
        <CardHeader title="Titles" />
        <div className="grid gap-4 p-5">
          <Field label={<span className="flex items-center gap-1">Etsy listing title <CopyBtn text={draft.etsyTitle} /></span>} counter={<Counter value={draft.etsyTitle.length} max={140} />}>
            <Input value={draft.etsyTitle} onChange={(e) => set("etsyTitle", e.target.value)} />
          </Field>
          <Field label={<span className="flex items-center gap-1">Shopify product title <CopyBtn text={draft.shopifyTitle} /></span>} counter={<Counter value={draft.shopifyTitle.length} max={255} />}>
            <Input value={draft.shopifyTitle} onChange={(e) => set("shopifyTitle", e.target.value)} />
          </Field>
        </div>
      </Card>

      <Card>
        <CardHeader title="Product description" description="Readable and persuasive — written for people first, search second." action={<CopyBtn text={draft.description} />} />
        <div className="p-5">
          <Textarea rows={14} value={draft.description} onChange={(e) => set("description", e.target.value)} className="font-[inherit]" />
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-400">
            <span>{wordCount} words</span>
            {warnings.length === 0 ? <span className="text-emerald-600">No keyword stuffing detected</span> : null}
          </div>
          {warnings.map((w) => <p key={w} className="mt-1 flex items-center gap-1.5 text-xs text-amber-700"><AlertTriangle className="size-3.5" />{w}</p>)}
        </div>
      </Card>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader title="Etsy tags" description="Up to 13 tags, 20 characters each" action={<CopyBtn text={draft.etsyTags.join(", ")} />} />
          <div className="p-5">
            <TagInput value={draft.etsyTags} onChange={(v) => set("etsyTags", v)} max={13} maxLength={20} />
            <p className="mt-1.5 text-xs text-zinc-400">{draft.etsyTags.length}/13 tags</p>
          </div>
        </Card>
        <Card>
          <CardHeader title="SEO keywords" action={<CopyBtn text={draft.seoKeywords.join(", ")} />} />
          <div className="p-5"><TagInput value={draft.seoKeywords} onChange={(v) => set("seoKeywords", v)} max={30} /></div>
        </Card>
        <Card>
          <CardHeader title="Shopify meta description" />
          <div className="p-5">
            <Field label="Meta description" counter={<Counter value={draft.metaDescription.length} max={160} />}>
              <Textarea rows={3} value={draft.metaDescription} onChange={(e) => set("metaDescription", e.target.value)} />
            </Field>
            <div className="mt-3 rounded-xl border border-zinc-100 p-3">
              <div className="text-[11px] text-zinc-400">Search preview</div>
              <div className="truncate text-[15px] text-[#1a0dab]">{draft.shopifyTitle}</div>
              <div className="line-clamp-2 text-xs text-zinc-600">{draft.metaDescription}</div>
            </div>
          </div>
        </Card>
        <Card>
          <CardHeader title="Image alt text" />
          <div className="p-5">
            <Field label="Alt text" counter={<Counter value={draft.altText.length} max={125} />} hint="Describe the artwork for screen readers and image search.">
              <Textarea rows={3} value={draft.altText} onChange={(e) => set("altText", e.target.value)} />
            </Field>
          </div>
        </Card>
      </div>

      <Card>
        <CardHeader title="Suggested pricing" description="Estimates — confirm against your print provider's base cost and shipping." />
        <div className="overflow-x-auto p-5">
          <table className="w-full min-w-[620px] text-sm">
            <thead className="text-left text-xs text-zinc-500"><tr><th className="pb-2">Product</th><th className="pb-2">Price</th><th className="pb-2">Compare-at</th><th className="pb-2">Rationale</th><th /></tr></thead>
            <tbody className="divide-y divide-zinc-100">
              {draft.pricing.map((row, i) => (
                <tr key={i}>
                  <td className="py-2 pr-3">
                    <Select value={row.productType} onChange={(e) => set("pricing", draft.pricing.map((r, j) => (j === i ? { ...r, productType: e.target.value as typeof r.productType } : r)))} className="h-9">
                      {PRODUCT_TYPES.map((pt) => <option key={pt.id} value={pt.id}>{pt.label}</option>)}
                    </Select>
                  </td>
                  <td className="py-2 pr-3"><Input type="number" step="0.01" min="0" value={row.price} onChange={(e) => set("pricing", draft.pricing.map((r, j) => (j === i ? { ...r, price: Number(e.target.value) } : r)))} className="h-9 w-24" /></td>
                  <td className="py-2 pr-3"><Input type="number" step="0.01" min="0" value={row.compareAt ?? ""} onChange={(e) => set("pricing", draft.pricing.map((r, j) => (j === i ? { ...r, compareAt: e.target.value ? Number(e.target.value) : null } : r)))} className="h-9 w-24" /></td>
                  <td className="py-2 pr-3 text-xs text-zinc-500">{row.rationale}</td>
                  <td className="py-2"><button onClick={() => set("pricing", draft.pricing.filter((_, j) => j !== i))} className="rounded p-1 text-zinc-400 hover:text-red-600" aria-label="Remove row"><Trash2 className="size-4" /></button></td>
                </tr>
              ))}
            </tbody>
          </table>
          <Button variant="ghost" size="sm" className="mt-2" onClick={() => set("pricing", [...draft.pricing, { productType: "tshirt", price: 24.99, compareAt: null, rationale: "Added manually" }])}><Plus className="size-4" />Add product</Button>
          {design && <MakeProducts design={design} designs={designs} pricing={draft.pricing} afterRun={dirty ? () => save() : undefined} />}
        </div>
      </Card>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader title="Product attributes" />
          <div className="space-y-2 p-5">
            {Object.entries(draft.attributes).map(([k, v], i) => (
              <div key={i} className="flex gap-2">
                <Input value={k} onChange={(e) => { const entries = Object.entries(draft.attributes); entries[i] = [e.target.value, v]; set("attributes", Object.fromEntries(entries)); }} className="h-9 w-40 shrink-0 text-xs font-medium" aria-label="Attribute name" />
                <Input value={v} onChange={(e) => set("attributes", { ...draft.attributes, [k]: e.target.value })} className="h-9 text-xs" aria-label={`${k} value`} />
                <button onClick={() => { const { [k]: _, ...rest } = draft.attributes; void _; set("attributes", rest); }} className="px-1 text-zinc-400 hover:text-red-600" aria-label="Remove attribute"><Trash2 className="size-4" /></button>
              </div>
            ))}
            <Button variant="ghost" size="sm" onClick={() => set("attributes", { ...draft.attributes, [`Attribute ${Object.keys(draft.attributes).length + 1}`]: "" })}><Plus className="size-4" />Add attribute</Button>
          </div>
        </Card>
        <Card>
          <CardHeader title="Social media captions" />
          <div className="space-y-3 p-5">
            {draft.socialCaptions.map((c, i) => (
              <Field key={i} label={<span className="flex items-center gap-1">{titleCase(c.platform)} <CopyBtn text={c.text} /></span>} counter={c.platform === "pinterest" ? <Counter value={c.text.length} max={500} /> : undefined}>
                <Textarea rows={2} value={c.text} onChange={(e) => set("socialCaptions", draft.socialCaptions.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))} />
              </Field>
            ))}
          </div>
        </Card>
      </div>

      {dirty && (
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setDraft(listing)}>Discard changes</Button>
          <Button onClick={() => save()} loading={saving}><Save className="size-4" />Save listing</Button>
        </div>
      )}
    </div>
  );
}

/**
 * Turns extra rows in the pricing table (e.g. a tote and a desk mat added to a
 * hoodie listing) into real products: each gets its own design (same artwork,
 * or new artwork in the right shape) and listing copy, ready for Product Launch.
 */
function MakeProducts({ design, designs, pricing, afterRun }: { design: Design; designs: Design[]; pricing: Listing["pricing"]; afterRun?: () => Promise<void> }) {
  const toast = useToast();
  const router = useRouter();
  const rootId = design.brief.derivedFrom ?? design.id;
  const made = (t: string) => designs.some((d) => d.brief.productType === t && (d.brief.derivedFrom === rootId || d.id === rootId));
  const extras = [...new Map(pricing.filter((r) => r.productType !== design.brief.productType).map((r) => [r.productType, r])).values()];
  const [picked, setPicked] = useState<Set<string>>(() => new Set(extras.filter((r) => r.rationale === "Added manually" && !made(r.productType)).map((r) => r.productType)));
  const [done, setDone] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => {
    // Newly added rows start ticked.
    setPicked((s) => { const n = new Set(s); for (const r of extras) if (r.rationale === "Added manually" && !made(r.productType) && !done.has(r.productType)) n.add(r.productType); return n; });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [extras.map((r) => r.productType).join()]);
  if (!extras.length) return null;
  const todo = extras.filter((r) => picked.has(r.productType) && !made(r.productType) && !done.has(r.productType));

  async function run() {
    const created: string[] = [];
    const noTemplate: string[] = [];
    try {
      for (const r of todo) {
        const label = labelFor(PRODUCT_TYPES, r.productType);
        setBusy(label);
        const res = await api<{ mode: string; hasTemplate: boolean }>(`/api/designs/${design.id}/products`, { body: { productType: r.productType } });
        created.push(`${label}${res.mode === "new-artwork" ? " (new artwork)" : ""}`);
        if (!res.hasTemplate) noTemplate.push(label);
        setDone((s) => new Set(s).add(r.productType));
      }
      toast(`Made ${created.join(", ")}. Finish and publish them in Product Launch.${noTemplate.length ? ` Add a Printify template for ${noTemplate.join(", ")} in Settings first.` : ""}`, noTemplate.length ? "info" : "success");
    } catch (e) {
      toast(`${(e as Error).message}${created.length ? ` (made: ${created.join(", ")})` : ""}`, "error");
    } finally {
      setBusy(null);
    }
    // Saving redraws the editor, so it happens only after the products are made; then reload the design list.
    if (afterRun) await afterRun();
    router.refresh();
  }

  return (
    <div className="mt-4 rounded-xl border border-brand-200 bg-brand-50/50 p-4">
      <div className="flex items-start gap-2">
        <Layers className="mt-0.5 size-4 shrink-0 text-brand-600" />
        <div className="text-sm text-zinc-700">
          <b>Make this design on other products.</b> Rows above are price notes only; tick the products you want made from this {labelFor(PRODUCT_TYPES, design.brief.productType).toLowerCase()} design. Each gets its own listing, and new artwork when the product needs a different shape (e.g. wide desk mats). Then finish and publish them in Product Launch.
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {extras.map((r) => {
          const isMade = made(r.productType) || done.has(r.productType);
          const on = picked.has(r.productType);
          return (
            <button key={r.productType} disabled={isMade || !!busy} onClick={() => setPicked((s) => { const n = new Set(s); if (n.has(r.productType)) n.delete(r.productType); else n.add(r.productType); return n; })} className={cn("rounded-full border px-3 py-1 text-xs font-medium", isMade ? "border-emerald-200 bg-emerald-50 text-emerald-700" : on ? "border-brand-500 bg-white text-brand-700" : "border-zinc-200 bg-white text-zinc-500")}>
              {(isMade || on) && <Check className="mr-1 inline size-3" />}
              {labelFor(PRODUCT_TYPES, r.productType)}{isMade ? " · made" : ""}
            </button>
          );
        })}
        <Button size="sm" className="ml-auto" disabled={!todo.length} loading={!!busy} onClick={run}>
          {busy ? `Making ${busy}…` : `Make ${todo.length || ""} product${todo.length === 1 ? "" : "s"}`}
        </Button>
        {(done.size > 0 || extras.some((r) => made(r.productType))) && <Link href="/launch" className={buttonClass("secondary", "sm")}>Open Product Launch</Link>}
      </div>
    </div>
  );
}
