import "server-only";
import { DeleteObjectCommand, GetObjectCommand, NoSuchKey, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

/**
 * Object storage behind a small interface so the backend (S3, R2, GCS-S3, SeaweedFS…) is swappable.
 * Keys under `public/` are world-readable (avatars, public route media).
 */
export interface ObjectStorage {
  put(key: string, body: Buffer | Uint8Array, contentType: string, cacheControl?: string): Promise<void>;
  delete(key: string): Promise<void>;
  presignPut(key: string, contentType: string, expiresInSec?: number): Promise<string>;
  publicUrl(key: string): string;
  /** Read an object, or null if it doesn't exist. Used by /media when no proxy serves the bucket. */
  get(key: string): Promise<StoredObject | null>;
}

export type StoredObject = {
  body: ReadableStream<Uint8Array>;
  contentType?: string;
  contentLength?: number;
  cacheControl?: string;
  etag?: string;
};

class S3Storage implements ObjectStorage {
  private client: S3Client;
  private bucket: string;
  private publicBase: string;

  constructor() {
    this.bucket = process.env.S3_BUCKET ?? "motoride-media";
    this.publicBase = (process.env.S3_PUBLIC_URL ?? "").replace(/\/$/, "");
    this.client = new S3Client({
      endpoint: process.env.S3_ENDPOINT || undefined,
      region: process.env.S3_REGION ?? "us-east-1",
      forcePathStyle: process.env.S3_FORCE_PATH_STYLE === "true",
      credentials: {
        accessKeyId: process.env.S3_ACCESS_KEY_ID ?? "",
        secretAccessKey: process.env.S3_SECRET_ACCESS_KEY ?? "",
      },
    });
  }

  async put(key: string, body: Buffer | Uint8Array, contentType: string, cacheControl?: string) {
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: body,
        ContentType: contentType,
        CacheControl: cacheControl ?? "public, max-age=31536000, immutable",
      }),
    );
  }

  async delete(key: string) {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
  }

  presignPut(key: string, contentType: string, expiresInSec = 300) {
    return getSignedUrl(
      this.client,
      new PutObjectCommand({ Bucket: this.bucket, Key: key, ContentType: contentType }),
      { expiresIn: expiresInSec },
    );
  }

  publicUrl(key: string) {
    return `${this.publicBase}/${key}`;
  }

  async get(key: string): Promise<StoredObject | null> {
    try {
      const r = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
      if (!r.Body) return null;
      return {
        body: r.Body.transformToWebStream(),
        contentType: r.ContentType,
        contentLength: r.ContentLength,
        cacheControl: r.CacheControl,
        etag: r.ETag,
      };
    } catch (err) {
      if (err instanceof NoSuchKey || (err as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode === 404) {
        return null;
      }
      throw err;
    }
  }
}

let instance: ObjectStorage | undefined;
export function getStorage(): ObjectStorage {
  instance ??= new S3Storage();
  return instance;
}

export function avatarUrl(key: string | null | undefined): string | null {
  return key ? getStorage().publicUrl(key) : null;
}
