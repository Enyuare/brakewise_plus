# OCR Evaluation: Google Cloud Vision for Plate and VIN Scans

**Status:** method ready; results pending the photo set.
**Service:** `POST /scan/plate` and `/scan/vin` in the scoring service (`ATIinc/brake-inspection`, `app/vehicle_scan.py`).
**App:** `apps/mobile-inspection/services/vehicleScan.ts`.

## Question

Which Cloud Vision text feature, `TEXT_DETECTION` or `DOCUMENT_TEXT_DETECTION`,
together with our extraction rules, reads license plates and VINs from photos
taken with the app's scan camera accurately enough to fill the form?

This covers OCR only. Decoding a VIN into make, model and year is a separate,
later piece of work.

## Cost (Cloud Vision pricing, checked 2026-10-29)

- Each request uses **one feature**, billed as one unit per image.
- The first **1,000 units per month are free**.
- After that, **$1.50 per 1,000** up to 5M a month, then $0.60 per 1,000.
- The two features cost the same.

| Monthly inspections (2 scans each) | Vision calls | Approx. cost |
|---|---|---|
| 2,000 | 4,000 | $4.50 |
| 20,000 | 40,000 | $58.50 |

No new hosting cost: the routes run in the existing scoring service.

## Known limitations

- **General OCR, not a plate or VIN reader.** Vision returns all the text in the
  photo, so `app/vehicle_scan.py` has to pick the right string.
- **Plates:**
  - The extractor picks the tallest line that looks like a plate.
  - A plate must have **both letters and digits** (2-8 characters). This rules
    out province and state names, slogans and sticker years without a stop list.
  - All-letter or all-digit vanity plates come back as no read, and the tech
    types them.
  - There's no check digit, so the tech should glance at the result. The field
    stays editable.
- **VINs:**
  - Only **whole 17-character tokens** are considered, optionally after a
    `VIN:` label. Sliding windows over longer strings aren't used: a random
    window passes the check digit about 1 time in 11.
  - I, O and Q map to 1, 0 and 0.
  - The **check digit (position 9)** must be valid.
  - If it fails, one confusable-character swap (0/D, 1/7, 2/Z, 5/S, 8/B) is
    accepted only when exactly one swap gives a valid VIN.
  - Two different valid VINs in one photo → no read.
  - Vehicles without a North American check digit (some imports) can't be read
    by the scan. They can still be typed: manual entry warns but doesn't block.
- **Latency:** Vision is usually under a second; expect 1-3 s end to end with
  the upload. A scoring-service cold start loads the brake models first, so the
  first scan after a quiet spell can take several seconds (`--min-instances=1`
  avoids this).
- **Data location:** the global Vision endpoint. The team has confirmed this is
  acceptable for Canadian customers. Photos aren't stored by our service.
- **Open endpoint:** no app auth exists yet. Limit exposure with:
  - a lower Vision quota
  - a billing budget alert
  - the 8 MB / JPEG-only checks

## Method

1. **Photo set** (kept in a private bucket, never in git): ~30 plates and ~30 VINs.
   - Plates: mixed provinces and states, angles, lighting and dirt.
   - VINs: windshield (through glass) and door-jamb labels.
   - Capture them with the app's scan camera so they match production.
2. **Ground truth:** `truth.csv` with the header `file,type,expected`.
3. **Run:**
   ```bash
   # in ATIinc/brake-inspection, with ADC (gcloud auth application-default login)
   python scripts/eval_vehicle_scan.py <photo-dir> <truth.csv>
   ```
   It sends every photo through both features and the production extractors.
4. **Metrics, per feature and per scan type:**
   - correct
   - **wrong but returned** (the most harmful case)
   - no read
   - p50 / p95 latency

## Results

_Paste the `scripts/eval_vehicle_scan.py` output here._

| Feature | Type | Photos | Correct | Wrong but returned | No read | p50 | p95 |
|---|---|---|---|---|---|---|---|
| TEXT_DETECTION | plate | | | | | | |
| TEXT_DETECTION | vin | | | | | | |
| DOCUMENT_TEXT_DETECTION | plate | | | | | | |
| DOCUMENT_TEXT_DETECTION | vin | | | | | | |

## Decision

_To fill in after the run:_
- the chosen `OCR_FEATURE`
- any extraction-rule changes
- whether accuracy is good enough to ship

**Bar to ship:** "wrong but returned" stays near zero, since a confidently wrong
plate or VIN is worse than "Try again".
