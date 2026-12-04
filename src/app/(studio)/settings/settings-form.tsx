"use client";
import { CheckCircle2, CircleDashed, KeyRound, Plus, Save, Trash2 } from "lucide-react";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { cn } from "@/components/ui/cn";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { PageHeader } from "@/components/ui/page-header";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/client-api";
import { PrintifySettings } from "./printify-settings";
import { DESIGN_STYLES, PRODUCT_TYPES, type AppSettings, type IntegrationStatus } from "@/lib/types";
import { uid } from "@/lib/utils";

const SECTIONS = ["Integrations", "Brand", "Image generation", "Defaults", "Description templates"] as const;

export function SettingsForm({ initial, integrations, backend }: { initial: AppSettings; integrations: IntegrationStatus[]; backend: "local" | "supabase" }) {
  const toast = useToast();
  const [s, setS] = useState(initial);
  const [saved, setSaved] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [section, setSection] = useState<(typeof SECTIONS)[number]>("Integrations");
  const dirty = JSON.stringify(s) !== JSON.stringify(saved);

  async function save() {
    setBusy(true);
    try {
      const r = await api<AppSettings>("/api/settings", { method: "PUT", body: s });
      setS(r);
      setSaved(r);
      toast("Settings saved");
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }
  const toggle = <T extends string>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  return (
    <>
      <PageHeader eyebrow="Configure" title="Settings" description="Preferences are stored per user. API keys live only in server environment variables." actions={<Button onClick={save} loading={busy} disabled={!dirty}><Save className="size-4" />Save settings</Button>} />
      <div className="grid gap-6 lg:grid-cols-[220px_minmax(0,1fr)]">
        <nav className="flex gap-1 overflow-x-auto lg:flex-col">
          {SECTIONS.map((x) => (
            <button key={x} onClick={() => setSection(x)} className={cn("whitespace-nowrap rounded-xl px-3 py-2 text-left text-sm", section === x ? "bg-white font-medium shadow-sm ring-1 ring-zinc-200" : "text-zinc-500 hover:text-zinc-900")}>{x}</button>
          ))}
        </nav>

        <div className="space-y-5">
          {section === "Integrations" && (
            <>
              <Card className="flex items-start gap-3 p-5 text-sm">
                <KeyRound className="mt-0.5 size-5 shrink-0 text-brand-600" />
                <div className="space-y-1 text-zinc-600">
                  <p className="font-medium text-zinc-900">Keys are never entered or shown in the browser.</p>
                  <p>Set them in <code className="rounded bg-zinc-100 px-1">.env.local</code> locally or in your Vercel project&apos;s Environment Variables, then restart/redeploy. This page only reports whether each integration is configured. Data backend: <strong>{backend === "supabase" ? "Supabase" : "local .data/ file"}</strong>.</p>
                </div>
              </Card>
              <div className="grid gap-4 md:grid-cols-2">
                {integrations.map((i) => (
                  <Card key={i.id} className="p-5">
                    <div className="flex items-start justify-between">
                      <h3 className="font-display font-semibold">{i.name}</h3>
                      {i.mode === "live" ? <Badge tone="green" icon={<CheckCircle2 className="size-3" />}>Live</Badge> : i.mode === "mock" ? <Badge tone="amber">Mock mode</Badge> : <Badge icon={<CircleDashed className="size-3" />}>{i.configured ? "Keys found · not wired" : "Not connected"}</Badge>}
                    </div>
                    <p className="mt-2 text-sm text-zinc-500">{i.detail}</p>
                    <div className="mt-3 flex flex-wrap gap-1">{i.envVars.map((v) => <code key={v} className="rounded bg-zinc-100 px-1.5 py-0.5 text-[11px] text-zinc-600">{v}</code>)}</div>
                  </Card>
                ))}
              </div>
              {integrations.find((i) => i.id === "print")?.mode !== "live" && <Card className="p-5">
                <Field label="Print provider">
                  <Select value={s.printProvider} onChange={(e) => setS({ ...s, printProvider: e.target.value as AppSettings["printProvider"] })} className="max-w-xs">
                    <option value="none">None</option><option value="printify">Printify</option><option value="printful">Printful</option><option value="gelato">Gelato</option>
                  </Select>
                </Field>
              </Card>}
              {integrations.find((i) => i.id === "print")?.mode === "live" && (
                <PrintifySettings value={s.printify ?? { shopId: null, templates: {} }} onChange={(printify) => setS({ ...s, printify })} />
              )}
            </>
          )}

          {section === "Brand" && (
            <Card>
              <CardHeader title="Brand information" description="Used by the listing writer for voice and sign-offs." />
              <div className="grid gap-4 p-5 md:grid-cols-2">
                <Field label="Brand name"><Input value={s.brand.name} onChange={(e) => setS({ ...s, brand: { ...s.brand, name: e.target.value } })} /></Field>
                <Field label="Tagline"><Input value={s.brand.tagline} onChange={(e) => setS({ ...s, brand: { ...s.brand, tagline: e.target.value } })} /></Field>
                <Field label="Brand voice" className="md:col-span-2"><Input value={s.brand.voice} onChange={(e) => setS({ ...s, brand: { ...s.brand, voice: e.target.value } })} placeholder="e.g. warm, witty, never cheesy" /></Field>
                <Field label="Website"><Input value={s.brand.website} onChange={(e) => setS({ ...s, brand: { ...s.brand, website: e.target.value } })} placeholder="https://" /></Field>
                <Field label="Support email"><Input type="email" value={s.brand.supportEmail} onChange={(e) => setS({ ...s, brand: { ...s.brand, supportEmail: e.target.value } })} /></Field>
              </div>
            </Card>
          )}

          {section === "Image generation" && (
            <Card>
              <CardHeader title="Image generation preferences" />
              <div className="grid gap-4 p-5 md:grid-cols-2">
                <Field label="Default variations per generation">
                  <Select value={s.image.variations} onChange={(e) => setS({ ...s, image: { ...s.image, variations: Number(e.target.value) } })}>{[1, 2, 3, 4, 6].map((n) => <option key={n}>{n}</option>)}</Select>
                </Field>
                <Field label="Quality" hint="Higher quality costs more per image.">
                  <Select value={s.image.quality} onChange={(e) => setS({ ...s, image: { ...s.image, quality: e.target.value as AppSettings["image"]["quality"] } })}><option value="low">Low (drafts)</option><option value="medium">Medium</option><option value="high">High</option></Select>
                </Field>
                <Field label="Output size" hint="Portrait 1024×1536 suits apparel. Upscale to 4500×5400 for print.">
                  <Select value={s.image.size} onChange={(e) => setS({ ...s, image: { ...s.image, size: e.target.value as AppSettings["image"]["size"] } })}><option value="1024x1536">1024×1536 (portrait)</option><option value="1024x1024">1024×1024 (square)</option><option value="1536x1024">1536×1024 (landscape)</option></Select>
                </Field>
                <label className="flex items-center gap-2 self-end pb-2 text-sm"><input type="checkbox" className="accent-brand-600" checked={s.image.transparent} onChange={(e) => setS({ ...s, image: { ...s.image, transparent: e.target.checked } })} />Transparent background when supported</label>
              </div>
            </Card>
          )}

          {section === "Defaults" && (
            <>
              <Card>
                <CardHeader title="Default design styles" description="The first one is preselected in Design Studio." />
                <div className="flex flex-wrap gap-2 p-5">
                  {DESIGN_STYLES.map((d) => <button key={d.id} onClick={() => setS({ ...s, defaultStyles: toggle(s.defaultStyles, d.id) })} className={cn("rounded-lg border px-3 py-1.5 text-xs font-medium", s.defaultStyles.includes(d.id) ? "border-brand-500 bg-brand-50 text-brand-700" : "border-zinc-200 text-zinc-600")}>{d.label}</button>)}
                </div>
              </Card>
              <Card>
                <CardHeader title="Default apparel products" description="Used for new designs and suggested pricing." />
                <div className="flex flex-wrap gap-2 p-5">
                  {PRODUCT_TYPES.map((d) => <button key={d.id} onClick={() => setS({ ...s, defaultProducts: toggle(s.defaultProducts, d.id) })} className={cn("rounded-lg border px-3 py-1.5 text-xs font-medium", s.defaultProducts.includes(d.id) ? "border-brand-500 bg-brand-50 text-brand-700" : "border-zinc-200 text-zinc-600")}>{d.label}</button>)}
                </div>
              </Card>
            </>
          )}

          {section === "Description templates" && (
            <Card>
              <CardHeader title="Description templates" description="Guide the listing writer per niche or product category." action={<Button size="sm" variant="secondary" onClick={() => setS({ ...s, templates: [...s.templates, { id: uid("tpl"), name: "New template", category: "", tone: "", structure: "", builtIn: false }] })}><Plus className="size-4" />Add template</Button>} />
              <div className="space-y-4 p-5">
                {s.templates.map((t, i) => {
                  const upd = (patch: Partial<typeof t>) => setS({ ...s, templates: s.templates.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
                  return (
                    <div key={t.id} className="rounded-xl border border-zinc-200 p-4">
                      <div className="mb-3 flex items-center justify-between gap-2">
                        <label className="flex items-center gap-2 text-xs text-zinc-600"><input type="radio" name="defaultTpl" className="accent-brand-600" checked={s.defaultTemplateId === t.id} onChange={() => setS({ ...s, defaultTemplateId: t.id })} />Default</label>
                        <div className="flex items-center gap-2">{t.builtIn && <Badge>Built-in</Badge>}<button disabled={s.templates.length <= 1} onClick={() => setS({ ...s, templates: s.templates.filter((x) => x.id !== t.id), defaultTemplateId: s.defaultTemplateId === t.id ? s.templates.find((x) => x.id !== t.id)!.id : s.defaultTemplateId })} className="rounded p-1 text-zinc-400 hover:text-red-600 disabled:opacity-30" aria-label="Delete template"><Trash2 className="size-4" /></button></div>
                      </div>
                      <div className="grid gap-3 md:grid-cols-3">
                        <Field label="Name"><Input value={t.name} onChange={(e) => upd({ name: e.target.value })} /></Field>
                        <Field label="Niche / category"><Input value={t.category} onChange={(e) => upd({ category: e.target.value })} /></Field>
                        <Field label="Tone"><Input value={t.tone} onChange={(e) => upd({ tone: e.target.value })} /></Field>
                        <Field label="Structure" className="md:col-span-3"><Textarea rows={2} value={t.structure} onChange={(e) => upd({ structure: e.target.value })} /></Field>
                      </div>
                    </div>
                  );
                })}
              </div>
            </Card>
          )}
        </div>
      </div>
      {dirty && <div className="fixed bottom-4 left-1/2 z-40 flex -translate-x-1/2 items-center gap-3 rounded-2xl bg-ink px-4 py-2.5 text-sm text-white shadow-xl lg:left-[calc(50%+8rem)]">Unsaved changes<Button size="sm" onClick={save} loading={busy}>Save</Button></div>}
    </>
  );
}
