import { useEffect, useState } from "react";
import type { InspectionRecord } from "../shared/models";
import type { CustomerConfig } from "@brakewise/shared";
import { SERVICE_SHOP_DEFAULT } from "@brakewise/shared";
import { fetchInspections, fetchShopAccess, fetchShopLogo } from "./api";
import type { RefreshStatus } from "../shared/api";

interface ShopAccessState {
  deviceIds: string[] | null;
  customerConfig: CustomerConfig;
  clipboardReport: boolean;
  error: string | null;
  isLoading: boolean;
}

interface ShopLogoState {
  logoUrl: string | null;
}

export interface InspectionFilters {
  startDate: Date | null;
  endDate: Date | null;
  searchTerm: string | null;
}

interface InspectionsOptions {
  enabled: boolean;
}

interface InspectionsState {
  inspections: InspectionRecord[] | null;
  error: string | null;
  isLoading: boolean;
  truncated: boolean;
}

export const INSPECTIONS_POLL_INTERVAL_MS = 60_000;
// A Dataform run takes ~15s (p90 ~18s), so its data is in by then
export const REFRESH_FOLLOW_UP_MS = 20_000;
// Switching back to the tab polls right away, at most this often
const VISIBLE_REPOLL_MIN_MS = 5_000;

/** Delay before the next poll: soon after the server started or queued a data refresh. */
export function nextPollDelayMs(refresh: RefreshStatus | undefined): number {
  return refresh === "started" || refresh === "queued"
    ? REFRESH_FOLLOW_UP_MS
    : INSPECTIONS_POLL_INTERVAL_MS;
}

export function useShopAccess(shopId: string): ShopAccessState {
  const [deviceIds, setDeviceIds] = useState<string[] | null>(null);
  const [customerConfig, setCustomerConfig] = useState<CustomerConfig>(SERVICE_SHOP_DEFAULT);
  const [clipboardReport, setClipboardReport] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(Boolean(shopId));

  useEffect(() => {
    const controller = new AbortController();
    setDeviceIds(null);
    setCustomerConfig(SERVICE_SHOP_DEFAULT);
    setClipboardReport(false);
    setError(null);

    if (!shopId) {
      setIsLoading(false);
      setError("No shop ID provided in URL.");
      return () => controller.abort();
    }

    setIsLoading(true);
    fetchShopAccess(shopId, { signal: controller.signal })
      .then(data => {
        if (controller.signal.aborted) return;

        if (!data.device_ids?.length) {
          setError(`No devices found for shop "${shopId}". Check your link and try again.`);
        } else {
          setDeviceIds(data.device_ids);
          setCustomerConfig(data.customerConfig ?? SERVICE_SHOP_DEFAULT);
          setClipboardReport(data.clipboardReport === true);
        }
      })
      .catch(error => {
        if (!controller.signal.aborted) setError(getErrorMessage(error));
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false);
      });

    return () => controller.abort();
  }, [shopId]);

  return { deviceIds, customerConfig, clipboardReport, error, isLoading };
}

export function useShopLogo(shopId: string): ShopLogoState {
  const [logoUrl, setLogoUrl] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setLogoUrl(null);

    if (!shopId) return () => controller.abort();

    fetchShopLogo(shopId, { signal: controller.signal })
      .then(data => {
        if (!controller.signal.aborted && data.logoUrl) setLogoUrl(data.logoUrl);
      })
      .catch(() => {});

    return () => controller.abort();
  }, [shopId]);

  return { logoUrl };
}

export function useInspections(
  shopId: string,
  filters: InspectionFilters,
  { enabled }: InspectionsOptions,
): InspectionsState {
  const [inspections, setInspections] = useState<InspectionRecord[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [truncated, setTruncated] = useState(false);

  useEffect(() => {
    if (!enabled || !shopId) {
      setInspections(null);
      setError(null);
      setIsLoading(false);
      setTruncated(false);
      return;
    }

    let cancelled = false;
    let hasSuccessfulLoad = inspections !== null;
    let pollTimeout: number | undefined;
    let controller: AbortController | null = null;
    let polling = false;
    let lastPollAt = 0;
    const queryFilters = toInspectionQueryFilters(filters);

    function clearPollTimeout() {
      if (pollTimeout !== undefined) window.clearTimeout(pollTimeout);
      pollTimeout = undefined;
    }

    async function poll() {
      pollTimeout = undefined;
      // A hidden tab stops polling (each poll can start a data refresh) and
      // resumes when shown. The first load still happens.
      if (hasSuccessfulLoad && document.visibilityState === "hidden") return;

      polling = true;
      lastPollAt = Date.now();
      controller = new AbortController();
      if (!hasSuccessfulLoad) setIsLoading(true);
      let delayMs = INSPECTIONS_POLL_INTERVAL_MS;

      try {
        const data = await fetchInspections(shopId, queryFilters, { signal: controller.signal });
        if (cancelled) return;

        hasSuccessfulLoad = true;
        setInspections(data.inspections);
        setTruncated(data.truncated);
        setError(null);
        delayMs = nextPollDelayMs(data.refresh);
      } catch (pollError) {
        if (cancelled || controller.signal.aborted) return;

        // A background refresh failure must not replace a usable dashboard.
        if (!hasSuccessfulLoad) setError(getErrorMessage(pollError));
      } finally {
        polling = false;
        if (!cancelled) {
          setIsLoading(false);
          pollTimeout = window.setTimeout(poll, delayMs);
        }
      }
    }

    // Coming back to the tab shows the latest data (and starts a refresh)
    function onVisibilityChange() {
      if (document.visibilityState !== "visible" || polling) return;
      if (pollTimeout !== undefined && Date.now() - lastPollAt < VISIBLE_REPOLL_MIN_MS) return;
      clearPollTimeout();
      void poll();
    }

    setError(null);
    document.addEventListener("visibilitychange", onVisibilityChange);
    void poll();

    return () => {
      cancelled = true;
      controller?.abort();
      clearPollTimeout();
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [enabled, filters, shopId]);

  return { inspections, error, isLoading, truncated };
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function toInspectionQueryFilters(filters: InspectionFilters) {
  if (!filters.startDate) {
    return { startMs: 0, endMs: 0, sessionId: filters.searchTerm };
  }

  const startMs = startOfDayMs(filters.startDate);
  const endMs = startOfDayMs(filters.endDate ?? filters.startDate) + 86_400_000;
  return { startMs, endMs, sessionId: filters.searchTerm };
}

function startOfDayMs(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}
