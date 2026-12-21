import { useId } from 'react';
import {
  TREAD_POSITION_LABELS,
  TREAD_TIRE_ARTWORK,
  describeTreadTire,
  getTreadGrooveArtwork,
  getTreadOrientation,
  type TreadOrientationLabel,
  type TreadReadings,
} from '@brakewise/shared';

import type { WheelInspection } from '../../shared/models';
import { PILL_COLOR_CLASS, getTreadReadings, getTreadResult } from '../../shared/domain';

const { body, groove, colors } = TREAD_TIRE_ARTWORK;

// Minimal top-down tire (shared with mobile): dark body, three grooves in
// their status colors once measured (gray until then), cut off along the bottom.
export function TreadTopView({
  readings,
  passengerSide,
}: {
  readings: TreadReadings;
  passengerSide: boolean;
}) {
  const clipId = `tread-clip-${useId().replaceAll(':', '')}`;
  const grooves = getTreadGrooveArtwork({ readings, passengerSide });

  return (
    <svg
      className="tread-tire-svg"
      viewBox={TREAD_TIRE_ARTWORK.viewBox}
      preserveAspectRatio="xMidYMax meet"
      role="img"
      aria-label={describeTreadTire({ passengerSide })}
    >
      <defs>
        <clipPath id={clipId}>
          <rect {...body} />
        </clipPath>
      </defs>
      <rect {...body} fill={colors.body} />
      <g clipPath={`url(#${clipId})`}>
        {grooves.map(item => (
          <rect key={item.position} x={item.x} y={groove.y} width={groove.width} height={groove.height} fill={item.fill} />
        ))}
      </g>
    </svg>
  );
}

// One wheel in the tire detail (design 7): the tire graphic on its own tile,
// with the reading in a separate card below. Without a measurement the tile
// shows the default tire (all grooves gray).
// Which side faces the car, as on the mobile tread screen. Informational only.
function OrientationLabel({ label, side }: { label: TreadOrientationLabel; side: 'left' | 'right' }) {
  return (
    <span className={`tread-orientation ${side}`} aria-label={`${label.title} ${label.detail}, ${side} side of tire`}>
      <span aria-hidden="true">{label.arrow}</span>
      <span aria-hidden="true">{label.title}</span>
      <span aria-hidden="true">{label.detail}</span>
    </span>
  );
}

export function TreadSummary({ wheel, passengerSide }: { wheel: WheelInspection | undefined; passengerSide: boolean }) {
  const result = wheel ? getTreadResult(wheel) : null;
  const positionLabel = result ? TREAD_POSITION_LABELS[result.position] : null;
  const orientation = getTreadOrientation(passengerSide);

  return (
    <div className="tread-summary">
      <div className="tread-tile">
        <OrientationLabel label={orientation.left} side="left" />
        <OrientationLabel label={orientation.right} side="right" />
        <TreadTopView readings={wheel ? getTreadReadings(wheel) : {}} passengerSide={passengerSide} />
      </div>
      <div
        className="tread-reading"
        aria-label={result
          ? `${positionLabel} minimum tread, ${result.rating}, ${result.thirtySeconds} thirty-seconds of an inch`
          : 'Tread not measured'}
      >
        {result ? (
          <>
            <strong>{result.thirtySeconds}/32&quot;</strong>
            <span>
              <span className={`tread-reading-dot ${PILL_COLOR_CLASS[result.color]}`} aria-hidden="true" />
              {result.rating} · {positionLabel}
            </span>
          </>
        ) : (
          <>
            <strong>— /32&quot;</strong>
            <span>Not measured</span>
          </>
        )}
      </div>
    </div>
  );
}
