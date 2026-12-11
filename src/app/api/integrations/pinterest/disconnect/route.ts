import { handle } from "@/lib/api";
import { getRepository } from "@/lib/db";
import { disconnectPinterest } from "@/lib/services/social";

/** Forgets the stored Pinterest tokens. (To fully revoke, remove the app in Pinterest → Settings → Security → Apps.) */
export const POST = handle(async () => {
  await disconnectPinterest(await getRepository());
  return { ok: true };
});
