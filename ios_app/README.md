# BrakeWise Plus — iPhone app

SwiftUI app for the BrakeWise Plus tool, matching the tablet app's ATI look.
It talks to the tool over the USB cable only: the tool appears to the iPhone as
a wired Ethernet adapter (CDC-NCM, tool = `192.168.7.1`) and serves everything
over HTTP — live video (`/stream`), live tread depth (`/tread.events`), lens
switch (`/camera`), illumination (`/led`) and full-resolution pictures
(`/still` + `/capture.jpg`). No MIDI is needed on the iPhone.

Needs tool firmware **3.4.11 or later**; the tool-button prompt (switch
camera / take picture / record tread depth) needs **3.5.0**. Pictures go to Photos and to the
Files app (On My iPhone › BrakeWise Plus › Captures).

## Build and install (needs a Mac)

You need a Mac with **Xcode 15 or newer** (free from the Mac App Store), an
Apple ID, and the iPhone with its cable. iOS 16 or newer.

1. Copy this `ios_app` folder to the Mac.
2. Install XcodeGen once (it turns `project.yml` into an Xcode project):
   ```
   brew install xcodegen          # Homebrew: https://brew.sh
   ```
3. Generate the project and open it:
   ```
   cd ios_app
   xcodegen
   open BrakeWisePlus.xcodeproj
   ```
4. In Xcode, select the **BrakeWisePlus** target › **Signing & Capabilities**:
   tick *Automatically manage signing* and pick your **Team** (add your Apple
   ID under Xcode › Settings › Accounts if the list is empty). If Xcode says
   the bundle ID is taken, change `com.enyuare.brakewiseplus` to something
   unique, e.g. `com.enyuare.brakewiseplus.yourname`.
5. On the iPhone: Settings › Privacy & Security › **Developer Mode** › On
   (the phone restarts). This option only appears after the iPhone has been
   connected to Xcode once.
6. Plug the iPhone into the Mac, pick it as the run destination at the top of
   Xcode, and press **Run** (⌘R).
7. The first time, the iPhone will refuse to open an app from an unknown
   developer: Settings › General › **VPN & Device Management** › your Apple
   ID › **Trust**. Then open the app.

With a free Apple ID the app stops opening after **7 days**; press Run again
to reinstall. A paid Apple Developer account (99 USD/year) gives 1-year
installs and TestFlight for handing it to other people.

## Using it

1. Plug the tool into the iPhone (USB-C iPhone: straight in; Lightning
   iPhone: Apple's Lightning to USB 3 Camera Adapter, with power plugged in).
2. Open the app. When iOS asks to **find devices on your local network**, tap
   **Allow** — without it the app cannot reach the tool. (Change it later in
   Settings › BrakeWise Plus › Local Network.)
3. The header shows **Connected**, the camera starts within a few seconds and
   *Tread depth* shows **Live**.
4. Front/Side switches lens A/B; *Take picture* saves a full-resolution
   picture; the first time, allow adding to Photos.

If it stays on "No tool": open Safari at `http://192.168.7.1` — if the tool's
own page doesn't load either, the cable/adapter or tool is the problem, not
the app.

## Files

| File | What |
|---|---|
| `BoardClient.swift` | HTTP to the tool: status, camera, LED, still; MJPEG and tread-event streams |
| `ToolModel.swift` | App state: connection, video, depth, pictures, log |
| `ContentView.swift` | The screen |
| `Theme.swift` | ATI colours and shared pieces |
| `project.yml` | XcodeGen spec (bundle ID, iOS 16, Info.plist keys) |
