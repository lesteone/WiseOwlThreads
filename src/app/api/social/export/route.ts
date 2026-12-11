import { z } from "zod";
import { handle } from "@/lib/api";
import { getRepository } from "@/lib/db";
import { exportPinterestCsv } from "@/lib/services/social";

/** Builds the Pinterest bulk-upload CSV from approved pins and marks them exported. */
export const POST = handle(async (req: Request) => {
  const { includeExported } = z.object({ includeExported: z.boolean().default(false) }).parse(await req.json().catch(() => ({})));
  return exportPinterestCsv(await getRepository(), { includeExported });
});
