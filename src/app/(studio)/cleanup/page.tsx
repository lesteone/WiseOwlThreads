import { getRepositoryOrRedirect } from "@/lib/db";
import { CleanupView } from "./cleanup-view";

export const metadata = { title: "Clean up" };

export default async function CleanupPage() {
  await getRepositoryOrRedirect();
  return <CleanupView />;
}
