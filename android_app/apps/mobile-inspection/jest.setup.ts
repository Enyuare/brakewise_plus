import "react-native-gesture-handler/jestSetup";

jest.mock("react-native-reanimated", () => {
  const Reanimated = require("react-native-reanimated/mock");
  Reanimated.default.call = () => {};
  return Reanimated;
});

// React Native provides requestIdleCallback globally; the Jest environment does not.
globalThis.requestIdleCallback ??= (callback: IdleRequestCallback) =>
  setTimeout(() => callback({ didTimeout: false, timeRemaining: () => 0 }), 0) as unknown as number;

jest.mock("expo-sqlite", () => ({
  openDatabaseSync: jest.fn(() => ({
    execSync: jest.fn(),
  })),
}));

// Device preferences (utils/preferences.ts) and installed tires
// (utils/installedTires.ts): an in-memory key-value store, emptied
// before each test. Within a test it outlives unmounts, like an app
// restart.
const mockPreferenceStore = new Map<string, string>();
jest.mock("expo-sqlite/kv-store", () => ({
  Storage: {
    getItemSync: jest.fn((key: string) => mockPreferenceStore.get(key) ?? null),
    setItemSync: jest.fn((key: string, value: string) => {
      mockPreferenceStore.set(key, value);
    }),
    removeItemSync: jest.fn((key: string) => mockPreferenceStore.delete(key)),
  },
}));
beforeEach(() => mockPreferenceStore.clear());

const mockDb = {
  select: jest.fn().mockReturnThis(),
  from: jest.fn().mockReturnThis(),
  where: jest.fn().mockReturnThis(),
  insert: jest.fn().mockReturnThis(),
  values: jest.fn().mockReturnThis(),
  onConflictDoUpdate: jest.fn().mockReturnThis(),
  returning: jest.fn().mockReturnThis(),
  get: jest.fn(),
  all: jest.fn(),
  delete: jest.fn().mockReturnThis(),
  update: jest.fn().mockReturnThis(),
  set: jest.fn().mockReturnThis(),
  run: jest.fn(),
  orderBy: jest.fn().mockReturnThis(),
};

jest.mock("drizzle-orm/expo-sqlite", () => ({
  drizzle: jest.fn(() => mockDb),
}));

export { mockDb };
