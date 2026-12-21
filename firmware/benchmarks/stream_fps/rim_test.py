#!/usr/bin/env python3
"""Rim test: live frame plus pictures at each picture size, with each lens.

Needs firmware with the STILLSIZE test command (3.7.10+). Saves the JPEGs to
the folder given (default 2026-12-14/rim_test) and prints what came back.
"""
import os
import sys
import time

from stream_fps import app_key
from udp_link_test import Link

OUT = sys.argv[1] if len(sys.argv) > 1 else "2026-12-14/rim_test"
SIZES = (1280, 960)
os.makedirs(OUT, exist_ok=True)

link = Link("192.168.7.1", 5005, app_key(None))
link.hello(True)
link.pump(2)
seen = set()


def command(cmd, prefixes, seconds=2.0):
    start = len(link.text)
    link.send(cmd)
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        link.pump(0.05)
        for _, m in link.text[start:]:
            if m.startswith(prefixes):
                return m.strip()
    return None


def picture(name):
    for x in link.done:
        if x[1] == 2:
            seen.add(x[2])
    for _ in range(8):
        reply = command("STILL", ("OK STILL", "BUSY STILL"))
        if reply != "OK STILL":
            link.pump(1.0)
            continue
        end = time.monotonic() + 10
        pic = None
        while time.monotonic() < end and pic is None:
            link.pump(0.1)
            new = [x for x in link.done if x[1] == 2 and x[2] not in seen]
            pic = new[-1] if new else None
        if pic is None:
            break
        seen.add(pic[2])
        link.send(f"GOT {pic[2]}")
        path = os.path.join(OUT, f"{name}_{pic[4]}x{pic[5]}.jpg")
        with open(path, "wb") as f:
            f.write(pic[7])
        print(f"{name}: {pic[4]}x{pic[5]}  {pic[3]} bytes")
        link.pump(2.0)
        return
    print(f"{name}: no picture")


for lens in ("front", "side"):
    print(lens, "->", command(f"CAMERA {lens}", ("OK CAMERA", "ERR")))
    link.pump(3.0)
    live = [x for x in link.done if x[1] != 2][-1]
    with open(os.path.join(OUT, f"{lens}_live_{live[4]}x{live[5]}.jpg"), "wb") as f:
        f.write(live[7])
    for width in SIZES:
        print("  STILLSIZE", width, "->", command(f"STILLSIZE {width}", ("OK STILLSIZE", "ERR STILLSIZE")))
        picture(f"{lens}_still")

command("STILLSIZE 0", ("OK STILLSIZE",))
link.send("BYE")
