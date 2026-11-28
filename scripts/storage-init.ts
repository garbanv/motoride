/**
 * Creates the media bucket and allows anonymous reads under `public/`.
 *   npm run storage:init
 */
import {
  CreateBucketCommand,
  HeadBucketCommand,
  PutBucketPolicyCommand,
  S3Client,
} from "@aws-sdk/client-s3";

async function main() {
  const bucket = process.env.S3_BUCKET ?? "motoride-media";
  const client = new S3Client({
    endpoint: process.env.S3_ENDPOINT || undefined,
    region: process.env.S3_REGION ?? "us-east-1",
    forcePathStyle: process.env.S3_FORCE_PATH_STYLE === "true",
    credentials: {
      accessKeyId: process.env.S3_ACCESS_KEY_ID ?? "",
      secretAccessKey: process.env.S3_SECRET_ACCESS_KEY ?? "",
    },
  });

  try {
    await client.send(new HeadBucketCommand({ Bucket: bucket }));
    console.log(`Bucket ${bucket} exists`);
  } catch {
    await client.send(new CreateBucketCommand({ Bucket: bucket }));
    console.log(`Created bucket ${bucket}`);
  }

  try {
    await client.send(
      new PutBucketPolicyCommand({
        Bucket: bucket,
        Policy: JSON.stringify({
          Version: "2012-10-17",
          Statement: [
            {
              Effect: "Allow",
              Principal: "*",
              Action: ["s3:GetObject"],
              Resource: [`arn:aws:s3:::${bucket}/public/*`],
            },
          ],
        }),
      }),
    );
    console.log("Public-read policy set for public/*");
  } catch (err) {
    // Some S3-compatible dev servers (e.g. SeaweedFS without identities) are already open.
    console.warn("Could not set bucket policy (fine for open dev storage):", (err as Error).message);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
