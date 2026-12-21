import { BRAKE_RESULT_COLORS, type PillColor, type PillStyle } from "@brakewise/shared";

// A pad without a reading; the dashboard words "N/A" as "Check Image"
const UNKNOWN: PillStyle = { label: "Check Image", color: "gray" };

// Illustrative pad thickness per status (not to scale): worn pads draw
// thinner. Attention and Inspect follow the brake assembly artwork (about 40%
// and 20% of the rotor's width); unknown pads draw as Good, since we can't say
// they're worn.
export const PAD_THICKNESS: Record<PillColor, number> = {
  green: 14,
  yellow: 10,
  red: 5,
  gray: 14,
};

// Rotor artwork (edge-on vented rotor, /brake-rotor.png), cropped to the
// rotor. The diagram scales it to ROTOR_HEIGHT and fixes the pads to its
// left and right edges.
const ROTOR_IMAGE = { src: "/brake-rotor.png", width: 86, height: 636 };
const ROTOR_TOP = 20;
const ROTOR_HEIGHT = 180;
const ROTOR_WIDTH = (ROTOR_IMAGE.width * ROTOR_HEIGHT) / ROTOR_IMAGE.height;
// Pads are half the rotor's height, centered on it, as in the brake assembly artwork
const PAD_HEIGHT = ROTOR_HEIGHT / 2;
const ROTOR_X = 170 - ROTOR_WIDTH / 2;
const LABEL_GAP = 12;

// Edge-on view of the brake: outer pad, rotor (detailed artwork), inner pad. Each pad
// takes its own status color (the same colors as the result bubbles) and
// thickness, so every outer/inner combination is drawn. Outer is on the left,
// as the photo is taken from outside the wheel.
export function BrakePadDiagram({ outer, inner }: {
  outer: PillStyle | null;
  inner: PillStyle | null;
}) {
  const outerPill = outer ?? UNKNOWN;
  const innerPill = inner ?? UNKNOWN;
  const outerWidth = PAD_THICKNESS[outerPill.color];
  const innerWidth = PAD_THICKNESS[innerPill.color];
  // Pads sit flush against the rotor and wear away from it
  const outerX = ROTOR_X - outerWidth;
  const innerX = ROTOR_X + ROTOR_WIDTH;

  return (
    <svg
      className="brake-pad-diagram"
      viewBox="0 0 340 240"
      role="img"
      aria-label={`Brake diagram. Outer pad: ${outerPill.label}. Inner pad: ${innerPill.label}.`}
    >
      <image href={ROTOR_IMAGE.src} x={ROTOR_X} y={ROTOR_TOP} width={ROTOR_WIDTH} height={ROTOR_HEIGHT} />
      <rect
        data-pad="outer"
        x={outerX}
        y={ROTOR_TOP + (ROTOR_HEIGHT - PAD_HEIGHT) / 2}
        width={outerWidth}
        height={PAD_HEIGHT}
        rx="1"
        fill={BRAKE_RESULT_COLORS.status[outerPill.color]}
      />
      <rect
        data-pad="inner"
        x={innerX}
        y={ROTOR_TOP + (ROTOR_HEIGHT - PAD_HEIGHT) / 2}
        width={innerWidth}
        height={PAD_HEIGHT}
        rx="1"
        fill={BRAKE_RESULT_COLORS.status[innerPill.color]}
      />

      <text x={outerX - LABEL_GAP} y="115" textAnchor="end" className="brake-pad-diagram-title">Outer Pad</text>
      <text x={innerX + innerWidth + LABEL_GAP} y="115" textAnchor="start" className="brake-pad-diagram-title">Inner Pad</text>
      <text x={ROTOR_X + ROTOR_WIDTH / 2} y="226" textAnchor="middle" className="brake-pad-diagram-title">Rotor</text>
    </svg>
  );
}

