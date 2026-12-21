import { useCallback, useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { Image } from "expo-image";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useFocusEffect, useRouter } from "expo-router";

import { formatNoteTime, NOTE_SYNC_BADGE } from "../constants/notes";
import { getNotesForSession, type NoteWithPhotos } from "../db/queries";
import { getNoteSyncState, onNotesChange } from "../services/notes";
import { SectionTitle } from "./SectionTitle";

/** Photos previewed on the card, newest first (as on the web dashboard). */
const PREVIEW_PHOTOS = 2;
const PREVIEW_PHOTO_SIZE = 56;

/**
 * Notes overview on the inspection screen, matching the web dashboard's
 * notes card: the newest photos, the note count, the latest note and when
 * it was added. Tapping it opens the notes feed, where notes are added.
 */
export function NotesSection({
  sessionId,
  isLargeLayout,
}: {
  sessionId: string;
  isLargeLayout: boolean;
}) {
  const router = useRouter();
  const [notes, setNotes] = useState<NoteWithPhotos[]>([]);

  const loadNotes = useCallback(() => {
    setNotes(getNotesForSession(sessionId));
  }, [sessionId]);

  useFocusEffect(loadNotes);
  useEffect(() => onNotesChange(loadNotes), [loadNotes]);

  // getNotesForSession is newest first
  const latest = notes[0];
  const photos = notes
    .flatMap((note) => note.photos)
    .slice(0, PREVIEW_PHOTOS);
  const failedCount = notes.filter(
    (note) => getNoteSyncState(note) === "failed",
  ).length;

  return (
    <>
      <SectionTitle isLargeLayout={isLargeLayout}>Notes</SectionTitle>
      <Pressable
        onPress={() =>
          router.push({ pathname: "/notes/[sessionId]", params: { sessionId } })
        }
        accessibilityRole="button"
        accessibilityLabel={
          latest
            ? `Notes, ${notes.length} ${notes.length === 1 ? "note" : "notes"}`
            : "Notes, add a note"
        }
        className="flex-row items-center rounded-xl border border-brand-border bg-brand-card px-3 py-2.5 shadow-sm active:opacity-80"
        style={{ gap: 12 }}
      >
        {photos.length > 0 ? (
          <View className="flex-row" style={{ gap: 6 }}>
            {photos.map((photo) => (
              <Image
                key={photo.id}
                source={{ uri: photo.localUri }}
                style={{
                  width: PREVIEW_PHOTO_SIZE,
                  height: PREVIEW_PHOTO_SIZE,
                  borderRadius: 8,
                }}
                contentFit="cover"
                accessibilityIgnoresInvertColors
              />
            ))}
          </View>
        ) : null}
        <View className="flex-1" style={{ gap: 3 }}>
          {latest ? (
            <>
              <Text className="text-base font-bold text-brand-text">
                {notes.length} {notes.length === 1 ? "note" : "notes"}
              </Text>
              <Text numberOfLines={2} className="text-sm text-brand-text">
                {latest.body || "Photo note"}
              </Text>
              <Text className="text-xs text-brand-text-secondary">
                Latest {formatNoteTime(latest.createdAt)}
                {failedCount > 0 ? (
                  <Text
                    className={`font-semibold ${NOTE_SYNC_BADGE.failed.className}`}
                  >
                    {" · "}
                    {failedCount === 1
                      ? NOTE_SYNC_BADGE.failed.label
                      : `${failedCount} uploads failed`}
                  </Text>
                ) : null}
              </Text>
            </>
          ) : (
            <>
              <Text className="text-base font-bold text-brand-text">
                No notes yet
              </Text>
              <Text className="text-xs text-brand-text-secondary">
                Add a note
              </Text>
            </>
          )}
        </View>
        <Ionicons name="chevron-forward" size={20} color="#94A3B8" />
      </Pressable>
    </>
  );
}
