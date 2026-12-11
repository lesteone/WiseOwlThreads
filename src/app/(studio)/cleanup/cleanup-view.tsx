"use client";
import { CheckCircle2, Eraser, Loader2, RefreshCw, ShieldCheck } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Artwork } from "@/components/ui/artwork";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { cn } from "@/components/ui/cn";
import { Modal } from "@/components/ui/modal";
import { PageHeader } from "@/components/ui/page-header";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/client-api";
import type { CleanupGroup, CleanupItem, CleanupScan } from "@/lib/services/cleanup";
import { PRODUCT_TYPES } from "@/lib/types";
import { formatDate, labelFor } from "@/lib/utils";

const GROUP_LABEL: Record<CleanupGroup, string> = {
  "etsy-gone": "No longer on Etsy",
  "never-published": "Never published",
  "not-on-etsy": "Never published",
  "unsaved-draft": "Unsaved drafts",
};

export function CleanupView() {
  const toast = useToast();
  const [keepDays, setKeepDays] = useState(3);
  const [scan, setScan] = useState<CleanupScan | null>(null);
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pickedP, setPickedP] = useState<Set<string>>(new Set());
  const [pickedD, setPickedD] = useState<Set<string>>(new Set());
  const [orphans, setOrphans] = useState(true);
  const [confirming, setConfirming] = useState(false);
  const [running, setRunning] = useState<{ done: number; total: number } | null>(null);

  const run = useCallback(async (days: number) => {
    setScanning(true);
    setError(null);
    try {
      const s = await api<CleanupScan>("/api/cleanup", { body: { action: "scan", keepDays: days } });
      setScan(s);
      setPickedP(new Set(s.printifyItems.map((i) => i.id)));
      setPickedD(new Set(s.designItems.map((i) => i.id)));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setScanning(false);
    }
  }, []);
  useEffect(() => { void run(3); }, [run]);

  const orphanCount = scan ? scan.orphans.listings.length + scan.orphans.mockups.length + scan.orphans.workflows.length : 0;
  const total = pickedP.size + pickedD.size + (orphans ? orphanCount : 0);

  async function apply() {
    if (!scan) return;
    setConfirming(false);
    const p = [...pickedP], d = [...pickedD];
    const steps = Math.ceil(p.length / 25) + Math.ceil(d.length / 25) + (orphans && orphanCount ? 1 : 0);
    setRunning({ done: 0, total: steps });
    const sum = { printifyDeleted: 0, designsDeleted: 0, orphansDeleted: 0, skipped: 0, errors: [] as string[] };
    const add = (r: typeof sum) => { sum.printifyDeleted += r.printifyDeleted; sum.designsDeleted += r.designsDeleted; sum.orphansDeleted += r.orphansDeleted; sum.skipped += r.skipped; sum.errors.push(...r.errors); setRunning((x) => x && { ...x, done: x.done + 1 }); };
    try {
      for (let i = 0; i < p.length; i += 25) add(await api("/api/cleanup", { body: { action: "apply", confirm: true, keepDays: scan.keepDays, printifyIds: p.slice(i, i + 25) } }));
      for (let i = 0; i < d.length; i += 25) add(await api("/api/cleanup", { body: { action: "apply", confirm: true, keepDays: scan.keepDays, designIds: d.slice(i, i + 25) } }));
      if (orphans && orphanCount) add(await api("/api/cleanup", { body: { action: "apply", confirm: true, keepDays: scan.keepDays, orphans: scan.orphans } }));
    } catch (e) {
      sum.errors.push((e as Error).message);
    }
    setRunning(null);
    toast(`Cleaned up: ${sum.designsDeleted} design${sum.designsDeleted === 1 ? "" : "s"}, ${sum.printifyDeleted} Printify product${sum.printifyDeleted === 1 ? "" : "s"}${sum.orphansDeleted ? `, ${sum.orphansDeleted} leftover records` : ""}.${sum.skipped ? ` ${sum.skipped} kept because they turned out to be live.` : ""}${sum.errors.length ? ` ${sum.errors.length} failed: ${sum.errors[0]}` : ""}`, sum.errors.length ? "error" : "success");
    void run(keepDays);
  }

  return (
    <>
      <PageHeader
        eyebrow="Tidy up"
        title="Clean up"
        description="Scans your Etsy shop, Printify and MerchFlow, then lists everything that isn't on Etsy any more (or never got there). Untick anything you want to keep, then clean up in one go. Anything live on Etsy is never touched."
        actions={<Button variant="secondary" loading={scanning} onClick={() => run(keepDays)}><RefreshCw className="size-4" />Scan again</Button>}
      />

      <Card className="mb-5 flex flex-col gap-3 p-4 text-sm sm:flex-row sm:items-center">
        <span className="text-zinc-600">Keep anything worked on in the last</span>
        <div className="flex gap-1 rounded-xl bg-zinc-100 p-1">
          {[1, 3, 7, 14, 30].map((d) => (
            <button key={d} disabled={scanning} onClick={() => { setKeepDays(d); void run(d); }} className={cn("rounded-lg px-3 py-1 text-xs", keepDays === d ? "bg-white font-medium shadow-sm" : "text-zinc-500")}>{d} day{d === 1 ? "" : "s"}</button>
          ))}
        </div>
        <span className="text-xs text-zinc-500">so batches you&apos;re still working on stay put.</span>
      </Card>

      {error && <Card className="mb-5 border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</Card>}
      {!scan && scanning && <Card className="flex items-center gap-3 p-8 text-sm text-zinc-500"><Loader2 className="size-5 animate-spin" />Checking Etsy, Printify and MerchFlow…</Card>}

      {scan && (
        <>
          <Card className="mb-5 grid gap-4 p-4 text-sm sm:grid-cols-4">
            <Stat label="On Etsy (kept)" value={scan.kept.live} tone="green" />
            <Stat label={`Worked on in the last ${scan.keepDays} day${scan.keepDays === 1 ? "" : "s"} (kept)`} value={scan.kept.recent} tone="green" />
            <Stat label="Printify templates / publishing (kept)" value={scan.kept.templates + scan.kept.publishing} tone="green" />
            <Stat label="Can be cleaned up" value={scan.printifyItems.length + scan.designItems.length + orphanCount} tone="amber" />
            {scan.etsy.note && <p className="text-xs text-amber-700 sm:col-span-4">{scan.etsy.note}</p>}
            {scan.etsy.mode === "connected" && <p className="flex items-center gap-1.5 text-xs text-emerald-700 sm:col-span-4"><ShieldCheck className="size-3.5" />Checked against your connected Etsy shop: {scan.etsy.kept} active, draft or sold-out listings are protected.</p>}
          </Card>

          {scan.printifyItems.length + scan.designItems.length + orphanCount === 0 ? (
            <Card className="flex items-center gap-3 p-8 text-sm text-zinc-600"><CheckCircle2 className="size-5 text-emerald-600" />Nothing to clean up. Everything left is on Etsy or recent.</Card>
          ) : (
            <div className="space-y-5">
              <Section title="Printify products" desc="Deleted from Printify. Their Etsy listings are already gone, or they were never published." items={scan.printifyItems} picked={pickedP} setPicked={setPickedP} />
              <Section title="MerchFlow designs" desc="Deleted with their listing copy, mockups and Launch Center entries (and their Printify product, if it isn't live)." items={scan.designItems} picked={pickedD} setPicked={setPickedD} />
              {orphanCount > 0 && (
                <Card className="p-4 text-sm">
                  <label className="flex items-start gap-2"><input type="checkbox" className="mt-0.5 size-4 accent-brand-600" checked={orphans} onChange={(e) => setOrphans(e.target.checked)} /><span><strong>Leftover records</strong> ({orphanCount}): {scan.orphans.listings.length} listings, {scan.orphans.mockups.length} mockups and {scan.orphans.workflows.length} Launch entries whose design no longer exists.</span></label>
                </Card>
              )}
              <div className="sticky bottom-3 z-10 flex justify-end">
                <Button size="lg" variant="danger" disabled={!total || !!running} loading={!!running} onClick={() => setConfirming(true)} className="shadow-lg"><Eraser className="size-4" />{running ? `Cleaning up… ${running.done}/${running.total}` : `Clean up ${total} item${total === 1 ? "" : "s"}`}</Button>
              </div>
            </div>
          )}
        </>
      )}

      {confirming && (
        <Modal open onClose={() => setConfirming(false)} title="Clean up for good?" footer={<><Button variant="ghost" onClick={() => setConfirming(false)}>Cancel</Button><Button variant="danger" onClick={apply}><Eraser className="size-4" />Delete {total} item{total === 1 ? "" : "s"}</Button></>}>
          <div className="space-y-2 p-5 text-sm text-zinc-600">
            <p>This permanently deletes <strong>{pickedD.size} design{pickedD.size === 1 ? "" : "s"}</strong> from MerchFlow and <strong>{pickedP.size} product{pickedP.size === 1 ? "" : "s"}</strong> from Printify{orphans && orphanCount ? `, plus ${orphanCount} leftover records` : ""}. It can&apos;t be undone.</p>
            <p className="flex items-center gap-1.5 text-emerald-700"><ShieldCheck className="size-4" />Each item is checked again right before deleting: anything active, drafted or sold out on Etsy, being published, or used as a Printify template is skipped.</p>
          </div>
        </Modal>
      )}
    </>
  );
}

function Stat({ label, value, tone }: { label: string; value: number; tone: "green" | "amber" }) {
  return <div><div className={cn("font-display text-2xl font-semibold", tone === "green" ? "text-emerald-700" : "text-amber-700")}>{value}</div><div className="text-xs text-zinc-500">{label}</div></div>;
}

function Section({ title, desc, items, picked, setPicked }: { title: string; desc: string; items: CleanupItem[]; picked: Set<string>; setPicked: (s: Set<string>) => void }) {
  const [open, setOpen] = useState(items.length <= 24);
  if (!items.length) return null;
  const groups = [...new Set(items.map((i) => i.group))];
  const all = items.every((i) => picked.has(i.id));
  const toggle = (ids: string[], on: boolean) => { const n = new Set(picked); for (const id of ids) { if (on) n.add(id); else n.delete(id); } setPicked(n); };
  return (
    <Card>
      <CardHeader title={`${title} (${picked.size} of ${items.length} selected)`} description={desc} />
      <div className="flex flex-wrap items-center gap-2 border-t border-zinc-100 px-5 py-3 text-xs">
        <button className="font-medium text-brand-600" onClick={() => toggle(items.map((i) => i.id), !all)}>{all ? "Untick all" : "Tick all"}</button>
        {groups.map((g) => { const ids = items.filter((i) => i.group === g).map((i) => i.id); const on = ids.every((id) => picked.has(id)); return <button key={g} onClick={() => toggle(ids, !on)} className={cn("rounded-lg border px-2 py-1", on ? "border-brand-500 bg-brand-50 text-brand-700" : "border-zinc-200 text-zinc-600")}>{GROUP_LABEL[g]} ({ids.length})</button>; })}
        <button className="ml-auto text-zinc-500 underline" onClick={() => setOpen(!open)}>{open ? "Hide items" : "Show items"}</button>
      </div>
      {open && (
        <div className="grid max-h-[60vh] grid-cols-2 gap-2 overflow-y-auto border-t border-zinc-100 p-4 sm:grid-cols-4 lg:grid-cols-6">
          {items.map((i) => (
            <label key={i.id} className={cn("relative cursor-pointer overflow-hidden rounded-xl border-2 bg-white text-[11px]", picked.has(i.id) ? "border-red-300" : "border-zinc-100 opacity-60")}>
              <input type="checkbox" className="absolute left-1.5 top-1.5 z-10 size-4 accent-red-600" checked={picked.has(i.id)} onChange={() => toggle([i.id], !picked.has(i.id))} />
              {i.image ? (/^https:\/\/images\.printify\.com/.test(i.image) ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={i.image} alt="" className="aspect-square w-full bg-zinc-50 object-contain" /> : <Artwork src={i.image} alt="" className="aspect-square w-full object-contain" />) : <div className="aspect-square bg-zinc-100" />}
              <div className="space-y-0.5 p-1.5">
                <div className="line-clamp-2 font-medium leading-tight">{i.title}</div>
                <div className="text-zinc-500">{i.productType ? `${labelFor(PRODUCT_TYPES, i.productType)} · ` : ""}{i.reason}</div>
                <div className="text-zinc-400">{i.lastActivity ? `Last touched ${formatDate(i.lastActivity, { month: "short", day: "numeric" })}` : ""}{i.listings ? ` · ${i.listings} listing${i.listings === 1 ? "" : "s"}` : ""}</div>
              </div>
            </label>
          ))}
        </div>
      )}
    </Card>
  );
}
