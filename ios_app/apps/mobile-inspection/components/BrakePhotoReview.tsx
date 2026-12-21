import type { ReactNode } from "react";
import { Image } from "expo-image";
import { Pressable, Text, View } from "react-native";

type PhotoReviewButtonVariant = "primary" | "secondary" | "warning";

const BUTTON_STYLES: Record<
  PhotoReviewButtonVariant,
  { container: string; text: string }
> = {
  primary: { container: "bg-brand-primary", text: "text-white" },
  secondary: {
    container: "border border-brand-primary bg-white",
    text: "text-brand-primary-dark",
  },
  warning: { container: "bg-yellow-500", text: "text-white" },
};

interface BrakePhotoPreviewProps {
  uri: string;
  accessibilityLabel?: string;
  children?: ReactNode; // drawn over the photo, e.g. a loading indicator
}

export function BrakePhotoPreview({
  uri,
  accessibilityLabel = "Brake inspection photo",
  children,
}: BrakePhotoPreviewProps) {
  return (
    <View className="overflow-hidden rounded-2xl bg-brand-card shadow-sm">
      <Image
        source={{ uri }}
        style={{ width: "100%", height: 256 }}
        contentFit="contain"
        accessibilityLabel={accessibilityLabel}
      />
      {children}
    </View>
  );
}

interface PhotoReviewButtonProps {
  label: string;
  onPress: () => void;
  variant?: PhotoReviewButtonVariant;
  className?: string;
}

export function PhotoReviewButton({
  label,
  onPress,
  variant = "primary",
  className = "",
}: PhotoReviewButtonProps) {
  const styles = BUTTON_STYLES[variant];

  return (
    <Pressable
      className={`items-center rounded-xl py-4 active:opacity-80 ${styles.container} ${className}`}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <Text className={`text-base font-bold ${styles.text}`}>{label}</Text>
    </Pressable>
  );
}
