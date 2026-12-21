import {
  decodeVin,
  isPlateScanResponse,
  isTireScanResponse,
  isVinScanResponse,
  toTireScanResponse,
  toPlateScanResult,
  toVinDetails,
  toVinScanResult,
  type VinScanResponse,
} from "../services/vehicleScan";

const validVinResponse: VinScanResponse = {
  vin: "4t1b11hkxku000001",
  make: " Toyota ",
  model: "Camry",
  year: 2019,
};

const VIN = "4T1B11HKXKU000001";

const vpicBody = {
  Count: 1,
  Results: [{ Make: "TOYOTA", Model: "Camry", ModelYear: "2019", Trim: "" }],
};

const noDetails = { make: null, model: null, year: null };

function jsonResponse(status: number, body: unknown) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  };
}

async function resolveWithTimers<T>(pending: Promise<T>): Promise<T> {
  await jest.runAllTimersAsync();
  return pending;
}

const mockFetch = jest.fn();
let warnSpy: jest.SpyInstance;

beforeEach(() => {
  mockFetch.mockReset();
  globalThis.fetch = mockFetch as unknown as typeof fetch;
  warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => warnSpy.mockRestore());

describe("plate scan", () => {
  it("accepts a plate response, including a null plate", () => {
    expect(isPlateScanResponse({ licensePlate: "ABC1234" })).toBe(true);
    expect(isPlateScanResponse({ licensePlate: null })).toBe(true);
  });

  it("rejects responses that do not match the contract", () => {
    expect(isPlateScanResponse(null)).toBe(false);
    expect(isPlateScanResponse({})).toBe(false);
    expect(isPlateScanResponse({ licensePlate: 1234 })).toBe(false);
    expect(isPlateScanResponse({ plate: "ABC1234" })).toBe(false);
  });

  it("returns only the normalized plate, dropping any vehicle details", () => {
    const response = {
      licensePlate: "abc-1234",
      make: "Toyota",
      model: "Camry",
      year: 2019,
      vin: "4T1B11HKXKU000001",
    };

    expect(isPlateScanResponse(response)).toBe(true);
    expect(toPlateScanResult(response)).toEqual({ licensePlate: "ABC1234" });
  });

  it("returns null when no valid plate was read", () => {
    expect(toPlateScanResult({ licensePlate: null })).toBeNull();
    expect(toPlateScanResult({ licensePlate: "TOO-LONG-PLATE" })).toBeNull();
  });
});

describe("VIN scan", () => {
  it("accepts a complete response, including null details", () => {
    expect(isVinScanResponse(validVinResponse)).toBe(true);
    expect(
      isVinScanResponse({ vin: null, make: null, model: null, year: null }),
    ).toBe(true);
  });

  it("rejects responses that do not match the contract", () => {
    expect(isVinScanResponse(null)).toBe(false);
    expect(isVinScanResponse({})).toBe(false);
    expect(isVinScanResponse({ ...validVinResponse, year: "2019" })).toBe(
      false,
    );
    expect(isVinScanResponse({ ...validVinResponse, year: 2019.5 })).toBe(
      false,
    );
    expect(isVinScanResponse({ ...validVinResponse, make: 42 })).toBe(false);

    const { model: _model, ...missingModel } = validVinResponse;
    expect(isVinScanResponse(missingModel)).toBe(false);
  });

  it("normalizes the VIN and vehicle details", () => {
    expect(toVinScanResult(validVinResponse)).toEqual({
      vin: "4T1B11HKXKU000001",
      make: "Toyota",
      model: "Camry",
      year: 2019,
    });
  });

  it("keeps the VIN but nulls details that fail validation", () => {
    expect(
      toVinScanResult({ ...validVinResponse, make: "  ", model: "", year: 19 }),
    ).toEqual({
      vin: "4T1B11HKXKU000001",
      make: null,
      model: null,
      year: null,
    });
  });

  it("returns null when no valid VIN was read", () => {
    expect(toVinScanResult({ ...validVinResponse, vin: null })).toBeNull();
    expect(toVinScanResult({ ...validVinResponse, vin: "SHORTVIN" })).toBeNull();
  });
});

describe("vPIC VIN decode", () => {
  it("reads make, model and year in the catalog's spelling", () => {
    expect(toVinDetails(vpicBody)).toEqual({
      make: "Toyota",
      model: "Camry",
      year: 2019,
    });
    expect(
      toVinDetails({ Results: [{ Make: "BMW", Model: "X5", ModelYear: "2021" }] }),
    ).toEqual({ make: "BMW", model: "X5", year: 2021 });
  });

  it("keeps values the catalog does not know as vPIC sent them", () => {
    expect(
      toVinDetails({
        Results: [{ Make: "FREIGHTLINER", Model: "Cascadia", ModelYear: "2020" }],
      }),
    ).toEqual({ make: "FREIGHTLINER", model: "Cascadia", year: 2020 });
  });

  it("nulls empty, non-string and oversized fields", () => {
    expect(
      toVinDetails({
        Results: [{ Make: "  ", Model: 42, ModelYear: "20" }],
      }),
    ).toEqual(noDetails);
    expect(
      toVinDetails({ Results: [{ Make: "X".repeat(51), Model: "Camry" }] }),
    ).toEqual({ make: null, model: "Camry", year: null });
  });

  it("returns no details for a malformed body", () => {
    expect(toVinDetails(null)).toEqual(noDetails);
    expect(toVinDetails("TOYOTA")).toEqual(noDetails);
    expect(toVinDetails({})).toEqual(noDetails);
    expect(toVinDetails({ Results: [] })).toEqual(noDetails);
    expect(toVinDetails({ Results: ["TOYOTA"] })).toEqual(noDetails);
  });

  it("requests the encoded VIN from vPIC over HTTPS", async () => {
    mockFetch.mockResolvedValue(jsonResponse(200, vpicBody));

    await expect(decodeVin(VIN)).resolves.toEqual({
      make: "Toyota",
      model: "Camry",
      year: 2019,
    });
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(mockFetch.mock.calls[0][0]).toBe(
      `https://vpic.nhtsa.dot.gov/api/vehicles/DecodeVinValues/${VIN}?format=json`,
    );
  });

  it("retries a server error once, then resolves no details", async () => {
    mockFetch.mockResolvedValue(jsonResponse(503, {}));

    await expect(decodeVin(VIN)).resolves.toEqual(noDetails);
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  it("does not retry a client error", async () => {
    mockFetch.mockResolvedValue(jsonResponse(400, {}));

    await expect(decodeVin(VIN)).resolves.toEqual(noDetails);
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it("resolves no details on a network error without logging the VIN", async () => {
    mockFetch.mockRejectedValue(
      new TypeError(
        `Network request failed: https://vpic.nhtsa.dot.gov/api/vehicles/DecodeVinValues/${VIN}`,
      ),
    );

    await expect(decodeVin(VIN)).resolves.toEqual(noDetails);
    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(warnSpy.mock.calls)).not.toContain(VIN);
  });
});

// The mock switch is read when the module loads, so each test loads a fresh copy.
function loadService(env: { mock?: string } = {}) {
  if (env.mock === undefined) delete process.env.EXPO_PUBLIC_VEHICLE_SCAN_MOCK;
  else process.env.EXPO_PUBLIC_VEHICLE_SCAN_MOCK = env.mock;

  let service!: typeof import("../services/vehicleScan");
  let api!: typeof import("../services/api");
  jest.isolateModules(() => {
    jest.doMock("expo-file-system", () => ({
      File: class MockFile extends Blob {
        uri: string;
        constructor(uri: string) {
          super([], { type: "image/jpeg" });
          this.uri = uri;
        }
      },
      Directory: class {},
      Paths: { document: "file:///document/" },
    }));
    service = require("../services/vehicleScan");
    api = require("../services/api");
  });
  return { service, apiBaseUrl: api.API_BASE_URL };
}

afterEach(() => {
  delete process.env.EXPO_PUBLIC_VEHICLE_SCAN_MOCK;
});

describe("mock scans (EXPO_PUBLIC_VEHICLE_SCAN_MOCK=true)", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it("resolves the normalized mock plate without calling the backend", async () => {
    const { service } = loadService({ mock: "true" });

    await expect(
      resolveWithTimers(service.scanLicensePlate("file:///tmp/plate.jpg")),
    ).resolves.toEqual({ licensePlate: "ABC1234", bestGuess: "ABC1234", stacked: false });
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("fills the mock VIN's details from vPIC", async () => {
    const { service } = loadService({ mock: "true" });
    mockFetch.mockResolvedValue(jsonResponse(200, vpicBody));

    await expect(
      resolveWithTimers(service.scanVin("file:///tmp/vin.jpg")),
    ).resolves.toEqual({ vin: VIN, make: "Toyota", model: "Camry", year: 2019 });
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });
});

describe("scoring service scan requests", () => {
  it("calls the backend by default, even if the mock flag is not exactly true", async () => {
    const { service, apiBaseUrl } = loadService({ mock: "1" });
    mockFetch.mockResolvedValue(jsonResponse(200, { licensePlate: "ABC1234" }));

    await service.scanLicensePlate("file:///tmp/plate.jpg");

    expect(mockFetch.mock.calls[0][0]).toBe(`${apiBaseUrl}/scan/plate`);
  });

  it("posts the plate photo and returns only the plate", async () => {
    const { service, apiBaseUrl } = loadService();
    mockFetch.mockResolvedValue(
      jsonResponse(200, { licensePlate: "abc 1234", make: "Toyota" }),
    );

    await expect(
      service.scanLicensePlate("file:///tmp/plate.jpg"),
    ).resolves.toEqual({ licensePlate: "ABC1234", bestGuess: "ABC1234", stacked: false });

    const [url, init] = mockFetch.mock.calls[0];
    expect(url).toBe(`${apiBaseUrl}/scan/plate`);
    expect(url.startsWith("https://")).toBe(true);
    expect(init.method).toBe("POST");
    expect(init.body).toBeInstanceOf(FormData);
  });

  it("returns the best guess when the read failed the plate check", async () => {
    const { service } = loadService();
    mockFetch.mockResolvedValue(
      jsonResponse(200, { licensePlate: null, bestGuess: "boooo" }),
    );

    await expect(
      service.scanLicensePlate("file:///tmp/plate.jpg"),
    ).resolves.toEqual({ licensePlate: null, bestGuess: "BOOOO", stacked: false });
  });

  it("sends stacked=true only for plates with stacked letters", async () => {
    const { service } = loadService();
    mockFetch.mockImplementation(async () =>
      jsonResponse(200, { licensePlate: "WS1234" }),
    );

    await service.scanLicensePlate("file:///tmp/plate.jpg", true);
    await service.scanLicensePlate("file:///tmp/plate.jpg");

    expect((mockFetch.mock.calls[0][1].body as FormData).get("stacked")).toBe("true");
    expect((mockFetch.mock.calls[1][1].body as FormData).get("stacked")).toBeNull();
  });

  it("sends where the photo was tapped", async () => {
    const { service } = loadService();
    mockFetch.mockResolvedValue(
      jsonResponse(200, { licensePlate: "WS1234", bestGuess: "WS1234", stacked: true }),
    );

    await expect(
      service.scanLicensePlate("file:///tmp/plate.jpg", false, 0.25),
    ).resolves.toEqual({ licensePlate: "WS1234", bestGuess: "WS1234", stacked: true });
    const body = mockFetch.mock.calls[0][1].body as FormData;
    expect(body.get("tap_x")).toBe("0.25");
    expect(body.get("stacked")).toBeNull();
  });

  it("posts the VIN photo, then decodes the scanned VIN with vPIC", async () => {
    const { service, apiBaseUrl } = loadService();
    mockFetch
      .mockResolvedValueOnce(jsonResponse(200, { vin: VIN, ...noDetails }))
      .mockResolvedValueOnce(jsonResponse(200, vpicBody));

    await expect(service.scanVin("file:///tmp/vin.jpg")).resolves.toEqual({
      vin: VIN,
      make: "Toyota",
      model: "Camry",
      year: 2019,
    });
    expect(mockFetch.mock.calls[0][0]).toBe(`${apiBaseUrl}/scan/vin`);
    expect(mockFetch.mock.calls[1][0]).toContain(
      `/vehicles/DecodeVinValues/${VIN}?format=json`,
    );
  });

  it("keeps details the scan returned and fills only the null ones", async () => {
    const { service } = loadService();
    mockFetch
      .mockResolvedValueOnce(
        jsonResponse(200, { vin: VIN, make: "Lexus", model: null, year: null }),
      )
      .mockResolvedValueOnce(jsonResponse(200, vpicBody));

    await expect(service.scanVin("file:///tmp/vin.jpg")).resolves.toEqual({
      vin: VIN,
      make: "Lexus",
      model: "Camry",
      year: 2019,
    });
  });

  it("skips vPIC when the scan returned every detail", async () => {
    const { service } = loadService();
    mockFetch.mockResolvedValueOnce(
      jsonResponse(200, { vin: VIN, make: "Toyota", model: "Camry", year: 2019 }),
    );

    await service.scanVin("file:///tmp/vin.jpg");
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it("still resolves the scanned VIN when the decode fails", async () => {
    const { service } = loadService();
    mockFetch
      .mockResolvedValueOnce(jsonResponse(200, { vin: VIN, ...noDetails }))
      .mockRejectedValue(new TypeError("Network request failed"));

    await expect(service.scanVin("file:///tmp/vin.jpg")).resolves.toEqual({
      vin: VIN,
      ...noDetails,
    });
  });

  it("does not call vPIC when no valid VIN was read", async () => {
    const { service } = loadService();
    mockFetch.mockResolvedValueOnce(jsonResponse(200, { vin: null, ...noDetails }));

    await expect(service.scanVin("file:///tmp/vin.jpg")).resolves.toBeNull();
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it("retries server errors, then succeeds", async () => {
    const { service } = loadService();
    mockFetch
      .mockResolvedValueOnce(jsonResponse(503, {}))
      .mockResolvedValueOnce(jsonResponse(200, { licensePlate: "ABC1234" }));

    await expect(
      service.scanLicensePlate("file:///tmp/plate.jpg"),
    ).resolves.toEqual({ licensePlate: "ABC1234", bestGuess: "ABC1234", stacked: false });
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  it("rejects after repeated server errors", async () => {
    const { service } = loadService();
    mockFetch.mockResolvedValue(jsonResponse(502, {}));

    await expect(
      service.scanLicensePlate("file:///tmp/plate.jpg"),
    ).rejects.toThrow("Vehicle scan failed: HTTP 502");
    expect(mockFetch).toHaveBeenCalledTimes(3);
  });

  it("does not retry client errors", async () => {
    const { service } = loadService();
    mockFetch.mockResolvedValue(jsonResponse(413, {}));

    await expect(service.scanVin("file:///tmp/vin.jpg")).rejects.toThrow(
      "HTTP 413",
    );
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it("returns null for a body that does not match the contract", async () => {
    const { service } = loadService();
    mockFetch.mockResolvedValue(jsonResponse(200, "not json object"));

    await expect(
      service.scanLicensePlate("file:///tmp/plate.jpg"),
    ).resolves.toBeNull();
  });
});

describe("tire and DOT scans", () => {
  const IMAGE = "data:image/jpeg;base64,/9j/4AAQ";
  const field = (value: string | null, confirmed = true, image: string | null = null) => ({
    value,
    confirmed,
    image,
    clock: null,
  });
  const empty = field(null, false);
  const tire = {
    brand: field(" Kenda ", true, IMAGE),
    model: field("VEZDA UHP A/S"),
    size: field("225/45zr17"),
    loadSpeed: field("94w"),
    dateCode: field("2325", false, IMAGE),
  };

  it("accepts the tire contract, including nulls", () => {
    expect(isTireScanResponse(tire)).toBe(true);
    expect(
      isTireScanResponse({
        brand: empty, model: empty, size: empty, loadSpeed: empty, dateCode: empty,
      }),
    ).toBe(true);
  });

  it("rejects bodies that do not match", () => {
    expect(isTireScanResponse({ brand: "Kenda" })).toBe(false);
    expect(isTireScanResponse({ ...tire, size: { value: "225/45R17" } })).toBe(false);
    expect(isTireScanResponse({ ...tire, dateCode: undefined })).toBe(false);
  });

  it("takes a clock position from 1 to 12, or none", () => {
    expect(isTireScanResponse({ ...tire, size: { ...field("225/45ZR17"), clock: 7 } })).toBe(true);
    expect(isTireScanResponse({ ...tire, size: { ...field("225/45ZR17"), clock: null } })).toBe(true);
    expect(isTireScanResponse({ ...tire, size: { ...field("225/45ZR17"), clock: 13 } })).toBe(false);
    expect(isTireScanResponse({ ...tire, size: { ...field("225/45ZR17"), clock: "7" } })).toBe(false);
  });

  it("only takes review images inline, never a URL to fetch", () => {
    expect(isTireScanResponse({ ...tire, brand: field("Kenda", true, "https://example.com/x.jpg") })).toBe(false);
    expect(isTireScanResponse({ ...tire, size: field("225/45R17", true, "file:///etc/passwd") })).toBe(false);
  });

  it("trims a tire read and upper-cases the size", () => {
    expect(toTireScanResponse(tire)).toEqual({
      ...tire,
      brand: field("Kenda", true, IMAGE),
      size: field("225/45ZR17"),
      loadSpeed: field("94W"),
    });
  });

  it("keeps a tire read that read nothing, for the review's close-ups", () => {
    expect(
      toTireScanResponse({
        brand: field(" "), model: empty, size: empty, loadSpeed: empty, dateCode: empty,
      }),
    ).toEqual({
      brand: { ...empty, value: null }, model: empty, size: empty, loadSpeed: empty, dateCode: empty,
    });
  });

  it("posts the tire photo to /scan/tire", async () => {
    const { service, apiBaseUrl } = loadService();
    mockFetch.mockResolvedValue(jsonResponse(200, tire));

    await expect(service.scanTire("file:///tmp/tire.jpg")).resolves.toEqual(
      expect.objectContaining({ brand: field("Kenda", true, IMAGE) }),
    );
    expect(mockFetch.mock.calls[0][0]).toBe(`${apiBaseUrl}/scan/tire`);
  });

  it("posts a close-up of one tire value to /scan/tire/{field}", async () => {
    const { service, apiBaseUrl } = loadService();
    mockFetch.mockResolvedValue(jsonResponse(200, field(" 225/45zr17 ", true, IMAGE)));

    await expect(service.scanTireField("file:///tmp/size.jpg", "size")).resolves.toEqual(
      field("225/45ZR17", true, IMAGE),
    );
    const [url, init] = mockFetch.mock.calls[0];
    expect(url).toBe(`${apiBaseUrl}/scan/tire/size`);
    // Framed by the arc guide, so the server straightens it first.
    expect([...(init.body as FormData).entries()]).toEqual([
      ["file", expect.anything()],
      ["guide", "arc"],
    ]);

    mockFetch.mockResolvedValue(jsonResponse(200, field("2325", false, IMAGE)));
    await expect(service.scanTireField("file:///tmp/dot.jpg", "dateCode")).resolves.toEqual(
      field("2325", false, IMAGE),
    );
    expect(mockFetch.mock.calls[1][0]).toBe(`${apiBaseUrl}/scan/tire/dateCode`);
  });

  it("returns null when a close-up read nothing or the body does not match", async () => {
    const { service } = loadService();
    mockFetch.mockResolvedValueOnce(jsonResponse(200, empty));
    await expect(service.scanTireField("file:///tmp/model.jpg", "model")).resolves.toBeNull();

    mockFetch.mockResolvedValueOnce(jsonResponse(200, { value: "Kenda" }));
    await expect(service.scanTireField("file:///tmp/brand.jpg", "brand")).resolves.toBeNull();
  });
});
