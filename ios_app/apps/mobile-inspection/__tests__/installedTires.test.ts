import { Storage } from "expo-sqlite/kv-store";
import { convertThirtySecondsToMm } from "@brakewise/shared";

import {
  allInstalledTreadDepthsMm,
  clearInstalledTires,
  emptyInstalledTires,
  hasInstalledTireValues,
  isRecordingInstalledTires,
  loadInstalledTires,
  saveInstalledTires,
  updateInstalledTires,
  withInstalledTreadDepths,
  type InstalledTires,
} from "../utils/installedTires";

const MICHELIN_SET: InstalledTires = withInstalledTreadDepths(
  {
    ...emptyInstalledTires(),
    isAdded: true,
    make: "Michelin",
    model: "Defender2",
    dotYear: 2026,
    size: "225/45R17 94V",
  },
  "driver_front",
  { outer: convertThirtySecondsToMm(10) },
);

// expo-sqlite/kv-store is an in-memory store here (jest.setup.ts).
describe("installed tires", () => {
  it("starts empty: nothing added, no details, no grooves", () => {
    const installed = loadInstalledTires("session-1");

    expect(installed).toEqual(emptyInstalledTires());
    expect(allInstalledTreadDepthsMm(installed)).toHaveLength(12);
    expect(hasInstalledTireValues(installed)).toBe(false);
    expect(isRecordingInstalledTires(installed)).toBe(false);
  });

  it("keeps each inspection's new tires apart, until cleared", () => {
    saveInstalledTires("session-1", MICHELIN_SET);

    expect(loadInstalledTires("session-1")).toEqual(MICHELIN_SET);
    expect(loadInstalledTires("session-2")).toEqual(emptyInstalledTires());

    clearInstalledTires("session-1");
    expect(loadInstalledTires("session-1")).toEqual(emptyInstalledTires());
  });

  it("counts as recorded once added, even before anything is entered", () => {
    const added = { ...emptyInstalledTires(), isAdded: true };

    expect(hasInstalledTireValues(added)).toBe(false);
    expect(isRecordingInstalledTires(added)).toBe(true);
  });

  it("builds each update on what is saved now", () => {
    updateInstalledTires("session-1", (saved) => ({ ...saved, make: "Michelin" }));
    const result = updateInstalledTires("session-1", (saved) =>
      withInstalledTreadDepths(saved, "driver_rear", { center: 8 }),
    );

    expect(result.make).toBe("Michelin");
    expect(result.treadMm.driver_rear).toEqual({ outer: null, center: 8, inner: null });
    expect(loadInstalledTires("session-1")).toEqual(result);
  });

  it("changes only the grooves given, keeping the others", () => {
    const withOuter = withInstalledTreadDepths(emptyInstalledTires(), "driver_front", {
      outer: 7,
    });
    const result = withInstalledTreadDepths(withOuter, "driver_front", {
      outer: undefined,
      inner: 6,
    });

    expect(result.treadMm.driver_front).toEqual({ outer: 7, center: null, inner: 6 });
    expect(result.treadMm.passenger_front).toEqual({ outer: null, center: null, inner: null });
  });

  it("drops malformed saved values instead of breaking the screen", () => {
    Storage.setItemSync(
      "installedTires:session-1",
      JSON.stringify({
        isAdded: "yes",
        make: 42,
        dotYear: "2026",
        size: "225/45R17",
        treadMm: { driver_front: { outer: "deep", center: 7 }, spare: { outer: 1 } },
      }),
    );

    const installed = loadInstalledTires("session-1");
    expect(installed.isAdded).toBe(false);
    expect(installed.make).toBeNull();
    expect(installed.dotYear).toBeNull();
    expect(installed.size).toBe("225/45R17");
    expect(installed.treadMm.driver_front).toEqual({ outer: null, center: 7, inner: null });
    expect(Object.keys(installed.treadMm)).toEqual([
      "driver_front",
      "passenger_front",
      "driver_rear",
      "passenger_rear",
    ]);
  });

  it("loads unreadable JSON as empty and warns without the value", () => {
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    Storage.setItemSync("installedTires:session-1", "{not json");

    expect(loadInstalledTires("session-1")).toEqual(emptyInstalledTires());
    expect(warn).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(warn.mock.calls)).not.toContain("not json");
    warn.mockRestore();
  });
});
