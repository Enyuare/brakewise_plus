import { ActivityIndicator, Pressable, Text, View } from "react-native";

import { BRAKEWISE_PLUS_REQUIRED_MESSAGE } from "../../constants/camera";

export type CaptureScreenState =
  | { status: "loading" }
  | { status: "permission_required" }
  | { status: "no_camera" }
  | { status: "tool_required" }
  | { status: "starting_preview" }
  | { status: "ready"; laserRetakeReason?: string }
  | { status: "capturing" }
  | { status: "error"; message: string };

interface CaptureStatusViewProps {
  state: CaptureScreenState;
  providerName: string;
  isExternalCamera: boolean;
  onRequestPermission(): void;
  onRetry(): void;
  onCancel(): void;
}

export function CaptureStatusView({
  state,
  providerName,
  isExternalCamera,
  onRequestPermission,
  onRetry,
  onCancel,
}: CaptureStatusViewProps) {
  if (state.status === "loading") {
    return (
      <View className="flex-1 items-center justify-center">
        <ActivityIndicator size="large" color="#00AEEF" />
        <Text className="mt-4 text-brand-light">
          Initializing {providerName}...
        </Text>
      </View>
    );
  }

  if (state.status === "no_camera" || state.status === "tool_required") {
    const toolRequired = state.status === "tool_required";
    return (
      <View className="flex-1 items-center justify-center p-8">
        <Text className="mb-4 text-center text-2xl text-brand-light">
          {toolRequired ? "BrakeWise Plus Tool Needed" : "Camera Not Available"}
        </Text>
        <Text className="mb-8 text-center text-brand-light-secondary">
          {toolRequired
            ? BRAKEWISE_PLUS_REQUIRED_MESSAGE
            : isExternalCamera
              ? "Please connect an external USB camera to continue."
              : "No camera device was found on this device."}
        </Text>
        <Pressable
          onPress={onRetry}
          className="mb-4 rounded-lg bg-brand-primary px-6 py-3"
        >
          <Text className="font-semibold text-white">Retry</Text>
        </Pressable>
        <Pressable onPress={onCancel} className="px-6 py-3">
          <Text className="text-brand-light-secondary">Cancel</Text>
        </Pressable>
      </View>
    );
  }

  if (state.status === "permission_required") {
    return (
      <View className="flex-1 items-center justify-center p-8">
        <Text className="mb-4 text-center text-2xl text-brand-light">
          Camera Permission Required
        </Text>
        <Text className="mb-8 text-center text-brand-light-secondary">
          Allow camera access to capture brake inspection photos.
        </Text>
        <Pressable
          onPress={onRequestPermission}
          className="rounded-lg bg-brand-primary px-6 py-3"
        >
          <Text className="font-semibold text-white">Continue</Text>
        </Pressable>
      </View>
    );
  }

  if (state.status === "error") {
    return (
      <View className="flex-1 items-center justify-center p-8">
        <Text className="mb-4 text-center text-2xl text-brand-error">
          Error
        </Text>
        <Text className="mb-8 text-center text-brand-light-secondary">
          {state.message}
        </Text>
        <Pressable
          onPress={onRetry}
          className="mb-4 rounded-lg bg-brand-primary px-6 py-3"
        >
          <Text className="font-semibold text-white">Retry</Text>
        </Pressable>
        <Pressable onPress={onCancel} className="px-6 py-3">
          <Text className="text-brand-light-secondary">Cancel</Text>
        </Pressable>
      </View>
    );
  }

  return null;
}
