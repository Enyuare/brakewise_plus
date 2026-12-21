/**
 * Database Initialization
 *
 * Sets up expo-sqlite with Drizzle ORM.
 * Tables are created at runtime via initializeDatabase().
 */

import { drizzle } from "drizzle-orm/expo-sqlite";
import { openDatabaseSync } from "expo-sqlite";
import * as schema from "./schema";
import { COMMON_VEHICLE_MODELS } from "./vehicleCatalog";

const DATABASE_NAME = "inspection-bay.db";

// Open the SQLite database
const expoDb = openDatabaseSync(DATABASE_NAME);

// Create Drizzle instance with schema
export const db = drizzle(expoDb, { schema });

/**
 * Initialize database tables.
 * Call once at app startup. `droppedProcessedUri` is true on the one launch
 * that removed the old annotated-image column (delete those files then).
 */
export function initializeDatabase(): { droppedProcessedUri: boolean } {
  // Create sessions table
  expoDb.execSync(`
    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      license_plate TEXT NOT NULL,
      identifier TEXT,
      vin TEXT,
      make TEXT,
      model TEXT,
      year INTEGER,
      mileage REAL,
      failure_reason TEXT,
      failure_notes TEXT,
      failure_wheels TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      deleted_at INTEGER,
      wheel_lock_key_location TEXT,
      vehicle_location TEXT,
      tire_make TEXT,
      tire_model TEXT,
      tire_year INTEGER,
      tire_size TEXT
    );
  `);

  // Create sessions index
  expoDb.execSync(`
    CREATE INDEX IF NOT EXISTS sessions_license_plate_idx ON sessions(license_plate);
  `);

  // Create photos table
  expoDb.execSync(`
    CREATE TABLE IF NOT EXISTS photos (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL,
      wheel_location TEXT NOT NULL,
      local_uri TEXT NOT NULL,
      output_gcs_url TEXT,
      classification REAL,
      classification_text TEXT,
      classification_mm REAL,
      confidence REAL,
      inner_classification REAL,
      inner_classification_mm REAL,
      inner_confidence REAL,
      inner_classification_text TEXT,
      inner_cut_off INTEGER,
      outer_classification REAL,
      outer_classification_mm REAL,
      outer_confidence REAL,
      outer_classification_text TEXT,
      outer_cut_off INTEGER,
      component_coordinates TEXT,
      reanalyzed_at INTEGER,
      target_distance_mm REAL,
      distance_message TEXT NOT NULL DEFAULT 'Distance unavailable: captured before laser diagnostics.',
      status TEXT NOT NULL,
      score INTEGER,
      reason TEXT,
      error TEXT,
      retake_attempts INTEGER DEFAULT 0,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL DEFAULT 0,
      deleted_at INTEGER
    );
  `);

  // Add deleted_at column if it doesn't exist (migration for existing installs)
  try {
    expoDb.execSync(`ALTER TABLE photos ADD COLUMN deleted_at INTEGER;`);
  } catch {
    // Column already exists, ignore
  }

  // Add retake_attempts column if it doesn't exist (migration for existing installs)
  try {
    expoDb.execSync(
      `ALTER TABLE photos ADD COLUMN retake_attempts INTEGER DEFAULT 0;`
    );
  } catch {
    // Column already exists, ignore
  }

  // Add output_gcs_url column if it doesn't exist (migration for existing installs)
  try {
    expoDb.execSync(`ALTER TABLE photos ADD COLUMN output_gcs_url TEXT;`);
  } catch {
    // Column already exists, ignore
  }

  // Add raw scoring metadata columns if they don't exist
  try {
    expoDb.execSync(`ALTER TABLE photos ADD COLUMN classification REAL;`);
  } catch {
    // Column already exists, ignore
  }
  try {
    expoDb.execSync(`ALTER TABLE photos ADD COLUMN classification_text TEXT;`);
  } catch {
    // Column already exists, ignore
  }
  try {
    expoDb.execSync(`ALTER TABLE photos ADD COLUMN classification_mm REAL;`);
  } catch {
    // Column already exists, ignore
  }
  try {
    expoDb.execSync(`ALTER TABLE photos ADD COLUMN confidence REAL;`);
  } catch {
    // Column already exists, ignore
  }
  try {
    expoDb.execSync(`ALTER TABLE photos ADD COLUMN target_distance_mm REAL;`);
  } catch {
    // Column already exists, ignore
  }
  try {
    expoDb.execSync(
      `ALTER TABLE photos ADD COLUMN distance_message TEXT NOT NULL DEFAULT 'Distance unavailable: captured before laser diagnostics.';`
    );
  } catch {
    // Column already exists, ignore
  }

  // Add per-pad result and part location columns if they don't exist
  for (const column of [
    "inner_classification REAL",
    "inner_classification_mm REAL",
    "inner_confidence REAL",
    "outer_classification REAL",
    "outer_classification_mm REAL",
    "outer_confidence REAL",
    "component_coordinates TEXT",
    "inner_classification_text TEXT",
    "inner_cut_off INTEGER",
    "outer_classification_text TEXT",
    "outer_cut_off INTEGER",
  ]) {
    try {
      expoDb.execSync(`ALTER TABLE photos ADD COLUMN ${column};`);
    } catch {
      // Column already exists, ignore
    }
  }

  // Phase 40: re-analyzed per-pad results (older photos, on demand)
  try {
    expoDb.execSync(`ALTER TABLE photos ADD COLUMN reanalyzed_at INTEGER;`);
  } catch (error) {
    if (!String(error).includes("duplicate column")) {
      console.error("[db] Failed to add photos.reanalyzed_at column:", error);
    }
  }

  // Phase 40: the scoring service's annotated image is no longer kept or
  // shown. Drop its column; the caller deletes the files when this succeeds,
  // so that runs once.
  let droppedProcessedUri = false;
  try {
    expoDb.execSync(`ALTER TABLE photos DROP COLUMN processed_uri;`);
    droppedProcessedUri = true;
  } catch (error) {
    if (!String(error).includes("no such column")) {
      console.error("[db] Failed to drop photos.processed_uri column:", error);
    }
  }

  // Create photos indexes
  expoDb.execSync(`
    CREATE INDEX IF NOT EXISTS photos_session_id_idx ON photos(session_id);
  `);
  expoDb.execSync(`
    CREATE INDEX IF NOT EXISTS photos_wheel_location_idx ON photos(wheel_location);
  `);

  // Add Phase 35 columns to sessions (vehicle handling details, tire info)
  for (const column of [
    "wheel_lock_key_location TEXT",
    "vehicle_location TEXT",
    "tire_make TEXT",
    "tire_model TEXT",
    "tire_year INTEGER",
    "tire_size TEXT",
    "failure_wheels TEXT",
  ]) {
    try {
      expoDb.execSync(`ALTER TABLE sessions ADD COLUMN ${column};`);
    } catch (error) {
      if (!String(error).includes("duplicate column")) {
        console.error(`[db] Failed to add sessions.${column} column:`, error);
      }
    }
  }

  // Add Phase 23 columns to sessions (background sync)
  try {
    expoDb.execSync(`ALTER TABLE sessions ADD COLUMN is_complete INTEGER DEFAULT 0;`);
  } catch {
    // Column already exists, ignore
  }
  try {
    expoDb.execSync(`ALTER TABLE sessions ADD COLUMN last_synced_at INTEGER;`);
  } catch {
    // Column already exists, ignore
  }
  try {
    expoDb.execSync(`ALTER TABLE sessions ADD COLUMN latitude REAL;`);
  } catch {
    // Column already exists, ignore
  }
  try {
    expoDb.execSync(`ALTER TABLE sessions ADD COLUMN longitude REAL;`);
  } catch {
    // Column already exists, ignore
  }
  try {
    expoDb.execSync(`ALTER TABLE sessions ADD COLUMN geo_hash TEXT;`);
  } catch {
    // Column already exists, ignore
  }

  // Photo-level change tracking. Sync compares photos.updated_at against
  // sessions.last_synced_at, so in-place photo mutations (scoring, retries)
  // re-dirty their session. Runs after the sessions columns above because the
  // recovery statement needs last_synced_at to exist. The ALTER throws on every
  // startup after the first, so the backfill and recovery run exactly once.
  try {
    expoDb.execSync(
      `ALTER TABLE photos ADD COLUMN updated_at INTEGER NOT NULL DEFAULT 0;`
    );
    // Preserve existing clean/dirty state for rows that predate the column.
    expoDb.execSync(`UPDATE photos SET updated_at = created_at;`);
    // Recover inspections already synced from a partial snapshot: replay recent
    // completed sessions once. /metadata upserts by session id, so this is safe.
    expoDb.execSync(`
      UPDATE sessions
      SET last_synced_at = NULL
      WHERE is_complete = 1
        AND deleted_at IS NULL
        AND last_synced_at IS NOT NULL
        AND created_at > ${Date.now() - 30 * 24 * 60 * 60 * 1000};
    `);
  } catch {
    // Column already exists — backfill and recovery already ran.
  }

  // Create wheel_metadata table
  expoDb.execSync(`
    CREATE TABLE IF NOT EXISTS wheel_metadata (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id TEXT NOT NULL,
      wheel_location TEXT NOT NULL,
      brake_lining_mm REAL,
      outer_pad_mm REAL,
      inner_pad_mm REAL,
      outer_tread_mm REAL,
      center_tread_mm REAL,
      inner_tread_mm REAL,
      is_invalid INTEGER DEFAULT 0,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      UNIQUE(session_id, wheel_location)
    );
  `);

  try {
    expoDb.execSync(
      `ALTER TABLE wheel_metadata ADD COLUMN is_invalid INTEGER DEFAULT 0;`
    );
  } catch {
    // Column already exists, ignore
  }

  try {
    expoDb.execSync(`ALTER TABLE wheel_metadata ADD COLUMN outer_tread_mm REAL;`);
  } catch {
    // Column already exists, ignore
  }
  try {
    expoDb.execSync(`ALTER TABLE wheel_metadata ADD COLUMN center_tread_mm REAL;`);
  } catch {
    // Column already exists, ignore
  }
  try {
    expoDb.execSync(`ALTER TABLE wheel_metadata ADD COLUMN inner_tread_mm REAL;`);
  } catch {
    // Column already exists, ignore
  }
  // Phase 35: outer and inner pad thickness per wheel (as on the web dashboard)
  for (const column of ["outer_pad_mm", "inner_pad_mm"]) {
    try {
      expoDb.execSync(`ALTER TABLE wheel_metadata ADD COLUMN ${column} REAL;`);
    } catch (error) {
      if (!String(error).includes("duplicate column")) {
        console.error(`[db] Failed to add wheel_metadata.${column} column:`, error);
      }
    }
  }

  // Add optional vehicle identity/detail columns to existing session databases.
  try {
    expoDb.execSync(`ALTER TABLE sessions ADD COLUMN identifier TEXT;`);
  } catch {
    // Column already exists, ignore
  }
  try {
    expoDb.execSync(`ALTER TABLE sessions ADD COLUMN make TEXT;`);
  } catch {
    // Column already exists, ignore
  }
  try {
    expoDb.execSync(`ALTER TABLE sessions ADD COLUMN vin TEXT;`);
  } catch {
    // Column already exists, ignore
  }
  try {
    expoDb.execSync(`ALTER TABLE sessions ADD COLUMN model TEXT;`);
  } catch {
    // Column already exists, ignore
  }
  try {
    expoDb.execSync(`ALTER TABLE sessions ADD COLUMN year INTEGER;`);
  } catch (error) {
    if (!String(error).includes("duplicate column")) {
      console.error("[db] Failed to add sessions.year column:", error);
    }
  }
  try {
    expoDb.execSync(`ALTER TABLE sessions ADD COLUMN mileage REAL;`);
  } catch {
    // Column already exists, ignore
  }
  try {
    expoDb.execSync(`ALTER TABLE sessions ADD COLUMN failure_reason TEXT;`);
  } catch {
    // Column already exists, ignore
  }
  try {
    expoDb.execSync(`ALTER TABLE sessions ADD COLUMN failure_notes TEXT;`);
  } catch {
    // Column already exists, ignore
  }

  // Phase 36: ad-hoc inspection notes, each with optional photos
  expoDb.execSync(`
    CREATE TABLE IF NOT EXISTS notes (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL,
      body TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      deleted_at INTEGER,
      synced_at INTEGER,
      sync_error TEXT
    );
  `);
  expoDb.execSync(`
    CREATE INDEX IF NOT EXISTS notes_session_id_idx ON notes(session_id);
  `);
  expoDb.execSync(`
    CREATE TABLE IF NOT EXISTS note_photos (
      id TEXT PRIMARY KEY,
      note_id TEXT NOT NULL,
      local_uri TEXT NOT NULL,
      gcs_uri TEXT,
      created_at INTEGER NOT NULL,
      deleted_at INTEGER
    );
  `);
  expoDb.execSync(`
    CREATE INDEX IF NOT EXISTS note_photos_note_id_idx ON note_photos(note_id);
  `);

  // Phase 24: Create vehicle_makes lookup table and seed with common makes
  expoDb.execSync(`
    CREATE TABLE IF NOT EXISTS vehicle_makes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE
    );
  `);

  expoDb.execSync(`
    INSERT OR IGNORE INTO vehicle_makes (name) VALUES
      ('Acura'), ('Alfa Romeo'), ('Aston Martin'), ('Audi'),
      ('Bentley'), ('BMW'), ('Buick'),
      ('Cadillac'), ('Chevrolet'), ('Chrysler'),
      ('Dodge'),
      ('Ferrari'), ('Fiat'), ('Ford'),
      ('Genesis'), ('GMC'),
      ('Honda'), ('Hyundai'),
      ('Infiniti'),
      ('Jaguar'), ('Jeep'),
      ('Kia'),
      ('Lamborghini'), ('Land Rover'), ('Lexus'), ('Lincoln'), ('Lucid'),
      ('Maserati'), ('Mazda'), ('McLaren'), ('Mercedes-Benz'), ('Mini'), ('Mitsubishi'),
      ('Nissan'),
      ('Polestar'), ('Porsche'),
      ('Ram'), ('Rivian'), ('Rolls-Royce'),
      ('Subaru'),
      ('Tesla'), ('Toyota'),
      ('Volkswagen'), ('Volvo');
  `);

  expoDb.execSync(`
    CREATE TABLE IF NOT EXISTS vehicle_models (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      make TEXT NOT NULL,
      name TEXT NOT NULL,
      UNIQUE(make, name)
    );
  `);

  const vehicleModelValues = COMMON_VEHICLE_MODELS.map(
    ([make, model]) =>
      `('${make.replace(/'/g, "''")}', '${model.replace(/'/g, "''")}')`,
  ).join(",\n");
  expoDb.execSync(`
    INSERT OR IGNORE INTO vehicle_models (make, name) VALUES
      ${vehicleModelValues};
  `);

  return { droppedProcessedUri };
}

// Re-export schema types for convenience
export type {
  Session,
  Photo,
  WheelMetadata,
  InsertWheelMetadata,
  VehicleMake,
  VehicleModel,
  Note,
  NotePhoto,
} from "./schema";
