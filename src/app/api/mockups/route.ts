import { z } from "zod";
import { PRODUCT_TYPES, type ProductType } from "@/lib/types";
import { handle } from "@/lib/api";
import { getRepository } from "@/lib/db";
import { completeStep } from "@/lib/services/workflow";
import { UserFacingError } from "@/lib/services/designs";
import { nowISO, uid } from "@/lib/utils";

export const GET = handle(async () => (await getRepository()).mockups.list());

const Body = z.object({
  designId: z.string(),
  productType: z.enum(PRODUCT_TYPES.map((p) => p.id) as [ProductType, ...ProductType[]]),
  colors: z.array(z.object({ name: z.string().max(40), hex: z.string().regex(/^#[0-9a-fA-F]{6}$/) })).min(1).max(12),
});

/** Placeholder mockups (rendered client-side). A print-provider adapter can replace this later. */
export const POST = handle(async (req: Request) => {
  const repo = await getRepository();
  const { designId, productType, colors } = Body.parse(await req.json());
  if (!(await repo.designs.get(designId))) throw new UserFacingError("Design not found", 404);
  const created = await repo.mockups.insertMany(
    colors.map((c) => ({ id: uid("mck"), designId, productType, colorVariant: c.name, colorHex: c.hex, provider: "placeholder" as const, createdAt: nowISO() })),
  );
  await completeStep(repo, designId, "mockups_created");
  return created;
});
