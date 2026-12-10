import { handle } from "@/lib/api";
import { isPrintifyEnabled } from "@/lib/config";
import { getRepository } from "@/lib/db";
import { PrintifyApiError } from "@/lib/integrations/printify";
import { UserFacingError } from "@/lib/services/designs";
import { blueprintOptions, searchCatalog } from "@/lib/services/printify-catalog";

export const maxDuration = 30;

/** Read-only Printify catalog: ?q=phone case searches blanks; ?blueprint=269 lists its print providers and options. */
export const GET = handle(async (req: Request) => {
  await getRepository(); // auth gate
  if (!isPrintifyEnabled()) throw new UserFacingError("Printify isn't connected.");
  const sp = new URL(req.url).searchParams;
  try {
    const bp = Number(sp.get("blueprint"));
    if (bp) return { providers: await blueprintOptions(bp) };
    return { results: await searchCatalog(sp.get("q") ?? "") };
  } catch (e) {
    if (e instanceof PrintifyApiError) throw new UserFacingError(e.message, e.status === 429 ? 429 : 502);
    throw e;
  }
});
