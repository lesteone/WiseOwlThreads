import type { DesignBrief } from "../types";
import { hashString, pick, seededRandom } from "../utils";

/**
 * Procedural SVG artwork generator used when no image API is configured.
 * Output is a transparent, print-sized vector (4500×5400 = 15×18in @ 300 DPI),
 * clearly a placeholder — but structured per style so the workflow can be
 * exercised end-to-end (gallery → library → listing → mockups).
 */

export const PRINT_W = 4500;
export const PRINT_H = 5400;
const CX = PRINT_W / 2;

const FONTS = {
  slab: "'Rockwell', 'Roboto Slab', 'Georgia', serif",
  serif: "'Playfair Display', 'Georgia', 'Times New Roman', serif",
  blackletter: "'UnifrakturMaguntia', 'Old English Text MT', 'Georgia', serif",
  condensed: "'Bebas Neue', 'Oswald', 'Impact', 'Arial Narrow', sans-serif",
  heavy: "'Arial Black', 'Helvetica Neue', 'Impact', sans-serif",
  sans: "'Inter', 'Helvetica Neue', 'Arial', sans-serif",
  rounded: "'Nunito', 'Varela Round', 'Arial Rounded MT Bold', 'Arial', sans-serif",
};

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function normalizePalette(p: string[]): string[] {
  const valid = p.filter((c) => /^#[0-9a-f]{3,8}$/i.test(c));
  const base = valid.length >= 2 ? valid : ["#F2E8CF", "#E07A5F", "#3D405B", "#81B29A"];
  while (base.length < 4) base.push(base[base.length % 2]);
  return base;
}

function luminance(hex: string) {
  let h = hex.replace("#", "");
  if (h.length === 3) h = h.split("").map((c) => c + c).join("");
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function splitText(text: string, maxLines = 3): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return ["MERCHFLOW"];
  if (words.length <= maxLines) return words.length === 1 ? words : balance(words, Math.min(2, words.length));
  return balance(words, maxLines);
}
function balance(words: string[], lines: number): string[] {
  const total = words.join(" ").length;
  const target = total / lines;
  const out: string[] = [];
  let cur = "";
  for (const w of words) {
    if (cur && (cur + " " + w).length > target * 1.15 && out.length < lines - 1) {
      out.push(cur);
      cur = w;
    } else cur = cur ? cur + " " + w : w;
  }
  if (cur) out.push(cur);
  return out;
}

/** font size that fits `str` into `width` given an average glyph width ratio */
const fit = (str: string, width: number, ratio = 0.6, max = 900) => Math.min(max, width / Math.max(1, str.length * ratio));

// ── icon primitives ───────────────────────────────────────────
function mountains(cx: number, base: number, w: number, c1: string, c2: string, snow: string) {
  const h = w * 0.42;
  const l = cx - w / 2;
  return `
  <polygon points="${l},${base} ${l + w * 0.32},${base - h * 0.75} ${l + w * 0.62},${base}" fill="${c2}"/>
  <polygon points="${l + w * 0.22},${base} ${l + w * 0.55},${base - h} ${l + w},${base}" fill="${c1}"/>
  <polygon points="${l + w * 0.55},${base - h} ${l + w * 0.47},${base - h * 0.8} ${l + w * 0.52},${base - h * 0.84} ${l + w * 0.56},${base - h * 0.77} ${l + w * 0.63},${base - h * 0.82}" fill="${snow}"/>`;
}
function pine(x: number, base: number, h: number, c: string) {
  const w = h * 0.42;
  return `<polygon points="${x},${base - h} ${x - w / 2},${base - h * 0.1} ${x + w / 2},${base - h * 0.1}" fill="${c}"/><rect x="${x - h * 0.03}" y="${base - h * 0.12}" width="${h * 0.06}" height="${h * 0.12}" fill="${c}"/>`;
}
function sun(cx: number, cy: number, r: number, c: string, rays = 16) {
  let s = `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${c}"/>`;
  for (let i = 0; i < rays; i++) {
    const a = (i / rays) * Math.PI * 2;
    const x1 = cx + Math.cos(a) * r * 1.2, y1 = cy + Math.sin(a) * r * 1.2;
    const x2 = cx + Math.cos(a) * r * 1.6, y2 = cy + Math.sin(a) * r * 1.6;
    s += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${c}" stroke-width="${r * 0.12}" stroke-linecap="round"/>`;
  }
  return s;
}
function star(cx: number, cy: number, r: number, c: string) {
  let pts = "";
  for (let i = 0; i < 10; i++) {
    const rr = i % 2 === 0 ? r : r * 0.42;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    pts += `${cx + Math.cos(a) * rr},${cy + Math.sin(a) * rr} `;
  }
  return `<polygon points="${pts.trim()}" fill="${c}"/>`;
}
function moon(cx: number, cy: number, r: number, c: string) {
  return `<path d="M ${cx + r * 0.3} ${cy - r} A ${r} ${r} 0 1 0 ${cx + r * 0.3} ${cy + r} A ${r * 0.78} ${r * 0.78} 0 1 1 ${cx + r * 0.3} ${cy - r} Z" fill="${c}"/>`;
}
function cactus(cx: number, base: number, h: number, c: string) {
  const w = h * 0.16;
  return `<g fill="${c}">
    <rect x="${cx - w / 2}" y="${base - h}" width="${w}" height="${h}" rx="${w / 2}"/>
    <rect x="${cx - w * 2}" y="${base - h * 0.62}" width="${w * 0.8}" height="${h * 0.34}" rx="${w * 0.4}"/>
    <rect x="${cx - w * 2}" y="${base - h * 0.36}" width="${w * 1.8}" height="${w * 0.8}" rx="${w * 0.4}"/>
    <rect x="${cx + w * 1.2}" y="${base - h * 0.78}" width="${w * 0.8}" height="${h * 0.36}" rx="${w * 0.4}"/>
    <rect x="${cx + w * 0.2}" y="${base - h * 0.5}" width="${w * 1.8}" height="${w * 0.8}" rx="${w * 0.4}"/></g>`;
}
function kawaii(cx: number, cy: number, r: number, body: string, ink: string, blush: string) {
  return `<g>
    <path d="M ${cx - r} ${cy + r * 0.6} Q ${cx - r * 1.1} ${cy - r * 0.9} ${cx} ${cy - r} Q ${cx + r * 1.1} ${cy - r * 0.9} ${cx + r} ${cy + r * 0.6} Q ${cx} ${cy + r * 1.05} ${cx - r} ${cy + r * 0.6} Z" fill="${body}" stroke="${ink}" stroke-width="${r * 0.06}"/>
    <circle cx="${cx - r * 0.35}" cy="${cy}" r="${r * 0.09}" fill="${ink}"/>
    <circle cx="${cx + r * 0.35}" cy="${cy}" r="${r * 0.09}" fill="${ink}"/>
    <ellipse cx="${cx - r * 0.58}" cy="${cy + r * 0.2}" rx="${r * 0.14}" ry="${r * 0.08}" fill="${blush}"/>
    <ellipse cx="${cx + r * 0.58}" cy="${cy + r * 0.2}" rx="${r * 0.14}" ry="${r * 0.08}" fill="${blush}"/>
    <path d="M ${cx - r * 0.12} ${cy + r * 0.15} Q ${cx} ${cy + r * 0.3} ${cx + r * 0.12} ${cy + r * 0.15}" stroke="${ink}" stroke-width="${r * 0.05}" fill="none" stroke-linecap="round"/>
  </g>`;
}

function arcText(id: string, text: string, cx: number, cy: number, r: number, size: number, fill: string, font: string, top = true, extra = "") {
  const d = top
    ? `M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`
    : `M ${cx - r} ${cy} A ${r} ${r} 0 0 0 ${cx + r} ${cy}`;
  return `<path id="${id}" d="${d}" fill="none"/>
  <text font-family="${font}" font-size="${size}" fill="${fill}" font-weight="800" letter-spacing="${size * 0.08}" text-anchor="middle" ${extra}>
    <textPath href="#${id}" startOffset="50%">${esc(text)}</textPath></text>`;
}

function textLines(lines: string[], y: number, width: number, font: string, fill: string, opts: { ratio?: number; gap?: number; weight?: number; stroke?: string; strokeW?: number; spacing?: number; max?: number } = {}) {
  let out = "";
  let cy = y;
  for (const line of lines) {
    const size = fit(line, width, opts.ratio ?? 0.62, opts.max ?? 900);
    cy += size * 0.82;
    const stroke = opts.stroke ? `stroke="${opts.stroke}" stroke-width="${opts.strokeW ?? size * 0.06}" paint-order="stroke" stroke-linejoin="round"` : "";
    out += `<text x="${CX}" y="${cy}" font-family="${font}" font-size="${size}" font-weight="${opts.weight ?? 900}" fill="${fill}" text-anchor="middle" letter-spacing="${(opts.spacing ?? 0) * size}" ${stroke}>${esc(line)}</text>`;
    cy += size * (opts.gap ?? 0.22);
  }
  return { svg: out, bottom: cy };
}

function distressMask(id: string, r: () => number, density: number) {
  let holes = "";
  for (let i = 0; i < density; i++) {
    const x = r() * PRINT_W, y = r() * PRINT_H;
    const rad = 4 + r() * 26;
    holes += `<circle cx="${x.toFixed(0)}" cy="${y.toFixed(0)}" r="${rad.toFixed(1)}" fill="black"/>`;
  }
  for (let i = 0; i < density / 12; i++) {
    const x = r() * PRINT_W, y = r() * PRINT_H;
    holes += `<rect x="${x.toFixed(0)}" y="${y.toFixed(0)}" width="${(80 + r() * 400).toFixed(0)}" height="${(4 + r() * 12).toFixed(0)}" fill="black" transform="rotate(${(r() * 30 - 15).toFixed(1)} ${x.toFixed(0)} ${y.toFixed(0)})"/>`;
  }
  return `<mask id="${id}"><rect width="${PRINT_W}" height="${PRINT_H}" fill="white"/>${holes}</mask>`;
}

// ── main ───────────────────────────────────────────────────────
export function generateMockArtwork(brief: DesignBrief, variation: number, seedSalt = ""): string {
  const seed = hashString(`${brief.concept}|${brief.text}|${brief.style}|${variation}|${seedSalt}`);
  const r = seededRandom(seed);
  // Assign palette roles by luminance so text stays legible:
  // c1 = lightest (fills), c3 = darkest (ink/outlines), c2/c4 = accents (swapped per variation).
  const byLum = [...normalizePalette(brief.palette)].sort((a, b) => luminance(a) - luminance(b));
  const c3 = byLum[0], c1 = byLum[byLum.length - 1];
  const accents = byLum.slice(1, -1);
  const c2 = accents[variation % accents.length] ?? c3;
  const c4 = accents[(variation + 1) % accents.length] ?? c2;
  const raw = brief.text?.trim() || brief.concept.split(/[.,]/)[0].slice(0, 28) || "MerchFlow";
  const upper = raw.toUpperCase();
  const lines = splitText(upper, brief.complexity === "simple" ? 2 : 3);
  const sub = (brief.niche || brief.audience || "").toUpperCase().slice(0, 28);
  const detailed = brief.complexity === "detailed";
  let body = "";
  let defs = "";
  let distress = false;

  switch (brief.style) {
    case "vintage-distressed":
    case "nature": {
      distress = brief.style === "vintage-distressed";
      const cy = 2200, R = 1500;
      body += `<circle cx="${CX}" cy="${cy}" r="${R}" fill="${c1}"/>`;
      body += `<circle cx="${CX}" cy="${cy}" r="${R * 0.88}" fill="none" stroke="${c3}" stroke-width="40"/>`;
      body += `<clipPath id="inner"><circle cx="${CX}" cy="${cy}" r="${R * 0.86}"/></clipPath>`;
      body += `<g clip-path="url(#inner)">${sun(CX, cy - 250, 380, c2, detailed ? 24 : 14)}${mountains(CX, cy + 900, 3000, c3, c4, c1)}`;
      if (brief.style === "nature" || detailed) for (let i = 0; i < 6; i++) body += pine(CX - 1100 + i * 440 + r() * 80, cy + 1000, 500 + r() * 300, c3);
      body += `</g>`;
      body += arcText("arcTop", lines[0], CX, cy, R * 1.08, fit(lines[0], 2600, 0.7, 420), c3, FONTS.slab);
      const t = textLines(lines.slice(1).length ? lines.slice(1) : [sub || "EST. 2026"], cy + R + 180, 3600, FONTS.slab, c3, { max: 560, ratio: 0.66 });
      body += t.svg;
      body += `<text x="${CX}" y="${t.bottom + 260}" font-family="${FONTS.sans}" font-size="200" font-weight="700" letter-spacing="60" fill="${c2}" text-anchor="middle">${esc(sub || "EST. 2026")}</text>`;
      break;
    }
    case "retro": {
      const cy = 2000, R = 1300;
      body += `<clipPath id="half"><rect x="0" y="0" width="${PRINT_W}" height="${cy + R * 0.25}"/></clipPath>`;
      body += `<g clip-path="url(#half)"><circle cx="${CX}" cy="${cy}" r="${R}" fill="${c2}"/>`;
      const stripes = [c1, c3, c4, c1, c3];
      for (let i = 0; i < 5; i++) body += `<rect x="${CX - R}" y="${cy - R * 0.05 + i * 140 - 400}" width="${R * 2}" height="${70 + i * 10}" fill="${stripes[i]}"/>`;
      body += `</g>`;
      const t = textLines(lines, cy + R * 0.35, 3900, FONTS.heavy, c1, { stroke: c3, strokeW: 70, max: 820 });
      body += `<g transform="translate(40,40)" opacity="1">${textLines(lines, cy + R * 0.35, 3900, FONTS.heavy, c3, { max: 820 }).svg}</g>` + t.svg;
      break;
    }
    case "western": {
      const cy = 2500;
      body += arcText("arcTop", lines[0], CX, cy, 1700, fit(lines[0], 3000, 0.72, 520), c2, FONTS.slab, true, `stroke="${c3}" stroke-width="30" paint-order="stroke"`);
      body += cactus(CX, cy + 600, 1500, c4);
      body += star(CX - 1300, cy - 200, 220, c2) + star(CX + 1300, cy - 200, 220, c2);
      body += `<rect x="${CX - 1900}" y="${cy + 620}" width="3800" height="40" fill="${c3}"/>`;
      body += `<rect x="${CX - 1900}" y="${cy + 700}" width="3800" height="${lines.length > 1 ? 700 : 400}" rx="60" fill="${c3}"/>`;
      const rest = lines.slice(1).join(" ") || sub || "HOWDY";
      body += textLines([rest], cy + 770, 3400, FONTS.slab, c1, { max: 480 }).svg;
      break;
    }
    case "minimalist": {
      const cy = 2100;
      const icon = pick(["circle", "mountain", "wave"], r);
      if (icon === "circle") body += `<circle cx="${CX}" cy="${cy}" r="600" fill="none" stroke="${c3}" stroke-width="50"/><circle cx="${CX + 200}" cy="${cy - 200}" r="140" fill="${c2}"/>`;
      if (icon === "mountain") body += `<polyline points="${CX - 800},${cy + 400} ${CX - 200},${cy - 400} ${CX + 150},${cy + 50} ${CX + 400},${cy - 200} ${CX + 800},${cy + 400}" fill="none" stroke="${c3}" stroke-width="50" stroke-linejoin="round"/>`;
      if (icon === "wave") for (let i = 0; i < 3; i++) body += `<path d="M ${CX - 800} ${cy + i * 220 - 200} q 200 -160 400 0 t 400 0 t 400 0 t 400 0" fill="none" stroke="${i === 1 ? c2 : c3}" stroke-width="45" stroke-linecap="round"/>`;
      body += `<text x="${CX}" y="${cy + 1100}" font-family="${FONTS.sans}" font-size="${fit(raw, 3200, 0.75, 260)}" font-weight="500" letter-spacing="${fit(raw, 3200, 0.75, 260) * 0.35}" fill="${c3}" text-anchor="middle">${esc(upper)}</text>`;
      break;
    }
    case "streetwear": {
      distress = r() > 0.5;
      let y = 900;
      lines.forEach((ln, i) => {
        const size = fit(ln, 3900, 0.6, 1200);
        y += size * 0.9;
        if (i === 0) body += `<text x="${CX}" y="${y + 120}" font-family="${FONTS.condensed}" font-size="${size}" font-weight="900" fill="none" stroke="${c2}" stroke-width="18" text-anchor="middle">${esc(ln)}</text>`;
        body += `<text x="${CX}" y="${y}" font-family="${FONTS.condensed}" font-size="${size}" font-weight="900" fill="${i % 2 ? c2 : c3}" text-anchor="middle">${esc(ln)}</text>`;
        y += size * 0.1;
      });
      body += `<rect x="${CX - 1600}" y="${y + 200}" width="3200" height="260" fill="${c2}"/>`;
      body += `<text x="${CX}" y="${y + 390}" font-family="${FONTS.sans}" font-size="150" font-weight="800" letter-spacing="40" fill="${c3}" text-anchor="middle">${esc((sub || "WORLDWIDE") + " · 2026")}</text>`;
      break;
    }
    case "gothic": {
      const cy = 2000;
      body += moon(CX, cy, 900, c2);
      for (let i = 0; i < (detailed ? 14 : 7); i++) body += star(CX - 1800 + r() * 3600, cy - 1200 + r() * 1700, 40 + r() * 90, c4);
      body += `<path d="M ${CX - 1900} ${cy + 1100} Q ${CX} ${cy + 850} ${CX + 1900} ${cy + 1100}" fill="none" stroke="${c2}" stroke-width="24"/>`;
      body += textLines(lines, cy + 1150, 3800, FONTS.blackletter, c3, { max: 760, ratio: 0.58, weight: 700 }).svg;
      break;
    }
    case "funny-sarcastic":
    case "typography": {
      const fonts = brief.style === "typography" ? [FONTS.serif, FONTS.condensed, FONTS.heavy] : [FONTS.heavy, FONTS.heavy, FONTS.rounded];
      let y = 1100;
      lines.forEach((ln, i) => {
        const size = fit(ln, 3800, i === 1 ? 0.66 : 0.68, 1000);
        y += size * 0.85;
        const italic = brief.style === "typography" && i === 0 ? `font-style="italic"` : "";
        body += `<text x="${CX}" y="${y}" font-family="${fonts[i % fonts.length]}" font-size="${size}" font-weight="900" ${italic} fill="${[c3, c2, c4][i % 3]}" text-anchor="middle">${esc(ln)}</text>`;
        y += size * 0.2;
      });
      if (brief.style === "funny-sarcastic") {
        body += `<g transform="translate(${CX + 1300},${y + 250}) rotate(-12)"><rect x="-500" y="-160" width="1000" height="320" rx="160" fill="${c2}"/><text y="70" font-family="${FONTS.rounded}" font-size="170" font-weight="900" fill="${c3}" text-anchor="middle">LOL. NO.</text></g>`;
      } else {
        body += `<line x1="${CX - 1500}" y1="${y + 150}" x2="${CX + 1500}" y2="${y + 150}" stroke="${c2}" stroke-width="30"/>`;
      }
      break;
    }
    case "varsity": {
      const cy = 2600;
      body += arcText("arcTop", lines[0], CX, cy, 1800, fit(lines[0], 3400, 0.72, 760), c1, FONTS.slab, true, `stroke="${c3}" stroke-width="60" paint-order="stroke"`);
      const num = String(Math.floor(r() * 90) + 10);
      body += `<text x="${CX}" y="${cy + 900}" font-family="${FONTS.slab}" font-size="1800" font-weight="900" fill="${c2}" stroke="${c3}" stroke-width="70" paint-order="stroke" text-anchor="middle">${num}</text>`;
      body += `<text x="${CX}" y="${cy + 1350}" font-family="${FONTS.sans}" font-size="200" font-weight="800" letter-spacing="80" fill="${c3}" text-anchor="middle">${esc(lines.slice(1).join(" ") || sub || "ATHLETIC DEPT")}</text>`;
      break;
    }
    case "cute-illustration": {
      const cy = 2000;
      body += kawaii(CX, cy, 950, c1, c3, c2);
      for (let i = 0; i < 6; i++) body += `<circle cx="${CX - 1700 + r() * 3400}" cy="${cy - 1300 + r() * 600}" r="${40 + r() * 60}" fill="${c4}"/>`;
      body += textLines(splitText(raw, 2), cy + 1150, 3700, FONTS.rounded, c3, { max: 600, ratio: 0.58 }).svg;
      break;
    }
    case "abstract":
    default: {
      for (let i = 0; i < (detailed ? 16 : 9); i++) {
        const x = 700 + r() * 3100, y = 700 + r() * 2800, s = 200 + r() * 700;
        const col = [c1, c2, c3, c4][i % 4];
        const kind = Math.floor(r() * 3);
        if (kind === 0) body += `<circle cx="${x}" cy="${y}" r="${s / 2}" fill="${col}" opacity="0.92"/>`;
        if (kind === 1) body += `<rect x="${x}" y="${y}" width="${s}" height="${s * 0.5}" fill="${col}" transform="rotate(${r() * 90} ${x} ${y})"/>`;
        if (kind === 2) body += `<path d="M ${x} ${y} a ${s / 2} ${s / 2} 0 0 1 ${s} 0" fill="none" stroke="${col}" stroke-width="70" stroke-linecap="round"/>`;
      }
      body += textLines([upper], 4300, 3600, FONTS.sans, c3, { max: 300, weight: 600, spacing: 0.3, ratio: 0.9 }).svg;
    }
  }

  if (distress) defs += distressMask("distress", r, detailed ? 2600 : 1600);
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${PRINT_W}" height="${PRINT_H}" viewBox="0 0 ${PRINT_W} ${PRINT_H}">
<title>${esc(raw)} — MerchFlow placeholder artwork</title>
<defs>${defs}</defs>
<g${distress ? ' mask="url(#distress)"' : ""}>${body}</g>
</svg>`;
}
