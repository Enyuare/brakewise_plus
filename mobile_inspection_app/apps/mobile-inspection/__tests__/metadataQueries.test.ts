import {
  upsertWheelMetadata,
  getWheelMetadataForSession,
  getWheelsWithMetadataForSession,
} from "../db/queries";
import { mockDb } from "../jest.setup";

describe("Wheel Metadata Queries", () => {
  const sessionId = "test-session-id";
  const wheelLocation = "driver_front";

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("should insert new wheel metadata if it does not exist", () => {
    const data = {
      sessionId,
      wheelLocation,
      brakeLiningMm: 5.5,
    };

    const mockReturnedData = {
      ...data,
      id: 1,
      isInvalid: 0,
      createdAt: 123456789,
      updatedAt: 123456789,
    };

    mockDb.get.mockReturnValueOnce(mockReturnedData);

    const result = upsertWheelMetadata(data);

    expect(result).toBeDefined();
    expect(result.sessionId).toBe(sessionId);
    expect(result.wheelLocation).toBe(wheelLocation);
    expect(result.brakeLiningMm).toBe(5.5);

    expect(mockDb.insert).toHaveBeenCalled();
    expect(mockDb.values).toHaveBeenCalled();
    expect(mockDb.onConflictDoUpdate).toHaveBeenCalled();
    expect(mockDb.returning).toHaveBeenCalled();
    expect(mockDb.get).toHaveBeenCalled();
  });

  it("should persist invalid wheel metadata flag", () => {
    const data = {
      sessionId,
      wheelLocation,
      brakeLiningMm: null,
      isInvalid: 1,
    };

    const mockReturnedData = {
      ...data,
      id: 1,
      createdAt: 123456789,
      updatedAt: 123456789,
    };

    mockDb.get.mockReturnValueOnce(mockReturnedData);

    const result = upsertWheelMetadata(data);

    expect(result.isInvalid).toBe(1);
    expect(mockDb.values).toHaveBeenCalledWith(
      expect.objectContaining({ isInvalid: 1 })
    );
    expect(mockDb.onConflictDoUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        set: expect.objectContaining({ isInvalid: 1 }),
      })
    );
  });

  it("should persist tread measurements without overwriting brake metadata", () => {
    const data = {
      sessionId,
      wheelLocation,
      outerTreadMm: 2,
      centerTreadMm: 4,
      innerTreadMm: 8,
    };

    mockDb.get.mockReturnValueOnce({
      ...data,
      id: 1,
      brakeLiningMm: 5.5,
      isInvalid: 0,
      createdAt: 123456789,
      updatedAt: 123456789,
    });

    const result = upsertWheelMetadata(data);

    expect(result.outerTreadMm).toBe(2);
    expect(result.centerTreadMm).toBe(4);
    expect(result.innerTreadMm).toBe(8);
    expect(mockDb.onConflictDoUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        set: expect.objectContaining({
          outerTreadMm: 2,
          centerTreadMm: 4,
          innerTreadMm: 8,
        }),
      }),
    );
    const conflictUpdate = mockDb.onConflictDoUpdate.mock.calls[0][0].set;
    expect(conflictUpdate).not.toHaveProperty("brakeLiningMm");
    expect(conflictUpdate).not.toHaveProperty("isInvalid");
  });

  it("should get existing wheel metadata", () => {
    mockDb.all.mockReturnValueOnce([
      {
        sessionId,
        wheelLocation,
        brakeLiningMm: 4.0,
        isInvalid: 0,
        id: 1,
        createdAt: 123,
        updatedAt: 123,
      },
    ]);

    const stored = getWheelMetadataForSession(sessionId);
    expect(stored.length).toBe(1);
    expect(stored[0].brakeLiningMm).toBe(4.0);

    expect(mockDb.select).toHaveBeenCalled();
    expect(mockDb.from).toHaveBeenCalled();
    expect(mockDb.where).toHaveBeenCalled();
    expect(mockDb.all).toHaveBeenCalled();
  });

  it("should get wheels with metadata only for wheels with active photos", () => {
    // First call inside getWheelsWithMetadataForSession gets active photos
    mockDb.all.mockReturnValueOnce([
      { wheelLocation: "driver_front" },
      { wheelLocation: "passenger_rear" },
      // Duplicate to test Set logic
      { wheelLocation: "driver_front" },
    ]);

    // Second call gets all metadata for the session
    mockDb.all.mockReturnValueOnce([
      {
        sessionId,
        wheelLocation: "driver_front",
        brakeLiningMm: 4.5,
        isInvalid: 1,
        id: 1,
        createdAt: 123,
        updatedAt: 123,
      },
      {
        sessionId,
        wheelLocation: "driver_rear",
        brakeLiningMm: 6.0,
        isInvalid: 0,
        id: 2,
        createdAt: 124,
        updatedAt: 124,
      }, // This one shouldn't show up in the output
    ]);

    const result = getWheelsWithMetadataForSession(sessionId);

    expect(result.length).toBe(2);
    expect(result[0].wheelLocation).toBe("driver_front");
    expect(result[0].metadata?.brakeLiningMm).toBe(4.5);
    expect(result[0].metadata?.isInvalid).toBe(1);

    expect(result[1].wheelLocation).toBe("passenger_rear");
    expect(result[1].metadata).toBeNull();
  });
});
