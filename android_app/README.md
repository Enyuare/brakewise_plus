# ATI Brake/Tread Tool — Android App

Tablet-side application for the ATI handheld brake/tread inspection tool. The
STM32-based tool connects over USB-C, enumerates as a class-compliant **USB MIDI
1.0** device (current product string: `Break Tread Tool`), and streams
tread-depth measurements and events to the app as MIDI Control Change messages.

The app also sends commands back to the tool: illumination LED brightness
(`B0 11 VV`, 0–100%) and a lasers-off request (`B0 12 VV`).

The protocol contract between firmware and app lives in **[docs/ICD.md](docs/ICD.md)**
— including the list of open questions neither side should guess at. The
matching STM32 firmware is a separate repo (`ati/break-tread-tool`); any
protocol change must land in `docs/ICD.md` before either side implements it.

## Stack

- Jetpack Compose (Kotlin, Kotlin DSL build), min SDK 24, package `com.ati.braketreadtool`
- Native `android.media.midi` — no third-party MIDI libraries
- Target device: Android tablet with USB host support and `android.software.midi`
  (declared `required="false"` in the manifest so emulators still install; the
  deployment tablet must actually support both)

## Layout

| Path | Purpose |
|------|---------|
| `app/src/main/java/com/ati/braketreadtool/protocol/` | Pure-Kotlin ICD decoder (`ToolProtocol`) and stateful MIDI byte-stream parser (`MidiPacketParser`). No Android imports; fully unit-tested. |
| `app/src/main/java/com/ati/braketreadtool/midi/` | `ToolEventSource` abstraction, the real `MidiToolConnection`, and `SimulatedToolConnection` for hardware-free development. |
| `app/src/main/java/com/ati/braketreadtool/camera/` | `CameraSource` abstraction, the UVC implementation, and a hardware-free fake. Captures a still on each ICD Capture Image event. |
| `app/src/test/` | JUnit tests for the protocol core (decode table, message fragmentation, running status). |
| `docs/ICD.md` | Interface Control Document as implemented, plus open questions. |

## Build & test

```
./gradlew assembleDebug
./gradlew test
```

Requires an Android SDK (path in your local `local.properties`, never committed)
and a JDK — the Android Studio bundled JBR works
(`JAVA_HOME=C:\Program Files\Android\Android Studio\jbr` on a default Windows
install).

## Simulator mode

Real hardware is not always available, so the app includes a simulator source
behind the same `ToolEventSource` interface as the USB connection. It replays
exact ICD wire bytes (`B0 10 VV`, fragmented, with running status) through the
real parser, so the full pipeline and UI can be exercised on an emulator.

## Contributing

- Never commit to `main`; short-lived `feat/`, `fix/`, `chore/`, `docs/`,
  `test/` branches with one PR each (`gh` CLI).
- Conventional Commits; small, scoped commits.
- `./gradlew assembleDebug` and `./gradlew test` must pass before opening a PR.
- Protocol behavior comes from `docs/ICD.md` — implement the ICD as written and
  flag discrepancies; never adjust the protocol because a different design
  would be cleaner.
