"use client";
import { CheckCircle2, ExternalLink, Sparkles, Type, XCircle } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { Modal } from "@/components/ui/modal";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/client-api";
import { titleProblem } from "@/lib/names";
import type { ShopListingRow } from "@/lib/services/etsy-shop";

interface Row {
  id: number;
  url: string;
  image: string | null;
  oldTitle: string;
  oldTags: string[];
  title: string;
  tags: string;
  result?: { ok: boolean; error?: string; printify?: boolean };
  /** Car model code the AI recognised in the photo. */
  code?: string | null;
}

const parseTags = (s: string) => [...new Set(s.split(/[,\n]/).map((t) => t.trim().toLowerCase()).filter(Boolean))];
const sameTags = (a: string[], b: string[]) => a.length === b.length && a.every((t, i) => t.toLowerCase() === b[i]?.toLowerCase());

/**
 * Edit Etsy titles (and tags) for selected active listings, by hand or with AI
 * suggestions. Nothing changes on Etsy until "Update on Etsy" is confirmed.
 */
export function TitleEditor({ listings, onClose, onSaved, carCodes: initialCodes = false }: { listings: ShopListingRow[]; onClose: () => void; onSaved: () => void; carCodes?: boolean }) {
  const toast = useToast();
  const [rows, setRows] = useState<Row[]>(() => listings.map((l) => ({ id: l.id, url: l.url, image: l.image, oldTitle: l.title, oldTags: l.tags, title: l.title, tags: l.tags.join(", ") })));
  const [editTags, setEditTags] = useState(false);
  const [suggesting, setSuggesting] = useState<{ done: number; total: number } | null>(null);
  const [carCodes, setCarCodes] = useState(initialCodes);
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState<{ done: number; total: number } | null>(null);

  const set = (id: number, p: Partial<Row>) => setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...p, result: undefined } : r)));
  const titleChanged = (r: Row) => r.title.trim().replace(/\s+/g, " ") !== r.oldTitle;
  const tagsChanged = (r: Row) => editTags && !sameTags(parseTags(r.tags), r.oldTags);
  const changed = rows.filter((r) => !r.result?.ok && (titleChanged(r) || tagsChanged(r)));
  const tagProblem = (r: Row) => { const t = parseTags(r.tags); return t.length > 13 ? `${t.length} tags; Etsy allows 13.` : t.some((x) => x.length > 20) ? "Tags can be at most 20 characters." : null; };
  const problems = changed.filter((r) => titleProblem(r.title) || (editTags && tagProblem(r)));

  async function suggest() {
    const ids = rows.map((x) => x.id);
    const size = carCodes ? 8 : 15;
    setSuggesting({ done: 0, total: ids.length });
    let got = 0, codes = 0;
    try {
      for (let i = 0; i < ids.length; i += size) {
        const r = await api<{ suggestions: { id: number; title: string; tags?: string[]; code?: string | null }[] }>("/api/integrations/etsy/listings", { body: { action: "suggest-titles", listingIds: ids.slice(i, i + size), withTags: editTags && !carCodes, carCodes } });
        got += r.suggestions.length;
        codes += r.suggestions.filter((x) => x.code).length;
        setRows((rs) => rs.map((x) => { const sg = r.suggestions.find((y) => y.id === x.id); return sg ? { ...x, title: sg.title, code: sg.code ?? null, ...(editTags && !carCodes && sg.tags?.length ? { tags: sg.tags.join(", ") } : {}), result: undefined } : x; }));
        setSuggesting({ done: Math.min(ids.length, i + size), total: ids.length });
      }
      toast(carCodes ? `Recognised a model in ${codes} of ${got} photos and added its code. The rest are unchanged. Check each one; nothing is saved yet.` : `${got} suggestion${got === 1 ? "" : "s"} filled in. Edit anything you like; nothing is saved yet.`);
    } catch (e) {
      toast(`${(e as Error).message}${got ? ` (${got} filled in before it stopped)` : ""}`, "error");
    } finally {
      setSuggesting(null);
    }
  }

  async function save() {
    setConfirming(false);
    const todo = changed;
    setSaving({ done: 0, total: todo.length });
    let ok = 0, failed = 0;
    for (let i = 0; i < todo.length; i += 25) {
      const chunk = todo.slice(i, i + 25);
      try {
        const r = await api<{ results: { id: number; ok: boolean; error?: string; printify?: boolean }[] }>("/api/integrations/etsy/listings", {
          body: { action: "titles", confirm: true, changes: chunk.map((x) => ({ listingId: x.id, ...(titleChanged(x) ? { title: x.title.trim() } : {}), ...(tagsChanged(x) ? { tags: parseTags(x.tags) } : {}) })) },
        });
        setRows((rs) => rs.map((x) => { const res = r.results.find((y) => y.id === x.id); return res ? { ...x, result: res, ...(res.ok ? { oldTitle: titleChanged(x) ? x.title.trim() : x.oldTitle, oldTags: tagsChanged(x) ? parseTags(x.tags) : x.oldTags } : {}) } : x; }));
        ok += r.results.filter((x) => x.ok).length;
        failed += r.results.filter((x) => !x.ok).length;
      } catch (e) {
        failed += chunk.length;
        toast((e as Error).message, "error");
        break;
      }
      setSaving((s) => s && { ...s, done: Math.min(s.total, s.done + chunk.length) });
    }
    setSaving(null);
    toast(failed ? `${ok} updated on Etsy, ${failed} failed (see the red notes).` : `${ok} listing${ok === 1 ? "" : "s"} updated on Etsy and Printify.`, failed ? "error" : "success");
    if (ok) onSaved();
  }

  return (
    <Modal
      open
      wide
      onClose={() => { if (!saving) onClose(); }}
      title={`Edit titles (${rows.length} listing${rows.length === 1 ? "" : "s"})`}
      footer={
        <>
          <Button variant="ghost" disabled={!!saving} onClick={onClose}>Close</Button>
          <Button disabled={!changed.length || problems.length > 0 || !!saving} loading={!!saving} onClick={() => setConfirming(true)}>{saving ? `Updating ${saving.done}/${saving.total}…` : `Update ${changed.length} on Etsy`}</Button>
        </>
      }
    >
      <div className="space-y-3 p-5">
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="secondary" loading={!!suggesting} disabled={!!saving} onClick={suggest}><Sparkles className="size-4" />{suggesting ? `Looking… ${suggesting.done}/${suggesting.total}` : carCodes ? "Add car model codes with AI" : `Suggest better ${editTags ? "titles & tags" : "titles"} with AI`}</Button>
          <label className="flex items-center gap-2 text-sm text-zinc-600" title="The AI looks at each listing photo and adds the car's chassis code (E30, E36, E46…) to the current title. Nothing else changes."><input type="checkbox" className="size-4 accent-brand-600" checked={carCodes} disabled={!!suggesting} onChange={(e) => setCarCodes(e.target.checked)} />Only add car model codes (E30, E36…)</label>
          <label className="flex items-center gap-2 text-sm text-zinc-600"><input type="checkbox" className="size-4 accent-brand-600" checked={editTags} onChange={(e) => setEditTags(e.target.checked)} />Edit tags too</label>
          <button className="text-xs text-zinc-500 underline" disabled={!!saving} onClick={() => setRows((rs) => rs.map((r) => ({ ...r, title: r.oldTitle, tags: r.oldTags.join(", "), result: undefined })))}>Undo my edits</button>
          <span className="ml-auto text-xs text-zinc-500">{changed.length} changed{problems.length ? ` · ${problems.length} need fixing` : ""}</span>
        </div>
        <div className="max-h-[58vh] divide-y divide-zinc-100 overflow-y-auto rounded-xl border border-zinc-100">
          {rows.map((r) => {
            const prob = titleProblem(r.title);
            const tProb = editTags ? tagProblem(r) : null;
            const dirty = titleChanged(r) || tagsChanged(r);
            return (
              <div key={r.id} className={cn("flex gap-3 p-3", dirty && !r.result?.ok && "bg-brand-50/40", r.result?.ok && "bg-emerald-50/50")}>
                {r.image ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={r.image} alt="" className="size-14 shrink-0 rounded-lg object-cover" /> : <div className="size-14 shrink-0 rounded-lg bg-zinc-100" />}
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex items-center gap-1.5 text-[11px] text-zinc-400">
                    {r.code !== undefined && (r.code ? <span className="shrink-0 rounded bg-blue-50 px-1.5 py-0.5 font-semibold text-blue-700" title="Model the AI recognised in the photo: check it's right">{r.code} · AI guess</span> : <span className="shrink-0 rounded bg-zinc-100 px-1.5 py-0.5 text-zinc-500">No model recognised</span>)}
                    <span className="truncate">Now: {r.oldTitle}</span>
                    <a href={r.url} target="_blank" rel="noreferrer" className="shrink-0 hover:text-zinc-700" aria-label="Open on Etsy"><ExternalLink className="size-3" /></a>
                  </div>
                  <div className="relative">
                    <Type className="pointer-events-none absolute left-2.5 top-2.5 size-3.5 text-zinc-400" />
                    <textarea rows={2} value={r.title} disabled={!!saving} onChange={(e) => set(r.id, { title: e.target.value.replace(/\n/g, " ") })} aria-label="New title" className={cn("w-full resize-none rounded-lg border bg-white py-1.5 pl-8 pr-14 text-sm", prob ? "border-red-300" : "border-zinc-200")} />
                    <span className={cn("absolute bottom-2 right-2 text-[10px] tabular-nums", r.title.trim().length > 140 ? "text-red-600" : "text-zinc-400")}>{r.title.trim().length}/140</span>
                  </div>
                  {prob && <p className="text-[11px] text-red-600">{prob}</p>}
                  {editTags && (
                    <>
                      <textarea rows={2} value={r.tags} disabled={!!saving} onChange={(e) => set(r.id, { tags: e.target.value })} aria-label="Tags" placeholder="tags, separated, by commas" className={cn("w-full resize-none rounded-lg border bg-white px-2.5 py-1.5 text-xs", tProb ? "border-red-300" : "border-zinc-200")} />
                      <p className={cn("text-[11px]", tProb ? "text-red-600" : "text-zinc-400")}>{tProb ?? `${parseTags(r.tags).length}/13 tags`}</p>
                    </>
                  )}
                  {r.result && (r.result.ok
                    ? <p className="flex items-center gap-1 text-[11px] text-emerald-700"><CheckCircle2 className="size-3" />Updated on Etsy{r.result.printify === true ? " and Printify" : r.result.printify === false ? " (Printify copy couldn't be updated; change it there if you republish)" : ""}</p>
                    : <p className="flex items-center gap-1 text-[11px] text-red-600"><XCircle className="size-3" />{r.result.error}</p>)}
                </div>
              </div>
            );
          })}
        </div>
        {carCodes && <p className="rounded-lg bg-amber-50 p-2 text-[11px] text-amber-800">Model codes are the AI&apos;s guess from the photo: check each one before updating. Codes only, never the BMW name or logo, which BMW enforces on Etsy. Even model codes carry some risk of a trademark complaint.</p>}
        <p className="text-[11px] text-zinc-500">Only the title{editTags ? " and tags" : ""} change. Photos, description, price, sections and reviews stay as they are. The linked Printify product gets the same text, so a later republish from Printify doesn&apos;t bring the old title back.</p>
      </div>
      {confirming && (
        <Modal open onClose={() => setConfirming(false)} title={`Update ${changed.length} listing${changed.length === 1 ? "" : "s"} on Etsy?`} footer={<><Button variant="ghost" onClick={() => setConfirming(false)}>Cancel</Button><Button onClick={save}>Update on Etsy</Button></>}>
          <div className="space-y-2 p-5 text-sm text-zinc-600">
            <p>This changes the live {editTags ? "titles and tags" : "titles"} shoppers see on Etsy for {changed.length} listing{changed.length === 1 ? "" : "s"}, and the matching Printify products.</p>
            <p className="text-xs text-zinc-500">Etsy keeps no history of old titles; the current ones are shown above each box if you want to copy them first.</p>
          </div>
        </Modal>
      )}
    </Modal>
  );
}
