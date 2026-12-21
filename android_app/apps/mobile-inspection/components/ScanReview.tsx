/**
 * The review screen every scan shows before its read is used: the picture
 * the read came from, then each value in a field the tech can correct, then
 * Use and Retake. A value the server only guessed is marked "Check", and a
 * value read from part of the picture shows that part beside it, and where
 * that is on the tire: a small clock dial with a dot at that hour, as the
 * tech faces the tire.
 *
 * Plate: the cropped photo (tap a wrong character to read it again) and the
 * plate. Tire: brand, model, size, load/speed and DOT date, each with where
 * on the unrolled sidewall it was read, and a scan button beside it to read
 * just that value from a close-up. Brand, model and size suggest values as
 * the tech types, from the lists the scan matches against; the size gets
 * its "/" and "R" as it's typed.
 */

import { useRef, useState } from "react";
import {
  Image,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputProps,
} from "react-native";

import { FloatingLayerScrollView, FloatUnder } from "./FloatingLayer";
import { ScanButton } from "./ScanButton";
import { SuggestionList, suggestionsFor } from "./SuggestionList";

export interface ReviewSuggestion {
  id: number;
  name: string;
  /** A grey line under the name (a model's brand). */
  detail?: string;
}

export interface ReviewField {
  key: string;
  label: string;
  value: string;
  /** False marks the value as a best guess to check. */
  confirmed: boolean;
  /** Where the value was read (a data: URI), if known. */
  image?: string | null;
  /** Where that is on the tire, 1-12 on a clock face as you face it. */
  clock?: number | null;
  placeholder?: string;
  autoCapitalize?: TextInputProps["autoCapitalize"];
  keyboardType?: TextInputProps["keyboardType"];
  maxLength?: number;
  /** Shown under the field while its value isn't usable. */
  error?: string | null;
  /** Read just this value again, from a close-up (a scan button beside it). */
  onScan?(): void;
  /** What's typed, as the field shows it (a size's "/" and "R" put in). */
  format?(typed: string): string;
  /** Values to suggest for what's typed (2+ characters). */
  search?(query: string): ReviewSuggestion[];
  /** After a suggestion is picked; its name is already in the field. */
  onPickSuggestion?(item: ReviewSuggestion): void;
}

interface ScanReviewProps {
  /** The picture the read came from. */
  photo?: {
    uri: string;
    /** Called with where it was tapped, 0 (left edge) to 1 (right edge). */
    tapLabel?: string;
    testID?: string;
  } | null;
  /** Called with where the photo was tapped, 0 (left edge) to 1 (right edge). */
  onPhotoTap?(x: number): void;
  hint?: string;
  fields: ReviewField[];
  onChange(key: string, value: string): void;
  useLabel: string;
  canUse: boolean;
  onUse(): void;
  onRetake(): void;
}

// The photo's shape until it loads (a plate guide crop: 2:1 plus 10% above and below).
const DEFAULT_ASPECT = 2 / 1.2;

/** An image drawn at its own shape once it loads. */
function ReviewImage({ uri, testID }: { uri: string; testID?: string }) {
  const [aspect, setAspect] = useState(DEFAULT_ASPECT);
  return (
    <Image
      source={{ uri }}
      style={[styles.image, { aspectRatio: aspect }]}
      onLoad={(event) => {
        const { width, height } = event.nativeEvent.source;
        if (width && height) setAspect(width / height);
      }}
      testID={testID}
    />
  );
}

// The clock dial: a ring with a dot at the hour (12 at the top).
const DIAL_SIZE = 18;
const DIAL_BORDER = 2;
const DIAL_DOT = 6;

function ClockDial({ hour }: { hour: number }) {
  const inner = DIAL_SIZE - 2 * DIAL_BORDER;
  const reach = (inner - DIAL_DOT) / 2;
  const angle = ((hour % 12) * Math.PI) / 6;
  return (
    <View
      className="rounded-full border-brand-light-secondary"
      style={{ width: DIAL_SIZE, height: DIAL_SIZE, borderWidth: DIAL_BORDER }}
      accessible
      accessibilityRole="image"
      accessibilityLabel={`At ${hour} o'clock on the tire`}
    >
      <View
        className="absolute rounded-full bg-brand-primary"
        style={{
          width: DIAL_DOT,
          height: DIAL_DOT,
          left: inner / 2 + reach * Math.sin(angle) - DIAL_DOT / 2,
          top: inner / 2 - reach * Math.cos(angle) - DIAL_DOT / 2,
        }}
      />
    </View>
  );
}

export function ScanReview({
  photo,
  onPhotoTap,
  hint,
  fields,
  onChange,
  useLabel,
  canUse,
  onUse,
  onRetake,
}: ScanReviewProps) {
  const [photoWidth, setPhotoWidth] = useState(0);
  // The field being typed in, while its suggestions may show, and its view:
  // its list floats under it, over the fields below.
  const [suggestingKey, setSuggestingKey] = useState<string | null>(null);
  const suggestingFieldRef = useRef<View>(null);
  // One field (a plate, a date code) is the whole point of the screen: big.
  const single = fields.length === 1;

  return (
    <FloatingLayerScrollView
      className="absolute inset-0 bg-brand-dark"
      contentContainerClassName="items-center justify-center p-6"
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      // iOS: lets the last fields and Use scroll above the keyboard.
      automaticallyAdjustKeyboardInsets
    >
      {/* The width cap keeps the photo short enough on iPad. */}
      <View className="w-full max-w-[480px] items-center">
        {photo ? (
          <Pressable
            onPress={(event) => {
              if (!onPhotoTap || !photoWidth) return;
              onPhotoTap(Math.min(Math.max(event.nativeEvent.locationX / photoWidth, 0), 1));
            }}
            onLayout={(event) => setPhotoWidth(event.nativeEvent.layout.width)}
            disabled={!onPhotoTap}
            className="w-full"
            accessibilityRole={onPhotoTap ? "button" : "image"}
            accessibilityLabel={photo.tapLabel}
            testID={photo.testID}
          >
            <ReviewImage uri={photo.uri} />
          </Pressable>
        ) : null}
        {hint ? (
          <Text className="mt-4 px-4 text-center text-brand-light-secondary">{hint}</Text>
        ) : null}

        {fields.map((field) => {
          const query = field.value.trim();
          const suggestions =
            field.search && suggestingKey === field.key && query.length >= 2
              ? suggestionsFor(field.search, query)
              : [];
          return (
            <View
              key={field.key}
              className={single ? "mt-1 w-full" : "mt-4 w-full"}
              ref={field.key === suggestingKey ? suggestingFieldRef : undefined}
            >
              {single && (field.confirmed || !field.value) ? null : (
                <View className={single ? "mb-1 flex-row items-center justify-center" : "mb-1 flex-row items-center"}>
                  {single ? null : <Text className="font-semibold text-brand-light">{field.label}</Text>}
                  {field.clock ? (
                    <View className="ml-2" testID={`scan-review-clock-${field.key}`}>
                      <ClockDial hour={field.clock} />
                    </View>
                  ) : null}
                  {field.value && !field.confirmed ? (
                    <Text
                      className="ml-2 rounded bg-badge-partial-bg px-2 text-xs font-semibold text-badge-partial-text"
                      testID={`scan-review-check-${field.key}`}
                    >
                      Check
                    </Text>
                  ) : null}
                </View>
              )}
              {field.image ? (
                <View className="mb-1">
                  <ReviewImage uri={field.image} testID={`scan-review-image-${field.key}`} />
                </View>
              ) : null}
              <View className="flex-row items-center">
                <TextInput
                  value={field.value}
                  onChangeText={(text) => {
                    onChange(field.key, field.format ? field.format(text) : text);
                    setSuggestingKey(field.key);
                  }}
                  onFocus={() => setSuggestingKey(field.key)}
                  // Tapping a suggestion doesn't blur the field first
                  // (keyboardShouldPersistTaps="handled").
                  onBlur={() => setSuggestingKey((key) => (key === field.key ? null : key))}
                  onSubmitEditing={single ? onUse : undefined}
                  placeholder={field.placeholder ?? field.label}
                  placeholderTextColor="#6E6E6E"
                  autoCapitalize={field.autoCapitalize ?? "characters"}
                  autoCorrect={false}
                  keyboardType={field.keyboardType}
                  maxLength={field.maxLength}
                  returnKeyType="done"
                  // Font size only (as LabeledInput): text-4xl/text-lg also
                  // set a line height, which clips g, y and p.
                  className={
                    single
                      ? "flex-1 rounded-lg border-2 border-brand-border-dark py-2 text-center text-[36px] font-bold tracking-widest text-white"
                      : "flex-1 rounded-lg border-2 border-brand-border-dark px-3 py-2 text-[18px] text-white"
                  }
                  accessibilityLabel={`${field.label} read from the photo`}
                  testID={`scan-review-${field.key}`}
                />
                {field.onScan ? (
                  <ScanButton
                    isLargeLayout={false}
                    accessibilityLabel={`Scan ${field.label} up close`}
                    testID={`scan-review-scan-${field.key}`}
                    onPress={field.onScan}
                  />
                ) : null}
              </View>
              {suggestions.length > 0 ? (
                <FloatUnder anchorRef={suggestingFieldRef}>
                  <SuggestionList
                    label={field.label}
                    items={suggestions}
                    isLargeLayout={false}
                    tone="dark"
                    secondaryText={(item) => item.detail}
                    onSelect={(item) => {
                      onChange(field.key, item.name);
                      field.onPickSuggestion?.(item);
                      setSuggestingKey(null);
                    }}
                  />
                </FloatUnder>
              ) : null}
              {field.error ? (
                <Text className="mt-1 text-status-failed">{field.error}</Text>
              ) : null}
            </View>
          );
        })}

        <View className="mt-5 w-full">
          <Pressable
            onPress={onUse}
            disabled={!canUse}
            className={`mb-3 items-center rounded-lg px-6 py-3 ${
              canUse ? "bg-brand-primary" : "bg-brand-dark-tertiary"
            }`}
            accessibilityRole="button"
            accessibilityState={{ disabled: !canUse }}
            testID="scan-review-use"
          >
            <Text className="font-semibold text-white">{useLabel}</Text>
          </Pressable>
          <Pressable onPress={onRetake} className="items-center px-6 py-3" accessibilityRole="button">
            <Text className="font-semibold text-brand-light">Retake</Text>
          </Pressable>
        </View>
      </View>
    </FloatingLayerScrollView>
  );
}

const styles = StyleSheet.create({
  content: {
    flexGrow: 1,
  },
  image: {
    width: "100%",
    borderRadius: 12,
  },
});
