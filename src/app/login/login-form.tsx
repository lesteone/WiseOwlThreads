"use client";
import { useActionState, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { signIn, type AuthState } from "../auth/actions";

export function LoginForm() {
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [state, action, pending] = useActionState<AuthState, FormData>(signIn, {});
  return (
    <form action={action} className="space-y-3 rounded-2xl bg-white p-6 shadow-2xl">
      <input type="hidden" name="mode" value={mode} />
      <Input name="email" type="email" placeholder="you@example.com" required autoComplete="email" />
      <Input name="password" type="password" placeholder="Password (8+ characters)" required minLength={8} autoComplete={mode === "signup" ? "new-password" : "current-password"} />
      {state.error && <p className="text-sm text-red-600">{state.error}</p>}
      {state.message && <p className="text-sm text-emerald-700">{state.message}</p>}
      <Button className="w-full" loading={pending}>{mode === "signin" ? "Sign in" : "Create account"}</Button>
      <button type="button" onClick={() => setMode(mode === "signin" ? "signup" : "signin")} className="w-full text-center text-xs text-zinc-500 hover:text-zinc-800">
        {mode === "signin" ? "No account yet? Create one" : "Have an account? Sign in"}
      </button>
    </form>
  );
}
