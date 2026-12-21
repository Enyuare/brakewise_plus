#!/usr/bin/env python3
"""Bench test of the fw 3.7.0 UDP app link (port 5005), no app needed.

  python3 udp_link_test.py            # full check: HELLO, STATUS, live fps,
                                      # TREAD rate, STILL picture + GOT,
                                      # CAMERA toggle, LED, BYE
  python3 udp_link_test.py -t 30 --live-only -o 2026-12-14/recordings/fw3.7.0_live

Saves the picture (and with -o a per-frame CSV) so it can be looked at.
"""

import argparse
import csv
import os
import socket
import struct
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from stream_fps import app_key  # noqa: E402

HDR = struct.Struct("<2sBBIHHIHHHH")   # 24 bytes


class Link:
    def __init__(self, host, port, key):
        self.addr = (host, port)
        self.key = key
        self.s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        self.s.setsockopt(socket.SOL_SOCKET, socket.SO_RCVBUF, 4 * 1024 * 1024)
        self.s.bind(("", 0))
        self.s.settimeout(0.05)
        self.last_hello = 0.0
        self.images = {}     # (kind, seq) -> dict
        self.done = []       # completed images: (t, kind, seq, bytes, w, h, capture_id, jpeg)
        self.text = []       # (t, str)
        self.t0 = time.monotonic()

    def send(self, msg):
        self.s.sendto(msg.encode(), self.addr)

    def hello(self, force=False):
        now = time.monotonic()
        if force or now - self.last_hello >= 1.0:
            self.send(f"HELLO {self.key}")
            self.last_hello = now

    def pump(self, seconds):
        end = time.monotonic() + seconds
        while time.monotonic() < end:
            self.hello()
            try:
                d, _ = self.s.recvfrom(2048)
            except socket.timeout:
                continue
            t = time.monotonic() - self.t0
            if d[:2] == b"BW" and len(d) >= HDR.size:
                _, kind, _, seq, chunk, chunks, total, w, h, cap, _ = HDR.unpack_from(d)
                im = self.images.setdefault((kind, seq, cap), {"parts": {}, "chunks": chunks, "total": total})
                im["parts"][chunk] = d[HDR.size:]
                if len(im["parts"]) == chunks:
                    jpeg = b"".join(im["parts"][i] for i in range(chunks))
                    self.done.append((t, kind, seq, len(jpeg), w, h, cap, jpeg))
                    del self.images[(kind, seq, cap)]
            else:
                self.text.append((t, d.decode(errors="replace")))

    def wait_text(self, prefix, seconds=2.0):
        end = time.monotonic() + seconds
        seen = len(self.text)
        while time.monotonic() < end:
            self.pump(0.05)
            for t, m in self.text[seen:]:
                if m.startswith(prefix):
                    return m
            seen = len(self.text)
        return None


def live_stats(link, t_from, t_to, label):
    frames = [x for x in link.done if x[1] == 1 and t_from <= x[0] < t_to]
    tread = [m for t, m in link.text if m.startswith("TREAD ") and t_from <= t < t_to]
    span = t_to - t_from
    if not frames:
        print(f"{label}: no live frames")
        return frames
    kib = [f[3] / 1024 for f in frames]
    bad = sum(1 for f in frames if not (f[7][:2] == b"\xff\xd8" and f[7].rstrip(b"\x00")[-2:] == b"\xff\xd9"))
    per_s = {}
    for f in frames:
        per_s[int(f[0] - t_from)] = per_s.get(int(f[0] - t_from), 0) + 1
    print(f"{label}: {span:.1f} s  live frames {len(frames)}  fps {len(frames) / span:.2f}  "
          f"frame KiB avg {sum(kib) / len(kib):.1f}  {sum(f[3] for f in frames) * 8 / span / 1e6:.2f} Mbit/s  "
          f"not-JPEG {bad}  {frames[0][4]}x{frames[0][5]}  TREAD/s {len(tread) / span:.1f}  "
          f"incomplete (dropped) {sum(1 for k in link.images if k[0] == 1)}")
    print("  frames per second:", " ".join(str(per_s.get(i, 0)) for i in range(int(span))))
    return frames


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("-t", "--seconds", type=float, default=15)
    p.add_argument("--live-only", action="store_true")
    p.add_argument("-o", "--output", help="path without extension for CSV + picture")
    p.add_argument("--host", default="192.168.7.1")
    p.add_argument("--key")
    a = p.parse_args()

    link = Link(a.host, 5005, app_key(a.key))
    ok = True

    link.hello(force=True)
    r = link.wait_text("OK HELLO", 2.0)
    print("HELLO ->", r)
    if not r:
        sys.exit("no reply to HELLO (fw 3.7.0 on the board? key?)")

    if not a.live_only:
        link.send("STATUS")
        r = link.wait_text("STATUS ", 2.0)
        print("STATUS ->", (r or "none")[:160], "...")
        ok &= r is not None

    t1 = time.monotonic() - link.t0
    link.pump(a.seconds)
    t2 = time.monotonic() - link.t0
    frames = live_stats(link, t1, t2, "LIVE")
    ok &= len(frames) > 0

    if not a.live_only:
        link.send("STILL")
        r = link.wait_text("OK STILL", 2.0) or "none"
        print("STILL ->", r)
        end = time.monotonic() + 8
        pic = None
        while time.monotonic() < end and pic is None:
            link.pump(0.1)
            pics = [x for x in link.done if x[1] == 2]
            pic = pics[-1] if pics else None
        if pic:
            link.send(f"GOT {pic[2]}")
            print(f"PICTURE -> {pic[4]}x{pic[5]}  {pic[3]} bytes  seq {pic[2]}  capture_id {pic[6]}  "
                  f"JPEG {'ok' if pic[7][:2] == b'\xff\xd8' else 'BAD'}")
            out = (a.output or "udp_link_test") + "_picture.jpg"
            open(out, "wb").write(pic[7])
            print("  saved", out)
        else:
            print("PICTURE -> none received")
            ok = False
        link.pump(1.0)
        n_pics = len([x for x in link.done if x[1] == 2])
        print(f"  pictures received after GOT: {n_pics} (1 = no needless resend)")

        for cmd, want in (("CAMERA toggle", "OK CAMERA"), ("CAMERA toggle", "OK CAMERA"),
                          ("LED 1 0", "OK LED"), ("BOGUS", "ERR UNKNOWN")):
            link.send(cmd)
            r = link.wait_text(want, 2.0)
            print(f"{cmd} -> {r}")
            ok &= r is not None
        for name in ("camlog", "looptime"):         # fw 3.7.2+: was GET /camlog, /looptime
            seen = len(link.text)
            link.send(f"DEBUG {name}")
            link.pump(1.0)
            parts = [m for _, m in link.text[seen:] if m.startswith(f"DEBUG {name} ")]
            body = "".join(m.split("\n", 1)[1] if "\n" in m else "" for m in parts)
            first = body.strip().splitlines()[:1]
            print(f"DEBUG {name} -> {len(parts)} part(s), {len(body)} bytes  {first[0][:70] if first else ''}")
            ok &= len(parts) > 0
        t3 = time.monotonic() - link.t0
        link.pump(3)
        live_stats(link, t3, time.monotonic() - link.t0, "LIVE after picture + lens switches")

    link.last_hello = time.monotonic() + 3600   # stop keep-alive first (pump() sends HELLO)
    link.send("BYE")
    link.pump(0.5)                              # frames already in flight
    n0 = len(link.done)
    link.pump(1.0)
    print(f"BYE -> frames after BYE: {len(link.done) - n0} (want 0)")

    if a.output:
        os.makedirs(os.path.dirname(os.path.abspath(a.output)), exist_ok=True)
        with open(a.output + "_frames.csv", "w", newline="") as fh:
            w = csv.writer(fh)
            w.writerow(["t_s", "kind", "seq", "bytes", "width", "height", "capture_id"])
            for f in link.done:
                w.writerow([f"{f[0]:.4f}", f[1], f[2], f[3], f[4], f[5], f[6]])
        print("saved", a.output + "_frames.csv")
    print("RESULT:", "PASS" if ok else "FAIL")


if __name__ == "__main__":
    main()
