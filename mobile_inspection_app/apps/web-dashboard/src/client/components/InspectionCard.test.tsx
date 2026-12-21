import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import {
  BRAKE_RESULT_ANALYZING_LABEL,
  BRAKE_RESULT_REANALYZED_NOTE,
  DEALER_DEFAULT,
} from "@brakewise/shared";
import { BrakeDetail, BrakeDetailStage, InspectionCard, WheelIssueDetail, type BrakeResultState } from "./InspectionCard";
import { buildAxles } from "../../shared/domain";
import type { InspectionRecord } from "../../shared/models";
import { makeInspection, makeWheel } from "../../shared/reportFixture";

describe("InspectionCard", () => {
  test("an expanded card opens on the four-brake summary, not a single brake", () => {
    const markup = renderToStaticMarkup(
      <InspectionCard
        record={makeInspection()}
        shopId="shop"
        customerConfig={DEALER_DEFAULT}
        expanded
        onExpandedChange={() => {}}
      />,
    );
    expect(markup).toContain("brake-summary-tile");
    expect(markup).not.toContain("result-thumb selected");
  });
});

describe("BrakeDetailStage", () => {
  const wheel = makeWheel("driver_front");
  const readings = {
    inner: { mm: 6.2, confidence: 0.8, modelScore: 6.2, classificationText: null, cutOff: null },
    outer: { mm: 3.1, confidence: 0.8, modelScore: 3.1, classificationText: null, cutOff: null },
    coordinates: { inner_pad: [666, 434] as [number, number] },
  };
  const render = (state: BrakeResultState, target = wheel) =>
    renderToStaticMarkup(
      <BrakeDetailStage state={state} wheel={target} customerConfig={DEALER_DEFAULT} onRetry={() => {}} />,
    );

  test("shows the original photo with a spinner while the photo is analyzed", () => {
    const markup = render({ status: "loading" });
    expect(markup).toContain(`src="${wheel.imageUrl}"`);
    expect(markup).toContain(BRAKE_RESULT_ANALYZING_LABEL);
  });

  test("draws a re-analyzed result with its note", () => {
    const markup = render({
      status: "ready",
      result: { imageUrl: "https://signed.example/input.jpg", readings, reanalyzed: true },
    });
    expect(markup).toContain("brake-result");
    expect(markup).toContain(BRAKE_RESULT_REANALYZED_NOTE);
    expect(markup).not.toContain(BRAKE_RESULT_ANALYZING_LABEL);
  });

  test("draws a capture-time result without the note", () => {
    const markup = render({
      status: "ready",
      result: { imageUrl: "https://signed.example/input.jpg", readings, reanalyzed: false },
    });
    expect(markup).not.toContain(BRAKE_RESULT_REANALYZED_NOTE);
  });

  test("draws a photo nothing was read from in the result's frame, with its badge", () => {
    // A Check Image photo: no thickness, no per-pad readings
    const checkImage = makeWheel("driver_front", { classificationMm: null, confidence: null, score: null });
    const markup = render(
      { status: "ready", result: { imageUrl: "https://signed.example/input.jpg", readings: null, reanalyzed: false } },
      checkImage,
    );
    // The same clickable box as a drawn result, so it opens the full-window viewer
    expect(markup).toContain(`class="brake-result" role="button"`);
    expect(markup).toContain(`aria-label="Brake photo"`);
    expect(markup).toContain(`title="Open full screen"`);
    expect(markup).toContain(`<div class="wheel-status-badge pill-gray modal-badge" aria-label="Check Image">`);
  });

  test("offers Try again when the photo can't be analyzed", () => {
    const markup = render({ status: "failed" });
    expect(markup).toContain(`src="${wheel.imageUrl}"`);
    expect(markup).toContain("Try again");
  });

  test("shows a placeholder when the original photo can't be found", () => {
    const markup = render({ status: "failed" }, makeWheel("driver_front", { imageUrl: null }));
    expect(markup).not.toContain("<img");
    expect(markup).toContain("Photo unavailable");
  });
});

describe("InspectionCard thumbnails", () => {
  test("render no image when the original photo is missing", () => {
    const record = makeInspection();
    record.wheels = record.wheels.map(wheel => ({ ...wheel, imageUrl: null }));
    const markup = renderToStaticMarkup(
      <InspectionCard record={record} shopId="shop" customerConfig={DEALER_DEFAULT} expanded onExpandedChange={() => {}} />,
    );
    expect(markup).not.toContain("<img");
  });
});

describe("InspectionCard without brake photos", () => {
  // Measured in the app's Tires mode: tread, no brake photo
  const treadOnly = (location: string, mm = 4.8) =>
    makeWheel(location, {
      hasPhoto: false,
      imageUrl: null,
      classificationMm: null,
      confidence: null,
      score: null,
      outerTreadMm: mm,
      centerTreadMm: mm,
      innerTreadMm: mm,
    });
  const render = (record: InspectionRecord, expanded = true) =>
    renderToStaticMarkup(
      <InspectionCard record={record} shopId="shop" customerConfig={DEALER_DEFAULT} expanded={expanded} onExpandedChange={() => {}} />,
    );
  const tireOnly = makeInspection({
    wheels: ["driver_front", "passenger_front", "driver_rear", "passenger_rear"].map(location => treadOnly(location)),
    tire: { make: "Hankook", model: "Ion Evos", year: 2026, size: "235/55R18" },
  });

  test("a tire-only inspection shows its tires, with every brake not inspected", () => {
    const markup = render(tireOnly, false);
    expect(markup).not.toContain("could not be completed");
    expect(markup).not.toContain("Check Image");
    expect(markup.match(/brake: not inspected/g)).toHaveLength(4);
    expect(markup).toContain("Show tire results");
    expect(markup).not.toContain("tire: not measured");
  });

  test("a tire-only inspection opens on its tires and tire details", () => {
    const markup = render(tireOnly);
    expect(markup).toContain("tire-detail-wheel");
    expect(markup).not.toContain("brake-summary-tile");
    expect(markup).toContain("Tire Information");
    expect(markup).toContain("Hankook");
  });

  test("tread-only rears don't turn good front brakes into Check Image", () => {
    const record = makeInspection({
      wheels: [
        makeWheel("driver_front", { classificationMm: 9 }),
        makeWheel("passenger_front", { classificationMm: 9 }),
        treadOnly("driver_rear"),
        treadOnly("passenger_rear"),
      ],
    });
    const markup = render(record, false);
    expect(markup).toMatch(/group-pill[^"]*">Good</);
    expect(markup).toContain("Driver Rear brake: not inspected");
    expect(markup).toContain("Driver Rear tire: ");
    expect(markup).not.toContain("Driver Rear tire: not measured");
  });

  test("tire details alone still reach the tire section", () => {
    const record = makeInspection({ wheels: [], tire: { make: "Nokian", model: null, year: null, size: null } });
    const markup = render(record);
    expect(markup).not.toContain("could not be completed");
    expect(markup).toContain("Show tire results");
    expect(markup).toContain("Nokian");
  });

});

describe("InspectionCard with a reported issue", () => {
  const render = (record: InspectionRecord, expanded = true) =>
    renderToStaticMarkup(
      <InspectionCard record={record} shopId="shop" customerConfig={DEALER_DEFAULT} expanded={expanded} onExpandedChange={() => {}} />,
    );

  test("an issue without wheels keeps the brake section, marked Issue Reported", () => {
    const record = makeInspection({ wheels: [], failureReason: "access blocked inside rim", failureWheels: ["driver_front", "driver_rear"] });
    const markup = render(record, false);
    expect(markup).not.toContain("could not be completed");
    expect(markup).toContain("Show brake results");
    expect(markup).toMatch(/group-pill pill-gray">Issue Reported</);
    expect(markup).toContain(`aria-label="Driver Front brake: issue reported"`);
    expect(markup).toContain(`aria-label="Driver Rear brake: issue reported"`);
    expect(markup).toContain(`aria-label="Passenger Front brake: not inspected"`);
    // Every brake stays a button that opens its detail
    expect(markup.match(/<button type="button" class="result-thumb/g)).toHaveLength(4);
  });

  test("an expanded card with only an issue opens on the brakes, with a tile per reported wheel", () => {
    const record = makeInspection({ wheels: [], failureReason: "other", failureWheels: ["passenger_rear"] });
    const markup = render(record);
    expect(markup).toContain("brake-summary-tile empty issue");
    expect(markup).toContain("Show the issue reported for the Passenger Rear brake");
    expect(markup).toContain("Passenger Rear brake: Issue Reported");
  });

  test("row thumbnails flag only a reported wheel without a photo", () => {
    // makeInspection: driver_front 2 mm (Inspect), passenger_front 9, driver_rear 5; no passenger_rear photo
    const record = makeInspection({ failureReason: "access blocked inside rim", failureWheels: ["driver_front", "passenger_rear"] });
    const markup = render(record, false);
    expect(markup).toMatch(/group-pill pill-red">Inspect</);
    // A photo shows its status dot alone, reported or not
    expect(markup).toContain(`src="https://example.test/driver_front.jpg"`);
    expect(markup).toContain(`aria-label="Driver Front brake: Inspect, 2 mm"`);
    expect(markup).toContain(`aria-label="Passenger Front brake: Good, 9 mm"`);
    expect(markup).not.toContain("issue-flag-badge");
    // Without a photo, the flag takes the photo's place
    expect(markup).toContain(`aria-label="Passenger Rear brake: issue reported"`);
    expect(markup.match(/<svg class="issue-flag"/g)).toHaveLength(1);
  });

  test("the brakes summary flags a reported wheel's photo", () => {
    const record = makeInspection({ failureReason: "other", failureWheels: ["driver_front"] });
    const markup = render(record);
    expect(markup).toContain("Show Driver Front brake details (issue reported)");
    expect(markup).toContain(`aria-label="Show Passenger Front brake details"`);
    // On the summary tile only, not the row's thumbnail
    expect(markup.match(/issue-flag-badge/g)).toHaveLength(1);
  });

  test("a wheel without a photo shows the issue's reason and notes in place of not inspected", () => {
    const markup = renderToStaticMarkup(
      <WheelIssueDetail
        location="passenger_rear"
        issue={{ failureReason: "no viewing window (drum brakes)", failureNotes: "Drum brakes on the rear axle" }}
      />,
    );
    expect(markup).toContain("Passenger Rear: Issue reported");
    expect(markup).not.toContain("was not inspected");
    expect(markup).toContain(`<p class="issue-reason">No viewing window (drum brakes)</p>`);
    expect(markup).toContain(`<p class="issue-notes">Drum brakes on the rear axle</p>`);
    expect(markup).not.toContain("issue-bubble");
  });

  test("a wheel without a photo leaves out a reason or notes the technician didn't give", () => {
    const markup = renderToStaticMarkup(
      <WheelIssueDetail location="driver_rear" issue={{ failureReason: null, failureNotes: null }} />,
    );
    expect(markup).toContain("Driver Rear: Issue reported");
    expect(markup).not.toContain("issue-reason");
    expect(markup).not.toContain("issue-notes");
  });

  test("a wheel with a photo shows its result with a flag whose tooltip has the issue", () => {
    const wheel = makeWheel("driver_front", { classificationMm: 2 });
    const detail = (issue: { failureReason: string | null; failureNotes: string | null } | null) =>
      renderToStaticMarkup(
        <BrakeDetail
          sessionId="session"
          shopId="shop"
          wheel={wheel}
          axle={buildAxles([wheel]).front}
          issue={issue}
          customerConfig={DEALER_DEFAULT}
        />,
      );
    const markup = detail({ failureReason: "access blocked at rim (steelies)", failureNotes: "Lug nuts seized" });
    expect(markup).toContain(`src="${wheel.imageUrl}"`);
    // The flag is a focusable button described by its tooltip, which holds the issue's bubble
    const tooltipId = markup.match(/class="issue-flag-button" aria-label="Issue Reported" aria-describedby="([^"]+)"/)?.[1];
    expect(tooltipId).toBeDefined();
    expect(markup).toContain(`id="${tooltipId}" role="tooltip"`);
    expect(markup).toContain(`<span class="issue-bubble-reason">Access blocked at rim (steelies)</span>`);
    expect(markup).toContain(`<p class="issue-bubble-notes">Lug nuts seized</p>`);
    const none = detail(null);
    expect(none).not.toContain("issue-flag-marker");
    expect(none).not.toContain("issue-bubble");
  });
});
