import { Storage } from "expo-sqlite/kv-store";
import {
  loadBrakePadsExpanded,
  saveBrakePadsExpanded,
} from "../utils/preferences";

// expo-sqlite/kv-store is an in-memory store here (jest.setup.ts).
describe("brake pad section preference", () => {
  it("is collapsed until the user chooses", () => {
    expect(loadBrakePadsExpanded()).toBe(false);
  });

  it("keeps the last choice", () => {
    saveBrakePadsExpanded(true);
    expect(loadBrakePadsExpanded()).toBe(true);

    saveBrakePadsExpanded(false);
    expect(loadBrakePadsExpanded()).toBe(false);
  });

  it("falls back to collapsed when the store can't be read", () => {
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    jest.mocked(Storage.getItemSync).mockImplementationOnce(() => {
      throw new Error("database is locked");
    });

    expect(loadBrakePadsExpanded()).toBe(false);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it("doesn't throw when the store can't be written", () => {
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    jest.mocked(Storage.setItemSync).mockImplementationOnce(() => {
      throw new Error("disk full");
    });

    expect(() => saveBrakePadsExpanded(true)).not.toThrow();
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});
