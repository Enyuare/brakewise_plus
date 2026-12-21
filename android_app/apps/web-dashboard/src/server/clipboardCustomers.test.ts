import { describe, expect, test } from "bun:test";
import { isClipboardCustomerName } from "./clipboardCustomers";

describe("isClipboardCustomerName", () => {
  test("the customer and every one of its locations", () => {
    for (const name of [
      "Kal Tire",
      "Kal Tire Etobicoke (864) ",
      "Kal Tire Mississauga (840)",
      "Kal Tire Nepean (830)",
      "Kal Tire Ottawa (833)",
      "  kal tire   ottawa (833)",
    ]) {
      expect(isClipboardCustomerName(name), name).toBe(true);
    }
  });

  test("other customers, look-alike names and missing names", () => {
    for (const name of ["Kal Tires Plus", "Kaltire", "Big Kal Tire", "Midas", "", "   ", null, undefined]) {
      expect(isClipboardCustomerName(name), String(name)).toBe(false);
    }
  });

  test("any customer in the list qualifies", () => {
    expect(isClipboardCustomerName("Acme Auto North", ["Kal Tire", "Acme Auto"])).toBe(true);
  });
});
