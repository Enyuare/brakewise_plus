import { useCallback, useEffect, useRef, useState } from "react";
import {
  Alert,
  Keyboard,
  LayoutAnimation,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  useWindowDimensions,
  View,
  type KeyboardEvent,
} from "react-native";
import { Image } from "expo-image";
import Ionicons from "@expo/vector-icons/Ionicons";
import * as Crypto from "expo-crypto";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { PhotoViewer } from "../../components/PhotoViewer";
import {
  formatNoteTime,
  MAX_NOTE_LENGTH,
  NOTE_SYNC_BADGE,
} from "../../constants/notes";
import {
  createNote,
  getNotePhotos,
  getNotesForSession,
  type NoteWithPhotos,
} from "../../db/queries";
import type { NotePhoto } from "../../db/schema";
import {
  deletePendingNote,
  discardNoteDraft,
  emitNotesChange,
  getNoteSyncState,
  onNotesChange,
  retryNoteUpload,
  syncPendingNotes,
} from "../../services/notes";

const DRAFT_PHOTO_SIZE = 64;

function confirmDelete(noteId: string) {
  Alert.alert("Delete note?", "This note hasn't been uploaded yet.", [
    { text: "Cancel", style: "cancel" },
    {
      text: "Delete",
      style: "destructive",
      onPress: () => deletePendingNote(noteId),
    },
  ]);
}

function retry(noteId: string) {
  retryNoteUpload(noteId).catch((error: unknown) => {
    console.warn(
      "[notes] Retry failed:",
      error instanceof Error ? error.name : "Unknown error",
    );
  });
}

/** One note in the feed: photo, full text, time and upload state. */
function NoteFeedItem({
  note,
  photoHeight,
  onViewPhoto,
}: {
  note: NoteWithPhotos;
  photoHeight: number;
  onViewPhoto: (uri: string) => void;
}) {
  const syncState = getNoteSyncState(note);
  const badge = NOTE_SYNC_BADGE[syncState];

  return (
    <View
      testID={`note-${note.id}`}
      className="overflow-hidden rounded-xl border border-brand-border bg-brand-card shadow-sm"
    >
      {note.photos.map((photo) => (
        <Pressable
          key={photo.id}
          onPress={() => onViewPhoto(photo.localUri)}
          accessibilityRole="imagebutton"
          accessibilityLabel="View photo full screen"
          className="bg-black active:opacity-90"
        >
          <Image
            source={{ uri: photo.localUri }}
            style={{ width: "100%", height: photoHeight }}
            contentFit="contain"
            accessibilityLabel="Note photo"
          />
        </Pressable>
      ))}
      <View className="p-3" style={{ gap: 6 }}>
        {note.body ? (
          <Text selectable className="text-base text-brand-text">
            {note.body}
          </Text>
        ) : null}
        <View className="flex-row items-center" style={{ gap: 12 }}>
          <Text className="flex-1 text-xs text-brand-text-secondary">
            {formatNoteTime(note.createdAt)}
            {" · "}
            <Text className={`font-semibold ${badge.className}`}>
              {badge.label}
            </Text>
          </Text>
          {/* Failed uploads wait for the tech; nothing retries them. */}
          {syncState === "failed" ? (
            <Pressable
              onPress={() => retry(note.id)}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Retry upload"
              className="active:opacity-60"
            >
              <Ionicons name="refresh" size={20} color="#00AEEF" />
            </Pressable>
          ) : null}
          {syncState !== "synced" ? (
            <Pressable
              onPress={() => confirmDelete(note.id)}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Delete note"
              className="active:opacity-60"
            >
              <Ionicons name="trash-outline" size={20} color="#64748B" />
            </Pressable>
          ) : null}
        </View>
      </View>
    </View>
  );
}

/**
 * An inspection's notes as a feed, oldest at the top, with a composer pinned
 * at the bottom for adding a note with text, a photo, or both (like the web
 * dashboard's notes). The draft's id exists before it's saved so the capture
 * screen can attach the photo to it.
 */
export default function NotesFeedScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const { sessionId } = useLocalSearchParams<{ sessionId: string }>();
  const rootRef = useRef<View>(null);
  const scrollRef = useRef<ScrollView>(null);
  // How far the keyboard reaches up into the screen; the composer sits above it
  const [keyboardInset, setKeyboardInset] = useState(0);
  const [notes, setNotes] = useState<NoteWithPhotos[]>([]);
  const [draftId, setDraftId] = useState(() => Crypto.randomUUID());
  const [body, setBody] = useState("");
  const [photo, setPhoto] = useState<NotePhoto | null>(null);
  const [viewerUri, setViewerUri] = useState<string | null>(null);
  // The unsaved draft, for dropping its photo when the screen closes
  const draftIdRef = useRef(draftId);
  useEffect(() => {
    draftIdRef.current = draftId;
  }, [draftId]);

  const loadNotes = useCallback(() => {
    if (sessionId) setNotes([...getNotesForSession(sessionId)].reverse());
  }, [sessionId]);

  // Back from the capture screen: pick up the draft's photo
  useFocusEffect(
    useCallback(() => {
      loadNotes();
      setPhoto(getNotePhotos(draftId)[0] ?? null);
    }, [loadNotes, draftId]),
  );
  useEffect(() => onNotesChange(loadNotes), [loadNotes]);

  // Leaving with an unsaved draft (header back, swipe) drops its photo.
  useEffect(() => () => discardNoteDraft(draftIdRef.current), []);

  // Keep the composer above the keyboard. Android doesn't resize the window
  // for it (edge-to-edge), so measure the overlap on both platforms rather
  // than rely on KeyboardAvoidingView.
  useEffect(() => {
    // iOS reports the keyboard before it animates in; Android only after.
    const showEvent =
      Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
    const hideEvent =
      Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide";
    // Move with the keyboard on iOS, as KeyboardAvoidingView does
    const animateWithKeyboard = (event: KeyboardEvent) => {
      if (Platform.OS !== "ios" || !event.duration) return;
      LayoutAnimation.configureNext({
        duration: event.duration,
        update: { duration: event.duration, type: event.easing },
      });
    };
    const show = Keyboard.addListener(showEvent, (event) => {
      const keyboardTop = event.endCoordinates.screenY;
      // The root's bottom edge stays put as its padding changes.
      rootRef.current?.measureInWindow((_x, y, _width, rootHeight) => {
        animateWithKeyboard(event);
        setKeyboardInset(Math.max(0, y + rootHeight - keyboardTop));
      });
    });
    const hide = Keyboard.addListener(hideEvent, (event) => {
      animateWithKeyboard(event);
      setKeyboardInset(0);
    });
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

  const trimmedBody = body.trim();
  const canAdd =
    Boolean(sessionId) && (trimmedBody.length > 0 || photo !== null);
  const photoHeight = Math.round(Math.min(width, height) * 0.5);

  const handleTakePhoto = () => {
    router.push({
      pathname: "/capture",
      params: { sessionId, noteId: draftId, purpose: "note" },
    });
  };

  const handleRemovePhoto = () => {
    discardNoteDraft(draftId);
    setPhoto(null);
  };

  const handleAdd = () => {
    if (!canAdd || !sessionId) return;
    createNote({
      id: draftId,
      sessionId,
      body: trimmedBody || null,
      createdAt: Date.now(),
    });
    // Start a fresh draft; the saved note keeps its photo
    setDraftId(Crypto.randomUUID());
    setBody("");
    setPhoto(null);
    emitNotesChange();
    syncPendingNotes().catch((error) => {
      console.error("[notes] Sync after saving a note failed:", error);
    });
  };

  return (
    <View
      ref={rootRef}
      className="flex-1 bg-brand-bg"
      style={{ paddingBottom: keyboardInset }}
    >
      <ScrollView
        ref={scrollRef}
        className="flex-1"
        contentContainerClassName="p-4"
        contentContainerStyle={{ rowGap: 12, flexGrow: 1 }}
        keyboardShouldPersistTaps="handled"
        // Newest note is at the bottom, next to the composer; keep it there
        // as notes arrive and as the keyboard or composer shrinks the feed
        onContentSizeChange={() => scrollRef.current?.scrollToEnd({ animated: false })}
        onLayout={() => scrollRef.current?.scrollToEnd({ animated: false })}
        accessibilityLabel="Notes"
      >
        {notes.length === 0 ? (
          <View className="flex-1 items-center justify-center">
            <Text className="text-base text-brand-text-secondary">
              No notes yet. Add one below.
            </Text>
          </View>
        ) : (
          notes.map((note) => (
            <NoteFeedItem
              key={note.id}
              note={note}
              photoHeight={photoHeight}
              onViewPhoto={setViewerUri}
            />
          ))
        )}
      </ScrollView>

      <View
        className="border-t border-brand-border bg-brand-card px-3 pt-3"
        // The keyboard covers the home indicator while it's open
        style={{
          gap: 10,
          paddingBottom: keyboardInset > 0 ? 12 : Math.max(insets.bottom, 12),
        }}
      >
        {photo ? (
          <View className="flex-row items-start">
            <Pressable
              onPress={() => setViewerUri(photo.localUri)}
              accessibilityRole="imagebutton"
              accessibilityLabel="View photo full screen"
              className="active:opacity-80"
            >
              <Image
                source={{ uri: photo.localUri }}
                style={{
                  width: DRAFT_PHOTO_SIZE,
                  height: DRAFT_PHOTO_SIZE,
                  borderRadius: 8,
                }}
                contentFit="cover"
                accessibilityLabel="Note photo"
              />
            </Pressable>
            <Pressable
              onPress={handleRemovePhoto}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Remove photo"
              className="-ml-3 -mt-2 rounded-full bg-white active:opacity-60"
            >
              <Ionicons name="close-circle" size={22} color="#64748B" />
            </Pressable>
          </View>
        ) : null}
        <View className="flex-row items-end" style={{ gap: 8 }}>
          <Pressable
            onPress={handleTakePhoto}
            accessibilityRole="button"
            accessibilityLabel={photo ? "Retake photo" : "Add photo"}
            className="h-11 w-11 items-center justify-center rounded-xl border border-brand-primary bg-brand-card active:opacity-80"
          >
            <Ionicons name="camera-outline" size={22} color="#00AEEF" />
          </Pressable>
          <TextInput
            value={body}
            onChangeText={setBody}
            placeholder="Add a note…"
            placeholderTextColor="#94A3B8"
            multiline
            maxLength={MAX_NOTE_LENGTH}
            textAlignVertical="center"
            accessibilityLabel="Note text"
            // Font size only (as LabeledInput): text-base also sets a line
            // height, which clips g, y and p.
            className="flex-1 rounded-xl border border-brand-border bg-brand-bg/40 px-3 py-2.5 text-[16px] text-brand-text"
            style={{ minHeight: 44, maxHeight: 140 }}
          />
          <Pressable
            onPress={handleAdd}
            disabled={!canAdd}
            accessibilityRole="button"
            accessibilityLabel="Add note"
            accessibilityState={{ disabled: !canAdd }}
            className={`h-11 items-center justify-center rounded-xl bg-brand-primary px-4 active:opacity-80 ${canAdd ? "" : "opacity-40"}`}
          >
            <Text className="text-base font-bold text-white">Add</Text>
          </Pressable>
        </View>
      </View>

      {viewerUri ? (
        <PhotoViewer
          uri={viewerUri}
          visible
          onClose={() => setViewerUri(null)}
          accessibilityLabel="Note photo, full screen"
        />
      ) : null}
    </View>
  );
}
