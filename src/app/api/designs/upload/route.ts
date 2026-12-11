import { z } from "zod";
import { handle } from "@/lib/api";
import { getRepository } from "@/lib/db";
import { UserFacingError } from "@/lib/services/designs";
import { createUploadedDesign, MAX_UPLOAD_BYTES } from "@/lib/services/uploads";
import { PHOTO_STYLES, PRINT_PLACEMENTS, PRODUCT_TYPES } from "@/lib/types";

export const maxDuration = 300; // AI redraws can take a minute or two

const Fields = z.object({
  productType: z.enum(PRODUCT_TYPES.map((p) => p.id) as [string, ...string[]]),
  placement: z.enum(PRINT_PLACEMENTS.map((p) => p.id) as [string, ...string[]]),
  background: z.enum(["keep", "plain", "ai"]).default("keep"),
  style: z.enum(PHOTO_STYLES.map((s) => s.id) as [string, ...string[]]).default("none"),
  name: z.string().max(80).optional(),
  note: z.string().max(400).optional(),
});

/** One image per request (multipart "file"), so each stays under Vercel's body limit. */
export const POST = handle(async (req: Request) => {
  if (Number(req.headers.get("content-length") ?? 0) > MAX_UPLOAD_BYTES + 200_000) throw new UserFacingError("That image is over 4.4 MB. Upload it from the Batch Builder (it shrinks big images first) or save a smaller PNG/JPG.", 413);
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    throw new UserFacingError("Couldn't read the upload. Try again with a PNG or JPG under 4 MB.");
  }
  const file = form.get("file");
  if (!(file instanceof File)) throw new UserFacingError("Choose an image to upload.");
  if (file.size > MAX_UPLOAD_BYTES) throw new UserFacingError(`${file.name} is over 4.4 MB. The page normally shrinks big images before sending; try a PNG/JPG under 4 MB.`, 413);
  if (/svg/i.test(file.type) || /\.svg$/i.test(file.name)) throw new UserFacingError("SVG files aren't supported. Export it as a PNG first.");
  const str = (k: string) => { const v = form.get(k); return typeof v === "string" && v !== "" ? v : undefined; };
  const f = Fields.parse({ productType: str("productType"), placement: str("placement"), background: str("background"), style: str("style"), name: str("name"), note: str("note") });
  return createUploadedDesign(await getRepository(), {
    file: Buffer.from(await file.arrayBuffer()),
    filename: file.name || "upload.png",
    ...f,
  } as Parameters<typeof createUploadedDesign>[1]);
});
