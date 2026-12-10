"use client";
import { CheckCircle2, Loader2, Rocket, XCircle } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/client-api";
import { productInfo, type Design, type LaunchWorkflow, type Listing, type ProductType } from "@/lib/types";

type Row = { workflow: LaunchWorkflow; design: Design; listing: Listing | null };
type Result = { workflow: LaunchWorkflow; state: "live" | "publishing" | "not_started" | "draft_ready"; did: string[] };
type Progress = { status: "waiting" | "running" | "done" | "error"; message?: string };

const isDropped = (e: unknown) => e instanceof TypeError || /load failed|failed to fetch|networkerror|network connection was lost/i.test((e as Error)?.message ?? "");
const STATE_TEXT = { live: "Live on Etsy", publishing: "Publishing to Etsy", not_started: "Sent; Printify hasn't started (check Printify's Etsy connection)", draft_ready: "Ready in Printify (not published)" } as const;

/** Runs every remaining step for many products after ONE explicit confirmation. */
export function BulkFinish({ rows, templates, onUpdate, onClose }: { rows: Row[]; templates: ProductType[]; onUpdate: (wf: LaunchWorkflow) => void; onClose: (changed: boolean) => void }) {
  const toast = useToast();
  const [publish, setPublish] = useState(true);
  const [agreed, setAgreed] = useState(false);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<Record<string, Progress>>({});
  const changed = useRef(false);

  const ready = rows.filter((r) => templates.includes(r.design.brief.productType) || r.workflow.steps.find((s) => s.key === "etsy_draft")?.ref);
  const noTemplate = rows.filter((r) => !ready.includes(r));
  const missingTypes = [...new Set(noTemplate.map((r) => productInfo(r.design.brief.productType).label))];
  const needListing = ready.filter((r) => !r.listing).length;
  const needReview = ready.filter((r) => r.listing && r.listing.status === "draft").length;
  const finished = Object.values(progress).filter((p) => p.status === "done" || p.status === "error").length;

  // Keep the screen on while it runs (iOS drops requests when it locks).
  useEffect(() => {
    if (!running || !("wakeLock" in navigator)) return;
    let lock: { release: () => Promise<void> } | null = null;
    (navigator as unknown as { wakeLock: { request: (t: "screen") => Promise<{ release: () => Promise<void> }> } }).wakeLock.request("screen").then((l) => (lock = l)).catch(() => undefined);
    return () => { void lock?.release().catch(() => undefined); };
  }, [running]);

  async function runOne(r: Row) {
    setProgress((p) => ({ ...p, [r.workflow.id]: { status: "running" } }));
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await api<Result>("/api/launch/finish", { body: { workflowId: r.workflow.id, publish, confirm: publish ? true : undefined } });
        onUpdate(res.workflow);
        changed.current = true;
        setProgress((p) => ({ ...p, [r.workflow.id]: { status: res.state === "not_started" ? "error" : "done", message: STATE_TEXT[res.state] } }));
        return;
      } catch (e) {
        // Every step is skipped once done, so retrying after a dropped connection is safe.
        if (isDropped(e) && attempt === 0) { await new Promise((ok) => setTimeout(ok, 5000)); continue; }
        setProgress((p) => ({ ...p, [r.workflow.id]: { status: "error", message: isDropped(e) ? "Connection lost. Run it again to continue." : (e as Error).message } }));
        return;
      }
    }
  }

  async function run() {
    setRunning(true);
    setProgress(Object.fromEntries(ready.map((r) => [r.workflow.id, { status: "waiting" as const }])));
    const queue = [...ready];
    await Promise.all(Array.from({ length: Math.min(2, queue.length) }, async () => { while (queue.length) await runOne(queue.shift()!); }));
    setRunning(false);
    setProgress((p) => {
      const errors = Object.values(p).filter((x) => x.status === "error").length;
      toast(errors ? `Finished ${Object.keys(p).length - errors}; ${errors} need attention (see the list).` : publish ? "All sent to Etsy via Printify" : "All ready in Printify", errors ? "error" : "success");
      return p;
    });
  }

  const started = Object.keys(progress).length > 0;
  return (
    <Modal
      open
      wide
      onClose={() => !running && onClose(changed.current)}
      title={publish ? "Finish & publish all" : "Finish all (no publishing)"}
      footer={
        started && !running ? (
          <Button onClick={() => onClose(changed.current)}>Done</Button>
        ) : (
          <>
            <Button variant="ghost" disabled={running} onClick={() => onClose(changed.current)}>Cancel</Button>
            <Button onClick={run} loading={running} disabled={!ready.length || (publish && !agreed)}><Rocket className="size-4" />{publish ? `Publish ${ready.length} to Etsy` : `Finish ${ready.length}`}</Button>
          </>
        )
      }
    >
      <div className="space-y-4 p-5 text-sm">
        {!started ? (
          <>
            <p>For each of the <strong>{ready.length}</strong> unfinished product{ready.length === 1 ? "" : "s"}, MerchFlow will do every step that's left, in order:</p>
            <ol className="list-decimal space-y-1 pl-5 text-zinc-600">
              <li>Approve the design</li>
              <li>Write the listing{needListing ? ` (${needListing} still need one; uses OpenAI)` : ""}</li>
              <li>Mark the listing reviewed{needReview ? ` (${needReview} not yet reviewed by you)` : ""}</li>
              <li>Create the Printify product from your template</li>
              {publish && <li><strong>Publish it to your Etsy shop</strong></li>}
            </ol>
            {noTemplate.length > 0 && <p className="rounded-xl bg-amber-50 p-3 text-xs text-amber-800">{noTemplate.length} will be skipped: no Printify template for {missingTypes.join(", ")}. Add one in Settings → Integrations and run this again.</p>}
            <label className="flex items-start gap-2"><input type="checkbox" className="mt-0.5 accent-brand-600" checked={publish} onChange={(e) => { setPublish(e.target.checked); setAgreed(false); }} /><span>Also publish to Etsy. Leave this off to stop at unpublished Printify products you can check first.</span></label>
            {publish && (
              <label className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-amber-900">
                <input type="checkbox" className="mt-0.5 accent-brand-600" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
                <span>I confirm: publish these <strong>{ready.length}</strong> listings to my Etsy shop now, including listing copy I haven&apos;t read. Etsy charges its listing fee ($0.20) for each one.</span>
              </label>
            )}
            <p className="text-xs text-zinc-500">Takes about 20–60 seconds per product, two at a time. Keep this page open with the screen on. Already-finished steps are skipped, so you can safely run it again.</p>
          </>
        ) : (
          <>
            <p className="text-zinc-600">{running ? <Loader2 className="mr-1 inline size-4 animate-spin" /> : null}{finished} of {Object.keys(progress).length} done</p>
            <ul className="max-h-[50vh] divide-y divide-zinc-100 overflow-y-auto rounded-xl border border-zinc-200">
              {ready.map((r) => {
                const p = progress[r.workflow.id];
                return (
                  <li key={r.workflow.id} className="flex items-center gap-2 px-3 py-2 text-xs">
                    {p?.status === "done" ? <CheckCircle2 className="size-4 shrink-0 text-emerald-600" /> : p?.status === "error" ? <XCircle className="size-4 shrink-0 text-red-500" /> : p?.status === "running" ? <Loader2 className="size-4 shrink-0 animate-spin text-brand-600" /> : <span className="size-4 shrink-0 rounded-full border border-zinc-300" />}
                    <span className="min-w-0 flex-1 truncate">{r.listing?.etsyTitle || r.design.name}</span>
                    <span className={p?.status === "error" ? "max-w-[50%] text-right text-red-600" : "text-zinc-500"}>{p?.message ?? (p?.status === "running" ? "Working…" : "")}</span>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>
    </Modal>
  );
}
