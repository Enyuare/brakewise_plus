import { BigQuery } from "@google-cloud/bigquery";
import { Storage } from "@google-cloud/storage";
import { classificationMmToStatus } from "../shared/domain";
import {
  isUntrustedScoringText,
  parseBrakeResultReadings,
  type BrakeResultReadings,
} from "@brakewise/shared";
import type { BrakeResultResponse, RefreshStatus } from "../shared/api";
import { createBrakeReanalyzer, type CachedReanalysis } from "./brakeReanalysis";
import {
  createDataformRefresher,
  createDataformRestApi,
  DEFAULT_WORKFLOW_CONFIG,
} from "./dataformRefresh";
import { groupInspectionRows, type InspectionRow } from "./inspectionRows";
import { mergePadMeasurements, type MobileWheelPads } from "../shared/padMeasurements";
import {
  SESSION_PAD_MEASUREMENT_KEYS,
  type InspectionNote,
  type InspectionRecord,
  type SessionPadMeasurements,
} from "../shared/models";

const bq = new BigQuery({ projectId: "ati-inspections" });
const storage = new Storage({ projectId: "ati-inspections" });

// Note photos sit beside the scoring images, unscored, under notes/.
const NOTES_BUCKET = process.env.NOTES_BUCKET ?? "ati-brake-inspection-data";
// Re-analysis results of older photos (brake-results/v1/<hash>.json). The
// notes bucket by default: the service account already writes there.
const BRAKE_RESULT_CACHE_BUCKET = process.env.BRAKE_RESULT_CACHE_BUCKET || NOTES_BUCKET;

// Private BQ row shapes — never exported
interface DeviceRow { device_id: string; }
interface ShopRow { Logo: string | null; }
interface InspectionNoteRow {
  note_id: string;
  note: string | null;
  source: string | null;
  photo_uris: string[] | null;
  created_at_ms: number;
  updated_at_ms: number;
}

type SessionPadMeasurementsRow = SessionPadMeasurements & { session_id: string };
interface MobilePadRow { wheel_location: string; outer_pad_mm: number | null; inner_pad_mm: number | null; }

function emptySessionPadMeasurements(): SessionPadMeasurements {
  return Object.fromEntries(
    SESSION_PAD_MEASUREMENT_KEYS.map(key => [key, null]),
  ) as SessionPadMeasurements;
}

// Signed URLs are valid for 24h; refresh when less than 1h remains.
const SIGNED_URL_TTL_MS = 24 * 60 * 60 * 1000;
const SIGNED_URL_REFRESH_MS = 60 * 60 * 1000;
const signedUrlCache = new Map<string, { url: string; expiresAt: number }>();

// Lazily checked once per process: service-account creds have client_email; user ADC does not.
let canSign: boolean | null = null;
export async function signingAvailable(): Promise<boolean> {
  if (canSign !== null) return canSign;
  try {
    const creds = await storage.authClient.getCredentials();
    canSign = Boolean(creds.client_email);
  } catch {
    canSign = false;
  }
  return canSign;
}

async function gcsUriToImageUrl(uri: string): Promise<string> {
  if (!await signingAvailable()) {
    // Local user ADC — proxy through the server instead (routes/gcsProxy.ts).
    return `/api/gcs-image?uri=${encodeURIComponent(uri)}`;
  }

  const cached = signedUrlCache.get(uri);
  if (cached && cached.expiresAt - Date.now() > SIGNED_URL_REFRESH_MS) return cached.url;

  const match = uri.match(/^gs:\/\/([^/]+)\/(.+)$/);
  if (!match) throw new Error(`Invalid GCS URI: ${uri}`);
  const expiresAt = Date.now() + SIGNED_URL_TTL_MS;
  const [url] = await storage.bucket(match[1]!).file(match[2]!).getSignedUrl({
    action: "read",
    expires: expiresAt,
    version: "v4",
  });
  signedUrlCache.set(uri, { url, expiresAt });
  return url;
}

export async function getShopDevices(shopId: string): Promise<string[]> {
  const [rows] = await bq.query({
    query: "SELECT customer_id, device_id FROM `ati-inspections.dataform_intermediate.devices` WHERE customer_id = @shop_id",
    params: { shop_id: shopId },
  });
  return (rows as DeviceRow[]).map(r => r.device_id);
}

export async function validateShopAccess(shopId: string): Promise<boolean> {
  const deviceIds = await getShopDevices(shopId);
  return deviceIds.length > 0;
}

export async function validateSessionAccess(shopId: string, sessionId: string): Promise<boolean> {
  const [rows] = await bq.query({
    query: `
      SELECT 1
      FROM \`ati-inspections.dataform_intermediate.inspections\`
      WHERE session_id = @session_id
        AND customer_id = @shop_id
        AND deleted_at IS NULL
      LIMIT 1
    `,
    params: { session_id: sessionId, shop_id: shopId },
  });
  return rows.length > 0;
}

export async function getShopLogo(shopId: string): Promise<string | null> {
  const [rows] = await bq.query({
    query: "SELECT object_uri as Logo FROM `ati-inspections.dataform_intermediate.customer_logos` WHERE customer_id = @shop_id LIMIT 1",
    params: { shop_id: shopId },
  });
  return (rows as ShopRow[])[0]?.Logo ?? null;
}

interface CustomerNameRow { name: string | null; }

/** The shop's customer name, e.g. "Kal Tire Ottawa (833)"; null when the shop has no customers row. */
export async function getCustomerNameByShopId(shopId: string): Promise<string | null> {
  const [rows] = await bq.query({
    query: "SELECT name FROM `ati-inspections.dataform_intermediate.customers` WHERE shop_id = @shop_id LIMIT 1",
    params: { shop_id: shopId },
  });
  return (rows as CustomerNameRow[])[0]?.name ?? null;
}

interface AccessRow { has_access: boolean; }

export async function getMeasurementsAccessByShopId(shopId: string): Promise<boolean> {
  const [rows] = await bq.query({
    query: `
      SELECT ma.has_access
      FROM \`ati-inspections.dataform_intermediate.measurements_access\` ma
      JOIN \`ati-inspections.dataform_intermediate.customers\` c ON c.name = ma.customer_name
      WHERE c.shop_id = @shop_id
      LIMIT 1
    `,
    params: { shop_id: shopId },
  });
  return (rows as AccessRow[])[0]?.has_access ?? false;
}

export async function getMeasurementsAccessByDeviceId(deviceId: string): Promise<boolean> {
  const [rows] = await bq.query({
    query: `
      SELECT ma.has_access
      FROM \`ati-inspections.dataform_intermediate.measurements_access\` ma
      JOIN \`ati-inspections.dataform_intermediate.customers\` c ON c.name = ma.customer_name
      JOIN \`ati-inspections.dataform_intermediate.devices\` ad ON ad.customer_id = c.shop_id
      WHERE ad.device_id = @device_id
      LIMIT 1
    `,
    params: { device_id: deviceId },
  });
  return (rows as AccessRow[])[0]?.has_access ?? false;
}

export interface InspectionQueryParams {
  shopId: string;
  searchTerm: string | null;
  startMs: number;
  endMs: number;
  exactSessionId?: string;
}

const INSPECTION_LIMIT = 500;

export async function queryInspections({ shopId, searchTerm, startMs, endMs, exactSessionId }: InspectionQueryParams): Promise<{ inspections: InspectionRecord[]; truncated: boolean }> {
  const deviceIds = await getShopDevices(shopId);
  if (!deviceIds.length) return { inspections: [], truncated: false };

  let deviceWhere = `WHERE device_id IN UNNEST(@device_ids) `;
  let effectiveStartMs = startMs;

  if (deviceIds.some(d => d.toUpperCase() === "DEMO")) {
    deviceWhere = `
      WHERE ad.customer_vehicle_id IN (
        '7974', '7975', '7939', '7881', '7879',
        '7830', '7824', '7800', '7799', '7786'
      )
    `;
    effectiveStartMs = 0;
  }

  const idWhere = searchTerm ? `
    AND (
      UPPER(COALESCE(ad.session_identifier, '')) LIKE CONCAT('%', @searchTerm, '%')
      OR UPPER(COALESCE(ad.license_plate, '')) LIKE CONCAT('%', @searchTerm, '%')
      OR UPPER(COALESCE(ad.vin, '')) LIKE CONCAT('%', @searchTerm, '%')
    )
  ` : "";
  const dateWhere = effectiveStartMs && endMs
    ? ` AND ad.updated_date >= DATE(TIMESTAMP_MILLIS(@startMs)) AND ad.updated_date < DATE(TIMESTAMP_MILLIS(@endMs))`
    : "";
  const sessionWhere = exactSessionId ? " AND ad.session_id = @exactSessionId" : "";

  const [rows] = await bq.query({
    query: `
      select
          ad.device_id,
          ad.session_id,
          ad.customer_vehicle_id,
          ad.session_identifier,
          ad.license_plate,
          ad.vin,
          ad.make,
          ad.model,
          ad.year,
          ad.mileage,
          updated_at,
          ad.wheel_location,
          ad.classification_mm,
          ad.classification_text,
          ad.confidence,
          ad.score,
          ad.output_gcs_url,
          ad.created_at,
          ad.brake_lining_mm,
          ad.outer_pad_mm,
          ad.inner_pad_mm,
          ad.outer_tread_mm,
          ad.center_tread_mm,
          ad.inner_tread_mm,
          ad.failure_reason,
          ad.failure_notes,
          ad.failure_wheels,
          ad.tire_make,
          ad.tire_model,
          ad.tire_year,
          ad.tire_size,
          ad.wheel_lock_key_location,
          ad.vehicle_location,
          created_date,
          il.reviewed_at_ms,
          updated_date
      from \`dataform_intermediate.inspections\` ad
      LEFT JOIN (
          SELECT session_identifier, UNIX_MILLIS(MAX(created_at)) as reviewed_at_ms
          FROM \`metadata.inspections_log\`
          GROUP BY session_identifier
      ) il ON il.session_identifier = ad.session_id
      ${deviceWhere}
      AND (
        ad.output_gcs_url IS NOT NULL
        OR ad.failure_reason IS NOT NULL
        OR ad.failure_notes IS NOT NULL
        -- A wheel measured without a brake photo (e.g. a tire-only inspection)
        OR ad.outer_tread_mm IS NOT NULL
        OR ad.center_tread_mm IS NOT NULL
        OR ad.inner_tread_mm IS NOT NULL
        OR ad.outer_pad_mm IS NOT NULL
        OR ad.inner_pad_mm IS NOT NULL
        OR ad.brake_lining_mm IS NOT NULL
        -- Tire details entered before anything was measured
        OR ad.tire_make IS NOT NULL
        OR ad.tire_model IS NOT NULL
        OR ad.tire_year IS NOT NULL
        OR ad.tire_size IS NOT NULL
      )
      AND ad.deleted_at IS NULL
      ${idWhere}
      ${dateWhere}
      ${sessionWhere}
      order by created_date desc
    `,
    params: {
      device_ids: deviceIds,
      ...(searchTerm ? { searchTerm: searchTerm.toUpperCase() } : {}),
      ...(effectiveStartMs && endMs ? { startMs: effectiveStartMs, endMs } : {}),
      ...(exactSessionId ? { exactSessionId } : {}),
    },
  });

  const sessionMap = groupInspectionRows(rows as InspectionRow[]);

  const truncated = sessionMap.size > INSPECTION_LIMIT;
  const entries = truncated
    ? Array.from(sessionMap.entries()).slice(0, INSPECTION_LIMIT)
    : Array.from(sessionMap.entries());

  const inspections = await Promise.all(
    entries.map(async ([sessionId, session]) => ({
      sessionId,
      customerVehicleId: session.customerVehicleId,
      identifier: session.identifier,
      licensePlate: session.licensePlate,
      vin: session.vin,
      make: session.make,
      model: session.model,
      year: session.year,
      mileage: session.mileage,
      updatedAt: session.updatedAt,
      createdAt: session.maxCreatedAt,
      reviewedAt: session.reviewedAt,
      failureReason: session.failureReason,
      failureNotes: session.failureNotes,
      failureWheels: session.failureWheels,
      tire: session.tire,
      wheelLockKeyLocation: session.wheelLockKeyLocation,
      vehicleLocation: session.vehicleLocation,
      wheels: await Promise.all(
        Array.from(session.wheels.entries()).map(async ([location, data]) => ({
          location,
          label: location,
          status: classificationMmToStatus(data.model_mm),
          uncertain: data.score == null || isUntrustedScoringText(data.classificationText),
          hasPhoto: data.gcsUri != null,
          imageUrl: data.gcsUri ? await originalPhotoUrl(data.gcsUri) : null,
          classificationMm: data.model_mm,
          classificationText: data.classificationText ?? undefined,
          score: data.score,
          confidence: data.confidence,
          actualMm: data.actual_mm,
          outerTreadMm: data.outerTreadMm,
          centerTreadMm: data.centerTreadMm,
          innerTreadMm: data.innerTreadMm,
        }))
      ),
    }))
  );

  return { inspections, truncated };
}

export async function queryInspection(
  shopId: string,
  sessionId: string,
): Promise<InspectionRecord | null> {
  const { inspections } = await queryInspections({
    shopId,
    searchTerm: null,
    startMs: 0,
    endMs: 0,
    exactSessionId: sessionId,
  });
  return inspections[0] ?? null;
}

// The scoring service saves each photo as <dir>/input/<name>.jpg (original),
// <dir>/output/<name>.jpg (annotated) and <dir>/output/<name>-<class text>.json
// (metadata). BigQuery only keeps the output URI, so derive the other two.
export function brakeResultObjects(outputGcsUri: string) {
  const match = outputGcsUri.match(/^gs:\/\/([^/]+)\/(.+)\/output\/([^/]+)\.jpe?g$/i);
  if (!match) return null;
  const [, bucket, dir, name] = match;
  return {
    bucket: bucket!,
    inputUri: `gs://${bucket}/${dir}/input/${outputGcsUri.split("/").pop()}`,
    metadataPrefix: `${dir}/output/${name}-`,
  };
}

/**
 * Signed URL of the original photo, never the scoring service's annotated
 * output; null when the output path doesn't follow the scoring layout.
 */
async function originalPhotoUrl(outputGcsUri: string): Promise<string | null> {
  const objects = brakeResultObjects(outputGcsUri);
  return objects ? gcsUriToImageUrl(objects.inputUri) : null;
}

function isNotFound(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: unknown }).code === 404;
}

function gcsFile(uri: string) {
  const match = uri.match(/^gs:\/\/([^/]+)\/(.+)$/);
  if (!match) throw new Error("Invalid GCS URI");
  return storage.bucket(match[1]!).file(match[2]!);
}

// Created on first use, so importing this module has no side effects
let brakeReanalyzer: ReturnType<typeof createBrakeReanalyzer> | null = null;
const getBrakeReanalyzer = () => (brakeReanalyzer ??= createBrakeReanalyzer({
  scoringBaseUrl: process.env.SCORING_API_BASE_URL,
  production: process.env.NODE_ENV === "production",
  async downloadInput(inputUri) {
    try {
      const [contents] = await gcsFile(inputUri).download();
      return new Uint8Array(contents);
    } catch (error) {
      if (isNotFound(error)) return null;
      throw error;
    }
  },
  async readCache(objectName) {
    try {
      const [contents] = await storage.bucket(BRAKE_RESULT_CACHE_BUCKET).file(objectName).download();
      const cached = JSON.parse(contents.toString("utf8")) as CachedReanalysis;
      return cached?.v === 1 ? cached : null;
    } catch (error) {
      if (isNotFound(error)) return null;
      throw error;
    }
  },
  async writeCache(objectName, value) {
    await storage.bucket(BRAKE_RESULT_CACHE_BUCKET).file(objectName).save(JSON.stringify(value), {
      contentType: "application/json",
      resumable: false,
    });
  },
}));

// Created on first use, like the re-analyzer. Off unless DATAFORM_REFRESH_ENABLED=true.
let dataformRefresher: ReturnType<typeof createDataformRefresher> | null = null;
const getDataformRefresher = () => (dataformRefresher ??= createDataformRefresher(
  createDataformRestApi({
    workflowConfig: process.env.DATAFORM_WORKFLOW_CONFIG || DEFAULT_WORKFLOW_CONFIG,
    // The Storage client's credentials carry the cloud-platform scope
    getAccessToken: () => storage.authClient.getAccessToken(),
  }),
  {
    enabled: process.env.DATAFORM_REFRESH_ENABLED === "true",
    minGapMs: process.env.DATAFORM_REFRESH_MIN_GAP_MS
      ? Number(process.env.DATAFORM_REFRESH_MIN_GAP_MS)
      : undefined,
  },
));

/**
 * Start a Dataform run so new inspections reach the dashboard in seconds
 * rather than at the next 3-minute cron run (or queue one behind the run in
 * progress). Never throws; resolves within a few seconds.
 */
export function requestDataformRefresh(): Promise<RefreshStatus> {
  return getDataformRefresher().requestRefresh();
}

/** Per-pad readings the scoring service saved when the photo was scored; null before the per-pad model. */
async function storedReadings(
  objects: NonNullable<ReturnType<typeof brakeResultObjects>>,
): Promise<BrakeResultReadings | null> {
  const [files] = await storage
    .bucket(objects.bucket)
    .getFiles({ prefix: objects.metadataPrefix, maxResults: 5 });
  const metadataFile = files.find(file => file.name.endsWith(".json"));
  if (!metadataFile) return null;

  const [contents] = await metadataFile.download();
  try {
    return parseBrakeResultReadings(JSON.parse(contents.toString("utf8")));
  } catch (error) {
    console.warn("[brake-result] Scoring metadata is not JSON:", error);
    return null;
  }
}

/**
 * Original photo + per-pad readings for a wheel's latest photo. Readings come
 * from the scoring metadata saved at capture; photos scored before the
 * per-pad model are re-analyzed on demand (`reanalyzed: true`; the recorded
 * result is not changed). Readings are null when the photo wasn't scored or
 * no parts were found. Null when the wheel has no photo. Throws
 * ReanalysisUnavailableError when a re-analysis can't run right now.
 */
export async function getWheelBrakeResult(
  sessionId: string,
  wheelLocation: string,
): Promise<BrakeResultResponse | null> {
  const [rows] = await bq.query({
    query: `
      SELECT output_gcs_url, score
      FROM \`ati-inspections.dataform_intermediate.inspections\`
      WHERE session_id = @session_id
        AND wheel_location = @wheel_location
        AND output_gcs_url IS NOT NULL
        AND deleted_at IS NULL
      ORDER BY created_at DESC
      LIMIT 1
    `,
    params: { session_id: sessionId, wheel_location: wheelLocation },
  });
  const row = (rows as { output_gcs_url: string; score: number | null }[])[0];
  const objects = row ? brakeResultObjects(row.output_gcs_url) : null;
  if (!row || !objects) return null;

  const imageUrl = await gcsUriToImageUrl(objects.inputUri);
  const stored = await storedReadings(objects);
  if (stored) return { imageUrl, readings: stored, reanalyzed: false };
  if (row.score == null) return { imageUrl, readings: null, reanalyzed: false };

  const readings = await getBrakeReanalyzer().reanalyze(objects.inputUri, wheelLocation);
  return { imageUrl, readings, reanalyzed: readings !== null };
}

export async function getExistingReview(sessionId: string): Promise<number | null> {
  const [rows] = await bq.query({
    query: `
      SELECT UNIX_MILLIS(MAX(created_at)) as reviewed_at_ms
      FROM \`metadata.inspections_log\`
      WHERE session_identifier = @session_identifier
    `,
    params: { session_identifier: sessionId },
  });
  return rows[0]?.reviewed_at_ms ?? null;
}

export async function insertReview(sessionId: string, sessionCreatedAtMs: number): Promise<void> {
  await bq.query({
    query: `
      INSERT INTO \`metadata.inspections_log\` (session_identifier, session_created_at, created_at)
      VALUES (@session_identifier, TIMESTAMP_MILLIS(@session_created_at_ms), CURRENT_TIMESTAMP())
    `,
    params: { session_identifier: sessionId, session_created_at_ms: sessionCreatedAtMs },
  });
}

async function toInspectionNote(row: InspectionNoteRow): Promise<InspectionNote> {
  return {
    noteId: row.note_id,
    note: row.note ?? "",
    source: row.source === "mobile" ? "mobile" : "dashboard",
    photoUrls: await Promise.all((row.photo_uris ?? []).map(gcsUriToImageUrl)),
    createdAt: new Date(Number(row.created_at_ms)).toISOString(),
    updatedAt: new Date(Number(row.updated_at_ms)).toISOString(),
  };
}

const INSPECTION_NOTE_COLUMNS = `
  note_id,
  note,
  source,
  photo_uris,
  UNIX_MILLIS(created_at) AS created_at_ms,
  UNIX_MILLIS(updated_at) AS updated_at_ms
`;

export async function getInspectionNotes(sessionId: string): Promise<InspectionNote[]> {
  const [rows] = await bq.query({
    query: `
      SELECT ${INSPECTION_NOTE_COLUMNS}
      FROM \`ati-inspections.metadata.inspection_notes\`
      WHERE session_id = @session_id
      ORDER BY created_at, note_id
    `,
    params: { session_id: sessionId },
  });
  return Promise.all((rows as InspectionNoteRow[]).map(toInspectionNote));
}

export async function insertInspectionNote(
  sessionId: string,
  noteId: string,
  note: string,
): Promise<InspectionNote> {
  const nowMs = Date.now();
  await bq.query({
    query: `
      INSERT INTO \`ati-inspections.metadata.inspection_notes\`
        (note_id, session_id, note, source, created_at, updated_at)
      VALUES
        (@note_id, @session_id, @note, 'dashboard', TIMESTAMP_MILLIS(@now_ms), TIMESTAMP_MILLIS(@now_ms))
    `,
    params: { note_id: noteId, session_id: sessionId, note, now_ms: nowMs },
  });
  const timestamp = new Date(nowMs).toISOString();
  return {
    noteId,
    note,
    source: "dashboard",
    photoUrls: [],
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

export async function updateInspectionNote(
  sessionId: string,
  noteId: string,
  note: string,
): Promise<InspectionNote | null> {
  const nowMs = Date.now();
  await bq.query({
    query: `
      UPDATE \`ati-inspections.metadata.inspection_notes\`
      SET note = @note, updated_at = TIMESTAMP_MILLIS(@now_ms)
      WHERE session_id = @session_id AND note_id = @note_id
    `,
    params: { session_id: sessionId, note_id: noteId, note, now_ms: nowMs },
  });

  const [rows] = await bq.query({
    query: `
      SELECT ${INSPECTION_NOTE_COLUMNS}
      FROM \`ati-inspections.metadata.inspection_notes\`
      WHERE session_id = @session_id AND note_id = @note_id
      LIMIT 1
    `,
    params: { session_id: sessionId, note_id: noteId },
  });
  const row = (rows as InspectionNoteRow[])[0];
  return row ? await toInspectionNote(row) : null;
}

/** Shop a registered device belongs to, or null for an unknown device. */
export async function getShopIdForDevice(deviceId: string): Promise<string | null> {
  const [rows] = await bq.query({
    query: "SELECT customer_id FROM `ati-inspections.dataform_intermediate.devices` WHERE device_id = @device_id LIMIT 1",
    params: { device_id: deviceId },
  });
  return (rows as { customer_id: string }[])[0]?.customer_id ?? null;
}

/**
 * Store a mobile note photo. The path is deterministic, so a retried upload
 * overwrites the same object instead of leaving a duplicate.
 */
export async function uploadNotePhoto(
  sessionId: string,
  noteId: string,
  photoId: string,
  jpeg: Uint8Array,
): Promise<string> {
  const objectPath = `notes/${sessionId}/${noteId}/${photoId}.jpg`;
  await storage.bucket(NOTES_BUCKET).file(objectPath).save(Buffer.from(jpeg), {
    contentType: "image/jpeg",
    resumable: false,
  });
  return `gs://${NOTES_BUCKET}/${objectPath}`;
}

export interface MobileNote {
  noteId: string;
  sessionId: string;
  deviceId: string;
  note: string | null;
  createdAtMs: number;
  photoUris: string[];
}

/**
 * Insert a note written on a device. Keyed by the device-generated note id:
 * a retry of a note already stored is a no-op, so it never duplicates or
 * overwrites a dashboard edit.
 */
export async function upsertMobileNote(note: MobileNote): Promise<void> {
  await bq.query({
    query: `
      MERGE \`ati-inspections.metadata.inspection_notes\` t
      USING (SELECT @note_id AS note_id) s
      ON t.note_id = s.note_id
      WHEN NOT MATCHED THEN
        INSERT (note_id, session_id, note, source, device_id, photo_uris, created_at, updated_at)
        VALUES (
          @note_id, @session_id, @note, 'mobile', @device_id, @photo_uris,
          TIMESTAMP_MILLIS(@created_at_ms), CURRENT_TIMESTAMP()
        )
    `,
    params: {
      note_id: note.noteId,
      session_id: note.sessionId,
      note: note.note,
      device_id: note.deviceId,
      photo_uris: note.photoUris,
      created_at_ms: note.createdAtMs,
    },
    // Required for NULL and possibly-empty array parameters.
    types: { note: "STRING", photo_uris: ["STRING"] },
  });
}

// Pads the technician measured in the mobile app, synced per wheel through
// Dataform. One row per photo, so keep the first value found for each wheel.
async function getMobilePadMeasurements(sessionId: string): Promise<MobileWheelPads[]> {
  const [rows] = await bq.query({
    query: `
      SELECT wheel_location, outer_pad_mm, inner_pad_mm
      FROM \`ati-inspections.dataform_intermediate.inspections\`
      WHERE session_id = @session_id
        AND wheel_location IS NOT NULL
        AND deleted_at IS NULL
        AND (outer_pad_mm IS NOT NULL OR inner_pad_mm IS NOT NULL)
      ORDER BY created_at DESC
    `,
    params: { session_id: sessionId },
  });
  const byWheel = new Map<string, MobileWheelPads>();
  for (const row of rows as MobilePadRow[]) {
    if (byWheel.has(row.wheel_location)) continue;
    byWheel.set(row.wheel_location, {
      wheelLocation: row.wheel_location,
      outerPadMm: row.outer_pad_mm == null ? null : Number(row.outer_pad_mm),
      innerPadMm: row.inner_pad_mm == null ? null : Number(row.inner_pad_mm),
    });
  }
  return [...byWheel.values()];
}

/** Dashboard-saved pad measurements, filled in with the mobile app's values. */
export async function getSessionPadMeasurements(
  sessionId: string,
): Promise<SessionPadMeasurements> {
  const [dashboard, mobile] = await Promise.all([
    getDashboardPadMeasurements(sessionId),
    getMobilePadMeasurements(sessionId),
  ]);
  return mergePadMeasurements(dashboard, mobile);
}

async function getDashboardPadMeasurements(
  sessionId: string,
): Promise<SessionPadMeasurements> {
  const [rows] = await bq.query({
    query: `
      SELECT
        driver_front_outer,
        driver_front_inner,
        passenger_front_outer,
        passenger_front_inner,
        driver_rear_outer,
        driver_rear_inner,
        passenger_rear_outer,
        passenger_rear_inner
      FROM \`ati-inspections.metadata.session_pad_measurements\`
      WHERE session_id = @session_id
      LIMIT 1
    `,
    params: { session_id: sessionId },
  });
  const row = (rows as SessionPadMeasurementsRow[])[0];
  if (!row) return emptySessionPadMeasurements();

  return Object.fromEntries(
    SESSION_PAD_MEASUREMENT_KEYS.map(key => [key, row[key] == null ? null : Number(row[key])]),
  ) as SessionPadMeasurements;
}

export async function upsertSessionPadMeasurements(
  sessionId: string,
  measurements: SessionPadMeasurements,
): Promise<SessionPadMeasurements> {
  await bq.query({
    query: `
      MERGE \`ati-inspections.metadata.session_pad_measurements\` AS target
      USING (
        SELECT
          @session_id AS session_id,
          @driver_front_outer AS driver_front_outer,
          @driver_front_inner AS driver_front_inner,
          @passenger_front_outer AS passenger_front_outer,
          @passenger_front_inner AS passenger_front_inner,
          @driver_rear_outer AS driver_rear_outer,
          @driver_rear_inner AS driver_rear_inner,
          @passenger_rear_outer AS passenger_rear_outer,
          @passenger_rear_inner AS passenger_rear_inner
      ) AS source
      ON target.session_id = source.session_id
      WHEN MATCHED THEN UPDATE SET
        driver_front_outer = source.driver_front_outer,
        driver_front_inner = source.driver_front_inner,
        passenger_front_outer = source.passenger_front_outer,
        passenger_front_inner = source.passenger_front_inner,
        driver_rear_outer = source.driver_rear_outer,
        driver_rear_inner = source.driver_rear_inner,
        passenger_rear_outer = source.passenger_rear_outer,
        passenger_rear_inner = source.passenger_rear_inner
      WHEN NOT MATCHED THEN INSERT (
        session_id,
        driver_front_outer,
        driver_front_inner,
        passenger_front_outer,
        passenger_front_inner,
        driver_rear_outer,
        driver_rear_inner,
        passenger_rear_outer,
        passenger_rear_inner
      ) VALUES (
        source.session_id,
        source.driver_front_outer,
        source.driver_front_inner,
        source.passenger_front_outer,
        source.passenger_front_inner,
        source.driver_rear_outer,
        source.driver_rear_inner,
        source.passenger_rear_outer,
        source.passenger_rear_inner
      )
    `,
    params: { session_id: sessionId, ...measurements },
    types: {
      session_id: "STRING",
      driver_front_outer: "FLOAT64",
      driver_front_inner: "FLOAT64",
      passenger_front_outer: "FLOAT64",
      passenger_front_inner: "FLOAT64",
      driver_rear_outer: "FLOAT64",
      driver_rear_inner: "FLOAT64",
      passenger_rear_outer: "FLOAT64",
      passenger_rear_inner: "FLOAT64",
    },
  });
  return measurements;
}
