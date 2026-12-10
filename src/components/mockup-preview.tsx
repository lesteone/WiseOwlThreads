/* eslint-disable @next/next/no-img-element */
import { artworkShape, type ArtworkShape, type ProductType } from "@/lib/types";

/**
 * Placeholder product mockups drawn in SVG. Replace with provider-rendered
 * mockups (Printify/Printful) once an integration is connected.
 */
type Shape = { path: string; art: { x: number; y: number; w: number; h: number }; extra?: string };
const SHAPES: Partial<Record<ProductType, Shape>> = {
  tshirt: {
    path: "M150 40 L210 20 Q250 55 290 20 L350 40 L440 110 L395 180 L355 155 L355 470 L145 470 L145 155 L105 180 L60 110 Z",
    art: { x: 185, y: 110, w: 130, h: 156 },
  },
  tanktop: {
    path: "M175 30 L215 30 Q250 120 285 30 L325 30 Q330 120 370 160 L360 470 L140 470 L130 160 Q170 120 175 30 Z",
    art: { x: 185, y: 170, w: 130, h: 156 },
  },
  longsleeve: {
    path: "M150 40 L210 20 Q250 55 290 20 L350 40 L430 120 L460 400 L415 410 L370 190 L355 470 L145 470 L130 190 L85 410 L40 400 L70 120 Z",
    art: { x: 185, y: 110, w: 130, h: 156 },
  },
  sweatshirt: {
    path: "M150 45 L210 25 Q250 50 290 25 L350 45 L430 120 L455 400 L410 410 L370 190 L360 455 Q250 470 140 455 L130 190 L90 410 L45 400 L70 120 Z",
    art: { x: 185, y: 110, w: 130, h: 156 },
    extra: "M140 440 Q250 455 360 440 L360 458 Q250 472 140 458 Z",
  },
  hoodie: {
    path: "M150 70 Q170 10 250 10 Q330 10 350 70 L430 130 L455 400 L410 410 L370 200 L360 455 Q250 470 140 455 L130 200 L90 410 L45 400 L70 130 Z",
    art: { x: 185, y: 135, w: 130, h: 140 },
    extra: "M195 70 Q250 120 305 70 Q300 40 250 35 Q200 40 195 70 Z M230 95 L232 160 M270 95 L268 160 M175 330 L325 330 L335 410 L165 410 Z",
  },
  tumbler: {
    path: "M150 60 L350 60 L330 470 Q250 485 170 470 Z",
    art: { x: 175, y: 140, w: 150, h: 180 },
    extra: "M140 30 L360 30 L360 62 L140 62 Z",
  },
  mousepad: {
    path: "M40 120 Q40 100 60 100 L440 100 Q460 100 460 120 L460 380 Q460 400 440 400 L60 400 Q40 400 40 380 Z",
    art: { x: 170, y: 110, w: 160, h: 280 },
  },
  tote: {
    path: "M90 150 L410 150 L420 480 L80 480 Z",
    art: { x: 165, y: 200, w: 170, h: 220 },
    extra: "M170 150 Q170 40 250 40 Q330 40 330 150 L315 150 Q315 58 250 58 Q185 58 185 150 Z",
  },
};

/** Plain rounded panel for products without a drawn silhouette yet. */
const GENERIC: Record<ArtworkShape, Shape> = {
  wide: { path: "M40 130 Q40 110 60 110 L440 110 Q460 110 460 130 L460 370 Q460 390 440 390 L60 390 Q40 390 40 370 Z", art: { x: 60, y: 125, w: 380, h: 250 } },
  tall: { path: "M140 40 Q140 20 160 20 L340 20 Q360 20 360 40 L360 460 Q360 480 340 480 L160 480 Q140 480 140 460 Z", art: { x: 155, y: 60, w: 190, h: 380 } },
  square: { path: "M80 100 Q80 80 100 80 L400 80 Q420 80 420 100 L420 400 Q420 420 400 420 L100 420 Q80 420 80 400 Z", art: { x: 100, y: 100, w: 300, h: 300 } },
};

export function MockupPreview({ productType, color, artUrl, className }: { productType: ProductType; color: string; artUrl: string; className?: string }) {
  const s = SHAPES[productType] ?? GENERIC[artworkShape(productType)];
  const id = `shade-${productType}`;
  return (
    <svg viewBox="0 0 500 500" className={className} role="img" aria-label={`${productType} mockup`}>
      <defs>
        <linearGradient id={id} x1="0" x2="1" y1="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="0.14" />
          <stop offset="1" stopColor="#000" stopOpacity="0.16" />
        </linearGradient>
      </defs>
      <path d={s.path} fill={color} stroke="rgba(0,0,0,0.12)" strokeWidth="2" />
      {s.extra && <path d={s.extra} fill={color} stroke="rgba(0,0,0,0.18)" strokeWidth="2" />}
      <path d={s.path} fill={`url(#${id})`} />
      <image href={artUrl} x={s.art.x} y={s.art.y} width={s.art.w} height={s.art.h} preserveAspectRatio="xMidYMid meet" />
    </svg>
  );
}

const KNOWN_COLORS: Partial<Record<ProductType, { name: string; hex: string }[]>> = {
  tshirt: [
    { name: "White", hex: "#F8F8F6" }, { name: "Natural", hex: "#EFE7DA" }, { name: "Black", hex: "#1C1C1E" }, { name: "Heather Navy", hex: "#2E3A59" },
    { name: "Forest", hex: "#2F4A3A" }, { name: "Maroon", hex: "#5C1F2A" }, { name: "Sand", hex: "#D9C8A9" }, { name: "Sage", hex: "#A3B18A" },
  ],
  tanktop: [{ name: "Black", hex: "#1C1C1E" }, { name: "White", hex: "#F8F8F6" }, { name: "Sport Grey", hex: "#B7B8B6" }, { name: "Navy", hex: "#22304A" }, { name: "Red", hex: "#B3261E" }, { name: "Royal", hex: "#2851A3" }],
  longsleeve: [{ name: "Black", hex: "#1C1C1E" }, { name: "White", hex: "#F8F8F6" }, { name: "Sport Grey", hex: "#B7B8B6" }, { name: "Navy", hex: "#22304A" }, { name: "Light Blue", hex: "#A9C6E3" }, { name: "Light Pink", hex: "#F0C9D2" }],
  sweatshirt: [{ name: "Ash", hex: "#E3E3E0" }, { name: "Sand", hex: "#D9C8A9" }, { name: "Black", hex: "#1C1C1E" }, { name: "Navy", hex: "#22304A" }, { name: "Dusty Rose", hex: "#C9A3A0" }, { name: "Forest", hex: "#2F4A3A" }],
  hoodie: [{ name: "Black", hex: "#1C1C1E" }, { name: "Sport Grey", hex: "#B7B8B6" }, { name: "Navy", hex: "#22304A" }, { name: "Military Green", hex: "#5B6447" }, { name: "White", hex: "#F8F8F6" }],
  tumbler: [{ name: "White", hex: "#F4F4F2" }, { name: "Black", hex: "#222225" }, { name: "Stainless", hex: "#C7CACC" }, { name: "Blush", hex: "#EBC8C4" }],
  mousepad: [{ name: "White base", hex: "#FAFAFA" }, { name: "Black base", hex: "#1F1F22" }],
  tote: [{ name: "Natural", hex: "#EFE7DA" }, { name: "Black", hex: "#1C1C1E" }, { name: "Navy", hex: "#22304A" }],
};

const DEFAULT_COLORS = [{ name: "White", hex: "#F8F8F6" }, { name: "Black", hex: "#1C1C1E" }];
/** Preview colours per product (placeholder mockups only; Printify renders the real ones). */
export const COLOR_VARIANTS = new Proxy({} as Record<ProductType, { name: string; hex: string }[]>, {
  get: (_, key) => KNOWN_COLORS[key as ProductType] ?? DEFAULT_COLORS,
});
