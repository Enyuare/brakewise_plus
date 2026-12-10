# BrakeWise Plus firmware

Firmware for the BrakeWise Plus board (STM32H7S3V8T6). Two USB cameras
(front/side, selected through a TS3USB221 mux) are read over USB_HS as a UVC
host, and streamed to a phone, tablet or computer over USB_FS, which is one
composite device:

- **USB network (CDC-NCM):** the board is `192.168.7.1` and serves video
  and pictures over HTTP to the BrakeWise apps only — MJPEG at `/stream`,
  full-resolution still with `/still`, then `/capture.jpg`. As of firmware
  3.6.0 there is no browser viewer page, and every request must carry the
  app key header (see [Apps only](#apps-only-no-browser-viewing)).
- **USB MIDI "Break Tread Tool":** buttons, depth, IMU, LEDs and camera
  select, compatible with the Break Tread Tool app protocol. **BTN1 records
  a tread-depth measurement** (0.01 mm in SysEx `0x62`, 0.25 mm in CC16).

App-side protocol: [`APP_INTERFACE_BRAKEWISE_PLUS.md`](APP_INTERFACE_BRAKEWISE_PLUS.md).

## Apps only (no browser viewing)

The tool is meant to be used from the BrakeWise apps, not from a web
browser. From firmware 3.6.0:

- There is **no viewer page** at `/` — it is compiled out of the build.
- Every HTTP request must carry the header
  `X-BrakeWise-Key: <key>` (the key is `HTTP_APP_KEY` in
  `Appli/App/Src/net_app.c`, and the matching value is built into the
  Android and iPhone apps). A request without it gets `403 Forbidden`, so
  the tool cannot be viewed by typing the address into a browser.

This keeps casual users in the apps; it is **not** a security boundary,
because the key ships inside the apps. For bench work you can bring the
browser page back by setting `HTTP_VIEWER_PAGE` to `1` and
`HTTP_REQUIRE_APP_KEY` to `0` at the top of `net_app.c`, then rebuilding.

### Ethernet over USB (how the video reaches the apps)

The board's USB port presents itself as a USB Ethernet adapter (CDC-NCM),
so the host sees a new wired network connection with no driver to install.

1. Plug the board into the phone, tablet or computer.
2. The board runs a DHCP server and hands the host `192.168.7.2`
   (`.3`/`.4` for further hosts). The board itself is **`192.168.7.1`**
   (also `http://brakewise.usb` via its DNS server).
3. The app opens the endpoints below, sending the app key on every request.

| Endpoint | Purpose |
|---|---|
| `/stream` | Live MJPEG (`multipart/x-mixed-replace`) |
| `/snapshot.jpg` | Latest frame |
| `/still` | Take a full-resolution still (`202`; `503` while one is in progress) |
| `/capture.jpg` | The last still |
| `/status.json` | Camera, depth, IMU, LED state, last BTN1 measurement |
| `/tread.events` | Live tread depth + button-press feed (server-sent events) |
| `/camera?front` / `/camera?side` | Select camera |
| `/led?ch=1\|2\|ext&v=0..100` | Illumination |
| `/button?action=1..3` | Answer the tool-button prompt |

Every request needs the `X-BrakeWise-Key` header; `/` returns `404`.
The same cable also carries the USB MIDI "Break Tread Tool" interface.

### Host support

| Host | USB Ethernet (CDC-NCM) |
|---|---|
| Windows 11 (and Windows 10 with 2021+ updates) | Built in |
| macOS | Built in |
| Linux | Built in |
| iPad / iPhone (USB-C, or Lightning camera adapter) | Built in |
| Android | **Device-dependent** — many phones/tablets support USB Ethernet, some lack NCM. Test the target tablet. |

### Limits

- **Speed:** the board's port is full-speed USB (12 Mbit/s), so expect
  roughly 640×480 at 5–10 fps for the live view.
- **Stills:** `/still` switches the camera to its largest MJPEG size for one
  frame (about 0.5–2 s). The board has no external RAM, so a still must fit
  in 416 KB — usually fine for 1080p; larger sensors step down to the
  biggest size that fits. Details in the app interface doc, §3.1.
- **No internet on this link:** the host gets a second network with no
  internet. Phones/computers normally keep using Wi-Fi or cellular for
  internet; some Android devices may warn "no internet" or prefer the wired
  link.

### First bring-up checks

1. Plug into a laptop: a new network adapter with a `192.168.7.x` address
   should appear (proves the USB Ethernet side).
2. Check the HTTP side with the app key, e.g.
   `curl -H "X-BrakeWise-Key: <key>" http://192.168.7.1/status.json`.
   Without the header the tool answers `403`.
3. Connect a camera and open the app (or
   `curl -H "X-BrakeWise-Key: <key>" http://192.168.7.1/snapshot.jpg`).
4. Repeat on the target Android tablet.

## Layout

| Path | Contents |
|---|---|
| `BrakeWise_Plus.ioc` | STM32CubeMX configuration (pins match the V3 schematic) |
| `Boot/` | Runs from internal flash (max 32 KB), maps the external flash and jumps to Appli |
| `Appli/` | Application, runs in place from the MX25L3233F at `0x90000000` |
| `Appli/App/` | Hand-written application code (survives CubeMX regeneration) |
| `ExtMemLoader/` | Builds the external-flash loader (`.stldr`) for flashing/debugging |
| `Middlewares/` | TinyUSB 0.21.0, lwIP, ST USB Host Library (one local patch in `usbh_ctlreq.c`), ST ExtMem. TinyUSB and lwIP are trimmed to the sources the build uses plus their licences. |
| `APP_INTERFACE_BRAKEWISE_PLUS.md` | What the phone/tablet app needs to know (USB IDs, HTTP endpoints, MIDI/SysEx messages) |
| `backups/` | Local only (git-ignored): old `.bak` copies of edited files |

## Build and flash

Needs STM32CubeCLT (tested with 1.23.0 in `/opt/st/stm32cubeclt_1.23.0`).
Open the folder in VS Code with the STM32Cube extension: `Ctrl+Shift+B`
builds everything, `F5` flashes Boot + Appli and debugs. Or from a shell:

```
cmake --preset Debug && cmake --build --preset Debug
cp ExtMemLoader/build/BrakeWise_Plus_ExtMemLoader.elf ExtMemLoader/BrakeWise_Plus_MX25L3233F.stldr
STM32_Programmer_CLI -c port=SWD mode=UR freq=100 -w Boot/build/BrakeWise_Plus_Boot.elf -v
STM32_Programmer_CLI -c port=SWD mode=UR freq=100 -el ExtMemLoader/BrakeWise_Plus_MX25L3233F.stldr -w Appli/build/BrakeWise_Plus_Appli.elf -v -rst
```

SWD connects only under reset (`mode=UR`), at 100 kHz on the current boards;
re-run the command if it reports "No STM32 target found". After a firmware
change only Appli needs reflashing.

## Status

Firmware 3.6.0 (apps only, no browser viewer). Runs on the first V1 boards;
bring-up results are in the BrakeWise V1 Main PCB test report (SN001).

## Android app

`android_app/` is the Break Tread Tool Android app
([Enyuare/ati-brake-tread-tool-app](https://github.com/Enyuare/ati-brake-tread-tool-app)),
included as a git submodule. Clone with `git clone --recursive`, or run
`git submodule update --init` in an existing clone.
