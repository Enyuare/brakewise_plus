const appJson = require("./app.json");

const updateChannel =
  process.env.EAS_BUILD_PROFILE === "preview" ||
  process.env.EAS_BUILD_PROFILE === "production"
    ? process.env.EAS_BUILD_PROFILE
    : process.env.EXPO_PUBLIC_UPDATE_CHANNEL;

// Local iPhone builds signed with a personal Apple team can't use ATI's
// bundle ID. IOS_BUNDLE_ID overrides it; LOCAL_NO_OTA=1 turns off
// over-the-air updates so the installed app runs exactly this source.
const iosBundleId = process.env.IOS_BUNDLE_ID;
const disableUpdates = process.env.LOCAL_NO_OTA === "1";

module.exports = ({ config }) => {
  return {
    ...config,
    ...appJson.expo,
    ios: {
      ...appJson.expo.ios,
      ...(iosBundleId ? { bundleIdentifier: iosBundleId } : {}),
    },
    updates: {
      ...appJson.expo.updates,
      ...(disableUpdates ? { enabled: false } : {}),
      ...(updateChannel
        ? {
            requestHeaders: {
              "expo-channel-name": updateChannel,
            },
          }
        : {}),
    },
  };
};
