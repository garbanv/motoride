import { createHash, randomBytes } from "node:crypto";

/** 256-bit random token, base64url. The raw value only ever lives in the cookie / email link. */
export function generateToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

/** What we store in the database. */
export function hashToken(token: string): Buffer {
  return createHash("sha256").update(token).digest();
}
