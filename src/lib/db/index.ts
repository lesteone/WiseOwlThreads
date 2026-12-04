import "server-only";
import { redirect } from "next/navigation";
import { isSupabaseEnabled } from "../config";
import { createSupabaseServerClient } from "../supabase/server";
import { createLocalRepository } from "./local";
import type { Repository } from "./repository";

export type { Repository } from "./repository";

let local: Repository | null = null;

export class UnauthorizedError extends Error {
  constructor() {
    super("Not signed in");
  }
}

/**
 * Returns the data repository for the current request.
 * - Supabase configured → user-scoped Supabase repository (requires sign-in)
 * - Otherwise → local JSON file repository (single local user)
 */
export async function getRepository(): Promise<Repository> {
  if (!isSupabaseEnabled()) return (local ??= createLocalRepository());
  const { createSupabaseRepository } = await import("./supabase");
  const sb = await createSupabaseServerClient();
  const { data } = await sb.auth.getUser();
  if (!data.user) throw new UnauthorizedError();
  return createSupabaseRepository(sb, data.user.id);
}

/** For Server Components: redirects to /login instead of throwing. */
export async function getRepositoryOrRedirect(): Promise<Repository> {
  try {
    return await getRepository();
  } catch (e) {
    if (e instanceof UnauthorizedError) redirect("/login");
    throw e;
  }
}
