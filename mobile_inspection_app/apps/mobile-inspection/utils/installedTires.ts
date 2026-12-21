import { Storage } from "expo-sqlite/kv-store";

import type { WheelLocation } from "../db/types";
import { WHEEL_LOCATIONS } from "../constants/wheels";
import type { TreadDepthsMm } from "./treadDepth";

// Installed tires (Phase 43), still a proof of concept on the data side: the
// new tires are kept on the device only, in expo-sqlite's key-value store (one
// JSON value per inspection), not in the inspection database. They are never
// synced, and dropping the feature leaves no schema behind.

/** The new tires' details: one set for all four wheels. */
export interface InstalledTireDetails {
  make: string | null;
  model: string | null;
  /** The year from the DOT date code, like the current tires' DOT Year. */
  dotYear: number | null;
  size: string | null;
}

export interface InstalledTires extends InstalledTireDetails {
  /** The tech said tires were installed, even before entering anything. */
  isAdded: boolean;
  /** Each wheel's new tire, in mm like `wheel_metadata`. */
  treadMm: Record<WheelLocation, TreadDepthsMm>;
}

const EMPTY_TREAD_DEPTHS: TreadDepthsMm = {
  outer: null,
  center: null,
  inner: null,
};

function storageKey(sessionId: string): string {
  return `installedTires:${sessionId}`;
}

function treadMmForEveryWheel(
  depthsFor: (wheel: WheelLocation) => TreadDepthsMm,
): Record<WheelLocation, TreadDepthsMm> {
  return Object.fromEntries(
    WHEEL_LOCATIONS.map((wheel) => [wheel, depthsFor(wheel)]),
  ) as Record<WheelLocation, TreadDepthsMm>;
}

export function emptyInstalledTires(): InstalledTires {
  return {
    isAdded: false,
    make: null,
    model: null,
    dotYear: null,
    size: null,
    treadMm: treadMmForEveryWheel(() => ({ ...EMPTY_TREAD_DEPTHS })),
  };
}

/** Every groove of every new tire, wheel by wheel. */
export function allInstalledTreadDepthsMm(
  installedTires: InstalledTires,
): (number | null)[] {
  return WHEEL_LOCATIONS.flatMap((wheel) =>
    Object.values(installedTires.treadMm[wheel]),
  );
}

/** Anything entered for the new tires (details or a tread depth). */
export function hasInstalledTireValues(installedTires: InstalledTires): boolean {
  const { make, model, dotYear, size } = installedTires;
  return (
    [make, model, dotYear, size].some((value) => value != null) ||
    allInstalledTreadDepthsMm(installedTires).some((mm) => mm != null)
  );
}

/** Whether the inspection records installed tires: added, or anything entered. */
export function isRecordingInstalledTires(
  installedTires: InstalledTires,
): boolean {
  return installedTires.isAdded || hasInstalledTireValues(installedTires);
}

const optionalString = (value: unknown) =>
  typeof value === "string" ? value : null;
const optionalNumber = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) ? value : null;

/** Keeps only well-formed values, so a hand-edited or older value can't break the screen. */
function parseInstalledTires(json: string): InstalledTires {
  const value: unknown = JSON.parse(json);
  if (!value || typeof value !== "object") return emptyInstalledTires();
  const saved = value as Record<string, unknown>;
  const savedTread =
    saved.treadMm && typeof saved.treadMm === "object"
      ? (saved.treadMm as Record<string, unknown>)
      : {};
  return {
    isAdded: saved.isAdded === true,
    make: optionalString(saved.make),
    model: optionalString(saved.model),
    dotYear: optionalNumber(saved.dotYear),
    size: optionalString(saved.size),
    treadMm: treadMmForEveryWheel((wheel) => {
      const depths = (savedTread[wheel] ?? {}) as Record<string, unknown>;
      return {
        outer: optionalNumber(depths.outer),
        center: optionalNumber(depths.center),
        inner: optionalNumber(depths.inner),
      };
    }),
  };
}

export function loadInstalledTires(sessionId: string): InstalledTires {
  try {
    const json = Storage.getItemSync(storageKey(sessionId));
    return json ? parseInstalledTires(json) : emptyInstalledTires();
  } catch (error) {
    console.warn("[installed-tires] Saved installed tires unreadable:", error);
    return emptyInstalledTires();
  }
}

export function saveInstalledTires(
  sessionId: string,
  installedTires: InstalledTires,
): void {
  try {
    Storage.setItemSync(storageKey(sessionId), JSON.stringify(installedTires));
  } catch (error) {
    console.warn("[installed-tires] Installed tires not saved:", error);
  }
}

export function clearInstalledTires(sessionId: string): void {
  try {
    Storage.removeItemSync(storageKey(sessionId));
  } catch (error) {
    console.warn("[installed-tires] Installed tires not cleared:", error);
  }
}

/**
 * Applies `update` to what is saved now and saves the result, so changes made
 * in quick succession (a picker's value, then Apply To All) build on each
 * other. Returns what was saved.
 */
export function updateInstalledTires(
  sessionId: string,
  update: (saved: InstalledTires) => InstalledTires,
): InstalledTires {
  const next = update(loadInstalledTires(sessionId));
  saveInstalledTires(sessionId, next);
  return next;
}

/** One wheel's new tire with the grooves given; undefined grooves keep their depth. */
export function withInstalledTreadDepths(
  installedTires: InstalledTires,
  wheel: WheelLocation,
  depths: Partial<TreadDepthsMm>,
): InstalledTires {
  const given = Object.fromEntries(
    Object.entries(depths).filter(([, mm]) => mm !== undefined),
  );
  return {
    ...installedTires,
    treadMm: {
      ...installedTires.treadMm,
      [wheel]: { ...installedTires.treadMm[wheel], ...given },
    },
  };
}
