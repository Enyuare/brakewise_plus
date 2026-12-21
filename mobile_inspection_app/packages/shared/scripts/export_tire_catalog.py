"""Writes src/tireCatalog.json: the tire brands, models (product lines) and
sizes the scoring service's tire scan knows, for the mobile app's
suggestions when a scan can't read them.

It runs the service's own code (in the brake-inspection repo), so the lists
match what a scan returns:
- brands: the hand-kept list a scan looks for (brands.csv).
- models: NHTSA's lines, through the service's loader
  (app/OCR/data/TireData.py): notes taken off line names, one spelling per
  brand, duplicates merged; in capitals, as a scan returns them.
- sizes: the sizes NHTSA's records give, read by the scan's own size rule
  (TireParser.tire_size, checked by TireValidator with
  config/tire_ocr.json's limits) and spelled as a scan returns them
  ("225/45ZR17"). Records that say "All sizes" or give a size in another
  shape (31X10.50R15LT) add none, nor do truck sizes on half-inch rims,
  which the rule would read as a passenger size ("225/70R19.5" as
  225/70R19). The sizes the most tire lines come in are first.

Rerun it after the service's tire data changes (its scripts/stage.sh
refreshes the NHTSA files before a deploy). The NHTSA files are in Git LFS:
run `git lfs pull` in the checkout first.

    python3 packages/shared/scripts/export_tire_catalog.py ~/Documents/repos/brake-inspection
"""

import json
import re
import subprocess
import sys
import types
from collections import defaultdict
from pathlib import Path

OUTPUT_FILE = Path(__file__).resolve().parent.parent / "src" / "tireCatalog.json"
# A truck rim's half inch, "R22.5" or "R 19.5".
HALF_INCH_RIM = re.compile(r"R\s?-?\s?\d{2}\.5")


def main(checkout):
    checkout = Path(checkout).resolve()
    sys.path.insert(0, str(checkout))
    # TireOCR's package __init__ imports the whole scanner (OpenCV, Vision):
    # stand in for it, so only the modules used here are imported.
    package = types.ModuleType("app.OCR.TireOCR")
    package.__path__ = [str(checkout / "app" / "OCR" / "TireOCR")]
    sys.modules["app.OCR.TireOCR"] = package
    from app.OCR.data.TireData import BRANDS, SAFETY_FILE, TIRES_FILE, TireLines
    from app.OCR.TireOCR.TireParser import TireParser
    from app.OCR.TireOCR.TireValidator import TireValidator

    # The matcher is only used when matching, never when loading.
    lines = TireLines.load(matcher=None, min_share=0.6).lines
    models = defaultdict(set)
    for brand, name, *_ in lines:
        models[brand].add(name.upper())

    # tire_size needs only the validator; the rest is for the other fields.
    settings = json.loads((checkout / "config" / "tire_ocr.json").read_text())
    parser = TireParser(TireValidator(**settings["validation"]), *[None] * 7)
    lines_by_size = defaultdict(set)
    for path in (TIRES_FILE, SAFETY_FILE):
        with open(path, encoding="utf-8") as f:
            for record in map(json.loads, f):
                text = record.get("size") or ""
                if HALF_INCH_RIM.search(text):
                    continue
                for size in parser.tire_size(text):
                    lines_by_size[size].add((record.get("brand"), record.get("tireline")))
    commit = subprocess.run(
        ["git", "-C", str(checkout), "rev-parse", "--short", "HEAD"],
        check=True, capture_output=True, text=True,
    ).stdout.strip()

    catalog = {
        "source": f"brake-inspection {commit}",
        "brands": sorted(BRANDS, key=str.casefold),
        "models": {brand: sorted(models[brand]) for brand in sorted(models, key=str.casefold)},
        "sizes": sorted(lines_by_size, key=lambda size: (-len(lines_by_size[size]), size)),
    }
    # One brand per line, so a refresh's diff shows which brands changed.
    entries = [f"    {json.dumps(brand)}: {json.dumps(names, ensure_ascii=False)}"
               for brand, names in catalog["models"].items()]
    text = "\n".join([
        "{",
        f'  "source": {json.dumps(catalog["source"])},',
        f'  "brands": {json.dumps(catalog["brands"], ensure_ascii=False)},',
        '  "models": {',
        ",\n".join(entries),
        "  },",
        # One size per line, too: a refresh's diff shows sizes added or moved.
        '  "sizes": [',
        ",\n".join(f"    {json.dumps(size)}" for size in catalog["sizes"]),
        "  ]",
        "}",
        "",
    ])
    assert json.loads(text) == catalog
    OUTPUT_FILE.write_text(text, encoding="utf-8")
    print(f"{OUTPUT_FILE}: {len(catalog['brands'])} brands, "
          f"{sum(map(len, catalog['models'].values()))} models of {len(catalog['models'])} brands, "
          f"{len(catalog['sizes'])} sizes, {len(text.encode('utf-8')):,} bytes")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(sys.argv[1])
