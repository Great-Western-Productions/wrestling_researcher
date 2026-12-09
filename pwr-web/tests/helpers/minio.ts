import { CreateBucketCommand, S3Client } from "@aws-sdk/client-s3";
import { GenericContainer, type StartedTestContainer, Wait } from "testcontainers";
import type { S3Config } from "@/lake/storage";

/** A throwaway MinIO standing in for Silo (pgsty builds; Docker Hub dropped minio/minio). */
export async function startMinio(
  buckets: string[],
): Promise<{ container: StartedTestContainer; config: S3Config }> {
  const container = await new GenericContainer("pgsty/minio:latest")
    .withCommand(["server", "/data"])
    .withEnvironment({ MINIO_ROOT_USER: "testuser", MINIO_ROOT_PASSWORD: "testpassword" })
    .withExposedPorts(9000)
    .withWaitStrategy(Wait.forHttp("/minio/health/live", 9000))
    .start();
  const config: S3Config = {
    endpoint: `http://${container.getHost()}:${container.getMappedPort(9000)}`,
    accessKeyId: "testuser",
    secretAccessKey: "testpassword",
  };
  const client = new S3Client({
    endpoint: config.endpoint,
    region: "us-east-1",
    forcePathStyle: true,
    credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey },
  });
  for (const Bucket of buckets) await client.send(new CreateBucketCommand({ Bucket }));
  client.destroy();
  return { container, config };
}
