import { useState, useCallback, useEffect } from "react";
import {
  ActivityIndicator,
  View,
  Text,
  Pressable,
  ScrollView,
} from "react-native";
import {
  useLocalSearchParams,
  useRouter,
  useFocusEffect,
  Stack,
} from "expo-router";

import type { PhotoStatus } from "../../db/types";
import type { Photo } from "../../db";
import { getPhotoById, getWheelMetadataForSession } from "../../db/queries";
import { processPhoto, reanalyzePhoto } from "../../services/api";
import { onPhotoStatusChange } from "../../services/photoEvents";
import {
  BRAKE_RESULT_ANALYZING_LABEL,
  BRAKE_RESULT_COLORS,
  BRAKE_RESULT_REANALYZED_NOTE,
  getWheelDisplayResult,
  getMeasurementMessages,
} from "@brakewise/shared";
import { useCustomerConfig } from "../../context/CustomerConfigContext";
import { PILL_BG } from "../../constants/pillColors";
import { WHEEL_LABELS } from "../../constants/wheels";
import {
  BrakePhotoPreview,
  PhotoReviewButton,
} from "../../components/BrakePhotoReview";
import {
  BrakeInspectionResult,
  readingsFromPhoto,
} from "../../components/BrakeInspectionResult";

const STATUS_COLORS: Record<PhotoStatus, string> = {
  uploading: "text-status-uploading",
  scored: "text-status-scored",
  failed: "text-status-failed",
  unavailable: "text-status-failed",
  retake: "text-yellow-500",
  unprocessable: "text-gray-400",
};

export default function PhotoDetailScreen() {
  const router = useRouter();
  const { photoId } = useLocalSearchParams<{ photoId: string }>();
  const [photo, setPhoto] = useState<Photo | null>(null);
  const [actualMm, setActualMm] = useState<number | null>(null);
  const [isRetrying, setIsRetrying] = useState(false);
  const [reanalysisFailed, setReanalysisFailed] = useState(false);
  const [reanalysisAttempt, setReanalysisAttempt] = useState(0);
  const customerConfig = useCustomerConfig();

  const loadPhoto = useCallback(() => {
    if (!photoId) return;
    const loadedPhoto = getPhotoById(photoId);
    setPhoto(loadedPhoto ?? null);
    if (loadedPhoto) {
      const metadata = getWheelMetadataForSession(loadedPhoto.sessionId);
      const wheelMetadata = metadata.find(
        (m) => m.wheelLocation === loadedPhoto.wheelLocation
      );
      setActualMm(wheelMetadata?.brakeLiningMm ?? null);
    } else {
      setActualMm(null);
    }
  }, [photoId]);

  // Load on focus
  useFocusEffect(loadPhoto);

  // Subscribe to photo status changes
  useEffect(() => {
    const unsubscribe = onPhotoStatusChange((changedPhotoId) => {
      if (changedPhotoId === photoId) {
        loadPhoto();
        setIsRetrying(false);
      }
    });
    return unsubscribe;
  }, [photoId, loadPhoto]);

  // Photos scored before the per-pad model have no result to draw. Re-run
  // the scoring service on the original photo once (the outcome is stored),
  // then draw that, labeled as a re-analysis.
  const needsReanalysis =
    photo?.status === "scored" &&
    photo.componentCoordinates === null &&
    photo.reanalyzedAt === null;
  const reanalyzeId = needsReanalysis ? photo.id : null;
  const localUri = photo?.localUri;
  const wheelLocation = photo?.wheelLocation;
  useEffect(() => {
    if (!reanalyzeId || !localUri || !wheelLocation) return;
    let active = true;
    // Not cancelled on unmount: the stored result is reused next time
    reanalyzePhoto({ id: reanalyzeId, localUri, wheelLocation })
      .then(() => {
        if (active) loadPhoto();
      })
      .catch((error: unknown) => {
        console.warn(
          "[photo] Re-analysis failed:",
          error instanceof Error ? error.message : error,
        );
        if (active) setReanalysisFailed(true);
      });
    return () => {
      active = false;
    };
  }, [reanalyzeId, localUri, wheelLocation, reanalysisAttempt, loadPhoto]);

  // Handle case where photo is not found
  if (!photo) {
    return (
      <View className="flex-1 bg-brand-bg justify-center items-center p-4">
        <Text className="text-xl text-status-failed mb-2">Photo not found</Text>
        <Text className="text-sm text-brand-text-secondary">ID: {photoId}</Text>
      </View>
    );
  }

  const handleRetry = () => {
    if (!photoId || isRetrying) return;
    setIsRetrying(true);
    // processPhoto will emit status change event when done
    processPhoto(photoId).catch((error) => {
      console.error("[photo] Retry processing failed:", error);
      setIsRetrying(false);
    });
  };

  const handleRetryReanalysis = () => {
    setReanalysisFailed(false);
    setReanalysisAttempt((attempt) => attempt + 1);
  };

  const handleRetakePhoto = () => {
    // Use replace to go directly to capture, avoiding race condition
    // from back() + push() sequence that could cause intermittent failures
    router.replace({
      pathname: "/capture",
      params: {
        sessionId: photo.sessionId,
        wheelLocation: photo.wheelLocation,
      },
    });
  };

  const display =
    photo.status === "scored"
      ? getWheelDisplayResult({
          mm: photo.classificationMm,
          confidence: photo.confidence,
          modelScore: photo.classification,
          classificationText: photo.classificationText,
          customer: customerConfig,
        })
      : null;
  // Always the original photo (never the scoring service's annotated image).
  // Per-pad results with part locations, from capture time or a re-analysis,
  // get the result UI drawn on it; otherwise the photo shows alone.
  const resultReadings =
    photo.status === "scored" ? readingsFromPhoto(photo) : null;
  const isReanalyzing = needsReanalysis && !reanalysisFailed;
  const measurementMessages = display
    ? getMeasurementMessages({ mm: photo.classificationMm, display })
    : null;

  return (
    // Light gray surface so the result's white borders and lines stay visible
    <ScrollView
      className="flex-1"
      style={{ backgroundColor: BRAKE_RESULT_COLORS.surface }}
    >
      <Stack.Screen
        options={{
          title: photo.wheelLocation
            ? WHEEL_LABELS[photo.wheelLocation]
            : "Photo",
        }}
      />

      {/* Photo image with rounded corners */}
      <View className="p-4">
        {resultReadings ? (
          <BrakeInspectionResult
            uri={photo.localUri}
            readings={resultReadings}
            note={
              photo.reanalyzedAt !== null
                ? BRAKE_RESULT_REANALYZED_NOTE
                : undefined
            }
          />
        ) : (
          <BrakePhotoPreview uri={photo.localUri}>
            {isReanalyzing ? (
              <View
                className="absolute inset-0 items-center justify-center bg-black/40"
                accessible
                accessibilityRole="progressbar"
                accessibilityLabel={BRAKE_RESULT_ANALYZING_LABEL}
              >
                <ActivityIndicator size="large" color="#00AEEF" />
                <Text className="mt-2 text-base font-semibold text-white">
                  {BRAKE_RESULT_ANALYZING_LABEL}
                </Text>
              </View>
            ) : null}
          </BrakePhotoPreview>
        )}
        {needsReanalysis && reanalysisFailed ? (
          <View className="mt-3">
            <Text className="mb-3 text-center text-base text-brand-text">
              Couldn&apos;t analyze this photo. Check the connection and try
              again.
            </Text>
            <PhotoReviewButton
              label="Try again"
              onPress={handleRetryReanalysis}
              variant="secondary"
            />
          </View>
        ) : null}
      </View>

      {/* Photo info */}
      <View className="px-4 pb-4">
        {/* Info card */}
        <View className="bg-brand-card rounded-xl p-4 border border-brand-border shadow-sm">
          {/* Status row - show PASS/CHECK/REPLACE if scored, otherwise status */}
          <View className="flex-row items-center mb-4">
            <Text className="text-base text-brand-text-secondary mr-2">
              Result:
            </Text>
            {display ? (
              <View
                className={`px-3 py-1 rounded-lg ${PILL_BG[display.pill.color]}`}
              >
                <Text className="text-base font-bold text-white">
                  {display.pill.label}
                </Text>
              </View>
            ) : photo.status === "unprocessable" ? (
              <Text className="text-lg font-bold text-gray-400">
                Could not process
              </Text>
            ) : (
              <Text
                className={`text-lg font-bold ${STATUS_COLORS[photo.status as PhotoStatus]}`}
              >
                {photo.status.toUpperCase()}
              </Text>
            )}
          </View>

          {display?.estimatedMmText && (
            <View className="mb-4">
              <Text className="text-base text-brand-text">
                Estimated Pad Thickness: {display.estimatedMmText}
                {actualMm != null && <Text> · Actual: {actualMm} mm</Text>}
              </Text>
              {measurementMessages?.footnotes.map((note) => (
                <Text
                  key={note}
                  className="text-xs text-brand-text-secondary mt-1"
                >
                  {note}
                </Text>
              ))}
            </View>
          )}
          {measurementMessages && !measurementMessages.hasMeasurement && (
            <Text className="text-sm text-brand-text-secondary mb-4">
              {measurementMessages.unavailableMessage.join(" ")}
            </Text>
          )}

          {/* Captured time */}
          <View className="flex-row items-center">
            <Text className="text-base text-brand-text-secondary mr-2">
              Captured:
            </Text>
            <Text className="text-base text-brand-text">
              {new Date(photo.createdAt).toLocaleString()}
            </Text>
          </View>

          {/* Reason section (shown when reason exists) */}
          {photo.reason && (
            <View className="mt-4 pt-4 border-t border-brand-border">
              <Text className="text-base text-brand-text">{photo.reason}</Text>
            </View>
          )}

          {/* Error section (only if failed) */}
          {photo.status === "failed" && (
            <View className="mt-4 pt-4 border-t border-brand-border">
              <View className="flex-row items-start mb-4">
                <Text className="text-base text-status-failed mr-2">
                  Error:
                </Text>
                <Text className="text-base text-brand-text flex-1">
                  {photo.error}
                </Text>
              </View>

              <Pressable
                className={`py-4 rounded-xl items-center ${isRetrying ? "bg-brand-primary/50" : "bg-brand-primary"}`}
                onPress={handleRetry}
                disabled={isRetrying}
              >
                <Text className="text-white text-base font-bold">
                  {isRetrying ? "Retrying..." : "Retry Upload"}
                </Text>
              </Pressable>
            </View>
          )}

          {/* Unavailable section (HTTP errors) */}
          {photo.status === "unavailable" && (
            <View className="mt-4 pt-4 border-t border-brand-border">
              <Text className="text-base text-brand-text mb-4">
                AI service unavailable. Please Retry Upload in a few minutes and
                contact us if problem persists.
              </Text>

              <Pressable
                className={`py-4 rounded-xl items-center ${isRetrying ? "bg-brand-primary/50" : "bg-brand-primary"}`}
                onPress={handleRetry}
                disabled={isRetrying}
              >
                <Text className="text-white text-base font-bold">
                  {isRetrying ? "Retrying..." : "Retry Upload"}
                </Text>
              </Pressable>
            </View>
          )}

          {/* Retake section (AI inconclusive) */}
          {photo.status === "retake" && (
            <View className="mt-4 pt-4 border-t border-brand-border">
              <Text className="text-base text-brand-text mb-4">
                Our AI was unable to determine brake quality. Please Retake
                Photo and try again.
              </Text>

              <PhotoReviewButton
                label="Retake Photo"
                onPress={handleRetakePhoto}
                variant="warning"
              />
            </View>
          )}

          {/* Unprocessable section (AI failed after max retakes) */}
          {photo.status === "unprocessable" && (
            <View className="mt-4 pt-4 border-t border-brand-border">
              <Text className="text-base text-brand-text mb-4">
                Our AI was unable to process this photo after multiple attempts.
                Please retake for a new result, or proceed with the inspection.
              </Text>

              <PhotoReviewButton
                label="Retake Photo"
                onPress={handleRetakePhoto}
              />
            </View>
          )}

          {/* Uploading indicator */}
          {photo.status === "uploading" && (
            <View className="mt-4 pt-4 border-t border-brand-border">
              <Text className="text-base text-status-uploading">
                Upload in progress...
              </Text>
            </View>
          )}
        </View>

        {/* Retake Photo button (not shown for retake/unprocessable since it's already shown above) */}
        {photo.status !== "retake" && photo.status !== "unprocessable" && (
          <PhotoReviewButton
            label="Retake Photo"
            onPress={handleRetakePhoto}
            className="mt-4"
          />
        )}
      </View>
    </ScrollView>
  );
}
