const {
  withProjectBuildGradle,
  withAppBuildGradle,
  withDangerousMod,
  withMainApplication,
} = require("@expo/config-plugins");
const fs = require("fs");
const path = require("path");

const NATIVE_FILES = [
  "UvcDevice.kt",
  "UvcCameraModule.kt",
  "UvcCameraView.kt",
  "UvcCameraViewManager.kt",
  "UvcCameraPackage.kt",
];

/**
 * Expo config plugin for USB Camera support using AndroidUSBCamera library.
 *
 * This plugin:
 * 1. Adds JitPack repository for libausbc dependency
 * 2. Adds libausbc dependency to app build.gradle, swapping in the vendored
 *    16 KB page-aligned native libraries (see plugins/usb-camera/vendor)
 * 3. Generates native Kotlin module files for React Native bridge
 * 4. Registers the native package in MainApplication
 */
const withUsbCamera = (config) => {
  // Step 1: Add required repositories to project-level build.gradle
  // These must be added AFTER standard repos (google, mavenCentral) to avoid shadowing
  config = withProjectBuildGradle(config, (config) => {
    let contents = config.modResults.contents;

    // Repositories to add at the END (JitPack for libausbc, local repo for the
    // 16 KB-aligned AndroidUSBCamera native libraries)
    const reposToAdd = [
      'maven { url "https://jitpack.io" }',
      'maven { url "$rootDir/../plugins/usb-camera/maven" }',
    ];

    const findMatchingBrace = (text, openIndex) => {
      let depth = 0;
      for (let i = openIndex; i < text.length; i += 1) {
        const char = text[i];
        if (char === "{") {
          depth += 1;
        } else if (char === "}") {
          depth -= 1;
          if (depth === 0) {
            return i;
          }
        }
      }
      return -1;
    };

    const addRepoToBlock = (text, blockRegex, repo) => {
      const match = text.match(blockRegex);
      if (!match || match.index == null) {
        return null;
      }

      const openBraceIndex = match.index + match[0].lastIndexOf("{");
      const closeBraceIndex = findMatchingBrace(text, openBraceIndex);
      if (closeBraceIndex === -1) {
        return null;
      }

      const lineStartIndex = text.lastIndexOf("\n", openBraceIndex);
      const linePrefix = text.slice(lineStartIndex + 1, openBraceIndex);
      const baseIndent = (linePrefix.match(/^\s*/) || [""])[0];
      const repoIndent = `${baseIndent}  `;

      return (
        text.slice(0, closeBraceIndex) +
        `\n${repoIndent}${repo}` +
        text.slice(closeBraceIndex)
      );
    };

    contents = contents.replace(
      /https:\/\/www\.jitpack\.io/g,
      "https://jitpack.io"
    );

    for (const repo of reposToAdd) {
      if (contents.includes(repo)) {
        continue;
      }

      const updatedFromAllProjects = addRepoToBlock(
        contents,
        /allprojects\s*\{[\s\S]*?repositories\s*\{/,
        repo
      );
      if (updatedFromAllProjects) {
        contents = updatedFromAllProjects;
        continue;
      }

      const updatedFromDepResolution = addRepoToBlock(
        contents,
        /dependencyResolutionManagement\s*\{[\s\S]*?repositories\s*\{/,
        repo
      );
      if (updatedFromDepResolution) {
        contents = updatedFromDepResolution;
        continue;
      }

      contents += `\n\nallprojects {\n  repositories {\n    ${repo}\n  }\n}\n`;
    }

    config.modResults.contents = contents;
    return config;
  });

  // Step 2: Add libausbc and libuvc dependencies to app-level build.gradle
  // Note: libuvc must be added explicitly as it contains USBMonitor class
  config = withAppBuildGradle(config, (config) => {
    let contents = config.modResults.contents;

    const libuvcDep =
      'implementation "com.github.jiangdongguo.AndroidUSBCamera:libuvc:3.2.7"';
    const libausbcDep =
      'implementation "com.github.jiangdongguo.AndroidUSBCamera:libausbc:3.2.7"';
    const libausbcDepWithExcludes =
      'implementation("com.github.jiangdongguo.AndroidUSBCamera:libausbc:3.2.7") {\n' +
      '        exclude group: "com.gyf.immersionbar", module: "immersionbar"\n' +
      '        exclude group: "com.zlc.glide", module: "webpdecoder"\n' +
      "      }";

    const dependenciesRegex = /(dependencies\s*\{)/;

    if (contents.includes(libausbcDepWithExcludes)) {
      // Already configured
    } else if (contents.includes(libausbcDep)) {
      contents = contents.replace(libausbcDep, libausbcDepWithExcludes);
    } else if (dependenciesRegex.test(contents)) {
      contents = contents.replace(
        dependenciesRegex,
        `$1\n    ${libausbcDepWithExcludes}`
      );
    }

    if (!contents.includes(libuvcDep) && dependenciesRegex.test(contents)) {
      contents = contents.replace(dependenciesRegex, `$1\n    ${libuvcDep}`);
    }

    // AndroidUSBCamera 3.2.7 ships 4 KB-aligned .so files, which Google Play
    // rejects for Android 15+ targets. Substitute the rebuilt 16 KB-aligned
    // AARs and an MMKV release that is already 16 KB-aligned.
    const nativeLibSubstitution =
      "configurations.configureEach {\n" +
      "  resolutionStrategy.dependencySubstitution {\n" +
      '    substitute module("com.github.jiangdongguo.AndroidUSBCamera:libuvc") using module("com.brakewise.vendor.androidusbcamera:libuvc:3.2.7-16kb")\n' +
      '    substitute module("com.github.jiangdongguo.AndroidUSBCamera:libnative") using module("com.brakewise.vendor.androidusbcamera:libnative:3.2.7-16kb")\n' +
      '    substitute module("com.tencent:mmkv") using module("com.tencent:mmkv:1.3.14")\n' +
      "  }\n" +
      "}\n";

    if (!contents.includes("com.brakewise.vendor.androidusbcamera")) {
      contents += `\n${nativeLibSubstitution}`;
    }

    config.modResults.contents = contents;
    return config;
  });

  // Step 3: Generate native Kotlin files
  config = withDangerousMod(config, [
    "android",
    async (config) => {
      const projectRoot = config.modRequest.projectRoot;
      const packageName = config.android?.package || "com.anonymous";
      const packagePath = packageName.replace(/\./g, "/");

      const kotlinDir = path.join(
        projectRoot,
        "android",
        "app",
        "src",
        "main",
        "java",
        packagePath,
        "uvccamera"
      );

      fs.mkdirSync(kotlinDir, { recursive: true });

      for (const filename of NATIVE_FILES) {
        const template = fs.readFileSync(
          path.join(
            projectRoot,
            "plugins",
            "usb-camera",
            `${filename}.template`
          ),
          "utf8"
        );
        fs.writeFileSync(
          path.join(kotlinDir, filename),
          template.replaceAll("__PACKAGE_NAME__", packageName)
        );
      }

      return config;
    },
  ]);

  // Step 4: Register the package in MainApplication
  config = withMainApplication(config, (config) => {
    let contents = config.modResults.contents;
    const packageName = config.android?.package || "com.anonymous";

    // Add import statement if not present
    const importStatement = `import ${packageName}.uvccamera.UvcCameraPackage`;
    if (!contents.includes(importStatement)) {
      // Add import after the last import statement
      const lastImportRegex = /(import [^\n]+\n)(?!import)/;
      if (lastImportRegex.test(contents)) {
        contents = contents.replace(lastImportRegex, `$1${importStatement}\n`);
      }
    }

    // Add package to getPackages() list - need to add it to the PackageList.packages list
    if (!contents.includes("UvcCameraPackage()")) {
      // Look for the pattern: PackageList(this).packages.apply {
      // and add our package inside the apply block
      const applyBlockRegex =
        /(PackageList\(this\)\.packages\.apply\s*\{[^}]*)(})/;
      if (applyBlockRegex.test(contents)) {
        contents = contents.replace(
          applyBlockRegex,
          "$1\n              add(UvcCameraPackage())\n            $2"
        );
      } else {
        // Alternative: look for PackageList(this).packages and wrap with apply
        const packageListRegex = /(PackageList\(this\)\.packages)(?!\.apply)/;
        if (packageListRegex.test(contents)) {
          contents = contents.replace(
            packageListRegex,
            "$1.apply {\n              add(UvcCameraPackage())\n            }"
          );
        }
      }
    }

    config.modResults.contents = contents;
    return config;
  });

  return config;
};

module.exports = withUsbCamera;
