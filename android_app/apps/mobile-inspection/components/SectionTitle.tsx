import type { ReactNode } from "react";
import { Pressable, Text } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";

// Shared by both titles so a collapsible section lines up with the others.
const titleSpacing = (isLargeLayout: boolean) =>
  isLargeLayout ? "mb-3 mt-8" : "mb-2 mt-6";
const titleText = (isLargeLayout: boolean) =>
  `${isLargeLayout ? "text-2xl" : "text-xl"} font-bold text-brand-text`;

/** Heading above a group of white cards on the `brand-bg` surface. */
export function SectionTitle({
  children,
  isLargeLayout,
}: {
  children: string;
  isLargeLayout: boolean;
}) {
  return (
    <Text
      className={`${titleSpacing(isLargeLayout)} ${titleText(isLargeLayout)} px-1`}
    >
      {children}
    </Text>
  );
}

/**
 * A section heading that shows or hides its section when tapped: the title,
 * an optional icon right after it, and a chevron at the right edge.
 */
export function CollapsibleSectionTitle({
  children,
  icon,
  isExpanded,
  onToggle,
  isLargeLayout,
}: {
  children: string;
  icon?: ReactNode;
  isExpanded: boolean;
  onToggle: () => void;
  isLargeLayout: boolean;
}) {
  return (
    <Pressable
      className={`${titleSpacing(isLargeLayout)} flex-row items-center gap-2 px-1 active:opacity-60`}
      onPress={onToggle}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel={children}
      accessibilityState={{ expanded: isExpanded }}
    >
      <Text className={titleText(isLargeLayout)}>{children}</Text>
      {icon}
      <Ionicons
        style={{ marginLeft: "auto" }}
        name={isExpanded ? "chevron-up" : "chevron-down"}
        size={isLargeLayout ? 24 : 20}
        color="#64748B"
      />
    </Pressable>
  );
}
