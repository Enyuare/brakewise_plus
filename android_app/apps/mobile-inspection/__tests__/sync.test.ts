import { mockDb } from "../jest.setup";
import {
  getDirtySessions,
  getPhotosForSync,
  markSessionSynced,
  markSessionComplete,
  releaseOrphanedUploads,
  updatePhotoReanalysis,
  updatePhotoScore,
} from "../db/queries";
import { buildSyncPayload, retryDeferredSyncs, syncAllDirty } from "../services/sync";
import type { Session, Photo, WheelMetadata } from "../db/schema";

// Mock react-native-device-info
jest.mock("react-native-device-info", () => ({
  getUniqueId: jest.fn().mockResolvedValue("test-device-id"),
}));

// Note sync has its own tests (noteSync.test.ts)
jest.mock("../services/notes", () => ({
  syncPendingNotes: jest.fn().mockResolvedValue(undefined),
}));

// Mock fetch
globalThis.fetch = jest.fn() as typeof fetch;

const mockSession: Session = {
  id: "session-1",
  licensePlate: "ABC123",
  identifier: "CUST-001",
  vin: "4T1BF1FK5GU260602",
  make: "Toyota",
  model: "Camry",
  year: 2016,
  mileage: 72_500,
  failureReason: "access blocked inside rim",
  failureNotes: "Wheel lock prevented access.",
  failureWheels: null,
  createdAt: 1000,
  updatedAt: 2000,
  deletedAt: null,
  isComplete: 1,
  lastSyncedAt: null,
  latitude: 41.8781,
  longitude: -87.6298,
  geoHash: "dp3wjz",
  wheelLockKeyLocation: null,
  vehicleLocation: null,
  tireMake: null,
  tireModel: null,
  tireYear: null,
  tireSize: null,
};

const mockPhoto: Photo = {
  id: "photo-1",
  sessionId: "session-1",
  wheelLocation: "driver_front",
  localUri: "/local/photo.jpg",
  outputGcsUrl: "gs://bucket/output/photo.jpg",
  classification: 6.796666666666667,
  classificationText: "Uncertain",
  classificationMm: 6.796666666666667,
  confidence: 0.18649595406568026,
  innerClassification: null,
  innerClassificationMm: null,
  innerConfidence: null,
  innerClassificationText: null,
  innerCutOff: null,
  outerClassification: null,
  outerClassificationMm: null,
  outerConfidence: null,
  outerClassificationText: null,
  outerCutOff: null,
  componentCoordinates: null,
  reanalyzedAt: null,
  targetDistanceMm: 72.5,
  distanceMessage: "Measured 72.5 mm; test fixture",
  status: "scored",
  score: 2,
  reason: "Brakes may need replacement; manual check recommended",
  error: null,
  retakeAttempts: 0,
  createdAt: 1500,
  updatedAt: 1500,
  deletedAt: null,
};

const mockWheelMetadata: WheelMetadata = {
  id: 1,
  sessionId: "session-1",
  wheelLocation: "driver_front",
  brakeLiningMm: 4.5,
  outerPadMm: null,
  innerPadMm: null,
  outerTreadMm: 4.75,
  centerTreadMm: 5.5,
  innerTreadMm: 6.25,
  isInvalid: 1,
  createdAt: 1600,
  updatedAt: 1600,
};

describe("Sync", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe("getDirtySessions", () => {
    it("should return dirty sessions, finished or not", () => {
      mockDb.all.mockReturnValueOnce([{ ...mockSession, isComplete: 0 }]);

      const result = getDirtySessions();

      expect(result).toHaveLength(1);
      expect(result[0].id).toBe("session-1");
    });

    it("should return empty array when no dirty sessions", () => {
      mockDb.all.mockReturnValueOnce([]);

      const result = getDirtySessions();

      expect(result).toHaveLength(0);
    });
  });

  describe("getPhotosForSync", () => {
    it("should return all photos including soft-deleted", () => {
      const deletedPhoto = { ...mockPhoto, id: "photo-2", deletedAt: 3000 };
      mockDb.all.mockReturnValueOnce([mockPhoto, deletedPhoto]);

      const result = getPhotosForSync("session-1");

      expect(result).toHaveLength(2);
      expect(mockDb.select).toHaveBeenCalled();
      expect(mockDb.where).toHaveBeenCalled();
    });
  });

  describe("markSessionSynced", () => {
    it("should update last_synced_at", () => {
      markSessionSynced("session-1", 5000);

      expect(mockDb.update).toHaveBeenCalled();
      expect(mockDb.set).toHaveBeenCalledWith({ lastSyncedAt: 5000 });
      expect(mockDb.run).toHaveBeenCalled();
    });
  });

  describe("photo change tracking", () => {
    it("should bump updated_at when a photo is scored", () => {
      // The dirty query compares photos.updated_at against last_synced_at, so
      // an in-place score (first pass or a retry) re-dirties its session.
      updatePhotoScore("photo-1", 2, "Brakes may need replacement", {
        outputGcsUrl: "gs://bucket/output/photo.jpg",
      });

      expect(mockDb.set).toHaveBeenCalledWith(
        expect.objectContaining({
          status: "scored",
          outputGcsUrl: "gs://bucket/output/photo.jpg",
          // A new score replaces any earlier re-analysis
          reanalyzedAt: null,
          updatedAt: expect.any(Number),
        }),
      );
    });

    it("should not bump updated_at when a photo is re-analyzed", () => {
      // A re-analysis is display-only: it must not re-sync the session.
      updatePhotoReanalysis("photo-1", null, 7000);

      const values = mockDb.set.mock.calls.at(-1)?.[0];
      expect(values).toMatchObject({
        reanalyzedAt: 7000,
        componentCoordinates: null,
        innerClassificationMm: null,
      });
      expect(values).not.toHaveProperty("updatedAt");
      expect(values).not.toHaveProperty("score");
      expect(values).not.toHaveProperty("classificationMm");
    });

    it("should release photos left uploading by an interrupted process", () => {
      releaseOrphanedUploads();

      expect(mockDb.set).toHaveBeenCalledWith(
        expect.objectContaining({
          status: "failed",
          updatedAt: expect.any(Number),
        }),
      );
      expect(mockDb.run).toHaveBeenCalled();
    });
  });

  describe("markSessionComplete", () => {
    it("should set is_complete to 1", () => {
      markSessionComplete("session-1");

      expect(mockDb.update).toHaveBeenCalled();
      expect(mockDb.set).toHaveBeenCalledWith(
        expect.objectContaining({ isComplete: 1 })
      );
      expect(mockDb.run).toHaveBeenCalled();
    });
  });

  describe("buildSyncPayload", () => {
    it("should assemble correct structure", () => {
      const payload = buildSyncPayload(
        mockSession,
        [mockPhoto],
        [mockWheelMetadata],
        "test-device-id",
        5000,
      );

      expect(payload).not.toBeNull();
      expect(payload!.device_id).toBe("test-device-id");
      expect(payload!.synced_at).toBe(5000);
      expect(payload!.session.id).toBe("session-1");
      expect(payload!.session.identifier).toBe("CUST-001");
      expect(payload!.session.vin).toBe("4T1BF1FK5GU260602");
      expect(payload!.session.make).toBe("Toyota");
      expect(payload!.session.model).toBe("Camry");
      expect(payload!.session.year).toBe(2016);
      expect(payload!.session.mileage).toBe(72_500);
      expect(payload!.session.failure_reason).toBe(
        "access blocked inside rim",
      );
      expect(payload!.session.failure_notes).toBe(
        "Wheel lock prevented access.",
      );
      expect(payload!.session.latitude).toBe(41.8781);
      expect(payload!.session.longitude).toBe(-87.6298);
      expect(payload!.photos).toHaveLength(1);
      expect(payload!.photos[0]).toEqual(
        expect.objectContaining({
          target_distance_mm: 72.5,
          distance_message: "Measured 72.5 mm; test fixture",
          retake_attempts: 0,
        }),
      );
      expect(payload!.wheel_metadata).toHaveLength(1);
      expect(payload!.wheel_metadata[0].is_invalid).toBe(true);
      expect(payload!.wheel_metadata[0]).toEqual(
        expect.objectContaining({
          brake_lining_mm: 4.5,
          outer_tread_mm: 4.75,
          center_tread_mm: 5.5,
          inner_tread_mm: 6.25,
        }),
      );
    });

    it("should exclude local-only and re-analysis fields from photos", () => {
      const payload = buildSyncPayload(
        mockSession,
        [
          {
            ...mockPhoto,
            reanalyzedAt: 7000,
            innerClassificationMm: 3.2,
            componentCoordinates: JSON.stringify({ inner_pad: [1, 2] }),
          },
        ],
        [],
        "test-device-id",
        5000,
      );

      const photo = payload!.photos[0];
      expect(photo).not.toHaveProperty("local_uri");
      expect(photo).not.toHaveProperty("processed_uri");
      expect(photo).not.toHaveProperty("error");
      expect(photo).not.toHaveProperty("reanalyzed_at");
      expect(photo).not.toHaveProperty("inner_classification_mm");
      expect(photo).not.toHaveProperty("component_coordinates");
      expect(photo.id).toBe("photo-1");
      expect(photo.score).toBe(2);
      expect(photo.classification).toBe(6.796666666666667);
      expect(photo.classification_text).toBe("Uncertain");
      expect(photo.classification_mm).toBe(6.796666666666667);
      expect(photo.confidence).toBe(0.18649595406568026);
      expect(photo.target_distance_mm).toBe(72.5);
      expect(photo.distance_message).toBe(
        "Measured 72.5 mm; test fixture",
      );
    });

    it("infers replacement counts for rows created by older app versions", () => {
      const payload = buildSyncPayload(
        mockSession,
        [
          { ...mockPhoto, id: "photo-1", retakeAttempts: 0 },
          {
            ...mockPhoto,
            id: "photo-2",
            createdAt: 1600,
            retakeAttempts: 0,
          },
        ],
        [],
        "test-device-id",
        5000,
      );

      expect(payload!.photos.map((photo) => photo.retake_attempts)).toEqual([
        0, 1,
      ]);
    });

    it("should build a failure-only payload when there are no photos", () => {
      const payload = buildSyncPayload(
        mockSession,
        [],
        [mockWheelMetadata],
        "test-device-id",
        5000,
      );

      expect(payload.photos).toEqual([]);
      expect(payload.session.failure_reason).toBe(
        "access blocked inside rim",
      );
      expect(payload.session.failure_notes).toBe(
        "Wheel lock prevented access.",
      );
    });

    it("should not send legacy UNKNOWN as license_plate", () => {
      const payload = buildSyncPayload(
        {
          ...mockSession,
          licensePlate: "UNKNOWN",
          identifier: "UNIT-42",
        },
        [mockPhoto],
        [],
        "test-device-id",
        5000
      );

      expect(payload!.session.license_plate).toBeNull();
      expect(payload!.session.identifier).toBe("UNIT-42");
    });

    it("should send wheel lock key and vehicle locations", () => {
      const payload = buildSyncPayload(
        {
          ...mockSession,
          wheelLockKeyLocation: "Trunk",
          vehicleLocation: "Spot 4",
        },
        [mockPhoto],
        [],
        "test-device-id",
        5000
      );

      expect(payload!.session.wheel_lock_key_location).toBe("Trunk");
      expect(payload!.session.vehicle_location).toBe("Spot 4");
    });

    it("should send outer and inner pad thickness per wheel", () => {
      const payload = buildSyncPayload(
        mockSession,
        [mockPhoto],
        [{ ...mockWheelMetadata, outerPadMm: 6.5, innerPadMm: 4 }],
        "test-device-id",
        5000
      );

      expect(payload!.wheel_metadata[0]).toMatchObject({
        outer_pad_mm: 6.5,
        inner_pad_mm: 4,
      });
    });

    it("should send affected wheels as a list", () => {
      const payload = buildSyncPayload(
        {
          ...mockSession,
          failureWheels: JSON.stringify(["driver_rear", "passenger_rear"]),
        },
        [mockPhoto],
        [],
        "test-device-id",
        5000
      );

      expect(payload!.session.failure_wheels).toEqual([
        "driver_rear",
        "passenger_rear",
      ]);
    });

    it("should send tire information", () => {
      const payload = buildSyncPayload(
        {
          ...mockSession,
          tireMake: "Michelin",
          tireModel: "Defender",
          tireYear: 2020,
          tireSize: "225/45R17",
        },
        [mockPhoto],
        [],
        "test-device-id",
        5000
      );

      expect(payload!.session).toMatchObject({
        tire_make: "Michelin",
        tire_model: "Defender",
        tire_year: 2020,
        tire_size: "225/45R17",
      });
    });
  });

  describe("syncAllDirty", () => {
    it("should skip when no dirty sessions", async () => {
      mockDb.all.mockReturnValueOnce([]);

      await syncAllDirty();

      expect(fetch).not.toHaveBeenCalled();
    });

    it("should sync dirty sessions and mark as synced", async () => {
      // getDirtySessions
      mockDb.all.mockReturnValueOnce([mockSession]);
      // getPhotosForSync
      mockDb.all.mockReturnValueOnce([mockPhoto]);
      // getWheelMetadataForSession
      mockDb.all.mockReturnValueOnce([mockWheelMetadata]);

      (fetch as jest.Mock).mockResolvedValueOnce({ ok: true });

      await syncAllDirty();

      expect(fetch).toHaveBeenCalledTimes(1);
      expect(fetch).toHaveBeenCalledWith(
        expect.stringContaining("/metadata"),
        expect.objectContaining({ method: "POST" }),
      );
      // markSessionSynced called
      expect(mockDb.update).toHaveBeenCalled();
      expect(mockDb.set).toHaveBeenCalledWith(
        expect.objectContaining({ lastSyncedAt: expect.any(Number) }),
      );
    });

    it("should sync a completed failure report with no photos", async () => {
      mockDb.all.mockReturnValueOnce([mockSession]);
      mockDb.all.mockReturnValueOnce([]);
      mockDb.all.mockReturnValueOnce([]);
      (fetch as jest.Mock).mockResolvedValueOnce({ ok: true });

      await syncAllDirty();

      expect(fetch).toHaveBeenCalledTimes(1);
      const request = (fetch as jest.Mock).mock.calls[0][1];
      const payload = JSON.parse(request.body);
      expect(payload.photos).toEqual([]);
      expect(payload.session.failure_reason).toBe(
        "access blocked inside rim",
      );
      expect(payload.session.failure_notes).toBe(
        "Wheel lock prevented access.",
      );
    });

    it("should not mark synced on fetch failure", async () => {
      mockDb.all.mockReturnValueOnce([mockSession]);
      mockDb.all.mockReturnValueOnce([mockPhoto]);
      mockDb.all.mockReturnValueOnce([mockWheelMetadata]);

      (fetch as jest.Mock).mockResolvedValueOnce({ ok: false, status: 500 });

      await syncAllDirty();

      expect(fetch).toHaveBeenCalledTimes(1);
      // markSessionSynced should NOT be called
      expect(mockDb.set).not.toHaveBeenCalledWith(
        expect.objectContaining({ lastSyncedAt: expect.any(Number) }),
      );
    });

    it("should rescan once for a sync requested during an active run", async () => {
      // First pass: dirty session, its photos, its measurements.
      mockDb.all.mockReturnValueOnce([mockSession]);
      mockDb.all.mockReturnValueOnce([mockPhoto]);
      mockDb.all.mockReturnValueOnce([mockWheelMetadata]);
      // Second pass, triggered by the queued request: nothing left to send.
      mockDb.all.mockReturnValueOnce([]);

      (fetch as jest.Mock).mockResolvedValue({ ok: true });

      // Start two syncs concurrently
      const first = syncAllDirty();
      const second = syncAllDirty();

      await Promise.all([first, second]);

      expect(fetch).toHaveBeenCalledTimes(1);
      // Three reads for the first pass, then one rescan for the queued request
      // rather than dropping it until the next sync trigger.
      expect(mockDb.all).toHaveBeenCalledTimes(4);
    });

    it("should defer a session while a photo is still processing", async () => {
      mockDb.all.mockReturnValueOnce([mockSession]);
      mockDb.all.mockReturnValueOnce([
        mockPhoto,
        {
          ...mockPhoto,
          id: "photo-2",
          wheelLocation: "passenger_front",
          status: "uploading",
          score: null,
          outputGcsUrl: null,
        },
      ]);

      await syncAllDirty();

      // A partial snapshot is neither sent nor acknowledged, so the session
      // stays dirty for the pass that follows the photo finishing.
      expect(fetch).not.toHaveBeenCalled();
      expect(mockDb.set).not.toHaveBeenCalledWith(
        expect.objectContaining({ lastSyncedAt: expect.any(Number) }),
      );
    });

    it("should sync when the only in-flight photo was replaced by a retake", async () => {
      mockDb.all.mockReturnValueOnce([mockSession]);
      mockDb.all.mockReturnValueOnce([
        { ...mockPhoto, id: "photo-2", status: "uploading", deletedAt: 3000 },
        mockPhoto,
      ]);
      mockDb.all.mockReturnValueOnce([mockWheelMetadata]);

      (fetch as jest.Mock).mockResolvedValueOnce({ ok: true });

      await syncAllDirty();

      expect(fetch).toHaveBeenCalledTimes(1);
    });

    it("should retry a deferred session once its photo has a result", async () => {
      const processing: Photo = {
        ...mockPhoto,
        status: "uploading",
        score: null,
        outputGcsUrl: null,
      };

      // The tech leaves the inspection while its last photo is being scored
      mockDb.all.mockReturnValueOnce([mockSession]);
      mockDb.all.mockReturnValueOnce([processing]);
      await syncAllDirty();
      expect(fetch).not.toHaveBeenCalled();

      // Another photo's result arrives first: still waiting
      mockDb.all.mockReturnValueOnce([mockSession]);
      mockDb.all.mockReturnValueOnce([processing]);
      await retryDeferredSyncs();
      expect(fetch).not.toHaveBeenCalled();

      // The photo is scored: the session goes up without an app restart
      mockDb.all.mockReturnValueOnce([mockSession]);
      mockDb.all.mockReturnValueOnce([mockPhoto]);
      mockDb.all.mockReturnValueOnce([mockWheelMetadata]);
      (fetch as jest.Mock).mockResolvedValueOnce({ ok: true });
      await retryDeferredSyncs();
      expect(fetch).toHaveBeenCalledTimes(1);
      expect(mockDb.set).toHaveBeenCalledWith(
        expect.objectContaining({ lastSyncedAt: expect.any(Number) }),
      );

      // Nothing is waiting any more
      const reads = mockDb.all.mock.calls.length;
      await retryDeferredSyncs();
      expect(mockDb.all).toHaveBeenCalledTimes(reads);
    });

    it("should not sync on a photo result when no session was deferred", async () => {
      mockDb.all.mockReturnValueOnce([mockSession]);
      mockDb.all.mockReturnValueOnce([mockPhoto]);
      mockDb.all.mockReturnValueOnce([mockWheelMetadata]);
      (fetch as jest.Mock).mockResolvedValueOnce({ ok: true });
      await syncAllDirty();
      expect(fetch).toHaveBeenCalledTimes(1);

      // Mid-inspection photo results don't each upload the session
      const reads = mockDb.all.mock.calls.length;
      await retryDeferredSyncs();
      expect(mockDb.all).toHaveBeenCalledTimes(reads);
      expect(fetch).toHaveBeenCalledTimes(1);
    });
  });
});
