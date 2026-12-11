import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { config, isOpenAIEnabled } from "../config";
import { DEFAULT_SETTINGS, SAMPLE_TRENDS } from "../sample-data";
import type { AppSettings, SocialStore } from "../types";
import { uid } from "../utils";
import { EMPTY_SOCIAL, type Collection, type Repository, type StoredCredential } from "./repository";

/**
 * Supabase backend. Tables mirror the domain types with snake_case columns
 * (see supabase/schema.sql). Row Level Security scopes every row to auth.uid().
 */
const toSnake = (s: string) => s.replace(/[A-Z]/g, (m) => "_" + m.toLowerCase());
const toCamel = (s: string) => s.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());

function toRow(obj: Record<string, unknown>) {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) if (v !== undefined) out[toSnake(k)] = v;
  return out;
}
function fromRow<T>(row: Record<string, unknown>): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) if (k !== "user_id") out[toCamel(k)] = v;
  return out as T;
}

function check<T>(res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw new Error(`Supabase: ${res.error.message}`);
  return res.data;
}

function collection<T extends { id: string }>(sb: SupabaseClient, table: string, userId: string): Collection<T> {
  return {
    async list() {
      const rows = check(await sb.from(table).select("*").order("created_at", { ascending: false }));
      return (rows ?? []).map((r) => fromRow<T>(r));
    },
    async get(id) {
      const row = check(await sb.from(table).select("*").eq("id", id).maybeSingle());
      return row ? fromRow<T>(row) : null;
    },
    async insert(item) {
      const row = check(await sb.from(table).insert({ ...toRow(item as Record<string, unknown>), user_id: userId }).select().single());
      return fromRow<T>(row);
    },
    async insertMany(items) {
      if (!items.length) return [];
      const rows = check(await sb.from(table).insert(items.map((i) => ({ ...toRow(i as Record<string, unknown>), user_id: userId }))).select());
      return (rows ?? []).map((r) => fromRow<T>(r));
    },
    async update(id, patch) {
      const { id: _ignored, ...rest } = patch as Record<string, unknown>;
      const row = check(await sb.from(table).update(toRow(rest)).eq("id", id).select().maybeSingle());
      return row ? fromRow<T>(row) : null;
    },
    async remove(id) {
      check(await sb.from(table).delete().eq("id", id));
      return true;
    },
  };
}

export function createSupabaseRepository(sb: SupabaseClient, userId: string): Repository {
  const bucket = config.supabase.bucket;
  const trends = collection<import("../types").TrendIdea>(sb, "trend_ideas", userId);
  // Social Planner data shares the user_settings row (under "social") so no migration is needed.
  const rawSettings = async () => {
    const row = check(await sb.from("user_settings").select("data").eq("user_id", userId).maybeSingle());
    return ((row?.data as Record<string, unknown>) ?? {}) as Record<string, unknown> & { social?: unknown };
  };
  return {
    backend: "supabase",
    userId,
    trends: {
      ...trends,
      // Give new accounts the clearly-labelled simulated sample ideas, but only
      // while AI is off: with OpenAI live, an empty list stays empty (so
      // "Remove sample ideas" sticks).
      async list() {
        const rows = await trends.list();
        if (rows.length || isOpenAIEnabled()) return rows;
        return trends.insertMany(SAMPLE_TRENDS.map((t) => ({ ...t, id: uid("trd") })));
      },
    },
    projects: collection(sb, "design_projects", userId),
    designs: collection(sb, "designs", userId),
    listings: collection(sb, "product_listings", userId),
    workflows: collection(sb, "launch_workflows", userId),
    mockups: collection(sb, "mockups", userId),
    settings: {
      async get() {
        const { social: _private, ...data } = await rawSettings();
        return { ...DEFAULT_SETTINGS, ...(data as Partial<AppSettings>) };
      },
      async save(s) {
        // Keep the server-only Social Planner data that lives in the same row.
        const { social } = await rawSettings();
        const { social: _ignored, ...clean } = s as AppSettings & { social?: unknown };
        check(await sb.from("user_settings").upsert({ user_id: userId, data: social ? { ...clean, social } : clean, updated_at: new Date().toISOString() }));
        return clean as AppSettings;
      },
    },
    social: {
      async get() {
        const { social } = await rawSettings();
        return { ...EMPTY_SOCIAL, ...((social as Partial<SocialStore>) ?? {}) };
      },
      async save(social) {
        const data = await rawSettings();
        check(await sb.from("user_settings").upsert({ user_id: userId, data: { ...data, social }, updated_at: new Date().toISOString() }));
      },
    },
    credentials: {
      async get(provider) {
        const row = check(await sb.from("integration_credentials").select("config, status").eq("user_id", userId).eq("provider", provider).maybeSingle());
        return row ? { config: (row.config ?? {}) as Record<string, unknown>, status: row.status as StoredCredential["status"] } : null;
      },
      async save(provider, cred) {
        check(
          await sb
            .from("integration_credentials")
            .upsert({ user_id: userId, provider, config: cred.config, status: cred.status, last_checked_at: new Date().toISOString() }, { onConflict: "user_id,provider" }),
        );
      },
      async remove(provider) {
        check(await sb.from("integration_credentials").delete().eq("user_id", userId).eq("provider", provider));
      },
    },
    async saveImage(key, data, contentType) {
      const objectPath = `${userId}/${key}`;
      // upsert must stay false: an upsert also requires SELECT + UPDATE policies on
      // storage.objects. Keys are unique per design, so nothing is ever overwritten.
      const up = await sb.storage.from(bucket).upload(objectPath, data, { contentType, upsert: false });
      if (up.error) throw new Error(`Supabase Storage (bucket "${bucket}"): ${up.error.message}`);
      return sb.storage.from(bucket).getPublicUrl(objectPath).data.publicUrl;
    },
    async deleteImage(url) {
      const marker = `/object/public/${bucket}/`;
      const p = url.split(marker)[1];
      if (p) await sb.storage.from(bucket).remove([decodeURIComponent(p)]);
    },
  };
}
