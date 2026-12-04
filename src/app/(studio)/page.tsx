import { ArrowRight, BookImage, CheckCircle2, Clock, FileText, Radar, Rocket, Sparkles } from "lucide-react";
import Link from "next/link";
import { Artwork } from "@/components/ui/artwork";
import { Badge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { StatusBadge } from "@/components/status-badge";
import { getRepositoryOrRedirect } from "@/lib/db";
import { DESIGN_STYLES, WORKFLOW_STEPS } from "@/lib/types";
import { labelFor, timeAgo } from "@/lib/utils";

export default async function DashboardPage() {
  const repo = await getRepositoryOrRedirect();
  const [designs, listings, workflows, projects, settings, trends] = await Promise.all([
    repo.designs.list(),
    repo.listings.list(),
    repo.workflows.list(),
    repo.projects.list(),
    repo.settings.get(),
    repo.trends.list(),
  ]);
  const kept = designs.filter((d) => d.status !== "draft");
  const isPublished = (designId: string) => workflows.find((w) => w.designId === designId)?.steps.find((s) => s.key === "published")?.status === "complete";
  const stats = [
    { label: "Designs created", value: designs.length, sub: `${kept.length} in library`, icon: Sparkles, href: "/designs" },
    { label: "Awaiting approval", value: designs.filter((d) => d.status === "saved").length, sub: "Saved, not yet approved", icon: Clock, href: "/designs?status=saved" },
    { label: "Listings ready", value: listings.filter((l) => l.status === "ready" && !isPublished(l.designId)).length, sub: "Reviewed & ready to publish", icon: FileText, href: "/listings" },
    { label: "Published products", value: workflows.filter((w) => isPublished(w.designId)).length, sub: "Marked published by you", icon: CheckCircle2, href: "/products" },
  ];

  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";

  return (
    <>
      <PageHeader
        eyebrow={settings.brand.name}
        title={`${greeting} — let's make something.`}
        description="Go from idea to print-ready artwork, listings and launch — with you approving every step."
        actions={
          <>
            <Link href="/trends" className={buttonClass("secondary")}><Radar className="size-4" />Discover Trends</Link>
            <Link href="/listings" className={buttonClass("secondary")}><FileText className="size-4" />Create Listing</Link>
            <Link href="/studio" className={buttonClass("primary")}><Sparkles className="size-4" />Create New Design</Link>
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 md:gap-4 xl:grid-cols-4">
        {stats.map(({ label, value, sub, icon: Icon, href }) => (
          <Link key={label} href={href}>
            <Card className="group h-full p-5 transition hover:border-brand-200 hover:shadow-md">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-zinc-500">{label}</span>
                <span className="flex size-8 items-center justify-center rounded-lg bg-zinc-50 text-zinc-500 group-hover:bg-brand-50 group-hover:text-brand-600">
                  <Icon className="size-4" />
                </span>
              </div>
              <div className="mt-3 font-display text-3xl font-semibold tracking-tight tabular-nums">{value}</div>
              <div className="mt-1 text-xs text-zinc-400">{sub}</div>
            </Card>
          </Link>
        ))}
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader title="Recent designs" description="Latest artwork in your library" action={<Link href="/designs" className="inline-flex items-center gap-1 text-xs font-medium text-brand-600 hover:text-brand-700">View all <ArrowRight className="size-3" /></Link>} />
          {kept.length === 0 ? (
            <div className="p-10 text-center text-sm text-zinc-500">No saved designs yet. <Link className="text-brand-600" href="/studio">Create your first →</Link></div>
          ) : (
            <div className="grid grid-cols-2 gap-3 p-5 sm:grid-cols-3">
              {kept.slice(0, 6).map((d) => (
                <Link key={d.id} href={`/designs/${d.id}`} className="group">
                  <Artwork src={d.imageUrl} alt={d.name} className="aspect-[5/6] rounded-xl border border-zinc-100 transition group-hover:border-brand-200" />
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <span className="truncate text-sm font-medium">{d.name}</span>
                    <StatusBadge status={d.status} />
                  </div>
                  <span className="text-xs text-zinc-400">{labelFor(DESIGN_STYLES, d.brief.style)} · {timeAgo(d.createdAt)}</span>
                </Link>
              ))}
            </div>
          )}
        </Card>

        <div className="space-y-6">
          <Card>
            <CardHeader title="Recent projects" description="Design briefs you've worked on" />
            <ul className="divide-y divide-zinc-100 p-2">
              {projects.slice(0, 5).map((p) => {
                const count = designs.filter((d) => d.projectId === p.id).length;
                return (
                  <li key={p.id}>
                    <Link href={`/studio?project=${p.id}`} className="flex items-center justify-between rounded-xl px-3 py-2.5 hover:bg-zinc-50">
                      <div className="min-w-0">
                        <div className="truncate text-sm font-medium">{p.name}</div>
                        <div className="text-xs text-zinc-400">{p.brief.niche || "No niche"} · {timeAgo(p.updatedAt)}</div>
                      </div>
                      <Badge>{count} {count === 1 ? "variation" : "variations"}</Badge>
                    </Link>
                  </li>
                );
              })}
              {projects.length === 0 && <li className="p-6 text-center text-sm text-zinc-500">No projects yet.</li>}
            </ul>
          </Card>

          <Card className="overflow-hidden">
            <CardHeader title="Launch pipeline" description="Where your products are" action={<Link href="/launch" className="text-xs font-medium text-brand-600"><Rocket className="size-4" /></Link>} />
            <div className="space-y-2.5 p-5">
              {WORKFLOW_STEPS.map((s) => {
                const n = workflows.filter((w) => w.steps.find((x) => x.key === s.key)?.status === "complete").length;
                const pct = workflows.length ? (n / workflows.length) * 100 : 0;
                return (
                  <div key={s.key} className="flex items-center gap-3 text-xs">
                    <span className="w-36 shrink-0 truncate text-zinc-500">{s.label}</span>
                    <div className="h-1.5 flex-1 rounded-full bg-zinc-100"><div className="h-full rounded-full bg-brand-500" style={{ width: `${pct}%` }} /></div>
                    <span className="w-6 text-right tabular-nums text-zinc-600">{n}</span>
                  </div>
                );
              })}
            </div>
          </Card>
        </div>
      </div>

      <Card className="mt-6">
        <CardHeader title="Saved trend ideas" description="Ideas you've bookmarked in Trend Radar" action={<Link href="/trends" className="inline-flex items-center gap-1 text-xs font-medium text-brand-600">Open Trend Radar <ArrowRight className="size-3" /></Link>} />
        <div className="grid gap-3 p-5 md:grid-cols-3">
          {trends.filter((t) => t.saved).slice(0, 3).map((t) => (
            <Link key={t.id} href={`/studio?trend=${t.id}`} className="rounded-xl border border-zinc-100 p-4 transition hover:border-brand-200 hover:bg-brand-50/30">
              <div className="flex items-center justify-between">
                <Badge tone={t.source === "verified" ? "green" : "amber"}>{t.source === "verified" ? "Verified" : t.source === "ai-generated" ? "AI brainstorm" : "Simulated"}</Badge>
                <span className="font-display text-lg font-semibold tabular-nums">{t.opportunityScore}</span>
              </div>
              <div className="mt-2 text-sm font-medium">{t.title}</div>
              <div className="mt-0.5 text-xs text-zinc-500">{t.niche} · {t.audience}</div>
            </Link>
          ))}
          {!trends.some((t) => t.saved) && <p className="text-sm text-zinc-500">No saved ideas yet.</p>}
        </div>
      </Card>
      <div className="h-4" />
      <p className="text-center text-xs text-zinc-400"><BookImage className="mr-1 inline size-3" />Nothing is ever published without your explicit approval.</p>
    </>
  );
}
