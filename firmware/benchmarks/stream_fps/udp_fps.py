#!/usr/bin/env python3
"""Receive the UDP video TEST stream (fw 3.6.5-udptest) and measure it.

Sends "START <seconds> <app key>" to the board's UDP port 5005, then
reassembles frames from datagrams
    u32 seq | u16 chunk | u16 chunks | u32 frame_len | data   (little endian)
and prints fps, frame size, link speed, frames complete vs incomplete
(lost datagrams), and frames per second.

  python3 udp_fps.py -t 30 -o 2026-12-14/recordings/fw3.6.5_udp_run1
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

HDR = struct.Struct("<IHHI")


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("-t", "--seconds", type=int, default=30)
    p.add_argument("-o", "--output", help="output path without extension (CSV of frames)")
    p.add_argument("--host", default="192.168.7.1")
    p.add_argument("--port", type=int, default=5005)
    p.add_argument("--key")
    args = p.parse_args()

    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    s.setsockopt(socket.SOL_SOCKET, socket.SO_RCVBUF, 4 * 1024 * 1024)
    s.bind(("", 0))
    s.settimeout(0.5)
    s.sendto(f"START {args.seconds} {app_key(args.key)}".encode(), (args.host, args.port))

    frames = {}          # seq -> {"chunks": n, "len": L, "got": set(), "t_first": t, "t_last": t}
    nbytes = 0
    datagrams = 0
    t0 = time.monotonic()
    while time.monotonic() - t0 < args.seconds + 1.0:
        try:
            d, _ = s.recvfrom(2048)
        except socket.timeout:
            continue
        now = time.monotonic() - t0
        if len(d) < HDR.size:
            continue
        seq, chunk, chunks, flen = HDR.unpack_from(d)
        datagrams += 1
        nbytes += len(d)
        f = frames.setdefault(seq, {"chunks": chunks, "len": flen, "got": set(), "t_first": now, "t_last": now})
        f["got"].add(chunk)
        f["t_last"] = now
    s.sendto(b"STOP", (args.host, args.port))
    s.close()

    if not frames:
        sys.exit("no UDP video received (is fw 3.6.5-udptest on the board?)")
    complete = [q for q, f in frames.items() if len(f["got"]) == f["chunks"]]
    incomplete = len(frames) - len(complete)
    expected_dgrams = sum(f["chunks"] for f in frames.values())
    t_first = min(f["t_first"] for f in frames.values())
    t_last = max(f["t_last"] for f in frames.values())
    span = max(t_last - t_first, 1e-6)
    sizes = [frames[q]["len"] / 1024 for q in complete] or [0]
    seqs = sorted(frames)
    skipped = sum(b - a - 1 for a, b in zip(seqs, seqs[1:]) if b - a > 1)

    print(f"UDP {span:.1f} s  frames complete {len(complete)}  incomplete {incomplete}  "
          f"fps {len(complete) / span:.2f}  frame KiB min/avg/max {min(sizes):.0f}/{sum(sizes) / len(sizes):.1f}/{max(sizes):.0f}  "
          f"{nbytes * 8 / span / 1e6:.2f} Mbit/s  datagrams {datagrams}/{expected_dgrams} "
          f"(lost {expected_dgrams - datagrams})  camera frames skipped by sender {skipped}")
    per_s = {}
    for q in complete:
        k = int(frames[q]["t_last"] - t_first)
        per_s[k] = per_s.get(k, 0) + 1
    print("frames per second:", " ".join(str(per_s.get(i, 0)) for i in range(int(span))))

    if args.output:
        os.makedirs(os.path.dirname(os.path.abspath(args.output)), exist_ok=True)
        with open(args.output + "_frames.csv", "w", newline="") as fh:
            w = csv.writer(fh)
            w.writerow(["seq", "t_done_s", "frame_bytes", "chunks", "chunks_received", "complete"])
            for q in seqs:
                f = frames[q]
                w.writerow([q, f"{f['t_last'] - t_first:.4f}", f["len"], f["chunks"], len(f["got"]),
                            int(len(f["got"]) == f["chunks"])])
        print(f"saved {args.output}_frames.csv")


if __name__ == "__main__":
    main()
