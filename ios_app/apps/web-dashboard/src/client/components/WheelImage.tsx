import type { WheelInspection } from '../../shared/models';
import type { CustomerConfig } from '../../shared/domain';
import { getWheelDisplayResult, PILL_COLOR_CLASS } from '../../shared/domain';

// The wheel's recorded result as a pill (e.g. "Check Image", or "Good 9 mm").
export function WheelStatusBadge({ wheel, customerConfig, large }: {
  wheel: WheelInspection;
  customerConfig: CustomerConfig;
  large?: boolean;
}) {
  const display = getWheelDisplayResult({
    mm: wheel.classificationMm,
    confidence: wheel.confidence,
    modelScore: wheel.score,
    classificationText: wheel.classificationText,
    customer: customerConfig,
  });
  return (
    <div
      className={`wheel-status-badge ${PILL_COLOR_CLASS[display.pill.color]}${large ? ' modal-badge' : ''}`}
      aria-label={display.roundedMmText ? `${display.pill.label}, ${display.roundedMmText}` : display.pill.label}
    >
      <span>{display.pill.label}</span>
      {display.roundedMmText ? <span>{display.roundedMmText}</span> : null}
    </div>
  );
}

// The original photo (never the scoring service's annotated image) with the
// wheel's recorded result badge.
export function WheelImage({ wheel, customerConfig, large, onClick }: {
  wheel: WheelInspection;
  customerConfig: CustomerConfig;
  large?: boolean;
  onClick?: () => void;
}) {
  const badge = <WheelStatusBadge wheel={wheel} customerConfig={customerConfig} large={large} />;

  return (
    <div className={`wheel-image-wrapper${large ? '' : ' brake-summary'}`}>
      {wheel.imageUrl ? (
        <img
          src={wheel.imageUrl}
          alt={wheel.label}
          className={large ? 'modal-image' : 'wheel-image'}
          onClick={onClick}
        />
      ) : (
        <div className="photo-unavailable">Photo unavailable</div>
      )}
      {large ? badge : <div className="wheel-status-overlay">{badge}</div>}
    </div>
  );
}
