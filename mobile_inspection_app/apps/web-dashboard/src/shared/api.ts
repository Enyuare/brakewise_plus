import type { InspectionNote, InspectionRecord, SessionPadMeasurements } from './models';
import type { BrakeResultReadings, CustomerConfig } from '@brakewise/shared';

export interface DeviceIdsResponse {
  device_ids: string[];
  customerConfig: CustomerConfig;
  /** Whether this shop gets the clipboard form: its customer name is allowlisted (server/clipboardCustomers.ts). */
  clipboardReport: boolean;
}

/**
 * What GET /api/inspections did to refresh the dashboard data
 * (server/dataformRefresh.ts). After `started` or `queued`, newer data lands
 * in about 20s, so poll again then.
 */
export type RefreshStatus = "started" | "queued" | "fresh" | "disabled" | "error";

export interface InspectionsResponse {
  inspections: InspectionRecord[];
  truncated: boolean;
  refresh?: RefreshStatus;
}

export interface InspectionResponse {
  inspection: InspectionRecord;
}

export interface ShopResponse {
  logoUrl: string | null;
}

export interface LogReviewResponse {
  reviewedAt: string;
}

export interface InspectionNotesResponse {
  notes: InspectionNote[];
}

export interface InspectionNoteResponse {
  note: InspectionNote;
}

/** POST /api/mobile/notes (multipart, from the mobile app). */
export interface MobileNoteResponse {
  noteId: string;
  photos: { photoId: string; gcsUri: string }[];
}

export interface SessionPadMeasurementsResponse {
  measurements: SessionPadMeasurements;
}

export interface BrakeResultResponse {
  /** Original (unannotated) photo the part coordinates refer to. */
  imageUrl: string;
  /** Null when the photo wasn't scored or no parts were found: show the photo alone. */
  readings: BrakeResultReadings | null;
  /** The readings come from re-running the current model on an older photo. */
  reanalyzed: boolean;
}
