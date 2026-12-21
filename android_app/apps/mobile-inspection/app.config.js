const appJson = require("./app.json");

const updateChannel =
  process.env.EAS_BUILD_PROFILE === "preview" ||
  process.env.EAS_BUILD_PROFILE === "production"
    ? process.env.EAS_BUILD_PROFILE
    : process.env.EXPO_PUBLIC_UPDATE_CHANNEL;

module.exports = ({ config }) => {
  return {
    ...config,
    ...appJson.expo,
    updates: {
      ...appJson.expo.updates,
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
