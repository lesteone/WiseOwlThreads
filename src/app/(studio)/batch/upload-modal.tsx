"use client";
import { AlertTriangle, CheckCircle2, ImageUp, Loader2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Artwork } from "@/components/ui/artwork";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { Field, Input, Select } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { useToast } from "@/components/ui/toast";
import { artworkShape, PHOTO_STYLES, PRODUCT_TYPES, type Design, type PhotoStyle, type PrintPlacement, type ProductType, type UploadBackground } from "@/lib/types";

const LIMIT = 4_000_000; // stay under Vercel's ~4.5 MB request body cap
const ACCEPT = "image/png,image/jpeg,image/webp,image/heic,image/heif,.heic,.heif";

interface Pick {
  key: string;
  file: File;
  preview: string;
  name: string;
  state: "waiting" | "working" | "done" | "error";
  error?: string;
  design?: Design;
}

/**
 * Upload images from the computer as batch designs. Optionally removes the
 * background and/or redraws photos in a style (cartoon, anime…) with AI.
 */
export function UploadModal({ productTypes, onToggleType, placementFor, onClose, onAdded }: {
  productTypes: ProductType[];
  onToggleType: (pt: ProductType) => void;
  placementFor: (pt: ProductType) => PrintPlacement;
  onClose: () => void;
  onAdded: (designs: Design[], also: ProductType[]) => void;
}) {
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [picks, setPicks] = useState<Pick[]>([]);
  const [productType, setProductType] = useState<ProductType>(productTypes[0] ?? "tshirt");
  const [background, setBackground] = useState<UploadBackground>("plain");
  const [style, setStyle] = useState<PhotoStyle>("none");
  const [note, setNote] = useState("");
  const [running, setRunning] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const urls = useRef<string[]>([]);
  useEffect(() => () => urls.current.forEach((u) => URL.revokeObjectURL(u)), []);

  const styled = style !== "none";
  const usesAI = styled || background === "ai";
  const also = productTypes.filter((pt) => pt !== productType && artworkShape(pt) === artworkShape(productType));

  function addFiles(list: FileList | File[]) {
    const fresh = [...list].filter((f) => /^image\//.test(f.type) || /\.(heic|heif)$/i.test(f.name));
    const rejected = [...list].length - fresh.length;
    const svg = fresh.filter((f) => /svg/.test(f.type));
    const ok = fresh.filter((f) => !/svg/.test(f.type));
    if (rejected || svg.length) toast(`${rejected + svg.length} file${rejected + svg.length === 1 ? "" : "s"} skipped: use PNG, JPG or WebP images.`, "error");
    setPicks((ps) => [...ps, ...ok.map((file) => {
      const preview = URL.createObjectURL(file);
      urls.current.push(preview);
      return { key: crypto.randomUUID(), file, preview, name: prettyName(file.name), state: "waiting" as const };
    })].slice(0, 30));
  }

  const patch = (key: string, p: Partial<Pick>) => setPicks((ps) => ps.map((x) => (x.key === key ? { ...x, ...p } : x)));

  async function run() {
    const todo = picks.filter((p) => p.state !== "done");
    if (!todo.length) return;
    setRunning(true);
    const made: Design[] = [];
    const warnings: string[] = [];
    let next = 0;
    const worker = async () => {
      while (next < todo.length) {
        const p = todo[next++];
        patch(p.key, { state: "working", error: undefined });
        try {
          const blob = await shrink(p.file);
          const fd = new FormData();
          fd.set("file", blob, blob === p.file ? p.file.name : p.file.name.replace(/\.[a-z0-9]+$/i, "") + ".webp");
          fd.set("name", p.name);
          fd.set("productType", productType);
          fd.set("placement", placementFor(productType));
          fd.set("background", background);
          fd.set("style", style);
          if (note.trim()) fd.set("note", note.trim());
          const res = await fetch("/api/designs/upload", { method: "POST", body: fd });
          const data = await res.json().catch(() => ({}));
          if (res.status === 401) { window.location.href = "/login"; return; }
          if (!res.ok) throw new Error(data.error ?? `Upload failed (${res.status})`);
          made.push(data.design);
          warnings.push(...(data.warnings ?? []));
          patch(p.key, { state: "done", design: data.design });
        } catch (e) {
          patch(p.key, { state: "error", error: (e as Error).message });
        }
      }
    };
    await Promise.all([worker(), worker()]);
    setRunning(false);
    if (made.length) onAdded(made, also);
    if (warnings.length) toast(warnings.join(" "), "error");
    const failed = todo.length - made.length;
    if (!failed) onClose();
    else toast(`${made.length} added, ${failed} failed. Fix or remove them, then press Upload again.`, "error");
  }

  const waiting = picks.filter((p) => p.state !== "done").length;

  return (
    <Modal
      open
      wide
      onClose={() => { if (!running) onClose(); }}
      title="Upload your own images"
      footer={
        <>
          <Button variant="ghost" disabled={running} onClick={onClose}>Cancel</Button>
          <Button disabled={!waiting || running} loading={running} onClick={run}><ImageUp className="size-4" />{usesAI ? "Process & add" : "Upload & add"} {waiting || ""} to batch</Button>
        </>
      }
    >
      <div className="space-y-4 p-5">
        <div
          onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => { e.preventDefault(); setDragOver(false); addFiles(e.dataTransfer.files); }}
          className={cn("rounded-2xl border-2 border-dashed p-4 text-center text-sm", dragOver ? "border-brand-500 bg-brand-50" : "border-zinc-200")}
        >
          <input ref={input} type="file" accept={ACCEPT} multiple hidden onChange={(e) => { if (e.target.files) addFiles(e.target.files); e.target.value = ""; }} />
          {picks.length === 0 ? (
            <button type="button" className="flex w-full flex-col items-center gap-2 py-6 text-zinc-500" onClick={() => input.current?.click()}>
              <ImageUp className="size-8 text-zinc-400" />
              <span><span className="font-medium text-brand-600">Choose images</span> or drag them here</span>
              <span className="text-xs">PNG, JPG or WebP: artwork, logos or photos. Up to 30 at a time. Big files are shrunk to fit before sending.</span>
            </button>
          ) : (
            <div className="grid max-h-[34vh] grid-cols-3 gap-2 overflow-y-auto text-left sm:grid-cols-5">
              {picks.map((p) => (
                <div key={p.key} className="relative overflow-hidden rounded-xl border border-zinc-200 bg-[conic-gradient(#f4f4f5_25%,#fff_0_50%,#f4f4f5_0_75%,#fff_0)] bg-[length:12px_12px]">
                  {p.design ? <Artwork src={p.design.imageUrl} alt={p.name} className="aspect-square w-full object-contain" /> : /* eslint-disable-next-line @next/next/no-img-element */ <img src={p.preview} alt={p.name} className="aspect-square w-full object-contain" />}
                  <input value={p.name} disabled={p.state === "done" || running} onChange={(e) => patch(p.key, { name: e.target.value })} aria-label="Design name" className="block w-full truncate border-t border-zinc-100 bg-white/95 px-1.5 py-1 text-[11px] outline-none" />
                  {p.state === "waiting" && !running && <button type="button" aria-label="Remove" onClick={() => setPicks((ps) => ps.filter((x) => x.key !== p.key))} className="absolute right-1 top-1 rounded-full bg-white/90 p-0.5 text-zinc-500 hover:text-red-600"><X className="size-3.5" /></button>}
                  {p.state === "working" && <span className="absolute inset-0 flex items-center justify-center bg-white/60"><Loader2 className="size-6 animate-spin text-brand-600" /></span>}
                  {p.state === "done" && <CheckCircle2 className="absolute right-1 top-1 size-4 rounded-full bg-white text-green-600" />}
                  {p.state === "error" && <span title={p.error} className="absolute inset-x-0 top-0 flex items-start gap-1 bg-red-50/95 p-1 text-[10px] leading-tight text-red-700"><AlertTriangle className="size-3 shrink-0" />{p.error}</span>}
                </div>
              ))}
              {!running && <button type="button" onClick={() => input.current?.click()} className="flex aspect-square flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-zinc-300 text-xs text-zinc-500 hover:border-brand-400"><ImageUp className="size-5" />Add more</button>}
            </div>
          )}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Style" hint={styled ? "AI redraws each photo in this style, keeping the subject recognisable. Generic looks only: no artist, studio or franchise styles." : "Use the image as it is, or pick a look to turn a photo into artwork."}>
            <Select value={style} disabled={running} onChange={(e) => setStyle(e.target.value as PhotoStyle)}>
              {PHOTO_STYLES.map((s) => <option key={s.id} value={s.id}>{s.id === "none" ? "Keep as is (no redraw)" : `${s.label} (AI redraw)`}</option>)}
            </Select>
          </Field>
          <Field label="Background" hint={styled ? undefined : background === "plain" ? "Exact and free: clears a white or single-colour background around the design. Leaves busy backgrounds alone." : background === "ai" ? "For photos: AI cuts out the main subject. It can slightly redraw fine detail; check the result." : "Upload exactly as it is (PNGs that are already transparent stay transparent)."}>
            {styled ? (
              <Select value={background === "keep" ? "keep" : "ai"} disabled={running} onChange={(e) => setBackground(e.target.value as UploadBackground)}>
                <option value="ai">Subject only, transparent (best for shirts)</option>
                <option value="keep">Keep the scene, redrawn in the style</option>
              </Select>
            ) : (
              <Select value={background} disabled={running} onChange={(e) => setBackground(e.target.value as UploadBackground)}>
                <option value="plain">Remove plain background (artwork, logos)</option>
                <option value="ai">AI cutout (photos with busy backgrounds)</option>
                <option value="keep">Keep the background</option>
              </Select>
            )}
          </Field>
          {usesAI && (
            <Field label="Extra instructions (optional)" hint='e.g. "add sunglasses", "make the dog wear a bandana", "warm sunset colours"' className="sm:col-span-2">
              <Input value={note} disabled={running} maxLength={400} onChange={(e) => setNote(e.target.value)} />
            </Field>
          )}
          <Field label="Product" hint="What each design is for. Its listing is written for this product.">
            <Select value={productType} disabled={running} onChange={(e) => setProductType(e.target.value as ProductType)}>
              {PRODUCT_TYPES.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
            </Select>
          </Field>
          <div>
            <p className="mb-1.5 text-xs font-medium text-zinc-700">Also put each design on (same artwork shape)</p>
            <div className="flex flex-wrap gap-1.5">
              {PRODUCT_TYPES.filter((p) => p.id !== productType && artworkShape(p.id) === artworkShape(productType)).map((p) => (
                <button key={p.id} type="button" disabled={running} onClick={() => onToggleType(p.id)} className={cn("rounded-lg border px-2.5 py-1 text-xs", productTypes.includes(p.id) ? "border-brand-500 bg-brand-50 text-brand-700" : "border-zinc-200 text-zinc-600")}>{p.label}</button>
              ))}
            </div>
            <p className="mt-1 text-[11px] text-zinc-500">Products with a different shape (e.g. desk mat for a tee design): use &quot;Make this design on other products&quot; in the Listing Builder afterwards.</p>
          </div>
        </div>

        {usesAI && <p className="rounded-lg bg-blue-50 p-2 text-[11px] text-blue-800">AI processing uses your OpenAI image credits (about the same as generating one design each) and takes up to a minute or two per image. Results come out around 1–1.5k pixels, like generated designs.</p>}
        <p className="text-[11px] text-zinc-500">Only upload images you own or have permission to sell. Photos of people need their OK, and no celebrities, logos, brand names or characters. Uploads are added as approved designs and still go through listing review; nothing is published.</p>
      </div>
    </Modal>
  );
}

const prettyName = (filename: string) =>
  filename.replace(/\.[a-z0-9]+$/i, "").replace(/[_-]+/g, " ").replace(/\b(IMG|DSC|PXL|Screenshot)\b ?\d*/gi, "").replace(/\s+/g, " ").trim().slice(0, 80) || "Uploaded design";

/** Sends small PNG/JPG/WebP as they are; re-encodes big or other formats (HEIC…) as WebP under the limit. */
async function shrink(file: File): Promise<Blob> {
  if (file.size <= LIMIT && /^image\/(png|jpeg|webp)$/.test(file.type)) return file;
  let bmp: ImageBitmap;
  try {
    bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new Error("This browser can't read this file. Save it as JPG or PNG and try again.");
  }
  try {
    let scale = Math.min(1, 5000 / Math.max(bmp.width, bmp.height));
    for (let i = 0; i < 8; i++) {
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(bmp.width * scale);
      canvas.height = Math.round(bmp.height * scale);
      canvas.getContext("2d")!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/webp", 0.92));
      if (blob && blob.size <= LIMIT) return blob;
      scale *= 0.8;
    }
  } finally {
    bmp.close();
  }
  throw new Error("Couldn't shrink this image under 4 MB.");
}
