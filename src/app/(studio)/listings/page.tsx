import { getRepositoryOrRedirect } from "@/lib/db";
import { isOpenAIEnabled } from "@/lib/config";
import { ListingBuilder } from "./listing-builder";

export const metadata = { title: "Listing Builder" };

export default async function ListingsPage({ searchParams }: { searchParams: Promise<{ design?: string; listing?: string }> }) {
  const sp = await searchParams;
  const repo = await getRepositoryOrRedirect();
  const [designs, listings, settings] = await Promise.all([repo.designs.list(), repo.listings.list(), repo.settings.get()]);
  const fromListing = sp.listing ? listings.find((l) => l.id === sp.listing) : null;
  const usable = designs.filter((d) => d.status !== "draft" && d.status !== "archived" && d.status !== "rejected");
  return (
    <ListingBuilder
      designs={usable}
      initialListings={listings}
      templates={settings.templates}
      defaultTemplateId={settings.defaultTemplateId}
      initialDesignId={fromListing?.designId ?? sp.design ?? usable[0]?.id ?? null}
      initialListingId={fromListing?.id ?? null}
      aiLive={isOpenAIEnabled()}
    />
  );
}
