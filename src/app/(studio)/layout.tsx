import { Sidebar } from "@/components/layout/sidebar";
import { isOpenAIEnabled, isSupabaseEnabled } from "@/lib/config";
import type { SetupProblem } from "@/lib/supabase/health";
import { signOut } from "../auth/actions";

export const dynamic = "force-dynamic";

export default async function StudioLayout({ children }: { children: React.ReactNode }) {
  let email: string | null = null;
  let problems: SetupProblem[] = [];
  if (isSupabaseEnabled()) {
    const { createSupabaseServerClient } = await import("@/lib/supabase/server");
    const sb = await createSupabaseServerClient();
    const { data } = await sb.auth.getUser();
    email = data.user?.email ?? null;
    if (data.user) {
      const { checkSupabaseSetup } = await import("@/lib/supabase/health");
      problems = await checkSupabaseSetup(sb, data.user.id).catch((e) => [
        { check: "Supabase connection", message: e instanceof Error ? e.message : String(e), hint: "Check NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY in Vercel, then redeploy." },
      ]);
    }
  }
  return (
    <div className="min-h-screen">
      <Sidebar aiMode={isOpenAIEnabled() ? "live" : "mock"} storage={isSupabaseEnabled() ? "supabase" : "local"} demo={!isSupabaseEnabled() && !!process.env.VERCEL} userEmail={email} signOut={email ? signOut : undefined} />
      <main className="lg:pl-64">
        <div className="mx-auto max-w-[1400px] px-4 py-6 sm:px-6 md:py-10 lg:px-10">{problems.length ? <SetupProblems problems={problems} /> : children}</div>
      </main>
    </div>
  );
}

function SetupProblems({ problems }: { problems: SetupProblem[] }) {
  return (
    <div className="mx-auto max-w-2xl py-10">
      <h1 className="font-display text-xl font-semibold">Supabase setup needs attention</h1>
      <p className="mt-1 text-sm text-zinc-500">You&apos;re signed in, but the database doesn&apos;t match what MerchFlow expects. Fix the items below, then reload.</p>
      <ul className="mt-6 space-y-3">
        {problems.map((p) => (
          <li key={p.check} className="rounded-2xl border border-red-200 bg-white p-4 text-sm">
            <div className="font-medium text-red-700">{p.check}</div>
            <div className="mt-1 break-words font-mono text-xs text-zinc-600">{p.message}</div>
            <div className="mt-2 text-zinc-700">{p.hint}</div>
          </li>
        ))}
      </ul>
    </div>
  );
}
