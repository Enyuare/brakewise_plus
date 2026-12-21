import { Hono } from "hono";
import type { CustomerConfig, CustomerType } from "@brakewise/shared";
import { getMeasurementsAccessByShopId, getMeasurementsAccessByDeviceId } from "../queries";

const CUSTOMER_TYPE_BY_ID = new Map<string, CustomerType>([
  ["e2e170db-af25-4cfb-abcc-bd3b624ff287", "SERVICE_SHOP"],
  ["a11d84e5-cea3-465e-a3c0-9e2eaf3a055a", "DEALER"],
  ["08dd5455-ccf8-4c24-86a7-953b1a25875f", "DEALER"],
  ["bc998865-50aa-406e-b4e1-37a16bda46d9", "DEALER"],
  // Known dealer IDs are explicitly allowlisted.
  // ["dealer-customer-id", "DEALER"],
]);

function resolveCustomerType(id: string): CustomerType {
  return CUSTOMER_TYPE_BY_ID.get(id) ?? "SERVICE_SHOP";
}

export async function resolveCustomerConfigForShop(shopId: string): Promise<CustomerConfig> {
  const type = resolveCustomerType(shopId);
  let showMm = false;
  try {
    showMm = await getMeasurementsAccessByShopId(shopId);
  } catch (error) {
    console.error("[customerConfig] measurements_access lookup failed for shop:", error);
  }
  return { type, showMm };
}

export async function resolveCustomerConfigForDevice(deviceId: string): Promise<CustomerConfig> {
  const type = resolveCustomerType(deviceId);
  let showMm = false;
  try {
    showMm = await getMeasurementsAccessByDeviceId(deviceId);
  } catch (error) {
    console.error("[customerConfig] measurements_access lookup failed for device:", error);
  }
  return { type, showMm };
}

const route = new Hono();

route.get("/customer-config", async (c) => {
  const shopId = c.req.query("shopId");
  const deviceId = c.req.query("deviceId");

  if (shopId) {
    return c.json(await resolveCustomerConfigForShop(shopId) satisfies CustomerConfig);
  }
  if (deviceId) {
    return c.json(await resolveCustomerConfigForDevice(deviceId) satisfies CustomerConfig);
  }
  return c.json({ error: "deviceId or shopId required" }, 400);
});

export default route;
