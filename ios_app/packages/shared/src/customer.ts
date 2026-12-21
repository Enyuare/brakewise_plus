export type CustomerType = "DEALER" | "SERVICE_SHOP";

export interface CustomerConfig {
  type: CustomerType;
  showMm: boolean; // whether raw mm values are shown anywhere in the UI
}

// Used when the server is unreachable or returns an unknown ID.
// SERVICE_SHOP is the conservative default: less information shown is
// safer than accidentally surfacing dealer-mode detail to a service shop.
export const SERVICE_SHOP_DEFAULT: CustomerConfig = {
  type: "SERVICE_SHOP",
  showMm: false,
};

export const DEALER_DEFAULT: CustomerConfig = {
  type: "DEALER",
  showMm: true,
};
