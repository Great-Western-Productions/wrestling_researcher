// Silo (MinIO) access for the lake, through the S3 API.

import { createReadStream, createWriteStream } from "node:fs";
import { stat } from "node:fs/promises";
import type { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import {
  GetObjectCommand,
  ListObjectsV2Command,
  NoSuchKey,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";

export interface ListedObject {
  key: string;
  size: number;
}

/** Part or all of an object, for serving video with Range requests. */
export interface ObjectStream {
  body: ReadableStream<Uint8Array>;
  contentType: string | null;
  contentLength: number | null;
  /** Set when a range was asked for, e.g. "bytes 0-99/1000". */
  contentRange: string | null;
}

export interface ObjectStore {
  list(bucket: string, prefix?: string): AsyncIterable<ListedObject>;
  download(bucket: string, key: string, dest: string): Promise<void>;
  getText(bucket: string, key: string): Promise<string | null>;
  getBytes(bucket: string, key: string): Promise<Uint8Array | null>;
  put(bucket: string, key: string, body: Buffer | string, contentType: string): Promise<void>;
  /** Uploads a file from disk without reading it into memory. */
  putFile(bucket: string, key: string, file: string, contentType: string): Promise<void>;
}

export interface S3Config {
  endpoint: string;
  accessKeyId: string;
  secretAccessKey: string;
  region?: string;
}

export function s3ConfigFromEnv(env: NodeJS.ProcessEnv = process.env): S3Config {
  const endpoint = env.PWR_LAKE_S3_ENDPOINT;
  const accessKeyId = env.PWR_LAKE_S3_ACCESS_KEY_ID;
  const secretAccessKey = env.PWR_LAKE_S3_SECRET_ACCESS_KEY;
  if (!endpoint || !accessKeyId || !secretAccessKey) {
    throw new Error(
      "PWR_LAKE_S3_ENDPOINT, PWR_LAKE_S3_ACCESS_KEY_ID and PWR_LAKE_S3_SECRET_ACCESS_KEY must be set",
    );
  }
  return { endpoint, accessKeyId, secretAccessKey, region: env.PWR_LAKE_S3_REGION };
}

export class S3Store implements ObjectStore {
  private readonly client: S3Client;

  constructor(config: S3Config) {
    this.client = new S3Client({
      endpoint: config.endpoint,
      region: config.region ?? "us-east-1",
      forcePathStyle: true,
      credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey },
    });
  }

  async *list(bucket: string, prefix?: string): AsyncIterable<ListedObject> {
    let token: string | undefined;
    do {
      const page = await this.client.send(
        new ListObjectsV2Command({ Bucket: bucket, Prefix: prefix, ContinuationToken: token }),
      );
      for (const o of page.Contents ?? []) {
        if (o.Key && !o.Key.endsWith("/")) yield { key: o.Key, size: o.Size ?? 0 };
      }
      token = page.IsTruncated ? page.NextContinuationToken : undefined;
    } while (token);
  }

  async download(bucket: string, key: string, dest: string): Promise<void> {
    const res = await this.client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
    await pipeline(res.Body as Readable, createWriteStream(dest));
  }

  async getText(bucket: string, key: string): Promise<string | null> {
    try {
      const res = await this.client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
      return (await res.Body?.transformToString("utf-8")) ?? null;
    } catch (err) {
      if (err instanceof NoSuchKey) return null;
      throw err;
    }
  }

  /** `range` is an HTTP Range header value such as "bytes=0-"; null when the key is missing. */
  async stream(bucket: string, key: string, range?: string | null): Promise<ObjectStream | null> {
    try {
      const res = await this.client.send(
        new GetObjectCommand({ Bucket: bucket, Key: key, Range: range ?? undefined }),
      );
      if (!res.Body) return null;
      return {
        body: res.Body.transformToWebStream() as ReadableStream<Uint8Array>,
        contentType: res.ContentType ?? null,
        contentLength: res.ContentLength ?? null,
        contentRange: res.ContentRange ?? null,
      };
    } catch (err) {
      if (err instanceof NoSuchKey) return null;
      throw err;
    }
  }

  async getBytes(bucket: string, key: string): Promise<Uint8Array | null> {
    try {
      const res = await this.client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
      return (await res.Body?.transformToByteArray()) ?? null;
    } catch (err) {
      if (err instanceof NoSuchKey) return null;
      throw err;
    }
  }

  async put(
    bucket: string,
    key: string,
    body: Buffer | string,
    contentType: string,
  ): Promise<void> {
    await this.client.send(
      new PutObjectCommand({ Bucket: bucket, Key: key, Body: body, ContentType: contentType }),
    );
  }

  async putFile(bucket: string, key: string, file: string, contentType: string): Promise<void> {
    const { size } = await stat(file);
    await this.client.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        Body: createReadStream(file),
        ContentLength: size,
        ContentType: contentType,
      }),
    );
  }
}

/** The lake store when the PWR_LAKE_S3_* variables are set, else null. */
export function lakeStoreFromEnv(env: NodeJS.ProcessEnv = process.env): S3Store | null {
  try {
    return new S3Store(s3ConfigFromEnv(env));
  } catch {
    return null;
  }
}
