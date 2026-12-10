import { handle } from "@/lib/api";
import { getRepository } from "@/lib/db";

/** All designs, or only one project's with ?projectId=… */
export const GET = handle(async (req: Request) => {
  const designs = await (await getRepository()).designs.list();
  const projectId = new URL(req.url).searchParams.get("projectId");
  return projectId ? designs.filter((d) => d.projectId === projectId) : designs;
});
