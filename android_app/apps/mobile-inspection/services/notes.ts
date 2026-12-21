/**
 * Inspection Notes
 *
 * Ad-hoc tech notes on an inspection: text and/or a photo of anything that
 * needs attention outside the brake result. Notes are saved on the device
 * first, then pushed (unscored) to the web dashboard server, which stores the
 * photo in GCS and the note alongside the dashboard's own notes.
 */

import * as Crypto from "expo-crypto";
import { Directory, File, Paths } from "expo-file-system";
import { backOff } from "exponential-backoff";
import DeviceInfo from "react-native-device-info";

import {
  clearNoteSyncError,
  createNotePhoto,
  deleteNotePhotos,
  deleteOrphanNotePhotos,
  getPendingNotes,
  markNoteSynced,
  markNoteSyncFailed,
  softDeleteNote,
  type NoteWithPhotos,
} from "../db/queries";
import type { NotePhoto } from "../db/schema";
import { NOTE_SYNC_BADGE } from "../constants/notes";
import { HttpError, isRetryableError } from "./api";
import { APP_API_BASE_URL } from "./appConfig";
import type { PhotoResult } from "./camera";

const notesDirectory = new Directory(Paths.document, "notes");
const UPLOAD_TIMEOUT_MS = 30_000;

// ============================================================================
// Change events
// ============================================================================

type NotesListener = () => void;
const listeners = new Set<NotesListener>();

/** Subscribe to note changes (saved, deleted, synced). Returns unsubscribe. */
export function onNotesChange(listener: NotesListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function emitNotesChange(): void {
  listeners.forEach((listener) => {
    try {
      listener();
    } catch (error) {
      console.error("[notes] Listener error:", error);
    }
  });
}

// ============================================================================
// Photo files
// ============================================================================

function deletePhotoFiles(photos: NotePhoto[]): void {
  for (const photo of photos) {
    try {
      const file = new File(photo.localUri);
      if (file.exists) file.delete();
    } catch (error) {
      console.warn("[notes] Could not delete a note photo file:", error);
    }
  }
}

/**
 * Store a captured photo for a note, replacing the note's current photo
 * (one photo per note for now). The note row may not exist yet: the
 * compose screen saves it after the photo is taken.
 */
export function persistNotePhoto(noteId: string, photo: PhotoResult): string {
  if (!notesDirectory.exists) notesDirectory.create();

  const createdAt = Date.now();
  const photoId = Crypto.randomUUID();
  // Named by photo id: expo/fetch sends a File's own name as the multipart
  // filename (ignoring FormData's filename argument), and the server requires
  // `<photoId>.jpg`.
  const destination = new File(notesDirectory, `${photoId}.jpg`);
  new File(photo.uri).moveSync(destination);

  deletePhotoFiles(deleteNotePhotos(noteId));
  createNotePhoto({ id: photoId, noteId, localUri: destination.uri, createdAt });
  return photoId;
}

/** Drop a note draft's photos (compose screen cancelled). */
export function discardNoteDraft(noteId: string): void {
  deletePhotoFiles(deleteNotePhotos(noteId));
}

/** Delete a note that has not synced yet. */
export function deletePendingNote(noteId: string): void {
  softDeleteNote(noteId);
  deletePhotoFiles(deleteNotePhotos(noteId));
  emitNotesChange();
}

/** Remove photos of drafts abandoned when the app was killed. Startup only. */
export function cleanUpAbandonedNoteDrafts(): void {
  deletePhotoFiles(deleteOrphanNotePhotos());
}

// ============================================================================
// Sync
// ============================================================================

export type NoteSyncState = keyof typeof NOTE_SYNC_BADGE;

export function getNoteSyncState(
  note: Pick<NoteWithPhotos, "syncedAt" | "syncError">,
): NoteSyncState {
  if (note.syncedAt !== null) return "synced";
  return note.syncError ? "failed" : "pending";
}

interface NoteUploadResponse {
  noteId: string;
  photos: { photoId: string; gcsUri: string }[];
}

function isNoteUploadResponse(value: unknown): value is NoteUploadResponse {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return typeof candidate.noteId === "string" && Array.isArray(candidate.photos);
}

/**
 * Multipart body for POST /api/mobile/notes. Each photo is a `photo` part
 * named `<photoId>.jpg` (its local file name; see persistNotePhoto), so more
 * photos per note need no format change.
 */
export function buildNoteFormData(
  note: NoteWithPhotos,
  deviceId: string,
): FormData {
  const formData = new FormData();
  formData.append("noteId", note.id);
  formData.append("sessionId", note.sessionId);
  formData.append("deviceId", deviceId);
  formData.append("createdAt", new Date(note.createdAt).toISOString());
  if (note.body) formData.append("note", note.body);
  for (const photo of note.photos) {
    formData.append("photo", new File(photo.localUri), `${photo.id}.jpg`);
  }
  return formData;
}

async function uploadNote(
  note: NoteWithPhotos,
  deviceId: string,
): Promise<NoteUploadResponse> {
  const formData = buildNoteFormData(note, deviceId);

  return backOff(
    async () => {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), UPLOAD_TIMEOUT_MS);
      try {
        const res = await fetch(`${APP_API_BASE_URL}/api/mobile/notes`, {
          method: "POST",
          body: formData,
          signal: controller.signal,
        });
        if (!res.ok) {
          throw new HttpError(`Note upload failed: HTTP ${res.status}`, res.status);
        }
        const body: unknown = await res.json();
        if (!isNoteUploadResponse(body)) {
          throw new Error("Note upload returned an unexpected response");
        }
        return body;
      } finally {
        clearTimeout(timeout);
      }
    },
    { maxDelay: 5000, numOfAttempts: 3, retry: isRetryableError },
  );
}

let isSyncingNotes = false;
let isRerunRequested = false;

/**
 * Push every pending note (startup, background task, leaving an inspection,
 * saving a note). Single-flight: a call during a run makes that run go again
 * once it finishes, so a note saved or retried meanwhile is not missed.
 * A note that fails is marked failed and waits for a manual retry
 * (retryNoteUpload); it is not picked up by later runs.
 */
export async function syncPendingNotes(): Promise<void> {
  if (isSyncingNotes) {
    isRerunRequested = true;
    return;
  }
  isSyncingNotes = true;

  try {
    do {
      isRerunRequested = false;
      await uploadPendingNotes();
    } while (isRerunRequested);
  } finally {
    isSyncingNotes = false;
  }
}

/** Tech tapped Retry on a failed note: queue it and upload now. */
export function retryNoteUpload(noteId: string): Promise<void> {
  clearNoteSyncError(noteId);
  emitNotesChange();
  return syncPendingNotes();
}

async function uploadPendingNotes(): Promise<void> {
  const pending = getPendingNotes();
  if (pending.length === 0) return;

  const deviceId = await DeviceInfo.getUniqueId();
  for (const note of pending) {
    // A photo file that is gone can't be uploaded by any retry; say so
    // instead of failing inside fetch with a native error.
    if (note.photos.some((photo) => !new File(photo.localUri).exists)) {
      console.warn("[notes] Note sync failed: photo file missing");
      markNoteSyncFailed(note.id, "Photo file missing");
      continue;
    }
    try {
      const response = await uploadNote(note, deviceId);
      const gcsUris = Object.fromEntries(
        response.photos.map(({ photoId, gcsUri }) => [photoId, gcsUri]),
      );
      markNoteSynced(note.id, Date.now(), gcsUris);
    } catch (error) {
      // Messages are HTTP statuses or error names only: never note text,
      // file URIs or session identifiers.
      const reason =
        error instanceof HttpError
          ? error.message
          : error instanceof Error
            ? error.name
            : "Unknown error";
      console.warn("[notes] Note sync failed:", reason);
      markNoteSyncFailed(note.id, reason);
    }
  }
  emitNotesChange();
}
