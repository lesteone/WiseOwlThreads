import "server-only";

/**
 * Chroma-key background removal for image models that can't output a
 * transparent background. The model is asked to paint the design on a flat
 * key colour that is far from the design's palette; here every pixel close to
 * that colour becomes transparent, with a soft ramp for anti-aliased edges and
 * colour de-spill so edges don't keep a green/magenta fringe.
 */

const CANDIDATES = [
  { name: "pure green", hex: "#00FF00" },
  { name: "pure magenta", hex: "#FF00FF" },
  { name: "pure blue", hex: "#0000FF" },
  { name: "pure cyan", hex: "#00FFFF" },
];

const rgb = (hex: string): [number, number, number] => {
  const h = hex.replace("#", "");
  const full = h.length === 3 ? [...h].map((c) => c + c).join("") : h.slice(0, 6);
  return [parseInt(full.slice(0, 2), 16), parseInt(full.slice(2, 4), 16), parseInt(full.slice(4, 6), 16)];
};
const dist = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** The key colour farthest from every colour in the design's palette. */
export function pickKeyColor(palette: string[]) {
  const pal = palette.filter((c) => /^#?[0-9a-f]{3,8}$/i.test(c)).map(rgb);
  if (!pal.length) return CANDIDATES[0];
  return CANDIDATES.map((c) => ({ c, d: Math.min(...pal.map((p) => dist(p, rgb(c.hex)))) })).sort((a, b) => b.d - a.d)[0].c;
}

export const keyedBackgroundPrompt = (key: { name: string; hex: string }) =>
  `Place the design on a perfectly flat, solid ${key.name} (${key.hex}) background that fills the entire canvas edge to edge: no gradient, no shadow, no texture, no vignette, no frame. Do not use ${key.name} or similar colours anywhere in the design itself.`;

/** Returns a PNG with the key-coloured background made transparent. */
export async function removeKeyedBackground(png: Buffer, keyHex: string): Promise<Buffer> {
  return (await removeBackground(png, keyHex, false)).data;
}

/**
 * For uploaded artwork/photos on a plain (white, black or any flat) background:
 * removes the uniform colour around the subject, only where it touches the
 * edges, so the same colour inside the design survives. Leaves the image
 * untouched (removed = false) if the border isn't a flat colour.
 */
export async function removePlainBackground(png: Buffer): Promise<{ data: Buffer; removed: boolean }> {
  return removeBackground(png, null, true);
}

async function removeBackground(png: Buffer, keyHex: string | null, edgeOnly: boolean): Promise<{ data: Buffer; removed: boolean }> {
  const sharp = (await import("sharp")).default;
  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width: w, height: h, channels } = info;

  // The model rarely hits the exact hex: measure the real background from the border.
  const border: number[][] = [];
  const step = Math.max(1, Math.floor((w + h) / 400));
  for (let x = 0; x < w; x += step) for (const y of [0, 1, h - 2, h - 1]) border.push(px(x, y));
  for (let y = 0; y < h; y += step) for (const x of [0, 1, w - 2, w - 1]) border.push(px(x, y));
  // If the model ignored the requested colour but still painted a flat background,
  // use whatever uniform colour fills the border.
  // Already transparent around the edges (e.g. an uploaded PNG cut-out): nothing to do.
  const opaque = border.filter((p) => p[3] > 200);
  if (opaque.length < border.length * 0.5) return { data: png, removed: false };
  const borderMedian = median3(opaque);
  const uniform = opaque.filter((p) => dist(p, borderMedian) < 40).length > opaque.length * (edgeOnly ? 0.8 : 0.6);
  const requested = keyHex ? rgb(keyHex) : null;
  const near = requested ? opaque.filter((p) => dist(p, requested) < 160) : [];
  const asRequested = !edgeOnly && !!requested && dist(borderMedian, requested) < 160;
  const key = uniform ? borderMedian : near.length > border.length * 0.3 ? median3(near) : null;
  if (!key) return { data: png, removed: false }; // no flat background found: leave the image untouched rather than damage it

  const T_CLEAR = 55; // closer than this to the key: fully transparent
  const T_EDGE = 125; // between the two: partially transparent edge
  // With the requested key colour (absent from the design by instruction) every
  // matching pixel is background, including holes inside letters. If the model
  // chose another colour (e.g. white), only remove background connected to the
  // edges so white/cream parts of the design survive.
  const mask = asRequested ? null : edgeConnected(w, h, (i) => dist([data[i * channels], data[i * channels + 1], data[i * channels + 2]], key) < T_EDGE);
  for (let i = 0; i < w * h; i++) {
    if (mask && !mask[i]) continue;
    const o = i * channels;
    const p = [data[o], data[o + 1], data[o + 2]];
    const d = dist(p, key);
    if (d >= T_EDGE) continue;
    if (d <= T_CLEAR) {
      data[o + 3] = 0;
      continue;
    }
    const a = (d - T_CLEAR) / (T_EDGE - T_CLEAR); // 0..1
    data[o + 3] = Math.round(data[o + 3] * a);
    // De-spill: remove the key colour's contribution from the edge pixel.
    for (let c = 0; c < 3; c++) data[o + c] = Math.max(0, Math.min(255, Math.round((p[c] - (1 - a) * key[c]) / a)));
  }
  if (edgeOnly) {
    // Nearly everything cleared means there was no real subject to keep: don't hand back an empty image.
    let left = 0;
    for (let i = 0; i < w * h; i++) if (data[i * channels + 3] > 128) left++;
    if (left < w * h * 0.03) return { data: png, removed: false };
  }
  return { data: await sharp(data, { raw: { width: w, height: h, channels } }).png().toBuffer(), removed: true };

  function px(x: number, y: number) {
    const o = (y * w + x) * channels;
    return [data[o], data[o + 1], data[o + 2], data[o + 3]];
  }
}

/** Flood fill from the image border over pixels where `inside(i)` is true. */
function edgeConnected(w: number, h: number, inside: (i: number) => boolean): Uint8Array {
  const seen = new Uint8Array(w * h);
  const stack: number[] = [];
  const push = (i: number) => { if (!seen[i] && inside(i)) { seen[i] = 1; stack.push(i); } };
  for (let x = 0; x < w; x++) { push(x); push((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { push(y * w); push(y * w + w - 1); }
  while (stack.length) {
    const i = stack.pop()!;
    const x = i % w;
    if (x > 0) push(i - 1);
    if (x < w - 1) push(i + 1);
    if (i >= w) push(i - w);
    if (i < w * (h - 1)) push(i + w);
  }
  return seen;
}

function median3(points: number[][]) {
  return [0, 1, 2].map((c) => {
    const v = points.map((p) => p[c]).sort((a, b) => a - b);
    return v[Math.floor(v.length / 2)];
  });
}
