/** Photos allowed per note. The data model supports more; raise this to allow them. */
export const MAX_PHOTOS_PER_NOTE = 1;

/** Matches the web dashboard's note length limit. */
export const MAX_NOTE_LENGTH = 4000;

/** Upload badge for a note, shared by the notes card and the notes feed. */
export const NOTE_SYNC_BADGE: Record<
  "pending" | "synced" | "failed",
  { label: string; className: string }
> = {
  pending: { label: "Pending upload", className: "text-status-uploading" },
  synced: { label: "Uploaded", className: "text-status-scored" },
  failed: { label: "Upload failed", className: "text-status-failed" },
};

export function formatNoteTime(timestamp: number): string {
  return new Date(timestamp).toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}
