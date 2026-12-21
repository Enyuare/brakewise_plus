import { requireOptionalNativeModule } from "expo";

interface NativeOrientationLockModule {
  setLocked(locked: boolean): void;
}

// iOS only (Android is always portrait). Missing from builds older than the
// module, where nothing locks.
const OrientationLock = requireOptionalNativeModule<NativeOrientationLockModule>("OrientationLock");

/**
 * Holds the screen in the orientation it's in (true) or lets it turn with the
 * device again (false). iOS 26 and later, while the app fills the screen; see
 * `ios/OrientationLockModule.swift`.
 */
export function setOrientationLocked(locked: boolean): void {
  OrientationLock?.setLocked(locked);
}
