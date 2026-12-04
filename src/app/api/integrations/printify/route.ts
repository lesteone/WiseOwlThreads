import { handle } from "@/lib/api";
import { isPrintifyEnabled } from "@/lib/config";
import { getRepository } from "@/lib/db";
import { getBlueprint, listProducts, listShops, PrintifyApiError } from "@/lib/integrations/printify";
import { UserFacingError } from "@/lib/services/designs";

/**
 * Read-only: the user's Printify shops and, for one shop, its products (used as
 * templates). Returns titles/ids only — never the token.
 */
export const GET = handle(async (req: Request) => {
  await getRepository(); // auth gate
  if (!isPrintifyEnabled()) return { connected: false, shops: [], products: [] };
  const shopId = Number(new URL(req.url).searchParams.get("shop")) || null;
  try {
    const shops = await listShops();
    if (!shopId) return { connected: true, shops, products: [] };
    const products = await listProducts(shopId);
    const blueprintIds = [...new Set(products.map((p) => p.blueprint_id))];
    const blueprints = new Map((await Promise.all(blueprintIds.map((id) => getBlueprint(id).catch(() => null)))).filter(Boolean).map((b) => [b!.id, b!.title]));
    return {
      connected: true,
      shops,
      products: products.map((p) => ({
        id: p.id,
        title: p.title,
        blueprint: blueprints.get(p.blueprint_id) ?? `Blueprint ${p.blueprint_id}`,
        enabledVariants: p.variants.filter((v) => v.is_enabled).length,
        published: !!p.external,
      })),
    };
  } catch (e) {
    if (e instanceof PrintifyApiError) throw new UserFacingError(e.message, e.status === 429 ? 429 : 502);
    throw e;
  }
});
