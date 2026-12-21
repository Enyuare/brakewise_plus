import { useRef } from "react";
import { View, Text, Pressable, Alert } from "react-native";
import { Link } from "expo-router";
import Swipeable from "react-native-gesture-handler/Swipeable";
import { UNKNOWN_LICENSE_PLATE } from "../utils/licensePlate";
import { formatVehicleDescription } from "../utils/vehicleYear";

export interface SessionListItemProps {
  id: string;
  licensePlate: string | null;
  identifier?: string | null;
  vin?: string | null;
  make?: string | null;
  model?: string | null;
  year?: number | null;
  createdAt: number;
  photoCount?: number;
  onDelete?: (id: string) => void;
}

function getCountBadgeStyle(count: number): { bg: string; text: string } {
  if (count === 0) {
    return { bg: "bg-badge-empty-bg", text: "text-badge-empty-text" };
  }
  if (count < 4) {
    return { bg: "bg-badge-partial-bg", text: "text-badge-partial-text" };
  }
  return { bg: "bg-badge-complete-bg", text: "text-badge-complete-text" };
}

export function SessionListItem({
  id,
  licensePlate,
  identifier,
  vin,
  make,
  model,
  year,
  createdAt,
  photoCount,
  onDelete,
}: SessionListItemProps) {
  const swipeableRef = useRef<Swipeable>(null);
  const date = new Date(createdAt).toLocaleDateString();
  const time = new Date(createdAt).toLocaleTimeString();

  const realLicensePlate =
    licensePlate?.toUpperCase() === UNKNOWN_LICENSE_PLATE ? null : licensePlate;
  const displayName = identifier || realLicensePlate || vin || "No ID";
  const vehicleName = formatVehicleDescription({ year, make, model });
  const secondaryDetails = [
    identifier ? realLicensePlate : null,
    vehicleName,
  ]
    .filter(Boolean)
    .join(" - ");

  const handleDelete = () => {
    Alert.alert("Delete Inspection", `Delete inspection for ${displayName}?`, [
      {
        text: "Cancel",
        style: "cancel",
        onPress: () => swipeableRef.current?.close(),
      },
      {
        text: "Delete",
        style: "destructive",
        onPress: () => onDelete?.(id),
      },
    ]);
  };

  const renderRightActions = () => {
    if (!onDelete) return null;
    return (
      <Pressable
        className="bg-red-600 justify-center px-6 rounded-r-xl mb-3"
        onPress={handleDelete}
      >
        <Text className="text-white font-bold">Delete</Text>
      </Pressable>
    );
  };

  const badgeStyle =
    photoCount !== undefined ? getCountBadgeStyle(photoCount) : null;

  return (
    <Swipeable
      ref={swipeableRef}
      renderRightActions={renderRightActions}
      overshootRight={false}
    >
      <Link href={`/session/${id}`} asChild>
        <Pressable className="bg-brand-card border border-brand-border rounded-xl p-4 mb-3 flex-row items-center min-h-[72px] shadow-sm">
          <View className="flex-1">
            <Text className="text-lg font-bold text-brand-text mb-1">
              {displayName}
            </Text>
            {secondaryDetails ? (
              <Text className="text-sm text-brand-text-secondary">
                {secondaryDetails}
              </Text>
            ) : null}
            <Text className="text-sm text-brand-text-secondary">
              {date} {time}
            </Text>
          </View>
          {badgeStyle && (
            <View
              className={`w-10 h-10 rounded-full items-center justify-center ${badgeStyle.bg}`}
            >
              <Text className={`text-sm font-bold ${badgeStyle.text}`}>
                {photoCount}
              </Text>
            </View>
          )}
        </Pressable>
      </Link>
    </Swipeable>
  );
}
