# Tread-depth accuracy benchmark (reference block)

Checks how accurately the BrakeWise tool measures tread depth, using a
3D-printed reference block with holes of known depth (2, 4, 6, 8, 10, 12 mm).
You push the probe into each hole; the scripts record the tool's readings and
compare them to the known depths.

## How depth is read

The tool's probe is a spring-returned pin. At rest it is fully extended, and
the firmware zeroes that rest position at power-on. The tool reports **how far
the pin is pushed *in* from rest** (`mm`, 0 at rest up to ~13.3 mm when flush),
on `GET /tread.events` (needs the `X-BrakeWise-Key` header). No firmware change
is needed — the host can already read depth.

**Conversion.** With the base resting flat on the block over a hole of depth
`D`, the pin sits `D` below the surface, so `reading = reference - D`.
Therefore:

```
measured_depth = reference_mm - tool_reading_mm
error          = measured_depth - known_hole_depth
```

`reference_mm` is set in `config.json`. Confirm it before trusting the numbers
(see "Calibrating the reference" below).

## One-time setup

- Tool plugged into this computer over USB-C; USB network up (`ping 192.168.7.1`).
- Python 3 with `requests` (and `matplotlib` for the plot):
  `pip install requests matplotlib`.

## Procedure

1. **Power-cycle the tool** (unplug/replug) so the probe auto-zeros at rest.
   Do not press the probe while it powers up.
2. Edit `config.json` if needed (hole list, `samples_per_hole`, `reference_mm`).
3. Run the capture:
   ```
   python3 capture.py
   ```
   For each hole it prompts you. Push the probe fully to the bottom of the
   named hole, hold it steady, press Enter; it takes `samples_per_hole`
   readings. Readings are appended to `readings.csv`.
   - Re-do a single hole: `python3 capture.py --holes 6`
   - Start fresh: delete `readings.csv` first.
4. Analyze:
   ```
   python3 analyze.py
   ```
   Prints per-hole mean/spread/measured/error, an overall summary, and writes
   `accuracy.png`.

## Calibrating the reference

`reference_mm` is the reading you would get with the pin fully pushed in (a
hole of depth 0). Two ways to set it:

- **Use the value you measured** — edit `reference_mm` in `config.json`.
- **Capture it** — rest the base on a flat part of the block (no hole) and read
  `mm` from `/tread.events`; that value is your `reference_mm`.

The tool's own firmware full-stroke (`full_mm`, ~13.311 mm) is printed by
`analyze.py` as a cross-check. If every hole is off by the same constant, your
`reference_mm` is slightly wrong — adjust it and re-run `analyze.py` (no need to
re-capture). If the error grows with depth, the scale (`counts_per_mm`) is off.

## Files

| File | What |
| --- | --- |
| `config.json` | holes, interface (URL + app key), `reference_mm`, sample count |
| `capture.py` | prompts per hole, records raw readings to `readings.csv` |
| `analyze.py` | per-hole accuracy, overall summary, `accuracy.png` |
| `readings.csv` | raw captured readings (created by `capture.py`) |
| `accuracy.png` | measured-vs-actual and error-per-hole plot |

## Interpreting results

- **error** (measured − actual) near 0 for every hole = accurate.
- A constant offset across holes → fix `reference_mm`.
- Error rising with depth → scale/`counts_per_mm` calibration issue.
- Large **spread** (sd, min..max) for one hole → probe not held steady, not
  bottomed out, or mechanical slop.
