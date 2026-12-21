import { Pressable, Text } from "react-native";

/** A quiet text button, e.g. "Remove installed tires". */
export function InstalledTiresLink({
  label,
  accessibilityLabel,
  onPress,
  isLargeLayout,
}: {
  label: string;
  accessibilityLabel?: string;
  onPress(): void;
  isLargeLayout: boolean;
}) {
  return (
    <Pressable
      className="mt-2 min-h-10 flex-row items-center self-start px-1 active:opacity-60"
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
    >
      <Text
        className={`${isLargeLayout ? "text-base" : "text-sm"} font-semibold text-brand-primary-dark`}
      >
        {label}
      </Text>
    </Pressable>
  );
}
