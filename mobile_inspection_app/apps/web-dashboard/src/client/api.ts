import type {
  BrakeResultResponse,
  DeviceIdsResponse,
  InspectionResponse,
  InspectionNoteResponse,
  InspectionNotesResponse,
  InspectionsResponse,
  SessionPadMeasurementsResponse,
  ShopResponse,
} from '../shared/api';

export type {
  BrakeResultResponse,
  DeviceIdsResponse,
  InspectionResponse,
  InspectionNoteResponse,
  InspectionNotesResponse,
  InspectionsResponse,
  SessionPadMeasurementsResponse,
  ShopResponse,
};
import type { SessionPadMeasurements } from '../shared/models';

interface ApiRequestOptions {
  signal?: AbortSignal;
}

export async function fetchShopAccess(shopId: string, options: ApiRequestOptions = {}): Promise<DeviceIdsResponse> {
  const res = await fetch(`/api/access/${encodeURIComponent(shopId)}`, { signal: options.signal });
  return res.json();
}

export async function fetchShopLogo(shopId: string, options: ApiRequestOptions = {}): Promise<ShopResponse> {
  const res = await fetch(`/api/shop/${encodeURIComponent(shopId)}`, { signal: options.signal });
  return res.json();
}

export async function fetchInspections(
  shopId: string,
  filters: { startMs: number; endMs: number; sessionId: string | null },
  options: ApiRequestOptions = {},
): Promise<InspectionsResponse> {
  const params = new URLSearchParams({
    shop_id: shopId,
    startMs: String(filters.startMs),
    endMs: String(filters.endMs),
  });
  if (filters.sessionId) params.set("sessionId", filters.sessionId);

  const res = await fetch(`/api/inspections?${params}`, {
    signal: options.signal,
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Server error: ${res.status}`);
  return res.json();
}

export async function fetchInspection(
  sessionId: string,
  shopId: string,
  options: ApiRequestOptions = {},
): Promise<InspectionResponse> {
  const params = new URLSearchParams({ shop_id: shopId });
  const res = await fetch(
    `/api/inspections/${encodeURIComponent(sessionId)}?${params}`,
    { signal: options.signal, cache: "no-store" },
  );
  if (!res.ok) {
    if (res.status === 404) throw new Error("Inspection not found.");
    if (res.status === 403) throw new Error("You do not have access to this inspection.");
    throw new Error(`Server error: ${res.status}`);
  }
  return res.json();
}

export async function fetchInspectionNotes(sessionId: string, shopId: string): Promise<InspectionNotesResponse> {
  const params = new URLSearchParams({ shop_id: shopId });
  const res = await fetch(`/api/inspections/${encodeURIComponent(sessionId)}/notes?${params}`);
  if (!res.ok) throw new Error(`Server error: ${res.status}`);
  return res.json();
}

export async function createInspectionNote(sessionId: string, shopId: string, note: string): Promise<InspectionNoteResponse> {
  const res = await fetch(`/api/inspections/${encodeURIComponent(sessionId)}/notes`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ shopId, note }),
  });
  if (!res.ok) throw new Error(`Server error: ${res.status}`);
  return res.json();
}

export async function updateInspectionNote(
  sessionId: string,
  noteId: string,
  shopId: string,
  note: string,
): Promise<InspectionNoteResponse> {
  const res = await fetch(
    `/api/inspections/${encodeURIComponent(sessionId)}/notes/${encodeURIComponent(noteId)}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ shopId, note }),
    },
  );
  if (!res.ok) throw new Error(`Server error: ${res.status}`);
  return res.json();
}

// One request per wheel for the page's lifetime: the first open of an older
// photo re-runs the scoring service on the server, so reopening it (or
// another view of the same wheel) reuses that answer. Failures are dropped,
// so Try again asks the server again.
const brakeResults = new Map<string, Promise<BrakeResultResponse | null>>();

async function requestBrakeResult(
  sessionId: string,
  wheelLocation: string,
  shopId: string,
): Promise<BrakeResultResponse | null> {
  const params = new URLSearchParams({ shop_id: shopId });
  const res = await fetch(
    `/api/inspections/${encodeURIComponent(sessionId)}/wheels/${encodeURIComponent(wheelLocation)}/brake-result?${params}`,
  );
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Server error: ${res.status}`);
  return res.json();
}

/**
 * The wheel's original photo and per-pad result (re-analyzed on demand for
 * older photos; see BrakeResultResponse); null when the wheel has no photo.
 */
export function fetchBrakeResult(
  sessionId: string,
  wheelLocation: string,
  shopId: string,
): Promise<BrakeResultResponse | null> {
  const key = [shopId, sessionId, wheelLocation].join("/");
  const pending = brakeResults.get(key);
  if (pending) return pending;
  const request = requestBrakeResult(sessionId, wheelLocation, shopId).catch((error: unknown) => {
    brakeResults.delete(key);
    throw error;
  });
  brakeResults.set(key, request);
  return request;
}

export async function fetchSessionPadMeasurements(
  sessionId: string,
  shopId: string,
  options: ApiRequestOptions = {},
): Promise<SessionPadMeasurementsResponse> {
  const params = new URLSearchParams({ shop_id: shopId });
  const res = await fetch(
    `/api/inspections/${encodeURIComponent(sessionId)}/pad-measurements?${params}`,
    { signal: options.signal, cache: "no-store" },
  );
  if (!res.ok) throw new Error(`Server error: ${res.status}`);
  return res.json();
}

export async function saveSessionPadMeasurements(
  sessionId: string,
  shopId: string,
  measurements: SessionPadMeasurements,
): Promise<SessionPadMeasurementsResponse> {
  const res = await fetch(
    `/api/inspections/${encodeURIComponent(sessionId)}/pad-measurements`,
    {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ shopId, measurements }),
    },
  );
  if (!res.ok) throw new Error(`Server error: ${res.status}`);
  return res.json();
}
