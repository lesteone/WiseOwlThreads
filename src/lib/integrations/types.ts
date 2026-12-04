import type { Design, Listing, Mockup } from "../types";

/**
 * Contract for a sales channel (Shopify, Etsy, …). Implementations must only
 * ever create DRAFTS; publishing is a separate, explicitly user-approved call.
 */
export interface ChannelDraftInput {
  design: Design;
  listing: Listing;
  mockups: Mockup[];
}

export interface ChannelDraftResult {
  externalId: string;
  adminUrl: string;
}

export interface SalesChannel {
  id: "shopify" | "etsy";
  isConfigured(): boolean;
  createDraft(input: ChannelDraftInput): Promise<ChannelDraftResult>;
  /** Must only be invoked from a route that verified explicit user confirmation. */
  publish(externalId: string): Promise<void>;
}

export class IntegrationNotConnectedError extends Error {
  constructor(channel: string) {
    super(`${channel} is not connected. No request was sent.`);
  }
}
