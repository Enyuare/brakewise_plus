import type { RefreshStatus } from "../shared/api";

// Near-real-time dashboard data. Dataform rebuilds dataform_intermediate.* on
// a 3-minute cron (workflow config `dataform-intermediate-refresh`, ~15s per
// run). A dashboard poll starts a run right away when none is in progress;
// while one is, it queues a single follow-up run so data that landed mid-run
// is picked up too.
//
// Everything happens inside the dashboard request. Cloud Run throttles CPU
// between requests, so there are no timers: a queued run starts on the next
// request after the current run ends (the client polls again in ~20s after
// `started` or `queued`).

export const DEFAULT_WORKFLOW_CONFIG =
  "projects/ati-inspections/locations/us-central1/repositories/brakewise-dataform/workflowConfigs/dataform-intermediate-refresh";

/** A Dataform workflow invocation: `state` is RUNNING, SUCCEEDED, FAILED, CANCELING or CANCELLED. */
export interface DataformInvocation {
  name: string;
  state: string;
}

export interface DataformApi {
  /** Any run of the repository in progress (the cron's or ours), or null. */
  findRunning(signal: AbortSignal): Promise<DataformInvocation | null>;
  getInvocation(name: string, signal: AbortSignal): Promise<DataformInvocation>;
  /** Starts a run of the workflow config, the same as a cron run. */
  createInvocation(signal: AbortSignal): Promise<DataformInvocation>;
}

export interface DataformRefresherOptions {
  enabled: boolean;
  /**
   * After a run of ours starts, polls within this window get `fresh` instead
   * of starting another (a queued run waits for it too). Bounds run volume
   * to one per window per instance however many dashboards are open.
   */
  minGapMs?: number;
  /** Budget for the Dataform calls of one request; the dashboard never waits longer. */
  timeoutMs?: number;
  now?: () => number;
}

const DEFAULT_MIN_GAP_MS = 30_000;
const DEFAULT_TIMEOUT_MS = 3_000;

const isActive = (state: string) => state === "RUNNING" || state === "CANCELING";

export function createDataformRefresher(
  api: DataformApi,
  {
    enabled,
    minGapMs = DEFAULT_MIN_GAP_MS,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    now = Date.now,
  }: DataformRefresherOptions,
) {
  if (!Number.isFinite(minGapMs) || minGapMs < 0) {
    console.warn(`[dataform-refresh] Invalid minimum gap ${minGapMs}; using ${DEFAULT_MIN_GAP_MS}ms`);
    minGapMs = DEFAULT_MIN_GAP_MS;
  }

  // The run in progress we know about, ours or the cron's
  let current: { name: string; ours: boolean; retry: boolean } | null = null;
  // The single queued run, and whether it retries a failed run of ours
  let pending = false;
  let pendingRetry = false;
  let lastStartedAt = Number.NEGATIVE_INFINITY;
  let inFlight: Promise<RefreshStatus> | null = null;

  function queue(behind: string): RefreshStatus {
    if (!pending) console.log(`[dataform-refresh] Queued a run behind ${behind}`);
    pending = true;
    return "queued";
  }

  async function check(signal: AbortSignal): Promise<RefreshStatus> {
    if (current) {
      const invocation = await api.getInvocation(current.name, signal);
      if (isActive(invocation.state)) return queue(current.name);
      if (current.ours && invocation.state === "FAILED" && !current.retry) {
        // Usually the app rewrote a session file mid-read; the next run reads it fine
        console.warn(`[dataform-refresh] ${current.name} failed; queued one retry`);
        pending = true;
        pendingRetry = true;
      }
      current = null;
    }

    if (now() - lastStartedAt < minGapMs) return pending ? "queued" : "fresh";

    const running = await api.findRunning(signal);
    if (running) {
      current = { name: running.name, ours: false, retry: false };
      return queue(running.name);
    }

    const created = await api.createInvocation(signal);
    current = { name: created.name, ours: true, retry: pendingRetry };
    lastStartedAt = now();
    pending = false;
    pendingRetry = false;
    console.log(`[dataform-refresh] Started ${created.name}`);
    return "started";
  }

  async function run(): Promise<RefreshStatus> {
    try {
      return await check(AbortSignal.timeout(timeoutMs));
    } catch (error) {
      // Look the run up again next time rather than stick on one we can't read
      current = null;
      console.warn("[dataform-refresh] Refresh check failed:", error);
      return "error";
    }
  }

  return {
    /**
     * Starts a Dataform run, or queues one behind the run in progress.
     * Never throws and never takes longer than the timeout; concurrent
     * calls share one check, so they never start two runs.
     */
    requestRefresh(): Promise<RefreshStatus> {
      if (!enabled) return Promise.resolve("disabled");
      inFlight ??= run().finally(() => {
        inFlight = null;
      });
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timeout = new Promise<RefreshStatus>(resolve => {
        timer = setTimeout(() => resolve("error"), timeoutMs);
      });
      return Promise.race([inFlight, timeout]).finally(() => clearTimeout(timer));
    },
  };
}

const DATAFORM_API = "https://dataform.googleapis.com/v1beta1";
const WORKFLOW_CONFIG_PATTERN =
  /^(projects\/[^/]+\/locations\/[^/]+\/repositories\/[^/]+)\/workflowConfigs\/[^/]+$/;
// A new Dataform release is picked up within this long
const RELEASE_CACHE_MS = 5 * 60_000;

export interface DataformRestDeps {
  /** Full resource name of the workflow config the cron runs. */
  workflowConfig: string;
  getAccessToken: () => Promise<string | null | undefined>;
  fetch?: typeof fetch;
  now?: () => number;
}

interface WorkflowConfigResource {
  releaseConfig?: string;
  invocationConfig?: Record<string, unknown>;
}

interface ReleaseConfigResource {
  releaseCompilationResult?: string;
}

/** Dataform v1beta1 REST calls for the refresher. */
export function createDataformRestApi({
  workflowConfig,
  getAccessToken,
  fetch: fetchImpl = fetch,
  now = Date.now,
}: DataformRestDeps): DataformApi {
  let release: { compilationResult: string; invocationConfig: Record<string, unknown>; at: number } | null = null;

  function repository(): string {
    const match = workflowConfig.match(WORKFLOW_CONFIG_PATTERN);
    if (!match) throw new Error(`Invalid Dataform workflow config name: ${workflowConfig}`);
    return match[1]!;
  }

  async function request<T>(method: "GET" | "POST", path: string, signal: AbortSignal, body?: unknown): Promise<T> {
    const token = await getAccessToken();
    if (!token) throw new Error("No Google access token for the Dataform API");
    const response = await fetchImpl(`${DATAFORM_API}/${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    });
    if (!response.ok) {
      const detail = (await response.text().catch(() => "")).slice(0, 300);
      throw new Error(`Dataform API ${method} ${path.split("?")[0]} returned HTTP ${response.status}: ${detail}`);
    }
    return (await response.json()) as T;
  }

  // The compilation result and run settings a cron run would use now: the
  // workflow config's release, run as its service account.
  async function currentRelease(signal: AbortSignal) {
    if (release && now() - release.at < RELEASE_CACHE_MS) return release;
    const config = await request<WorkflowConfigResource>("GET", workflowConfig, signal);
    if (!config.releaseConfig) throw new Error("The workflow config has no release config");
    const { releaseCompilationResult } = await request<ReleaseConfigResource>("GET", config.releaseConfig, signal);
    if (!releaseCompilationResult) throw new Error("The release config has no compilation result");
    release = {
      compilationResult: releaseCompilationResult,
      invocationConfig: config.invocationConfig ?? {},
      at: now(),
    };
    return release;
  }

  return {
    async findRunning(signal) {
      const params = new URLSearchParams({ pageSize: "1", filter: 'state="RUNNING"' });
      const { workflowInvocations } = await request<{ workflowInvocations?: DataformInvocation[] }>(
        "GET",
        `${repository()}/workflowInvocations?${params}`,
        signal,
      );
      return workflowInvocations?.[0] ?? null;
    },

    getInvocation(name, signal) {
      return request<DataformInvocation>("GET", name, signal);
    },

    async createInvocation(signal) {
      const { compilationResult, invocationConfig } = await currentRelease(signal);
      return request<DataformInvocation>("POST", `${repository()}/workflowInvocations`, signal, {
        compilationResult,
        invocationConfig,
      });
    },
  };
}
