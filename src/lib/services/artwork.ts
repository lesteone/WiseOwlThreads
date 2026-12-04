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
