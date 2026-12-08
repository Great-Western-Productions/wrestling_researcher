import type { StartedTestContainer } from "testcontainers";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { S3Store } from "@/lake/storage";
import { startMinio } from "../../helpers/minio";

let container: StartedTestContainer;
let store: S3Store;

beforeAll(async () => {
  const started = await startMinio(["pw-curated"]);
  container = started.container;
  store = new S3Store(started.config);
  await store.put("pw-curated", "web/a.mp4", Buffer.from("0123456789"), "video/mp4");
}, 120_000);

afterAll(async () => {
  await container?.stop();
});

async function text(body: ReadableStream<Uint8Array>): Promise<string> {
  return new Response(body).text();
}

describe("S3Store.stream", () => {
  it("returns the whole object, or the asked-for range", async () => {
    const whole = await store.stream("pw-curated", "web/a.mp4");
    expect(whole).toMatchObject({
      contentType: "video/mp4",
      contentLength: 10,
      contentRange: null,
    });
    expect(await text(whole!.body)).toBe("0123456789");

    const part = await store.stream("pw-curated", "web/a.mp4", "bytes=2-5");
    expect(part).toMatchObject({ contentLength: 4, contentRange: "bytes 2-5/10" });
    expect(await text(part!.body)).toBe("2345");
  });

  it("returns null for a missing key", async () => {
    expect(await store.stream("pw-curated", "web/missing.mp4")).toBeNull();
  });
});
