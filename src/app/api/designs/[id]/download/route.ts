import { promises as fs } from "fs";
import path from "path";
import { handle } from "@/lib/api";
import { getRepository } from "@/lib/db";
import { IMAGE_DIR } from "@/lib/db/local";
import { UserFacingError } from "@/lib/services/designs";
import { slugify } from "@/lib/utils";
import { completeStep } from "@/lib/services/workflow";

type Ctx = { params: Promise<{ id: string }> };

/** Downloads the original artwork file and records the "artwork exported" step. */
export const GET = handle(async (_req: Request, { params }: Ctx) => {
  const repo = await getRepository();
  const design = await repo.designs.get((await params).id);
  if (!design) throw new UserFacingError("Design not found", 404);

  let data: Buffer;
  if (design.imageUrl.startsWith("/api/images/")) {
    data = await fs.readFile(path.join(IMAGE_DIR, path.basename(design.imageUrl)));
  } else {
    const res = await fetch(design.imageUrl);
    if (!res.ok) throw new UserFacingError("Could not fetch artwork from storage", 502);
    data = Buffer.from(await res.arrayBuffer());
  }
  if (design.status !== "draft") await completeStep(repo, design.id, "artwork_exported");
  const filename = `${slugify(design.name) || "design"}-${design.width}x${design.height}.${design.format}`;
  return new Response(new Uint8Array(data), {
    headers: {
      "Content-Type": design.format === "svg" ? "image/svg+xml" : "image/png",
      "Content-Disposition": `attachment; filename="${filename}"`,
    },
  });
});
