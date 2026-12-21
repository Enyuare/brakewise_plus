import { Hono } from "hono";
import { getShopDevices, getShopLogo } from "../queries";
import type { DeviceIdsResponse, ShopResponse } from "../../shared/api";
import { resolveCustomerConfigForShop } from "./customerConfig";
import { isClipboardShop } from "../clipboardCustomers";

const route = new Hono();

route.get("/access/:shopId", async (c) => {
  const shopId = c.req.param("shopId");
  const [device_ids, customerConfig, clipboardReport] = await Promise.all([
    getShopDevices(shopId),
    resolveCustomerConfigForShop(shopId),
    isClipboardShop(shopId),
  ]);
  return c.json({ device_ids, customerConfig, clipboardReport } satisfies DeviceIdsResponse);
});

route.get("/shop/:shopId", async (c) => {
  const shopId = c.req.param("shopId");
  const logoUrl = await getShopLogo(shopId);
  return c.json({ logoUrl } satisfies ShopResponse);
});

export default route;
