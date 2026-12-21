#!/usr/bin/env python3
"""Measure the BrakeWise Plus live video frame rate on /stream.

  record   Record /stream for N seconds, time-stamp every frame, save the raw
           MJPEG plus a per-frame CSV, and print fps / frame size / link speed.
  analyze  Count frames in an existing raw recording (no timestamps, so fps
           uses the recording length you pass).

Examples
  python3 stream_fps.py record -t 30 -o 2026-12-14/recordings/fw3.6.4_run3
  python3 stream_fps.py analyze 2026-12-14/recordings/fw3.6.4_run2_30s.mjpeg -t 30

The app key is read from Appli/App/Src/net_app.c (HTTP_APP_KEY) unless
--key or the BRAKEWISE_KEY environment variable is given.
Only the Python standard library is used.
"""

import argparse
import csv
import os
import re
import socket
import sys
import time

SOI = b"\xff\xd8\xff"
EOI = b"\xff\xd9"
REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))


def app_key(cli_key):
    if cli_key:
        return cli_key
    if os.environ.get("BRAKEWISE_KEY"):
        return os.environ["BRAKEWISE_KEY"]
    src = os.path.join(REPO, "Appli", "App", "Src", "net_app.c")
    m = re.search(r'#define\s+(?:HTTP|NET)_APP_KEY\s+"([^"]+)"', open(src).read())
    if not m:
        sys.exit("no app key: pass --key or set BRAKEWISE_KEY")
    return m.group(1)


def frame_stats(data):
    """Return (frame_count, frame_sizes, frames_without_end_marker)."""
    soi = [m.start() for m in re.finditer(re.escape(SOI), data)]
    sizes = [soi[i + 1] - soi[i] for i in range(len(soi) - 1)]
    broken = sum(1 for i in range(len(soi) - 1) if data.rfind(EOI, soi[i], soi[i + 1]) < 0)
    return len(soi), sizes, broken


def summary(label, frames, sizes, broken, nbytes, seconds):
    kib = [s / 1024 for s in sizes] or [0]
    print(f"{label}: {seconds:.1f} s  frames {frames}  fps {frames / seconds:.2f}  "
          f"frame KiB min/avg/max {min(kib):.0f}/{sum(kib) / len(kib):.1f}/{max(kib):.0f}  "
          f"{nbytes * 8 / seconds / 1e6:.2f} Mbit/s  broken {broken}")


def record(args):
    key = app_key(args.key)
    sock = socket.create_connection((args.host, 80), timeout=5)
    req = (f"GET /stream?id=fpsbench{int(time.time())} HTTP/1.1\r\nHost: {args.host}\r\n"
           f"X-BrakeWise-Key: {key}\r\nConnection: close\r\n\r\n")
    sock.sendall(req.encode())
    sock.settimeout(2)

    buf = bytearray()
    raw = bytearray()
    times = []          # (t_seconds, frame_index, byte_offset)
    t0 = time.monotonic()
    scan_from = 0
    while time.monotonic() - t0 < args.seconds:
        try:
            chunk = sock.recv(65536)
        except socket.timeout:
            continue
        if not chunk:
            break
        now = time.monotonic() - t0
        raw += chunk
        buf += chunk
        # A frame is "received" when the next frame's start marker arrives.
        while True:
            i = buf.find(SOI, scan_from)
            if i < 0:
                scan_from = max(0, len(buf) - 2)
                break
            times.append((now, len(times), len(raw) - len(buf) + i))
            scan_from = i + 3
    sock.close()
    elapsed = time.monotonic() - t0

    base = args.output
    os.makedirs(os.path.dirname(os.path.abspath(base)), exist_ok=True)
    with open(base + ".mjpeg", "wb") as f:
        f.write(raw)
    with open(base + "_frames.csv", "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["frame", "t_s", "byte_offset", "gap_ms"])
        prev = None
        for t, n, off in times:
            w.writerow([n, f"{t:.4f}", off, "" if prev is None else f"{(t - prev) * 1000:.1f}"])
            prev = t

    frames, sizes, broken = frame_stats(bytes(raw))
    summary(os.path.basename(base), frames, sizes, broken, len(raw), elapsed)
    # Per-second frame counts (steady-state check)
    per_s = {}
    for t, _, _ in times:
        per_s[int(t)] = per_s.get(int(t), 0) + 1
    print("frames per second:", " ".join(str(per_s.get(s, 0)) for s in range(int(elapsed))))
    print(f"saved {base}.mjpeg and {base}_frames.csv")


def analyze(args):
    data = open(args.file, "rb").read()
    frames, sizes, broken = frame_stats(data)
    summary(os.path.basename(args.file), frames, sizes, broken, len(data), args.seconds)


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = p.add_subparsers(dest="cmd", required=True)
    r = sub.add_parser("record")
    r.add_argument("-t", "--seconds", type=float, default=30)
    r.add_argument("-o", "--output", required=True, help="output path without extension")
    r.add_argument("--host", default="192.168.7.1")
    r.add_argument("--key")
    r.set_defaults(func=record)
    a = sub.add_parser("analyze")
    a.add_argument("file")
    a.add_argument("-t", "--seconds", type=float, required=True, help="recording length")
    a.set_defaults(func=analyze)
    args = p.parse_args()
    args.func(args)


if __name__ == "__main__":
    main()
