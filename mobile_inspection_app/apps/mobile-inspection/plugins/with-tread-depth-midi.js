const {
  withAndroidManifest,
  withDangerousMod,
  withMainApplication,
} = require("@expo/config-plugins");
const fs = require("fs");
const path = require("path");

const NATIVE_FILES = [
  { template: "MidiPacketParser.kt", output: "MidiPacketParser.kt" },
  { template: "SysEx.kt", output: "SysEx.kt" },
  { template: "ToolStorage.kt", output: "ToolStorage.kt" },
  { template: "TreadDepthMidiModule.kt", output: "TreadDepthMidiModule.kt" },
  { template: "TreadDepthMidiPackage.kt", output: "TreadDepthMidiPackage.kt" },
  { template: "CameraIntrinsics.kt", output: "vision/CameraIntrinsics.kt" },
  { template: "LaserGeometry.kt", output: "vision/LaserGeometry.kt" },
  { template: "LaserSpotDetector.kt", output: "vision/LaserSpotDetector.kt" },
  { template: "LaserCandidates.kt", output: "vision/LaserCandidates.kt" },
  { template: "LaserCalibration.kt", output: "vision/LaserCalibration.kt" },
  { template: "DepthEstimator.kt", output: "vision/DepthEstimator.kt" },
  { template: "FieldCalibration.kt", output: "vision/FieldCalibration.kt" },
  {
    template: "FieldCalibrationStore.kt",
    output: "vision/FieldCalibrationStore.kt",
  },
];

/**
 * Generates the Android USB MIDI bridge used by services/treadTool.ts.
 * Native folders are recreated by Expo prebuild, so the Kotlin source of truth
 * lives beside this plugin as package-name-neutral templates.
 */
module.exports = function withTreadDepthMidi(config) {
  config = withAndroidManifest(config, (androidConfig) => {
    const manifest = androidConfig.modResults.manifest;
    manifest["uses-feature"] = manifest["uses-feature"] || [];

    const hasMidiFeature = manifest["uses-feature"].some(
      (feature) =>
        feature.$?.["android:name"] === "android.software.midi"
    );

    if (!hasMidiFeature) {
      manifest["uses-feature"].push({
        $: {
          "android:name": "android.software.midi",
          "android:required": "false",
        },
      });
    }

    return androidConfig;
  });

  config = withDangerousMod(config, [
    "android",
    async (androidConfig) => {
      const projectRoot = androidConfig.modRequest.projectRoot;
      const packageName = androidConfig.android?.package || "com.anonymous";
      const packagePath = packageName.replace(/\./g, "/");
      const outputDirectory = path.join(
        projectRoot,
        "android",
        "app",
        "src",
        "main",
        "java",
        packagePath,
        "treaddepth"
      );

      fs.mkdirSync(outputDirectory, { recursive: true });
      for (const file of NATIVE_FILES) {
        const template = fs.readFileSync(
          path.join(
            projectRoot,
            "plugins",
            "tread-depth-midi",
            `${file.template}.template`
          ),
          "utf8"
        );
        const outputPath = path.join(outputDirectory, file.output);
        fs.mkdirSync(path.dirname(outputPath), { recursive: true });
        fs.writeFileSync(
          outputPath,
          template.replaceAll("__PACKAGE_NAME__", packageName)
        );
      }

      return androidConfig;
    },
  ]);

  return withMainApplication(config, (androidConfig) => {
    let contents = androidConfig.modResults.contents;
    const packageName = androidConfig.android?.package || "com.anonymous";
    const importStatement =
      `import ${packageName}.treaddepth.TreadDepthMidiPackage`;

    if (!contents.includes(importStatement)) {
      const lastImportRegex = /(import [^\n]+\n)(?!import)/;
      contents = contents.replace(lastImportRegex, `$1${importStatement}\n`);
    }

    if (!contents.includes("TreadDepthMidiPackage()")) {
      const applyBlockRegex =
        /(PackageList\(this\)\.packages\.apply\s*\{[^}]*)(})/;
      if (applyBlockRegex.test(contents)) {
        contents = contents.replace(
          applyBlockRegex,
          "$1\n              add(TreadDepthMidiPackage())\n            $2"
        );
      } else {
        const packageListRegex = /(PackageList\(this\)\.packages)(?!\.apply)/;
        contents = contents.replace(
          packageListRegex,
          "$1.apply {\n              add(TreadDepthMidiPackage())\n            }"
        );
      }
    }

    androidConfig.modResults.contents = contents;
    return androidConfig;
  });
};
