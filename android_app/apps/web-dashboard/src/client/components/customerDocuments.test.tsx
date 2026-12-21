import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { DEALER_DEFAULT } from "@brakewise/shared";
import { ReportContent } from "./InspectionReportPage";
import { ClipboardForm } from "./ClipboardForm";
import type { InspectionRecord } from "../../shared/models";
import { makeInspection } from "../../shared/reportFixture";

const visibleText = (markup: string) =>
  markup.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();

describe("general report (design #13)", () => {
  const markup = renderToStaticMarkup(
    <ReportContent inspection={makeInspection()} customer={DEALER_DEFAULT} shopLogo="https://example.test/logo.png" />,
  );
  const text = visibleText(markup);

  test("design text in order", () => {
    const expected = [
      "Vehicle Inspection Report",
      "Vehicle Information",
      "VEHICLE ID", "4899", "LICENSE", "F22VMF", "VIN", "JTMRWRFV3KD008618", "INSPECTION DATE", "11/13/2026",
      "YEAR", "2019", "MAKE", "Toyota", "MODEL", "RAV4", "MILEAGE", "90,338",
      "Brakes", "Driver Front", "Passenger Front", "Driver Rear", "Passenger Rear",
      "Tire Information", "TIRE MAKE", "Bridgestone", "TIRE MODEL", "YEAR", "2024", "SIZE",
      "Tires", "Notes", "Add notes...",
      "Inspection ID:", "ea263cc3-a72f-4eb1-9d09-7e7adb36c144", "Powered by Brake", "Wise",
    ];
    let from = 0;
    for (const part of expected) {
      const at = text.indexOf(part, from);
      expect(at, `"${part}" after position ${from}`).toBeGreaterThanOrEqual(0);
      from = at + part.length;
    }
  });

  test("status boxes and section borders take the app status colors", () => {
    expect(markup).toContain("gr-border-red");
    expect(markup).toContain("gr-border-yellow");
    expect(markup).toContain("gr-status-red");
    expect(text).toContain("0-3 mm");
    expect(text).toContain("Incomplete");
    // Brake pills: range then status, no measurement; tire pills: status only
    expect(text).toContain(
      "Brakes Driver Front 0-3 mm Inspect Passenger Front 8+ mm Good Driver Rear 4-7 mm Attention Passenger Rear Incomplete",
    );
    expect(text).not.toContain("— mm");
    expect(text).not.toContain("~2.0");
    const tires = text.slice(text.lastIndexOf("Tires"), text.indexOf("Notes"));
    expect(tires).toBe("Tires Driver Front Good Passenger Front Good Driver Rear Attention Passenger Rear Incomplete ");
    expect(markup).toContain('src="https://example.test/logo.png"');
  });

  test("notes stay blank for handwriting; app notes are never printed", () => {
    const withNotes = visibleText(renderToStaticMarkup(
      <ReportContent
        inspection={makeInspection({ failureReason: "Camera fogged", failureNotes: "Rotor scoring on LF" })}
        customer={DEALER_DEFAULT}
        shopLogo={null}
      />,
    ));
    expect(withNotes).toContain("Add notes...");
    expect(withNotes).not.toContain("Rotor scoring on LF");
    expect(withNotes).not.toContain("Camera fogged");
  });
});

describe("clipboard form (design #10)", () => {
  const markup = renderToStaticMarkup(
    <ClipboardForm inspection={makeInspection()} />,
  );
  const text = visibleText(markup);

  test("design text in order", () => {
    const expected = [
      "Vehicle Check In", "Checked By",
      "Invoice #", "4899", "Plate #", "F22VMF", "Unit #", "Customer", "Vin #", "JTMRWRFV3KD008618",
      "Vehicle", "2019 Toyota RAV4", "Vehicle Location", "Spot 4", "Mileage", "90,338",
      "Wheel Lock Location", "Glove Box",
      "Current Tires", "Tire Recommendations", "Installed Tires",
      "LF", "10", "/32", "RF", "LR", "RR",
      "Tire Rotation", "Wheel Balance", "Tire Replacement", "Wheel Alignment", "Placard Air Pressure", "F", "R",
      // Current tires prefilled from the app; installed tires left to write in
      "Bridgestone", "size/ make/ model",
      "Service Inspection", "Inspected By",
      "Front End Components", "Tie Rod & Steering", "Ball Joints & Control Arms", "Shocks / Struts / Springs",
      "CV Axles / Boots / Joints", "Links / Bushings", "Alignment Wear", "Comments",
      "Brakes", "LF", "/mm", "Even Wear", "Uneven Wear", "Tapered Wear", "Comments",
      "Brake Pad Depth Charts", "1mm", "2mm", "3mm", "4mm", "5mm", "6mm", "7mm", "8mm", "9mm", "10mm",
      "Tires", "Y / N / NA", "TPMS Relearn Completed", "Y / N", "Tires Inflated to Placard",
      "Y / N / NA", "Lock Tool Returned to", "Cup Holder", "Glove Box", "Trunk", "Other",
      "Tire Rotation Chart", "Comments", "FWD", "RWD", "AWD", "Directional",
    ];
    let from = 0;
    for (const part of expected) {
      const at = text.indexOf(part, from);
      expect(at, `"${part}" after position ${from}`).toBeGreaterThanOrEqual(0);
      from = at + part.length;
    }
  });

  test("fills only check-in details and current tires; no selections or service inspection results", () => {
    expect(markup).not.toContain("(marked)");
    expect(markup).not.toContain("cb-oval-on");
    // Tread 1/32 values are printed; brake mm (2.0 / 9.0 / 5.0) are not
    const service = text.slice(text.indexOf("Service Inspection"));
    for (const mm of ["2.0", "9.0", "5.0"]) expect(service).not.toContain(mm);
    // The tire make is printed once (current tires), in the filled-in style, not the hint's
    expect(text.split("Bridgestone")).toHaveLength(2);
    expect(markup).not.toMatch(/cb-hint[^>]*>Bridgestone/);
    expect(text.split("size/ make/ model")).toHaveLength(2);
    // Printed on the customer's own letterhead, so the form carries no logo
    expect(markup).not.toContain("<img");
  });

  test("current tires: size / make / model when entered, else the hint to write them in", () => {
    const render = (tire: InspectionRecord["tire"]) =>
      visibleText(renderToStaticMarkup(<ClipboardForm inspection={makeInspection({ tire })} />));

    const filled = render({ make: "Hankook", model: "Ion Evos", year: 2026, size: "235/55R18" });
    expect(filled).toContain("235/55R18 / Hankook / Ion Evos");
    expect(filled).not.toContain("2026");

    const blank = render({ make: null, model: null, year: null, size: null });
    expect(blank.split("size/ make/ model")).toHaveLength(3);
  });
});
