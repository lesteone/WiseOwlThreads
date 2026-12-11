import "server-only";
import { describeAIError, getAIProvider } from "../ai";
import { checkPromptSafety } from "../ai/safety";
import type { Repository } from "../db";
import { artworkShape, PRODUCT_TYPES, SHAPE_SIZE, type Design, type DesignBrief, type PrintPlacement, type ProductType } from "../types";
import { cleanDesignName } from "../names";
import { nowISO, uid } from "../utils";
import { completeStep, ensureWorkflow, getWorkflowForDesign } from "./workflow";

export class UserFacingError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

export async function generateDesigns(
  repo: Repository,
  input: { brief: DesignBrief; count: number; refinement?: string; projectId?: string | null; trendId?: string | null; name?: string },
): Promise<{ projectId: string; designs: Design[] }> {
  const { brief } = input;
  if (!brief.concept?.trim()) throw new UserFacingError("Add a design concept first.");
  const safety = checkPromptSafety(brief.concept, brief.text, brief.instructions, input.refinement, brief.niche);
  if (!safety.ok)
    throw new UserFacingError(`This prompt references protected brands or characters (${safety.matches.join(", ")}). Please describe an original concept instead.`);

  const settings = await repo.settings.get();
  const now = nowISO();
  let projectId = input.projectId ?? null;
  const name = input.name?.trim() || brief.text?.trim() || brief.concept.slice(0, 48);
  if (projectId && (await repo.projects.get(projectId))) {
    await repo.projects.update(projectId, { brief, updatedAt: now });
  } else if (projectId && /^prj_b[a-z0-9-]{16,64}$/.test(projectId)) {
    // Client-chosen id (Batch Builder), so it can find the result if the connection drops.
    await repo.projects.insert({ id: projectId, name, trendId: input.trendId ?? null, brief, createdAt: now, updatedAt: now });
  } else {
    projectId = (await repo.projects.insert({ id: uid("prj"), name, trendId: input.trendId ?? null, brief, createdAt: now, updatedAt: now })).id;
  }

  const ai = getAIProvider();
  let images;
  try {
    images = await ai.generateArtwork(brief, {
      count: Math.min(Math.max(input.count, 1), 6),
      quality: settings.image.quality,
      // Wide products (tumblers, mugs, mouse pads…) get landscape art, square ones square art.
      size: artworkShape(brief.productType) === "tall" ? settings.image.size : SHAPE_SIZE[artworkShape(brief.productType)],
      transparent: settings.image.transparent,
      refinement: input.refinement,
    });
  } catch (e) {
    throw new UserFacingError(describeAIError(e), 502);
  }

  const designs: Design[] = [];
  for (const [i, img] of images.entries()) {
    const id = uid("dsn");
    const imageUrl = await repo.saveImage(`${id}.${img.format}`, img.data, img.format === "svg" ? "image/svg+xml" : "image/png");
    designs.push({
      id, projectId, name: images.length > 1 ? `${name} · v${i + 1}` : name, prompt: img.prompt, brief, imageUrl, format: img.format,
      width: img.width, height: img.height, transparent: img.transparent, provider: ai.id, status: "draft",
      tags: [brief.niche, brief.style].filter(Boolean).map((t) => t.toLowerCase()), createdAt: nowISO(), updatedAt: nowISO(),
    });
  }
  await repo.designs.insertMany(designs);
  return { projectId, designs };
}

export async function updateDesign(repo: Repository, id: string, patch: Partial<Pick<Design, "name" | "status" | "tags">>) {
  const design = await repo.designs.get(id);
  if (!design) throw new UserFacingError("Design not found", 404);
  const updated = await repo.designs.update(id, { ...patch, updatedAt: nowISO() });
  if (patch.status === "saved" || patch.status === "approved") await ensureWorkflow(repo, id);
  if (patch.status === "approved") await completeStep(repo, id, "design_approved");
  return updated;
}

/** Deletes a design and everything that hangs off it. */
export async function deleteDesign(repo: Repository, id: string) {
  const design = await repo.designs.get(id);
  if (!design) return false;
  const [listings, mockups, wf] = await Promise.all([repo.listings.list(), repo.mockups.list(), getWorkflowForDesign(repo, id)]);
  await Promise.all([
    ...listings.filter((l) => l.designId === id).map((l) => repo.listings.remove(l.id)),
    ...mockups.filter((m) => m.designId === id).map((m) => repo.mockups.remove(m.id)),
    wf ? repo.workflows.remove(wf.id) : Promise.resolve(true),
    repo.deleteImage(design.imageUrl).catch(() => undefined),
  ]);
  return repo.designs.remove(id);
}

/**
 * Re-uses an approved design's artwork for another product (e.g. the same
 * apparel art on a tank top). Creates a separate, approved design record with
 * its own copy of the image, so it gets its own listing, workflow and Printify
 * product, and deleting one never removes the other's artwork.
 */
export async function copyDesignForProduct(repo: Repository, id: string, productType: ProductType, placement?: PrintPlacement) {
  const src = await repo.designs.get(id);
  if (!src) throw new UserFacingError("Design not found", 404);
  if (src.status !== "approved") throw new UserFacingError("Approve the design before re-using it on other products.");
  const { readArtwork } = await import("./artwork");
  const data = await readArtwork(src);
  const newId = uid("dsn");
  const imageUrl = await repo.saveImage(`${newId}.${src.format}`, data, src.format === "svg" ? "image/svg+xml" : "image/png");
  // Same name as the original: the product shows on its own badge, never in the name.
  const base = cleanDesignName(src.name);
  const now = nowISO();
  const copy: Design = {
    ...src,
    id: newId,
    name: base.slice(0, 120),
    brief: { ...src.brief, productType, placement: placement ?? src.brief.placement },
    imageUrl,
    status: "draft",
    createdAt: now,
    updatedAt: now,
  };
  await repo.designs.insertMany([copy]);
  return updateDesign(repo, newId, { status: "approved" });
}
