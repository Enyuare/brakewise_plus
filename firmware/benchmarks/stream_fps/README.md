# Live video frame rate (/stream) benchmarks

Tools and results for the BrakeWise Plus live MJPEG stream over the USB
network link (board 192.168.7.1, full-speed USB, CDC-NCM).

## Tools

| File | What it does |
|---|---|
| `stream_fps.py record -t 30 -o <dir>/<name>` | Records `/stream`, time-stamps each frame, saves `<name>.mjpeg` + `<name>_frames.csv`, prints fps, frame size, link speed, broken frames, frames per second. |
| `stream_fps.py analyze <file>.mjpeg -t <seconds>` | Counts frames in an existing recording (fps uses the length you give). |
| `flash_appli.sh` | Flashes `Appli/build/BrakeWise_Plus_Appli.elf` over SWD with retries (default 50 kHz, 5 tries); logs in `flash_logs/`. |

Quick check without the script (needs the app key from `net_app.c`):

```
curl -s -m 30 -H "X-BrakeWise-Key: <key>" http://192.168.7.1/stream -o run.mjpeg
python3 stream_fps.py analyze run.mjpeg -t 30
```

## Results 2026-12-14 (board BTT-003F00563233510B33333539, laptop via powered hub)

| Firmware | Change | Run | Frames | fps | Avg frame (KiB) | Link (Mbit/s) | Broken |
|---|---|---|---|---|---|---|---|
| 3.6.3 | live 640x480, NCM IN NTB 3 x 2048 | 20 s | 102 | 5.10 | 49.7 | 2.06 | 0 |
| 3.6.3 | same | 30 s | 146 | 4.87 | 51.3 | 2.04 | 0 |
| 3.6.4 | NCM IN NTB 2 x 8192 (batching), frame pool 400 KB | 20 s | 214 | 10.70 | 44.1 | 3.86 | 0 |
| 3.6.4 | same | 30 s | 309 | 10.30 | 46.1 | 3.89 | 0 |
| 3.6.4 | same, timed with stream_fps.py | 15 s | 155 | 10.33 | 46.4 | 3.92 | 0 |

3.6.4 frames per second (timed run): 9 10 10 11 10 11 10 11 11 10 10 11 11 10 10 - steady, no stalls.

- 3.6.4: host accepted 8192-byte NTBs (`/sys/class/net/enx*/cdc_ncm/rx_max` = 8192).
  Ping 4.0-4.3 ms during/after streaming. Two 1280x720 stills OK (~130 KB) and
  live resumed at 640x480. Board counters: frames_dropped 0.
- The scene changed between the 3.6.3 and 3.6.4 runs (frames ~10 % smaller);
  the link speed nearly doubled, so the gain is from the USB change.
- Not yet measured: the Android/iPhone apps on real devices; 720p live.

Folder `2026-12-14/`: `recordings/` raw MJPEG captures (runs 1-2 made with curl,
no per-frame timestamps; run 3 has `_frames.csv`), `frames/` sample
live frames and stills, `flash_logs/` every SWD flash try of the day
(3.6.1 tries 1-3 at 100 kHz, rest 50 kHz; failures were SWD wiring dropouts).

## TCP vs UDP, 2026-12-14 (fw 3.6.5-udptest, same scene, runs alternated)

fw 3.6.5 = 3.6.4 + a test-only UDP sender on port 5005 (`net_app.c`,
`UDP_VIDEO_TEST`); receiver `udp_fps.py`. Apps unaffected.

| Run | Transport | Frames | fps | Avg frame (KiB) | Link (Mbit/s) | Lost |
|---|---|---|---|---|---|---|
| 1 | UDP | 328 | 16.41 | 40.5 | 5.49 | 0 of 9544 datagrams |
| 1 | TCP | 245 | 12.25 | 40.4 | 4.05 | 0 broken frames |
| 2 | UDP | 413 | 20.64 | 40.9 | 6.97 | 13 of 12100 datagrams (1 frame incomplete) |
| 2 | TCP | 249 | 12.44 | 40.8 | 4.15 | 0 broken frames |

- UDP run 2 held 19-22 fps every second at ~7 Mbit/s. UDP run 1 did the same
  for 9 s, then fell to 10-13 fps (3.5-4.5 Mbit/s) with frames the same size:
  cause unknown (not frame size).
- TCP held 12-13 fps every second at ~4.1 Mbit/s.
- With the same frames, UDP moved ~1.7x the data of TCP, so TCP (lwIP send
  buffer 6 x MSS = 8.7 KB, copied into the 32 KB lwIP heap) is now a limit.
  Next cheap test: a larger TCP_SND_BUF (no app change).
