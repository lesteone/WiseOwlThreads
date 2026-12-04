import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { config } from "../config";

export interface SetupProblem {
  check: string;
  message: string;
  hint: string;
}

// Columns added after the first release; a missing one names the migration to run.
const COLUMNS: Record<string, string> = { user_settings: "user_id", trend_ideas: "id, market" };
const MIGRATION_HINTS: Record<string, string> = {
  trend_ideas: "If the message mentions the column \"market\", run supabase/migrations/002_trend_market_data.sql in the Supabase SQL Editor.",
};

const TABLES = ["trend_ideas", "design_projects", "designs", "product_listings", "launch_workflows", "mockups", "user_settings"];

/**
 * Verifies the Supabase project matches supabase/schema.sql. Runs only for a
 * signed-in user, so the messages (table/bucket names) are shown to the owner only.
 */
export async function checkSupabaseSetup(sb: SupabaseClient, userId: string): Promise<SetupProblem[]> {
  const problems: SetupProblem[] = [];
  const results = await Promise.all(
    TABLES.map(async (t) => ({ t, res: await sb.from(t).select(COLUMNS[t] ?? "id").limit(1) })),
  );
  for (const { t, res } of results) {
    if (!res.error) continue;
    const columnMissing = /column .* does not exist|42703|PGRST204/i.test(`${res.error.message} ${res.error.code}`);
    const missing = !columnMissing && /does not exist|schema cache|PGRST205|42P01/i.test(`${res.error.message} ${res.error.code}`);
    const denied = res.error.code === "42501" || /permission denied/i.test(res.error.message);
    problems.push({
      check: `Table public.${t}`,
      message: `${res.error.message}${res.error.code ? ` (${res.error.code})` : ""}`,
      hint: columnMissing
        ? MIGRATION_HINTS[t] ?? "A column is missing. Run the latest files in supabase/migrations/."
        : missing
        ? "The table is missing. Run supabase/schema.sql in the Supabase SQL Editor (it is safe to run again)."
        : denied
          ? "Signed-in users have no privileges on this table. Run the \"Table privileges\" grant statements from supabase/schema.sql (or the whole file again) in the Supabase SQL Editor."
          : "Check that schema.sql ran completely, including the Row Level Security section at the end.",
    });
  }
  const bucket = await sb.storage.from(config.supabase.bucket).list(userId, { limit: 1 });
  if (bucket.error) {
    problems.push({
      check: `Storage bucket "${config.supabase.bucket}"`,
      message: bucket.error.message,
      hint: "Run the Storage section at the end of supabase/schema.sql, or create a public bucket with this name.",
    });
  }
  return problems;
}
