import { mockDb } from "../jest.setup";
import { createSession, searchVehicleModels } from "../db/queries";

describe("session queries", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("persists UNKNOWN for sessions without a license plate because the column is NOT NULL", () => {
    const session = {
      id: "session-1",
      licensePlate: null,
      identifier: "UNIT-42",
      vin: null,
      make: null,
      model: null,
      year: null,
      mileage: null,
      createdAt: 1000,
      updatedAt: 1000,
    };

    mockDb.get.mockReturnValueOnce({
      ...session,
      deletedAt: null,
      isComplete: 0,
      lastSyncedAt: null,
      latitude: null,
      longitude: null,
      geoHash: null,
    });

    createSession(session);

    expect(mockDb.values).toHaveBeenCalledWith(
      expect.objectContaining({
        licensePlate: "UNKNOWN",
        identifier: "UNIT-42",
      })
    );
  });

  it("keeps UNKNOWN at the database boundary when creating a session", () => {
    const session = {
      id: "session-1",
      licensePlate: "UNKNOWN",
      identifier: "UNIT-42",
      vin: "1HGCM82633A004352",
      make: "Honda",
      model: "Accord",
      year: 2018,
      mileage: 80_000,
      createdAt: 1000,
      updatedAt: 1000,
    };

    mockDb.get.mockReturnValueOnce({
      ...session,
      licensePlate: null,
      deletedAt: null,
      isComplete: 0,
      lastSyncedAt: null,
      latitude: null,
      longitude: null,
      geoHash: null,
    });

    createSession(session);

    expect(mockDb.values).toHaveBeenCalledWith(
      expect.objectContaining({
        licensePlate: "UNKNOWN",
        identifier: "UNIT-42",
        vin: "1HGCM82633A004352",
        make: "Honda",
        model: "Accord",
        year: 2018,
        mileage: 80_000,
      })
    );
  });

  it("searches seeded vehicle models and can scope results by make", () => {
    const models = [{ id: 1, make: "Toyota", name: "Camry" }];
    mockDb.all.mockReturnValueOnce(models);

    expect(searchVehicleModels("Cam", "Toyota")).toEqual(models);
    expect(mockDb.from).toHaveBeenCalled();
    expect(mockDb.where).toHaveBeenCalled();
  });
});
