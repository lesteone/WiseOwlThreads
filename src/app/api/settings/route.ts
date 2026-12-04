import { z } from "zod";
import { handle } from "@/lib/api";
import { getIntegrationStatuses } from "@/lib/config";
import { getRepository } from "@/lib/db";
import { DESIGN_STYLES, PRODUCT_TYPES } from "@/lib/types";

/** Returns preferences + integration STATUS only. Secrets never leave the server. */
export const GET = handle(async () => ({ settings: await (await getRepository()).settings.get(), integrations: getIntegrationStatuses() }));

const styleIds = DESIGN_STYLES.map((s) => s.id) as [string, ...string[]];
const productIds = PRODUCT_TYPES.map((p) => p.id) as [string, ...string[]];

const SettingsSchema = z.object({
  brand: z.object({ name: z.string().max(80), tagline: z.string().max(160), voice: z.string().max(200), website: z.string().max(200), supportEmail: z.string().max(200) }),
  image: z.object({ variations: z.number().int().min(1).max(6), quality: z.enum(["low", "medium", "high"]), transparent: z.boolean(), size: z.enum(["1024x1536", "1024x1024", "1536x1024"]) }),
  defaultStyles: z.array(z.enum(styleIds)),
  defaultProducts: z.array(z.enum(productIds)),
  defaultTemplateId: z.string(),
  templates: z.array(z.object({ id: z.string(), name: z.string().min(1).max(80), category: z.string().max(80), tone: z.string().max(200), structure: z.string().max(1000), builtIn: z.boolean() })).min(1),
  printProvider: z.enum(["none", "printify", "printful", "gelato"]),
  printify: z
    .object({
      shopId: z.number().int().positive().nullable(),
      templates: z.partialRecord(z.enum(productIds), z.string().regex(/^[a-zA-Z0-9]{1,64}$/)),
    })
    .default({ shopId: null, templates: {} }),
});

export const PUT = handle(async (req: Request) => {
  const repo = await getRepository();
  // Reject anything that looks like a secret being smuggled into preferences.
  const raw = await req.text();
  if (/sk-[a-zA-Z0-9_-]{20,}|shpat_[a-f0-9]{20,}/.test(raw)) {
    return Response.json({ error: "API keys must be set as server environment variables, not saved in settings." }, { status: 400 });
  }
  const parsed = SettingsSchema.parse(JSON.parse(raw));
  return repo.settings.save(parsed as Awaited<ReturnType<typeof repo.settings.get>>);
});
