import { deleteLegacyProcessedImages } from "../services/capturedPhoto";

// Entries the photos directory lists
const mockEntries: unknown[] = [];

jest.mock("expo-file-system", () => {
  class File {
    name: string;
    failDelete: boolean;
    deleted = false;

    constructor(name: string, failDelete = false) {
      this.name = name;
      this.failDelete = failDelete;
    }

    delete() {
      if (this.failDelete) {
        throw new Error(`Unable to delete file:///photos/${this.name}`);
      }
      this.deleted = true;
    }
  }
  class Directory {
    exists = true;

    list() {
      return mockEntries;
    }
  }
  return { File, Directory, Paths: { document: "file:///document" } };
});

jest.mock("../services/api", () => ({ processPhoto: jest.fn() }));

const { File, Directory } = jest.requireMock("expo-file-system") as {
  File: new (name: string, failDelete?: boolean) => {
    name: string;
    deleted: boolean;
  };
  Directory: new (name: string) => unknown;
};

describe("deleteLegacyProcessedImages", () => {
  beforeEach(() => {
    mockEntries.length = 0;
  });

  it("deletes only the annotated copies saved next to photos", () => {
    const original = new File("ABC123_driver_front_1000.jpg");
    const annotated = new File("ABC123_driver_front_1000_processed.jpg");
    const annotatedUpper = new File("brake_2000_PROCESSED.JPG");
    const folder = new Directory("nested_processed.jpg");
    mockEntries.push(original, annotated, annotatedUpper, folder);
    const log = jest.spyOn(console, "log").mockImplementation();

    deleteLegacyProcessedImages();

    expect(original.deleted).toBe(false);
    expect(annotated.deleted).toBe(true);
    expect(annotatedUpper.deleted).toBe(true);
    expect(log).toHaveBeenCalledWith(
      "[photos] Deleted 2 annotated image(s), 0 failed",
    );
    log.mockRestore();
  });

  it("keeps going after a failed delete without logging file names", () => {
    const stuck = new File("ABC123_driver_rear_1000_processed.jpg", true);
    const next = new File("ABC123_passenger_rear_1000_processed.jpg");
    mockEntries.push(stuck, next);
    const warn = jest.spyOn(console, "warn").mockImplementation();

    deleteLegacyProcessedImages();

    expect(next.deleted).toBe(true);
    expect(warn).toHaveBeenCalledWith(
      "[photos] Deleted 1 annotated image(s), 1 failed",
    );
    expect(JSON.stringify(warn.mock.calls)).not.toContain("ABC123");
    warn.mockRestore();
  });
});
