import { VEHICLE_LOCATIONS, searchVehicleLocations } from "../constants/vehicleLocations";

const names = (query: string) => searchVehicleLocations(query).map((location) => location.name);

describe("searchVehicleLocations", () => {
  it("offers Front, Rear, Back and Side, then Spot 1 to 25, before anything is typed", () => {
    expect(VEHICLE_LOCATIONS).toHaveLength(29);
    expect(names("")).toEqual([
      "Front",
      "Rear",
      "Back",
      "Side",
      ...Array.from({ length: 25 }, (_, index) => `Spot ${index + 1}`),
    ]);
  });

  it("narrows to what's typed, the places starting with it first", () => {
    expect(names("spot 1")).toEqual([
      "Spot 1",
      ...Array.from({ length: 10 }, (_, index) => `Spot ${index + 10}`),
    ]);
    expect(names("s")[0]).toBe("Side");
    expect(names("2")).toEqual([
      "Spot 2",
      "Spot 12",
      ...Array.from({ length: 6 }, (_, index) => `Spot ${index + 20}`),
    ]);
    expect(names("rea")).toEqual(["Rear"]);
  });

  it("offers nothing for a place of the tech's own", () => {
    expect(names("Lot B")).toEqual([]);
  });
});
