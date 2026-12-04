import { notFound } from "next/navigation";
import { getRepositoryOrRedirect } from "@/lib/db";
import { DesignDetail } from "./design-detail";

export default async function DesignPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const repo = await getRepositoryOrRedirect();
  const design = await repo.designs.get(id);
  if (!design) notFound();
  const [listings, mockups] = await Promise.all([repo.listings.list(), repo.mockups.list()]);
  return <DesignDetail design={design} listings={listings.filter((l) => l.designId === id)} mockupCount={mockups.filter((m) => m.designId === id).length} />;
}
