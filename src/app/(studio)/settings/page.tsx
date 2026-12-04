import { getIntegrationStatuses } from "@/lib/config";
import { getRepositoryOrRedirect } from "@/lib/db";
import { SettingsForm } from "./settings-form";

export const metadata = { title: "Settings" };

export default async function SettingsPage() {
  const repo = await getRepositoryOrRedirect();
  return <SettingsForm initial={await repo.settings.get()} integrations={getIntegrationStatuses()} backend={repo.backend} />;
}
