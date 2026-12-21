import { beforeEach, describe, expect, it, mock, spyOn } from "bun:test";
import {
  createDataformRefresher,
  createDataformRestApi,
  DEFAULT_WORKFLOW_CONFIG,
  type DataformInvocation,
} from "./dataformRefresh";

// A fake Dataform: runs we start or the cron starts, finished by the test
function fakeDataform() {
  const states = new Map<string, string>();
  let created = 0;
  const api = {
    findRunning: mock(async (_signal: AbortSignal): Promise<DataformInvocation | null> => {
      const name = [...states].find(([, state]) => state === "RUNNING")?.[0];
      return name ? { name, state: "RUNNING" } : null;
    }),
    getInvocation: mock(async (name: string, _signal: AbortSignal): Promise<DataformInvocation> => ({
      name,
      state: states.get(name) ?? "SUCCEEDED",
    })),
    createInvocation: mock(async (_signal: AbortSignal): Promise<DataformInvocation> => {
      const name = `ours-${++created}`;
      states.set(name, "RUNNING");
      return { name, state: "RUNNING" };
    }),
  };
  return {
    api,
    startCron(name = "cron-1") {
      states.set(name, "RUNNING");
    },
    finish(name: string, state = "SUCCEEDED") {
      states.set(name, state);
    },
  };
}

let clock = 0;
const now = () => clock;

function setup(options: { enabled?: boolean; minGapMs?: number; timeoutMs?: number } = {}) {
  const dataform = fakeDataform();
  const refresher = createDataformRefresher(dataform.api, {
    enabled: options.enabled ?? true,
    minGapMs: options.minGapMs ?? 30_000,
    timeoutMs: options.timeoutMs,
    now,
  });
  return { ...dataform, refresher };
}

describe("createDataformRefresher", () => {
  beforeEach(() => {
    clock = 1_000_000;
    spyOn(console, "log").mockImplementation(() => {});
    spyOn(console, "warn").mockImplementation(() => {});
  });

  it("does nothing when disabled", async () => {
    const { api, refresher } = setup({ enabled: false });

    expect(await refresher.requestRefresh()).toBe("disabled");
    expect(api.findRunning).not.toHaveBeenCalled();
    expect(api.createInvocation).not.toHaveBeenCalled();
  });

  it("starts a run when none is in progress", async () => {
    const { api, refresher } = setup();

    expect(await refresher.requestRefresh()).toBe("started");
    expect(api.createInvocation).toHaveBeenCalledTimes(1);
  });

  it("queues one run behind the cron's run and starts it once that run ends", async () => {
    const { api, refresher, startCron, finish } = setup();
    startCron("cron-1");

    expect(await refresher.requestRefresh()).toBe("queued");
    clock += 5_000;
    expect(await refresher.requestRefresh()).toBe("queued");
    expect(api.createInvocation).not.toHaveBeenCalled();

    finish("cron-1");
    clock += 10_000;
    expect(await refresher.requestRefresh()).toBe("started");
    expect(api.createInvocation).toHaveBeenCalledTimes(1);
  });

  it("returns fresh within the gap after its run, then starts another", async () => {
    const { api, refresher, finish } = setup();
    await refresher.requestRefresh();
    finish("ours-1");

    clock += 20_000;
    expect(await refresher.requestRefresh()).toBe("fresh");
    expect(api.findRunning).toHaveBeenCalledTimes(1);

    clock += 15_000;
    expect(await refresher.requestRefresh()).toBe("started");
    expect(api.createInvocation).toHaveBeenCalledTimes(2);
  });

  it("queues behind its own run and starts the queued run after the gap", async () => {
    const { api, refresher, finish } = setup();
    await refresher.requestRefresh(); // ours-1, still running

    clock += 20_000;
    expect(await refresher.requestRefresh()).toBe("queued");
    finish("ours-1");

    clock += 5_000; // 25s after ours-1 started
    expect(await refresher.requestRefresh()).toBe("queued");
    expect(api.createInvocation).toHaveBeenCalledTimes(1);

    clock += 10_000;
    expect(await refresher.requestRefresh()).toBe("started");
    expect(api.createInvocation).toHaveBeenCalledTimes(2);
  });

  it("retries a failed run of its own once", async () => {
    const { api, refresher, finish } = setup();
    await refresher.requestRefresh();
    finish("ours-1", "FAILED");

    clock += 20_000;
    expect(await refresher.requestRefresh()).toBe("queued");
    clock += 15_000;
    expect(await refresher.requestRefresh()).toBe("started");

    finish("ours-2", "FAILED");
    clock += 20_000;
    expect(await refresher.requestRefresh()).toBe("fresh");
    expect(api.createInvocation).toHaveBeenCalledTimes(2);
  });

  it("does not retry a failed cron run beyond the queued one", async () => {
    const { api, refresher, startCron, finish } = setup();
    startCron("cron-1");
    expect(await refresher.requestRefresh()).toBe("queued");
    finish("cron-1", "FAILED");

    expect(await refresher.requestRefresh()).toBe("started");
    finish("ours-1");
    clock += 20_000;
    expect(await refresher.requestRefresh()).toBe("fresh");
    expect(api.createInvocation).toHaveBeenCalledTimes(1);
  });

  it("shares one check between concurrent requests", async () => {
    const { api, refresher } = setup();

    const statuses = await Promise.all(Array.from({ length: 5 }, () => refresher.requestRefresh()));

    expect(statuses).toEqual(["started", "started", "started", "started", "started"]);
    expect(api.createInvocation).toHaveBeenCalledTimes(1);
  });

  it("returns error when the Dataform API fails, and checks again next time", async () => {
    const { api, refresher } = setup();
    api.findRunning.mockImplementationOnce(async () => {
      throw new Error("HTTP 503");
    });

    expect(await refresher.requestRefresh()).toBe("error");
    expect(await refresher.requestRefresh()).toBe("started");
    expect(api.findRunning).toHaveBeenCalledTimes(2);
  });

  it("forgets a run it can no longer read and finds what is running again", async () => {
    const { api, refresher } = setup();
    await refresher.requestRefresh(); // ours-1, still running
    api.getInvocation.mockImplementationOnce(async () => {
      throw new Error("HTTP 404");
    });

    clock += 40_000;
    expect(await refresher.requestRefresh()).toBe("error");
    expect(await refresher.requestRefresh()).toBe("queued");
    expect(api.findRunning).toHaveBeenCalledTimes(2);
    expect(api.createInvocation).toHaveBeenCalledTimes(1);
  });

  it("gives up waiting after the timeout", async () => {
    const { api, refresher } = setup({ timeoutMs: 20 });
    api.findRunning.mockImplementationOnce(() => new Promise(() => {}));

    expect(await refresher.requestRefresh()).toBe("error");
  });

  it("falls back to the default gap when given an invalid one", async () => {
    const { refresher, finish } = setup({ minGapMs: Number.NaN });
    await refresher.requestRefresh();
    finish("ours-1");

    clock += 20_000;
    expect(await refresher.requestRefresh()).toBe("fresh");
  });
});

describe("createDataformRestApi", () => {
  const REPO = "projects/ati-inspections/locations/us-central1/repositories/brakewise-dataform";
  const RELEASE = `${REPO}/releaseConfigs/production`;
  const COMPILATION = `${REPO}/compilationResults/abc`;
  const INVOCATION_CONFIG = {
    serviceAccount: "inspection-bay-dataform-sa@ati-inspections.iam.gserviceaccount.com",
    queryPriority: "INTERACTIVE",
  };

  function stubFetch(handler: (url: string, init: RequestInit) => Response) {
    return mock(async (url: string | URL | Request, init?: RequestInit) => handler(String(url), init ?? {}));
  }

  function restApi(fetchMock: ReturnType<typeof stubFetch>, nowFn = () => 0, workflowConfig = DEFAULT_WORKFLOW_CONFIG) {
    return createDataformRestApi({
      workflowConfig,
      getAccessToken: async () => "token-1",
      fetch: fetchMock as unknown as typeof fetch,
      now: nowFn,
    });
  }

  const signal = () => new AbortController().signal;

  it("asks for a running invocation of the repository", async () => {
    const fetchMock = stubFetch(() =>
      Response.json({ workflowInvocations: [{ name: `${REPO}/workflowInvocations/1`, state: "RUNNING" }] }),
    );

    const running = await restApi(fetchMock).findRunning(signal());

    expect(running).toEqual({ name: `${REPO}/workflowInvocations/1`, state: "RUNNING" });
    const [url, init] = fetchMock.mock.calls[0]!;
    const parsed = new URL(String(url));
    expect(parsed.pathname).toBe(`/v1beta1/${REPO}/workflowInvocations`);
    expect(parsed.searchParams.get("filter")).toBe('state="RUNNING"');
    expect((init!.headers as Record<string, string>).Authorization).toBe("Bearer token-1");
  });

  it("returns null when nothing is running", async () => {
    const fetchMock = stubFetch(() => Response.json({}));
    expect(await restApi(fetchMock).findRunning(signal())).toBeNull();
  });

  it("starts a run of the release the cron uses, as its service account", async () => {
    const fetchMock = stubFetch((url, init) => {
      if (url.endsWith(DEFAULT_WORKFLOW_CONFIG)) {
        return Response.json({ releaseConfig: RELEASE, invocationConfig: INVOCATION_CONFIG });
      }
      if (url.endsWith(RELEASE)) return Response.json({ releaseCompilationResult: COMPILATION });
      if (init.method === "POST") return Response.json({ name: `${REPO}/workflowInvocations/2`, state: "RUNNING" });
      return new Response(null, { status: 404 });
    });
    const api = restApi(fetchMock);

    const created = await api.createInvocation(signal());

    expect(created.name).toBe(`${REPO}/workflowInvocations/2`);
    const post = fetchMock.mock.calls.find(([, init]) => init?.method === "POST")!;
    expect(String(post[0])).toBe(`https://dataform.googleapis.com/v1beta1/${REPO}/workflowInvocations`);
    expect(JSON.parse(String(post[1]!.body))).toEqual({
      compilationResult: COMPILATION,
      invocationConfig: INVOCATION_CONFIG,
    });

    // The release is cached: a second run makes only the POST
    await api.createInvocation(signal());
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it("looks the release up again after five minutes", async () => {
    let clockMs = 0;
    const fetchMock = stubFetch((url, init) => {
      if (url.endsWith(DEFAULT_WORKFLOW_CONFIG)) {
        return Response.json({ releaseConfig: RELEASE, invocationConfig: INVOCATION_CONFIG });
      }
      if (url.endsWith(RELEASE)) return Response.json({ releaseCompilationResult: COMPILATION });
      return Response.json({ name: "n", state: init.method === "POST" ? "RUNNING" : "" });
    });
    const api = restApi(fetchMock, () => clockMs);

    await api.createInvocation(signal());
    clockMs += 5 * 60_000;
    await api.createInvocation(signal());

    expect(fetchMock).toHaveBeenCalledTimes(6);
  });

  it("throws on an HTTP error", async () => {
    const fetchMock = stubFetch(() => new Response("denied", { status: 403 }));

    await expect(restApi(fetchMock).getInvocation(`${REPO}/workflowInvocations/1`, signal())).rejects.toThrow(
      /HTTP 403: denied/,
    );
  });

  it("rejects a malformed workflow config name", async () => {
    const fetchMock = stubFetch(() => Response.json({}));

    await expect(restApi(fetchMock, () => 0, "dataform-intermediate-refresh").findRunning(signal())).rejects.toThrow(
      /Invalid Dataform workflow config/,
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
