# BrakeWise Plus

Firmware and apps for the BrakeWise Plus brake and tread inspection tool.
The tool reads a dual-lens USB camera head and a tread-depth probe, and
connects to a phone, tablet or computer over one USB-C cable.

| Folder | What it is |
|---|---|
| [`firmware/`](firmware/) | STM32H7S3 firmware (version 3.6.0): Boot, Appli and ExtMemLoader |
| [`android_app/`](android_app/) | Android tablet app (Kotlin, Jetpack Compose) |
| [`ios_app/`](ios_app/) | iPhone app (SwiftUI, built on a Mac) |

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
  an address by DHCP. It serves video and pictures over HTTP **to the
  BrakeWise apps only**: the apps use `/stream`, `/still` and
  `/capture.jpg`, `/tread.events`, `/status.json`, `/camera`, `/led` and
  `/button`. From firmware 3.6.0 there is no browser viewer page, and every
  request must carry an `X-BrakeWise-Key` header that is built into the
  apps, so the tool cannot be viewed by typing the address into a browser.
  This keeps users in the apps; it is not a security boundary, since the key
  ships inside the apps.
- **USB MIDI:** tool events go out on CC 16 (tread depth, picture ready,
  button menu). Commands come in on CC 17 and CC 19–23 (lights, lens,
  telemetry rate, button choice). SysEx carries storage, telemetry, picture
  and measurement events. The Android app uses MIDI; the iPhone app uses
  HTTP only.

**Tool button:** a press opens a prompt in the app or web page with three
choices: switch camera, take picture or record tread depth. If no host is
connected, the button switches the lens.

The full protocol is in
[`firmware/APP_INTERFACE_BRAKEWISE_PLUS.md`](firmware/APP_INTERFACE_BRAKEWISE_PLUS.md)
and in the Interface Control Document v1.3 (fw 3.6.0).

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

**LED wiring:** all boards have the LED rework, so the firmware drives
logical LED 1 (the apps' CC17 / `/led?ch=1`) from the LED_PWM_2 pad and
LED 2 from the LED_PWM pad. This mapping is fixed for every board in
`BoardIO_SetLedPercent` (`firmware/Appli/App/Src/board_io.c`); the apps just
use LED 1 and LED 2 and need no change.

## Android app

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

Needs a Mac with Xcode 15 or newer and XcodeGen. Follow the steps in
[`ios_app/README.md`](ios_app/README.md). The app needs firmware 3.5.0 or
later for the button prompt.

## Status

- Firmware 3.6.0 (apps only, no browser viewer) runs on the first V1 boards;
  3.5.1 added the per-board LED swap, 3.6.0 the app-key gate. Bring-up
  results are in the BrakeWise V1 Main PCB test report (SN001) on Confluence.
- The Android app is tested on the tablet with the board.
- The iPhone app has not yet been built or tested.
