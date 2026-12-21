import { Pressable } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";

/**
 * The square scan button beside a field (plate, VIN, Tire Model for the tire
 * scan, a tire value on the scan review), sized to the field's height.
 */
export function ScanButton({
  isLargeLayout,
  accessibilityLabel,
  testID,
  onPress,
}: {
  isLargeLayout: boolean;
  accessibilityLabel: string;
  testID: string;
  onPress(): void;
}) {
  const size = isLargeLayout ? 64 : 52;
  return (
    <Pressable
      className="ml-3 items-center justify-center rounded-xl bg-brand-primary shadow-sm"
      style={{ width: size, height: size }}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      testID={testID}
    >
      <Ionicons name="scan-outline" size={isLargeLayout ? 28 : 22} color="#FFFFFF" />
    </Pressable>
  );
}
