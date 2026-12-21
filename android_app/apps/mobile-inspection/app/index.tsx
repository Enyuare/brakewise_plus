import { useState, useCallback } from "react";
import {
  Image,
  View,
  Text,
  FlatList,
  Pressable,
  TextInput,
  useWindowDimensions,
} from "react-native";
import { Link, useFocusEffect, Stack } from "expo-router";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Ionicons from "@expo/vector-icons/Ionicons";
import { BRAKE_RESULT_COLORS } from "@brakewise/shared";

import { SessionListItem } from "../components/SessionListItem";
import {
  getAllSessions,
  softDeleteSession,
  getPhotoCountBySessionId,
} from "../db/queries";
import { matchesLicensePlate } from "../utils/licensePlate";
import { getLayoutSize } from "../constants/layout";
import type { Session } from "../db";

interface SessionWithPhotoCount extends Session {
  photoCount: number;
}

function HomeHeader() {
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const layoutSize = getLayoutSize(windowHeight);
  const contentHeight = layoutSize === "large" ? 96 : 64;
  const logoSize =
    layoutSize === "large"
      ? { width: 255, height: 69 }
      : { width: 170, height: 46 };
  const buttonHeight = layoutSize === "large" ? 56 : 40;
  const newButtonClassName =
    layoutSize === "large"
      ? "items-center justify-center px-6 rounded-xl"
      : "items-center justify-center px-4 rounded-lg";
  const newButtonTextClassName =
    layoutSize === "large" ? "text-xl" : "text-base";

  return (
    <View
      className="bg-brand-header border-b border-brand-border-dark"
      style={{ paddingTop: insets.top, height: insets.top + contentHeight }}
    >
      <View className="flex-1 flex-row items-center justify-between px-4">
        <Image
          source={require("../assets/images/brakewise-banner.png")}
          style={logoSize}
          resizeMode="contain"
        />
        <View className="flex-row items-center gap-2">
          <Link href="/about-privacy" asChild>
            <Pressable
              className={`items-center justify-center border border-white/40 active:opacity-80 ${
                layoutSize === "large" ? "rounded-xl" : "rounded-lg"
              }`}
              style={{ width: buttonHeight, height: buttonHeight }}
              accessibilityRole="button"
              accessibilityLabel="About and privacy"
            >
              <Ionicons
                name="information"
                size={layoutSize === "large" ? 30 : 22}
                color="#FFFFFF"
              />
            </Pressable>
          </Link>
          <Link href="/create-session" asChild>
            <Pressable
              className={`bg-brand-primary active:opacity-80 ${newButtonClassName}`}
              style={{ height: buttonHeight }}
              accessibilityRole="button"
              accessibilityLabel="New inspection"
            >
              <Text className={`text-white font-bold ${newButtonTextClassName}`}>
                + New
              </Text>
            </Pressable>
          </Link>
        </View>
      </View>
    </View>
  );
}

export default function SessionsListScreen() {
  const [sessions, setSessions] = useState<SessionWithPhotoCount[]>([]);
  const [searchQuery, setSearchQuery] = useState("");

  const loadSessions = useCallback(() => {
    const loadedSessions = getAllSessions();
    const sessionsWithCounts = loadedSessions.map((session) => ({
      ...session,
      photoCount: getPhotoCountBySessionId(session.id),
    }));
    setSessions(sessionsWithCounts);
  }, []);

  useFocusEffect(loadSessions);

  const handleDeleteSession = (id: string) => {
    softDeleteSession(id);
    loadSessions();
  };

  const filteredSessions = sessions.filter((session) => {
    if (!searchQuery.trim()) return true;
    const query = searchQuery.trim().toLowerCase();
    if (session.licensePlate && matchesLicensePlate(session.licensePlate, searchQuery)) return true;
    if (session.identifier && session.identifier.toLowerCase().includes(query)) return true;
    if (session.vin && session.vin.toLowerCase().includes(query)) return true;
    if (session.make && session.make.toLowerCase().includes(query)) return true;
    if (session.model && session.model.toLowerCase().includes(query)) return true;
    if (session.mileage != null && String(session.mileage).includes(query)) return true;
    return false;
  });

  return (
    <GestureHandlerRootView
      style={{ flex: 1, backgroundColor: BRAKE_RESULT_COLORS.surface }}
    >
      <Stack.Screen
        options={{
          header: () => <HomeHeader />,
        }}
      />

      {/* Content area - light background */}
      <View className="flex-1 p-4">
        {/* Search bar */}
        {sessions.length > 0 && (
          <View className="mb-4">
            {/* Font size only (as LabeledInput): text-base also sets a line
                height, which clips g, y and p. */}
            <TextInput
              className="bg-brand-card border border-brand-border rounded-xl px-4 py-3 text-[16px] text-brand-text shadow-sm"
              value={searchQuery}
              onChangeText={setSearchQuery}
              placeholder="Search..."
              placeholderTextColor="#94A3B8"
              autoCapitalize="characters"
              autoCorrect={false}
            />
          </View>
        )}

        <FlatList
          data={filteredSessions}
          keyExtractor={(item) => item.id}
          renderItem={({ item }) => (
            <SessionListItem
              id={item.id}
              licensePlate={item.licensePlate}
              identifier={item.identifier}
              vin={item.vin}
              make={item.make}
              model={item.model}
              year={item.year}
              createdAt={item.createdAt}
              photoCount={item.photoCount}
              onDelete={handleDeleteSession}
            />
          )}
          ListEmptyComponent={
            <View className="items-center py-12">
              {searchQuery.trim() ? (
                <>
                  <Text className="text-lg text-brand-text mb-2">
                    No matches found
                  </Text>
                  <Text className="text-sm text-brand-text-secondary">
                    Try a different search term
                  </Text>
                </>
              ) : (
                <>
                  <Text className="text-lg text-brand-text mb-2">
                    No cars yet...
                  </Text>
                  <Text className="text-sm text-brand-text-secondary">
                    Tap the button above to get started!
                  </Text>
                </>
              )}
            </View>
          }
        />
      </View>
    </GestureHandlerRootView>
  );
}
