import "server-only";
import { describeAIError, getAIProvider } from "../ai";
import { removePlainBackground } from "../ai/background";
import { checkPromptSafety } from "../ai/safety";
import type { Repository } from "../db";
import { PHOTO_STYLES, type Design, type DesignBrief, type PhotoStyle, type PrintPlacement, type ProductType, type UploadBackground } from "../types";
import { nowISO, uid } from "../utils";
import { UserFacingError } from "./designs";
import { ensureWorkflow } from "./workflow";

export const MAX_UPLOAD_BYTES = 4_400_000; // Vercel caps request bodies at ~4.5 MB
const MAX_SIDE = 6000;
const ACCEPTED = new Set(["jpeg", "png", "webp", "avif", "heif", "tiff", "gif"]);

export interface UploadInput {
  file: Buffer;
  filename: string;
  name?: string;
  productType: ProductType;
  placement: PrintPlacement;
  background: UploadBackground;
  style: PhotoStyle;
  note?: string;
}

/**
 * Turns an image from the user's computer into an approved design: optionally
 * removes the background (exactly for flat backgrounds, with AI for photos) and/or
 * redraws it in a style (cartoon, anime…). The original is never altered on disk.
 */
export async function createUploadedDesign(repo: Repository, input: UploadInput): Promise<{ design: Design; warnings: string[] }> {
  const sharp = (await import("sharp")).default;
  const warnings: string[] = [];
  const name = (input.name?.trim() || prettyName(input.filename)).slice(0, 80);
  const note = input.note?.trim().slice(0, 400) ?? "";
  const safety = checkPromptSafety(name, note);
  if (!safety.ok) throw new UserFacingError(`"${safety.matches.join(", ")}" is a protected brand or character. Rename the file or change the note.`);

  let meta;
  try {
    meta = await sharp(input.file).metadata();
  } catch {
    throw new UserFacingError(`${input.filename}: not an image this app can read. Use PNG, JPG or WebP.`);
  }
  if (!meta.format || !ACCEPTED.has(meta.format)) throw new UserFacingError(`${input.filename}: ${meta.format ?? "unknown"} files aren't supported. Use PNG, JPG or WebP.`);

  // Upright (phone photos carry an EXIF rotation), PNG, capped size.
  let png: Buffer = await sharp(input.file, { animated: false }).rotate().resize({ width: MAX_SIDE, height: MAX_SIDE, fit: "inside", withoutEnlargement: true }).png().toBuffer();
  const palette = await mainColours(png);
  let transparent = !!(await sharp(png).metadata()).hasAlpha && (await hasTransparency(png));
  let provider: Design["provider"] = "upload";
  let prompt = `Uploaded image: ${input.filename}`;

  const style = PHOTO_STYLES.find((s) => s.id === input.style) ?? PHOTO_STYLES[0];
  const wantClear = input.background !== "keep";
  if (style.id !== "none" || input.background === "ai") {
    const ai = getAIProvider();
    const p = style.id !== "none"
      ? `Redraw this photo as ${style.prompt}. Keep the subject clearly recognisable: same pose, features, colours and distinctive details.${wantClear ? " Show only the main subject, isolated for printing on merchandise, on a fully transparent background: no scenery, no frame, no border." : " Redraw the background in the same style."} No text, no signature, no watermark. Original artwork: do not imitate any specific artist, studio, franchise or character.`
      : "Remove the background from this photo. Keep the main subject exactly as it is: same shapes, colours, details and any text. Place it on a fully transparent background. Do not add, restyle or crop anything.";
    const fullPrompt = note ? `${p} Also: ${note}` : p;
    const small = await sharp(png).resize({ width: 1536, height: 1536, fit: "inside", withoutEnlargement: true }).png().toBuffer();
    const m = await sharp(small).metadata();
    const ratio = (m.width ?? 1) / (m.height ?? 1);
    const size = ratio > 1.2 ? "1536x1024" : ratio < 0.83 ? "1024x1536" : "1024x1024";
    const settings = await repo.settings.get();
    let out;
    try {
      out = await ai.editImage(small, { prompt: fullPrompt, size, quality: settings.image.quality, transparent: wantClear, palette });
    } catch (e) {
      throw new UserFacingError(describeAIError(e), 502);
    }
    png = out.data;
    transparent = out.transparent;
    provider = ai.id;
    prompt = out.prompt;
    if (ai.id === "mock") warnings.push(`${name}: no OpenAI key, so this is a simulated local filter, not a real ${style.id !== "none" ? style.label.toLowerCase() + " redraw" : "AI cutout"}.`);
  } else if (input.background === "plain") {
    const r = await removePlainBackground(png);
    if (r.removed) {
      png = r.data;
      transparent = true;
    } else if (!transparent) {
      warnings.push(`${name}: the background isn't one flat colour, so it was kept. Try "AI cutout" for photos.`);
    }
  }

  if (transparent) {
    // Drop empty margins so the artwork fills the print area.
    try {
      const trimmed = await sharp(png).trim({ threshold: 1 }).png().toBuffer();
      const t = await sharp(trimmed).metadata();
      if ((t.width ?? 0) > 16 && (t.height ?? 0) > 16) png = trimmed;
    } catch { /* fully transparent or nothing to trim */ }
  }
  const final = await sharp(png).metadata();
  const colours = await mainColours(png);
  const width = final.width ?? 0, height = final.height ?? 0;
  if (Math.max(width, height) < 1500 && provider === "upload") warnings.push(`${name}: only ${width}×${height}px, so it may print soft on large items. 3000px+ is best.`);

  const now = nowISO();
  const brief: DesignBrief = {
    concept: note || (style.id !== "none" ? `${style.label} version of an uploaded photo` : `Uploaded artwork: ${name}`),
    text: "", niche: "", audience: "", style: style.id === "chibi" ? "cute-illustration" : style.id === "vintage" ? "vintage-distressed" : style.id === "line-art" ? "minimalist" : "retro",
    palette: colours.length ? colours : palette, complexity: "moderate", productType: input.productType, placement: input.placement, instructions: note,
  };
  const project = await repo.projects.insert({ id: uid("prj"), name, trendId: null, brief, createdAt: now, updatedAt: now });
  const id = uid("dsn");
  const imageUrl = await repo.saveImage(`${id}.png`, png, "image/png");
  const tags = ["upload", style.id !== "none" ? style.id : "", wantClear && transparent ? "transparent" : ""].filter(Boolean);
  const [inserted] = await repo.designs.insertMany([{
    id, projectId: project.id, name, prompt, brief, imageUrl, format: "png", width, height, transparent, provider, status: "approved", tags, createdAt: now, updatedAt: now,
  }]);
  await ensureWorkflow(repo, inserted.id);
  // Let the AI look at the result so the name and listing describe the actual art, not the file name.
  const userNamed = !!input.name?.trim() && input.name.trim() !== prettyName(input.filename);
  const design = await ensureDescribed(repo, inserted, { keepName: userNamed });
  return { design, warnings };
}

const FILE_CONCEPT = /^(Uploaded artwork: |.+ version of an uploaded photo$)/;

/**
 * For uploaded designs: has the AI look at the image and fills in a real name,
 * concept, on-image text, niche and keywords. Runs once per design (copies for
 * other products inherit it). Never fails the caller: without a vision model the
 * design is returned unchanged.
 */
export async function ensureDescribed(repo: Repository, design: Design, opts: { keepName?: boolean } = {}): Promise<Design> {
  if (!design.tags.includes("upload") || design.brief.described) return design;
  const ai = getAIProvider();
  let d;
  try {
    const { readArtwork } = await import("./artwork");
    const note = design.brief.instructions || (FILE_CONCEPT.test(design.brief.concept) ? "" : design.brief.concept);
    d = await ai.describeImage(await readArtwork(design), { productType: design.brief.productType, note: note || undefined });
  } catch (e) {
    console.warn("[uploads] couldn't describe image", design.id, e instanceof Error ? e.message : e);
    return design;
  }
  if (!d || !checkPromptSafety(d.name, d.concept, d.text).ok) return design;
  const suffix = design.name.match(/ · [^·]+$/)?.[0] ?? ""; // e.g. " · Phone case" on copies
  const brief: DesignBrief = { ...design.brief, concept: d.concept, text: d.text, niche: d.niche, audience: d.audience, style: d.style, described: true };
  const tags = [...new Set([...design.tags, ...d.keywords])].slice(0, 20);
  return (await repo.designs.update(design.id, { name: opts.keepName ? design.name : `${d.name}${suffix}`.slice(0, 120), brief, tags, updatedAt: nowISO() })) ?? design;
}

const prettyName = (filename: string) =>
  filename.replace(/\.[a-z0-9]+$/i, "").replace(/[_-]+/g, " ").replace(/\b(IMG|DSC|PXL|Screenshot)\b ?\d*/gi, "").replace(/\s+/g, " ").trim() || "Uploaded design";

async function hasTransparency(png: Buffer) {
  const sharp = (await import("sharp")).default;
  const { channels } = await sharp(png).stats();
  return (channels[3]?.min ?? 255) < 250;
}

/** Up to four dominant opaque colours, as #hex. */
async function mainColours(png: Buffer): Promise<string[]> {
  const sharp = (await import("sharp")).default;
  const { data } = await sharp(png).ensureAlpha().resize(24, 24, { fit: "fill" }).raw().toBuffer({ resolveWithObject: true });
  const buckets = new Map<string, number>();
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 128) continue;
    const k = [0, 1, 2].map((c) => Math.round(data[i + c] / 51) * 51).map((v) => v.toString(16).padStart(2, "0")).join("");
    buckets.set(k, (buckets.get(k) ?? 0) + 1);
  }
  return [...buckets.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k]) => `#${k}`);
}
