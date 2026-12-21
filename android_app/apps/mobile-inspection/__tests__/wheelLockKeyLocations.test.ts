import {
  WHEEL_LOCK_KEY_LOCATIONS,
  searchWheelLockKeyLocations,
} from "../constants/wheelLockKeyLocations";

const names = (query: string) => searchWheelLockKeyLocations(query).map((location) => location.name);

describe("searchWheelLockKeyLocations", () => {
  it("offers every place, in order, before anything is typed", () => {
    expect(names("")).toEqual([...WHEEL_LOCK_KEY_LOCATIONS]);
    expect(names("  ")).toEqual([...WHEEL_LOCK_KEY_LOCATIONS]);
  });

  it("finds places by any part of the name, ignoring case, spaces and punctuation", () => {
    expect(names("pass")).toEqual(["Passenger’s seat", "Passenger floor", "Passenger door pocket"]);
    expect(names("door")).toEqual(["Driver door pocket", "Passenger door pocket"]);
    expect(names("back se")).toEqual(["Backseat"]);
    expect(names("drivers")).toEqual(["Driver’s seat"]);
    expect(names("driver's")).toEqual(["Driver’s seat"]);
  });

  it("puts the places that start with what's typed first", () => {
    expect(names("seat")).toEqual(["Passenger’s seat", "Driver’s seat", "Backseat"]);
    expect(names("c")).toEqual([
      "Cup holder",
      "Center console",
      "Driver door pocket",
      "Passenger door pocket",
      "Backseat",
    ]);
  });

  it("offers a place typed in full (the field hides it if it's spelled the same), none of the tech's own", () => {
    expect(names("trunk")).toEqual(["Trunk"]);
    expect(names("back seat")).toEqual(["Backseat"]);
    expect(names("Under the driver mat")).toEqual([]);
  });
});
