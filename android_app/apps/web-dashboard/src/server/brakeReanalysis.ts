import { createHash } from "node:crypto";
import {
  parseBrakeResultReadings,
  parseScoringMetadataHeader,
  type BrakeResultReadings,
} from "@brakewise/shared";

// On-demand re-analysis (Phase 40). Photos scored before the per-pad model
// have no part locations, so there is nothing to draw on the original photo.
// Opening one re-runs the scoring service on that photo (POST /process with
// save=false: nothing is stored there; the annotated image in the response
// body is discarded). The scoring service is CPU-bound and handles one photo
// at a time, so each photo is classified at most once:
//   memory LRU → durable cache object → one request per photo in flight →
//   at most `maxConcurrent` scoring calls per instance.
// Readings and "no parts found" are cached; failures never are.

const CACHE_VERSION = "v1"; // bump to re-run every cached re-analysis

/** A cached re-analysis: the readings, or null when no parts were found. */
export interface CachedReanalysis {
  v: 1;
  readings: BrakeResultReadings | null;
  analyzedAt: string; // ISO time
}

export interface BrakeReanalyzerDeps {
  /** SCORING_API_BASE_URL; https only (http://localhost outside production). */
  scoringBaseUrl: string | undefined;
  production: boolean;
  /** Original photo bytes, or null when the object no longer exists. */
  downloadInput: (inputUri: string) => Promise<Uint8Array<ArrayBuffer> | null>;
  /** Durable cache by object name; null on a miss. */
  readCache: (objectName: string) => Promise<CachedReanalysis | null>;
  writeCache: (objectName: string, value: CachedReanalysis) => Promise<void>;
  fetch?: typeof fetch;
}

export interface BrakeReanalyzerOptions {
  memoryLimit?: number;
  maxConcurrent?: number;
  queueTimeoutMs?: number;
  requestTimeoutMs?: number;
  attempts?: number;
  retryDelayMs?: number;
}

/** Re-analysis can't run right now (scoring service down, busy, or not configured). */
export class ReanalysisUnavailableError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "ReanalysisUnavailableError";
  }
}

/**
 * Cache object name for a photo. Hashed: the photo's path carries the
 * license plate, which must not be copied into another bucket's names.
 */
export function cacheObjectName(inputUri: string): string {
  const hash = createHash("sha256").update(inputUri).digest("hex");
  return `brake-results/${CACHE_VERSION}/${hash}.json`;
}

export function parseScoringBaseUrl(
  value: string | undefined,
  production: boolean,
): string | null {
  if (!value) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null; // not a URL: treated as not configured
  }
  const localHttp =
    !production &&
    url.protocol === "http:" &&
    (url.hostname === "localhost" || url.hostname === "127.0.0.1");
  if (url.protocol !== "https:" && !localHttp) return null;
  return value.replace(/\/+$/, "");
}

function isTimeout(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.name === "TimeoutError" || error.name === "AbortError")
  );
}

const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

export function createBrakeReanalyzer(
  deps: BrakeReanalyzerDeps,
  {
    memoryLimit = 500,
    maxConcurrent = 2,
    queueTimeoutMs = 30_000,
    requestTimeoutMs = 90_000,
    attempts = 2,
    retryDelayMs = 1_000,
  }: BrakeReanalyzerOptions = {},
) {
  const fetchImpl = deps.fetch ?? fetch;
  const baseUrl = parseScoringBaseUrl(deps.scoringBaseUrl, deps.production);
  if (!baseUrl) {
    console.error(
      "[reanalysis] SCORING_API_BASE_URL is missing or not https; older photos can't be re-analyzed (cached results are still served)",
    );
  }

  const memory = new Map<string, BrakeResultReadings | null>();
  const inFlight = new Map<string, Promise<BrakeResultReadings | null>>();
  let running = 0;
  const waiting: (() => void)[] = [];

  function remember(key: string, readings: BrakeResultReadings | null) {
    memory.delete(key);
    memory.set(key, readings);
    if (memory.size > memoryLimit) {
      memory.delete(memory.keys().next().value!);
    }
  }

  async function acquireSlot(): Promise<void> {
    if (running < maxConcurrent) {
      running += 1;
      return;
    }
    await new Promise<void>((resolve, reject) => {
      const start = () => {
        clearTimeout(timer);
        running += 1;
        resolve();
      };
      const timer = setTimeout(() => {
        waiting.splice(waiting.indexOf(start), 1);
        reject(new ReanalysisUnavailableError("Re-analysis is busy"));
      }, queueTimeoutMs);
      waiting.push(start);
    });
  }

  function releaseSlot() {
    running -= 1;
    waiting.shift()?.();
  }

  async function classify(
    url: string,
    photo: Uint8Array<ArrayBuffer>,
  ): Promise<BrakeResultReadings | null> {
    for (let attempt = 1; ; attempt += 1) {
      let response: Response;
      try {
        const body = new FormData();
        // Neutral name: the stored file name carries the license plate
        body.append("file", new Blob([photo], { type: "image/jpeg" }), "photo.jpg");
        response = await fetchImpl(url, {
          method: "POST",
          body,
          signal: AbortSignal.timeout(requestTimeoutMs),
        });
      } catch (error) {
        // A timed-out request may still be running there; don't stack another
        if (isTimeout(error) || attempt >= attempts) {
          throw new ReanalysisUnavailableError(
            isTimeout(error) ? "Scoring service timed out" : "Scoring service unreachable",
            { cause: error },
          );
        }
        await delay(retryDelayMs * attempt);
        continue;
      }

      const header = response.ok ? response.headers.get("metadata") : null;
      // The body is the annotated image; never read it
      await response.body?.cancel().catch((error: unknown) => {
        console.warn("[reanalysis] Could not cancel the response body:", error);
      });
      if (response.ok) {
        try {
          return parseBrakeResultReadings(parseScoringMetadataHeader(header));
        } catch (error) {
          throw new ReanalysisUnavailableError("Invalid scoring response", { cause: error });
        }
      }
      const retryable = response.status >= 500 || response.status === 429;
      if (!retryable || attempt >= attempts) {
        throw new ReanalysisUnavailableError(
          `Scoring service returned HTTP ${response.status}`,
        );
      }
      await delay(retryDelayMs * attempt);
    }
  }

  async function run(
    inputUri: string,
    wheel: string,
    objectName: string,
  ): Promise<BrakeResultReadings | null> {
    try {
      const cached = await deps.readCache(objectName);
      if (cached) {
        remember(objectName, cached.readings);
        return cached.readings;
      }
    } catch (error) {
      console.warn("[reanalysis] Cache read failed:", error);
    }

    if (!baseUrl) throw new ReanalysisUnavailableError("Re-analysis is not configured");

    await acquireSlot();
    let readings: BrakeResultReadings | null;
    try {
      const photo = await deps.downloadInput(inputUri);
      if (!photo) {
        // Logged by hash: the photo's path carries the plate
        console.warn(`[reanalysis] Original photo missing for ${objectName}`);
        return null; // not cached: nothing was analyzed
      }
      const params = new URLSearchParams({ save: "false", wheel });
      readings = await classify(`${baseUrl}/process?${params}`, photo);
    } finally {
      releaseSlot();
    }

    remember(objectName, readings);
    try {
      await deps.writeCache(objectName, {
        v: 1,
        readings,
        analyzedAt: new Date().toISOString(),
      });
    } catch (error) {
      console.warn("[reanalysis] Cache write failed:", error);
    }
    return readings;
  }

  return {
    /**
     * Per-pad readings for an older photo (its scoring service `input/`
     * URI), or null when the scoring service found no parts. Throws
     * ReanalysisUnavailableError when it can't be analyzed right now.
     */
    async reanalyze(
      inputUri: string,
      wheel: string,
    ): Promise<BrakeResultReadings | null> {
      const objectName = cacheObjectName(inputUri);
      if (memory.has(objectName)) {
        const readings = memory.get(objectName) ?? null;
        remember(objectName, readings); // most recently used
        return readings;
      }
      const pending = inFlight.get(objectName);
      if (pending) return pending;

      const request = run(inputUri, wheel, objectName).finally(() => {
        inFlight.delete(objectName);
      });
      inFlight.set(objectName, request);
      return request;
    },
  };
}
