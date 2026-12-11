"use client";
import { CheckCircle2, Circle, ExternalLink, Lock, Rocket, RotateCcw, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { BulkFinish } from "./bulk-finish";
import { Artwork } from "@/components/ui/artwork";
import { Badge } from "@/components/ui/badge";
import { Button, buttonClass } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "@/components/ui/cn";
import { EmptyState } from "@/components/ui/empty-state";
import { Modal } from "@/components/ui/modal";
import { PageHeader } from "@/components/ui/page-header";
import { useToast } from "@/components/ui/toast";
import { StatusBadge } from "@/components/status-badge";
import { api } from "@/lib/client-api";
import { Field, Select } from "@/components/ui/field";
import { PRODUCT_TYPES, WORKFLOW_STEPS, type Design, type LaunchWorkflow, type Listing, type ProductType, type WorkflowStepKey } from "@/lib/types";
import { formatDate, labelFor } from "@/lib/utils";

type Row = { workflow: LaunchWorkflow; design: Design; listing: Listing | null };

const STEP_LINK: Partial<Record<WorkflowStepKey, (r: Row) => string>> = {
  design_approved: (r) => `/designs/${r.design.id}`,
  artwork_exported: (r) => `/api/designs/${r.design.id}/download`,
  mockups_created: (r) => `/mockups?design=${r.design.id}`,
  listing_generated: (r) => `/listings?design=${r.design.id}`,
  listing_reviewed: (r) => `/listings?design=${r.design.id}`,
};

type PrintifyInfo = { ready: boolean; productTypes: ProductType[] } | null;

export function LaunchCenter({ rows: initial, shopifyConfigured, printify }: { rows: Row[]; shopifyConfigured: boolean; printify: PrintifyInfo }) {
  const toast = useToast();
  const [rows, setRows] = useState(initial);
  const [filter, setFilter] = useState<"all" | "in-progress" | "published">("all");
  const [publishFor, setPublishFor] = useState<Row | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [printifyFor, setPrintifyFor] = useState<Row | null>(null);
  const [productType, setProductType] = useState<ProductType | "">("");
  const [busy, setBusy] = useState(false);
  const [useListingPrice, setUseListingPrice] = useState(false);
  const [checking, setChecking] = useState<string | null>(null);
  const [bulk, setBulk] = useState(false);
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<ProductType | "">("");
  const [dayFilter, setDayFilter] = useState("");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [removing, setRemoving] = useState(false);
  const router = useRouter();
  useEffect(() => setRows(initial), [initial]);

  const printifyRef = (r: Row) => r.workflow.steps.find((s) => s.key === "etsy_draft")?.ref ?? null;
  const replaceWorkflow = (wf: LaunchWorkflow) => setRows((rs) => rs.map((r) => (r.workflow.id === wf.id ? { ...r, workflow: wf } : r)));
  // Shopify sync isn't built: its draft step is optional unless Shopify credentials are configured.
  const requiredSteps = (r: Row) => r.workflow.steps.filter((s) => s.key !== "published" && (shopifyConfigured || s.key !== "shopify_draft"));

  function openPrintify(row: Row) {
    const offered = printify?.productTypes ?? [];
    const fromListing = row.listing?.pricing.map((p) => p.productType).find((t) => offered.includes(t));
    setProductType(fromListing ?? offered[0] ?? "");
    setUseListingPrice(false);
    setPrintifyFor(row);
  }

  async function sendToPrintify() {
    if (!printifyFor || !productType) return;
    setBusy(true);
    try {
      const wf = await api<LaunchWorkflow>("/api/integrations/printify/products", { body: { workflowId: printifyFor.workflow.id, productType, useListingPrice } });
      replaceWorkflow(wf);
      setPrintifyFor(null);
      toast("Unpublished Printify product created");
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }

  type PublishResult = { workflow: LaunchWorkflow; state: "live" | "publishing" | "not_started" };
  const STATE_MESSAGE = {
    live: "It's live on Etsy",
    publishing: "Printify is publishing it to Etsy now. Check again in a minute or two.",
    not_started: "Printify accepted the request but hasn't started sending it to Etsy. Open Printify: your Etsy store connection may need reconnecting (My stores), then use Publish there.",
  } as const;

  async function publishViaPrintify(row: Row) {
    setBusy(true);
    try {
      const r = await api<PublishResult>("/api/integrations/printify/publish", { body: { workflowId: row.workflow.id, confirm: true } });
      replaceWorkflow(r.workflow);
      setPublishFor(null);
      toast(STATE_MESSAGE[r.state], r.state === "not_started" ? "error" : undefined);
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }

  async function checkEtsy(row: Row) {
    setChecking(row.workflow.id);
    try {
      const r = await api<PublishResult>("/api/integrations/printify/publish", { body: { workflowId: row.workflow.id, check: true } });
      replaceWorkflow(r.workflow);
      toast(STATE_MESSAGE[r.state], r.state === "not_started" ? "error" : undefined);
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setChecking(null);
    }
  }

  async function act(row: Row, step: WorkflowStepKey, action: "approve" | "reset", confirm?: boolean) {
    try {
      const wf = await api<LaunchWorkflow>(`/api/workflows/${row.workflow.id}`, { method: "PATCH", body: { step, action, confirm } });
      setRows((rs) => rs.map((r) => (r.workflow.id === wf.id ? { ...r, workflow: wf, design: step === "design_approved" && action === "approve" ? { ...r.design, status: "approved" } : r.design } : r)));
      toast(action === "approve" ? "Step approved" : "Step reopened");
    } catch (e) {
      toast((e as Error).message, "error");
    }
  }

  const isPublished = (r: Row) => r.workflow.steps.find((s) => s.key === "published")?.status === "complete";
  /** On Etsy or on its way there: can't be removed from here. */
  const isLocked = (r: Row) => { const ref = printifyRef(r); return isPublished(r) || !!ref?.etsyUrl || !!ref?.publishedAt || !!ref?.publishRequestedAt; };
  const typeOf = (r: Row) => printifyRef(r)?.productType ?? r.design.brief.productType;
  const dayOf = (r: Row) => r.workflow.createdAt.slice(0, 10);
  const term = search.trim().toLowerCase();
  const visible = rows.filter((r) =>
    (filter === "all" || (filter === "published" ? isPublished(r) : !isPublished(r))) &&
    (!typeFilter || typeOf(r) === typeFilter) &&
    (!dayFilter || dayOf(r) === dayFilter) &&
    (!term || `${r.design.name} ${r.listing?.etsyTitle ?? ""}`.toLowerCase().includes(term)));
  const types = [...new Set(rows.map(typeOf))];
  const days = [...new Set(rows.map(dayOf))].sort().reverse();
  const selectable = visible.filter((r) => !isLocked(r));
  const pickedRows = rows.filter((r) => picked.has(r.workflow.id));
  const allPicked = selectable.length > 0 && selectable.every((r) => picked.has(r.workflow.id));
  const toggle = (id: string) => setPicked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const finishRows = (pickedRows.length ? pickedRows : visible).filter((r) => !isPublished(r));

  return (
    <>
      <PageHeader eyebrow="Launch" title="Product Launch Center" description="Approve steps one by one, or use “Finish & publish all” to do every remaining step for all products after one confirmation. Nothing is published without your confirmation." />
      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex gap-1 rounded-xl bg-zinc-100 p-1 text-sm sm:w-fit">
          {(["all", "in-progress", "published"] as const).map((f) => (
            <button key={f} onClick={() => setFilter(f)} className={cn("flex-1 rounded-lg px-3 py-1.5 capitalize sm:flex-none", filter === f ? "bg-white font-medium shadow-sm" : "text-zinc-500")}>{f.replace("-", " ")} <span className="text-zinc-400">{f === "all" ? rows.length : rows.filter((r) => (f === "published" ? isPublished(r) : !isPublished(r))).length}</span></button>
          ))}
        </div>
        {printify?.ready && finishRows.length > 0 && (
          <Button onClick={() => setBulk(true)}><Rocket className="size-4" />Finish &amp; publish {pickedRows.length ? "selected" : visible.length === rows.length ? "all" : "shown"} ({finishRows.length})</Button>
        )}
      </div>
      <Card className="mb-4 flex flex-col gap-3 p-3 sm:flex-row sm:flex-wrap sm:items-center">
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name or title" aria-label="Search" className="h-9 w-full rounded-xl border border-zinc-200 bg-white px-3 text-sm sm:w-56" />
        <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value as ProductType | "")} aria-label="Product" className="h-9 rounded-xl border border-zinc-200 bg-white px-2 text-sm">
          <option value="">All products</option>
          {types.map((t) => <option key={t} value={t}>{labelFor(PRODUCT_TYPES, t)} ({rows.filter((r) => typeOf(r) === t).length})</option>)}
        </select>
        <select value={dayFilter} onChange={(e) => setDayFilter(e.target.value)} aria-label="Started" className="h-9 rounded-xl border border-zinc-200 bg-white px-2 text-sm">
          <option value="">Any date</option>
          {days.map((d) => <option key={d} value={d}>Started {formatDate(d + "T12:00:00Z", { month: "short", day: "numeric" })} ({rows.filter((r) => dayOf(r) === d).length})</option>)}
        </select>
        <label className="flex items-center gap-2 text-sm text-zinc-600"><input type="checkbox" className="accent-brand-600" checked={allPicked} disabled={!selectable.length} onChange={() => setPicked((s) => { const n = new Set(s); for (const r of selectable) { if (allPicked) n.delete(r.workflow.id); else n.add(r.workflow.id); } return n; })} />Select all shown ({selectable.length})</label>
        <div className="flex flex-1 flex-wrap items-center justify-end gap-2">
          {picked.size > 0 && <span className="text-xs text-zinc-500">{picked.size} selected · <button className="text-brand-600" onClick={() => setPicked(new Set())}>Clear</button></span>}
          <Button size="sm" variant="secondary" disabled={!picked.size} onClick={() => setRemoving(true)}><Trash2 className="size-4" />Remove from Launch{picked.size ? ` (${picked.size})` : ""}</Button>
        </div>
      </Card>
      {removing && <RemoveModal rows={pickedRows} onClose={() => setRemoving(false)} onDone={(ids) => { setRows((rs) => rs.filter((r) => !ids.includes(r.workflow.id))); setPicked(new Set()); setRemoving(false); router.refresh(); }} />}
      {bulk && (
        <BulkFinish
          rows={finishRows}
          templates={printify?.productTypes ?? []}
          onUpdate={replaceWorkflow}
          onClose={(changed) => { setBulk(false); if (changed) router.refresh(); }}
        />
      )}
      {visible.length === 0 ? (
        <EmptyState icon={<Rocket className="size-5" />} title="Nothing here yet" description="Saving a design starts its launch workflow." action={<Link href="/designs" className={buttonClass("primary")}>Go to My Designs</Link>} />
      ) : (
        <div className="space-y-4">
          {visible.map((row) => {
            const done = row.workflow.steps.filter((s) => s.status === "complete").length;
            return (
              <Card key={row.workflow.id} className="overflow-hidden">
                <div className="flex flex-col gap-4 border-b border-zinc-100 p-4 sm:flex-row sm:items-center">
                  <input type="checkbox" aria-label={`Select ${row.design.name}`} className="size-4 shrink-0 accent-brand-600 disabled:opacity-30" disabled={isLocked(row)} title={isLocked(row) ? "Published or publishing: can't be removed here" : undefined} checked={picked.has(row.workflow.id)} onChange={() => toggle(row.workflow.id)} />
                  <Artwork src={row.design.imageUrl} alt={row.design.name} className="size-16 shrink-0 rounded-xl" />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2"><Link href={`/designs/${row.design.id}`} className="font-display font-semibold hover:text-brand-700">{row.design.name}</Link><StatusBadge status={row.design.status} />{row.listing && <StatusBadge status={row.listing.status} />}</div>
                    <p className="text-xs text-zinc-500">{labelFor(PRODUCT_TYPES, typeOf(row))} · Started {formatDate(row.workflow.createdAt)} · {done}/{WORKFLOW_STEPS.length} steps complete</p>
                    <div className="mt-2 h-1.5 max-w-sm rounded-full bg-zinc-100"><div className="h-full rounded-full bg-gradient-to-r from-brand-500 to-fuchsia-500" style={{ width: `${(done / WORKFLOW_STEPS.length) * 100}%` }} /></div>
                  </div>
                  {isPublished(row) && <Badge tone="green" icon={<CheckCircle2 className="size-3" />}>Published</Badge>}
                </div>
                <ol className="grid divide-y divide-zinc-100 md:grid-cols-3 md:divide-y-0 xl:grid-cols-9">
                  {WORKFLOW_STEPS.map((def, i) => {
                    const st = row.workflow.steps.find((s) => s.key === def.key)!;
                    const complete = st.status === "complete";
                    const channel = def.key === "shopify_draft" ? shopifyConfigured : def.key === "etsy_draft" ? !!printify : null;
                    const ref = def.key === "etsy_draft" ? st.ref : null;
                    const link = STEP_LINK[def.key]?.(row);
                    return (
                      <li key={def.key} className={cn("flex flex-col gap-2 p-3 xl:border-l xl:border-zinc-100 xl:first:border-l-0", complete && "bg-emerald-50/40")}>
                        <div className="flex items-center gap-2">
                          {complete ? <CheckCircle2 className="size-4 shrink-0 text-emerald-600" /> : <Circle className="size-4 shrink-0 text-zinc-300" />}
                          <span className="text-[10px] font-semibold text-zinc-400">{i + 1}</span>
                        </div>
                        <span className="text-xs font-medium leading-tight">{def.label}</span>
                        {complete && st.approvedAt && <span className="text-[10px] text-zinc-400">{formatDate(st.approvedAt, { month: "short", day: "numeric" })}</span>}
                        {def.key === "shopify_draft" && !complete && !shopifyConfigured && <span className="text-[10px] text-zinc-400">Optional · Shopify not connected</span>}
                        {def.key === "etsy_draft" && !complete && !printify && <span className="flex items-center gap-1 text-[10px] text-amber-700"><Lock className="size-3" />Printify not connected</span>}
                        {def.key === "etsy_draft" && !complete && printify && !printify.ready && <Link href="/settings" className="text-[10px] text-amber-700 underline">Choose Printify shop</Link>}
                        {ref && (
                          <span className="text-[10px] leading-tight text-zinc-500">
                            {ref.previewUrl && <img src={ref.previewUrl} alt="" className="mb-1 size-10 rounded border border-zinc-100 object-cover" />}
                            Printify · {labelFor(PRODUCT_TYPES, ref.productType)}
                            {ref.etsyUrl ? (
                              <a href={ref.etsyUrl} target="_blank" rel="noreferrer" className="block font-medium text-emerald-700 underline">Live on Etsy</a>
                            ) : ref.publishRequestedAt ? (
                              <span className="block text-amber-700">Publish requested · not on Etsy yet</span>
                            ) : (
                              <span className="block">Unpublished</span>
                            )}
                            {!ref.etsyUrl && ref.publishRequestedAt && (
                              <button onClick={() => checkEtsy(row)} disabled={checking === row.workflow.id} className="mt-1 block text-brand-600 underline disabled:opacity-50">{checking === row.workflow.id ? "Checking…" : "Check Etsy status"}</button>
                            )}
                          </span>
                        )}
                        <div className="mt-auto flex flex-wrap gap-1">
                          {!complete && def.key !== "design_created" && (
                            def.key === "published" ? (
                              <Button size="sm" variant="dark" className="h-7 px-2 text-[11px]" onClick={() => { setPublishFor(row); setConfirmed(false); }}>Review</Button>
                            ) : def.key === "etsy_draft" && printify?.ready ? (
                              <Button size="sm" variant="dark" className="h-7 px-2 text-[11px]" onClick={() => openPrintify(row)}>Send to Printify</Button>
                            ) : (
                              <Button size="sm" variant="secondary" className="h-7 px-2 text-[11px]" onClick={() => act(row, def.key, "approve")} title={channel !== null ? "Confirm you created this draft manually" : undefined}>
                                {channel !== null ? "Mark done" : "Approve"}
                              </Button>
                            )
                          )}
                          {complete && def.key !== "design_created" && (
                            <button onClick={() => act(row, def.key, "reset")} className="rounded p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700" title={ref ? "Reopen step (the Printify product is kept — delete it in Printify if you don't want it)" : "Reopen step"} aria-label="Reopen step"><RotateCcw className="size-3.5" /></button>
                          )}
                          {ref && <a href="https://printify.com/app/stores" target="_blank" rel="noreferrer" className="rounded p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700" title="Open Printify" aria-label="Open Printify"><ExternalLink className="size-3.5" /></a>}
                          {link && <a href={link} className="rounded p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700" title="Open" aria-label="Open"><ExternalLink className="size-3.5" /></a>}
                        </div>
                      </li>
                    );
                  })}
                </ol>
              </Card>
            );
          })}
        </div>
      )}

      <Modal open={!!publishFor} onClose={() => setPublishFor(null)} title="Confirm publication" footer={publishFor && (
        <>
          <Button variant="ghost" onClick={() => setPublishFor(null)}>Cancel</Button>
          {printifyRef(publishFor) && !printifyRef(publishFor)!.etsyUrl ? (
            <>
              <Button variant="secondary" disabled={!confirmed || busy} onClick={async () => { await act(publishFor, "published", "approve", true); setPublishFor(null); }}>I published it myself</Button>
              <Button disabled={!confirmed || requiredSteps(publishFor).some((s) => s.status !== "complete")} loading={busy} onClick={() => publishViaPrintify(publishFor)}>Publish to Etsy via Printify</Button>
            </>
          ) : (
            <Button disabled={!confirmed} onClick={async () => { await act(publishFor, "published", "approve", true); setPublishFor(null); }}>Mark as published</Button>
          )}
        </>
      )}>
        {publishFor && (
          <div className="space-y-4 p-5 text-sm">
            {printifyRef(publishFor) && !printifyRef(publishFor)!.etsyUrl ? (
              <p className="text-zinc-600"><strong>Publish to Etsy via Printify</strong> tells Printify to push <strong>{publishFor.design.name}</strong> to your Etsy shop with the title, description, tags, prices and mockups on the Printify product. Check it in Printify first. Whether it goes live or lands as an Etsy draft depends on your Printify store&apos;s publishing settings.</p>
            ) : (
              <p className="text-zinc-600">MerchFlow won&apos;t push anything to a store from here. Use this to record that <strong>you</strong> published <strong>{publishFor.design.name}</strong>.</p>
            )}
            <ul className="space-y-1.5">
              {requiredSteps(publishFor).map((s) => (
                <li key={s.key} className="flex items-center gap-2">{s.status === "complete" ? <CheckCircle2 className="size-4 text-emerald-600" /> : <Circle className="size-4 text-red-400" />}{WORKFLOW_STEPS.find((d) => d.key === s.key)?.label}</li>
              ))}
            </ul>
            <label className="flex items-start gap-2 rounded-xl bg-zinc-50 p-3">
              <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} className="mt-0.5 accent-brand-600" />
              <span>I reviewed the artwork, listing copy, mockups and pricing, and I approve publishing this product.</span>
            </label>
          </div>
        )}
      </Modal>

      <Modal open={!!printifyFor} onClose={() => setPrintifyFor(null)} title="Create Printify product" footer={printifyFor && (
        <>
          <Button variant="ghost" onClick={() => setPrintifyFor(null)}>Cancel</Button>
          <Button disabled={!productType} loading={busy} onClick={sendToPrintify}>Create unpublished product</Button>
        </>
      )}>
        {printifyFor && (
          <div className="space-y-4 p-5 text-sm">
            <p className="text-zinc-600">Uploads the artwork for <strong>{printifyFor.design.name}</strong> and creates an <strong>unpublished</strong> product in your Printify shop. It copies your template&apos;s blank, colours, sizes, prices and neck label (not its artwork), and uses the reviewed listing&apos;s title, description and tags. Nothing appears on Etsy yet.</p>
            {printify && printify.productTypes.length ? (
              <Field label="Product type">
                <Select value={productType} onChange={(e) => setProductType(e.target.value as ProductType)}>
                  {printify.productTypes.map((t) => <option key={t} value={t}>{labelFor(PRODUCT_TYPES, t)}</option>)}
                </Select>
              </Field>
            ) : (
              <p className="rounded-xl bg-amber-50 p-3 text-amber-800">No template products chosen yet. Pick them in <Link href="/settings" className="underline">Settings → Integrations</Link>.</p>
            )}
            {(() => {
              const suggested = printifyFor.listing?.pricing.find((p) => p.productType === productType)?.price;
              return suggested ? (
                <label className="flex items-start gap-2 rounded-xl bg-zinc-50 p-3">
                  <input type="checkbox" checked={useListingPrice} onChange={(e) => setUseListingPrice(e.target.checked)} className="mt-0.5 accent-brand-600" />
                  <span>Use the listing&apos;s suggested price (<strong>${suggested.toFixed(2)}</strong> for the smallest size, larger sizes keep the template&apos;s step-ups) instead of the template&apos;s prices. Never goes below Printify&apos;s production cost.</span>
                </label>
              ) : null;
            })()}
          </div>
        )}
      </Modal>
    </>
  );
}

function RemoveModal({ rows, onClose, onDone }: { rows: Row[]; onClose: () => void; onDone: (removedIds: string[]) => void }) {
  const toast = useToast();
  const [deletePrintify, setDeletePrintify] = useState(true);
  const [running, setRunning] = useState(false);
  const withPrintify = rows.filter((r) => r.workflow.steps.find((s) => s.key === "etsy_draft")?.ref).length;
  async function run() {
    setRunning(true);
    const ids = rows.map((r) => r.workflow.id);
    let removed = 0, skipped = 0, deleted = 0;
    const errors: string[] = [];
    try {
      for (let i = 0; i < ids.length; i += 20) {
        const r = await api<{ removed: number; skipped: number; printifyDeleted: number; errors: string[] }>("/api/workflows/remove", { body: { ids: ids.slice(i, i + 20), deletePrintify, confirm: true } });
        removed += r.removed; skipped += r.skipped; deleted += r.printifyDeleted; errors.push(...r.errors);
      }
    } catch (e) {
      errors.push((e as Error).message);
    }
    setRunning(false);
    toast(`Removed ${removed} from Launch${deleted ? ` and deleted ${deleted} unpublished Printify product${deleted === 1 ? "" : "s"}` : ""}.${skipped ? ` ${skipped} skipped (on Etsy or publishing).` : ""}${errors.length ? ` ${errors.length} failed: ${errors[0]}` : ""}`, errors.length ? "error" : "success");
    onDone(ids);
  }
  return (
    <Modal open onClose={() => { if (!running) onClose(); }} title={`Remove ${rows.length} from Launch`} footer={<><Button variant="ghost" disabled={running} onClick={onClose}>Cancel</Button><Button variant="danger" loading={running} onClick={run}><Trash2 className="size-4" />Remove {rows.length}</Button></>}>
      <div className="space-y-3 p-5 text-sm">
        <p className="text-zinc-600">These products leave the Launch Center, so &quot;Finish &amp; publish&quot; won&apos;t touch them. Their designs and listing copy stay in My Designs and the Listing Builder, so you can bring any back later (e.g. Batch Builder → Add existing designs). Nothing on Etsy is changed.</p>
        {withPrintify > 0 && (
          <label className="flex items-start gap-2 rounded-xl bg-zinc-50 p-3">
            <input type="checkbox" className="mt-0.5 accent-brand-600" checked={deletePrintify} onChange={(e) => setDeletePrintify(e.target.checked)} />
            <span>Also delete their <strong>{withPrintify} unpublished Printify product{withPrintify === 1 ? "" : "s"}</strong> so they don&apos;t clutter Printify. Products already on Etsy are never deleted.</span>
          </label>
        )}
      </div>
    </Modal>
  );
}
