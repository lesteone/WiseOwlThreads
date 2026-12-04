import { getRepositoryOrRedirect } from "@/lib/db";
import { isEtsyMarketEnabled, isOpenAIEnabled } from "@/lib/config";
import { TrendRadar } from "./trend-radar";

export const metadata = { title: "Trend Radar" };

export default async function TrendsPage() {
  const repo = await getRepositoryOrRedirect();
  return <TrendRadar initial={await repo.trends.list()} aiLive={isOpenAIEnabled()} etsyLive={isEtsyMarketEnabled()} />;
}
