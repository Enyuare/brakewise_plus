const { withGradleProperties } = require("expo/config-plugins");

// The Expo template's 2 GB heap / 512 MB Metaspace is too small for SDK 57's
// KSP processing (expo-updates fails with "OutOfMemoryError: Metaspace").
const JVM_ARGS = "-Xmx4096m -XX:MaxMetaspaceSize=1024m";

const withGradleJvmArgs = (config) =>
  withGradleProperties(config, (config) => {
    const existing = config.modResults.find(
      (item) => item.type === "property" && item.key === "org.gradle.jvmargs"
    );

    if (existing) {
      existing.value = JVM_ARGS;
    } else {
      config.modResults.push({
        type: "property",
        key: "org.gradle.jvmargs",
        value: JVM_ARGS,
      });
    }

    return config;
  });

module.exports = withGradleJvmArgs;
