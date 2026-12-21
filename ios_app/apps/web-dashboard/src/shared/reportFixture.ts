import type { InspectionRecord, WheelInspection } from "./models";

/** A complete inspection for document tests. */
export function makeWheel(location: string, overrides: Partial<WheelInspection> = {}): WheelInspection {
  return {
    location,
    label: location,
    status: "PASS",
    uncertain: false,
    hasPhoto: true,
    imageUrl: `https://example.test/${location}.jpg`,
    classificationMm: 9,
    confidence: 0.99,
    score: 0.99,
    actualMm: null,
    outerTreadMm: 8,
    centerTreadMm: 8,
    innerTreadMm: 8,
    ...overrides,
  };
}

export function makeInspection(overrides: Partial<InspectionRecord> = {}): InspectionRecord {
  return {
    sessionId: "ea263cc3-a72f-4eb1-9d09-7e7adb36c144",
    customerVehicleId: "4899",
    identifier: "4899",
    licensePlate: "F22VMF",
    vin: "JTMRWRFV3KD008618",
    make: "Toyota",
    model: "RAV4",
    year: 2019,
    mileage: 90338,
    updatedAt: Date.UTC(2026, 10, 13, 17),
    createdAt: Date.UTC(2026, 10, 13, 17),
    reviewedAt: null,
    failureReason: null,
    failureNotes: null,
    failureWheels: [],
    tire: { make: "Bridgestone", model: null, year: 2024, size: null },
    wheelLockKeyLocation: "Glove Box",
    vehicleLocation: "Spot 4",
    wheels: [
      makeWheel("driver_front", { classificationMm: 2, outerTreadMm: 8, centerTreadMm: 8, innerTreadMm: 8 }),
      makeWheel("passenger_front", { classificationMm: 9 }),
      makeWheel("driver_rear", { classificationMm: 5, outerTreadMm: 4, centerTreadMm: 5, innerTreadMm: 5 }),
    ],
    ...overrides,
  };
}
