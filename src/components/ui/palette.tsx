import { cn } from "./cn";

export function PaletteSwatches({ colors, size = "md", className }: { colors: string[]; size?: "sm" | "md"; className?: string }) {
  return (
    <div className={cn("flex -space-x-1", className)}>
      {colors.map((c, i) => (
        <span key={i} title={c} className={cn("rounded-full ring-2 ring-white", size === "sm" ? "size-4" : "size-6")} style={{ background: c }} />
      ))}
    </div>
  );
}
