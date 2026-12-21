# BrakeWise Plus

Firmware and apps for the BrakeWise Plus brake and tread inspection tool.
The tool reads a dual-lens USB camera head and a tread-depth probe, and
connects to a phone, tablet or computer over one USB-C cable.

| Folder | What it is |
|---|---|
| [`firmware/`](firmware/) | STM32H7S3 firmware (version 3.7.13): Boot (with USB update), Appli and ExtMemLoader |
| [`mobile_inspection_app/`](mobile_inspection_app/) | BrakeWise inspection app 1.4.6 (Expo / React Native, Android and iPhone); the app is in `apps/mobile-inspection` |
| [`android_app/`](android_app/) | Older Android tablet app (Kotlin, Jetpack Compose) |
| [`ios_app/`](ios_app/) | BrakeWise inspection app 1.4.6 set up for iPhone: personal signing, BrakeWise Plus tool only for brake and note photos; see [`ios_app/IPHONE.md`](ios_app/IPHONE.md). The older SwiftUI app is in git history |

Each folder has its own README with the full details.

## How it fits together

```
camera head ──USB HS──┐
tread probe ──────────┤  BrakeWise board  ──USB FS (one cable)──  phone / tablet / PC
button, LEDs ─────────┘  (STM32H7S3)          ├─ USB network (apps only)
                                               └─ USB MIDI "Break Tread Tool"
```

The board appears to the host as one composite USB device. No driver is
needed:

- **USB network (CDC-NCM):** the board is `192.168.7.1` and gives the host
  an address by DHCP. From firmware 3.7.0 there is no HTTP: the apps talk to
  the tool over **UDP port 5005** (live video, pictures, button events, light,
  lens and status commands). An app starts with a `HELLO` that carries the
  app key built into the apps; the tool talks to one app at a time. Live
  video is 640x480, pictures are 1280x720. Apps that use HTTP need firmware
  3.6.x.
- **USB MIDI:** "BrakeWise Plus Tool". Tool events go out on CC 16 (tread
  depth, picture ready, button menu). Commands come in on CC 17 and CC 19-23
  (lights, lens, telemetry rate, button choice). SysEx carries storage,
  telemetry (live tread depth, 20 per second), picture and measurement events.

**Tool button:** a press opens a prompt in the app with three
choices: switch camera, take picture or record tread depth. If no host is
connected, the button switches the lens.

The full protocol is in
[`firmware/APP_INTERFACE_BRAKEWISE_PLUS.md`](firmware/APP_INTERFACE_BRAKEWISE_PLUS.md)
and in the Interface Control Document v1.3 (written for fw 3.6.0; the HTTP
parts are replaced by the UDP link).

## Firmware

Needs STM32CubeCLT 1.23.0 (CMake, Ninja, the Arm GCC toolchain and
STM32CubeProgrammer) and an ST-LINK on the board's SWD connector.

```
cd firmware
export PATH=/opt/st/stm32cubeclt_1.23.0/GNU-tools-for-STM32/bin:/opt/st/stm32cubeclt_1.23.0/CMake/bin:/opt/st/stm32cubeclt_1.23.0/Ninja/bin:$PATH
cmake --preset Debug
cmake --build --preset Debug
cp ExtMemLoader/build/BrakeWise_Plus_ExtMemLoader.elf ExtMemLoader/BrakeWise_Plus_MX25L3233F.stldr
```

Flash Boot to internal flash, then Appli to the external MX25L3233F flash:

```
STM32_Programmer_CLI -c port=SWD mode=UR freq=100 -w Boot/build/BrakeWise_Plus_Boot.elf -v
STM32_Programmer_CLI -c port=SWD mode=UR freq=100 -el ExtMemLoader/BrakeWise_Plus_MX25L3233F.stldr -w Appli/build/BrakeWise_Plus_Appli.elf -v -rst
```

After a firmware change only Appli needs reflashing. SWD connects only under
reset (`mode=UR`), and at 100 kHz on the current boards. If it reports "No
STM32 target found", run the command again. The same steps are VS Code tasks
in `firmware/.vscode/tasks.json`.

**Firmware update over USB:** hold the tool button while plugging in the
tool. It appears as `cafe:4003` "BrakeWise Plus Tool Update"; then

```
dfu-util -d cafe:4003 -a 0 -D Appli/build/BrakeWise_Plus_Appli.bin -R
```

(make the `.bin` with `arm-none-eabi-objcopy -O binary Appli/build/BrakeWise_Plus_Appli.elf Appli/build/BrakeWise_Plus_Appli.bin`).
SWD is only needed for the bootloader or a blank board (`freq=50` if 100 fails).

**LED wiring:** most boards have the LED rework (light on the LED_PWM_2
pad), so logical LED 1 (the apps' CC 17) drives LED_PWM_2. Boards without
the rework are listed by chip UID in `k_no_led_rework_uids` in
`firmware/Appli/App/Src/board_io.c` (fw 3.7.13); on those LED 1 drives the
LED_PWM pad.

**Bench scripts:** `firmware/benchmarks/stream_fps/` has the UDP link test
(`udp_link_test.py`), frame-rate tools and their results.

## BrakeWise inspection app (Expo)

```
cd mobile_inspection_app
bun install
cd apps/mobile-inspection
bun run build:android
```

See `mobile_inspection_app/README.md` and `apps/mobile-inspection/CLAUDE.md`.
Version 1.4.6 uses the UDP link (`BoardUdp.kt` / `BoardUdp.swift`), saves
pictures uncropped at 1280x720, has light buttons (Off/25/50/75/100 %) and
shows the live tread depth over MIDI. Tested on the Android tablet; the
Swift side has not been compiled yet.

## Older Android app

Needs the Android SDK (path in `android_app/local.properties`, never
committed) and a JDK, for example the one bundled with Android Studio.

```
cd android_app
./gradlew assembleDebug
./gradlew test
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

The tablet needs USB host, MIDI support and USB network support for the
tool's CDC-NCM interface. Pictures are saved to Photos under
`Pictures/BrakeWise`.

## iPhone app

The Expo inspection app 1.4.6 set up for iPhone, in `ios_app/`. Needs a Mac
with Xcode, Node and Bun. Follow the steps in
[`ios_app/IPHONE.md`](ios_app/IPHONE.md). The older SwiftUI iPhone app
(HTTP, firmware 3.6.x and earlier) was removed; it is in git history.

## Status

- Firmware 3.7.13 (UDP only, USB update in the bootloader) runs on the V1
  tools. Bring-up results are in the BrakeWise V1 Main PCB test report
  (SN001) on Confluence.
- The Expo inspection app 1.4.6 is tested on the Android tablet with the tool.
- The older Kotlin app was moved to UDP but not tested on the tablet.
- The iPhone build of the inspection app installs and runs on an iPhone 16; brake and note photos use only the BrakeWise Plus tool.
- The IMU (ICM-42686-P) is on the board but not tested yet.
