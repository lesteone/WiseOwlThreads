"use client";
import { BookImage, Eraser, FileText, Gauge, Layers, LayoutGrid, Megaphone, Menu, Package, Radar, Rocket, Settings, Shirt, Sparkles, Store, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { cn } from "../ui/cn";

export const NAV = [
  { href: "/", label: "Dashboard", icon: Gauge },
  { href: "/trends", label: "Trend Radar", icon: Radar },
  { href: "/studio", label: "Design Studio", icon: Sparkles },
  { href: "/batch", label: "Batch Builder", icon: Layers },
  { href: "/designs", label: "My Designs", icon: BookImage },
  { href: "/listings", label: "Listing Builder", icon: FileText },
  { href: "/mockups", label: "Mockup Studio", icon: Shirt },
  { href: "/launch", label: "Product Launch", icon: Rocket },
  { href: "/products", label: "Products", icon: Package },
  { href: "/shop", label: "Etsy Shop", icon: Store },
  { href: "/social", label: "Social Planner", icon: Megaphone },
  { href: "/cleanup", label: "Clean up", icon: Eraser },
  { href: "/settings", label: "Settings", icon: Settings },
];

interface Props {
  aiMode: "live" | "mock";
  storage: "local" | "supabase";
  demo?: boolean;
  userEmail?: string | null;
  signOut?: () => Promise<void>;
}

function Brand() {
  return (
    <Link href="/" className="flex items-center gap-2.5 px-2">
      <span className="flex size-8 items-center justify-center rounded-xl bg-gradient-to-br from-brand-400 via-brand-600 to-fuchsia-500 shadow-lg shadow-brand-600/30">
        <LayoutGrid className="size-4 text-white" />
      </span>
      <span className="font-display text-[15px] font-semibold tracking-tight text-white">
        MerchFlow <span className="text-zinc-400">Studio</span>
      </span>
    </Link>
  );
}

function NavList({ onNavigate }: { onNavigate?: () => void }) {
  const path = usePathname();
  return (
    <nav className="flex flex-col gap-0.5">
      {NAV.map(({ href, label, icon: Icon }) => {
        const active = href === "/" ? path === "/" : path.startsWith(href);
        return (
          <Link
            key={href}
            href={href}
            onClick={onNavigate}
            className={cn(
              "group flex items-center gap-3 rounded-xl px-3 py-2 text-[13.5px] font-medium transition-colors",
              active ? "bg-white/10 text-white" : "text-zinc-400 hover:bg-white/5 hover:text-zinc-100",
            )}
          >
            <Icon className={cn("size-[18px]", active ? "text-brand-400" : "text-zinc-500 group-hover:text-zinc-300")} />
            {label}
          </Link>
        );
      })}
    </nav>
  );
}

function Footer({ aiMode, storage, demo, userEmail, signOut }: Props) {
  return (
    <div className="space-y-3">
      <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3 text-[11.5px] leading-relaxed text-zinc-400">
        <div className="flex items-center justify-between">
          <span>AI generation</span>
          <span className={cn("font-medium", aiMode === "live" ? "text-emerald-400" : "text-amber-300")}>{aiMode === "live" ? "Live · OpenAI" : "Simulated"}</span>
        </div>
        <div className="mt-1 flex items-center justify-between">
          <span>Data</span>
          <span className="font-medium text-zinc-200">{storage === "supabase" ? "Supabase" : demo ? <span className="text-amber-300">Temporary (demo)</span> : "Local file"}</span>
        </div>
      </div>
      {userEmail && (
        <div className="flex items-center justify-between gap-2 px-1 text-xs text-zinc-400">
          <span className="truncate">{userEmail}</span>
          {signOut && (
            <form action={signOut}>
              <button className="text-zinc-300 hover:text-white">Sign out</button>
            </form>
          )}
        </div>
      )}
    </div>
  );
}

export function Sidebar(props: Props) {
  const [open, setOpen] = useState(false);
  const path = usePathname();
  useEffect(() => setOpen(false), [path]);
  return (
    <>
      {/* desktop */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col justify-between bg-ink px-4 py-5 lg:flex">
        <div className="space-y-8">
          <Brand />
          <NavList />
        </div>
        <Footer {...props} />
      </aside>
      {/* mobile top bar */}
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between bg-ink px-4 lg:hidden">
        <Brand />
        <button onClick={() => setOpen(true)} className="rounded-lg p-2 text-zinc-300 hover:bg-white/10" aria-label="Open menu">
          <Menu className="size-5" />
        </button>
      </header>
      {open && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-black/50" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 flex w-72 flex-col justify-between bg-ink px-4 py-5">
            <div className="space-y-8">
              <div className="flex items-center justify-between">
                <Brand />
                <button onClick={() => setOpen(false)} className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/10" aria-label="Close menu">
                  <X className="size-5" />
                </button>
              </div>
              <NavList onNavigate={() => setOpen(false)} />
            </div>
            <Footer {...props} />
          </aside>
        </div>
      )}
    </>
  );
}
