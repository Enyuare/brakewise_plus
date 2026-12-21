import { Pressable, Text } from "react-native";

import { FieldCard } from "./LabeledInput";

/**
 * A field in the app's one input style whose value is picked rather than
 * typed: tapping it calls `onPress`, which opens the picker.
 */
export function PickerField({
  label,
  value,
  placeholder,
  onPress,
  accessibilityLabel,
  isLargeLayout = false,
  className = "",
}: {
  label: string;
  /** Formatted value; empty shows the placeholder. */
  value: string;
  placeholder: string;
  onPress(): void;
  accessibilityLabel?: string;
  isLargeLayout?: boolean;
  className?: string;
}) {
  return (
    <Pressable
      className={`${className} active:opacity-70`}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityValue={{ text: value || "Not set" }}
    >
      <FieldCard label={label} isLargeLayout={isLargeLayout}>
        <Text
          className={`${isLargeLayout ? "text-lg" : "text-base"} font-bold ${
            value ? "text-brand-text" : "text-brand-text-tertiary"
          }`}
          numberOfLines={1}
        >
          {value || placeholder}
        </Text>
      </FieldCard>
    </Pressable>
  );
}
