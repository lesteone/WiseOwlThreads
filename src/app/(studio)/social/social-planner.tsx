"use client";
import {
  AlertTriangle,
  CalendarDays,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Heart,
  HelpCircle,
  ImageIcon,
  Link2,
  Megaphone,
  Pencil,
  Search,
  Send,
  Sparkles,
  Trash2,
  Undo2,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Button, buttonClass } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "@/components/ui/cn";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { PageHeader } from "@/components/ui/page-header";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/client-api";
import type { PinterestStatus, SocialListing } from "@/lib/services/social";
import { SOCIAL_PLATFORMS, type SocialPlatform, type SocialPost } from "@/lib/types";

const PLATFORM_TONE: Record<SocialPlatform, BadgeTone> = { pinterest: "red", instagram: "brand", tiktok: "dark" };
const STATUS_TONE: Record<SocialPost["status"], BadgeTone> = { draft: "neutral", approved: "green", posted: "blue" };
const label = (p: SocialPlatform) => SOCIAL_PLATFORMS.find((x) => x.id === p)!.label;
const fmtWhen = (iso: string) => new Date(iso).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const dayKey = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const chunk = <T,>(a: T[], n: number) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));
/** Pinterest's bulk upload only accepts publish dates a short way ahead; later pins wait for a later export. */
const CSV_HORIZON_DAYS = 14;

type Tab = "listings" | "plan" | "calendar";

interface Props {
  listings: SocialListing[];
  initialPosts: SocialPost[];
  pinterest: PinterestStatus;
  problem: string | null;
  aiLive: boolean;
  callbackUrl: string;
  flash: { tone: "success" | "error"; text: string } | null;
}

export function SocialPlanner({ listings, initialPosts, pinterest, problem, aiLive, callbackUrl, flash }: Props) {
  const router = useRouter();
  const toast = useToast();
  const [posts, setPosts] = useState(initialPosts);
  useEffect(() => setPosts(initialPosts), [initialPosts]);
  const [tab, setTab] = useState<Tab>(initialPosts.length ? "plan" : "listings");
  const [help, setHelp] = useState(false);

  useEffect(() => {
    if (flash) toast(flash.text, flash.tone);
    if (flash) router.replace("/social");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const countsFor = useMemo(() => {
    const m = new Map<number, Partial<Record<SocialPlatform, number>>>();
    for (const p of posts) {
      const c = m.get(p.listingId) ?? {};
      c[p.platform] = (c[p.platform] ?? 0) + 1;
      m.set(p.listingId, c);
    }
    return m;
  }, [posts]);

  const merge = (changed: SocialPost[]) => setPosts((all) => all.map((p) => changed.find((c) => c.id === p.id) ?? p));
  const scheduled = posts.filter((p) => p.scheduledFor && p.status !== "posted").length;

  return (
    <>
      <PageHeader
        eyebrow="Marketing"
        title="Social Planner"
        description="Turn your live Etsy listings into Pinterest pins, Instagram posts and TikTok ideas. Everything starts as a draft; nothing is posted unless you confirm it."
        actions={
          <Button variant="secondary" onClick={() => setHelp(true)}>
            <HelpCircle className="size-4" /> How to connect Pinterest
          </Button>
        }
      />

      {!aiLive && (
        <Card className="mb-4 border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
          <b>Simulated copy.</b> AI generation is off, so drafts are written from templates by the built-in simulator and marked &ldquo;Simulated&rdquo;. Edit them before posting.
        </Card>
      )}

      <PinterestCard status={pinterest} onHelp={() => setHelp(true)} />

      <div className="mb-5 flex gap-1 rounded-xl bg-zinc-100 p-1 text-sm font-medium sm:w-fit">
        {([
          ["listings", `Listings (${listings.length})`],
          ["plan", `Posts (${posts.length})`],
          ["calendar", `Calendar (${scheduled})`],
        ] as [Tab, string][]).map(([id, text]) => (
          <button key={id} onClick={() => setTab(id)} className={cn("flex-1 rounded-lg px-4 py-1.5 sm:flex-none", tab === id ? "bg-white text-zinc-900 shadow-sm" : "text-zinc-500 hover:text-zinc-800")}>
            {text}
          </button>
        ))}
      </div>

      {problem && <Card className="mb-5 border-red-200 bg-red-50 p-4 text-sm text-red-700">{problem}</Card>}

      {tab === "listings" && (
        <ListingPicker
          listings={listings}
          countsFor={countsFor}
          onCreated={(created) => {
            setPosts((all) => {
              const replaced = new Set(created.map((p) => `${p.listingId}:${p.platform}`));
              return [...created, ...all.filter((p) => p.status !== "draft" || !replaced.has(`${p.listingId}:${p.platform}`))];
            });
          }}
          onDone={() => setTab("plan")}
        />
      )}
      {tab === "plan" && <PostPlan posts={posts} setPosts={setPosts} merge={merge} pinterest={pinterest} onPick={() => setTab("listings")} />}
      {tab === "calendar" && <Calendar posts={posts} />}

      <PinterestHelp open={help} onClose={() => setHelp(false)} callbackUrl={callbackUrl} status={pinterest} />
    </>
  );
}

// ── Pinterest connection ─────────────────────────────────────

function PinterestCard({ status, onHelp }: { status: PinterestStatus; onHelp: () => void }) {
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  async function disconnect() {
    setBusy(true);
    try {
      await api("/api/integrations/pinterest/disconnect", { method: "POST" });
      toast("Pinterest disconnected.");
      router.refresh();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card className="mb-5 flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex items-start gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-red-50 text-red-600">
          <Link2 className="size-4" />
        </span>
        <div className="text-sm">
          <div className="font-medium text-zinc-900">
            Pinterest{" "}
            {status.connected ? (
              <Badge tone="green">Connected as @{status.username}</Badge>
            ) : (
              <Badge tone="neutral">Not connected</Badge>
            )}{" "}
            {status.connected && status.sandbox && <Badge tone="amber">Sandbox: pins only visible to you</Badge>}
          </div>
          <p className="mt-0.5 text-zinc-500">
            {status.connected
              ? "Approved pins can be posted straight to your boards, after you confirm."
              : status.appConfigured
                ? "Your Pinterest app is set up. Connect your account to post approved pins directly."
                : "You can start now: approve pins and download the CSV for Pinterest's bulk upload. Direct posting needs a Pinterest developer app."}
          </p>
        </div>
      </div>
      <div className="flex shrink-0 gap-2">
        <Button variant="ghost" size="sm" onClick={onHelp}>
          Setup steps
        </Button>
        {status.connected ? (
          <Button variant="secondary" size="sm" loading={busy} onClick={disconnect}>
            Disconnect
          </Button>
        ) : (
          status.appConfigured && (
            <a href="/api/integrations/pinterest/connect" className={buttonClass("primary", "sm")}>
              Connect Pinterest
            </a>
          )
        )}
      </div>
    </Card>
  );
}

function PinterestHelp({ open, onClose, callbackUrl, status }: { open: boolean; onClose: () => void; callbackUrl: string; status: PinterestStatus }) {
  return (
    <Modal open={open} onClose={onClose} title="Connect Pinterest" wide>
      <div className="space-y-5 p-5 text-sm leading-relaxed text-zinc-700">
        <section>
          <h3 className="font-semibold text-zinc-900">1. Create a free Pinterest business account</h3>
          <ol className="mt-1 list-decimal space-y-1 pl-5">
            <li>Go to pinterest.com/business/create and sign up (or convert a personal account in Settings → Account management).</li>
            <li>Use your shop name, add your logo, and set the website to your Etsy shop URL.</li>
          </ol>
        </section>
        <section>
          <h3 className="font-semibold text-zinc-900">2. Claim your Etsy shop (recommended)</h3>
          <p className="mt-1">In Pinterest: Settings → Claimed accounts → Etsy → Claim, then sign in to Etsy. Your pins get your profile picture and you see stats for pins people make from your shop.</p>
        </section>
        <section>
          <h3 className="font-semibold text-zinc-900">3. Post pins today with the CSV (no developer app needed)</h3>
          <ol className="mt-1 list-decimal space-y-1 pl-5">
            <li>Here, draft Pinterest posts, approve them and click <b>Schedule</b>, then <b>Download Pinterest CSV</b>.</li>
            <li>On a computer, in Pinterest: Settings → Bulk create Pins → Upload .csv file.</li>
            <li>Up to 200 pins per file. Boards that don&apos;t exist yet are created for you. Pins with a date are scheduled; pins without one go live right away.</li>
          </ol>
        </section>
        <section>
          <h3 className="font-semibold text-zinc-900">4. Optional: post directly from MerchFlow</h3>
          <ol className="mt-1 list-decimal space-y-1 pl-5">
            <li>Go to developers.pinterest.com, sign in with the business account and open My apps → Connect app. Fill in the app name (e.g. &ldquo;MerchFlow for Wise Owl Threads&rdquo;) and what it does (&ldquo;Creates pins for my own Etsy listings&rdquo;).</li>
            <li>
              In the app&apos;s settings, add this redirect URI exactly:
              <code className="mt-1 block select-all break-all rounded-lg bg-zinc-100 px-2 py-1.5 text-xs text-zinc-800">{callbackUrl}</code>
            </li>
            <li>Copy the App ID and App secret key. In Vercel → your project → Settings → Environment Variables, add <code className="rounded bg-zinc-100 px-1">PINTEREST_APP_ID</code> and <code className="rounded bg-zinc-100 px-1">PINTEREST_APP_SECRET</code>. Never paste them into a chat or into MerchFlow&apos;s settings.</li>
            <li>New apps start on <b>Trial access</b>, which can only create pins in Pinterest&apos;s sandbox (visible only to you). To test that, also add <code className="rounded bg-zinc-100 px-1">PINTEREST_SANDBOX</code> = <code className="rounded bg-zinc-100 px-1">true</code>.</li>
            <li>Redeploy (Vercel → Deployments → Redeploy), then come back here and click <b>Connect Pinterest</b>.</li>
            <li>For real, public pins, request <b>Standard access</b> on your app page; Pinterest reviews it and may ask for a short demo video of connecting and creating a pin. Once approved, remove <code className="rounded bg-zinc-100 px-1">PINTEREST_SANDBOX</code>, redeploy and connect again.</li>
          </ol>
        </section>
        <p className="rounded-xl bg-zinc-50 p-3 text-xs text-zinc-500">
          Status now: app keys {status.appConfigured ? "found" : "not set"}; account {status.connected ? `connected (@${status.username})` : "not connected"}. Instagram and TikTok have no auto-posting here: copy the caption, save the image and post from the app.
        </p>
      </div>
    </Modal>
  );
}

// ── Listing picker ───────────────────────────────────────────

function ListingPicker({ listings, countsFor, onCreated, onDone }: { listings: SocialListing[]; countsFor: Map<number, Partial<Record<SocialPlatform, number>>>; onCreated: (p: SocialPost[]) => void; onDone: () => void }) {
  const toast = useToast();
  const [query, setQuery] = useState("");
  const [theme, setTheme] = useState("all");
  const [section, setSection] = useState("all");
  const [onlyNew, setOnlyNew] = useState(false);
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [platforms, setPlatforms] = useState<Set<SocialPlatform>>(new Set(["pinterest", "instagram"]));
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);

  const themes = [...new Set(listings.map((l) => l.theme))].sort();
  const sections = [...new Set(listings.map((l) => l.section))].sort();
  const q = query.trim().toLowerCase();
  const rows = listings
    .filter((l) => (theme === "all" || l.theme === theme) && (section === "all" || l.section === section) && (!q || l.title.toLowerCase().includes(q)) && (!onlyNew || !countsFor.has(l.id)))
    .sort((a, b) => b.favorites - a.favorites || b.views - a.views);
  const selectable = rows.filter((l) => !l.brandRisk.length);
  const allPicked = selectable.length > 0 && selectable.every((l) => picked.has(l.id));
  const toggle = (id: number) => setPicked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  async function generate() {
    const ids = [...picked];
    const plats = [...platforms];
    setProgress({ done: 0, total: ids.length });
    let made = 0;
    const skipped: string[] = [];
    try {
      // Small sequential batches: each one is a single AI call and a single save.
      for (const part of chunk(ids, 4)) {
        const r = await api<{ created: SocialPost[]; skipped: { id: number; reason: string }[] }>("/api/social/posts", { body: { action: "generate", listingIds: part, platforms: plats } });
        made += r.created.length;
        onCreated(r.created);
        skipped.push(...r.skipped.map((s) => s.reason));
        setProgress((p) => p && { ...p, done: p.done + part.length });
      }
      toast(`Drafted ${made} post${made === 1 ? "" : "s"}${skipped.length ? `; ${skipped.length} skipped (${skipped[0]})` : ""}.`, skipped.length && !made ? "error" : "success");
      setPicked(new Set());
      if (made) onDone();
    } catch (e) {
      toast(`${(e as Error).message}${made ? ` (${made} drafts were saved before this)` : ""}`, "error");
    } finally {
      setProgress(null);
    }
  }

  if (!listings.length) return <Card className="p-6 text-sm text-zinc-500">No active Etsy listings to promote yet.</Card>;

  return (
    <div className="pb-28">
      <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
        <div className="relative sm:w-64">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-zinc-400" />
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search listings" className="pl-9" />
        </div>
        <Select value={theme} onChange={(e) => setTheme(e.target.value)} className="sm:w-48">
          <option value="all">All themes</option>
          {themes.map((t) => <option key={t}>{t}</option>)}
        </Select>
        <Select value={section} onChange={(e) => setSection(e.target.value)} className="sm:w-52">
          <option value="all">All product types</option>
          {sections.map((t) => <option key={t}>{t}</option>)}
        </Select>
        <label className="flex items-center gap-2 text-sm text-zinc-600">
          <input type="checkbox" checked={onlyNew} onChange={(e) => setOnlyNew(e.target.checked)} /> Only listings without posts
        </label>
        <Button variant="ghost" size="sm" className="sm:ml-auto" onClick={() => setPicked((s) => { const n = new Set(s); for (const l of selectable) { if (allPicked) n.delete(l.id); else n.add(l.id); } return n; })}>
          {allPicked ? "Clear shown" : `Select ${selectable.length} shown`}
        </Button>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
        {rows.map((l) => {
          const blocked = l.brandRisk.length > 0;
          const on = picked.has(l.id);
          const c = countsFor.get(l.id);
          return (
            <button
              key={l.id}
              type="button"
              disabled={blocked}
              onClick={() => toggle(l.id)}
              className={cn("group relative overflow-hidden rounded-2xl border bg-white text-left transition", on ? "border-brand-500 ring-2 ring-brand-500/30" : "border-zinc-200 hover:border-zinc-300", blocked && "opacity-60")}
            >
              <div className="relative aspect-square bg-zinc-100">
                {l.image ? <img src={l.image} alt="" className="absolute inset-0 size-full object-cover" loading="lazy" /> : <ImageIcon className="absolute inset-0 m-auto size-6 text-zinc-300" />}
              </div>
              <span className={cn("absolute left-2 top-2 flex size-6 items-center justify-center rounded-full border-2 bg-white/90", on ? "border-brand-600 bg-brand-600 text-white" : "border-zinc-300")}>{on && <Check className="size-3.5" />}</span>
              <div className="space-y-1.5 p-2.5">
                <div className="line-clamp-2 text-xs font-medium text-zinc-800">{l.title}</div>
                <div className="flex flex-wrap items-center gap-1 text-[11px] text-zinc-500">
                  <span>{l.section}</span>
                  {l.favorites > 0 && <span className="inline-flex items-center gap-0.5"><Heart className="size-3" />{l.favorites}</span>}
                </div>
                {blocked ? (
                  <Badge tone="amber" title={`Names a protected brand: ${l.brandRisk.join(", ")}`}>Brand name, not promoted</Badge>
                ) : (
                  c && (
                    <div className="flex flex-wrap gap-1">
                      {(Object.keys(c) as SocialPlatform[]).map((p) => <Badge key={p} tone={PLATFORM_TONE[p]}>{label(p)} {c[p]}</Badge>)}
                    </div>
                  )
                )}
              </div>
            </button>
          );
        })}
      </div>

      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-zinc-200 bg-white/95 px-4 py-3 backdrop-blur lg:left-64">
        <div className="mx-auto flex max-w-6xl flex-col gap-2 sm:flex-row sm:items-center">
          <span className="text-sm font-medium text-zinc-700">{picked.size} selected</span>
          <div className="flex flex-wrap gap-1.5 sm:ml-4">
            {SOCIAL_PLATFORMS.map((p) => {
              const on = platforms.has(p.id);
              return (
                <button
                  key={p.id}
                  onClick={() => setPlatforms((s) => { const n = new Set(s); if (n.has(p.id)) n.delete(p.id); else n.add(p.id); return n; })}
                  className={cn("rounded-full border px-3 py-1 text-xs font-medium", on ? "border-brand-500 bg-brand-50 text-brand-700" : "border-zinc-200 text-zinc-500")}
                >
                  {on && <Check className="mr-1 inline size-3" />}
                  {p.label}
                </button>
              );
            })}
          </div>
          <Button className="sm:ml-auto" disabled={!picked.size || !platforms.size} loading={!!progress} onClick={generate}>
            <Sparkles className="size-4" />
            {progress ? `Drafting ${progress.done}/${progress.total}…` : `Draft ${picked.size * platforms.size || ""} posts`}
          </Button>
        </div>
      </div>
    </div>
  );
}

// ── Posts ────────────────────────────────────────────────────

function PostPlan({ posts, setPosts, merge, pinterest, onPick }: { posts: SocialPost[]; setPosts: React.Dispatch<React.SetStateAction<SocialPost[]>>; merge: (p: SocialPost[]) => void; pinterest: PinterestStatus; onPick: () => void }) {
  const toast = useToast();
  const [platform, setPlatform] = useState<SocialPlatform>("pinterest");
  const [status, setStatus] = useState<"all" | SocialPost["status"]>("all");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);
  const [scheduling, setScheduling] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [includeExported, setIncludeExported] = useState(false);

  const ofPlatform = posts.filter((p) => p.platform === platform);
  const rows = ofPlatform.filter((p) => status === "all" || p.status === status).sort((a, b) => (a.scheduledFor ?? "9").localeCompare(b.scheduledFor ?? "9") || b.createdAt.localeCompare(a.createdAt));
  const sel = rows.filter((p) => picked.has(p.id));
  const allPicked = rows.length > 0 && rows.every((p) => picked.has(p.id));
  const count = (s: SocialPost["status"]) => ofPlatform.filter((p) => p.status === s).length;
  const toggle = (id: string) => setPicked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  async function update(changes: { id: string; patch: Partial<SocialPost> }[], what: string) {
    setBusy(what);
    try {
      for (const part of chunk(changes, 500)) {
        const r = await api<{ posts: SocialPost[] }>("/api/social/posts", { body: { action: "update", changes: part } });
        merge(r.posts);
      }
      return true;
    } catch (e) {
      toast((e as Error).message, "error");
      return false;
    } finally {
      setBusy(null);
    }
  }
  async function remove(ids: string[]) {
    if (!confirm(`Delete ${ids.length} post${ids.length === 1 ? "" : "s"}? This only removes the plan in MerchFlow.`)) return;
    setBusy("delete");
    try {
      await api("/api/social/posts", { body: { action: "delete", ids } });
      setPosts((all) => all.filter((p) => !ids.includes(p.id)));
      setPicked(new Set());
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(null);
    }
  }
  async function exportCsv() {
    setBusy("export");
    try {
      const r = await api<{ csv: string; count: number; remaining: number }>("/api/social/export", { body: { includeExported } });
      const url = URL.createObjectURL(new Blob([r.csv], { type: "text/csv" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = `pinterest-pins-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      const at = new Date().toISOString();
      setPosts((all) => {
        let left = r.count;
        // Mirror the server: the earliest-scheduled approved pins were exported.
        const ids = new Set(all.filter((p) => p.platform === "pinterest" && p.status === "approved" && (includeExported || !p.exportedAt) && pinInCsvWindow(p)).sort((a, b) => (a.scheduledFor ?? "").localeCompare(b.scheduledFor ?? "")).filter(() => left-- > 0).map((p) => p.id));
        return all.map((p) => (ids.has(p.id) ? { ...p, exportedAt: at } : p));
      });
      toast(`Downloaded ${r.count} pin${r.count === 1 ? "" : "s"}. Upload it in Pinterest → Settings → Bulk create Pins.${r.remaining ? ` ${r.remaining} more approved pins are waiting for a later export.` : ""}`);
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(null);
    }
  }

  if (!posts.length)
    return (
      <Card className="flex flex-col items-center gap-3 p-10 text-center">
        <Megaphone className="size-6 text-zinc-400" />
        <p className="text-sm text-zinc-500">No posts yet. Pick some listings and draft posts for them.</p>
        <Button onClick={onPick}>Pick listings</Button>
      </Card>
    );

  const exportable = ofPlatform.filter((p) => p.status === "approved" && (includeExported || !p.exportedAt) && pinInCsvWindow(p)).length;

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {SOCIAL_PLATFORMS.map((p) => (
          <button key={p.id} onClick={() => { setPlatform(p.id); setPicked(new Set()); }} className={cn("rounded-full border px-3.5 py-1.5 text-sm font-medium", platform === p.id ? "border-zinc-900 bg-zinc-900 text-white" : "border-zinc-200 text-zinc-600 hover:border-zinc-300")}>
            {p.label} <span className="opacity-60">{posts.filter((x) => x.platform === p.id).length}</span>
          </button>
        ))}
        <Select value={status} onChange={(e) => setStatus(e.target.value as typeof status)} className="w-full sm:ml-auto sm:w-44">
          <option value="all">All statuses</option>
          <option value="draft">Drafts ({count("draft")})</option>
          <option value="approved">Approved ({count("approved")})</option>
          <option value="posted">Posted ({count("posted")})</option>
        </Select>
      </div>

      <Card className="mb-4 flex flex-wrap items-center gap-2 p-3">
        <label className="flex items-center gap-2 px-1 text-sm text-zinc-600">
          <input type="checkbox" checked={allPicked} onChange={() => setPicked(allPicked ? new Set() : new Set(rows.map((p) => p.id)))} />
          {sel.length ? `${sel.length} selected` : "Select all"}
        </label>
        <Button size="sm" variant="secondary" disabled={!sel.some((p) => p.status === "draft")} loading={busy === "approve"} onClick={() => update(sel.filter((p) => p.status === "draft").map((p) => ({ id: p.id, patch: { status: "approved" } })), "approve")}>
          <CheckCircle2 className="size-3.5" /> Approve
        </Button>
        <Button size="sm" variant="ghost" disabled={!sel.some((p) => p.status === "approved")} loading={busy === "unapprove"} onClick={() => update(sel.filter((p) => p.status === "approved").map((p) => ({ id: p.id, patch: { status: "draft", scheduledFor: null } })), "unapprove")}>
          <Undo2 className="size-3.5" /> Back to draft
        </Button>
        <Button size="sm" variant="danger" disabled={!sel.length} loading={busy === "delete"} onClick={() => remove(sel.map((p) => p.id))}>
          <Trash2 className="size-3.5" /> Delete
        </Button>
        <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
          <Button size="sm" variant="secondary" disabled={!count("approved")} onClick={() => setScheduling(true)}>
            <CalendarDays className="size-3.5" /> Schedule
          </Button>
          {platform === "pinterest" && (
            <>
              <Button size="sm" variant="secondary" disabled={!exportable} loading={busy === "export"} onClick={exportCsv} title="For Pinterest → Settings → Bulk create Pins">
                <Download className="size-3.5" /> Download Pinterest CSV ({Math.min(exportable, 200)})
              </Button>
              <label className="flex items-center gap-1.5 text-xs text-zinc-500">
                <input type="checkbox" checked={includeExported} onChange={(e) => setIncludeExported(e.target.checked)} /> include already exported
              </label>
              {pinterest.connected && (
                <Button size="sm" disabled={!sel.some((p) => p.status === "approved")} onClick={() => setPublishing(true)}>
                  <Send className="size-3.5" /> Post to Pinterest
                </Button>
              )}
            </>
          )}
        </div>
      </Card>

      {platform === "pinterest" && (
        <p className="mb-4 text-xs text-zinc-500">
          The CSV holds approved pins (max 200 per file) that are unscheduled or scheduled within the next {CSV_HORIZON_DAYS} days; later ones wait for your next export. Unscheduled pins go live as soon as you upload.
        </p>
      )}

      <div className="grid gap-3 lg:grid-cols-2">
        {rows.map((p) => (
          <PostCard key={p.id} post={p} picked={picked.has(p.id)} onToggle={() => toggle(p.id)} onSave={(patch) => update([{ id: p.id, patch }], `save:${p.id}`)} onDelete={() => remove([p.id])} busy={busy === `save:${p.id}`} />
        ))}
      </div>
      {!rows.length && <Card className="p-6 text-center text-sm text-zinc-500">Nothing here with this filter.</Card>}

      <ScheduleModal open={scheduling} onClose={() => setScheduling(false)} platform={platform} posts={ofPlatform} onApply={async (changes) => { if (await update(changes, "schedule")) { setScheduling(false); toast(`Scheduled ${changes.length} ${label(platform)} post${changes.length === 1 ? "" : "s"}.`); } }} busy={busy === "schedule"} />
      <PublishModal open={publishing} onClose={() => setPublishing(false)} posts={sel.filter((p) => p.status === "approved")} pinterest={pinterest} merge={merge} />
    </div>
  );
}

function pinInCsvWindow(p: SocialPost) {
  return !p.scheduledFor || Date.parse(p.scheduledFor) <= Date.now() + CSV_HORIZON_DAYS * 86400000;
}

function PostCard({ post, picked, onToggle, onSave, onDelete, busy }: { post: SocialPost; picked: boolean; onToggle: () => void; onSave: (patch: Partial<SocialPost>) => Promise<boolean>; onDelete: () => void; busy: boolean }) {
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [d, setD] = useState({ title: post.title, text: post.text, hashtags: post.hashtags.join(" "), board: post.board, keywords: post.keywords.join(", "), altText: post.altText, videoIdea: post.videoIdea });
  useEffect(() => setD({ title: post.title, text: post.text, hashtags: post.hashtags.join(" "), board: post.board, keywords: post.keywords.join(", "), altText: post.altText, videoIdea: post.videoIdea }), [post]);
  const pin = post.platform === "pinterest";

  async function save() {
    const ok = await onSave({
      title: d.title.trim(),
      text: d.text.trim(),
      hashtags: d.hashtags.split(/[\s,]+/).filter(Boolean).map((h) => "#" + h.replace(/^#+/, "")),
      board: d.board.trim(),
      keywords: d.keywords.split(",").map((k) => k.trim()).filter(Boolean),
      altText: d.altText.trim(),
      videoIdea: d.videoIdea.trim(),
    });
    if (ok) setEditing(false);
  }
  async function copy() {
    const caption = pin ? `${post.title}\n\n${post.text}` : [post.platform === "tiktok" ? post.text : `${post.title}\n\n${post.text}`, post.hashtags.join(" ")].filter(Boolean).join("\n\n");
    try {
      await navigator.clipboard.writeText(caption);
      toast("Caption copied.");
    } catch {
      toast("Couldn't copy. Select the text and copy it instead.", "error");
    }
  }

  return (
    <Card className={cn("flex gap-3 p-3", picked && "ring-2 ring-brand-500/40")}>
      <div className="flex shrink-0 flex-col items-center gap-2">
        <input type="checkbox" checked={picked} onChange={onToggle} aria-label="Select post" />
        <div className="size-20 overflow-hidden rounded-xl bg-zinc-100 sm:size-24">{post.imageUrl && <img src={post.imageUrl} alt={post.altText} className="size-full object-cover" loading="lazy" />}</div>
      </div>
      <div className="min-w-0 flex-1 space-y-2">
        <div className="flex flex-wrap items-center gap-1">
          <Badge tone={PLATFORM_TONE[post.platform]}>{label(post.platform)}</Badge>
          <Badge tone={STATUS_TONE[post.status]}>{post.status === "approved" ? "Approved" : post.status === "posted" ? "Posted" : "Draft"}</Badge>
          {post.scheduledFor && post.status !== "posted" && <Badge tone="blue" icon={<CalendarDays className="size-3" />}>{fmtWhen(post.scheduledFor)}</Badge>}
          {pin && post.exportedAt && post.status !== "posted" && <Badge tone="neutral">In CSV</Badge>}
          {post.simulated && <Badge tone="amber">Simulated</Badge>}
        </div>
        <a href={post.listingUrl} target="_blank" rel="noreferrer" className="line-clamp-1 text-[11px] text-zinc-400 hover:text-zinc-600">
          {post.listingTitle} <ExternalLink className="inline size-3" />
        </a>
        {editing ? (
          <div className="space-y-2">
            <Field label={pin ? "Pin title" : post.platform === "tiktok" ? "On-screen hook" : "Hook"} counter={`${d.title.length}/100`}>
              <Input value={d.title} maxLength={100} onChange={(e) => setD({ ...d, title: e.target.value })} />
            </Field>
            <Field label={pin ? "Description" : "Caption"} counter={`${d.text.length}/${pin ? 500 : 2200}`}>
              <Textarea rows={4} value={d.text} maxLength={pin ? 500 : 2200} onChange={(e) => setD({ ...d, text: e.target.value })} />
            </Field>
            {pin ? (
              <>
                <Field label="Board"><Input value={d.board} maxLength={100} onChange={(e) => setD({ ...d, board: e.target.value })} /></Field>
                <Field label="Keywords (comma separated)"><Input value={d.keywords} onChange={(e) => setD({ ...d, keywords: e.target.value })} /></Field>
                <Field label="Alt text"><Input value={d.altText} maxLength={500} onChange={(e) => setD({ ...d, altText: e.target.value })} /></Field>
              </>
            ) : (
              <Field label="Hashtags"><Input value={d.hashtags} onChange={(e) => setD({ ...d, hashtags: e.target.value })} /></Field>
            )}
            {post.platform === "tiktok" && <Field label="What to film"><Textarea rows={2} value={d.videoIdea} onChange={(e) => setD({ ...d, videoIdea: e.target.value })} /></Field>}
            <div className="flex gap-2">
              <Button size="sm" loading={busy} onClick={save}>Save</Button>
              <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>Cancel</Button>
            </div>
          </div>
        ) : (
          <>
            <div className="text-sm font-semibold text-zinc-900">{post.title}</div>
            <p className="whitespace-pre-line text-sm text-zinc-600">{post.text}</p>
            {pin && (
              <div className="space-y-0.5 text-xs text-zinc-500">
                <div><b className="font-medium text-zinc-600">Board:</b> {post.board}</div>
                {post.keywords.length > 0 && <div><b className="font-medium text-zinc-600">Keywords:</b> {post.keywords.join(", ")}</div>}
              </div>
            )}
            {!pin && post.hashtags.length > 0 && <p className="text-xs text-brand-700">{post.hashtags.join(" ")}</p>}
            {post.videoIdea && <p className="rounded-lg bg-zinc-50 p-2 text-xs text-zinc-600"><b className="font-medium">Film:</b> {post.videoIdea}</p>}
            {post.externalUrl && <a href={post.externalUrl} target="_blank" rel="noreferrer" className="text-xs text-brand-700 hover:underline">View pin <ExternalLink className="inline size-3" /></a>}
          </>
        )}
        {!editing && (
          <div className="flex flex-wrap gap-1 pt-1">
            {post.status === "draft" && <Button size="sm" variant="secondary" loading={busy} onClick={() => onSave({ status: "approved" })}><CheckCircle2 className="size-3.5" /> Approve</Button>}
            {post.status !== "posted" && <Button size="sm" variant="ghost" onClick={() => setEditing(true)}><Pencil className="size-3.5" /> Edit</Button>}
            <Button size="sm" variant="ghost" onClick={copy}><Copy className="size-3.5" /> Copy</Button>
            {!pin && post.imageUrl && <a href={post.imageUrl} target="_blank" rel="noreferrer" className={buttonClass("ghost", "sm")}><ImageIcon className="size-3.5" /> Image</a>}
            {!pin && post.status === "approved" && <Button size="sm" variant="ghost" onClick={() => onSave({ status: "posted" })}><Check className="size-3.5" /> Mark posted</Button>}
            {pin && post.status === "approved" && post.exportedAt && <Button size="sm" variant="ghost" onClick={() => onSave({ status: "posted" })} title="After the CSV upload has published it"><Check className="size-3.5" /> Mark posted</Button>}
            <Button size="sm" variant="ghost" className="text-zinc-400" onClick={onDelete} aria-label="Delete"><Trash2 className="size-3.5" /></Button>
          </div>
        )}
      </div>
    </Card>
  );
}

// ── Scheduling ───────────────────────────────────────────────

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const DEFAULTS: Record<SocialPlatform, { perDay: number; days: number[]; times: string }> = {
  pinterest: { perDay: 3, days: [0, 1, 2, 3, 4, 5, 6], times: "09:00, 14:00, 20:00" },
  instagram: { perDay: 1, days: [1, 3, 5], times: "18:00" },
  tiktok: { perDay: 1, days: [2, 4, 6], times: "19:00" },
};

/** Round-robin across product types so the same item type isn't posted back to back. */
function interleave(posts: SocialPost[]) {
  const groups = new Map<string, SocialPost[]>();
  for (const p of posts) groups.set(p.section, [...(groups.get(p.section) ?? []), p]);
  const lists = [...groups.values()];
  const out: SocialPost[] = [];
  for (let i = 0; out.length < posts.length; i++) for (const l of lists) if (l[i]) out.push(l[i]);
  return out;
}

function ScheduleModal({ open, onClose, platform, posts, onApply, busy }: { open: boolean; onClose: () => void; platform: SocialPlatform; posts: SocialPost[]; onApply: (c: { id: string; patch: Partial<SocialPost> }[]) => void; busy: boolean }) {
  const tomorrow = new Date(Date.now() + 86400000);
  const [start, setStart] = useState(dayKey(tomorrow.toISOString()));
  const [days, setDays] = useState(DEFAULTS[platform].days);
  const [times, setTimes] = useState(DEFAULTS[platform].times);
  const [reschedule, setReschedule] = useState(false);
  useEffect(() => { setDays(DEFAULTS[platform].days); setTimes(DEFAULTS[platform].times); }, [platform]);

  const slots = times.split(/[,\s]+/).map((t) => t.trim()).filter((t) => /^([01]?\d|2[0-3]):[0-5]\d$/.test(t)).sort();
  const queue = interleave(posts.filter((p) => p.status === "approved" && (reschedule || !p.scheduledFor)));
  const plan = useMemo(() => {
    const out: { id: string; when: string }[] = [];
    if (!slots.length || !days.length) return out;
    const [y, m, d] = start.split("-").map(Number);
    const day = new Date(y, (m || 1) - 1, d || 1);
    for (let guard = 0; out.length < queue.length && guard < 400; guard++, day.setDate(day.getDate() + 1)) {
      if (!days.includes(day.getDay())) continue;
      for (const t of slots) {
        if (out.length >= queue.length) break;
        const [hh, mm] = t.split(":").map(Number);
        const at = new Date(day.getFullYear(), day.getMonth(), day.getDate(), hh, mm);
        if (at.getTime() < Date.now() + 10 * 60000) continue;
        out.push({ id: queue[out.length].id, when: at.toISOString() });
      }
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [start, days.join(), slots.join(), queue.map((p) => p.id).join()]);

  const last = plan[plan.length - 1]?.when;
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Schedule ${label(platform)} posts`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button disabled={!plan.length} loading={busy} onClick={() => onApply(plan.map((p) => ({ id: p.id, patch: { scheduledFor: p.when } })))}>Schedule {plan.length}</Button>
        </>
      }
    >
      <div className="space-y-4 p-5 text-sm">
        <p className="text-zinc-600">Spreads your approved, unscheduled {label(platform)} posts over the days and times below, mixing product types. Times are your local time.</p>
        <Field label="Start on"><Input type="date" value={start} onChange={(e) => setStart(e.target.value)} /></Field>
        <Field label="Days">
          <div className="flex flex-wrap gap-1.5">
            {WEEKDAYS.map((w, i) => (
              <button key={w} onClick={() => setDays((x) => (x.includes(i) ? x.filter((v) => v !== i) : [...x, i]))} className={cn("rounded-full border px-3 py-1 text-xs font-medium", days.includes(i) ? "border-brand-500 bg-brand-50 text-brand-700" : "border-zinc-200 text-zinc-500")}>{w}</button>
            ))}
          </div>
        </Field>
        <Field label="Times each day" hint={`${slots.length} post${slots.length === 1 ? "" : "s"} per day, e.g. 09:00, 14:00, 20:00`}><Input value={times} onChange={(e) => setTimes(e.target.value)} /></Field>
        <label className="flex items-center gap-2 text-zinc-600"><input type="checkbox" checked={reschedule} onChange={(e) => setReschedule(e.target.checked)} /> Also reschedule posts that already have a date</label>
        <div className="rounded-xl bg-zinc-50 p-3 text-zinc-600">
          {plan.length ? <>Schedules <b>{plan.length}</b> post{plan.length === 1 ? "" : "s"}, from {fmtWhen(plan[0].when)} to {fmtWhen(last!)}.</> : "Nothing to schedule: approve some posts first, or pick days and times."}
          {platform === "pinterest" && <p className="mt-1 text-xs text-zinc-500">Steady daily pinning works better on Pinterest than big bursts.</p>}
        </div>
      </div>
    </Modal>
  );
}

// ── Publish to Pinterest ─────────────────────────────────────

function PublishModal({ open, onClose, posts, pinterest, merge }: { open: boolean; onClose: () => void; posts: SocialPost[]; pinterest: PinterestStatus; merge: (p: SocialPost[]) => void }) {
  const toast = useToast();
  const router = useRouter();
  const [ok, setOk] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) setOk(false); }, [open]);
  async function go() {
    setBusy(true);
    let posted = 0;
    const errors: string[] = [];
    try {
      for (const part of chunk(posts, 10)) {
        const r = await api<{ results: { id: string; ok: boolean; url?: string | null; error?: string }[] }>("/api/social/publish", { body: { ids: part.map((p) => p.id), confirm: true } });
        const now = new Date().toISOString();
        merge(part.flatMap((p) => { const x = r.results.find((y) => y.id === p.id); return x?.ok ? [{ ...p, status: "posted" as const, postedAt: now, externalUrl: x.url ?? null }] : []; }));
        posted += r.results.filter((x) => x.ok).length;
        errors.push(...r.results.filter((x) => !x.ok).map((x) => x.error ?? "Failed"));
        if (r.results.some((x) => !x.ok && /rate limit|401|403|Trial/i.test(x.error ?? ""))) break;
      }
      toast(errors.length ? `Posted ${posted}; ${errors.length} failed: ${errors[0]}` : `Posted ${posted} pin${posted === 1 ? "" : "s"} to Pinterest.`, errors.length ? "error" : "success");
      onClose();
      router.refresh();
    } catch (e) {
      toast(`${(e as Error).message}${posted ? ` (${posted} were posted before this)` : ""}`, "error");
    } finally {
      setBusy(false);
    }
  }
  const boards = [...new Set(posts.map((p) => p.board))];
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Post to Pinterest"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button disabled={!ok || !posts.length} loading={busy} onClick={go}><Send className="size-4" /> Post {posts.length} now</Button>
        </>
      }
    >
      <div className="space-y-3 p-5 text-sm text-zinc-600">
        <p>
          Creates <b>{posts.length}</b> pin{posts.length === 1 ? "" : "s"} on <b>@{pinterest.username}</b> right now, linking to your Etsy listings. Their scheduled dates are ignored (the API can&apos;t schedule); use the CSV for scheduled pins.
        </p>
        <p>Boards: {boards.join(", ")}. Any board that doesn&apos;t exist yet is created as a public board.</p>
        {pinterest.sandbox && <p className="flex gap-2 rounded-xl bg-amber-50 p-3 text-amber-800"><AlertTriangle className="size-4 shrink-0" /> Sandbox mode: these pins are only visible to you, for testing.</p>}
        <label className="flex items-start gap-2 rounded-xl border border-zinc-200 p-3 text-zinc-700">
          <input type="checkbox" className="mt-0.5" checked={ok} onChange={(e) => setOk(e.target.checked)} />
          I&apos;ve read these pins and want them published to my Pinterest account.
        </label>
      </div>
    </Modal>
  );
}

// ── Calendar ─────────────────────────────────────────────────

function Calendar({ posts }: { posts: SocialPost[] }) {
  const upcoming = posts.filter((p) => p.scheduledFor && p.status !== "posted").sort((a, b) => a.scheduledFor!.localeCompare(b.scheduledFor!));
  const days = new Map<string, SocialPost[]>();
  for (const p of upcoming) days.set(dayKey(p.scheduledFor!), [...(days.get(dayKey(p.scheduledFor!)) ?? []), p]);
  const overdue = upcoming.filter((p) => Date.parse(p.scheduledFor!) < Date.now() && !(p.platform === "pinterest" && p.exportedAt));
  if (!upcoming.length) return <Card className="p-8 text-center text-sm text-zinc-500">Nothing scheduled. Approve posts, then use Schedule on the Posts tab.</Card>;
  return (
    <div className="space-y-4">
      {overdue.length > 0 && (
        <Card className="border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
          {overdue.length} post{overdue.length === 1 ? " is" : "s are"} past {overdue.length === 1 ? "its" : "their"} time and not marked posted. Post {overdue.length === 1 ? "it" : "them"}, then use Mark posted, or reschedule.
        </Card>
      )}
      {[...days.entries()].map(([key, list]) => (
        <Card key={key} className="p-4">
          <div className="mb-2 text-sm font-semibold text-zinc-900">{new Date(list[0].scheduledFor!).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })}</div>
          <ul className="divide-y divide-zinc-100">
            {list.map((p) => (
              <li key={p.id} className="flex items-center gap-3 py-2 text-sm">
                <span className="w-16 shrink-0 text-xs text-zinc-500">{new Date(p.scheduledFor!).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}</span>
                <Badge tone={PLATFORM_TONE[p.platform]}>{label(p.platform)}</Badge>
                <div className="size-8 shrink-0 overflow-hidden rounded-lg bg-zinc-100">{p.imageUrl && <img src={p.imageUrl} alt="" className="size-full object-cover" loading="lazy" />}</div>
                <span className="min-w-0 flex-1 truncate text-zinc-700">{p.title}</span>
                {p.platform === "pinterest" && (p.exportedAt ? <Badge tone="neutral">In CSV</Badge> : <Badge tone="amber">Not exported</Badge>)}
              </li>
            ))}
          </ul>
        </Card>
      ))}
    </div>
  );
}
