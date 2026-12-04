"use client";
import { BarChart3, Bookmark, BookmarkCheck, FlaskConical, Info, Radar, RefreshCw, Search, ShieldCheck, Sparkles, Trash2, Wand2 } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonClass } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "@/components/ui/cn";
import { EmptyState } from "@/components/ui/empty-state";
import { Input, Select } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { PageHeader } from "@/components/ui/page-header";
import { PaletteSwatches } from "@/components/ui/palette";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/client-api";
import { listingWindowText, SEASON_INFO, seasonLabel, seasonStatus, sellingCalendar } from "@/lib/seasonal";
import { DESIGN_STYLES, SEASONS, type MarketSnapshot, type Season, type TrendIdea } from "@/lib/types";
import { formatDate, labelFor, timeAgo, titleCase } from "@/lib/utils";

const SOURCE = {
  simulated: { label: "Simulated data", tone: "amber" as const, icon: <FlaskConical className="size-3" /> },
  "ai-generated": { label: "AI brainstorm · unverified", tone: "blue" as const, icon: <Sparkles className="size-3" /> },
  verified: { label: "Verified research", tone: "green" as const, icon: <ShieldCheck className="size-3" /> },
};

const TIMING_RANK = { now: 0, soon: 1, off: 2 } as const;
const timing = (t: TrendIdea) => seasonStatus(t.season as Season);

function TimingBadge({ season }: { season: string }) {
  const st = seasonStatus(season as Season);
  const label = seasonLabel(season);
  if (season === "evergreen") return <Badge>Evergreen</Badge>;
  if (st.status === "now") return <Badge tone="green" title={`List ${listingWindowText(season as Season)}`}>{label} · selling now{st.daysLeft != null && st.daysLeft <= 21 ? ` · ${st.daysLeft}d left` : ""}</Badge>;
  if (st.status === "soon") return <Badge tone="blue" title={`List ${listingWindowText(season as Season)}`}>{label} · design now, list in {st.opensIn}d</Badge>;
  return <Badge tone="neutral" title={`List ${listingWindowText(season as Season)}`}>{label} · out of season</Badge>;
}

const uniq = (xs: string[]) => Array.from(new Set(xs.filter(Boolean))).sort();

export function TrendRadar({ initial, aiLive, etsyLive }: { initial: TrendIdea[]; aiLive: boolean; etsyLive: boolean }) {
  const toast = useToast();
  const [trends, setTrends] = useState(initial);
  const [q, setQ] = useState("");
  const [niche, setNiche] = useState("");
  const [season, setSeason] = useState("");
  const [aesthetic, setAesthetic] = useState("");
  const [audience, setAudience] = useState("");
  const [savedOnly, setSavedOnly] = useState(false);
  const [sort, setSort] = useState<"timing" | "score" | "newest" | "competition">("timing");
  const [hideOff, setHideOff] = useState(true);
  const calendar = useMemo(() => sellingCalendar(), []);
  const [open, setOpen] = useState<TrendIdea | null>(null);
  const [generating, setGenerating] = useState(false);
  const [researching, setResearching] = useState<string | null>(null);

  const niches = uniq(trends.map((t) => t.niche));
  const aesthetics = uniq(trends.map((t) => t.aesthetic));
  const audiences = uniq(trends.map((t) => t.audience));

  const filtered = useMemo(() => {
    const term = q.toLowerCase();
    const comp = { low: 0, medium: 1, high: 2 };
    return trends
      .filter((t) => (!niche || t.niche === niche) && (!season || t.season === season) && (!aesthetic || t.aesthetic === aesthetic) && (!audience || t.audience === audience) && (!savedOnly || t.saved))
      .filter((t) => !hideOff || season === t.season || timing(t).status !== "off")
      .filter((t) => !term || [t.title, t.concept, t.niche, t.audience, ...t.keywords, ...t.phrases].join(" ").toLowerCase().includes(term))
      .sort((a, b) =>
        sort === "timing"
          ? TIMING_RANK[timing(a).status] - TIMING_RANK[timing(b).status] || Number(a.season === "evergreen") - Number(b.season === "evergreen") || b.opportunityScore - a.opportunityScore
          : sort === "score" ? b.opportunityScore - a.opportunityScore : sort === "newest" ? b.createdAt.localeCompare(a.createdAt) : comp[a.competition] - comp[b.competition],
      );
  }, [trends, q, niche, season, aesthetic, audience, savedOnly, sort, hideOff]);
  const hiddenOff = trends.filter((t) => timing(t).status === "off").length;

  async function toggleSave(t: TrendIdea) {
    setTrends((xs) => xs.map((x) => (x.id === t.id ? { ...x, saved: !x.saved } : x)));
    if (open?.id === t.id) setOpen({ ...t, saved: !t.saved });
    try {
      await api(`/api/trends/${t.id}`, { method: "PATCH", body: { saved: !t.saved } });
      toast(t.saved ? "Removed from saved ideas" : "Idea saved");
    } catch (e) {
      setTrends((xs) => xs.map((x) => (x.id === t.id ? t : x)));
      toast((e as Error).message, "error");
    }
  }

  async function remove(t: TrendIdea) {
    if (!confirm(`Delete "${t.title}"?`)) return;
    await api(`/api/trends/${t.id}`, { method: "DELETE" });
    setTrends((xs) => xs.filter((x) => x.id !== t.id));
    setOpen(null);
    toast("Idea deleted");
  }

  async function research(t: TrendIdea) {
    setResearching(t.id);
    try {
      const updated = await api<TrendIdea>(`/api/trends/${t.id}/market`, { method: "POST" });
      setTrends((xs) => xs.map((x) => (x.id === t.id ? updated : x)));
      setOpen((o) => (o?.id === t.id ? updated : o));
      toast(`Etsy data updated: ${updated.market?.sampleSize ?? 0} listings analysed`);
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setResearching(null);
    }
  }

  const sampleCount = trends.filter((t) => t.source === "simulated" && !t.saved).length;
  async function clearSamples() {
    if (!confirm(`Remove ${sampleCount} sample idea${sampleCount === 1 ? "" : "s"}? Saved ideas are kept.`)) return;
    try {
      const r = await api<{ removed: number }>("/api/trends?source=simulated", { method: "DELETE" });
      setTrends((xs) => xs.filter((t) => t.source !== "simulated" || t.saved));
      toast(`${r.removed} sample ideas removed`);
    } catch (e) {
      toast((e as Error).message, "error");
    }
  }

  async function generate() {
    setGenerating(true);
    try {
      const created = await api<TrendIdea[]>("/api/trends", { body: { niche: niche || undefined, season: season || undefined, aesthetic: aesthetic || undefined, audience: audience || undefined, count: 4 } });
      setTrends((xs) => [...created, ...xs]);
      setSort("newest");
      const withData = created.filter((t) => t.market).length;
      toast(`${created.length} new ideas added${withData ? ` · ${withData} with live Etsy data` : ""}`);
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setGenerating(false);
    }
  }

  const activeFilters = [niche, season, aesthetic, audience].filter(Boolean).length + (savedOnly ? 1 : 0);

  return (
    <>
      <PageHeader
        eyebrow="Discover"
        title="Trend Radar"
        description="Browse design opportunities, save the promising ones, and turn them into design projects."
        actions={
          <>
            {sampleCount > 0 && <Button variant="secondary" onClick={clearSamples}>Remove sample ideas</Button>}
            <Button onClick={generate} loading={generating}>
              <Wand2 className="size-4" />
              Generate {activeFilters ? "matching " : ""}ideas
            </Button>
          </>
        }
      />

      <div className="mb-5 flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-sm text-amber-900">
        <Info className="mt-0.5 size-4 shrink-0" />
        <p>
          {etsyLive ? (
            <><strong>Etsy market data is live</strong> for competition and prices — use <em>Etsy data</em> on any idea. Demand isn&apos;t measured yet, so opportunity scores remain estimates. </>
          ) : (
            <><strong>No live market data is connected.</strong> </>
          )}
          Ideas labelled <em>Simulated</em> are sample data; ideas labelled <em>AI brainstorm</em> are {aiLive ? "generated by OpenAI from general knowledge" : "generated by the built-in simulator"}. Validate with real search and sales data before investing.
        </p>
      </div>

      <Card className="mb-4 p-4">
        <div className="flex flex-col gap-3 text-sm md:flex-row md:items-start">
          <p className="w-36 shrink-0 font-medium">Selling calendar</p>
          <div className="flex flex-1 flex-wrap gap-1.5">
            {calendar.now.map((r) => (
              <button key={r.season} onClick={() => setSeason(season === r.season ? "" : r.season)} className={cn("rounded-full px-2.5 py-1 text-xs ring-1", season === r.season ? "bg-emerald-600 text-white ring-emerald-600" : "bg-emerald-50 text-emerald-800 ring-emerald-200 hover:bg-emerald-100")} title={`List ${listingWindowText(r.season)}`}>
                {r.info.label} · now{r.daysLeft != null ? ` (${r.daysLeft}d left)` : ""}
              </button>
            ))}
            {calendar.soon.map((r) => (
              <button key={r.season} onClick={() => setSeason(season === r.season ? "" : r.season)} className={cn("rounded-full px-2.5 py-1 text-xs ring-1", season === r.season ? "bg-sky-600 text-white ring-sky-600" : "bg-sky-50 text-sky-800 ring-sky-200 hover:bg-sky-100")} title={`List ${listingWindowText(r.season)}`}>
                {r.info.label} · in {r.opensIn}d
              </button>
            ))}
          </div>
        </div>
        <p className="mt-2 text-xs text-zinc-500">Green: list now. Blue: design now so listings are live when the window opens. Click one to filter, then Generate for ideas in that season. Windows allow for production and shipping time.</p>
      </Card>

      <Card className="mb-6 p-3">
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-[1.4fr_repeat(5,1fr)]">
          <div className="relative sm:col-span-2 lg:col-span-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-zinc-400" />
            <Input placeholder="Search ideas, keywords, phrases…" value={q} onChange={(e) => setQ(e.target.value)} className="pl-9" />
          </div>
          <Select value={niche} onChange={(e) => setNiche(e.target.value)} aria-label="Niche">
            <option value="">All niches</option>
            {niches.map((n) => <option key={n}>{n}</option>)}
          </Select>
          <Select value={season} onChange={(e) => setSeason(e.target.value)} aria-label="Season">
            <option value="">All seasons</option>
            {SEASONS.map((s) => { const st = seasonStatus(s); return <option key={s} value={s}>{seasonLabel(s)}{s === "evergreen" ? "" : st.status === "now" ? " — selling now" : st.status === "soon" ? " — coming up" : " — out of season"}</option>; })}
          </Select>
          <Select value={aesthetic} onChange={(e) => setAesthetic(e.target.value)} aria-label="Aesthetic">
            <option value="">All aesthetics</option>
            {aesthetics.map((a) => <option key={a}>{a}</option>)}
          </Select>
          <Select value={audience} onChange={(e) => setAudience(e.target.value)} aria-label="Audience">
            <option value="">All audiences</option>
            {audiences.map((a) => <option key={a}>{a}</option>)}
          </Select>
          <Select value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} aria-label="Sort">
            <option value="timing">Best timing</option>
            <option value="score">Highest opportunity</option>
            <option value="competition">Lowest competition</option>
            <option value="newest">Newest</option>
          </Select>
        </div>
        <div className="mt-2 flex items-center justify-between px-1">
          <label className="flex items-center gap-2 text-xs text-zinc-600">
            <input type="checkbox" checked={savedOnly} onChange={(e) => setSavedOnly(e.target.checked)} className="accent-brand-600" />
            Saved ideas only
          </label>
          {hiddenOff > 0 && (
            <label className="flex items-center gap-2 text-xs text-zinc-600">
              <input type="checkbox" checked={hideOff} onChange={(e) => setHideOff(e.target.checked)} className="accent-brand-600" />
              Hide out-of-season ({hiddenOff})
            </label>
          )}
          <span className="flex items-center gap-3 text-xs text-zinc-400">
            {filtered.length} of {trends.length} ideas
            {activeFilters > 0 && (
              <button className="inline-flex items-center gap-1 text-brand-600" onClick={() => { setNiche(""); setSeason(""); setAesthetic(""); setAudience(""); setSavedOnly(false); setQ(""); }}>
                <RefreshCw className="size-3" />Reset
              </button>
            )}
          </span>
        </div>
      </Card>

      {filtered.length === 0 ? (
        <EmptyState icon={<Radar className="size-5" />} title="No ideas match these filters" description="Clear filters or generate new ideas for this combination." action={<Button onClick={generate} loading={generating}>Generate ideas</Button>} />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
          {filtered.map((t) => (
            <TrendCard key={t.id} trend={t} onOpen={() => setOpen(t)} onToggleSave={() => toggleSave(t)} etsyLive={etsyLive} researching={researching === t.id} onResearch={() => research(t)} />
          ))}
        </div>
      )}

      <Modal open={!!open} onClose={() => setOpen(null)} title={open?.title ?? ""} wide footer={open && (
        <>
          <Button variant="ghost" onClick={() => remove(open)}><Trash2 className="size-4" />Delete</Button>
          <Button variant="secondary" onClick={() => toggleSave(open)}>{open.saved ? <BookmarkCheck className="size-4" /> : <Bookmark className="size-4" />}{open.saved ? "Saved" : "Save idea"}</Button>
          <Link href={`/studio?trend=${open.id}`} className={buttonClass("primary")}><Sparkles className="size-4" />Turn into design project</Link>
        </>
      )}>
        {open && <TrendDetail t={open} etsyLive={etsyLive} researching={researching === open.id} onResearch={() => research(open)} />}
      </Modal>
    </>
  );
}

function ScoreRing({ score }: { score: number }) {
  const r = 20, c = 2 * Math.PI * r;
  const color = score >= 80 ? "#059669" : score >= 65 ? "#6941f5" : "#d97706";
  return (
    <div className="relative size-14 shrink-0">
      <svg viewBox="0 0 48 48" className="size-14 -rotate-90">
        <circle cx="24" cy="24" r={r} fill="none" stroke="#f4f4f5" strokeWidth="4" />
        <circle cx="24" cy="24" r={r} fill="none" stroke={color} strokeWidth="4" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - score / 100)} />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center font-display text-sm font-semibold tabular-nums">{score}</span>
    </div>
  );
}

const compTone = { low: "green", medium: "amber", high: "red" } as const;

interface ResearchProps { etsyLive: boolean; researching: boolean; onResearch: () => void }

const money = (n: number, currency: string | null) =>
  currency ? new Intl.NumberFormat("en-US", { style: "currency", currency, maximumFractionDigits: n < 100 ? 2 : 0 }).format(n) : n.toFixed(2);
const compact = (n: number) => new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(n);
const medianListings = (m: MarketSnapshot) => {
  const c = m.keywords.map((k) => k.activeListings).sort((a, b) => a - b);
  return c[Math.floor((c.length - 1) / 2)] ?? 0;
};

function TrendCard({ trend: t, onOpen, onToggleSave, etsyLive, researching, onResearch }: { trend: TrendIdea; onOpen: () => void; onToggleSave: () => void } & ResearchProps) {
  const src = SOURCE[t.source];
  return (
    <Card className="group flex flex-col p-5 transition hover:border-brand-200 hover:shadow-md">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <Badge tone={src.tone} icon={src.icon}>{src.label}</Badge>
          <button onClick={onOpen} className="mt-2 block text-left font-display text-[15px] font-semibold leading-snug tracking-tight hover:text-brand-700">{t.title}</button>
          <p className="mt-1 text-xs text-zinc-500">{t.niche} · {t.audience}</p>
        </div>
        <ScoreRing score={t.opportunityScore} />
      </div>
      <p className="mt-3 line-clamp-2 text-sm text-zinc-600">{t.concept}</p>
      <div className="mt-3 flex flex-wrap gap-1.5">
        <Badge tone="brand">{labelFor(DESIGN_STYLES, t.style)}</Badge>
        <TimingBadge season={t.season} />
        <Badge>{t.aesthetic}</Badge>
        <Badge tone={compTone[t.competition]}>{titleCase(t.competition)} competition{t.market ? " · Etsy" : ""}</Badge>
      </div>
      {t.market && (
        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-emerald-50/60 px-3 py-2 text-xs text-emerald-900">
          <BarChart3 className="size-3.5" />
          <span><strong className="tabular-nums">{compact(medianListings(t.market))}</strong> Etsy listings</span>
          {t.market.price && <span>median <strong className="tabular-nums">{money(t.market.price.median, t.market.currency)}</strong></span>}
          <span className="text-emerald-700/70">{timeAgo(t.market.fetchedAt)}</span>
        </div>
      )}
      <div className="mt-auto flex items-center justify-between pt-4">
        <PaletteSwatches colors={t.palette} size="sm" />
        <div className="flex items-center gap-1">
          <button onClick={onToggleSave} className={cn("rounded-lg p-2 transition", t.saved ? "text-brand-600" : "text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700")} aria-label={t.saved ? "Unsave" : "Save"}>
            {t.saved ? <BookmarkCheck className="size-4" /> : <Bookmark className="size-4" />}
          </button>
          {etsyLive && (
            <Button size="sm" variant="ghost" onClick={onResearch} loading={researching} title="Fetch live Etsy listing counts, prices and tags">
              {!researching && <BarChart3 className="size-4" />}Etsy data
            </Button>
          )}
          <Button size="sm" variant="secondary" onClick={onOpen}>Details</Button>
          <Link href={`/studio?trend=${t.id}`} className={buttonClass("dark", "sm")}>Design it</Link>
        </div>
      </div>
    </Card>
  );
}

function TrendDetail({ t, etsyLive, researching, onResearch }: { t: TrendIdea } & ResearchProps) {
  const src = SOURCE[t.source];
  const rows: [string, React.ReactNode][] = [
    ["Target audience", t.audience],
    ["Niche", t.niche],
    ["Design concept", t.concept],
    ["Suggested artwork", t.suggestedArtwork],
    ["Design style", labelFor(DESIGN_STYLES, t.style)],
    ["Aesthetic", t.aesthetic],
    ["Seasonality", <span key="s" className="flex flex-wrap items-center gap-2"><TimingBadge season={t.season} />{t.season !== "evergreen" && <span className="text-xs text-zinc-500">Peak {SEASON_INFO[t.season as Season]?.peak} · list {listingWindowText(t.season as Season)}</span>}</span>],
    ["Competition", <span key="c" className="flex items-center gap-2"><Badge tone={compTone[t.competition]}>{titleCase(t.competition)}</Badge><span className="text-xs text-zinc-500">{t.market ? "measured on Etsy" : "estimate"}</span></span>],
  ];
  return (
    <div className="grid gap-6 p-5 md:grid-cols-[1fr_280px]">
      <div className="space-y-5">
        <dl className="divide-y divide-zinc-100 rounded-xl border border-zinc-100">
          {rows.map(([k, v]) => (
            <div key={k} className="grid grid-cols-[150px_1fr] gap-3 px-4 py-2.5 text-sm">
              <dt className="text-zinc-500">{k}</dt>
              <dd className="text-zinc-900">{v}</dd>
            </div>
          ))}
        </dl>
        <div>
          <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-zinc-500">Suggested phrases</h4>
          <div className="flex flex-wrap gap-2">{t.phrases.map((p) => <span key={p} className="rounded-xl border border-zinc-200 px-3 py-1.5 text-sm">“{p}”</span>)}</div>
        </div>
        <div>
          <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-zinc-500">Keyword suggestions</h4>
          <div className="flex flex-wrap gap-1.5">{t.keywords.map((k) => <Badge key={k}>{k}</Badge>)}</div>
        </div>
        <MarketPanel t={t} etsyLive={etsyLive} researching={researching} onResearch={onResearch} />
      </div>
      <div className="space-y-4">
        <div className="rounded-xl bg-zinc-50 p-4 text-center">
          <div className="text-xs text-zinc-500">Opportunity score</div>
          <div className="font-display text-5xl font-semibold tabular-nums">{t.opportunityScore}</div>
          <Badge tone={src.tone} icon={src.icon} className="mt-2">{src.label}</Badge>
        </div>
        <div>
          <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-zinc-500">Color palette</h4>
          <div className="grid grid-cols-4 overflow-hidden rounded-xl border border-zinc-200">
            {t.palette.map((c) => (
              <div key={c}><div className="h-12" style={{ background: c }} /><div className="py-1 text-center font-mono text-[10px] text-zinc-500">{c}</div></div>
            ))}
          </div>
        </div>
        <div>
          <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-zinc-500">Why it's an opportunity</h4>
          <p className="text-sm leading-relaxed text-zinc-600">{t.reasoning}</p>
        </div>
      </div>
    </div>
  );
}

function MarketPanel({ t, etsyLive, researching, onResearch }: { t: TrendIdea } & ResearchProps) {
  const m = t.market;
  return (
    <div className="rounded-xl border border-zinc-200 p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h4 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-zinc-500"><BarChart3 className="size-3.5" />Etsy market data</h4>
        {etsyLive ? (
          <Button size="sm" variant="secondary" onClick={onResearch} loading={researching}>{m ? "Refresh" : "Fetch live data"}</Button>
        ) : (
          <span className="text-xs text-zinc-400">Etsy not connected</span>
        )}
      </div>
      {!m ? (
        <p className="text-sm text-zinc-500">{etsyLive ? "Measure real competition and prices for this idea's keywords on Etsy." : "Add ETSY_API_KEY and ETSY_SHARED_SECRET to measure real competition and prices."}</p>
      ) : (
        <div className="space-y-4 text-sm">
          <table className="w-full">
            <thead className="text-left text-xs text-zinc-500"><tr><th className="pb-1 font-medium">Keyword</th><th className="pb-1 text-right font-medium">Active listings</th></tr></thead>
            <tbody className="divide-y divide-zinc-100">
              {m.keywords.map((k) => <tr key={k.keyword}><td className="py-1.5">{k.keyword}</td><td className="py-1.5 text-right tabular-nums">{k.activeListings.toLocaleString("en-US")}</td></tr>)}
            </tbody>
          </table>
          {m.price && (
            <div>
              <div className="mb-1 text-xs text-zinc-500">Prices across {m.sampleSize} top-ranked listings ({m.currency})</div>
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="rounded-lg bg-zinc-50 p-2"><div className="text-[11px] text-zinc-500">Typical low</div><div className="font-semibold tabular-nums">{money(m.price.p25, m.currency)}</div></div>
                <div className="rounded-lg bg-zinc-50 p-2"><div className="text-[11px] text-zinc-500">Median</div><div className="font-semibold tabular-nums">{money(m.price.median, m.currency)}</div></div>
                <div className="rounded-lg bg-zinc-50 p-2"><div className="text-[11px] text-zinc-500">Typical high</div><div className="font-semibold tabular-nums">{money(m.price.p75, m.currency)}</div></div>
              </div>
              {m.avgFavorites !== null && <div className="mt-1.5 text-xs text-zinc-500">Average favorites per listing: <span className="tabular-nums">{m.avgFavorites.toLocaleString("en-US")}</span></div>}
            </div>
          )}
          {m.topTags.length > 0 && (
            <div>
              <div className="mb-1 text-xs text-zinc-500">Tags competitors use most</div>
              <div className="flex flex-wrap gap-1.5">{m.topTags.map((x) => <Badge key={x.tag}>{x.tag} <span className="text-zinc-400">{x.count}</span></Badge>)}</div>
            </div>
          )}
          <p className="text-[11px] leading-relaxed text-zinc-400">
            Measured on Etsy {formatDate(m.fetchedAt, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}. Competition: under 10k listings = low, under 100k = medium, above = high (rule of thumb). Shows supply and pricing only, not how many people are searching.
          </p>
        </div>
      )}
    </div>
  );
}
