import { handle } from "@/lib/api";
import { getRepository } from "@/lib/db";

export const GET = handle(async () => (await getRepository()).designs.list());
