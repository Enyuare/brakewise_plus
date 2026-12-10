# ATI Brake/Tread Tool — Interface Control Document

**Status: Draft / Prototype**

> This document defines the currently agreed interface between the STM32
> brake/tread tool and the Android application. Where the Android prototype
> currently makes an implementation assumption that has not yet been confirmed
> by firmware, that assumption is explicitly identified as such.

## Transport

- The tool connects to the Android tablet over USB-C and enumerates as a
  **class-compliant USB MIDI 1.0 device**.
- Current USB product string: `Break Tread Tool` (note spelling — this is the
  string the current firmware reports; see open questions).
- MIDI data bytes are 7-bit (0–127). Any value above 127 in a data-byte
  position is impossible on the wire and indicates a parsing bug, never a
  valid protocol value.

> `B0 10 VV` describes the MIDI message itself. When transported using USB
> MIDI 1.0, this message is carried inside a USB-MIDI Event Packet. The STM32
> USB implementation is responsible for constructing the appropriate USB-MIDI
> packet; the Android application ultimately receives the MIDI byte stream
> through `android.media.midi`. Writing three raw bytes directly to a USB
> endpoint does not by itself constitute a valid USB-MIDI transfer.

## Protocol: Tool → App (normative)

MIDI Control Change, **channel 1** (status byte `B0`), **CC 16** (`10` hex).

Raw bytes: `B0 10 VV`

| VV decimal | VV hex    | Meaning                                                   |
|------------|-----------|-----------------------------------------------------------|
| 0–100      | `00`–`64` | Valid tread depth. `depth_mm = VV * 0.25` (0.00–25.00 mm) |
| 115        | `73`      | Lasers ON event                                            |
| 116        | `74`      | Lasers OFF event                                           |
| 120        | `78`      | Capture image event                                        |
| 127        | `7F`      | Invalid measurement                                        |
| all others | —         | **RESERVED** (see rule below)                              |

**Reserved-value rule.** Values outside the currently defined set MUST NOT be
assigned new meanings independently by either team. Any new value assignment
must first be added to this shared ICD. The Android app logs reserved values
and ignores them; it never guesses a meaning. This rule exists to prevent the
firmware and app implementations from silently diverging.

**Only CC 16 on channel 1 is tool data.** The Android app decodes application
events exclusively from `B0 10 VV`. CC 16 on other channels, other CC numbers,
and other MIDI message types are never interpreted as tool events.

**Firmware transmit form.** Although the Android parser supports standard MIDI
running status and fragmented callback delivery, STM32 firmware should
transmit complete Control Change messages using the full `B0 10 VV` message
form. Running-status transmission is unnecessary for this application and
should not be introduced merely to reduce bytes.

**Measurement quantization.** The transmitted measurement is an integer number
of quarter-millimeter increments: `VV = quantize(depth_mm / 0.25)`. The exact
firmware rounding/clamping rule (round-to-nearest, truncate/floor, or other)
is not yet defined — see open questions. Firmware and Android must agree on
this rule before transmission behavior is treated as final.

### Examples

**8.00 mm tread depth** — 8.00 / 0.25 = 32; 32 decimal = `0x20`:

```
B0 10 20
```

**Lasers ON** — 115 decimal = `0x73`:

```
B0 10 73
```

**Capture image** — 120 decimal = `0x78`:

```
B0 10 78
```

**Invalid measurement** — 127 decimal = `0x7F`:

```
B0 10 7F
```

These examples are intended for comparing STM32 firmware output, test-tool
traces, and Android logs.

## Capture image

Normative protocol meaning: `B0 10 78` (decimal 120) is the **Capture Image
event**. That is all the MIDI protocol defines.

Current proposed system behavior (not part of the MIDI protocol, not final):

1. STM32 sends the Capture Image event.
2. The Android app receives it.
3. The Android app requests a still/frame from the separately enumerated UVC
   camera.

The STM32 is not assumed to drive the camera SNAP pin directly. The UVC
capture behavior itself remains unfinished — see open questions.

## Protocol: App → Tool

The reverse channel uses Control Change messages on **channel 1**, the same as
Tool → App, but with distinct CC numbers. Only the command below is defined;
**neither side may invent additional command values.**

### LED brightness command

| MIDI status | CC   | Value   | Meaning                                   |
|-------------|------|---------|-------------------------------------------|
| `B0`        | `11` | `00–64` | Set illumination LED brightness to 0–100% |

Raw bytes: `B0 11 VV`, where:

```
brightness_percent = VV
```

- `VV = 0` — LED completely OFF
- `VV = 1–99` — that PWM brightness percentage
- `VV = 100` (`0x64`) — LED fully ON / 100% PWM duty cycle
- `VV = 101–127` — **RESERVED**: the tool ignores them and must not change
  brightness or reinterpret them as another command; it may log them.

Values above 127 are impossible — MIDI data bytes are 7-bit.

Receipt of a brightness command **does not require an acknowledgement**, unless
an acknowledgement command is added to this ICD later.

Other CC numbers must not affect LED brightness. The tool powers up with the
illumination LED **OFF (0%)** and does not restore a previous value; brightness
changes only on receipt of an explicit command.

#### Examples

| Brightness | Decimal | Hex    | MIDI message |
|------------|---------|--------|--------------|
| 25%        | 25      | `0x19` | `B0 11 19`   |
| 50%        | 50      | `0x32` | `B0 11 32`   |
| 100%       | 100     | `0x64` | `B0 11 64`   |

### Lasers off command

| MIDI status | CC   | Value    | Meaning                        |
|-------------|------|----------|--------------------------------|
| `B0`        | `12` | ignored  | Request the tool turn lasers off |

Raw bytes: `B0 12 VV`.

This is a **stateless trigger**: the tool does not read `VV`. The app sends
`00`, so the message on the wire is `B0 12 00`. Firmware must not assign
meaning to `VV` without adding it to this ICD first.

There is **no "lasers on" command** — the tool controls when its lasers come
on. Both transitions are reported back as Tool → App events (`B0 10 73` /
`B0 10 74`), which remain the only source of truth for laser state; the app
does not assume the lasers went off just because it sent this request.

Receipt requires **no acknowledgement**, as with LED brightness.

### Camera select command

| MIDI status | CC   | Value | Meaning                          |
|-------------|------|-------|----------------------------------|
| `B0`        | `15` | `00`  | Show the front camera (CAM1)     |
| `B0`        | `15` | `01`  | Show the side camera (CAM2)      |

Raw bytes: `B0 15 VV` (CC 21). Values `02`–`7F` are **RESERVED**; the app
never sends them.

Implemented by BrakeWise Minus firmware (`bcdDevice >= 0x0300`), which has
two cameras behind a USB mux. Switching powers the old camera down and the
new one up, so the video drops for about half a second. The tool starts on
the front camera at power-up. A switch requested while a still is being
taken is applied once the still is done. Tools with a single camera ignore
this CC.

There is **no acknowledgement** and no way to query the selection, so the
app shows the camera it last asked for, reset to front on each new
connection.

### Commands not yet defined

Any future App → Tool command must be added to this ICD before either side
implements it, specifying:

- MIDI channel
- CC number
- command values
- parameter values, if any
- acknowledgement behavior, if any
- behavior for unsupported/reserved commands

## Android MIDI parser behavior (implementation detail, non-normative)

The following describes how the Android app parses the incoming MIDI byte
stream. These are robustness measures, NOT additional application-level
protocol requirements — firmware should simply send complete `B0 10 VV`
messages as stated above.

- Android delivers MIDI bytes with no message-boundary alignment guarantee,
  so the parser buffers partial messages across delivery callbacks.
- Standard MIDI running status is supported.
- System Realtime bytes (`F8`–`FE`) interleaved anywhere, including
  mid-message, are tolerated without disturbing parser state.
- SysEx (`F0`…`F7`) and other System Common messages are skipped and cancel
  running status per the MIDI spec.
- **System Reset (`FF`)** returns the parser to power-up state per MIDI 1.0:
  running status, any partial message and any open SysEx are discarded. A
  stream that resumes after `FF` must begin with a full status-byte message.
- Non-tool CC traffic is surfaced in the app's diagnostics log as unexpected
  MIDI traffic; all other unrelated MIDI messages are parsed past and dropped.
- Tread depth is carried through the app in raw quarter-mm wire units;
  conversion to mm happens only at display time.

## Connection semantics (Android prototype)

Because the ICD defines no heartbeat, the app reports separate observed facts
and never claims more than it has observed:

| App state | Meaning |
|-----------|---------|
| `Unsupported` | This device lacks MIDI or USB-host support and can never connect |
| `Disconnected` | No matching MIDI device enumerated |
| `DeviceDetected` | Device enumerated; ports not (successfully) opened |
| `PortOpen` | Receive port open; no tool traffic observed yet |
| `ReceivingData` | See definition below |

**`ReceivingData` definition:** at least one valid ICD-defined Tool → App
event has been decoded since the current MIDI connection was opened.
Receiving unrelated MIDI bytes does not cause this transition. This state is
historical evidence of communication, not a heartbeat or present-time
liveness guarantee.

**Current Android prototype assumption (non-normative):** tool-to-app traffic
is opened from MIDI OUTPUT port index 0 and app-to-tool traffic from MIDI
INPUT port index 0 (port naming is from the device's perspective). This is
not yet a finalized ICD requirement and must be verified against the STM32
USB MIDI descriptor layout. Port index numbers are an enumeration detail and
should not become part of the application protocol unless absolutely
necessary.

**Device discovery (Android prototype behavior, not wire protocol):** the app
currently matches the USB product string, accepting both `Break Tread Tool`
(current firmware spelling) and `Brake Tread Tool`, case-insensitively. The
future target is: USB enumeration → stable VID/PID/device identification →
open MIDI ports → exchange the ICD-defined MIDI messages. The product string
remains useful for UI display and logging.

## Deployment requirements

- The deployment tablet **must** support USB host operation and Android MIDI
  (`android.software.midi`). The manifest declares both features with
  `required="false"` to keep emulator/development installs working; the app
  checks availability at runtime and surfaces unsupported devices in the UI.

## Open questions (unresolved — do not assume)

1. **Further App → Tool commands** — LED brightness (`B0 11 VV`), lasers off
   (`B0 12 VV`) and camera select (`B0 15 VV`) are defined. Any additional command must be added to this ICD
   first; see the App → Tool section for what each new command must specify.
2. **Heartbeat/keepalive** — none defined. "Connected" therefore means only
   that the USB/MIDI device is enumerated and ports are open, not that the
   tool is alive.
3. **Measurement update rate** — unspecified.
4. **Event-driven vs periodic measurements** — unspecified.
5. **Connection/liveness semantics** — see (2); exact expectations
   unspecified.
6. **Final USB VID/PID** — not yet assigned. Firmware currently enumerates
   with the TinyUSB example IDs (VID `0xCAFE`, PID `0x4001`), which must be
   replaced before shipping. Once real IDs are assigned, device identification
   should move to them instead of the product string.
7. **Final product string** — currently `Break Tread Tool` ("Break", not
   "Brake"). If firmware "fixes" this spelling, name-based matching would
   break; during prototyping the app defensively recognizes both spellings.
8. **Measurements vs laser state** — the meaning/validity of measurements
   that arrive while lasers are reported off is unspecified.
9. **Camera capture timing and retry ownership** — the app now implements the
   proposed architecture: on `B0 10 78` it captures a still from the separately
   enumerated UVC camera and stores it with the depth and laser state observed
   at that moment. Still unconfirmed: acceptable capture latency after the
   event, whether a failed capture should be retried and by which side, and
   whether the tool needs to know a capture succeeded (there is currently no
   Tool ← App acknowledgement of any kind).
   **Implementation note (non-normative):** the deployment tablet ships no
   Android external-camera HAL, so the UVC camera is driven through a
   libuvc-based USB-host library rather than Camera2/CameraX. Since the tool
   and camera share one USB-C port, both attach through a powered OTG hub.
10. **MIDI System Reset usage** — Android tolerates and handles `FF`
    according to MIDI parser semantics, but STM32 firmware is not currently
    expected or required to emit System Reset. Unless a real need is
    discovered, firmware should simply avoid sending `FF`.
11. **Initial laser state** — no state-query message exists, so the app shows
    "unknown" until the first laser event arrives after connect.
12. **Tool OUTPUT/INPUT port indices** — the prototype assumes index 0 for
    both; needs confirmation against final firmware USB descriptors.
13. **Measurement quantization rule** — whether firmware rounds to nearest,
    truncates/floors, or otherwise quantizes `depth_mm / 0.25`, and how
    out-of-range readings are clamped, is not yet defined.
14. **Illumination LED PWM frequency and hardware mapping** — the ICD defines
    only the brightness percentage on the wire. The STM32 timer, channel, GPIO
    pin and resulting PWM frequency are firmware-side decisions that must be
    documented once the hardware mapping is confirmed. The LED is driven via a
    timer PWM output into a MOSFET/LED driver, not by an analog GPIO voltage.
15. **Measurement validity determination** — which side determines that a
    reading is invalid and causes `VV = 127`. The preferred architecture is
    for STM32 firmware to perform sensor/mechanical validity checks and
    transmit either a valid measurement or Invalid Measurement, while Android
    displays the result rather than attempting to reinterpret raw sensor
    validity. Android implements no validity rules of its own.
