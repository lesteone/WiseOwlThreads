import { Sidebar } from "@/components/layout/sidebar";
import { isOpenAIEnabled, isSupabaseEnabled } from "@/lib/config";
import { signOut } from "../auth/actions";

export const dynamic = "force-dynamic";

export default async function StudioLayout({ children }: { children: React.ReactNode }) {
  let email: string | null = null;
  if (isSupabaseEnabled()) {
    const { createSupabaseServerClient } = await import("@/lib/supabase/server");
    const { data } = await (await createSupabaseServerClient()).auth.getUser();
    email = data.user?.email ?? null;
  }
  return (
    <div className="min-h-screen">
      <Sidebar aiMode={isOpenAIEnabled() ? "live" : "mock"} storage={isSupabaseEnabled() ? "supabase" : "local"} demo={!isSupabaseEnabled() && !!process.env.VERCEL} userEmail={email} signOut={email ? signOut : undefined} />
      <main className="lg:pl-64">
        <div className="mx-auto max-w-[1400px] px-4 py-6 sm:px-6 md:py-10 lg:px-10">{children}</div>
      </main>
    </div>
  );
}
