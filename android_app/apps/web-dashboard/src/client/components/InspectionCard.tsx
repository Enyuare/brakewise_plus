import { useEffect, useId, useLayoutEffect, useRef, useState, type MouseEvent } from "react";
import {
  BRAKE_RESULT_ANALYZING_LABEL,
  BRAKE_RESULT_COLORS,
  BRAKE_RESULT_REANALYZED_NOTE,
  type PillStyle,
} from "@brakewise/shared";
import type {
  Axle,
  InspectionNote,
  InspectionRecord,
  SessionPadMeasurementKey,
  SessionPadMeasurements,
  WheelInspection,
} from "../../shared/models";
import {
  ISSUE_REPORTED_PILL,
  PILL_COLOR_CLASS,
  WHEEL_LOCATIONS,
  buildAxles,
  formatFailureReason,
  getAxleDisplayResult,
  getBrakeWheels,
  getBrakeLegend,
  getIssueWheels,
  getMeasurementMessages,
  getPrettyWheelName,
  getTreadLegend,
  getTreadReadings,
  getTreadResult,
  getVehicleBrakeDisplay,
  getVehicleTreadResult,
  getWheelDisplayResult,
  guideActionText,
  type CustomerConfig,
  type WheelLocation,
} from "../../shared/domain";
import {
  PAD_MEASUREMENT_ROWS,
  emptyPadMeasurementInputs,
  measurementsToInputs,
  parsePadMeasurementInput,
  type PadMeasurementInputs,
} from "../../shared/padMeasurements";
import {
  fetchBrakeResult,
  fetchInspectionNotes,
  fetchSessionPadMeasurements,
  saveSessionPadMeasurements,
  type BrakeResultResponse,
} from "../api";
import { BrakeInspectionResult, ResultLoading } from "./BrakeInspectionResult";
import { BrakePadDiagram } from "./BrakePadDiagram";
import { NotesModal } from "./NotesModal";
import { TreadSummary, TreadTopView } from "./TreadSummary";
import { WheelImage, WheelStatusBadge } from "./WheelImage";

// "brakes" is the four-brake summary (opened from the Brakes section); "brake" is one wheel's detail
type Selection = { kind: "brake"; location: WheelLocation } | { kind: "brakes" } | { kind: "tire" };

/** The technician's reported issue ("Report an issue" in the app), shown on the wheels it covers. */
type ReportedIssue = Pick<InspectionRecord, "failureReason" | "failureNotes">;

const DATE_TIME_FORMAT: Intl.DateTimeFormatOptions = {
  month: "numeric",
  day: "numeric",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
};

function formatDateTime(ms: number | string): string {
  return new Date(ms).toLocaleString("en-US", DATE_TIME_FORMAT);
}

function axleFor(axles: ReturnType<typeof buildAxles>, location: WheelLocation): Axle {
  return location.endsWith("front") ? axles.front : axles.rear;
}

// One inspection: a compact row (vehicle, report link, brake and tire
// summaries) that expands into the vehicle details and the selected wheel's
// brake result, or the tire results. The dashboard keeps one card expanded.
export function InspectionCard({ record, shopId, customerConfig, expanded, onExpandedChange }: {
  record: InspectionRecord;
  shopId: string;
  customerConfig: CustomerConfig;
  expanded: boolean;
  onExpandedChange: (expanded: boolean) => void;
}) {
  // Every wheel counts for the tires; only wheels with a brake photo for the
  // brakes (one measured without a photo shows as a brake not inspected)
  const wheelsByLocation = new Map(record.wheels.map(wheel => [wheel.location, wheel]));
  const brakeWheels = getBrakeWheels(record.wheels);
  const brakeWheelsByLocation = new Map(brakeWheels.map(wheel => [wheel.location, wheel]));
  // A reported issue never hides a brake photo or its result. The wheels it
  // covers show the issue in their detail; without a photo they show "Issue Reported".
  const issueWheels = getIssueWheels(record);
  // An expanded card starts on the four-brake summary, or on the tires for an
  // inspection without brake photos or reported issues (e.g. a tire-only inspection)
  const openingSelection = (): Selection =>
    brakeWheels.length === 0 && issueWheels.size === 0 ? { kind: "tire" } : { kind: "brakes" };
  const [selection, setSelection] = useState<Selection>(openingSelection);
  const [showNotes, setShowNotes] = useState(false);
  // Bumped when the notes modal closes, so the card reloads what it may have changed
  const [reloadKey, setReloadKey] = useState(0);

  const axles = buildAxles(brakeWheels);
  const brakeDisplay = getVehicleBrakeDisplay(axles, customerConfig, issueWheels.size > 0);
  const treadResult = getVehicleTreadResult(record.wheels);
  const panelColor = (selection.kind === "tire" ? treadResult?.color : brakeDisplay?.pill.color) ?? "gray";

  // Caret on top of the detail panel, centered under what it shows: the
  // selected brake photo, or the open summary's status pill. Re-measured when the layout changes.
  const resultsRef = useRef<HTMLDivElement>(null);
  const [caretX, setCaretX] = useState<number | null>(null);
  useLayoutEffect(() => {
    const results = resultsRef.current;
    if (!expanded || !results) {
      setCaretX(null);
      return undefined;
    }
    const measure = () => {
      const panel = results.querySelector<HTMLElement>(".detail-panel");
      // A brake photo, or for a section's summary the section's status pill
      // (its heading when there's no pill)
      const group = results.querySelector<HTMLElement>(".result-group.selected");
      const target =
        results.querySelector<HTMLElement>(".result-thumb.selected") ??
        group?.querySelector<HTMLElement>(".group-pill, .group-heading") ??
        group;
      if (!panel || !target) {
        setCaretX(null);
        return;
      }
      const panelBox = panel.getBoundingClientRect();
      const targetBox = target.getBoundingClientRect();
      // Relative to the panel's padding box (inside its border)
      setCaretX(targetBox.left + targetBox.width / 2 - panelBox.left - panel.clientLeft);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(results);
    return () => observer.disconnect();
  }, [expanded, selection]);
  const vehicleName = [record.make, record.model].map(part => part?.trim()).filter(Boolean).join(" ");
  const selectedWheel = selection.kind === "brake" ? brakeWheelsByLocation.get(selection.location) : undefined;

  const select = (next: Selection) => {
    setSelection(next);
    onExpandedChange(true);
  };
  // The Brakes section opens the four-brake summary; a brake photo, in the
  // row or the summary, opens that wheel.
  const selectBrakes = () => select({ kind: "brakes" });

  // Expanding the card (chevron or row click) always opens on the brakes
  // summary (or the tires, as above); collapsing leaves the selection alone.
  const toggleExpanded = () => {
    if (!expanded) setSelection(openingSelection());
    onExpandedChange(!expanded);
  };

  // Clicking the card's summary toggles it, like the chevron. Controls, the
  // expanded content, text selections and anything rendered in a portal (the
  // photo viewer) don't.
  const onCardClick = (event: MouseEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement;
    if (!event.currentTarget.contains(target)) return;
    if (target.closest("button, a, input, textarea, select, label, .card-expanded-info, .detail-panel")) return;
    if (window.getSelection()?.toString()) return;
    toggleExpanded();
  };

  return (
    <>
      {showNotes ? (
        <NotesModal
          record={record}
          shopId={shopId}
          onClose={() => {
            setShowNotes(false);
            setReloadKey(key => key + 1);
          }}
        />
      ) : null}
      <div className={`inspection-card${expanded ? " expanded" : ""}`} onClick={onCardClick}>
        <button
          type="button"
          className="card-chevron"
          aria-label={expanded ? "Hide details" : "Show more details"}
          aria-expanded={expanded}
          onClick={toggleExpanded}
        >
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
            <path d="M9 6l6 6-6 6" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>

        <div className="card-info">
          <div className="card-title">{record.customerVehicleId}</div>
          <div className="card-subtitle">
            {record.licensePlate && record.licensePlate !== record.customerVehicleId ? <span>{record.licensePlate}</span> : null}
            {vehicleName ? <span>{vehicleName}</span> : null}
          </div>
          <div className="card-date">{formatDateTime(record.updatedAt)}</div>
        </div>

        <a
          className="card-report-link"
          href={`/${encodeURIComponent(shopId)}/report/${encodeURIComponent(record.sessionId)}`}
          target="_blank"
          rel="noopener noreferrer"
        >
          View Report
        </a>

        <div className="card-results" ref={resultsRef}>
          <div className="card-groups">
            <div
              className={`result-group brakes group-${brakeDisplay?.pill.color ?? "gray"}${
                // In summary mode the whole section is what's shown, so the caret points at it
                expanded && selection.kind === "brakes" ? " selected" : ""
              }`}
              // The section opens the last brake viewed; a photo opens its own wheel
              onClick={event => {
                if ((event.target as HTMLElement).closest(".result-thumb")) return;
                event.stopPropagation();
                selectBrakes();
              }}
            >
              <button type="button" className="group-heading-button" aria-label="Show brake results">
                <GroupHeading title="Brakes" pill={brakeDisplay?.pill ?? null} />
              </button>
              <div className="result-thumbs">
                {WHEEL_LOCATIONS.map(location => (
                  <BrakeThumb
                    key={location}
                    location={location}
                    wheel={brakeWheelsByLocation.get(location)}
                    issueReported={issueWheels.has(location)}
                    customerConfig={customerConfig}
                    selected={expanded && selection.kind === "brake" && selection.location === location}
                    onSelect={() => select({ kind: "brake", location })}
                  />
                ))}
              </div>
            </div>
            {/* Also shown without tread when there are no brake photos, so the tire details stay reachable */}
            {treadResult || brakeWheels.length === 0 ? (
              <button
                type="button"
                className={`result-group group-${treadResult?.color ?? "gray"}${expanded && selection.kind === "tire" ? " selected" : ""}`}
                aria-label="Show tire results"
                aria-pressed={expanded && selection.kind === "tire"}
                onClick={() => select({ kind: "tire" })}
              >
                <GroupHeading
                  title="Tires"
                  pill={treadResult ? { label: treadResult.rating, color: treadResult.color } : null}
                />
                <span className="result-thumbs">
                  {WHEEL_LOCATIONS.map(location => (
                    <TireThumb key={location} location={location} wheel={wheelsByLocation.get(location)} />
                  ))}
                </span>
              </button>
            ) : null}
          </div>

          {expanded ? (
            <div className={`detail-panel group-${panelColor}`}>
              {caretX != null ? (
                <span
                  className="detail-caret"
                  aria-hidden="true"
                  style={{ left: caretX, background: `var(--group-${panelColor}-border)` }}
                />
              ) : null}
              {selection.kind === "tire" ? (
                <TireDetail wheels={record.wheels} />
              ) : selection.kind === "brakes" ? (
                <BrakeSummary
                  wheels={brakeWheels}
                  issueWheels={issueWheels}
                  customerConfig={customerConfig}
                  onSelect={location => select({ kind: "brake", location })}
                />
              ) : selectedWheel ? (
                <BrakeDetail
                  sessionId={record.sessionId}
                  shopId={shopId}
                  wheel={selectedWheel}
                  axle={axleFor(axles, selection.location)}
                  issue={issueWheels.has(selection.location) ? record : null}
                  customerConfig={customerConfig}
                />
              ) : issueWheels.has(selection.location) ? (
                <WheelIssueDetail location={selection.location} issue={record} />
              ) : (
                <p className="detail-empty">{getPrettyWheelName(selection.location)} was not inspected.</p>
              )}
            </div>
          ) : null}
        </div>

        {/* Its own grid row, so expanding never moves the result groups */}
        {expanded ? (
          <div className="card-expanded-info">
            <VehicleDetails record={record} />
            {/* Follows the selected preview: pad measurements with a brake, tire details with the tires */}
            {selection.kind === "tire" ? (
              <TireInformationSection tire={record.tire} />
            ) : (
              <PadMeasurementEditor sessionId={record.sessionId} shopId={shopId} reloadKey={reloadKey} />
            )}
            <NotesSummary
              sessionId={record.sessionId}
              shopId={shopId}
              reloadKey={reloadKey}
              onOpen={() => setShowNotes(true)}
            />
          </div>
        ) : null}
      </div>
    </>
  );
}

function GroupHeading({ title, pill }: { title: string; pill: PillStyle | null }) {
  return (
    <span className="group-heading">
      <span className="group-title">{title}</span>
      {pill ? <span className={`group-pill ${PILL_COLOR_CLASS[pill.color]}`}>{pill.label}</span> : null}
    </span>
  );
}

// Flag, as on the app's "Report an issue" link
function IssueFlagIcon() {
  return (
    <svg className="issue-flag" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
      <path d="M5 21V4m0 0h11l-2 4 2 4H5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

// Flag in the corner of a brake photo the technician reported an issue for,
// on the four-brake summary's tile (the row thumbnail shows only the photo's
// status dot)
function IssueFlagBadge() {
  return (
    <span className="issue-flag-badge" aria-hidden="true">
      <IssueFlagIcon />
    </span>
  );
}

function BrakeThumb({ location, wheel, issueReported, customerConfig, selected, onSelect }: {
  location: WheelLocation;
  wheel: WheelInspection | undefined;
  /**
   * The technician reported an issue for this wheel. It shows (a flag) only
   * without a brake photo: a photo's status dot is all its thumbnail shows,
   * and the flag is in the wheel's detail and on the four-brake summary.
   */
  issueReported: boolean;
  customerConfig: CustomerConfig;
  selected: boolean;
  onSelect: () => void;
}) {
  const name = getPrettyWheelName(location);
  if (!wheel) {
    return (
      <button
        type="button"
        className={`result-thumb empty${issueReported ? " issue" : ""}${selected ? " selected" : ""}`}
        aria-label={`${name} brake: ${issueReported ? "issue reported" : "not inspected"}`}
        aria-pressed={selected}
        title={issueReported ? `${name}: ${ISSUE_REPORTED_PILL.label}` : undefined}
        onClick={onSelect}
      >
        {issueReported ? <IssueFlagIcon /> : <span className="thumb-empty-label">—</span>}
      </button>
    );
  }
  const display = getWheelDisplayResult({
    mm: wheel.classificationMm,
    confidence: wheel.confidence,
    modelScore: wheel.score,
    classificationText: wheel.classificationText,
    customer: customerConfig,
  });
  const detail = display.roundedMmText ? `${display.pill.label}, ${display.roundedMmText}` : display.pill.label;
  return (
    <button
      type="button"
      className={`result-thumb${selected ? " selected" : ""}`}
      aria-label={`${name} brake: ${detail}`}
      aria-pressed={selected}
      title={name}
      onClick={onSelect}
    >
      {wheel.imageUrl ? <img src={wheel.imageUrl} alt="" loading="lazy" /> : null}
      <span className={`thumb-status-dot ${PILL_COLOR_CLASS[display.pill.color]}`} aria-hidden="true" />
    </button>
  );
}

function TireThumb({ location, wheel }: { location: WheelLocation; wheel: WheelInspection | undefined }) {
  const name = getPrettyWheelName(location);
  const result = wheel ? getTreadResult(wheel) : null;
  if (!wheel || !result) {
    return (
      <span className="result-thumb empty" role="img" aria-label={`${name} tire: not measured`}>
        <span className="thumb-empty-label">—</span>
      </span>
    );
  }
  return (
    <span className="result-thumb tire" role="img" aria-label={`${name} tire: ${result.rating}, ${result.thirtySeconds}/32`}>
      <TreadTopView readings={getTreadReadings(wheel)} passengerSide={location.startsWith("passenger_")} />
    </span>
  );
}

// Every vehicle field the mobile app collects is always listed; fields not
// filled out show a dash.
function VehicleDetails({ record }: { record: InspectionRecord }) {
  const fields = [
    { label: "Identifier", value: record.customerVehicleId },
    { label: "License plate", value: record.licensePlate },
    { label: "Make", value: record.make },
    { label: "Model", value: record.model },
    { label: "Year", value: record.year == null ? null : String(record.year) },
    { label: "Mileage", value: record.mileage == null ? null : record.mileage.toLocaleString("en-US") },
    { label: "VIN", value: record.vin, wide: true },
    { label: "Wheel lock key location", value: record.wheelLockKeyLocation, wide: true },
    { label: "Vehicle location", value: record.vehicleLocation, wide: true },
  ];

  return (
    <section className="card-section">
      <h3 className="card-section-title">Vehicle Information</h3>
      <dl className="field-grid">
        {fields.map(field => (
          <div className={`field-box${field.wide ? " wide" : ""}`} key={field.label}>
            <dt>{field.label}</dt>
            <dd>{field.value?.trim() || "—"}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

// Tire details (design 7), entered once per inspection in the mobile app's
// Tires mode and synced with the session. Fields not entered show a dash.
function TireInformationSection({ tire }: { tire: InspectionRecord["tire"] }) {
  const fields = [
    { label: "Tire Make", value: tire.make },
    { label: "Tire Model", value: tire.model },
    { label: "Year", value: tire.year == null ? null : String(tire.year) },
    { label: "Size", value: tire.size },
  ];
  return (
    <section className="card-section">
      <h3 className="card-section-title">Tire Information</h3>
      <dl className="field-grid">
        {fields.map(field => (
          <div className="field-box" key={field.label}>
            <dt>{field.label}</dt>
            <dd>{field.value?.trim() || "—"}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

// Outer and inner pad thickness per wheel, entered by the shop. Each input
// saves on blur through the same endpoint as the notes modal.
function PadMeasurementEditor({ sessionId, shopId, reloadKey }: {
  sessionId: string;
  shopId: string;
  reloadKey: number;
}) {
  const [saved, setSaved] = useState<SessionPadMeasurements | null>(null);
  const [inputs, setInputs] = useState<PadMeasurementInputs>(emptyPadMeasurementInputs);
  const [savingKey, setSavingKey] = useState<SessionPadMeasurementKey | null>(null);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setMessage(null);
    fetchSessionPadMeasurements(sessionId, shopId, { signal: controller.signal })
      .then(data => {
        if (controller.signal.aborted) return;
        setSaved(data.measurements);
        setInputs(measurementsToInputs(data.measurements));
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        console.warn("[pad-measurements] Loading failed:", error);
        setMessage({ text: "Unable to load brake pad measurements.", error: true });
      });
    return () => controller.abort();
  }, [sessionId, shopId, reloadKey]);

  async function saveField(key: SessionPadMeasurementKey) {
    if (!saved || savingKey) return;
    const value = parsePadMeasurementInput(inputs[key]);
    if (value === undefined) {
      setMessage({ text: "Enter a thickness in mm (0 or more), or leave it empty.", error: true });
      return;
    }
    if (value === saved[key]) return;

    setSavingKey(key);
    setMessage(null);
    try {
      const { measurements } = await saveSessionPadMeasurements(sessionId, shopId, { ...saved, [key]: value });
      setSaved(measurements);
      setInputs(current => ({ ...current, [key]: measurements[key] == null ? "" : String(measurements[key]) }));
      setMessage({ text: "Saved.", error: false });
    } catch (error) {
      console.warn("[pad-measurements] Saving failed:", error);
      setInputs(current => ({ ...current, [key]: saved[key] == null ? "" : String(saved[key]) }));
      setMessage({ text: "Unable to save the measurement. Please try again.", error: true });
    } finally {
      setSavingKey(null);
    }
  }

  const input = (key: SessionPadMeasurementKey, shortLabel: string, label: string) => (
    <label className="pad-field">
      <span aria-hidden="true">{shortLabel}</span>
      <input
        type="text"
        inputMode="decimal"
        placeholder="— mm"
        aria-label={label}
        value={inputs[key]}
        disabled={!saved || savingKey === key}
        onChange={e => setInputs(current => ({ ...current, [key]: e.target.value }))}
        onBlur={() => void saveField(key)}
        onKeyDown={e => {
          if (e.key === "Enter") e.currentTarget.blur();
        }}
      />
    </label>
  );

  return (
    <section className="card-section">
      <h3 className="card-section-title">Brake Pad Measurement</h3>
      <div className="pad-field-grid">
        {PAD_MEASUREMENT_ROWS.map(row => (
          <div className="pad-field-wheel" key={row.outer}>
            <span className="pad-field-wheel-name">{row.label}</span>
            <div className="pad-field-pair">
              {input(row.outer, "Outer", `${row.label} outer pad`)}
              {input(row.inner, "Inner", `${row.label} inner pad`)}
            </div>
          </div>
        ))}
      </div>
      {message ? (
        <p className={`measurement-message ${message.error ? "error" : "success"}`} role="status">{message.text}</p>
      ) : null}
    </section>
  );
}

function NotesSummary({ sessionId, shopId, reloadKey, onOpen }: {
  sessionId: string;
  shopId: string;
  reloadKey: number;
  onOpen: () => void;
}) {
  const [notes, setNotes] = useState<InspectionNote[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setFailed(false);
    fetchInspectionNotes(sessionId, shopId)
      .then(data => {
        if (!cancelled) setNotes(data.notes);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        console.warn("[notes] Loading failed:", error);
        setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [sessionId, shopId, reloadKey]);

  const sorted = [...(notes ?? [])].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  const latest = sorted[0];
  const photos = sorted.flatMap(note => note.photoUrls).slice(0, 2);

  return (
    <section className="card-section">
      <h3 className="card-section-title">Notes</h3>
      <button type="button" className="notes-summary" onClick={onOpen}>
        {photos.length > 0 ? (
          <span className="notes-summary-photos">
            {photos.map(url => <img key={url} src={url} alt="" loading="lazy" />)}
          </span>
        ) : null}
        <span className="notes-summary-text">
          {failed ? (
            <span>Unable to load notes. Open notes</span>
          ) : notes === null ? (
            <span>Loading notes…</span>
          ) : latest ? (
            <>
              <strong>{notes.length} {notes.length === 1 ? "note" : "notes"}</strong>
              <span className="notes-summary-latest">{latest.note || "Photo note"}</span>
              <span className="notes-summary-date">Latest {formatDateTime(latest.createdAt)}</span>
            </>
          ) : (
            <>
              <strong>No notes yet</strong>
              <span className="notes-summary-date">Add a note</span>
            </>
          )}
        </span>
      </button>
    </section>
  );
}

export type BrakeResultState =
  | { status: "loading" }
  | { status: "ready"; result: BrakeResultResponse | null }
  | { status: "failed" };

// The photo area of a wheel's detail: the result drawn on the original photo
// when there are per-pad readings, otherwise the original photo alone in the
// same rounded frame (both open the full-window viewer). Older photos are
// re-analyzed while this shows the loading state (Phase 40).
export function BrakeDetailStage({ state, wheel, customerConfig, onRetry }: {
  state: BrakeResultState;
  wheel: WheelInspection;
  customerConfig: CustomerConfig;
  onRetry: () => void;
}) {
  if (state.status === "ready" && state.result) {
    const result = (
      <BrakeInspectionResult
        imageUrl={state.result.imageUrl}
        readings={state.result.readings}
        customerConfig={customerConfig}
        note={state.result.reanalyzed ? BRAKE_RESULT_REANALYZED_NOTE : undefined}
      />
    );
    // Nothing was read from the photo (e.g. Check Image), so nothing is drawn
    // on it: it keeps the wheel's recorded result as a badge
    return state.result.readings ? result : (
      <div className="brake-detail-photo">
        {result}
        <WheelStatusBadge wheel={wheel} customerConfig={customerConfig} large />
      </div>
    );
  }
  return (
    <div className="brake-detail-photo">
      <WheelImage wheel={wheel} customerConfig={customerConfig} large />
      {state.status === "loading" ? (
        <div className="brake-detail-overlay">
          <ResultLoading label={BRAKE_RESULT_ANALYZING_LABEL} />
        </div>
      ) : null}
      {state.status === "failed" ? (
        <div className="brake-detail-error" role="alert">
          <p>Couldn&apos;t analyze this photo.</p>
          <button type="button" onClick={onRetry}>Try again</button>
        </div>
      ) : null}
    </div>
  );
}

// The reported issue as a bubble in the brake result's style: the title, the
// reason as its pill, then the technician's notes
function IssueBubble({ issue }: { issue: ReportedIssue }) {
  return (
    <div className="issue-bubble">
      <span className="issue-bubble-title">
        <IssueFlagIcon />
        {ISSUE_REPORTED_PILL.label}
      </span>
      {issue.failureReason ? (
        <span className="issue-bubble-reason">{formatFailureReason(issue.failureReason)}</span>
      ) : null}
      {issue.failureNotes ? <p className="issue-bubble-notes">{issue.failureNotes}</p> : null}
    </div>
  );
}

// Flag over a brake photo the technician reported an issue for. Hovering or
// focusing it shows the issue's bubble; the photo's own result still shows.
function IssueFlagMarker({ issue }: { issue: ReportedIssue }) {
  const tooltipId = useId();
  return (
    <div className="issue-flag-marker">
      <button
        type="button"
        className="issue-flag-button"
        aria-label={ISSUE_REPORTED_PILL.label}
        aria-describedby={tooltipId}
        onKeyDown={event => {
          if (event.key === "Escape") event.currentTarget.blur();
        }}
      >
        <IssueFlagIcon />
      </button>
      <div id={tooltipId} role="tooltip" className="issue-tooltip">
        <IssueBubble issue={issue} />
      </div>
    </div>
  );
}

// A wheel with no brake photo that the technician reported an issue for: in
// place of "<wheel> was not inspected."
export function WheelIssueDetail({ location, issue }: { location: WheelLocation; issue: ReportedIssue }) {
  return (
    <div className="detail-empty wheel-issue-detail">
      <p className="issue-heading">
        <IssueFlagIcon />
        {getPrettyWheelName(location)}: Issue reported
      </p>
      {issue.failureReason ? <p className="issue-reason">{formatFailureReason(issue.failureReason)}</p> : null}
      {issue.failureNotes ? <p className="issue-notes">{issue.failureNotes}</p> : null}
    </div>
  );
}

// The selected wheel's brake result beside the pad diagram and legend.
export function BrakeDetail({ sessionId, shopId, wheel, axle, issue, customerConfig }: {
  sessionId: string;
  shopId: string;
  wheel: WheelInspection;
  axle: Axle;
  /** The reported issue when it covers this wheel; the photo's result still shows. */
  issue: ReportedIssue | null;
  customerConfig: CustomerConfig;
}) {
  const [state, setState] = useState<BrakeResultState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  // Per-pad result drawn on the original photo. Photos scored before the
  // per-pad model are re-analyzed by the server on first open (cached after).
  useEffect(() => {
    let active = true;
    setState({ status: "loading" });
    fetchBrakeResult(sessionId, wheel.location, shopId)
      .then(result => {
        if (active) setState({ status: "ready", result });
      })
      .catch((error: unknown) => {
        if (!active) return;
        console.warn("[brake-result] Couldn't load the brake result:", error);
        setState({ status: "failed" });
      });
    return () => {
      active = false;
    };
  }, [sessionId, shopId, wheel.location, attempt]);

  const wheelDisplay = getWheelDisplayResult({
    mm: wheel.classificationMm,
    confidence: wheel.confidence,
    modelScore: wheel.score,
    classificationText: wheel.classificationText,
    customer: customerConfig,
  });
  const axleDisplay = getAxleDisplayResult(axle, customerConfig);
  const messages = getMeasurementMessages({ mm: wheel.classificationMm, display: wheelDisplay });
  // Compare the underlying status, not the pill label (labels may collapse statuses).
  const isOverridden =
    messages.hasMeasurement &&
    (customerConfig.type === "SERVICE_SHOP"
      ? wheelDisplay.serviceShopStatus !== axleDisplay.serviceShopStatus
      : wheelDisplay.dealerStatus !== axleDisplay.dealerStatus);

  const result = state.status === "ready" ? state.result : null;
  const readings = result?.readings ?? null;
  // Each pad's own reading (the same rule as its result bubble); without
  // per-pad readings both pads take the wheel's recorded result.
  const padPill = (side: "outer" | "inner"): PillStyle => {
    if (!readings) return wheelDisplay.pill;
    return getWheelDisplayResult({ ...readings[side], customer: customerConfig }).pill;
  };
  const name = getPrettyWheelName(wheel.label);

  return (
    <div className="brake-detail">
      <div className="brake-detail-column">
        <h3 className="detail-title">{name} Brakes</h3>
        {/* The flag sits outside the stage so its tooltip isn't clipped by the stage's rounded corners */}
        <div className="brake-detail-stage-wrap">
          <div className="brake-detail-stage" style={{ background: BRAKE_RESULT_COLORS.surface }}>
            <BrakeDetailStage
              state={state}
              wheel={wheel}
              customerConfig={customerConfig}
              onRetry={() => setAttempt(current => current + 1)}
            />
          </div>
          {issue ? <IssueFlagMarker issue={issue} /> : null}
        </div>
        {isOverridden ? (
          <div className="detail-notes">
            <p>Brake recommendation made based off opposing wheel's brake pad wear state.</p>
          </div>
        ) : null}
      </div>
      <div className="brake-detail-column">
        <h3 className="detail-title" aria-hidden="true">Pad Wear</h3>
        <div className="pad-diagram-box">
          {/* Wait for the per-pad readings so the diagram doesn't flash the wrong colors */}
          {state.status === "loading" ? (
            <div className="pad-diagram-loading">
              <ResultLoading label="Loading…" />
            </div>
          ) : (
            <BrakePadDiagram outer={padPill("outer")} inner={padPill("inner")} />
          )}
        </div>
        <BrakeLegend customerConfig={customerConfig} />
      </div>
      {readings && result?.reanalyzed ? (
        // Covers the photo result and the pad diagram, both drawn from these readings
        <p className="brake-detail-note">{BRAKE_RESULT_REANALYZED_NOTE}</p>
      ) : null}
    </div>
  );
}

function BrakeLegend({ customerConfig }: { customerConfig: CustomerConfig }) {
  return (
    <div className="legend-box">
      <span className="legend-title">When to replace</span>
      <div className="legend-grid">
        {getBrakeLegend(customerConfig).map(entry => (
          <div className="legend-entry" key={entry.pill.label}>
            <span className={`legend-band ${PILL_COLOR_CLASS[entry.pill.color]}`}>{entry.rangeText}</span>
            <strong>{entry.pill.label}</strong>
            <span className="legend-action">{entry.action}</span>
            <span className="legend-detail">{entry.detail}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function TireDetail({ wheels }: { wheels: WheelInspection[] }) {
  const byLocation = new Map(wheels.map(wheel => [wheel.location, wheel]));
  return (
    <div className="tire-detail">
      <div className="tire-detail-grid">
        {WHEEL_LOCATIONS.map(location => {
          const wheel = byLocation.get(location);
          return (
            <div className="tire-detail-wheel" key={location}>
              <h3 className="detail-title">{getPrettyWheelName(location)}</h3>
              <TreadSummary wheel={wheel} passengerSide={location.startsWith("passenger_")} />
            </div>
          );
        })}
      </div>
      <div className="tire-guide">
        {getTreadLegend().map(entry => (
          <div className="tire-guide-column" key={entry.rating}>
            <div className={`tire-guide-status ${PILL_COLOR_CLASS[entry.color]}`}>
              <strong>{entry.rating}</strong>
              <span>{guideActionText(entry.color, entry.action)}</span>
            </div>
            <div className="tire-guide-card">
              <strong className="tire-guide-range">{entry.rangeText}</strong>
              <span className="tire-guide-summary">{entry.summary}</span>
              <span className="tire-guide-label">What to say</span>
              <span className="tire-guide-script">{entry.script}</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// Brakes summary: the four brake photos with each wheel's
// reading, like the tire detail, plus the "when to replace" guide. No
// per-wheel result drawing or pad diagram.
function BrakeSummary({ wheels, issueWheels, customerConfig, onSelect }: {
  wheels: WheelInspection[];
  /** Wheels the technician reported an issue for; one without a photo shows "Issue Reported". */
  issueWheels: Set<WheelLocation>;
  customerConfig: CustomerConfig;
  /** Opens one wheel's full brake detail. */
  onSelect: (location: WheelLocation) => void;
}) {
  const byLocation = new Map(wheels.map(wheel => [wheel.location, wheel]));
  return (
    <div className="tire-detail">
      <div className="tire-detail-grid">
        {WHEEL_LOCATIONS.map(location => {
          const wheel = byLocation.get(location);
          const name = getPrettyWheelName(location);
          const display = wheel
            ? getWheelDisplayResult({
              mm: wheel.classificationMm,
              confidence: wheel.confidence,
              modelScore: wheel.score,
              classificationText: wheel.classificationText,
              customer: customerConfig,
            })
            : null;
          // Without a photo, an issue report stands in for the result
          const pill = display?.pill ?? (issueWheels.has(location) ? ISSUE_REPORTED_PILL : null);
          return (
            <div className="tire-detail-wheel" key={location}>
              <h3 className="detail-title">{name}</h3>
              <div className="tread-summary">
                {wheel ? (
                  <button
                    type="button"
                    className="brake-summary-tile"
                    aria-label={`Show ${name} brake details${issueWheels.has(location) ? " (issue reported)" : ""}`}
                    onClick={() => onSelect(location)}
                  >
                    {wheel.imageUrl ? <img src={wheel.imageUrl} alt="" loading="lazy" /> : null}
                    {issueWheels.has(location) ? <IssueFlagBadge /> : null}
                  </button>
                ) : issueWheels.has(location) ? (
                  <button
                    type="button"
                    className="brake-summary-tile empty issue"
                    aria-label={`Show the issue reported for the ${name} brake`}
                    onClick={() => onSelect(location)}
                  >
                    <IssueFlagIcon />
                    <span>Issue reported</span>
                  </button>
                ) : (
                  <div className="brake-summary-tile empty"><span>Not inspected</span></div>
                )}
                <div
                  className="tread-reading"
                  aria-label={pill ? `${name} brake: ${pill.label}${display?.estimatedMmText ? `, ${display.estimatedMmText}` : ""}` : `${name} brake: not inspected`}
                >
                  {pill ? (
                    <>
                      <strong>{display?.estimatedMmText ?? "— mm"}</strong>
                      <span>
                        <span className={`tread-reading-dot ${PILL_COLOR_CLASS[pill.color]}`} aria-hidden="true" />
                        {pill.label}
                      </span>
                    </>
                  ) : (
                    <>
                      <strong>— mm</strong>
                      <span>Not inspected</span>
                    </>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
      <div className="tire-guide">
        {getBrakeLegend(customerConfig).map(entry => (
          <div className="tire-guide-column" key={entry.pill.label}>
            <div className={`tire-guide-status ${PILL_COLOR_CLASS[entry.pill.color]}`}>
              <strong>{entry.pill.label}</strong>
              <span>{guideActionText(entry.pill.color, entry.action)}</span>
            </div>
            <div className="tire-guide-card">
              <strong className="tire-guide-range">{entry.rangeText}</strong>
              <span className="tire-guide-summary">{entry.detail}</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
