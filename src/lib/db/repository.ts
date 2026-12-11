import type { AppSettings, Design, DesignProject, LaunchWorkflow, Listing, Mockup, SocialStore, TrendIdea } from "../types";

/** Minimal CRUD contract every storage backend implements. */
export interface Collection<T extends { id: string }> {
  list(): Promise<T[]>;
  get(id: string): Promise<T | null>;
  insert(item: T): Promise<T>;
  insertMany(items: T[]): Promise<T[]>;
  update(id: string, patch: Partial<T>): Promise<T | null>;
  remove(id: string): Promise<boolean>;
}

/** Per-user integration record. Secret material inside `config` must be encrypted (see lib/crypto). */
export interface StoredCredential {
  config: Record<string, unknown>;
  status: "connected" | "disconnected" | "error";
}

export interface Repository {
  backend: "local" | "supabase";
  userId: string;
  trends: Collection<TrendIdea>;
  projects: Collection<DesignProject>;
  designs: Collection<Design>;
  listings: Collection<Listing>;
  workflows: Collection<LaunchWorkflow>;
  mockups: Collection<Mockup>;
  settings: { get(): Promise<AppSettings>; save(s: AppSettings): Promise<AppSettings> };
  /** Social Planner posts and the Pinterest connection. Server-only (kept out of `settings`). */
  social: { get(): Promise<SocialStore>; save(s: SocialStore): Promise<void> };
  credentials: {
    get(provider: "etsy"): Promise<StoredCredential | null>;
    save(provider: "etsy", cred: StoredCredential): Promise<void>;
    remove(provider: "etsy"): Promise<void>;
  };
  /** Store binary artwork and return a URL the browser can load. */
  saveImage(key: string, data: Buffer, contentType: string): Promise<string>;
  deleteImage(url: string): Promise<void>;
}

export const EMPTY_SOCIAL: SocialStore = { posts: [], pinterest: null };

export const byNewest = <T extends { createdAt: string }>(a: T, b: T) => b.createdAt.localeCompare(a.createdAt);
