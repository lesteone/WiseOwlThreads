"use client";
import { ArrowLeft, Archive, Check, Download, FileText, Pencil, Shirt, Trash2, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Artwork } from "@/components/ui/artwork";
import { Badge } from "@/components/ui/badge";
import { Button, buttonClass } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/field";
import { PaletteSwatches } from "@/components/ui/palette";
import { TagInput } from "@/components/ui/tag-input";
import { useToast } from "@/components/ui/toast";
import { StatusBadge } from "@/components/status-badge";
import { api } from "@/lib/client-api";
import { DESIGN_STYLES, PRINT_PLACEMENTS, PRODUCT_TYPES, type Design, type Listing } from "@/lib/types";
import { formatDate, labelFor, titleCase } from "@/lib/utils";

export function DesignDetail({ design: initial, listings, mockupCount }: { design: Design; listings: Listing[]; mockupCount: number }) {
  const toast = useToast();
  const router = useRouter();
  const [d, setD] = useState(initial);
  const [name, setName] = useState(initial.name);
  const [tags, setTags] = useState(initial.tags);
  const [dark, setDark] = useState(false);
  const dirty = name !== d.name || tags.join("|") !== d.tags.join("|");

  async function patch(body: Partial<Design>, msg: string) {
    try {
      const u = await api<Design>(`/api/designs/${d.id}`, { method: "PATCH", body });
      setD(u);
      setName(u.name);
      setTags(u.tags);
      toast(msg);
      router.refresh();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  }
  async function remove() {
    if (!confirm(`Delete "${d.name}" and its ${listings.length} listing(s)?`)) return;
    await api(`/api/designs/${d.id}`, { method: "DELETE" });
    toast("Design deleted");
    router.push("/designs");
    router.refresh();
  }

  const b = d.brief;
  const meta: [string, React.ReactNode][] = [
    ["Created", formatDate(d.createdAt)],
    ["Updated", formatDate(d.updatedAt)],
    ["Style", labelFor(DESIGN_STYLES, b.style)],
    ["Niche", b.niche || "—"],
    ["Audience", b.audience || "—"],
    ["Text", b.text ? `“${b.text}”` : "—"],
    ["Product", labelFor(PRODUCT_TYPES, b.productType)],
    ["Placement", labelFor(PRINT_PLACEMENTS, b.placement)],
    ["Complexity", titleCase(b.complexity)],
    ["Palette", <PaletteSwatches key="p" colors={b.palette} size="sm" />],
    ["File", `${d.width}×${d.height} ${d.format.toUpperCase()}${d.transparent ? " · transparent" : ""}`],
    ["Generator", d.provider === "openai" ? "OpenAI" : d.provider === "upload" ? "Your upload" : "Simulated placeholder"],
  ];

  return (
    <>
      <Link href="/designs" className="mb-4 inline-flex items-center gap-1 text-sm text-zinc-500 hover:text-zinc-900"><ArrowLeft className="size-4" />My Designs</Link>
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_420px]">
        <Card className="overflow-hidden">
          <div className="flex items-center justify-between border-b border-zinc-100 px-4 py-2.5">
            <StatusBadge status={d.status} />
            <button onClick={() => setDark(!dark)} className="text-xs text-zinc-500 hover:text-zinc-900">Preview on {dark ? "light" : "dark"}</button>
          </div>
          <Artwork src={d.imageUrl} alt={d.name} dark={dark} className="aspect-[5/6] max-h-[78vh] w-full" />
        </Card>

        <div className="space-y-5">
          <Card className="space-y-4 p-5">
            <div className="space-y-3">
              <label className="block text-xs font-medium text-zinc-600">Design name<Input className="mt-1.5" value={name} onChange={(e) => setName(e.target.value)} /></label>
              <div><span className="mb-1.5 block text-xs font-medium text-zinc-600">Tags</span><TagInput value={tags} onChange={setTags} max={20} /></div>
              {dirty && <div className="flex gap-2"><Button size="sm" onClick={() => patch({ name, tags }, "Changes saved")}>Save changes</Button><Button size="sm" variant="ghost" onClick={() => { setName(d.name); setTags(d.tags); }}>Cancel</Button></div>}
            </div>
            <div className="grid grid-cols-2 gap-2 border-t border-zinc-100 pt-4">
              {d.status !== "approved" && <Button onClick={() => patch({ status: "approved" }, "Design approved")}><Check className="size-4" />Approve</Button>}
              {d.status !== "rejected" && d.status !== "approved" && <Button variant="secondary" onClick={() => patch({ status: "rejected" }, "Marked as rejected")}><X className="size-4" />Reject</Button>}
              {d.status === "approved" && <Button variant="secondary" onClick={() => patch({ status: "saved" }, "Moved back to review")}>Revoke approval</Button>}
              {(d.status === "rejected" || d.status === "archived") && <Button variant="secondary" onClick={() => patch({ status: "saved" }, "Restored")}>Restore</Button>}
              <Link href={`/studio?design=${d.id}`} className={buttonClass("secondary")}><Pencil className="size-4" />Edit in Studio</Link>
              <a href={`/api/designs/${d.id}/download`} className={buttonClass("secondary")}><Download className="size-4" />Download</a>
              <Link href={`/mockups?design=${d.id}`} className={buttonClass("secondary")}><Shirt className="size-4" />Mockups ({mockupCount})</Link>
              <Link href={`/listings?design=${d.id}`} className={buttonClass("dark", "md", "col-span-2")}><FileText className="size-4" />{listings.length ? "Open listing" : "Create listing"}</Link>
            </div>
            <div className="flex justify-between border-t border-zinc-100 pt-3">
              {d.status !== "archived" ? <Button variant="ghost" size="sm" onClick={() => patch({ status: "archived" }, "Archived")}><Archive className="size-4" />Archive</Button> : <span />}
              <Button variant="ghost" size="sm" className="text-red-600 hover:bg-red-50" onClick={remove}><Trash2 className="size-4" />Delete</Button>
            </div>
          </Card>

          <Card>
            <CardHeader title="Details" />
            <dl className="divide-y divide-zinc-100 px-5 pb-3 pt-2 text-sm">
              {meta.map(([k, v]) => <div key={k} className="flex items-center justify-between gap-4 py-2"><dt className="text-zinc-500">{k}</dt><dd className="text-right">{v}</dd></div>)}
            </dl>
          </Card>

          <Card>
            <CardHeader title="Associated listings" description={`${listings.length} listing${listings.length === 1 ? "" : "s"}`} />
            <ul className="space-y-1 p-3">
              {listings.map((l) => (
                <li key={l.id}><Link href={`/listings?listing=${l.id}`} className="flex items-center justify-between gap-3 rounded-xl px-2 py-2 hover:bg-zinc-50"><span className="truncate text-sm">{l.shopifyTitle}</span><StatusBadge status={l.status} /></Link></li>
              ))}
              {!listings.length && <li className="px-2 py-3 text-sm text-zinc-500">No listings yet.</li>}
            </ul>
          </Card>

          <Card className="p-5">
            <h3 className="mb-2 text-sm font-semibold">Prompt</h3>
            <p className="max-h-56 overflow-auto whitespace-pre-wrap rounded-xl bg-zinc-50 p-3 text-xs leading-relaxed text-zinc-600">{d.prompt}</p>
            {b.instructions && <p className="mt-2 text-xs text-zinc-500"><Badge>Instructions</Badge> {b.instructions}</p>}
          </Card>
        </div>
      </div>
    </>
  );
}
