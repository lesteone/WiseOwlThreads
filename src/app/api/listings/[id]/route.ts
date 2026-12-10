import { z } from "zod";
import { PRODUCT_TYPES, type ProductType } from "@/lib/types";
import { handle } from "@/lib/api";
import { getRepository } from "@/lib/db";
import { saveListing } from "@/lib/services/listings";

type Ctx = { params: Promise<{ id: string }> };

const Patch = z
  .object({
    etsyTitle: z.string().max(140),
    shopifyTitle: z.string().max(255),
    description: z.string().max(10000),
    etsyTags: z.array(z.string()).max(13),
    seoKeywords: z.array(z.string()).max(30),
    metaDescription: z.string().max(320),
    altText: z.string().max(500),
    pricing: z.array(
      z.object({
        productType: z.enum(PRODUCT_TYPES.map((p) => p.id) as [ProductType, ...ProductType[]]),
        price: z.number().min(0),
        compareAt: z.number().min(0).nullable().optional(),
        rationale: z.string(),
      }),
    ),
    attributes: z.record(z.string(), z.string()),
    socialCaptions: z.array(z.object({ platform: z.enum(["instagram", "pinterest", "tiktok", "facebook"]), text: z.string() })),
    status: z.enum(["draft", "reviewed", "ready"]),
    templateId: z.string(),
  })
  .partial();

export const PATCH = handle(async (req: Request, { params }: Ctx) => saveListing(await getRepository(), (await params).id, Patch.parse(await req.json())));

export const DELETE = handle(async (_req: Request, { params }: Ctx) => ({ ok: await (await getRepository()).listings.remove((await params).id) }));
