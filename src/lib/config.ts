import "server-only";
import type { IntegrationStatus } from "./types";

/** Server-only view of the environment. Never import this from a client component. */
const env = (k: string) => (process.env[k] ?? "").trim();

export const config = {
  openai: {
    apiKey: env("OPENAI_API_KEY"),
    imageModel: env("OPENAI_IMAGE_MODEL") || "gpt-image-2",
    textModel: env("OPENAI_TEXT_MODEL") || "gpt-4.1-mini",
  },
  forceMockAI: env("AI_FORCE_MOCK") === "true",
  supabase: {
    url: env("NEXT_PUBLIC_SUPABASE_URL"),
    anonKey: env("NEXT_PUBLIC_SUPABASE_ANON_KEY"),
    bucket: env("SUPABASE_ARTWORK_BUCKET") || "artwork",
  },
  shopify: {
    domain: env("SHOPIFY_STORE_DOMAIN"),
    token: env("SHOPIFY_ADMIN_ACCESS_TOKEN"),
    apiVersion: env("SHOPIFY_API_VERSION") || "2025-10",
  },
  etsy: { apiKey: env("ETSY_API_KEY"), secret: env("ETSY_SHARED_SECRET"), shopId: env("ETSY_SHOP_ID") },
  pinterest: { appId: env("PINTEREST_APP_ID"), secret: env("PINTEREST_APP_SECRET"), sandbox: env("PINTEREST_SANDBOX") === "true" },
  print: { provider: env("PRINT_PROVIDER"), apiKey: env("PRINT_PROVIDER_API_KEY") },
};

export const isOpenAIEnabled = () => !!config.openai.apiKey && !config.forceMockAI;
/** Read-only market data needs only the app key; listing drafts will also need OAuth + shop id. */
export const isEtsyMarketEnabled = () => !!config.etsy.apiKey && !!config.etsy.secret;
/** Printify uses PRINT_PROVIDER=printify + PRINT_PROVIDER_API_KEY (a Printify personal access token). */
export const isPrintifyEnabled = () => config.print.provider.toLowerCase() === "printify" && !!config.print.apiKey;
/** Pinterest API app (developers.pinterest.com). Optional: the Social Planner's CSV export works without it. */
export const isPinterestEnabled = () => !!config.pinterest.appId && !!config.pinterest.secret;
export const isSupabaseEnabled = () => !!config.supabase.url && !!config.supabase.anonKey;

export function getIntegrationStatuses(): IntegrationStatus[] {
  const ai = isOpenAIEnabled();
  const sb = isSupabaseEnabled();
  const shop = !!config.shopify.domain && !!config.shopify.token;
  const etsy = isEtsyMarketEnabled();
  const print = !!config.print.provider && !!config.print.apiKey;
  const printify = isPrintifyEnabled();
  const pinterest = isPinterestEnabled();
  return [
    {
      id: "openai",
      name: "OpenAI",
      configured: ai,
      mode: ai ? "live" : "mock",
      detail: ai
        ? `Images: ${config.openai.imageModel} · Text: ${config.openai.textModel}`
        : config.forceMockAI
          ? "AI_FORCE_MOCK=true — using the built-in simulator."
          : "No API key — artwork and copy come from the built-in simulator.",
      envVars: ["OPENAI_API_KEY", "OPENAI_IMAGE_MODEL", "OPENAI_TEXT_MODEL"],
    },
    {
      id: "supabase",
      name: "Supabase",
      configured: sb,
      mode: sb ? "live" : "mock",
      detail: sb ? "Auth, Postgres and Storage are active." : process.env.VERCEL ? "Not configured — DEMO MODE: data lives in temporary storage on Vercel and will reset. Configure Supabase for real use." : "Not configured — data is stored in the local .data/ folder.",
      envVars: ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "SUPABASE_ARTWORK_BUCKET"],
    },
    {
      id: "shopify",
      name: "Shopify Admin API",
      configured: shop,
      mode: "not-connected",
      detail: shop
        ? "Credentials detected. Draft creation is not implemented yet — no calls are made."
        : "Not connected. Add credentials to enable draft product creation (coming soon).",
      envVars: ["SHOPIFY_STORE_DOMAIN", "SHOPIFY_ADMIN_ACCESS_TOKEN", "SHOPIFY_API_VERSION"],
    },
    {
      id: "etsy",
      name: "Etsy Open API v3",
      configured: etsy,
      mode: etsy ? "live" : "not-connected",
      detail: etsy
        ? "Market data is live in Trend Radar. Connect your shop on the Etsy Shop page (read-only sign-in) to see your listings, orders and sales."
        : "Not connected. Add your app keystring and shared secret to enable live market data in Trend Radar.",
      envVars: ["ETSY_API_KEY", "ETSY_SHARED_SECRET", "ETSY_SHOP_ID"],
    },
    {
      id: "print",
      name: "Print provider",
      configured: print,
      mode: printify ? "live" : "not-connected",
      detail: printify
        ? "Printify is connected. Pick your shop and template products below; drafts are created from the Launch Center and only published when you confirm."
        : print
          ? `${config.print.provider} isn't supported yet — only PRINT_PROVIDER=printify is wired up.`
          : "Not connected. Set PRINT_PROVIDER=printify and PRINT_PROVIDER_API_KEY to a Printify personal access token.",
      envVars: ["PRINT_PROVIDER", "PRINT_PROVIDER_API_KEY"],
    },
    {
      id: "pinterest",
      name: "Pinterest API",
      configured: pinterest,
      mode: pinterest ? "live" : "not-connected",
      detail: pinterest
        ? `App keys detected${config.pinterest.sandbox ? " (sandbox: pins are only visible to you)" : ""}. Connect your account on the Social Planner page; pins are only created when you confirm.`
        : "Optional. Without it, export pins as a CSV from the Social Planner and upload them in Pinterest (Settings → Bulk create Pins).",
      envVars: ["PINTEREST_APP_ID", "PINTEREST_APP_SECRET", "PINTEREST_SANDBOX"],
    },
  ];
}
