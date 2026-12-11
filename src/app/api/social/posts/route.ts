import { z } from "zod";
import { handle } from "@/lib/api";
import { getRepository } from "@/lib/db";
import { deletePosts, generateSocialPosts, updatePosts } from "@/lib/services/social";

export const maxDuration = 300;

/** All planned posts. */
export const GET = handle(async () => ({ posts: (await (await getRepository()).social.get()).posts }));

const platform = z.enum(["pinterest", "instagram", "tiktok"]);
const Patch = z
  .object({
    title: z.string().max(200),
    text: z.string().max(2200),
    hashtags: z.array(z.string().max(60)).max(30),
    board: z.string().max(100),
    altText: z.string().max(500),
    keywords: z.array(z.string().max(80)).max(20),
    videoIdea: z.string().max(600),
    status: z.enum(["draft", "approved", "posted"]),
    scheduledFor: z.iso.datetime().nullable(),
  })
  .partial();

const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("generate"), listingIds: z.array(z.number().int().positive()).min(1).max(8), platforms: z.array(platform).min(1).max(3) }),
  z.object({ action: z.literal("update"), changes: z.array(z.object({ id: z.string().max(64), patch: Patch })).min(1).max(500) }),
  z.object({ action: z.literal("delete"), ids: z.array(z.string().max(64)).min(1).max(1500) }),
]);

/** Drafts, edits and deletes posts. Nothing here publishes anywhere. */
export const POST = handle(async (req: Request) => {
  const repo = await getRepository();
  const body = Body.parse(await req.json());
  if (body.action === "generate") return generateSocialPosts(repo, body.listingIds, body.platforms);
  if (body.action === "update") return { posts: await updatePosts(repo, body.changes) };
  return deletePosts(repo, body.ids);
});
