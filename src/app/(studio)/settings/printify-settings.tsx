"use client";
import { Loader2, Search } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { CardHeader, Card } from "@/components/ui/card";
import { cn } from "@/components/ui/cn";
import { Field, Input, Select } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/client-api";
import { PRODUCT_CATEGORIES, PRODUCT_TYPES, productInfo, type AppSettings, type ProductType } from "@/lib/types";

type Shop = { id: number; title: string; sales_channel: string };
type Product = { id: string; title: string; blueprint: string; enabledVariants: number; published: boolean };
type Resp = { connected: boolean; shops: Shop[]; products: Product[] };

/** Pick the Printify shop and, per product type, a template product to copy blueprint, sizes/colours, prices and labels from. */
export function PrintifySettings({ value, onChange }: { value: AppSettings["printify"]; onChange: (v: AppSettings["printify"]) => void }) {
  const [data, setData] = useState<Resp | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [picking, setPicking] = useState<ProductType | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let live = true;
    setLoading(true);
    setError(null);
    api<Resp>(`/api/integrations/printify${value.shopId ? `?shop=${value.shopId}` : ""}`)
      .then((r) => live && setData(r))
      .catch((e) => live && setError((e as Error).message))
      .finally(() => live && setLoading(false));
    return () => { live = false; };
  }, [value.shopId, reload]);

  const setTemplate = (pt: ProductType, id: string | null) => {
    const templates = { ...value.templates } as Partial<Record<ProductType, string>>;
    if (id) templates[pt] = id; else delete templates[pt];
    onChange({ ...value, templates });
  };
  const offered = PRODUCT_TYPES.filter((p) => value.templates[p.id]).length;

  if (data && !data.connected) return null;
  return (
    <Card>
      <CardHeader
        title="Printify"
        description="Each product type needs a template product in Printify (the blank, colours, sizes, prices and any neck label). Pick one you already made, or use “Find a blank” to search Printify's catalog and create one. Templates are never published, and nothing reaches Etsy until you confirm in the Launch Center."
        action={loading ? <Loader2 className="size-4 animate-spin text-zinc-400" /> : undefined}
      />
      <div className="space-y-5 p-5 pt-0">
        {error && <p className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        <Field label="Printify shop" hint="The Printify shop connected to your Etsy store.">
          <Select value={value.shopId ?? ""} onChange={(e) => onChange({ shopId: e.target.value ? Number(e.target.value) : null, templates: {} })} className="max-w-sm">
            <option value="">Choose a shop…</option>
            {data?.shops.map((s) => <option key={s.id} value={s.id}>{s.title} ({s.sales_channel})</option>)}
          </Select>
        </Field>
        {value.shopId && <p className="text-xs text-zinc-500">{offered} of {PRODUCT_TYPES.length} product types have a template. Only those can be sent to Printify.</p>}
        {value.shopId && PRODUCT_CATEGORIES.map((cat) => (
          <div key={cat}>
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-500">{cat}</p>
            <div className="grid gap-3 md:grid-cols-2">
              {PRODUCT_TYPES.filter((p) => p.category === cat).map((pt) => (
                <div key={pt.id} className="flex items-end gap-2">
                  <Field label={pt.label} className="min-w-0 flex-1">
                    <Select value={value.templates[pt.id] ?? ""} onChange={(e) => setTemplate(pt.id, e.target.value || null)}>
                      <option value="">Not offered</option>
                      {data?.products.map((p) => <option key={p.id} value={p.id}>{p.title.slice(0, 50)} · {p.blueprint} · {p.enabledVariants} variants</option>)}
                    </Select>
                  </Field>
                  <Button variant="secondary" size="sm" className="mb-[3px] shrink-0" onClick={() => setPicking(pt.id)} title={`Search Printify's catalog for a ${pt.label.toLowerCase()} blank`}><Search className="size-3.5" />Find a blank</Button>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
      {picking && (
        <CatalogPicker
          productType={picking}
          onClose={() => setPicking(null)}
          onCreated={(id) => { setTemplate(picking, id); setPicking(null); setReload((n) => n + 1); }}
        />
      )}
    </Card>
  );
}

type Result = { id: number; title: string; brand: string; model: string; image: string | null };
type Provider = { id: number; title: string; variantCount: number; options: Record<string, string[]>; positions: { position: string; width: number; height: number }[] };
type Created = { productId: string; title: string; variants: number; droppedVariants: number; cost: { min: number; max: number } | null; price: { min: number; max: number }; pricingNote: string | null };

const money = (n: number) => `$${n.toFixed(2)}`;
const range = (r: { min: number; max: number }) => (r.min === r.max ? money(r.min) : `${money(r.min)}–${money(r.max)}`);

/** Search Printify's catalog, choose a blank + print provider + colours, and create an unpublished template. */
function CatalogPicker({ productType, onClose, onCreated }: { productType: ProductType; onClose: () => void; onCreated: (productId: string) => void }) {
  const toast = useToast();
  const info = productInfo(productType);
  const [q, setQ] = useState<string>(info.search);
  const [results, setResults] = useState<Result[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [blank, setBlank] = useState<Result | null>(null);
  const [providers, setProviders] = useState<Provider[] | null>(null);
  const [provider, setProvider] = useState<Provider | null>(null);
  const [colors, setColors] = useState<Set<string>>(new Set());
  const [markup, setMarkup] = useState(2);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function search(term = q) {
    setSearching(true);
    setError(null);
    try {
      setResults((await api<{ results: Result[] }>(`/api/integrations/printify/catalog?q=${encodeURIComponent(term)}`)).results);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSearching(false);
    }
  }
  useEffect(() => { void search(info.search); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function choose(b: Result) {
    setBlank(b);
    setProviders(null);
    setProvider(null);
    setError(null);
    try {
      const r = await api<{ providers: Provider[] }>(`/api/integrations/printify/catalog?blueprint=${b.id}`);
      setProviders(r.providers);
      if (r.providers.length) pickProvider(r.providers.find((p) => p.title === "Printify Choice") ?? r.providers[0]);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  function pickProvider(p: Provider) {
    setProvider(p);
    setColors(new Set(p.options.color ?? []));
  }

  async function create() {
    if (!blank || !provider) return;
    setCreating(true);
    setError(null);
    try {
      const r = await api<Created>("/api/integrations/printify/templates", {
        body: { productType, blueprintId: blank.id, providerId: provider.id, markup, colors: provider.options.color ? [...colors] : undefined },
      });
      toast(`${info.label} template created: ${r.variants} variants, cost ${r.cost ? range(r.cost) : "?"}, price ${range(r.price)}.${r.droppedVariants ? ` ${r.droppedVariants} variants left out (Printify's 100 limit).` : ""}`);
      if (r.pricingNote) toast(r.pricingNote, "error");
      onCreated(r.productId);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setCreating(false);
    }
  }

  const colorList = provider?.options.color ?? [];
  const otherOptions = Object.entries(provider?.options ?? {}).filter(([k]) => k !== "color");

  return (
    <Modal
      open
      wide
      onClose={onClose}
      title={`Find a ${info.label.toLowerCase()} blank on Printify`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={create} loading={creating} disabled={!blank || !provider || (colorList.length > 0 && colors.size === 0)}>Create template</Button>
        </>
      }
    >
      <div className="p-5">
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void search(); }}>
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="e.g. phone case, gaming mouse pad, can cooler" aria-label="Search Printify catalog" />
        <Button type="submit" variant="secondary" loading={searching}><Search className="size-4" />Search</Button>
      </form>
      {error && <p className="mt-3 rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}

      <div className="mt-4 grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="max-h-[420px] overflow-y-auto rounded-xl border border-zinc-200">
          {results === null ? (
            <p className="flex items-center gap-2 p-4 text-sm text-zinc-500"><Loader2 className="size-4 animate-spin" />Searching…</p>
          ) : results.length === 0 ? (
            <p className="p-4 text-sm text-zinc-500">No blanks match. Try fewer or different words.</p>
          ) : (
            results.map((b) => (
              <button key={b.id} onClick={() => choose(b)} className={cn("flex w-full items-center gap-3 border-b border-zinc-100 p-2.5 text-left text-sm hover:bg-zinc-50", blank?.id === b.id && "bg-brand-50")}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {b.image ? <img src={b.image} alt="" className="size-10 shrink-0 rounded-lg object-cover" loading="lazy" /> : <div className="size-10 shrink-0 rounded-lg bg-zinc-100" />}
                <span className="min-w-0 flex-1"><span className="block truncate font-medium">{b.title}</span><span className="block truncate text-xs text-zinc-500">{[b.brand, b.model].filter(Boolean).join(" · ")}</span></span>
              </button>
            ))
          )}
        </div>

        <div className="space-y-4">
          {!blank && <p className="text-sm text-zinc-500">Choose a blank on the left to see who prints it, its colours and print area.</p>}
          {blank && !providers && <p className="flex items-center gap-2 text-sm text-zinc-500"><Loader2 className="size-4 animate-spin" />Loading print providers…</p>}
          {providers && providers.length === 0 && <p className="text-sm text-zinc-500">No print provider currently offers this blank.</p>}
          {providers && providers.length > 0 && (
            <>
              <Field label="Print provider" hint="Printify Choice lets Printify route each order to the best provider.">
                <Select value={provider?.id ?? ""} onChange={(e) => pickProvider(providers.find((p) => p.id === Number(e.target.value))!)}>
                  {providers.map((p) => <option key={p.id} value={p.id}>{p.title} · {p.variantCount} variants</option>)}
                </Select>
              </Field>
              {provider && (
                <div className="space-y-3 text-xs text-zinc-600">
                  <p>Print area: {provider.positions.filter((p) => !/neck|label|tag/i.test(p.position)).map((p) => `${p.position} ${p.width}×${p.height}px`).join(", ")}</p>
                  {otherOptions.map(([k, vals]) => <p key={k}><span className="capitalize">{k}</span>: {vals.slice(0, 12).join(", ")}{vals.length > 12 ? ` +${vals.length - 12} more` : ""}</p>)}
                  {colorList.length > 0 && (
                    <div>
                      <div className="mb-1.5 flex items-center justify-between"><span>Colours ({colors.size} of {colorList.length})</span><span className="space-x-2"><button className="text-brand-600" onClick={() => setColors(new Set(colorList))}>All</button><button className="text-brand-600" onClick={() => setColors(new Set())}>None</button></span></div>
                      <div className="flex max-h-32 flex-wrap gap-1 overflow-y-auto">
                        {colorList.map((c) => (
                          <button key={c} onClick={() => setColors((s) => { const n = new Set(s); if (n.has(c)) n.delete(c); else n.add(c); return n; })} className={cn("rounded-md border px-2 py-0.5", colors.has(c) ? "border-brand-500 bg-brand-50 text-brand-700" : "border-zinc-200 text-zinc-500")}>{c}</button>
                        ))}
                      </div>
                    </div>
                  )}
                  <Field label="Price" hint="Each variant is priced at its Printify cost × this, ending in .99. You can change prices in Printify later.">
                    <Select value={markup} onChange={(e) => setMarkup(Number(e.target.value))}>
                      {[1.5, 1.75, 2, 2.25, 2.5].map((m) => <option key={m} value={m}>Cost × {m}</option>)}
                    </Select>
                  </Field>
                  <p className="rounded-xl bg-zinc-50 p-3">Creates an <strong>unpublished</strong> product named “MerchFlow template – {info.label} (do not publish)” in your Printify shop and selects it for {info.label.toLowerCase()}s. Printify allows 100 variants per product; extra colours are left out.</p>
                </div>
              )}
            </>
          )}
        </div>
      </div>
      </div>
    </Modal>
  );
}
