import "server-only";
import { config } from "../config";
import { IntegrationNotConnectedError, type SalesChannel } from "./types";

/**
 * Etsy Open API v3 adapter — NOT IMPLEMENTED YET.
 * Planned: OAuth 2.0 (PKCE) per shop, then `createDraftListing`
 * (POST /v3/application/shops/{shop_id}/listings) and `uploadListingImage`.
 * POD listings also require a production partner and shipping profile.
 */
export const etsyChannel: SalesChannel = {
  id: "etsy",
  isConfigured: () => !!config.etsy.apiKey && !!config.etsy.shopId,
  async createDraft() {
    throw new IntegrationNotConnectedError("Etsy");
  },
  async publish() {
    throw new IntegrationNotConnectedError("Etsy");
  },
};
