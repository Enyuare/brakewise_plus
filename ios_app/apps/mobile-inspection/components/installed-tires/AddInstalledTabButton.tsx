import { Pressable, Text } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";

/**
 * The way into installed tires: a quiet button beside the Brakes / Tires tabs (no
 * border or fill, like "Report an issue") that adds the Installed tab. Where
 * the tabs are narrow it shows only its icon.
 */
export function AddInstalledTabButton({
  onPress,
  showLabel,
  isLargeLayout,
}: {
  onPress(): void;
  showLabel: boolean;
  isLargeLayout: boolean;
}) {
  return (
    <Pressable
      className="min-h-10 flex-row items-center gap-1 px-1 active:opacity-60"
      onPress={onPress}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityLabel="Add installed tires tab"
    >
      <Ionicons
        name="add"
        size={isLargeLayout ? 22 : 20}
        color="#64748B"
      />
      {showLabel ? (
        <Text
          className={`${isLargeLayout ? "text-base" : "text-sm"} font-semibold text-brand-text-secondary`}
          numberOfLines={1}
        >
          Installed
        </Text>
      ) : null}
    </Pressable>
  );
}
