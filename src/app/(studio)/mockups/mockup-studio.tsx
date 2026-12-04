"use client";
import { Check, Info, Shirt, Trash2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { MockupPreview, COLOR_VARIANTS } from "@/components/mockup-preview";
import { Artwork } from "@/components/ui/artwork";
import { Badge } from "@/components/ui/badge";
import { Button, buttonClass } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { cn } from "@/components/ui/cn";
import { EmptyState } from "@/components/ui/empty-state";
import { Select } from "@/components/ui/field";
import { PageHeader } from "@/components/ui/page-header";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/client-api";
import { PRODUCT_TYPES, type Design, type Mockup, type ProductType } from "@/lib/types";
import { labelFor } from "@/lib/utils";

export function MockupStudio({ designs, initialMockups, initialDesignId, printConnected }: { designs: Design[]; initialMockups: Mockup[]; initialDesignId: string | null; printConnected: boolean }) {
  const toast = useToast();
  const [mockups, setMockups] = useState(initialMockups);
  const [designId, setDesignId] = useState(initialDesignId);
  const design = designs.find((d) => d.id === designId);
  const [product, setProduct] = useState<ProductType>(design?.brief.productType ?? "tshirt");
  const [colors, setColors] = useState<string[]>([COLOR_VARIANTS[product][0].name]);
  const [busy, setBusy] = useState(false);
  const variants = COLOR_VARIANTS[product];

  async function create() {
    if (!design) return;
    setBusy(true);
    try {
      const created = await api<Mockup[]>("/api/mockups", { body: { designId: design.id, productType: product, colors: variants.filter((v) => colors.includes(v.name)) } });
      setMockups((m) => [...created, ...m]);
      toast(`${created.length} mockup${created.length === 1 ? "" : "s"} added`);
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }
  async function remove(m: Mockup) {
    await api(`/api/mockups/${m.id}`, { method: "DELETE" });
    setMockups((xs) => xs.filter((x) => x.id !== m.id));
  }

  const mine = mockups.filter((m) => m.designId === designId);

  return (
    <>
      <PageHeader eyebrow="Visualize" title="Mockup Studio" description="Preview artwork on products and pick the color variants you'll sell." />
      <div className="mb-5 flex items-start gap-3 rounded-2xl border border-sky-200 bg-sky-50/70 px-4 py-3 text-sm text-sky-900">
        <Info className="mt-0.5 size-4 shrink-0" />
        <p>{printConnected ? "Print provider credentials detected, but provider mockup rendering isn't implemented yet." : "No print provider connected."} These are <strong>placeholder mockups</strong> for planning — use provider-rendered photos in live listings.</p>
      </div>
      {designs.length === 0 ? (
        <EmptyState icon={<Shirt className="size-5" />} title="No saved designs" description="Save a design first to create mockups." action={<Link href="/studio" className={buttonClass("primary")}>Open Design Studio</Link>} />
      ) : (
        <div className="grid gap-6 xl:grid-cols-[360px_minmax(0,1fr)]">
          <Card className="h-fit space-y-5 p-5">
            <div>
              <span className="mb-1.5 block text-xs font-medium text-zinc-600">Design</span>
              <Select value={designId ?? ""} onChange={(e) => setDesignId(e.target.value)}>
                {designs.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </Select>
              {design && <Artwork src={design.imageUrl} alt={design.name} className="mt-3 aspect-[5/6] rounded-xl" />}
            </div>
            <div>
              <span className="mb-1.5 block text-xs font-medium text-zinc-600">Product</span>
              <div className="grid grid-cols-3 gap-1.5">
                {PRODUCT_TYPES.map((p) => (
                  <button key={p.id} onClick={() => { setProduct(p.id); setColors([COLOR_VARIANTS[p.id][0].name]); }} className={cn("rounded-lg border px-2 py-1.5 text-xs font-medium", product === p.id ? "border-brand-500 bg-brand-50 text-brand-700" : "border-zinc-200 text-zinc-600")}>{p.label}</button>
                ))}
              </div>
            </div>
            <div>
              <span className="mb-1.5 block text-xs font-medium text-zinc-600">Color variants ({colors.length})</span>
              <div className="flex flex-wrap gap-2">
                {variants.map((v) => {
                  const on = colors.includes(v.name);
                  return (
                    <button key={v.name} title={v.name} onClick={() => setColors((c) => (on ? c.filter((x) => x !== v.name) : [...c, v.name]))} className={cn("relative size-9 rounded-full border-2 transition", on ? "border-brand-500 ring-2 ring-brand-200" : "border-zinc-200")} style={{ background: v.hex }} aria-pressed={on} aria-label={v.name}>
                      {on && <Check className="absolute inset-0 m-auto size-4 text-brand-600 drop-shadow" />}
                    </button>
                  );
                })}
              </div>
            </div>
            <Button className="w-full" onClick={create} loading={busy} disabled={!colors.length || !design}>Add {colors.length} mockup{colors.length === 1 ? "" : "s"}</Button>
          </Card>

          <div className="space-y-5">
            {design && (
              <Card>
                <CardHeader title="Live preview" description={`${labelFor(PRODUCT_TYPES, product)} · ${colors.join(", ") || "no colors selected"}`} />
                <div className="grid grid-cols-2 gap-3 p-5 md:grid-cols-4">
                  {variants.filter((v) => colors.includes(v.name)).map((v) => (
                    <div key={v.name} className="rounded-xl bg-zinc-50 p-2"><MockupPreview productType={product} color={v.hex} artUrl={design.imageUrl} className="w-full" /><p className="text-center text-xs text-zinc-500">{v.name}</p></div>
                  ))}
                </div>
              </Card>
            )}
            <Card>
              <CardHeader title="Saved mockups" description={`${mine.length} for this design`} />
              {mine.length === 0 ? <p className="p-5 text-sm text-zinc-500">None yet — choose a product and colors, then add.</p> : (
                <div className="grid grid-cols-2 gap-3 p-5 md:grid-cols-3 2xl:grid-cols-4">
                  {mine.map((m) => (
                    <div key={m.id} className="group relative rounded-xl border border-zinc-100 bg-zinc-50 p-2">
                      <MockupPreview productType={m.productType} color={m.colorHex} artUrl={design?.imageUrl ?? ""} className="w-full" />
                      <div className="flex items-center justify-between px-1 text-xs"><span>{labelFor(PRODUCT_TYPES, m.productType)} · {m.colorVariant}</span><Badge tone="amber">Placeholder</Badge></div>
                      <button onClick={() => remove(m)} className="absolute right-2 top-2 rounded-lg bg-white p-1.5 text-zinc-400 opacity-0 shadow-sm transition hover:text-red-600 group-hover:opacity-100" aria-label="Delete mockup"><Trash2 className="size-3.5" /></button>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>
        </div>
      )}
    </>
  );
}
