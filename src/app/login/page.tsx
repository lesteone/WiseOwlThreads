import { redirect } from "next/navigation";
import { isSupabaseEnabled } from "@/lib/config";
import { LoginForm } from "./login-form";

export const metadata = { title: "Sign in" };
export const dynamic = "force-dynamic";

export default function LoginPage() {
  if (!isSupabaseEnabled()) redirect("/"); // local mode has no auth
  return (
    <div className="flex min-h-screen items-center justify-center bg-ink px-4">
      <div className="w-full max-w-sm">
        <div className="mb-8 text-center">
          <div className="mx-auto mb-4 size-11 rounded-2xl bg-gradient-to-br from-brand-400 via-brand-600 to-fuchsia-500" />
          <h1 className="font-display text-xl font-semibold text-white">MerchFlow Studio</h1>
          <p className="mt-1 text-sm text-zinc-400">Sign in to your private studio</p>
        </div>
        <LoginForm />
      </div>
    </div>
  );
}
