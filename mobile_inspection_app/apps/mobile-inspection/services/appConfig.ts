/**
 * App/customer configuration
 *
 * Fetches CustomerConfig from the web-dashboard Bun server once per app
 * process and caches it in memory for the lifetime of the process. Only
 * re-evaluated on the next cold app launch — no persistent cache.
 */
import DeviceInfo from "react-native-device-info";
import type { CustomerConfig } from "@brakewise/shared";
import { SERVICE_SHOP_DEFAULT } from "@brakewise/shared";

// TODO: Eventually merge APP_API_BASE_URL and API_BASE_URL by routing all
// mobile traffic through the app Bun server. The Bun server can then proxy
// model requests to the model endpoint and own config/auth/routing in one place.
export const APP_API_BASE_URL = process.env.EXPO_PUBLIC_APP_API_BASE_URL ?? "https://brakewise-internal-236916813399.us-central1.run.app";

let cachedConfig: CustomerConfig | null = null;

function isCustomerConfig(value: unknown): value is CustomerConfig {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return (
    (candidate.type === "DEALER" || candidate.type === "SERVICE_SHOP") &&
    typeof candidate.showMm === "boolean"
  );
}

export async function getCustomerConfig(): Promise<CustomerConfig> {
  if (cachedConfig) return cachedConfig;

  try {
    const deviceId = await DeviceInfo.getUniqueId();
    const response = await fetch(
      `${APP_API_BASE_URL}/api/customer-config?deviceId=${encodeURIComponent(deviceId)}`
    );

    if (!response.ok) {
      console.error(`[appConfig] customer-config request failed: HTTP ${response.status}`);
      return SERVICE_SHOP_DEFAULT;
    }

    const data: unknown = await response.json();
    if (!isCustomerConfig(data)) {
      console.error("[appConfig] customer-config response failed validation");
      return SERVICE_SHOP_DEFAULT;
    }

    cachedConfig = data;
    return cachedConfig;
  } catch (error) {
    console.error("[appConfig] Failed to fetch customer config:", error);
    return SERVICE_SHOP_DEFAULT;
  }
}
