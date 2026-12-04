"use client";
import { CheckCircle2, Circle, ExternalLink, Lock, Rocket, RotateCcw } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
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
import { WORKFLOW_STEPS, type Design, type LaunchWorkflow, type Listing, type WorkflowStepKey } from "@/lib/types";
import { formatDate } from "@/lib/utils";

type Row = { workflow: LaunchWorkflow; design: Design; listing: Listing | null };

const STEP_LINK: Partial<Record<WorkflowStepKey, (r: Row) => string>> = {
  design_approved: (r) => `/designs/${r.design.id}`,
  artwork_exported: (r) => `/api/designs/${r.design.id}/download`,
  mockups_created: (r) => `/mockups?design=${r.design.id}`,
  listing_generated: (r) => `/listings?design=${r.design.id}`,
  listing_reviewed: (r) => `/listings?design=${r.design.id}`,
};

export function LaunchCenter({ rows: initial, shopifyConfigured, etsyConfigured }: { rows: Row[]; shopifyConfigured: boolean; etsyConfigured: boolean }) {
  const toast = useToast();
  const [rows, setRows] = useState(initial);
  const [filter, setFilter] = useState<"all" | "in-progress" | "published">("all");
  const [publishFor, setPublishFor] = useState<Row | null>(null);
  const [confirmed, setConfirmed] = useState(false);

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
  const visible = rows.filter((r) => filter === "all" || (filter === "published" ? isPublished(r) : !isPublished(r)));

  return (
    <>
      <PageHeader eyebrow="Launch" title="Product Launch Center" description="Review and approve each step. Nothing is published automatically — every step needs your sign-off." />
      <div className="mb-5 flex gap-1 rounded-xl bg-zinc-100 p-1 text-sm sm:w-fit">
        {(["all", "in-progress", "published"] as const).map((f) => (
          <button key={f} onClick={() => setFilter(f)} className={cn("flex-1 rounded-lg px-3 py-1.5 capitalize sm:flex-none", filter === f ? "bg-white font-medium shadow-sm" : "text-zinc-500")}>{f.replace("-", " ")}</button>
        ))}
      </div>
      {visible.length === 0 ? (
        <EmptyState icon={<Rocket className="size-5" />} title="Nothing here yet" description="Saving a design starts its launch workflow." action={<Link href="/designs" className={buttonClass("primary")}>Go to My Designs</Link>} />
      ) : (
        <div className="space-y-4">
          {visible.map((row) => {
            const done = row.workflow.steps.filter((s) => s.status === "complete").length;
            return (
              <Card key={row.workflow.id} className="overflow-hidden">
                <div className="flex flex-col gap-4 border-b border-zinc-100 p-4 sm:flex-row sm:items-center">
                  <Artwork src={row.design.imageUrl} alt={row.design.name} className="size-16 shrink-0 rounded-xl" />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2"><Link href={`/designs/${row.design.id}`} className="font-display font-semibold hover:text-brand-700">{row.design.name}</Link><StatusBadge status={row.design.status} />{row.listing && <StatusBadge status={row.listing.status} />}</div>
                    <p className="text-xs text-zinc-500">Started {formatDate(row.workflow.createdAt)} · {done}/{WORKFLOW_STEPS.length} steps complete</p>
                    <div className="mt-2 h-1.5 max-w-sm rounded-full bg-zinc-100"><div className="h-full rounded-full bg-gradient-to-r from-brand-500 to-fuchsia-500" style={{ width: `${(done / WORKFLOW_STEPS.length) * 100}%` }} /></div>
                  </div>
                  {isPublished(row) && <Badge tone="green" icon={<CheckCircle2 className="size-3" />}>Published</Badge>}
                </div>
                <ol className="grid divide-y divide-zinc-100 md:grid-cols-3 md:divide-y-0 xl:grid-cols-9">
                  {WORKFLOW_STEPS.map((def, i) => {
                    const st = row.workflow.steps.find((s) => s.key === def.key)!;
                    const complete = st.status === "complete";
                    const channel = def.key === "shopify_draft" ? shopifyConfigured : def.key === "etsy_draft" ? etsyConfigured : null;
                    const link = STEP_LINK[def.key]?.(row);
                    return (
                      <li key={def.key} className={cn("flex flex-col gap-2 p-3 xl:border-l xl:border-zinc-100 xl:first:border-l-0", complete && "bg-emerald-50/40")}>
                        <div className="flex items-center gap-2">
                          {complete ? <CheckCircle2 className="size-4 shrink-0 text-emerald-600" /> : <Circle className="size-4 shrink-0 text-zinc-300" />}
                          <span className="text-[10px] font-semibold text-zinc-400">{i + 1}</span>
                        </div>
                        <span className="text-xs font-medium leading-tight">{def.label}</span>
                        {complete && st.approvedAt && <span className="text-[10px] text-zinc-400">{formatDate(st.approvedAt, { month: "short", day: "numeric" })}</span>}
                        {channel !== null && !complete && <span className="flex items-center gap-1 text-[10px] text-amber-700"><Lock className="size-3" />{channel ? "API sync not built yet" : "Not connected"}</span>}
                        <div className="mt-auto flex flex-wrap gap-1">
                          {!complete && def.key !== "design_created" && (
                            def.key === "published" ? (
                              <Button size="sm" variant="dark" className="h-7 px-2 text-[11px]" onClick={() => { setPublishFor(row); setConfirmed(false); }}>Review</Button>
                            ) : (
                              <Button size="sm" variant="secondary" className="h-7 px-2 text-[11px]" onClick={() => act(row, def.key, "approve")} title={channel !== null ? "Confirm you created this draft manually" : undefined}>
                                {channel !== null ? "Mark done" : "Approve"}
                              </Button>
                            )
                          )}
                          {complete && def.key !== "design_created" && (
                            <button onClick={() => act(row, def.key, "reset")} className="rounded p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700" title="Reopen step" aria-label="Reopen step"><RotateCcw className="size-3.5" /></button>
                          )}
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
          <Button disabled={!confirmed} onClick={async () => { await act(publishFor, "published", "approve", true); setPublishFor(null); }}>Mark as published</Button>
        </>
      )}>
        {publishFor && (
          <div className="space-y-4 p-5 text-sm">
            <p className="text-zinc-600">Store publishing isn&apos;t connected yet, so MerchFlow won&apos;t push anything to Shopify or Etsy. Use this to record that <strong>you</strong> published <strong>{publishFor.design.name}</strong>.</p>
            <ul className="space-y-1.5">
              {publishFor.workflow.steps.filter((s) => s.key !== "published").map((s) => (
                <li key={s.key} className="flex items-center gap-2">{s.status === "complete" ? <CheckCircle2 className="size-4 text-emerald-600" /> : <Circle className="size-4 text-red-400" />}{WORKFLOW_STEPS.find((d) => d.key === s.key)?.label}</li>
              ))}
            </ul>
            <label className="flex items-start gap-2 rounded-xl bg-zinc-50 p-3">
              <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} className="mt-0.5 accent-brand-600" />
              <span>I reviewed the artwork, listing copy and pricing, and I approve this product as published.</span>
            </label>
          </div>
        )}
      </Modal>
    </>
  );
}
