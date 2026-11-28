import type { NextRequest } from "next/server";
import sharp from "sharp";
import { assertSameOrigin, handler, HttpError, json } from "@/server/http";
import { requireApiUser } from "@/server/auth/current-user";
import { avatarUrl, getStorage } from "@/server/providers/storage";
import { setAvatarKey } from "@/server/repositories/users";

const MAX_BYTES = 8 * 1024 * 1024;
const ACCEPTED = new Set(["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif", "image/avif"]);

/**
 * Upload a profile picture (multipart field "file").
 * Re-encoded server-side: square 512px WebP, all metadata (incl. EXIF GPS) stripped.
 */
export const POST = handler(async (req: NextRequest) => {
  assertSameOrigin(req);
  const me = await requireApiUser();

  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) throw new HttpError(400, "missing_file", "Choose an image to upload");
  if (file.size > MAX_BYTES) throw new HttpError(413, "too_large", "Image must be 8 MB or smaller");
  if (file.type && !ACCEPTED.has(file.type)) {
    throw new HttpError(415, "unsupported_type", "Use a JPEG, PNG, WebP, HEIC or AVIF image");
  }

  let webp: Buffer;
  try {
    webp = await sharp(Buffer.from(await file.arrayBuffer()), { limitInputPixels: 40_000_000 })
      .rotate() // honour EXIF orientation before metadata is dropped
      .resize(512, 512, { fit: "cover", position: "attention" })
      .webp({ quality: 82 })
      .toBuffer();
  } catch {
    throw new HttpError(415, "unsupported_type", "That file couldn't be read as an image");
  }

  const storage = getStorage();
  const key = `public/avatars/${me.id}/${crypto.randomUUID()}.webp`;
  await storage.put(key, webp, "image/webp");
  const previous = await setAvatarKey(me.id, key);
  if (previous) await storage.delete(previous).catch(() => {});

  return json({ avatarUrl: avatarUrl(key) });
});

export const DELETE = handler(async (req: NextRequest) => {
  assertSameOrigin(req);
  const me = await requireApiUser();
  const previous = await setAvatarKey(me.id, null);
  if (previous) await getStorage().delete(previous).catch(() => {});
  return json({ avatarUrl: null });
});
