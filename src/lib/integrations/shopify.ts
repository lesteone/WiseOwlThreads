import "server-only";
import { config } from "../config";
import { IntegrationNotConnectedError, type SalesChannel } from "./types";

/**
 * Shopify Admin API adapter — NOT IMPLEMENTED YET.
 * Planned: GraphQL Admin API `productCreate` with status DRAFT, then
 * `stagedUploadsCreate` + `productCreateMedia` for artwork/mockups.
 * Endpoint: https://{SHOPIFY_STORE_DOMAIN}/admin/api/{SHOPIFY_API_VERSION}/graphql.json
 */
export const shopifyChannel: SalesChannel = {
  id: "shopify",
  isConfigured: () => !!config.shopify.domain && !!config.shopify.token,
  async createDraft() {
    throw new IntegrationNotConnectedError("Shopify");
  },
  async publish() {
    throw new IntegrationNotConnectedError("Shopify");
  },
};
