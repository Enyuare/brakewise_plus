import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type HTMLAttributes,
  type PointerEvent,
  type WheelEvent as ReactWheelEvent,
} from 'react';
import { createPortal } from 'react-dom';
import {
  BRAKE_RESULT_COLORS,
  BRAKE_RESULT_MAX_ZOOM,
  BRAKE_RESULT_TAP_ZOOM,
  BRAKE_RESULT_UNZOOMED,
  BRAKE_RESULT_WIDTH,
  buildBrakeAnnotations,
  clampBrakeResultView,
  describeBrakeAnnotations,
  estimateBrakeResultTextWidth,
  layoutBrakeResult,
  layoutBrakeResultViewer,
  zoomBrakeResultView,
  type BrakeAnnotation,
  type BrakeResultBubble,
  type BrakeResultDetails,
  type BrakeResultLayout,
  type BrakeResultLeader,
  type BrakeResultMarker,
  type BrakeResultReadings,
  type BrakeResultTextWidth,
  type BrakeResultView,
  type BrakeResultViewerLayout,
  type CustomerConfig,
} from '@brakewise/shared';
import { getWheelDisplayResult } from '../../shared/domain';

interface ImageSize {
  width: number;
  height: number;
}

// Real label widths (em) from the browser's text metrics, in the bubbles' font
// (.brake-result: system-ui stack, weight 800), so no label is cut off.
const LABEL_FONT = "800 100px system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
const labelWidths = new Map<string, number>();
const measureLabel: BrakeResultTextWidth = (text, kind) => {
  const key = `${kind}:${text}`;
  const cached = labelWidths.get(key);
  if (cached !== undefined) return cached;
  const context = document.createElement('canvas').getContext('2d');
  if (!context) return estimateBrakeResultTextWidth(text, kind);
  context.font = LABEL_FONT;
  // Canvas doesn't apply CSS letter-spacing; pills add 0.02em per letter
  const em = context.measureText(text).width / 100 + (kind === 'pill' ? 0.02 * text.length : 0);
  labelWidths.set(key, em);
  return em;
};

// Layout values are design units; --u is the size of one unit in pixels.
const u = (value: number) => `calc(${value} * var(--u))`;

function Bubble({ bubble }: { bubble: BrakeResultBubble }) {
  const { badge } = bubble;
  const caretBorder = `${u(bubble.borderWidth)} solid ${bubble.borderColor}`;
  return (
    <>
      <div
        className="brake-result-bubble"
        style={{
          left: u(bubble.x),
          top: u(bubble.y),
          width: u(bubble.width),
          height: u(bubble.height),
          borderRadius: u(bubble.radius),
          background: bubble.fill,
          border: `${u(bubble.borderWidth)} solid ${bubble.borderColor}`,
          // Titles line up across bubbles, with or without a pill below
          padding: `${u(bubble.paddingY)} ${u(bubble.paddingX)} 0`,
          gap: u(bubble.gap),
        }}
      >
        <span
          style={{
            fontSize: u(bubble.title.fontSize),
            lineHeight: bubble.title.lineHeight,
            color: bubble.title.color,
          }}
        >
          {bubble.title.text}
        </span>
        {badge ? (
          <span
            className="brake-result-badge"
            style={{
              alignSelf: 'stretch',
              padding: `${u(badge.paddingTop)} ${u(badge.paddingX)} ${u(badge.paddingBottom)}`,
              borderRadius: u(badge.radius),
              background: badge.background,
            }}
          >
            <span
              style={{
                fontSize: u(badge.fontSize),
                lineHeight: badge.lineHeight,
                letterSpacing: `${badge.letterSpacing}em`,
                color: badge.textColor,
              }}
            >
              {badge.text}
            </span>
          </span>
        ) : null}
      </div>
      {/* Rotated square whose borders continue the bubble outline */}
      <span
        aria-hidden="true"
        className="brake-result-caret"
        style={{
          left: u(bubble.caret.x),
          top: u(bubble.caret.y),
          width: u(bubble.caret.size),
          height: u(bubble.caret.size),
          background: bubble.fill,
          borderTop: caretBorder,
          ...(bubble.caret.side === 'top'
            ? { borderLeft: caretBorder, borderTopLeftRadius: u(3) }
            : { borderRight: caretBorder, borderTopRightRadius: u(3) }),
        }}
      />
    </>
  );
}

// Leaders, markers, bubbles and details from either layout. The photo is
// drawn by the caller.
function ResultGraphics({ width, height, markers, leaders, bubbles, details }: {
  width: number;
  height: number;
  markers: BrakeResultMarker[];
  leaders: BrakeResultLeader[];
  bubbles: BrakeResultBubble[];
  details: BrakeResultDetails[];
}) {
  return (
    <>
      <svg className="brake-result-svg" viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
        {/* Every outline first, so leaders that meet stay joined on top */}
        {leaders.map(leader =>
          leader.outline ? (
            <polyline
              key={leader.key}
              points={leader.points.map(point => point.join(',')).join(' ')}
              fill="none"
              stroke={leader.outline.color}
              strokeWidth={leader.strokeWidth + leader.outline.width * 2}
              strokeLinejoin="round"
            />
          ) : null,
        )}
        {leaders.map(leader => (
          <polyline
            key={leader.key}
            points={leader.points.map(point => point.join(',')).join(' ')}
            fill="none"
            stroke={leader.color}
            strokeWidth={leader.strokeWidth}
            strokeLinejoin="round"
          />
        ))}
        {markers.map(marker => (
          <g key={marker.key}>
            {marker.outline ? (
              <>
                <circle
                  cx={marker.cx}
                  cy={marker.cy}
                  r={marker.ringRadius}
                  fill="none"
                  stroke={marker.outline.color}
                  strokeWidth={marker.strokeWidth + marker.outline.width * 2}
                />
                <circle
                  cx={marker.cx}
                  cy={marker.cy}
                  r={marker.dotRadius + marker.outline.width}
                  fill={marker.outline.color}
                />
              </>
            ) : null}
            <circle
              cx={marker.cx}
              cy={marker.cy}
              r={marker.ringRadius}
              fill="none"
              stroke={marker.color}
              strokeWidth={marker.strokeWidth}
            />
            <circle cx={marker.cx} cy={marker.cy} r={marker.dotRadius} fill={marker.color} />
          </g>
        ))}
      </svg>

      {bubbles.map(bubble => (
        <Bubble key={bubble.key} bubble={bubble} />
      ))}

      {/* Outlined leaders run on over their bubble, through the caret's
          border, so the line's outline joins the bubble's */}
      <svg className="brake-result-svg" viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
        {leaders.map(leader =>
          leader.outline ? (
            <polyline
              key={leader.key}
              points={leader.points.slice(-2).map(point => point.join(',')).join(' ')}
              fill="none"
              stroke={leader.color}
              strokeWidth={leader.strokeWidth}
            />
          ) : null,
        )}
      </svg>

      {details.map(detail => (
        <div
          key={detail.key}
          className="brake-result-details"
          style={{ left: u(detail.x), top: u(detail.y), width: u(detail.width) }}
        >
          {detail.lines.map(line => (
            <span
              key={line.text}
              style={{
                fontSize: u(line.fontSize),
                lineHeight: line.lineHeight,
                fontWeight: line.bold ? 800 : 400,
                color: line.color,
              }}
            >
              {line.text}
            </span>
          ))}
        </div>
      ))}
    </>
  );
}

// The photo region and the graphics of the full-window viewer layout, with
// the viewer's zoom handlers on the region.
function ResultDrawing({ imageUrl, layout, regionProps }: {
  imageUrl: string;
  layout: BrakeResultViewerLayout;
  regionProps?: HTMLAttributes<HTMLDivElement>;
}) {
  const { region, photo } = layout;
  return (
    <>
      <div
        className="brake-result-region"
        style={{ left: u(region.x), top: u(region.y), width: u(region.width), height: u(region.height) }}
        {...regionProps}
      >
        <img
          src={imageUrl}
          alt=""
          style={{
            left: u(photo.x - region.x),
            top: u(photo.y - region.y),
            width: u(photo.width),
            height: u(photo.height),
          }}
        />
      </div>
      <ResultGraphics
        width={layout.width}
        height={layout.height}
        markers={layout.markers}
        leaders={layout.leaders}
        bubbles={layout.bubbles}
        details={layout.details}
      />
    </>
  );
}

// Full-window view of the result: the photo fills the window above the
// bubbles and can be zoomed (wheel / trackpad pinch, double-click, buttons)
// and dragged; the bubbles keep the inline result's size and stay pinned to
// the bottom edge, as on mobile. Esc or Close exits.
function BrakeResultViewer({ imageUrl, imageSize, annotations, unitSize, note, onClose }: {
  imageUrl: string;
  imageSize: ImageSize;
  annotations: BrakeAnnotation[];
  unitSize: number; // pixels per design unit, matching the inline result
  note?: string;
  onClose: () => void;
}) {
  const [windowSize, setWindowSize] = useState({ width: window.innerWidth, height: window.innerHeight });
  const [view, setView] = useState<BrakeResultView>(BRAKE_RESULT_UNZOOMED);
  const drag = useRef<{ x: number; y: number; start: BrakeResultView } | null>(null);
  const zoomed = view.scale > 1;

  const layout = layoutBrakeResultViewer({
    width: windowSize.width / unitSize,
    height: windowSize.height / unitSize,
    imageWidth: imageSize.width,
    imageHeight: imageSize.height,
    annotations,
    view,
    textWidth: measureLabel,
  });
  const { region, content } = layout;

  useEffect(() => {
    const onResize = () => setWindowSize({ width: window.innerWidth, height: window.innerHeight });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    // The page behind shouldn't scroll while the wheel zooms the photo
    const bodyOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('resize', onResize);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = bodyOverflow;
      window.removeEventListener('resize', onResize);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose]);

  // Client pixels → design units relative to the photo region
  const inRegion = (clientX: number, clientY: number): [number, number] => [
    clientX / unitSize - region.x,
    clientY / unitSize - region.y,
  ];
  const zoomTo = (scale: number, clientX?: number, clientY?: number) => {
    // Buttons zoom around the photo's center
    const [x, y] = clientX === undefined || clientY === undefined
      ? [content.x + content.width / 2, content.y + content.height / 2]
      : inRegion(clientX, clientY);
    setView(current => zoomBrakeResultView(current, scale, x, y, region.width, region.height, content));
  };
  const reset = () => {
    setView(BRAKE_RESULT_UNZOOMED);
  };

  const onWheel = (event: ReactWheelEvent<HTMLDivElement>) => {
    // Capped so one mouse-wheel notch is a modest step
    const factor = Math.exp(-Math.max(-100, Math.min(100, event.deltaY)) * 0.005);
    const [x, y] = inRegion(event.clientX, event.clientY);
    setView(current => zoomBrakeResultView(current, current.scale * factor, x, y, region.width, region.height, content));
  };
  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (!zoomed) return;
    drag.current = { x: event.clientX, y: event.clientY, start: view };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const current = drag.current;
    if (!current) return;
    setView(clampBrakeResultView(
      {
        scale: current.start.scale,
        x: current.start.x + (event.clientX - current.x) / unitSize,
        y: current.start.y + (event.clientY - current.y) / unitSize,
      },
      region.width,
      region.height,
      content,
    ));
  };
  const onPointerUp = () => {
    drag.current = null;
  };

  return createPortal(
    <div
      className={`brake-result-viewer${zoomed ? ' zoomed' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label={withNote(describeResult(annotations), note)}
      style={{ ['--u' as string]: `${unitSize}px`, background: BRAKE_RESULT_COLORS.surface } as CSSProperties}
      onWheel={onWheel}
    >
      <ResultDrawing
        imageUrl={imageUrl}
        layout={layout}
        regionProps={{
          onPointerDown,
          onPointerMove,
          onPointerUp,
          onPointerCancel: onPointerUp,
          onDoubleClick: event => (zoomed ? reset() : zoomTo(BRAKE_RESULT_TAP_ZOOM, event.clientX, event.clientY)),
        }}
      />
      <div className="brake-result-viewer-controls">
        {note ? <span className="brake-result-viewer-note">{note}</span> : null}
        <button type="button" aria-label="Zoom out" disabled={!zoomed} onClick={() => zoomTo(view.scale / 1.5)}>
          −
        </button>
        <button
          type="button"
          aria-label="Zoom in"
          disabled={view.scale >= BRAKE_RESULT_MAX_ZOOM}
          onClick={() => zoomTo(view.scale * 1.5)}
        >
          +
        </button>
        {zoomed ? (
          <button type="button" onClick={reset}>
            Reset
          </button>
        ) : null}
        <button type="button" onClick={onClose}>
          Close
        </button>
      </div>
    </div>,
    document.body,
  );
}

// The inline result: the square photo frame with the photo fitted inside it,
// then the graphics, all from layoutBrakeResult.
function InlineDrawing({ imageUrl, layout }: { imageUrl: string; layout: BrakeResultLayout }) {
  const { frame, photo } = layout;
  return (
    <>
      <div
        className="brake-result-frame"
        style={{
          left: u(frame.x),
          top: u(frame.y),
          width: u(frame.width),
          height: u(frame.height),
          background: layout.frameBackground,
        }}
      >
        <img
          src={imageUrl}
          alt=""
          style={{
            left: u(photo.x - frame.x),
            top: u(photo.y - frame.y),
            width: u(photo.width),
            height: u(photo.height),
          }}
        />
      </div>
      <ResultGraphics
        width={layout.width}
        height={layout.height}
        markers={layout.markers}
        leaders={layout.leaders}
        bubbles={layout.bubbles}
        details={layout.details}
      />
    </>
  );
}

// A photo nothing was read from has no annotations to describe
function describeResult(annotations: BrakeAnnotation[]): string {
  return annotations.length > 0 ? describeBrakeAnnotations(annotations) : 'Brake photo';
}

function withNote(label: string, note: string | undefined): string {
  return note ? `${label}. ${note}` : label;
}

// Web renderer for the brake result, matching mobile: the original photo with
// part markers and the result bubbles pinned below its bottom edge. It takes
// its parent's width and sizes its own height (square until the photo loads,
// then the layout's height). It has no background of its own; place it on
// BRAKE_RESULT_COLORS.surface. Clicking it opens the full-window viewer.
// Without readings (nothing was read from the photo, e.g. Check Image) it
// draws the photo alone in the same frame and viewer.
export function BrakeInspectionResult({ imageUrl, readings, customerConfig, note }: {
  imageUrl: string; // original (unannotated) photo the coordinates refer to
  readings: BrakeResultReadings | null;
  customerConfig: CustomerConfig;
  /** Shown in the full-window viewer (the page shows it beside the result). */
  note?: string;
}) {
  const [imageSize, setImageSize] = useState<ImageSize | null>(null);
  const [imageFailed, setImageFailed] = useState(false);
  const [boxWidth, setBoxWidth] = useState(0);
  const [viewerOpen, setViewerOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);

  // The photo's natural size places it; load it off-screen so the result
  // appears complete rather than resizing as the photo arrives.
  useEffect(() => {
    setImageSize(null);
    setImageFailed(false);
    const image = new Image();
    image.onload = () => setImageSize({ width: image.naturalWidth, height: image.naturalHeight });
    image.onerror = () => {
      console.warn('[brake-result] The inspection photo failed to load');
      setImageFailed(true);
    };
    image.src = imageUrl;
    return () => {
      image.onload = null;
      image.onerror = null;
    };
  }, [imageUrl]);

  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setBoxWidth(entry.contentRect.width);
    });
    observer.observe(box);
    return () => observer.disconnect();
  }, []);

  // The dashboard's wording, so a pad without a thickness reads "Check Image"
  const annotations = readings ? buildBrakeAnnotations(readings, customerConfig, getWheelDisplayResult) : [];
  const unitSize = boxWidth / BRAKE_RESULT_WIDTH;
  const layout = imageSize
    ? layoutBrakeResult({
        imageWidth: imageSize.width,
        imageHeight: imageSize.height,
        annotations,
        textWidth: measureLabel,
      })
    : null;

  const openViewer = () => {
    if (layout && unitSize > 0) setViewerOpen(true);
  };

  return (
    <>
      <div
        ref={boxRef}
        className="brake-result"
        role="button"
        tabIndex={0}
        aria-label={withNote(describeResult(annotations), note)}
        aria-haspopup="dialog"
        aria-busy={!layout && !imageFailed}
        title="Open full screen"
        style={{
          ['--u' as string]: `${unitSize}px`,
          height: unitSize > 0 ? (layout?.height ?? BRAKE_RESULT_WIDTH) * unitSize : undefined,
        } as CSSProperties}
        onClick={openViewer}
        onKeyDown={event => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            openViewer();
          }
        }}
      >
        {layout && unitSize > 0 ? (
          <InlineDrawing imageUrl={imageUrl} layout={layout} />
        ) : imageFailed ? (
          <p className="modal-loading">The inspection photo couldn't be loaded.</p>
        ) : (
          <ResultLoading />
        )}
      </div>

      {imageSize && viewerOpen && unitSize > 0 ? (
        <BrakeResultViewer
          imageUrl={imageUrl}
          imageSize={imageSize}
          annotations={annotations}
          unitSize={unitSize}
          note={note}
          onClose={() => setViewerOpen(false)}
        />
      ) : null}
    </>
  );
}

/** Placeholder shown in the result's box while the result or photo loads. */
export function ResultLoading({ label = "Loading inspection result…" }: { label?: string }) {
  return (
    <div className="modal-loading" role="status">
      <span className="modal-spinner" aria-hidden="true" />
      {label}
    </div>
  );
}
