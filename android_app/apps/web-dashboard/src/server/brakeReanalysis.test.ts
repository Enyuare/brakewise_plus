import { afterEach, describe, expect, it, mock, spyOn } from "bun:test";
import {
  cacheObjectName,
  createBrakeReanalyzer,
  parseScoringBaseUrl,
  ReanalysisUnavailableError,
  type BrakeReanalyzerDeps,
  type BrakeReanalyzerOptions,
  type CachedReanalysis,
} from "./brakeReanalysis";

const INPUT = "gs://bucket/2026-W46/2026-11-17/ABC123/input/ABC123-driver_front-1111.jpg";
const OTHER_INPUT = "gs://bucket/2026-W46/2026-11-17/XYZ789/input/XYZ789-driver_rear-2222.jpg";
const PER_PAD_METADATA = {
  classification_mm: 6.2,
  inner_classification: 6.2,
  inner_classification_mm: 6.2,
  inner_confidence: 0.8,
  outer_classification: 3.1,
  outer_classification_mm: 3.1,
  outer_confidence: 0.8,
  component_coordinates: { inner_pad: [666, 434], outer_pad: [326, 236] },
};

function scoringResponse(metadata: unknown = PER_PAD_METADATA, status = 200) {
  return new Response("annotated jpeg", {
    status,
    headers: status === 200 ? { metadata: JSON.stringify(metadata) } : {},
  });
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => {
    resolve = done;
  });
  return { promise, resolve };
}

const tick = () => new Promise(resolve => setTimeout(resolve, 0));

function setup(
  overrides: Partial<BrakeReanalyzerDeps> = {},
  options: BrakeReanalyzerOptions = {},
) {
  const cache = new Map<string, CachedReanalysis>();
  const fetchMock = mock(async (_url: string, _init?: RequestInit) => scoringResponse());
  const downloadInput = mock(async (_uri: string) => new Uint8Array([0xff, 0xd8, 0xff]));
  const readCache = mock(async (name: string) => cache.get(name) ?? null);
  const writeCache = mock(async (name: string, value: CachedReanalysis) => {
    cache.set(name, value);
  });
  const reanalyzer = createBrakeReanalyzer(
    {
      scoringBaseUrl: "https://scoring.example/",
      production: true,
      downloadInput,
      readCache,
      writeCache,
      fetch: fetchMock as unknown as typeof fetch,
      ...overrides,
    },
    { retryDelayMs: 0, ...options },
  );
  return { reanalyzer, cache, fetchMock, downloadInput, readCache, writeCache };
}

afterEach(() => {
  mock.restore();
});

describe("createBrakeReanalyzer", () => {
  it("sends the original photo to /process with save=false and a neutral file name", async () => {
    const { reanalyzer, fetchMock } = setup();

    const readings = await reanalyzer.reanalyze(INPUT, "driver_front");

    expect(readings?.inner.mm).toBe(6.2);
    expect(readings?.coordinates.outer_pad).toEqual([326, 236]);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("https://scoring.example/process?save=false&wheel=driver_front");
    expect(url).not.toContain("license");
    expect(init?.method).toBe("POST");
    const file = (init?.body as FormData).get("file") as File;
    expect(file.name).toBe("photo.jpg");
  });

  it("caches a result under a hashed name, then serves it from memory", async () => {
    const { reanalyzer, cache, fetchMock, readCache } = setup();

    await reanalyzer.reanalyze(INPUT, "driver_front");
    const again = await reanalyzer.reanalyze(INPUT, "driver_front");

    const name = cacheObjectName(INPUT);
    expect(name).toMatch(/^brake-results\/v1\/[0-9a-f]{64}\.json$/);
    expect(name).not.toContain("ABC123");
    expect(cache.get(name)).toMatchObject({ v: 1, readings: again });
    expect(JSON.stringify(cache.get(name))).not.toContain("ABC123");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(readCache).toHaveBeenCalledTimes(1);
  });

  it("serves a durable cache hit without calling the scoring service", async () => {
    const first = setup();
    const readings = await first.reanalyzer.reanalyze(INPUT, "driver_front");
    // A fresh instance (another Cloud Run instance, or after a restart)
    const second = setup({
      readCache: async name => first.cache.get(name) ?? null,
    });

    expect(await second.reanalyzer.reanalyze(INPUT, "driver_front")).toEqual(readings);
    expect(second.fetchMock).not.toHaveBeenCalled();
    expect(second.downloadInput).not.toHaveBeenCalled();
  });

  it("caches 'no parts found' too", async () => {
    const { reanalyzer, cache, fetchMock } = setup();
    fetchMock.mockImplementation(async () => scoringResponse({ classification_mm: null }));

    expect(await reanalyzer.reanalyze(INPUT, "driver_front")).toBeNull();
    expect(await reanalyzer.reanalyze(INPUT, "driver_front")).toBeNull();

    const entry = cache.get(cacheObjectName(INPUT));
    expect(entry).toBeDefined();
    expect(entry?.readings).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("never caches a failure", async () => {
    const { reanalyzer, cache, fetchMock } = setup();
    fetchMock.mockImplementationOnce(async () => scoringResponse(null, 400));

    await expect(reanalyzer.reanalyze(INPUT, "driver_front")).rejects.toBeInstanceOf(
      ReanalysisUnavailableError,
    );
    expect(cache.size).toBe(0);

    expect(await reanalyzer.reanalyze(INPUT, "driver_front")).not.toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("rejects an unreadable metadata header without caching it", async () => {
    const { reanalyzer, cache } = setup({
      fetch: (async () =>
        new Response("jpeg", { headers: { metadata: "{oops ABC123" } })) as unknown as typeof fetch,
    });

    const error = await reanalyzer.reanalyze(INPUT, "driver_front").catch(e => e);
    expect(error).toBeInstanceOf(ReanalysisUnavailableError);
    expect(error.message).not.toContain("ABC123");
    expect(cache.size).toBe(0);
  });

  it("shares one request between concurrent opens of a photo", async () => {
    const { reanalyzer, fetchMock } = setup();

    const [a, b] = await Promise.all([
      reanalyzer.reanalyze(INPUT, "driver_front"),
      reanalyzer.reanalyze(INPUT, "driver_front"),
    ]);

    expect(a).toEqual(b);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("runs at most maxConcurrent scoring calls at a time", async () => {
    const first = deferred<Response>();
    const { reanalyzer, fetchMock } = setup({}, { maxConcurrent: 1 });
    fetchMock.mockImplementationOnce(() => first.promise);

    const a = reanalyzer.reanalyze(INPUT, "driver_front");
    const b = reanalyzer.reanalyze(OTHER_INPUT, "driver_rear");
    await tick();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    first.resolve(scoringResponse());
    await Promise.all([a, b]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("reports busy when a photo waits too long for a slot", async () => {
    const stuck = deferred<Response>();
    const { reanalyzer, fetchMock } = setup({}, { maxConcurrent: 1, queueTimeoutMs: 5 });
    fetchMock.mockImplementationOnce(() => stuck.promise);

    const a = reanalyzer.reanalyze(INPUT, "driver_front");
    await expect(reanalyzer.reanalyze(OTHER_INPUT, "driver_rear")).rejects.toThrow(
      "Re-analysis is busy",
    );

    stuck.resolve(scoringResponse());
    await a;
    // The timed-out waiter gave up its place: the next photo runs normally
    expect(await reanalyzer.reanalyze(OTHER_INPUT, "driver_rear")).not.toBeNull();
  });

  it("retries a server error once", async () => {
    const { reanalyzer, fetchMock } = setup();
    fetchMock.mockImplementationOnce(async () => scoringResponse(null, 503));

    expect(await reanalyzer.reanalyze(INPUT, "driver_front")).not.toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("does not retry a client error", async () => {
    const { reanalyzer, fetchMock } = setup();
    fetchMock.mockImplementation(async () => scoringResponse(null, 400));

    await expect(reanalyzer.reanalyze(INPUT, "driver_front")).rejects.toThrow("HTTP 400");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("does not retry a timed-out request", async () => {
    const { reanalyzer, fetchMock } = setup();
    fetchMock.mockImplementation(async () => {
      throw new DOMException("The operation timed out.", "TimeoutError");
    });

    await expect(reanalyzer.reanalyze(INPUT, "driver_front")).rejects.toThrow(
      "Scoring service timed out",
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("returns null without caching when the original photo is gone", async () => {
    const warn = spyOn(console, "warn").mockImplementation(() => {});
    const { reanalyzer, cache, fetchMock } = setup({ downloadInput: async () => null });

    expect(await reanalyzer.reanalyze(INPUT, "driver_front")).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(cache.size).toBe(0);
    expect(JSON.stringify(warn.mock.calls)).not.toContain("ABC123");
  });

  it("still answers when the durable cache fails", async () => {
    spyOn(console, "warn").mockImplementation(() => {});
    const { reanalyzer } = setup({
      readCache: async () => {
        throw new Error("read failed");
      },
      writeCache: async () => {
        throw new Error("write failed");
      },
    });

    expect(await reanalyzer.reanalyze(INPUT, "driver_front")).not.toBeNull();
  });

  it("keeps at most memoryLimit results in memory", async () => {
    const { reanalyzer, readCache, fetchMock } = setup({}, { memoryLimit: 1 });

    await reanalyzer.reanalyze(INPUT, "driver_front");
    await reanalyzer.reanalyze(OTHER_INPUT, "driver_rear");
    await reanalyzer.reanalyze(INPUT, "driver_front"); // evicted: back to the durable cache

    expect(readCache).toHaveBeenCalledTimes(3);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("serves cached results but won't classify without an https scoring URL", async () => {
    spyOn(console, "error").mockImplementation(() => {});
    const cached = setup();
    await cached.reanalyzer.reanalyze(INPUT, "driver_front");
    const { reanalyzer, fetchMock } = setup({
      scoringBaseUrl: "http://scoring.example",
      readCache: async name => cached.cache.get(name) ?? null,
    });

    expect(await reanalyzer.reanalyze(INPUT, "driver_front")).not.toBeNull();
    await expect(reanalyzer.reanalyze(OTHER_INPUT, "driver_rear")).rejects.toThrow(
      "Re-analysis is not configured",
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("parseScoringBaseUrl", () => {
  it("accepts https and drops a trailing slash", () => {
    expect(parseScoringBaseUrl("https://scoring.example/", true)).toBe("https://scoring.example");
  });

  it("allows http only for localhost outside production", () => {
    expect(parseScoringBaseUrl("http://localhost:8080", false)).toBe("http://localhost:8080");
    expect(parseScoringBaseUrl("http://localhost:8080", true)).toBeNull();
    expect(parseScoringBaseUrl("http://scoring.example", false)).toBeNull();
  });

  it("treats a missing or malformed value as not configured", () => {
    expect(parseScoringBaseUrl(undefined, true)).toBeNull();
    expect(parseScoringBaseUrl("scoring.example", true)).toBeNull();
  });
});
