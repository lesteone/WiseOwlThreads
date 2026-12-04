import { z } from "zod";
import { COMPLEXITY, DESIGN_STYLES, PRINT_PLACEMENTS, PRODUCT_TYPES } from "./types";

const ids = <T extends readonly { id: string }[]>(list: T) => list.map((x) => x.id) as [T[number]["id"], ...T[number]["id"][]];

export const BriefSchema = z.object({
  concept: z.string().trim().min(3, "Describe the design concept").max(1000),
  text: z.string().max(120).default(""),
  niche: z.string().max(80).default(""),
  audience: z.string().max(120).default(""),
  style: z.enum(ids(DESIGN_STYLES)),
  palette: z.array(z.string().regex(/^#[0-9a-fA-F]{3,8}$/)).max(8).default([]),
  complexity: z.enum(COMPLEXITY),
  productType: z.enum(ids(PRODUCT_TYPES)),
  placement: z.enum(ids(PRINT_PLACEMENTS)),
  instructions: z.string().max(1000).default(""),
});
