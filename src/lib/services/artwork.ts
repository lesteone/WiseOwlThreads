import "server-only";
import { promises as fs } from "fs";
import path from "path";
import { IMAGE_DIR } from "../db/local";
import type { Design } from "../types";
import { UserFacingError } from "./designs";

/** Reads a design's original artwork bytes from local storage or Supabase Storage. */
export async function readArtwork(design: Design): Promise<Buffer> {
  if (design.imageUrl.startsWith("/api/images/")) {
    return fs.readFile(path.join(IMAGE_DIR, path.basename(design.imageUrl)));
  }
  const res = await fetch(design.imageUrl, { cache: "no-store" });
  if (!res.ok) throw new UserFacingError("Could not fetch artwork from storage", 502);
  return Buffer.from(await res.arrayBuffer());
}

/** Print-ready transparent PNG. SVG artwork is rasterised at the design's native size. */
export async function artworkAsPng(design: Design): Promise<Buffer> {
  const data = await readArtwork(design);
  if (design.format === "png") return data;
  const sharp = (await import("sharp")).default;
  return sharp(data, { density: 72 })
    .resize(design.width, design.height, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toBuffer();
}

/**
 * Removes the empty transparent border around the artwork, so print placement
 * sizes the design itself (not its padding) to the print area. Only trims when
 * the corners are transparent, so full-bleed art with a solid background is
 * left alone.
 */
export async function trimTransparent(png: Buffer): Promise<Buffer> {
  const sharp = (await import("sharp")).default;
  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const alphaAt = (x: number, y: number) => data[(y * info.width + x) * info.channels + 3];
  const w = info.width - 1;
  const h = info.height - 1;
  if (![alphaAt(0, 0), alphaAt(w, 0), alphaAt(0, h), alphaAt(w, h)].every((a) => a < 8)) return png;
  try {
    const trimmed = await sharp(png).trim({ threshold: 10 }).png().toBuffer({ resolveWithObject: true });
    // A small safety margin so nothing touches the print-area edge.
    const pad = Math.round(Math.max(trimmed.info.width, trimmed.info.height) * 0.02);
    return await sharp(trimmed.data).extend({ top: pad, bottom: pad, left: pad, right: pad, background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer();
  } catch {
    return png; // nothing to trim (e.g. fully transparent)
  }
}

/** Print file sent to Printify: PNG, with empty transparent margins removed. */
export async function printReadyPng(design: Design): Promise<Buffer> {
  return trimTransparent(await artworkAsPng(design));
}
