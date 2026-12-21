import { openDatabaseSync } from "expo-sqlite";

import { initializeDatabase } from "../db";

describe("database initialization", () => {
  it("migrates vehicle detail columns and seeds model autocomplete", () => {
    const sqlite = jest.mocked(openDatabaseSync).mock.results[0].value;

    initializeDatabase();

    const executedSql = sqlite.execSync.mock.calls
      .map(([statement]: [string]) => statement)
      .join("\n");
    expect(executedSql).toContain("ALTER TABLE sessions ADD COLUMN vin TEXT");
    expect(executedSql).toContain("ALTER TABLE sessions ADD COLUMN model TEXT");
    expect(executedSql).toContain(
      "ALTER TABLE sessions ADD COLUMN year INTEGER",
    );
    expect(executedSql).toContain(
      "ALTER TABLE sessions ADD COLUMN mileage REAL",
    );
    expect(executedSql).toContain(
      "ALTER TABLE sessions ADD COLUMN failure_reason TEXT",
    );
    expect(executedSql).toContain(
      "ALTER TABLE sessions ADD COLUMN failure_notes TEXT",
    );
    expect(executedSql).toContain(
      "ALTER TABLE sessions ADD COLUMN wheel_lock_key_location TEXT",
    );
    expect(executedSql).toContain(
      "ALTER TABLE sessions ADD COLUMN vehicle_location TEXT",
    );
    expect(executedSql).toContain(
      "ALTER TABLE sessions ADD COLUMN tire_year INTEGER",
    );
    expect(executedSql).toContain(
      "ALTER TABLE wheel_metadata ADD COLUMN outer_pad_mm REAL",
    );
    expect(executedSql).toContain(
      "ALTER TABLE wheel_metadata ADD COLUMN inner_pad_mm REAL",
    );
    expect(executedSql).toContain(
      "ALTER TABLE sessions ADD COLUMN tire_size TEXT",
    );
    expect(executedSql).toContain(
      "ALTER TABLE photos ADD COLUMN inner_classification_mm REAL",
    );
    expect(executedSql).toContain(
      "ALTER TABLE photos ADD COLUMN outer_confidence REAL",
    );
    expect(executedSql).toContain(
      "ALTER TABLE photos ADD COLUMN component_coordinates TEXT",
    );
    expect(executedSql).toContain(
      "ALTER TABLE photos ADD COLUMN inner_classification_text TEXT",
    );
    expect(executedSql).toContain(
      "ALTER TABLE photos ADD COLUMN outer_cut_off INTEGER",
    );
    expect(executedSql).toContain("CREATE TABLE IF NOT EXISTS vehicle_models");
    expect(executedSql).toContain("('Toyota', 'Camry')");
  });

  it("creates the inspection notes tables", () => {
    const sqlite = jest.mocked(openDatabaseSync).mock.results[0].value;

    initializeDatabase();

    const executedSql = sqlite.execSync.mock.calls
      .map(([statement]: [string]) => statement)
      .join("\n");
    expect(executedSql).toContain("CREATE TABLE IF NOT EXISTS notes (");
    expect(executedSql).toContain("CREATE TABLE IF NOT EXISTS note_photos (");
    expect(executedSql).toContain(
      "CREATE INDEX IF NOT EXISTS notes_session_id_idx ON notes(session_id)",
    );
    expect(executedSql).toContain(
      "CREATE INDEX IF NOT EXISTS note_photos_note_id_idx ON note_photos(note_id)",
    );
  });

  it("adds reanalyzed_at and drops the annotated-image column (Phase 40)", () => {
    const sqlite = jest.mocked(openDatabaseSync).mock.results[0].value;
    sqlite.execSync.mockClear();

    const result = initializeDatabase();

    const statements: string[] = sqlite.execSync.mock.calls.map(
      ([statement]: [string]) => statement,
    );
    const executedSql = statements.join("\n");
    expect(executedSql).toContain(
      "ALTER TABLE photos ADD COLUMN reanalyzed_at INTEGER",
    );
    expect(executedSql).toContain("ALTER TABLE photos DROP COLUMN processed_uri");
    expect(executedSql).not.toContain("ADD COLUMN processed_uri");
    const createPhotos = statements.find((statement) =>
      statement.includes("CREATE TABLE IF NOT EXISTS photos"),
    );
    expect(createPhotos).toContain("reanalyzed_at INTEGER");
    expect(createPhotos).not.toContain("processed_uri");
    expect(result).toEqual({ droppedProcessedUri: true });
  });

  it("reports nothing dropped once processed_uri is gone", () => {
    const sqlite = jest.mocked(openDatabaseSync).mock.results[0].value;
    const consoleError = jest.spyOn(console, "error").mockImplementation();
    sqlite.execSync.mockImplementation((statement: string) => {
      if (statement.includes("DROP COLUMN processed_uri")) {
        throw new Error("no such column: processed_uri");
      }
    });

    try {
      expect(initializeDatabase()).toEqual({ droppedProcessedUri: false });
      expect(consoleError).not.toHaveBeenCalledWith(
        expect.stringContaining("processed_uri"),
        expect.anything(),
      );
    } finally {
      sqlite.execSync.mockReset();
      consoleError.mockRestore();
    }
  });
});
