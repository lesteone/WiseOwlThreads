"use server";
import { redirect } from "next/navigation";
import { isSupabaseEnabled } from "@/lib/config";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export interface AuthState { error?: string; message?: string }

export async function signIn(_prev: AuthState, form: FormData): Promise<AuthState> {
  if (!isSupabaseEnabled()) redirect("/");
  const sb = await createSupabaseServerClient();
  const mode = form.get("mode");
  const email = String(form.get("email") ?? "").trim();
  const password = String(form.get("password") ?? "");
  if (!email || password.length < 8) return { error: "Enter your email and a password of at least 8 characters." };
  if (mode === "signup") {
    const { data, error } = await sb.auth.signUp({ email, password });
    if (error) return { error: error.message };
    if (!data.session) return { message: "Check your inbox to confirm your email, then sign in." };
  } else {
    const { error } = await sb.auth.signInWithPassword({ email, password });
    if (error) return { error: error.message };
  }
  redirect("/");
}

export async function signOut() {
  if (isSupabaseEnabled()) await (await createSupabaseServerClient()).auth.signOut();
  redirect("/login");
}
