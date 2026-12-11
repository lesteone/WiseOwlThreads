import { handle } from "@/lib/api";
import { isEtsyMarketEnabled } from "@/lib/config";
import { getRepository } from "@/lib/db";
import { EtsyApiError, fetchEtsyMarketData } from "@/lib/integrations/etsy-market";
import { UserFacingError } from "@/lib/services/designs";

export const maxDuration = 120;

type Ctx = { params: Promise<{ id: string }> };

/**
 * Refreshes live Etsy market data for one trend idea. Updates the competition
 * estimate from measured listing counts; the opportunity score and reasoning
 * are left as-is because Etsy data says nothing about demand.
 */
export const POST = handle(async (_req: Request, { params }: Ctx) => {
  if (!isEtsyMarketEnabled()) throw new UserFacingError("Etsy isn't connected. Set ETSY_API_KEY and ETSY_SHARED_SECRET, then redeploy.");
  const repo = await getRepository();
  const trend = await repo.trends.get((await params).id);
  if (!trend) throw new UserFacingError("Idea not found", 404);
  try {
    const market = await fetchEtsyMarketData(trend.keywords);
    return await repo.trends.update(trend.id, { market, competition: market.competition });
  } catch (e) {
    if (e instanceof EtsyApiError) throw new UserFacingError(e.message, e.status === 429 ? 429 : 502);
    throw e;
  }
});
