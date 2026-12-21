import { useCallback, useState } from "react";
import { ScrollView, Text, View } from "react-native";
import {
  Stack,
  useFocusEffect,
  useLocalSearchParams,
  useRouter,
} from "expo-router";

import { BrakePhotoPreview, PhotoReviewButton } from "../components/BrakePhotoReview";
import type { Photo } from "../db";
import { getPhotoById } from "../db/queries";
import { WHEEL_LABELS } from "../constants/wheels";

export default function CaptureCompleteScreen() {
  const router = useRouter();
  const { photoId } = useLocalSearchParams<{ photoId: string }>();
  const [photo, setPhoto] = useState<Photo | null>(null);

  useFocusEffect(
    useCallback(() => {
      setPhoto(photoId ? (getPhotoById(photoId) ?? null) : null);
    }, [photoId]),
  );

  if (!photo) {
    return (
      <View className="flex-1 items-center justify-center bg-brand-bg p-4">
        <Stack.Screen options={{ title: "Photo Captured" }} />
        <Text className="mb-2 text-xl text-status-failed">
          Photo not found
        </Text>
        <Text className="text-sm text-brand-text-secondary">ID: {photoId}</Text>
      </View>
    );
  }

  const handleRetakePhoto = () => {
    router.replace({
      pathname: "/capture",
      params: {
        sessionId: photo.sessionId,
        wheelLocation: photo.wheelLocation,
      },
    });
  };

  const handleMeasureTreads = () => {
    router.replace({
      pathname: "/tread-depth",
      params: {
        sessionId: photo.sessionId,
        wheelLocation: photo.wheelLocation,
      },
    });
  };

  return (
    <ScrollView
      className="flex-1 bg-brand-bg"
      contentContainerStyle={{ flexGrow: 1 }}
    >
      <Stack.Screen
        options={{
          title: WHEEL_LABELS[photo.wheelLocation] ?? "Photo Captured",
        }}
      />

      <View className="flex-1 p-4">
        <BrakePhotoPreview
          uri={photo.localUri}
          accessibilityLabel="Newly captured brake photo"
        />

        <View className="mt-4">
          <PhotoReviewButton
            label="Retake Photo"
            onPress={handleRetakePhoto}
            variant="secondary"
          />
          <PhotoReviewButton
            label="Measure Treads"
            onPress={handleMeasureTreads}
            className="mt-3"
          />
        </View>
      </View>
    </ScrollView>
  );
}
