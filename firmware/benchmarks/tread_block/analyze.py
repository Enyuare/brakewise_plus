#!/usr/bin/env python3
"""Analyze tread-block readings: accuracy vs each hole's known depth.

Reads readings.csv (from capture.py) and config.json, then per hole reports:
  - mean raw tool reading and spread (std, min..max)
  - measured depth  = reference_mm - mean raw reading
  - error           = measured depth - hole depth
and an overall summary (mean abs error, max abs error, bias). Writes a plot
to accuracy.png if matplotlib is available.

Usage:
    python3 analyze.py
    python3 analyze.py --in mine.csv --reference 13.311
"""
import argparse
import csv
import json
import os
import statistics as st

HERE = os.path.dirname(os.path.abspath(__file__))


def load_config(path):
    with open(path) as f:
        return json.load(f)


def load_rows(path):
    with open(path) as f:
        return list(csv.DictReader(f))


def main():
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--config", default=os.path.join(HERE, "config.json"))
    ap.add_argument("--in", dest="infile", default=os.path.join(HERE, "readings.csv"))
    ap.add_argument("--reference", type=float,
                    help="override reference_mm from config")
    ap.add_argument("--plot", default=os.path.join(HERE, "accuracy.png"))
    args = ap.parse_args()

    cfg = load_config(args.config)
    ref = args.reference if args.reference is not None else float(cfg["reference_mm"])
    if not os.path.exists(args.infile):
        raise SystemExit(f"No readings file at {args.infile}. Run capture.py first.")
    rows = load_rows(args.infile)
    if not rows:
        raise SystemExit("readings.csv is empty.")

    # group raw readings by hole depth
    by_hole = {}
    full_mms = []
    for r in rows:
        try:
            depth = float(r["hole_mm"])
            mm = float(r["reading_mm"])
        except (ValueError, KeyError):
            continue
        by_hole.setdefault(depth, []).append(mm)
        if r.get("full_mm"):
            try:
                full_mms.append(float(r["full_mm"]))
            except ValueError:
                pass

    tool_full = st.mean(full_mms) if full_mms else None

    print(f"reference_mm = {ref:.3f}  (measured_depth = reference_mm - reading)")
    if tool_full is not None:
        print(f"tool-reported full stroke = {tool_full:.3f} mm "
              f"(cross-check reference)")
    print()
    hdr = ("hole_mm", "n", "read_mean", "read_sd", "read_min", "read_max",
           "measured", "error")
    print("{:>7} {:>3} {:>9} {:>7} {:>8} {:>8} {:>9} {:>8}".format(*hdr))

    results = []
    for depth in sorted(by_hole):
        vals = by_hole[depth]
        mean = st.mean(vals)
        sd = st.pstdev(vals) if len(vals) > 1 else 0.0
        measured = ref - mean
        err = measured - depth
        results.append((depth, measured, err))
        print("{:>7.2f} {:>3d} {:>9.3f} {:>7.3f} {:>8.3f} {:>8.3f} "
              "{:>9.3f} {:>+8.3f}".format(
                  depth, len(vals), mean, sd, min(vals), max(vals),
                  measured, err))

    if results:
        errs = [e for _, _, e in results]
        abs_errs = [abs(e) for e in errs]
        print()
        print(f"Overall:  mean|error| = {st.mean(abs_errs):.3f} mm   "
              f"max|error| = {max(abs_errs):.3f} mm   "
              f"bias(mean error) = {st.mean(errs):+.3f} mm")
        if len(results) > 1:
            # best-fit line measured = a*depth + b, to spot a scale/offset error
            xs = [d for d, _, _ in results]
            ys = [m for _, m, _ in results]
            n = len(xs)
            mx, my = st.mean(xs), st.mean(ys)
            denom = sum((x - mx) ** 2 for x in xs)
            if denom:
                a = sum((x - mx) * (y - my) for x, y in zip(xs, ys)) / denom
                b = my - a * mx
                print(f"Best-fit:  measured = {a:.4f} * actual {b:+.4f}  "
                      f"(ideal slope 1.000, offset 0.000)")

    # plot
    try:
        import matplotlib
        matplotlib.use("Agg")
        import matplotlib.pyplot as plt

        xs = [d for d, _, _ in results]
        ys = [m for _, m, _ in results]
        fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(11, 4.5))
        lo, hi = min(xs) - 1, max(xs) + 1
        ax1.plot([lo, hi], [lo, hi], "--", color="gray", label="ideal (y=x)")
        ax1.plot(xs, ys, "o-", color="#2563eb", label="measured")
        ax1.set_xlabel("actual hole depth (mm)")
        ax1.set_ylabel("tool measured depth (mm)")
        ax1.set_title("Measured vs actual")
        ax1.legend()
        ax1.grid(True, alpha=0.3)

        errs = [m - d for d, m, _ in results]
        ax2.axhline(0, color="gray", lw=1)
        ax2.bar([str(int(d)) if d == int(d) else str(d) for d in xs], errs,
                color="#ef4444")
        ax2.set_xlabel("hole depth (mm)")
        ax2.set_ylabel("error (measured - actual, mm)")
        ax2.set_title("Error per hole")
        ax2.grid(True, axis="y", alpha=0.3)

        fig.suptitle("BrakeWise tread-depth accuracy")
        fig.tight_layout()
        fig.savefig(args.plot, dpi=110)
        print(f"\nPlot saved to {args.plot}")
    except Exception as e:  # noqa: BLE001
        print(f"\n(No plot: {e})")


if __name__ == "__main__":
    main()
