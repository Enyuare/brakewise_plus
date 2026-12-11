# App interface — BrakeWise Plus (`bcdDevice 0x0300`)

What changes for the app when the tool is a BrakeWise Plus instead of a
Break Tread Tool. Everything in the Break Tread Tool's
`APP_INTERFACE_HANDOFF.md` still applies unless this file says otherwise.

Firmware source of truth: `Appli/App/Inc/tread_midi.h`,
`Appli/App/Inc/tread_sysex.h`, `Appli/App/Inc/net_app.h`.

---

## 1. One USB cable, two functions

The tool's USB port (USB_OTG_FS, full speed, 12 Mbit/s) is one composite
device:

| Interface | Class | Purpose |
|---|---|---|
| 0–1 | CDC-NCM (USB network adapter) | Camera video over HTTP |
| 2–3 | USB MIDI 1.0 | Break Tread Tool protocol (buttons, depth, LEDs, camera select) |

The cameras plug into the tool, not the phone. The tool reads them as a USB
host (UVC, MJPEG) through a 2:1 USB mux and serves the video over the
network interface.

## 2. Identity

| Field | Value |
|---|---|
| VID:PID | `0xCAFE:0x4001` (unchanged) |
| `iProduct` | `Break Tread Tool` (unchanged; the app matches on it) |
| `iSerialNumber` | `BTT-` + 24 hex chars from the MCU UID (unchanged format) |
| `bcdDevice` | **`0x0300`** = BrakeWise Plus (camera bridge) |

Classification: `<= 0x0100` legacy, `0x0200` Break Tread Tool with SysEx
storage, **`>= 0x0300` BrakeWise Plus** — SysEx storage plus everything
below. `IDENTIFY` reports firmware `3.6.0` and capability bits
`0x0010` (camera bridge), `0x0020` (IMU answered), `0x0040`
(full-resolution still on `GET /still`, §3.1 — before 3.3.0 BTN1 took it),
`0x0080` (EXT_LED dims, CC20 1–100), `0x0100` (BTN1 records a depth
measurement, §4.1), `0x0200` (dual-lens head) and `0x0400` (button menu,
§4.2).

## 3. Video — USB network

The tool is **192.168.7.1** and runs a DHCP server (the phone/computer gets
192.168.7.2–.4) and a DNS server (`brakewise.usb`). No driver is needed on
Windows 10/11, macOS, Linux or iPadOS/iOS; Android support for USB network
adapters (CDC-NCM) depends on the device — test the target tablet.

**App key (3.6.0).** There is no browser viewer page: the HTTP interface
serves the apps only. Every HTTP request must carry the header
`X-BrakeWise-Key: bef241eb9bdc4382b2815fabdd5bd23a`. A request without the
correct key gets `403 Forbidden`, and `GET /` and `GET /index.html` return
`404`. The header name is matched case-insensitively; the value must match
exactly. The key is compiled into the firmware (`net_app.c`, `HTTP_APP_KEY`)
and ships inside the apps — it keeps the tool usable only from the apps and
is not a security boundary. To bring the browser viewer back for debugging,
build with `HTTP_VIEWER_PAGE 1` and `HTTP_REQUIRE_APP_KEY 0` in `net_app.c`.

**Android.** From 3.4.11 the host-side MAC is not locally administered, so
Linux names the link `eth0` (before: `usb0`). Android only manages `eth*`
as ordinary Ethernet; an onn Android 14 tablet offered the `usb0` link as a
restricted `TRANSPORT_USB` network that apps cannot request, so it never got
an address. Android does not use the link by itself (it has no internet):
the app must `requestNetwork` with `TRANSPORT_ETHERNET` and without
`NET_CAPABILITY_INTERNET`, and bind its sockets to that network.

| Request | Response |
|---|---|
| `GET /`, `GET /index.html` | **Not served** — no browser viewer page; both return `404` (3.6.0). |
| `GET /stream` | Live MJPEG, `multipart/x-mixed-replace; boundary=brakewiseframe` |
| `GET /snapshot.jpg` | Latest frame |
| `GET /still` | Take a full-resolution still (§3.1). `202` when started, `503` while one is already in progress. |
| `GET /capture.jpg` | The image from the last `GET /still` (§3.1). Headers `X-Capture-Id`, `X-Frame-Seq`, `X-Capture-Kind` (`still` or `preview`), `X-Image-Width`, `X-Image-Height`. 404 when there is none; 503 while a capture is being taken. |
| `GET /status.json` | Camera state/resolution/fps, depth, LEDs, last BTN1 measurement (`measurement_id`, `measurement_mm`, `measurement_valid`), last capture, still size (`still_width`/`still_height` of the last still, `still_max_width`/`still_max_height` the camera offers, `still_ms` time taken, `capture_busy`) |
| `GET /button?action=1..3` | Button menu answer (§4.2), same as CC23: `1` switch lens, `2` take a picture, `3` record the tread depth — `3` replies with JSON `{"ok":true,"measurement_id":…,"measurement_mm":…,"measurement_valid":…}` |
| `GET /tread.events` | Server-sent events, 20/s: `{"mm":…,"counts":…,…,"button":N}`. `button` counts button presses since boot (3.5.0): when it goes up, show the button menu |
| `GET /camera?front` / `?side` | Select camera (same as CC21) |
| `GET /led?ch=1&v=0..100`, `ch=2`, `ch=ext` | Illumination in percent (same as CC17/19/20); all three dim |

When no camera is streaming (switching, unplugged, not UVC/MJPEG) the
stream and snapshot carry a 320×240 "NO CAMERA" image instead.

**Resolution.** The tool asks the camera for the MJPEG mode closest to
640×480 without exceeding it, at ≥15 fps if offered. The full-speed link
limits the delivered frame rate (roughly 5–10 fps at 640×480, depending on
JPEG size). Every frame is a complete JPEG; missing Huffman tables are
inserted by the tool, so any standard decoder works.

**Laser calibration.** Keep recording `frame_width_px`/`frame_height_px`
with every sample (`/status.json` → `width`, `height`): the resolution is
chosen per camera model.

### 3.1 Full-resolution still (`GET /still`)

From 3.3.0 the app asks for the still with `GET /still`; BTN1 records a
measurement instead (§4.1). In 3.1.0–3.2.0 BTN1 took the still. The still
itself is unchanged:

1. The tool samples depth, IMU and camera at the request (these go in the
   capture event).
2. The preview stops; the camera is switched to its largest MJPEG frame
   size at ≤ 10 fps; two frames are thrown away while exposure settles;
   the next complete JPEG is kept.
3. The capture event and `CC16 = 120` are sent; the preview restarts.

Typical time from request to `CC16 = 120` is about 0.5–2 s (camera
dependent, 6 s worst case). The live stream holds its last image
meanwhile.

**Size limit.** The board has no external RAM: a still must fit in
416 KB. A frame that does not fit, or a size the camera does not
deliver, steps down to the next smaller size; the size that worked is
tried first on the next request. `X-Image-Width`/`X-Image-Height` say what
was actually taken. If no larger size works, or the camera's largest
size is the preview size, the capture is the next preview frame
(`X-Capture-Kind: preview`), as in 3.0.0.

**Keep it until downloaded.** A large still shares RAM with the preview.
If it leaves the preview too little room, it is dropped (and
`/capture.jpg` returns 404) once it has been downloaded completely once,
or 15 s after the request — so fetch it straight after `CC16 = 120`, and
retry on a failed download. Otherwise it stays until the next request.

Camera changes (CC21, `/camera`) received while a still is being taken
are applied once it is done.

## 4. MIDI — changes from the Break Tread Tool

### Tool → app

| Message | Meaning |
|---|---|
| `B0 10 VV` (CC16 = 0–100) | **Measurement** — BTN1 pressed; depth = `VV × 0.25 mm`, rounded to nearest (as in the Break Tread Tool ICD). Sent right after SysEx `0x62`, which has the same reading in 0.01 mm (§4.1). |
| `B0 10 7F` (CC16 = 127) | **Invalid measurement** — BTN1 pressed with the depth outside 0.00–25.00 mm. Also preceded by SysEx `0x62`. |
| `B0 10 79` (CC16 = 121) | **Button menu** (3.5.0) — the tool's button was pressed. Show the user three choices: *Switch camera*, *Take picture*, *Record tread depth*; send the choice as CC23 (§4.2). |
| `B0 10 78` (CC16 = 120) | **Capture image** — the still asked for with `GET /still` is ready. Fetch `GET /capture.jpg`. Sent right after the SysEx capture event below, about 0.5–2 s after the request (§3.1). |
| CC16 = 115, 116 | **Not sent.** Lasers are unused in this version. |
| SysEx `0x60` | Telemetry, default 20 Hz (see §5) |
| SysEx `0x61` | Capture event, one per `GET /still` (see §5) |
| SysEx `0x62` | Measurement event, one per BTN1 press (see §5) |

### App → tool

| Message | Meaning |
|---|---|
| CC17 = 0–100 | LED_PWM brightness, percent (unchanged) |
| CC18 = any | Lasers off — accepted, does nothing (lasers unused) |
| **CC19 = 0–100** | LED_PWM_2 brightness, percent |
| **CC20 = 0–127** | EXT_LED: `0` off, `1–100` brightness in percent, `101–127` full. Before 3.2.0 any non-zero value was full on, so send `127` for "on" if the firmware may be older |
| **CC21 = 0 / 1** | Camera: `0` front (CAM1), `1` side (CAM2) |
| **CC22 = 0–50** | Telemetry rate in Hz, `0` = off (default 20) |
| **CC23 = 1–3** | Button menu choice (3.5.0, §4.2): `1` switch camera lens, `2` take a picture, `3` record the tread depth |

Switching cameras drops the video for about half a second while the old
camera is unpowered and the new one boots and enumerates.

### 4.1 BTN1 measurement (firmware 3.3.0)

Each BTN1 press (40 ms debounce) records the depth at that moment:

1. The tool samples depth, IMU and camera at the press and flashes the
   status LED.
2. It sends SysEx `0x62` with the depth rounded to the nearest **0.01 mm**
   (the encoder resolves about 0.004 mm).
3. Then `CC16 = 0–100`, the same depth rounded to the nearest 0.25 mm, so
   the existing app works unchanged — or `CC16 = 127` if the depth is
   outside 0.00–25.00 mm.

Apps that know `0x0100` should use the `0x62` value and treat the CC16 that
follows as the same reading. Up to 4 presses are queued while the link is
busy; presses while MIDI is not connected are not sent (the last one is
still in `/status.json`). BTN1 no longer takes a picture.

**Channel messages never interrupt a SysEx.** The tool holds CC16 until any
SysEx it is sending has finished, so a SysEx parser never sees a status byte
mid-message.

### 4.2 Button menu (firmware 3.5.0, capability `0x0400`)

The button (BTN2, PC14) no longer switches the lens by itself.

1. On a press the tool flashes the status LED, samples depth, IMU and lens,
   and sends `CC16 = 121`.
2. The app shows a prompt with three choices and sends `CC23`:
   * `1` — **Switch camera**: the other lens of the dual-lens head (same as
     toggling CC21; held until a still in progress is done).
   * `2` — **Take picture**: same as `GET /still` (§3.1); `CC16 = 120`
     follows when it is ready. Ignored while a still is already being taken.
   * `3` — **Record tread depth**: SysEx `0x62` + `CC16 = 0–100/127` as in
     §4.1, with the depth sampled **at the press** (if the choice comes
     within 60 s; otherwise the depth at the moment CC23 arrives). One
     measurement per press.
3. Dismissing the prompt needs no message.

**Apps without MIDI (iPhone)** keep `GET /tread.events` open, show the menu
when its `button` count goes up, and answer with `GET /button?action=N`.

If no app is listening (no MIDI, no `/tread.events` client) when the button
is pressed, the tool switches the lens, as in 3.4.x. CC23 also works without a press (the depth
is then sampled when it arrives).

## 5. New SysEx events (tool → app, unsolicited)

Same framing (`F0 7D 42 <id> … F7`) and septet encoding as the existing
responses. Signed values are two's complement truncated to the field width
(`i32` in 5 septets, `i16` in 3 septets — sign-extend from bit 31 / bit 15).

### `0x60` TELEMETRY

| Field | Encoding |
|---|---|
| `timestamp_ms` | u32, 5 septets (tool uptime) |
| `depth_counts` | i32, 5 septets — encoder counts from the zero anchor |
| `depth_um` | i32, 5 septets — micrometres, active calibration applied |
| `accel_x/y/z` | i16 ×3, 3 septets each — raw, **8192 LSB/g** (±4 g) |
| `gyro_x/y/z` | i16 ×3, 3 septets each — raw, **65.5 LSB/(°/s)** (±500 °/s) |
| `camera` | u7 — `0` front, `1` side |
| `flags` | u7 — `0x01` camera streaming, `0x02` camera power fault, `0x04` IMU valid, `0x08` network up |

35 bytes between the id and `F7`. Skipped (never queued) while another SysEx
is going out, so the rate is a maximum.

### `0x61` CAPTURE

| Field | Encoding |
|---|---|
| `capture_id` | u14, 2 septets — increments per `GET /still`, wraps at 16384 |
| `frame_seq` | u32, 5 septets — matches `X-Frame-Seq` of `/capture.jpg` |
| telemetry body | exactly the `0x60` body, sampled at the request |

Never dropped while MIDI is mounted; always followed by `CC16 = 120`.

### `0x62` MEASUREMENT

| Field | Encoding |
|---|---|
| `measurement_id` | u14, 2 septets — increments per measurement, wraps at 16384 |
| `depth_cmm` | i32, 5 septets — depth in **0.01 mm**, rounded to nearest (e.g. `812` = 8.12 mm) |
| `status` | u7 — `0` valid, `1` outside 0.00–25.00 mm |
| `cc16_value` | u7 — the CC16 value that follows: `0–100` or `127` |
| telemetry body | exactly the `0x60` body, sampled at the press (`depth_um` is the unrounded reading) |

44 bytes between the id and `F7`. Never dropped while MIDI is mounted;
always followed by `CC16 = cc16_value`.

## 6. Calibration storage

`IDENTIFY`, `GET`, `PUT`, slots 0 and 1, sanity band, CRC and error codes are
unchanged. The records now live in the MCU's internal flash (sectors 4–7)
instead of an external W25Q, so a slot write is fast (well under the 2 s
timeout already recommended).

## 7. Not in this version

Lasers (always off), OLED (blank).
