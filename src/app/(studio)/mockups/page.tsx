import { getRepositoryOrRedirect } from "@/lib/db";
import { getIntegrationStatuses } from "@/lib/config";
import { MockupStudio } from "./mockup-studio";

export const metadata = { title: "Mockup Studio" };

export default async function MockupsPage({ searchParams }: { searchParams: Promise<{ design?: string }> }) {
  const repo = await getRepositoryOrRedirect();
  const [designs, mockups] = await Promise.all([repo.designs.list(), repo.mockups.list()]);
  const usable = designs.filter((d) => d.status === "saved" || d.status === "approved");
  const printConnected = getIntegrationStatuses().find((i) => i.id === "print")!.configured;
  return <MockupStudio designs={usable} initialMockups={mockups} initialDesignId={(await searchParams).design ?? usable[0]?.id ?? null} printConnected={printConnected} />;
}
