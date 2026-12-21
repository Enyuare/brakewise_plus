const {
  withAndroidManifest,
  withDangerousMod,
} = require("@expo/config-plugins");
const fs = require("fs");
const path = require("path");

// This plugin handles the native Android configuration required for accessing external USB cameras.
const withUsbPermissions = (config) => {
  // Step 1: Modify AndroidManifest.xml
  config = withAndroidManifest(config, (config) => {
    const manifest = config.modResults.manifest;

    // Add camera permission for UVC preview access
    manifest["uses-permission"] = manifest["uses-permission"] || [];
    if (
      !manifest["uses-permission"].some(
        (p) => p.$["android:name"] === "android.permission.CAMERA"
      )
    ) {
      manifest["uses-permission"].push({
        $: {
          "android:name": "android.permission.CAMERA",
        },
      });
    }

    // Add <uses-feature> for USB host support and external cameras
    manifest["uses-feature"] = manifest["uses-feature"] || [];
    if (
      !manifest["uses-feature"].some(
        (f) => f.$["android:name"] === "android.hardware.usb.host"
      )
    ) {
      manifest["uses-feature"].push({
        $: {
          "android:name": "android.hardware.usb.host",
          "android:required": "true",
        },
      });
    }

    if (
      !manifest["uses-feature"].some(
        (f) => f.$["android:name"] === "android.hardware.camera.external"
      )
    ) {
      manifest["uses-feature"].push({
        $: {
          "android:name": "android.hardware.camera.external",
          "android:required": "false",
        },
      });
    }

    const mainActivity = manifest.application[0].activity.find(
      (activity) => activity.$["android:name"] === ".MainActivity"
    );

    if (!mainActivity) {
      throw new Error("MainActivity not found in AndroidManifest.xml");
    }

    // Set launchMode to "singleTop" to ensure correct intent handling for USB devices.
    mainActivity.$["android:launchMode"] = "singleTop";

    // Add the intent-filter for USB device attachment
    mainActivity["intent-filter"] = mainActivity["intent-filter"] || [];
    const hasUsbIntent = mainActivity["intent-filter"].some((filter) =>
      (filter.action || []).some(
        (action) =>
          action.$ &&
          action.$["android:name"] ===
            "android.hardware.usb.action.USB_DEVICE_ATTACHED"
      )
    );
    if (!hasUsbIntent) {
      mainActivity["intent-filter"].push({
        action: [
          {
            $: {
              "android:name": "android.hardware.usb.action.USB_DEVICE_ATTACHED",
            },
          },
        ],
      });
    }

    // Add the meta-data referencing the device_filter.xml
    mainActivity["meta-data"] = mainActivity["meta-data"] || [];
    const hasUsbMeta = mainActivity["meta-data"].some(
      (meta) =>
        meta.$ &&
        meta.$["android:name"] ===
          "android.hardware.usb.action.USB_DEVICE_ATTACHED" &&
        meta.$["android:resource"] === "@xml/device_filter"
    );
    if (!hasUsbMeta) {
      mainActivity["meta-data"].push({
        $: {
          "android:name": "android.hardware.usb.action.USB_DEVICE_ATTACHED",
          "android:resource": "@xml/device_filter",
        },
      });
    }

    return config;
  });

  // Step 2: Create the device_filter.xml file
  return withDangerousMod(config, [
    "android",
    async (config) => {
      const projectRoot = config.modRequest.projectRoot;
      const xmlDir = path.join(
        projectRoot,
        "android",
        "app",
        "src",
        "main",
        "res",
        "xml"
      );

      fs.mkdirSync(xmlDir, { recursive: true });

      const deviceFilterXml = `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <usb-device class="14" />
    <usb-device vendor-id="0x3301" product-id="0x2003" />
    <usb-device vendor-id="0x0C45" product-id="0x6300" />
    <usb-device vendor-id="0x0BDA" product-id="0x5846" />
</resources>
`;

      fs.writeFileSync(path.join(xmlDir, "device_filter.xml"), deviceFilterXml);
      fs.writeFileSync(
        path.join(xmlDir, "default_device_filter.xml"),
        deviceFilterXml
      );

      return config;
    },
  ]);
};

module.exports = withUsbPermissions;
