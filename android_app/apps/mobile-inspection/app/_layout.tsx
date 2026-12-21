import { useEffect, useState } from "react";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import * as BackgroundTask from "expo-background-task";
import * as TaskManager from "expo-task-manager";
import {
  BRAKE_RESULT_COLORS,
  SERVICE_SHOP_DEFAULT,
  type CustomerConfig,
} from "@brakewise/shared";
import { initializeDatabase } from "../db";
import { releaseOrphanedUploads } from "../db/queries";
import { retryDeferredSyncs, syncAllDirty } from "../services/sync";
import { onPhotoStatusChange } from "../services/photoEvents";
import { cleanUpAbandonedNoteDrafts } from "../services/notes";
import { deleteLegacyProcessedImages } from "../services/capturedPhoto";
import { getCustomerConfig } from "../services/appConfig";
import { CustomerConfigContext } from "../context/CustomerConfigContext";
import "../global.css";

const SYNC_TASK_NAME = "background-session-sync";

TaskManager.defineTask(SYNC_TASK_NAME, async () => {
  try {
    await syncAllDirty();
    return BackgroundTask.BackgroundTaskResult.Success;
  } catch (error) {
    console.error("[sync] Background task failed:", error);
    return BackgroundTask.BackgroundTaskResult.Failed;
  }
});

export default function RootLayout() {
  const [customerConfig, setCustomerConfig] = useState<CustomerConfig>(
    SERVICE_SHOP_DEFAULT
  );

  useEffect(() => {
    const { droppedProcessedUri } = initializeDatabase();

    // Nothing is processing after a restart — free any photo stuck "uploading"
    // so it can't hold its session back from syncing.
    releaseOrphanedUploads();
    cleanUpAbandonedNoteDrafts();
    if (droppedProcessedUri) deleteLegacyProcessedImages();

    if (__DEV__) {
      // Dev builds skip background sync: when an overdue sync job runs at
      // cold start it creates the React context before expo-dev-launcher
      // starts, and the dev launcher crashes ("App react context shouldn't
      // be created before"), on every launch while the job stays pending.
      // Drop a registration left by an earlier dev build; startup and
      // foreground syncs still run.
      TaskManager.isTaskRegisteredAsync(SYNC_TASK_NAME)
        .then((registered) =>
          registered
            ? BackgroundTask.unregisterTaskAsync(SYNC_TASK_NAME)
            : undefined
        )
        .catch((error) => {
          console.warn("[sync] Background task unregistration failed:", error);
        });
    } else {
      // Register background sync task
      BackgroundTask.registerTaskAsync(SYNC_TASK_NAME, {
        minimumInterval: 15, // minutes (minimum allowed)
      }).catch((error) => {
        console.warn("[sync] Background task registration skipped:", error);
      });
    }

    // Immediate catch-up sync on app startup
    syncAllDirty().catch((error) => {
      console.error("[sync] Startup sync failed:", error);
    });

    // A sync held back by a photo still processing runs once a photo has its result
    return onPhotoStatusChange(retryDeferredSyncs);
  }, []);

  useEffect(() => {
    getCustomerConfig()
      .then(setCustomerConfig)
      .catch((error) => {
        console.error("[appConfig] Startup config fetch failed:", error);
      });
  }, []);

  return (
    <CustomerConfigContext.Provider value={customerConfig}>
      <Stack
        screenOptions={{
          headerStyle: {
            backgroundColor: "#1A1A2E",
          },
          headerTintColor: "#FFFFFF",
          headerTitleStyle: {
            fontWeight: "bold",
          },
          contentStyle: {
            backgroundColor: BRAKE_RESULT_COLORS.surface,
          },
        }}
      >
        <Stack.Screen
          name="index"
          options={{
            title: "",
          }}
        />
        <Stack.Screen
          name="about-privacy"
          options={{
            title: "About & Privacy",
          }}
        />
        <Stack.Screen
          name="create-session"
          options={{
            title: "New Inspection",
          }}
        />
        <Stack.Screen
          name="session/[sessionId]"
          options={{
            title: "Vehicle Inspection",
          }}
        />
        <Stack.Screen
          name="tread-depth"
          options={{
            title: "Tread Depth",
          }}
        />
        <Stack.Screen
          name="photo/[photoId]"
          options={{
            title: "Photo",
          }}
        />
        <Stack.Screen
          name="capture"
          options={{
            title: "Capture Photo",
            presentation: "fullScreenModal",
            headerShown: false,
          }}
        />
        <Stack.Screen
          name="notes/[sessionId]"
          options={{
            title: "Notes",
          }}
        />
        <Stack.Screen
          name="capture-complete"
          options={{
            title: "Photo Captured",
          }}
        />
      </Stack>
      <StatusBar style="light" />
    </CustomerConfigContext.Provider>
  );
}
