"use client";
import { Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import { CardHeader, Card } from "@/components/ui/card";
import { Field, Select } from "@/components/ui/field";
import { api } from "@/lib/client-api";
import { PRODUCT_TYPES, type AppSettings, type ProductType } from "@/lib/types";

type Shop = { id: number; title: string; sales_channel: string };
type Product = { id: string; title: string; blueprint: string; enabledVariants: number; published: boolean };
type Resp = { connected: boolean; shops: Shop[]; products: Product[] };

/** Pick the Printify shop and, per product type, an existing product to copy blueprint, sizes/colours, prices and labels from. */
export function PrintifySettings({ value, onChange }: { value: AppSettings["printify"]; onChange: (v: AppSettings["printify"]) => void }) {
  const [data, setData] = useState<Resp | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let live = true;
    setLoading(true);
    setError(null);
    api<Resp>(`/api/integrations/printify${value.shopId ? `?shop=${value.shopId}` : ""}`)
      .then((r) => live && setData(r))
      .catch((e) => live && setError((e as Error).message))
      .finally(() => live && setLoading(false));
    return () => { live = false; };
  }, [value.shopId]);

  if (data && !data.connected) return null;
  return (
    <Card>
      <CardHeader
        title="Printify"
        description="MerchFlow creates unpublished Printify products by copying a template product you already set up (blueprint, print provider, colours, sizes, price ladder and any neck label). Nothing reaches Etsy until you confirm publishing in the Launch Center."
        action={loading ? <Loader2 className="size-4 animate-spin text-zinc-400" /> : undefined}
      />
      <div className="grid gap-4 p-5 md:grid-cols-2">
        {error && <p className="rounded-xl bg-red-50 p-3 text-sm text-red-700 md:col-span-2">{error}</p>}
        <Field label="Printify shop" className="md:col-span-2" hint="The Printify shop connected to your Etsy store.">
          <Select value={value.shopId ?? ""} onChange={(e) => onChange({ shopId: e.target.value ? Number(e.target.value) : null, templates: {} })} className="max-w-sm">
            <option value="">Choose a shop…</option>
            {data?.shops.map((s) => <option key={s.id} value={s.id}>{s.title} ({s.sales_channel})</option>)}
          </Select>
        </Field>
        {value.shopId && PRODUCT_TYPES.map((pt) => (
          <Field key={pt.id} label={`${pt.label} template`}>
            <Select
              value={value.templates[pt.id] ?? ""}
              onChange={(e) => {
                const templates = { ...value.templates } as Partial<Record<ProductType, string>>;
                if (e.target.value) templates[pt.id] = e.target.value; else delete templates[pt.id];
                onChange({ ...value, templates });
              }}
            >
              <option value="">Not offered</option>
              {data?.products.map((p) => <option key={p.id} value={p.id}>{p.title.slice(0, 50)} · {p.blueprint} · {p.enabledVariants} variants</option>)}
            </Select>
          </Field>
        ))}
        {value.shopId && data && data.products.length === 0 && !loading && (
          <p className="text-sm text-zinc-500 md:col-span-2">This shop has no products yet. Create one product per type in Printify (choose the blank, colours, sizes and prices), then pick it here as the template.</p>
        )}
      </div>
    </Card>
  );
}
