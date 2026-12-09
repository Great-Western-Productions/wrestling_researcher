import { describe, expect, it } from "vitest";
import { fetchTranscripts, toTranscriptLayer } from "@/lake/transcripts/client";
import { quoteAt } from "@/lib/lake/text-layer";

describe("toTranscriptLayer", () => {
  it("joins segments one per line, with code-point ranges and times", () => {
    const layer = toTranscriptLayer([
      { text: "Welcome back to", start: "0.16", dur: "3.04" },
      { text: "  ", start: "3.2", dur: "0.5" },
      { text: "Championship Wrestling &amp;#39;75", start: "3.2", dur: "4.7" },
      { text: "José \u{1F3C6}", start: 8, dur: 2 },
    ]);
    expect(layer.text).toBe("Welcome back to\nChampionship Wrestling '75\nJosé \u{1F3C6}");
    expect(layer.segments).toEqual([
      [0, 15, 0.16, 3.2],
      [16, 42, 3.2, 7.9],
      [43, 49, 8, 10],
    ]);
    for (const [start, end] of layer.segments) {
      expect(quoteAt(layer.text, { start, end })).not.toContain("\n");
    }
    expect(quoteAt(layer.text, { start: 43, end: 49 })).toBe("José \u{1F3C6}");
  });

  it("gives an empty layer when there are no segments", () => {
    expect(toTranscriptLayer([])).toEqual({ text: "", segments: [] });
  });
});

type Call = { url: string; ids: string[]; auth: string | null };

function fakeService(answers: Array<(ids: string[]) => Response>) {
  const calls: Call[] = [];
  const sleeps: number[] = [];
  let now = 0;
  const fetchImpl = (async (url: string, init: RequestInit) => {
    const ids = JSON.parse(String(init.body)).ids as string[];
    calls.push({ url, ids, auth: new Headers(init.headers).get("authorization") });
    const answer = answers.shift() ?? ((i: string[]) => ok(i));
    return answer(ids);
  }) as unknown as typeof fetch;
  return {
    calls,
    sleeps,
    deps: {
      fetch: fetchImpl,
      sleep: async (ms: number) => {
        sleeps.push(ms);
        now += ms;
      },
      now: () => now,
    },
  };
}

const ok = (ids: string[]) =>
  Response.json(
    ids.map((id) =>
      id === "NOCAPTIONS0"
        ? { id, tracks: [] }
        : {
            id,
            tracks: [{ language: "en", transcript: [{ text: `hi ${id}`, start: "0", dur: "1" }] }],
          },
    ),
  );

describe("fetchTranscripts", () => {
  it("asks in batches of 50 with the token, and maps each video", async () => {
    const ids = Array.from({ length: 51 }, (_, i) => `vid${String(i).padStart(8, "0")}`);
    ids[3] = "NOCAPTIONS0";
    const svc = fakeService([]);
    const got = await fetchTranscripts(ids, "tok", svc.deps);
    expect(svc.calls.map((c) => c.ids.length)).toEqual([50, 1]);
    expect(svc.calls[0].url).toBe("https://www.youtube-transcript.io/api/transcripts");
    expect(svc.calls[0].auth).toBe("Basic tok");
    expect(got.get(ids[0])).toEqual({ text: `hi ${ids[0]}`, segments: [[0, 14, 0, 1]] });
    expect(got.get("NOCAPTIONS0")).toEqual({ text: "", segments: [] });
    expect(got.size).toBe(51);
  });

  it("keeps to 5 requests in any 10 seconds", async () => {
    const ids = Array.from({ length: 6 * 50 }, (_, i) => `v${String(i).padStart(10, "0")}`);
    const svc = fakeService([]);
    await fetchTranscripts(ids, "tok", svc.deps);
    expect(svc.calls).toHaveLength(6);
    expect(svc.sleeps.reduce((a, b) => a + b, 0)).toBeGreaterThanOrEqual(10_000);
  });

  it("waits out a 429 for Retry-After seconds and asks again", async () => {
    const svc = fakeService([
      () => new Response("slow down", { status: 429, headers: { "Retry-After": "7" } }),
    ]);
    const got = await fetchTranscripts(["AAAAAAAAAAA"], "tok", svc.deps);
    expect(svc.sleeps).toContain(7000);
    expect(svc.calls).toHaveLength(2);
    expect(got.get("AAAAAAAAAAA")?.text).toBe("hi AAAAAAAAAAA");
  });

  it("leaves out videos the service did not answer for, and throws on other errors", async () => {
    const partial = fakeService([() => Response.json([])]);
    expect((await fetchTranscripts(["AAAAAAAAAAA"], "tok", partial.deps)).size).toBe(0);

    const broken = fakeService([() => new Response("nope", { status: 401 })]);
    await expect(fetchTranscripts(["AAAAAAAAAAA"], "tok", broken.deps)).rejects.toThrow(/401/);
  });

  it("hands each answered batch over before asking for the next", async () => {
    const ids = Array.from({ length: 51 }, (_, i) => `vid${String(i).padStart(8, "0")}`);
    const svc = fakeService([(i) => ok(i), () => new Response("down", { status: 503 })]);
    const batches: string[][] = [];
    await expect(
      fetchTranscripts(ids, "tok", svc.deps, async (layers) => {
        batches.push([...layers.keys()]);
      }),
    ).rejects.toThrow(/503/);
    expect(batches).toEqual([ids.slice(0, 50)]);
  });
});
