/* eslint-disable @next/next/no-img-element */
import { cn } from "./cn";

/** Displays transparent artwork on a checkerboard (or a solid garment color). */
export function Artwork({ src, alt, className, bg, dark }: { src: string; alt: string; className?: string; bg?: string; dark?: boolean }) {
  return (
    <div className={cn("relative overflow-hidden", !bg && (dark ? "checker-dark" : "checker"), className)} style={bg ? { background: bg } : undefined}>
      <img src={src} alt={alt} loading="lazy" className="absolute inset-0 h-full w-full object-contain p-[6%]" />
    </div>
  );
}
