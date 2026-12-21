/**
 * A tire size as it's typed, with the "/" and "R" every metric size has put
 * in, so the tech can type just the digits: "2254517" is 225/45R17, and
 * "lt2657516" is LT265/75R16. A "/" or "R" goes in once the digit after it
 * is typed, so backspace works as usual. A load index typed straight after
 * the rim gets its space ("225/45R1794W" is 225/45R17 94W).
 *
 * Anything else is only put in capitals: sizes in other shapes (31X10.50R15LT,
 * 205R16C) and edits that leave a size half-formed ("225/4R17", mid-way
 * through changing the aspect ratio).
 */
export function formatTireSize(typed: string): string {
  const text = typed.toUpperCase();

  // P (passenger) or LT (light truck), then the width.
  const width = /^(P|LT)?(\d{3})(.*)$/.exec(text);
  if (!width) return text;
  const [, prefix = "", widthDigits, afterWidth] = width;
  const start = prefix + widthDigits;
  // A separator typed after the width is its "/".
  if (/^[\s/-]*$/.test(afterWidth)) return afterWidth ? `${start}/` : start;

  const aspect = /^[\s/-]*(\d{1,2})(.*)$/.exec(afterWidth);
  if (!aspect) return text;
  const [, aspectDigits, afterAspect] = aspect;
  const sized = `${start}/${aspectDigits}`;
  if (!afterAspect) return sized;
  if (aspectDigits.length < 2) return text;

  // R or ZR (a Z typed on its own is ZR on the way), then the rim.
  const rim = /^[\s/-]*(ZR|Z|R)?[\s-]*(\d{1,2})?(.*)$/.exec(afterAspect);
  const [, construction = "", rimDigits = "", rest = ""] = rim ?? [];
  if (!rimDigits) {
    // Separators typed after the aspect ratio are dropped; R, Z or ZR stays.
    return rest ? text : sized + construction;
  }
  const radial = `${sized}${construction === "Z" ? "ZR" : construction || "R"}${rimDigits}`;
  if (rimDigits.length < 2) return rest ? text : radial;
  return /^\d/.test(rest) ? `${radial} ${rest}` : radial + rest;
}
