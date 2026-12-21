#!/usr/bin/env python3
"""Capture tread-depth readings for each hole of the reference block.

For each hole in config.json it prompts you to push the probe into that hole,
takes several readings from the tool's /tread.events stream, and appends the
raw readings to readings.csv.

Usage:
    python3 capture.py                 # all holes, in order
    python3 capture.py --holes 6 8     # only the 6 mm and 8 mm holes
    python3 capture.py --out mine.csv   # write to a different CSV

Nothing here converts to depth -- that happens in analyze.py, so you can
re-analyze with a different reference_mm without re-capturing.
"""
import argparse
import csv
import json
import os
import sys
import time
from datetime import datetime, timezone

import requests

HERE = os.path.dirname(os.path.abspath(__file__))


def load_config(path):
    with open(path) as f:
        return json.load(f)


def read_sample(cfg):
    """Return one (mm, counts, full_mm, full_counts, cpm) tuple from the tool.

    Reads a single JSON event from the /tread.events SSE stream.
    """
    url = cfg["base_url"] + cfg["endpoint"]
    headers = {cfg["app_key_header"]: cfg["app_key"]}
    with requests.get(url, headers=headers, stream=True, timeout=5) as r:
        if r.status_code == 403:
            raise SystemExit("403 Forbidden -- wrong or missing app key in config.json")
        r.raise_for_status()
        for raw in r.iter_lines(decode_unicode=True):
            if not raw or not raw.startswith("data:"):
                continue
            payload = raw[len("data:"):].strip()
            if not payload:
                continue
            d = json.loads(payload)
            return (d.get("mm"), d.get("counts"), d.get("full_mm"),
                    d.get("full_counts"), d.get("cpm"))
    raise SystemExit("No reading received from the tool.")


def capture_hole(cfg, depth, writer):
    n = int(cfg["samples_per_hole"])
    interval = float(cfg["sample_interval_s"])
    print(f"\n=== Hole {depth} mm ===")
    input(f"  Rest the tool's foot flat on the block and push the probe to the "
          f"bottom of the {depth} mm hole; hold steady, then press Enter...")
    time.sleep(float(cfg["settle_s"]))
    print(f"  Taking {n} readings...")
    rows = []
    for i in range(n):
        mm, counts, full_mm, full_counts, cpm = read_sample(cfg)
        ts = datetime.now(timezone.utc).isoformat()
        rows.append((ts, depth, i + 1, mm, counts, full_mm, full_counts, cpm))
        print(f"    {i + 1:2d}/{n}  mm={mm:>7}  counts={counts}")
        time.sleep(interval)
    for row in rows:
        writer.writerow(row)
    mms = [r[3] for r in rows if r[3] is not None]
    if mms:
        print(f"  Hole {depth} mm: raw reading mean={sum(mms) / len(mms):.3f} "
              f"min={min(mms):.3f} max={max(mms):.3f}")
    return len(rows)


def main():
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--config", default=os.path.join(HERE, "config.json"))
    ap.add_argument("--out", default=os.path.join(HERE, "readings.csv"))
    ap.add_argument("--holes", nargs="*", type=float,
                    help="only capture these hole depths (mm)")
    args = ap.parse_args()

    cfg = load_config(args.config)
    holes = args.holes if args.holes else cfg["holes_mm"]

    # quick connectivity check
    try:
        mm, counts, *_ = read_sample(cfg)
    except requests.exceptions.RequestException as e:
        raise SystemExit(f"Cannot reach the tool at {cfg['base_url']}: {e}\n"
                         f"Plug the tool into this computer and check the USB "
                         f"network is up (ping 192.168.7.1).")
    print(f"Tool connected. Current reading: mm={mm} counts={counts}")

    new_file = not os.path.exists(args.out)
    with open(args.out, "a", newline="") as f:
        w = csv.writer(f)
        if new_file:
            w.writerow(["utc_time", "hole_mm", "sample", "reading_mm",
                        "reading_counts", "full_mm", "full_counts", "cpm"])
        total = 0
        for depth in holes:
            total += capture_hole(cfg, depth, w)
    print(f"\nSaved {total} readings to {args.out}")
    print("Now run:  python3 analyze.py")


if __name__ == "__main__":
    main()
