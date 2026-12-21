/**
 * Vehicle Scan Service
 *
 * Four separate scans, each with its own typed contract:
 * - License plate OCR returns the plate text only. Canadian privacy rules
 *   prohibit inferring vehicle details from a plate, so nothing else from a
 *   plate response ever reaches the form.
 * - VIN scan returns the VIN. Make, model and year the scan leaves null are
 *   decoded from the VIN with NHTSA vPIC (free, public, no key). Only the VIN
 *   is sent to vPIC.
 * - Tire scan reads a photo framed by the circle guide: brand, model, size,
 *   load index / speed rating and the DOT date code, each with whether it was
 *   confirmed and a picture of where it was read, for the review screen.
 * - Tire field scan reads a close-up of one of those values (the DOT date
 *   code, the size...) when the tire scan got it wrong, with the enhanced
 *   close-up for review.
 *
 * Photos are read by the scoring service's /scan/plate, /scan/vin,
 * /scan/tire and /scan/tire/{field} routes (Google Cloud Vision). Set
 * EXPO_PUBLIC_VEHICLE_SCAN_MOCK=true to use mock responses instead, e.g. for local development without the backend. The
 * vPIC decode is always real.
 */

import { File } from "expo-file-system";
import { backOff } from "exponential-backoff";

import { API_BASE_URL, HttpError, isRetryableError } from "./api";
import { COMMON_VEHICLE_MODELS } from "../db/vehicleCatalog";
import { isValidLicensePlate, normalizeLicensePlate } from "../utils/licensePlate";
import { isValidVin, normalizeVin } from "../utils/vin";
import { parseVehicleYear } from "../utils/vehicleYear";

/**
 * Plate OCR wire contract. licensePlate is required; null when no read
 * passed the plate check. bestGuess is the read either way, for the tech to
 * correct, and stacked says it includes stacked letters (older servers
 * leave both out).
 */
export interface PlateScanResponse {
  licensePlate: string | null;
  bestGuess?: string | null;
  stacked?: boolean;
}

/** A successfully read, normalized plate. */
export interface PlateScanResult {
  licensePlate: string;
}

/**
 * A plate photo's read: the valid plate if any, the best guess to review,
 * and whether it includes stacked letters.
 */
export interface PlateRead {
  licensePlate: string | null;
  bestGuess: string;
  stacked: boolean;
}

/** VIN scan wire contract. Every key is required; null when not detected. */
export interface VinScanResponse {
  vin: string | null;
  make: string | null;
  model: string | null;
  year: number | null;
}

/** A successfully read VIN with whatever details decoded cleanly. */
export interface VinScanResult {
  vin: string;
  make: string | null;
  model: string | null;
  year: number | null;
}

/**
 * One value a tire or DOT scan read, for the review screen: the value (null
 * when nothing was read), whether the server confirmed it (read the same
 * more than once) or it's a best guess for the tech to check, a JPEG data:
 * URI of where on the tire it was read, and that spot as a clock position
 * (1-12, as you face the tire; null when not known).
 */
export interface ScanField {
  value: string | null;
  confirmed: boolean;
  image: string | null;
  clock?: number | null;
}

/** Tire scan wire contract. dateCode is the DOT code's WWYY (week, year). */
export interface TireScanResponse {
  brand: ScanField;
  model: ScanField;
  size: ScanField;
  loadSpeed: ScanField;
  dateCode: ScanField;
}

/**
 * When a tire was made, from its DOT date code after review: the week and
 * year of the code's four digits (WWYY).
 */
export interface DotInfo {
  week: number;
  year: number;
}

/** A reviewed tire scan, as the inspection screen fills it in. */
export interface TireScanResult {
  brand: string | null;
  model: string | null;
  size: string | null;
  loadSpeed: string | null;
  dot: DotInfo | null;
}

export const MOCK_PLATE_SCAN_RESPONSE: PlateScanResponse = {
  licensePlate: "ABC1234",
};

/** Vehicle details decoded from a VIN; null when vPIC has no usable value. */
export interface VinDetails {
  make: string | null;
  model: string | null;
  year: number | null;
}

// OCR only: the details come from the vPIC decode.
export const MOCK_VIN_SCAN_RESPONSE: VinScanResponse = {
  vin: "4T1B11HKXKU000001",
  make: null,
  model: null,
  year: null,
};

const mockField = (value: string, confirmed = true): ScanField => ({
  value,
  confirmed,
  image: null,
});

export const MOCK_TIRE_SCAN_RESPONSE: TireScanResponse = {
  brand: mockField("General"),
  model: mockField("AltiMAX RT45"),
  size: mockField("235/45R19"),
  loadSpeed: mockField("95H"),
  dateCode: mockField("1123", false),
};

const MOCK_SCAN_DELAY_MS = 1200;
const MAX_TIRE_TEXT_LENGTH = 80;

const VPIC_API_URL =
  process.env.EXPO_PUBLIC_VPIC_API_URL ?? "https://vpic.nhtsa.dot.gov/api";
const VPIC_TIMEOUT_MS = 5000;
const MAX_VIN_DETAIL_LENGTH = 50;
const EMPTY_VIN_DETAILS: VinDetails = { make: null, model: null, year: null };

// Opt-in only, so a build can never ship fake plates by accident.
const USE_MOCK_SCANS = process.env.EXPO_PUBLIC_VEHICLE_SCAN_MOCK === "true";

/** True only when the body matches PlateScanResponse. */
export function isPlateScanResponse(
  value: object | null,
): value is PlateScanResponse {
  if (value === null) return false;

  return (
    "licensePlate" in value &&
    (value.licensePlate === null || typeof value.licensePlate === "string")
  );
}

/** True only when the body matches VinScanResponse (all keys, right types). */
export function isVinScanResponse(
  value: object | null,
): value is VinScanResponse {
  if (value === null) return false;

  return (
    "vin" in value &&
    (value.vin === null || typeof value.vin === "string") &&
    "make" in value &&
    (value.make === null || typeof value.make === "string") &&
    "model" in value &&
    (value.model === null || typeof value.model === "string") &&
    "year" in value &&
    (value.year === null ||
      (typeof value.year === "number" && Number.isInteger(value.year)))
  );
}

function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === "string";
}

// Review images must be inline JPEGs: never a URL the app would fetch.
const REVIEW_IMAGE_PREFIX = "data:image/jpeg;base64,";

function isReviewImage(value: unknown): value is string | null {
  return value === null || (typeof value === "string" && value.startsWith(REVIEW_IMAGE_PREFIX));
}

function isClock(value: unknown): boolean {
  return (
    value === undefined ||
    value === null ||
    (typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 12)
  );
}

/** True only when the value matches ScanField (clock may be left out). */
export function isScanField(value: unknown): value is ScanField {
  if (typeof value !== "object" || value === null) return false;
  const field = value as Record<string, unknown>;
  return (
    isNullableString(field.value) &&
    typeof field.confirmed === "boolean" &&
    isReviewImage(field.image) &&
    isClock(field.clock)
  );
}

export const TIRE_SCAN_FIELDS = ["brand", "model", "size", "loadSpeed", "dateCode"] as const;

/** A value a tire scan reads; a close-up of it posts to /scan/tire/{field}. */
export type TireField = (typeof TIRE_SCAN_FIELDS)[number];

/** True only when the body matches TireScanResponse (all keys, right types). */
export function isTireScanResponse(
  value: object | null,
): value is TireScanResponse {
  if (value === null) return false;
  const body = value as Record<string, unknown>;
  return TIRE_SCAN_FIELDS.every((key) => isScanField(body[key]));
}

function tireText(value: string | null): string | null {
  const text = value?.trim();
  return text && text.length <= MAX_TIRE_TEXT_LENGTH ? text : null;
}

/** A field with its value trimmed, or emptied when it isn't plausible text. */
function toScanField(field: ScanField, upper = false): ScanField {
  const value = tireText(field.value);
  return {
    value: value && upper ? value.toUpperCase() : value,
    confirmed: Boolean(value) && field.confirmed,
    image: field.image,
    clock: field.clock ?? null,
  };
}

/** A tire value trimmed and checked; size and load / speed upper-cased ("94W"). */
function toTireField(field: TireField, read: ScanField): ScanField {
  return toScanField(read, field === "size" || field === "loadSpeed");
}

/** A tire read with every field trimmed and checked. */
export function toTireScanResponse(response: TireScanResponse): TireScanResponse {
  return {
    brand: toTireField("brand", response.brand),
    model: toTireField("model", response.model),
    size: toTireField("size", response.size),
    loadSpeed: toTireField("loadSpeed", response.loadSpeed),
    dateCode: toTireField("dateCode", response.dateCode),
  };
}

/**
 * Build a plate result from the plate text alone, so any extra fields a
 * response carries are dropped. Null when no valid plate was read.
 */
export function toPlateScanResult(
  response: PlateScanResponse,
): PlateScanResult | null {
  const licensePlate = response.licensePlate
    ? normalizeLicensePlate(response.licensePlate)
    : null;
  return licensePlate && isValidLicensePlate(licensePlate)
    ? { licensePlate }
    : null;
}

/** The valid plate, if any, and the best guess ("" when nothing was read). */
export function toPlateRead(response: PlateScanResponse): PlateRead {
  const licensePlate = toPlateScanResult(response)?.licensePlate ?? null;
  const guess =
    typeof response.bestGuess === "string" ? response.bestGuess : "";
  return {
    licensePlate,
    bestGuess: licensePlate ?? normalizeLicensePlate(guess),
    stacked: response.stacked === true,
  };
}

/**
 * Null when no valid VIN was read. Details that fail validation become null
 * so the form keeps whatever the tech already entered.
 */
export function toVinScanResult(
  response: VinScanResponse,
): VinScanResult | null {
  const vin = response.vin ? normalizeVin(response.vin) : null;
  if (!vin || !isValidVin(vin)) return null;

  return {
    vin,
    make: response.make?.trim() || null,
    model: response.model?.trim() || null,
    year: parseVehicleYear(response.year),
  };
}

/** A trimmed string field, or null when missing, empty or implausibly long. */
function readVinDetail(
  record: Record<string, unknown>,
  key: string,
): string | null {
  const value = record[key];
  if (typeof value !== "string") return null;
  const text = value.trim();
  return text && text.length <= MAX_VIN_DETAIL_LENGTH ? text : null;
}

// vPIC spells makes in capitals ("TOYOTA"); prefer the catalog's spelling so
// decoded values match the autocomplete suggestions.
function toCatalogSpelling(
  make: string | null,
  model: string | null,
): { make: string | null; model: string | null } {
  const catalogMake = make
    ? COMMON_VEHICLE_MODELS.find(
        ([entryMake]) => entryMake.toLowerCase() === make.toLowerCase(),
      )?.[0] ?? make
    : null;
  const catalogModel = model
    ? COMMON_VEHICLE_MODELS.find(
        ([entryMake, entryModel]) =>
          entryMake === catalogMake &&
          entryModel.toLowerCase() === model.toLowerCase(),
      )?.[1] ?? model
    : null;
  return { make: catalogMake, model: catalogModel };
}

/**
 * Read make, model and year from a vPIC DecodeVinValues body. The body is
 * untrusted: anything that does not match the expected shape becomes null.
 */
export function toVinDetails(body: unknown): VinDetails {
  if (typeof body !== "object" || body === null || !("Results" in body)) {
    return EMPTY_VIN_DETAILS;
  }
  const record: unknown = Array.isArray(body.Results) ? body.Results[0] : null;
  if (typeof record !== "object" || record === null) return EMPTY_VIN_DETAILS;

  const fields = record as Record<string, unknown>;
  return {
    ...toCatalogSpelling(
      readVinDetail(fields, "Make"),
      readVinDetail(fields, "Model"),
    ),
    year: parseVehicleYear(readVinDetail(fields, "ModelYear")),
  };
}

/**
 * Look up make, model and year for a VIN with NHTSA vPIC. Never rejects:
 * any failure resolves all-null so a scan still fills the VIN.
 */
export async function decodeVin(vin: string): Promise<VinDetails> {
  const url = `${VPIC_API_URL}/vehicles/DecodeVinValues/${encodeURIComponent(vin)}?format=json`;

  try {
    const body = await backOff(
      async () => {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), VPIC_TIMEOUT_MS);
        try {
          const res = await fetch(url, { signal: controller.signal });
          if (!res.ok) {
            throw new HttpError(`VIN decode failed: HTTP ${res.status}`, res.status);
          }
          const json: unknown = await res.json();
          return json;
        } finally {
          clearTimeout(timeout);
        }
      },
      { maxDelay: 2000, numOfAttempts: 2, retry: isRetryableError },
    );
    return toVinDetails(body);
  } catch (error) {
    // Network error messages can include the URL, which contains the VIN
    // (PII), so log only the error type or HTTP status.
    const reason =
      error instanceof HttpError
        ? error.message
        : error instanceof Error
          ? error.name
          : "Unknown error";
    console.warn("[vin-decode] Lookup failed:", reason);
    return EMPTY_VIN_DETAILS;
  }
}

/** POST the photo (and any extra form fields) to a /scan route and return the parsed JSON body. */
async function postScanPhoto(
  route: "plate" | "vin" | "tire" | `tire/${TireField}`,
  photoUri: string,
  fields: Record<string, string> = {},
): Promise<object | null> {
  const formData = new FormData();
  formData.append("file", new File(photoUri), "scan.jpg");
  for (const [name, value] of Object.entries(fields)) {
    formData.append(name, value);
  }

  const response = await backOff(
    async () => {
      const res = await fetch(`${API_BASE_URL}/scan/${route}`, {
        method: "POST",
        body: formData,
      });
      if (!res.ok) {
        throw new HttpError(`Vehicle scan failed: HTTP ${res.status}`, res.status);
      }
      return res;
    },
    { maxDelay: 5000, numOfAttempts: 3, retry: isRetryableError },
  );

  const body: unknown = await response.json();
  return typeof body === "object" ? body : null;
}

async function mockScan<T extends object>(response: T): Promise<T> {
  await new Promise((resolve) => setTimeout(resolve, MOCK_SCAN_DELAY_MS));
  return response;
}

async function requestPlateScan(
  photoUri: string,
  stacked: boolean,
  tapX: number | undefined,
): Promise<object | null> {
  if (!photoUri) return null;
  const fields: Record<string, string> = {};
  if (stacked) fields.stacked = "true";
  if (tapX !== undefined) fields.tap_x = String(tapX);
  return USE_MOCK_SCANS
    ? mockScan(MOCK_PLATE_SCAN_RESPONSE)
    : postScanPhoto("plate", photoUri, fields);
}

async function requestVinScan(photoUri: string): Promise<object | null> {
  if (!photoUri) return null;
  return USE_MOCK_SCANS
    ? mockScan(MOCK_VIN_SCAN_RESPONSE)
    : postScanPhoto("vin", photoUri);
}

async function requestTireScan(photoUri: string): Promise<object | null> {
  if (!photoUri) return null;
  return USE_MOCK_SCANS
    ? mockScan(MOCK_TIRE_SCAN_RESPONSE)
    : postScanPhoto("tire", photoUri);
}

async function requestTireFieldScan(
  photoUri: string,
  field: TireField,
): Promise<object | null> {
  if (!photoUri) return null;
  return USE_MOCK_SCANS
    ? mockScan(MOCK_TIRE_SCAN_RESPONSE[field])
    : postScanPhoto(`tire/${field}`, photoUri, { guide: "arc" });
}

/**
 * Read the plate text from a photo. `stacked` reads it again looking for
 * small letters stacked beside the number that a first read missed. `tapX`
 * is where the tech tapped the photo, 0 (left edge) to 1 (right edge): the
 * tapped character is read again, and a tap left of the number looks for
 * stacked letters. Resolves null when the response does not match the
 * contract; rejects on request failure.
 */
export async function scanLicensePlate(
  photoUri: string,
  stacked = false,
  tapX?: number,
): Promise<PlateRead | null> {
  const body = await requestPlateScan(photoUri, stacked, tapX);
  return isPlateScanResponse(body) ? toPlateRead(body) : null;
}

/**
 * Read a VIN from a photo, then fill the details the scan left null from
 * vPIC. Resolves null when the response does not match the contract or no
 * valid VIN was read; rejects on scan request failure. A failed decode
 * still resolves the VIN.
 */
export async function scanVin(photoUri: string): Promise<VinScanResult | null> {
  const body = await requestVinScan(photoUri);
  const result = isVinScanResponse(body) ? toVinScanResult(body) : null;
  if (!result || (result.make && result.model && result.year !== null)) {
    return result;
  }

  const decoded = await decodeVin(result.vin);
  return {
    vin: result.vin,
    make: result.make ?? decoded.make,
    model: result.model ?? decoded.model,
    year: result.year ?? decoded.year,
  };
}

/**
 * Read a tire from a photo framed by the circle guide, for review: whatever
 * it could read, even nothing (the tech can scan each value up close).
 * Resolves null when the response does not match the contract; rejects on
 * request failure.
 */
export async function scanTire(
  photoUri: string,
): Promise<TireScanResponse | null> {
  const body = await requestTireScan(photoUri);
  return isTireScanResponse(body) ? toTireScanResponse(body) : null;
}

/**
 * Read one tire value from a close-up framed by the arc guide (the server
 * straightens it first), for the review: the DOT date code,
 * the size... with the enhanced close-up as its `image`. Resolves null when
 * the response does not match the contract or nothing was read; rejects on
 * request failure.
 */
export async function scanTireField(
  photoUri: string,
  field: TireField,
): Promise<ScanField | null> {
  const body = await requestTireFieldScan(photoUri, field);
  if (!isScanField(body)) return null;
  const read = toTireField(field, body);
  return read.value ? read : null;
}
