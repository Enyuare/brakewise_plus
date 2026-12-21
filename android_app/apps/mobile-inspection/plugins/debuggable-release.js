const { withAppBuildGradle } = require("expo/config-plugins");

module.exports = function withDebuggableRelease(config) {
  if (process.env.EAS_BUILD) {
    return config;
  }
  return withAppBuildGradle(config, (config) => {
    config.modResults.contents = config.modResults.contents.replace(
      /buildTypes\s*\{[\s\S]*?release\s*\{/,
      (match) =>
        match.replace("release {", "release {\n            debuggable true")
    );
    return config;
  });
};
