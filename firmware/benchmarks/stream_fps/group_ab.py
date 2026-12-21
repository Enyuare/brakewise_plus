#!/usr/bin/env python3
"""A/B of USB transfer grouping on fw 3.7.4+ (UDP command GROUP on|off).

Alternates GROUP on / GROUP off on the same scene and prints, per run, live
fps, link speed and live frames lost to missing datagrams. Leaves the board
in GROUP on (the default) at the end.

  python3 group_ab.py                 # 2 rounds x 10 s each
  python3 group_ab.py -t 20 -r 3
"""

import argparse
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from stream_fps import app_key  # noqa: E402
from udp_link_test import Link  # noqa: E402


def run(link, mode, seconds):
    link.send(f"GROUP {mode}")
    reply = link.wait_text("OK GROUP", 2.0)
    if reply != f"OK GROUP {mode}":
        print(f"GROUP {mode} -> {reply!r}: firmware without GROUP?")
        return None
    link.pump(1.0)                       # let the change settle
    n_done, n_text = len(link.done), len(link.text)
    link.images.clear()
    t0 = time.monotonic()
    link.pump(seconds)
    dt = time.monotonic() - t0
    live = [x for x in link.done[n_done:] if x[1] == 1]
    got = {x[2] for x in live}
    started = {seq for (kind, seq, _cap) in link.images if kind == 1} | got
    lost = len(started - got)
    size = sum(x[3] for x in live)
    return {
        "mode": mode,
        "fps": len(live) / dt,
        "kib": size / max(1, len(live)) / 1024,
        "mbit": size * 8 / dt / 1e6,
        "lost": lost,
        "frames": len(live),
    }


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--host", default="192.168.7.1")
    ap.add_argument("-t", "--seconds", type=float, default=10.0)
    ap.add_argument("-r", "--rounds", type=int, default=2)
    ap.add_argument("--key", default=None, help="app key (default: read from net_app.c)")
    a = ap.parse_args()

    link = Link(a.host, 5005, app_key(a.key))
    link.hello(force=True)
    if link.wait_text("OK HELLO", 3.0) is None:
        sys.exit("no answer from the board")
    results = []
    try:
        for _ in range(a.rounds):
            for mode in ("on", "off"):
                r = run(link, mode, a.seconds)
                if r is None:
                    sys.exit(1)
                results.append(r)
                print(f"GROUP {mode:3}: {r['fps']:5.1f} fps  {r['kib']:5.1f} KiB/frame  "
                      f"{r['mbit']:5.2f} Mbit/s  lost {r['lost']} of {r['frames'] + r['lost']} frames")
    finally:
        link.send("GROUP on")
        link.wait_text("OK GROUP", 1.0)
        link.last_hello = time.monotonic() + 3600
        link.send("BYE")
    for mode in ("on", "off"):
        rs = [r for r in results if r["mode"] == mode]
        print(f"average GROUP {mode:3}: {sum(r['fps'] for r in rs) / len(rs):5.1f} fps  "
              f"{sum(r['mbit'] for r in rs) / len(rs):5.2f} Mbit/s  "
              f"lost {sum(r['lost'] for r in rs)} frames")


if __name__ == "__main__":
    main()
