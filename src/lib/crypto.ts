import "server-only";
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "crypto";
import { config } from "./config";

/**
 * AES-256-GCM for tokens stored in the database (e.g. Etsy OAuth tokens).
 * The key is derived from a server-only secret, so rows readable by the
 * signed-in user (RLS) never expose usable tokens. Uses MERCHFLOW_ENCRYPTION_KEY
 * if set, otherwise derives from ETSY_SHARED_SECRET. Rotating that secret
 * simply means reconnecting the shop.
 */
function key(): Buffer {
  const material = process.env.MERCHFLOW_ENCRYPTION_KEY?.trim() || config.etsy.secret;
  if (!material) throw new Error("No server secret available to encrypt tokens (set ETSY_SHARED_SECRET).");
  return Buffer.from(hkdfSync("sha256", material, "merchflow-studio", "token-encryption-v1", 32));
}

export function encrypt(value: unknown): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([cipher.update(JSON.stringify(value), "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), data.toString("base64url")].join(".");
}

export function decrypt<T>(token: string): T {
  const [v, iv, tag, data] = token.split(".");
  if (v !== "v1" || !iv || !tag || !data) throw new Error("Unrecognised encrypted value");
  const decipher = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return JSON.parse(Buffer.concat([decipher.update(Buffer.from(data, "base64url")), decipher.final()]).toString("utf8")) as T;
}
