import { handle } from "@/lib/api";
import { getRepository } from "@/lib/db";

/** Forgets the stored Etsy tokens. (To fully revoke, remove the app under Etsy → Account settings → Apps.) */
export const POST = handle(async () => {
  await (await getRepository()).credentials.remove("etsy");
  return { ok: true };
});
