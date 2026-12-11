import "server-only";
import { promises as fs } from "fs";
import os from "os";
import path from "path";
import { generateMockArtwork } from "../ai/mock-artwork";
import { mockListing } from "../ai/mock-text";
import { DEFAULT_SETTINGS, SAMPLE_BRIEFS, SAMPLE_TRENDS } from "../sample-data";
import { WORKFLOW_STEPS, type AppSettings, type Design, type DesignProject, type LaunchWorkflow, type Listing, type Mockup, type SocialStore, type TrendIdea } from "../types";
import { nowISO, uid } from "../utils";
import { byNewest, EMPTY_SOCIAL, type Collection, type Repository, type StoredCredential } from "./repository";

/**
 * Local development backend: a single JSON file in ./.data plus image files.
 * Great for trying the app with zero setup. NOT suitable for serverless
 * production (Vercel's filesystem is ephemeral) — use Supabase there.
 */
// On Vercel the project directory is read-only; only /tmp is writable, and it is
// wiped whenever an instance is recycled. That's acceptable for a demo only.
export const IS_EPHEMERAL = !!process.env.VERCEL;
const DATA_DIR = IS_EPHEMERAL ? path.join(os.tmpdir(), "merchflow-data") : path.join(process.cwd(), ".data");
const DB_FILE = path.join(DATA_DIR, "db.json");
export const IMAGE_DIR = path.join(DATA_DIR, "images");

interface DB {
  trends: TrendIdea[];
  projects: DesignProject[];
  designs: Design[];
  listings: Listing[];
  workflows: LaunchWorkflow[];
  mockups: Mockup[];
  settings: AppSettings;
  credentials?: Record<string, StoredCredential>;
  social?: SocialStore;
}

// Shared via globalThis: Next bundles pages and route handlers separately, so
// module-level variables would give each bundle its own stale copy.
const g = globalThis as unknown as { __mfLocalDb?: { cache: DB | null; mtime: number; queue: Promise<unknown> } };
const state = (g.__mfLocalDb ??= { cache: null, mtime: 0, queue: Promise.resolve() });

async function load(): Promise<DB> {
  try {
    const { mtimeMs } = await fs.stat(DB_FILE);
    if (!state.cache || mtimeMs !== state.mtime) {
      state.cache = JSON.parse(await fs.readFile(DB_FILE, "utf8")) as DB;
      state.mtime = mtimeMs;
    }
  } catch {
    if (!state.cache) {
      state.cache = await seed();
      await persist();
    }
  }
  return state.cache!;
}
async function persist() {
  await fs.mkdir(DATA_DIR, { recursive: true });
  const tmp = DB_FILE + ".tmp";
  await fs.writeFile(tmp, JSON.stringify(state.cache, null, 2));
  await fs.rename(tmp, DB_FILE);
  state.mtime = (await fs.stat(DB_FILE)).mtimeMs;
}
/** Serialise writes so concurrent requests can't clobber each other. */
function mutate<R>(fn: (db: DB) => R | Promise<R>): Promise<R> {
  const run = state.queue.then(async () => {
    const db = await load();
    const result = await fn(db);
    await persist();
    return result;
  });
  state.queue = run.catch(() => undefined);
  return run;
}

function collection<K extends keyof Omit<DB, "settings" | "credentials" | "social">>(key: K): Collection<DB[K][number]> {
  type T = DB[K][number];
  return {
    async list() {
      return [...((await load())[key] as T[])].sort(byNewest);
    },
    async get(id) {
      return ((await load())[key] as T[]).find((x) => x.id === id) ?? null;
    },
    insert: (item) => mutate((db) => ((db[key] as T[]).push(item), item)),
    insertMany: (items) => mutate((db) => ((db[key] as T[]).push(...items), items)),
    update: (id, patch) =>
      mutate((db) => {
        const arr = db[key] as T[];
        const i = arr.findIndex((x) => x.id === id);
        if (i < 0) return null;
        arr[i] = { ...arr[i], ...patch, id };
        return arr[i];
      }),
    remove: (id) =>
      mutate((db) => {
        const arr = db[key] as T[];
        const i = arr.findIndex((x) => x.id === id);
        if (i < 0) return false;
        arr.splice(i, 1);
        return true;
      }),
  };
}

async function writeImage(key: string, data: Buffer) {
  await fs.mkdir(IMAGE_DIR, { recursive: true });
  const safe = key.replace(/[^a-zA-Z0-9._-]/g, "_");
  await fs.writeFile(path.join(IMAGE_DIR, safe), data);
  return `/api/images/${safe}`;
}

async function seed(): Promise<DB> {
  const trends: TrendIdea[] = SAMPLE_TRENDS.map((t) => ({ ...t, id: uid("trd") }));
  const projects: DesignProject[] = [];
  const designs: Design[] = [];
  const workflows: LaunchWorkflow[] = [];
  const listings: Listing[] = [];
  const mockups: Mockup[] = [];

  for (const s of SAMPLE_BRIEFS) {
    const created = new Date(Date.now() - s.daysAgo * 86400000).toISOString();
    const project: DesignProject = { id: uid("prj"), name: s.name, brief: s.brief, createdAt: created, updatedAt: created };
    const id = uid("dsn");
    const imageUrl = await writeImage(`${id}.svg`, Buffer.from(generateMockArtwork(s.brief, 0, "seed")));
    const design: Design = {
      id, projectId: project.id, name: s.name, prompt: `${s.brief.concept} — "${s.brief.text}"`, brief: s.brief, imageUrl,
      format: "svg", width: 4500, height: 5400, transparent: true, provider: "mock", status: s.status, tags: s.tags, createdAt: created, updatedAt: created,
    };
    projects.push(project);
    designs.push(design);
    const done = new Set<string>(["design_created"]);
    if (s.status === "approved") done.add("design_approved").add("artwork_exported");
    if (s.name === "Take the Long Way") {
      const draft = mockListing(design, DEFAULT_SETTINGS.templates[0], DEFAULT_SETTINGS);
      const listing: Listing = { ...draft, id: uid("lst"), designId: id, templateId: "tpl_general", status: "ready", createdAt: created, updatedAt: created };
      listings.push(listing);
      ["mockups_created", "listing_generated", "listing_reviewed"].forEach((k) => done.add(k));
      for (const [name, hex] of [["Natural", "#EFE7DA"], ["Heather Navy", "#2E3A59"], ["Forest", "#2F4A3A"]])
        mockups.push({ id: uid("mck"), designId: id, productType: "tshirt", colorVariant: name, colorHex: hex, provider: "placeholder", createdAt: created });
    }
    workflows.push({
      id: uid("wf"), designId: id, listingId: listings.find((l) => l.designId === id)?.id ?? null, createdAt: created, updatedAt: created,
      steps: WORKFLOW_STEPS.map((st) => ({ key: st.key, status: done.has(st.key) ? "complete" : "pending", approvedAt: done.has(st.key) ? created : null })),
    });
  }
  return { trends, projects, designs, listings, workflows, mockups, settings: { ...DEFAULT_SETTINGS, brand: { ...DEFAULT_SETTINGS.brand } } };
}

export function createLocalRepository(): Repository {
  return {
    backend: "local",
    userId: "local-user",
    trends: collection("trends"),
    projects: collection("projects"),
    designs: collection("designs"),
    listings: collection("listings"),
    workflows: collection("workflows"),
    mockups: collection("mockups"),
    settings: {
      async get() {
        const s = (await load()).settings;
        return { ...DEFAULT_SETTINGS, ...s };
      },
      save: (s) => mutate((db) => (db.settings = s)),
    },
    social: {
      async get() {
        return (await load()).social ?? { ...EMPTY_SOCIAL, posts: [] };
      },
      save: (s) => mutate((db) => void (db.social = s)),
    },
    credentials: {
      async get(provider) {
        return (await load()).credentials?.[provider] ?? null;
      },
      save: (provider, cred) => mutate((db) => void ((db.credentials ??= {})[provider] = cred)),
      remove: (provider) => mutate((db) => void delete db.credentials?.[provider]),
    },
    saveImage: (key, data) => writeImage(key, data),
    async deleteImage(url) {
      const name = url.split("/api/images/")[1];
      if (name) await fs.rm(path.join(IMAGE_DIR, path.basename(name)), { force: true });
    },
  };
}
