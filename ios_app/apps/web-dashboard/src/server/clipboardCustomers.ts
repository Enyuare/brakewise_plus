import { getCustomerNameByShopId } from "./queries";

// Customers that get the clipboard form (Vehicle Check In · Service
// Inspection) in place of the general report. A shop qualifies when its
// name in dataform_intermediate.customers is one of these names or starts
// with one followed by a space, so every location ("Kal Tire Ottawa (833)")
// is covered without listing shop IDs. Hardcoded until customer features
// move to the Customer Dashboard Access sheet.
export const CLIPBOARD_CUSTOMER_NAMES = ["Kal Tire"];

/** Whether a customer name belongs to a clipboard customer (case-insensitive, whitespace-trimmed). */
export function isClipboardCustomerName(
  name: string | null | undefined,
  customerNames: string[] = CLIPBOARD_CUSTOMER_NAMES,
): boolean {
  const normalized = name?.trim().replace(/\s+/g, " ").toLowerCase();
  if (!normalized) return false;
  return customerNames.some(customer => {
    const prefix = customer.toLowerCase();
    return normalized === prefix || normalized.startsWith(`${prefix} `);
  });
}

/** Looks the shop's customer name up on demand; any lookup failure hides the form. */
export async function isClipboardShop(shopId: string): Promise<boolean> {
  try {
    return isClipboardCustomerName(await getCustomerNameByShopId(shopId));
  } catch (error) {
    console.error("[clipboardCustomers] customer name lookup failed for shop:", error);
    return false;
  }
}
