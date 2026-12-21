import {
  API_BASE_URL,
  HttpError,
  reanalyzePhoto,
  uploadAndScore,
} from "../services/api";
import { updatePhotoReanalysis } from "../db/queries";

// Which mock files exist, and what was copied or deleted
const mockFiles = {
  existing: new Set<string>(),
  copies: [] as [string, string][],
  deleted: [] as string[],
  writes: 0,
};

jest.mock("expo-file-system", () => ({
  File: class MockFile extends Blob {
    uri: string;

    constructor(...parts: unknown[]) {
      super([], { type: "image/jpeg" });
      this.uri = parts.map(String).join("/");
    }

    get name() {
      return this.uri.split("/").pop() ?? "";
    }

    get exists() {
      return mockFiles.existing.has(this.uri);
    }

    write() {
      mockFiles.writes += 1;
    }

    copySync(destination: { uri: string }) {
      mockFiles.copies.push([this.uri, destination.uri]);
      mockFiles.existing.add(destination.uri);
    }

    delete() {
      mockFiles.deleted.push(this.uri);
      mockFiles.existing.delete(this.uri);
    }
  },
  Directory: class {
    exists = true;
  },
  Paths: { document: "file:///document", cache: "file:///cache" },
}));

jest.mock("../db/queries", () => ({
  ...jest.requireActual("../db/queries"),
  updatePhotoReanalysis: jest.fn(),
}));

globalThis.fetch = jest.fn() as typeof fetch;

const PER_PAD_METADATA = {
  classification: 6.16,
  classification_mm: 6.16,
  confidence: 0.8,
  inner_classification: 6.16,
  inner_classification_mm: "6.16",
  inner_confidence: 0.8,
  outer_classification: 5.23,
  outer_classification_mm: 5.23,
  outer_confidence: null,
  inner_classification_text: "CHANGE SOON",
  inner_cut_off: false,
  outer_classification_text: "Cutoff",
  outer_cut_off: true,
  output_gcs_url: "gs://bucket/week/day/ABC123/output/ABC123-driver_rear-1.jpg",
  component_coordinates: {
    inner_pad: [666.1, 433.8],
    outer_pad: [325.9, 236.2],
    rotor_1: [487.2, 338.5],
    rotor_2: null,
    inner_plate: ["bad", 1],
  },
};

function okResponse(metadata: unknown) {
  return {
    ok: true,
    status: 200,
    headers: {
      get: (name: string) =>
        name === "metadata" ? JSON.stringify(metadata) : null,
    },
    body: { cancel: jest.fn().mockResolvedValue(undefined) },
    arrayBuffer: jest.fn().mockResolvedValue(new ArrayBuffer(0)),
  };
}

function errorResponse(status: number) {
  return {
    ok: false,
    status,
    statusText: "Error",
    headers: { get: () => null },
    body: { cancel: jest.fn().mockResolvedValue(undefined) },
    json: jest.fn().mockResolvedValue({ error: "error" }),
  };
}

describe("api upload contract", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockFiles.writes = 0;
  });

  it("does not send legacy UNKNOWN in the license query parameter", async () => {
    (fetch as jest.Mock).mockResolvedValueOnce({
      ok: false,
      status: 400,
      statusText: "Bad Request",
      json: jest.fn().mockResolvedValue({ error: "bad request" }),
    });

    await expect(
      uploadAndScore("file:///tmp/photo.jpg", {
        photoId: "photo-1",
        sessionId: "session-1",
        licensePlate: "UNKNOWN",
        wheelLocation: "driver_front",
        timestamp: 1000,
        targetDistanceMm: null,
        distanceMessage: "No distance: only 1 candidate",
      })
    ).rejects.toBeInstanceOf(HttpError);

    const url = (fetch as jest.Mock).mock.calls[0][0] as string;
    expect(url).toContain("license=&wheel=driver_front");
    expect(url).not.toContain("UNKNOWN");
    expect(url).not.toContain("target_distance_mm");
    expect(new URL(url).searchParams.get("distance_message")).toBe(
      "No distance: only 1 candidate",
    );
  });

  it("sends a finite target distance to the process endpoint", async () => {
    (fetch as jest.Mock).mockResolvedValueOnce({
      ok: false,
      status: 400,
      statusText: "Bad Request",
      json: jest.fn().mockResolvedValue({ error: "bad request" }),
    });

    await expect(
      uploadAndScore("file:///tmp/clean-photo.jpg", {
        photoId: "photo-1",
        sessionId: "session-1",
        licensePlate: "ABC123",
        wheelLocation: "driver_front",
        timestamp: 1000,
        targetDistanceMm: 72.5,
        distanceMessage: "Measured 72.5 mm; candidates=2",
      }),
    ).rejects.toBeInstanceOf(HttpError);

    const url = (fetch as jest.Mock).mock.calls[0][0] as string;
    expect(url).toContain("target_distance_mm=72.5");
    expect(new URL(url).searchParams.get("distance_message")).toBe(
      "Measured 72.5 mm; candidates=2",
    );
  });

  it("reads per-pad results and part locations from the metadata header", async () => {
    const response = okResponse(PER_PAD_METADATA);
    (fetch as jest.Mock).mockResolvedValueOnce(response);

    const result = await uploadAndScore("file:///tmp/photo.jpg", {
      photoId: "photo-1",
      sessionId: "session-1",
      licensePlate: "ABC123",
      wheelLocation: "driver_rear",
      timestamp: 1000,
      targetDistanceMm: null,
      distanceMessage: "No distance",
    });

    expect(result).toMatchObject({
      classificationMm: 6.16,
      outputGcsUrl: PER_PAD_METADATA.output_gcs_url,
      readings: {
        inner: {
          modelScore: 6.16,
          mm: 6.16,
          confidence: 0.8,
          classificationText: "CHANGE SOON",
          cutOff: false,
        },
        outer: {
          modelScore: 5.23,
          mm: 5.23,
          confidence: null,
          classificationText: "Cutoff",
          cutOff: true,
        },
        coordinates: {
          inner_pad: [666.1, 433.8],
          outer_pad: [325.9, 236.2],
          rotor_1: [487.2, 338.5],
        },
      },
    });
  });

  it("never keeps the annotated image in the response body", async () => {
    const response = okResponse({ classification_mm: 5, confidence: 0.9 });
    (fetch as jest.Mock).mockResolvedValueOnce(response);

    const result = await uploadAndScore("file:///tmp/photo.jpg", {
      photoId: "photo-1",
      sessionId: "session-1",
      licensePlate: "ABC123",
      wheelLocation: "driver_rear",
      timestamp: 1000,
      targetDistanceMm: null,
      distanceMessage: "No distance",
    });

    expect(response.arrayBuffer).not.toHaveBeenCalled();
    expect(response.body.cancel).toHaveBeenCalled();
    expect(mockFiles.writes).toBe(0);
    expect(result).not.toHaveProperty("processedUri");
  });

  it("leaves readings null when the header has no part locations", async () => {
    (fetch as jest.Mock).mockResolvedValueOnce(
      okResponse({ classification_mm: 5, confidence: 0.9 }),
    );

    const result = await uploadAndScore("file:///tmp/photo.jpg", {
      photoId: "photo-1",
      sessionId: "session-1",
      licensePlate: "ABC123",
      wheelLocation: "driver_rear",
      timestamp: 1000,
      targetDistanceMm: null,
      distanceMessage: "No distance",
    });

    expect(result.readings).toBeNull();
  });

  it("does not echo a malformed header (it carries the plate) in the error", async () => {
    (fetch as jest.Mock).mockResolvedValueOnce({
      ...okResponse(null),
      headers: { get: () => '{"output_gcs_url": "gs://b/ABC123/output/x.jpg"' },
    });

    const upload = uploadAndScore("file:///tmp/photo.jpg", {
      photoId: "photo-1",
      sessionId: "session-1",
      licensePlate: "ABC123",
      wheelLocation: "driver_rear",
      timestamp: 1000,
      targetDistanceMm: null,
      distanceMessage: "No distance",
    });

    await expect(upload).rejects.toThrow("Invalid metadata header");
    await expect(upload).rejects.not.toThrow("ABC123");
  });
});

describe("reanalyzePhoto", () => {
  const PHOTO = {
    id: "photo-1",
    localUri: "file:///document/photos/ABC123_driver_rear_1000.jpg",
    wheelLocation: "driver_rear",
  };
  const UPLOAD_COPY = "file:///cache/reanalyze-photo-1.jpg";

  beforeEach(() => {
    jest.clearAllMocks();
    mockFiles.existing = new Set([PHOTO.localUri]);
    mockFiles.copies = [];
    mockFiles.deleted = [];
  });

  it("sends a copy named by photo id to /process with save=false and no plate", async () => {
    const append = jest.spyOn(FormData.prototype, "append");
    (fetch as jest.Mock).mockResolvedValueOnce(okResponse(PER_PAD_METADATA));

    await reanalyzePhoto(PHOTO);

    const [url, init] = (fetch as jest.Mock).mock.calls[0];
    expect(url).toBe(`${API_BASE_URL}/process?save=false&wheel=driver_rear`);
    expect(url).not.toContain("license");
    expect(url).not.toContain("distance");
    expect(init.method).toBe("POST");
    expect(mockFiles.copies).toEqual([[PHOTO.localUri, UPLOAD_COPY]]);
    expect(append).toHaveBeenCalledWith(
      "file",
      expect.objectContaining({ uri: UPLOAD_COPY }),
    );
    // The copy is removed afterwards
    expect(mockFiles.deleted).toContain(UPLOAD_COPY);
    append.mockRestore();
  });

  it("stores the per-pad readings with a re-analysis time", async () => {
    const response = okResponse(PER_PAD_METADATA);
    (fetch as jest.Mock).mockResolvedValueOnce(response);

    await reanalyzePhoto(PHOTO);

    expect(updatePhotoReanalysis).toHaveBeenCalledWith(
      "photo-1",
      expect.objectContaining({
        inner: expect.objectContaining({ mm: 6.16 }),
        coordinates: expect.objectContaining({ rotor_1: [487.2, 338.5] }),
      }),
      expect.any(Number),
    );
    expect(response.body.cancel).toHaveBeenCalled();
  });

  it("stores an empty re-analysis when no parts are found", async () => {
    (fetch as jest.Mock).mockResolvedValueOnce(
      okResponse({ classification_mm: null, confidence: 0.1 }),
    );

    await reanalyzePhoto(PHOTO);

    expect(updatePhotoReanalysis).toHaveBeenCalledWith(
      "photo-1",
      null,
      expect.any(Number),
    );
  });

  it("retries a server error once", async () => {
    (fetch as jest.Mock)
      .mockResolvedValueOnce(errorResponse(503))
      .mockResolvedValueOnce(okResponse(PER_PAD_METADATA));

    await reanalyzePhoto(PHOTO);

    expect(fetch).toHaveBeenCalledTimes(2);
    expect(updatePhotoReanalysis).toHaveBeenCalledTimes(1);
  });

  it("does not retry a client error and stores nothing", async () => {
    (fetch as jest.Mock).mockResolvedValueOnce(errorResponse(400));

    await expect(reanalyzePhoto(PHOTO)).rejects.toBeInstanceOf(HttpError);

    expect(fetch).toHaveBeenCalledTimes(1);
    expect(updatePhotoReanalysis).not.toHaveBeenCalled();
    expect(mockFiles.deleted).toContain(UPLOAD_COPY);
  });

  it("does not retry a timed-out request", async () => {
    (fetch as jest.Mock).mockRejectedValueOnce(
      Object.assign(new Error("Aborted"), { name: "AbortError" }),
    );

    await expect(reanalyzePhoto(PHOTO)).rejects.toThrow("Aborted");

    expect(fetch).toHaveBeenCalledTimes(1);
    expect(updatePhotoReanalysis).not.toHaveBeenCalled();
  });

  it("fails without a request when the photo file is gone", async () => {
    mockFiles.existing.clear();

    await expect(reanalyzePhoto(PHOTO)).rejects.toThrow("Photo file is missing");

    expect(fetch).not.toHaveBeenCalled();
  });

  it("shares one request between concurrent calls for a photo", async () => {
    (fetch as jest.Mock).mockResolvedValueOnce(okResponse(PER_PAD_METADATA));

    await Promise.all([reanalyzePhoto(PHOTO), reanalyzePhoto(PHOTO)]);

    expect(fetch).toHaveBeenCalledTimes(1);
    expect(updatePhotoReanalysis).toHaveBeenCalledTimes(1);
  });
});
