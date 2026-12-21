import { useLayoutEffect, useRef, type ReactNode } from "react";
import type { InspectionRecord } from "../../shared/models";
import { buildClipboardForm, type ClipboardWheel } from "../../shared/report";

// The clipboard form ("Vehicle Check In · Service Inspection"), printed in
// place of the general report for the customers in server/clipboardCustomers.ts. Text and colors
// are a 1:1 port of design #10 (Paper Form); spacing and margins follow the
// Kal Tire letterhead layout (kal-tire-vehicle-check-in.html). It prints on
// the customer's pre-printed letterhead, so it carries no logo and starts
// 1.25in down the page. Only the check-in details at the top and the current
// tires (size / make / model and tread depths) are prefilled from the
// inspection; every selection, the installed tires and the Service Inspection
// section stay blank for the technician to fill in by hand.

const OVALS = [
  { oval: "g", name: "Good" },
  { oval: "y", name: "Attention" },
  { oval: "r", name: "Replace" },
];

const BLANK_WHEELS: ClipboardWheel[] = (["LF", "RF", "LR", "RR"] as const).map(code => ({ code, value: "" }));

/** The G / Y / R ovals, always printed unmarked for the technician to circle. */
function Ovals({ label }: { label: string }) {
  return (
    <span className="cb-ovals">
      {OVALS.map(({ oval, name }) => (
        <span key={oval} role="img" aria-label={`${label}: ${name}`} className={`cb-oval cb-oval-${oval}`} />
      ))}
    </span>
  );
}

function WheelQuad({ wheels, unit, alignRight }: { wheels: ClipboardWheel[]; unit: string; alignRight?: boolean }) {
  return (
    <div className="cb-quad">
      {wheels.map((wheel, i) => (
        <span
          key={wheel.code}
          className={`cb-quad-cell${i % 2 === 0 ? " cb-line-r" : ""}${i < 2 ? " cb-line-b" : ""}`}
        >
          <span className="cb-wheel">
            <span className="cb-wheel-top">
              <span className="cb-wheel-name">{wheel.code}</span>
              <span className="cb-wheel-entry">
                <span className={`cb-wheel-value${alignRight ? " cb-wheel-value-right" : ""}`}>{wheel.value}</span>
                <span className="cb-wheel-unit">{unit}</span>
              </span>
            </span>
            <Ovals label={wheel.code} />
          </span>
        </span>
      ))}
    </div>
  );
}

function Field({ label, value, lineRight }: { label: string; value?: string; lineRight?: boolean }) {
  return (
    <div className={`cb-field${lineRight ? " cb-line-r" : ""}`}>
      <span className="cb-field-label">{label}</span>
      <span className="cb-value">{value}</span>
    </div>
  );
}

const TIRE_DETAILS_HINT = "size/ make/ model";

/**
 * The current tires' size / make / model, or the hint to write them in. Real
 * values run past 40 characters ("225/40R19 / Michelin / Pilot Sport Cup 2s"),
 * so one too wide for the cell at the form's 13px steps down to 9px, and only
 * then truncates.
 */
function TireDetails({ details }: { details: string }) {
  const textRef = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const text = textRef.current;
    if (!text) return undefined;
    let active = true;
    const fit = () => {
      if (!active) return;
      text.style.fontSize = "";
      for (let px = 12; px >= 9 && text.scrollWidth > text.clientWidth; px--) {
        text.style.fontSize = `${px}px`;
      }
    };
    fit();
    // Fit again once Montserrat has loaded: the fallback font has other widths
    document.fonts.ready.then(fit, error => console.warn("[clipboard] Font load failed:", error));
    return () => {
      active = false;
    };
  }, [details]);

  if (!details) return <span className="cb-value cb-hint">{TIRE_DETAILS_HINT}</span>;
  return (
    <span className="cb-value">
      <span ref={textRef} className="cb-ellipsis">{details}</span>
    </span>
  );
}

function Banner({ title, by }: { title: string; by: string }) {
  return (
    <div className="cb-banner">
      <div className="cb-banner-bar" />
      <span className="cb-banner-title">{title}</span>
      <span className="cb-banner-by">{by}</span>
      <span className="cb-initials" aria-label={`${by} initials`} />
    </div>
  );
}

function BlockHeader({ children }: { children: ReactNode }) {
  return <div className="cb-block-header">{children}</div>;
}

function CommentLine({ first, className = "" }: { first?: boolean; className?: string }) {
  return (
    <div className={`cb-comment ${className}`}>
      {first && <span className="cb-comment-label">Comments</span>}
      <span className="cb-value" />
    </div>
  );
}

function Choices({ options, className = "" }: { options: string[]; className?: string }) {
  return (
    <span className={`cb-choices ${className}`}>
      {options.map((option, i) => (
        <span key={option} className="cb-choice-wrap">
          {i > 0 && className === "" && <span className="cb-slash" aria-hidden="true">/</span>}
          <span className="cb-choice">{option}</span>
        </span>
      ))}
    </span>
  );
}

const FRONT_END = [
  "Tie Rod & Steering",
  "Ball Joints & Control Arms",
  "Shocks / Struts / Springs",
  "CV Axles / Boots / Joints",
  "Links / Bushings",
  "Alignment Wear",
];

const RECOMMENDATIONS = ["Tire Rotation", "Wheel Balance", "Tire Replacement", "Wheel Alignment"];

const DEPTH_CHART: { mm: number; height: number; color: string }[] = [
  { mm: 1, height: 6, color: "#B8222E" },
  { mm: 2, height: 10, color: "#B8222E" },
  { mm: 3, height: 13, color: "#B8222E" },
  { mm: 4, height: 22, color: "#E8D83A" },
  { mm: 5, height: 25, color: "#E8D83A" },
  { mm: 6, height: 32, color: "#3E8B3A" },
  { mm: 7, height: 35, color: "#3E8B3A" },
  { mm: 8, height: 38, color: "#3E8B3A" },
  { mm: 9, height: 42, color: "#3E8B3A" },
  { mm: 10, height: 45, color: "#3E8B3A" },
];

function PadIcon({ kind }: { kind: "even" | "uneven" | "tapered" }) {
  return (
    <svg width="24" height="38" viewBox="0 0 64 70" preserveAspectRatio="none" aria-hidden="true">
      {kind === "tapered" ? (
        <>
          <polygon points="12,4 26,4 26,66 20,66" fill="#C8352E" />
          <polygon points="38,4 52,4 44,66 38,66" fill="#C8352E" />
        </>
      ) : (
        <>
          <rect x="12" y="4" width="14" height="62" fill="#C8352E" />
          <rect x="38" y="4" width={kind === "even" ? 14 : 6} height="62" fill="#C8352E" />
        </>
      )}
      <rect x="26" y="0" width="12" height="70" fill="#6E6E6E" />
      <path d="M32 2 V68" stroke="#FFFFFF" strokeWidth="3" strokeDasharray="3 3" />
    </svg>
  );
}

function RotationIcon({ children }: { children: ReactNode }) {
  return (
    <svg width="42" height="78" viewBox="0 0 70 130" aria-hidden="true">
      <rect x="4" y="2" width="12" height="24" rx="3" fill="#2B2B2B" />
      <rect x="54" y="2" width="12" height="24" rx="3" fill="#2B2B2B" />
      <rect x="4" y="104" width="12" height="24" rx="3" fill="#2B2B2B" />
      <rect x="54" y="104" width="12" height="24" rx="3" fill="#2B2B2B" />
      {children}
    </svg>
  );
}

const ARROW = { stroke: "#2B2B2B", strokeWidth: "1.6" };

const ROTATIONS: { name: string; arrows: ReactNode }[] = [
  {
    name: "FWD",
    arrows: (
      <>
        <path d="M10 32 L10 100" {...ARROW} /><polygon points="10.0,100.0 7.0,93.7 13.0,93.7" fill="#2B2B2B" />
        <path d="M60 32 L60 100" {...ARROW} /><polygon points="60.0,100.0 57.0,93.7 63.0,93.7" fill="#2B2B2B" />
        <path d="M24 94 L46 38" {...ARROW} /><polygon points="46.0,38.0 46.5,45.0 40.9,42.8" fill="#2B2B2B" />
        <path d="M46 94 L24 38" {...ARROW} /><polygon points="24.0,38.0 29.1,42.8 23.5,45.0" fill="#2B2B2B" />
      </>
    ),
  },
  {
    name: "RWD",
    arrows: (
      <>
        <path d="M10 100 L10 32" {...ARROW} /><polygon points="10.0,32.0 13.0,38.3 7.0,38.3" fill="#2B2B2B" />
        <path d="M60 100 L60 32" {...ARROW} /><polygon points="60.0,32.0 63.0,38.3 57.0,38.3" fill="#2B2B2B" />
        <path d="M24 38 L46 94" {...ARROW} /><polygon points="46.0,94.0 40.9,89.2 46.5,87.0" fill="#2B2B2B" />
        <path d="M46 38 L24 94" {...ARROW} /><polygon points="24.0,94.0 23.5,87.0 29.1,89.2" fill="#2B2B2B" />
      </>
    ),
  },
  {
    name: "AWD",
    arrows: (
      <>
        <path d="M16 32 L54 100" {...ARROW} /><polygon points="54.0,100.0 48.3,96.0 53.6,93.0" fill="#2B2B2B" />
        <path d="M54 32 L16 100" {...ARROW} /><polygon points="16.0,100.0 16.4,93.0 21.7,96.0" fill="#2B2B2B" />
        <path d="M16 100 L54 32" {...ARROW} /><polygon points="54.0,32.0 53.6,39.0 48.3,36.0" fill="#2B2B2B" />
        <path d="M54 100 L16 32" {...ARROW} /><polygon points="16.0,32.0 21.7,36.0 16.4,39.0" fill="#2B2B2B" />
      </>
    ),
  },
  {
    name: "Directional",
    arrows: (
      <>
        <path d="M10 32 L10 100" {...ARROW} />
        <polygon points="10.0,100.0 7.0,93.7 13.0,93.7" fill="#2B2B2B" />
        <polygon points="10.0,32.0 13.0,38.3 7.0,38.3" fill="#2B2B2B" />
        <path d="M60 32 L60 100" {...ARROW} />
        <polygon points="60.0,100.0 57.0,93.7 63.0,93.7" fill="#2B2B2B" />
        <polygon points="60.0,32.0 63.0,38.3 57.0,38.3" fill="#2B2B2B" />
      </>
    ),
  },
];

export function ClipboardForm({ inspection }: { inspection: InspectionRecord }) {
  const form = buildClipboardForm(inspection);

  return (
    <article className="cb-sheet">
      <div className="cb-top">
        <Banner title="Vehicle Check In" by="Checked By" />
      </div>

      <div className="cb-info">
        <Field label="Invoice #" value={form.invoice} lineRight />
        <span className="cb-info-split">
          <Field label="Plate #" value={form.plate} lineRight />
          <Field label="Unit #" />
        </span>
        <Field label="Customer" lineRight />
        <Field label="Vin #" value={form.vin} />
        <Field label="Vehicle" value={form.vehicle} lineRight />
        <Field label="Vehicle Location" value={form.vehicleLocation} />
        <Field label="Mileage" value={form.mileage} lineRight />
        <Field label="Wheel Lock Location" value={form.wheelLockLocation} />
      </div>

      <div className="cb-block cb-block-tires">
        <div className="cb-tires-header">
          <span>Current Tires</span>
          <span>Tire Recommendations</span>
          <span>Installed Tires</span>
        </div>
        <div className="cb-tires-body">
          <div className="cb-line-l"><WheelQuad wheels={form.currentTires} unit="/32" /></div>
          <div className="cb-recs">
            <div className="cb-recs-list">
              {RECOMMENDATIONS.map(name => (
                <span key={name} className="cb-rec">
                  <span className="cb-checkbox" />
                  {name}
                </span>
              ))}
            </div>
            <span className="cb-placard-title">Placard Air Pressure</span>
            <div className="cb-placard">
              <div className="cb-field cb-line-r cb-no-b"><span className="cb-field-label">F</span><span className="cb-value" /></div>
              <div className="cb-field cb-no-b"><span className="cb-field-label">R</span><span className="cb-value" /></div>
            </div>
          </div>
          <div className="cb-line-r"><WheelQuad wheels={BLANK_WHEELS} unit="/32" /></div>
        </div>
        <div className="cb-tires-footer">
          <span className="cb-hint-cell"><TireDetails details={form.currentTireDetails} /></span>
          <span />
          <span className="cb-hint-cell"><span className="cb-value cb-hint">{TIRE_DETAILS_HINT}</span></span>
        </div>
      </div>

      <div className="cb-service">
        <Banner title="Service Inspection" by="Inspected By" />
      </div>

      <div className="cb-block">
        <BlockHeader>Front End Components</BlockHeader>
        <div className="cb-front-grid">
          {FRONT_END.map(name => (
            <span key={name} className="cb-front-item">
              <Ovals label={name} />
              <span className="cb-front-name">{name}</span>
            </span>
          ))}
        </div>
        <CommentLine first className="cb-comment-center" />
        <CommentLine />
      </div>

      <div className="cb-block">
        <BlockHeader>Brakes</BlockHeader>
        <div className="cb-brakes-body">
          <div className="cb-line-r"><WheelQuad wheels={BLANK_WHEELS} unit="/mm" alignRight /></div>
          <div className="cb-brakes-side">
            <div className="cb-wear">
              {(["even", "uneven", "tapered"] as const).map(kind => (
                <span key={kind} className="cb-pick">
                  <PadIcon kind={kind} />
                  <span className="cb-wear-label">{kind === "even" ? "Even Wear" : kind === "uneven" ? "Uneven Wear" : "Tapered Wear"}</span>
                </span>
              ))}
            </div>
            <CommentLine first className="cb-comment-center" />
            <CommentLine className="cb-comment-fill" />
          </div>
        </div>
      </div>

      <div className="cb-block">
        <BlockHeader>Brake Pad Depth Charts</BlockHeader>
        <div
          className="cb-chart"
          role="img"
          aria-label="Brake pad depth chart: 1 to 3 mm red, 4 to 5 mm yellow, 6 to 10 mm green"
        >
          <div className="cb-chart-bars">
            {DEPTH_CHART.map(bar => (
              <span key={bar.mm} className="cb-chart-bar">
                <span className="cb-chart-label">{bar.mm}mm</span>
                <span style={{ height: `${bar.height}px`, background: bar.color }} />
              </span>
            ))}
          </div>
          <div className="cb-chart-base" />
        </div>
      </div>

      <div className="cb-block">
        <BlockHeader>Tires</BlockHeader>
        <div className="cb-check-row">
          <Choices options={["Y", "N", "NA"]} />
          <span className="cb-check-label">TPMS Relearn Completed</span>
        </div>
        <div className="cb-check-row">
          <Choices options={["Y", "N"]} />
          <span className="cb-check-label">Tires Inflated to Placard</span>
          <span className="cb-spacer" />
          <span className="cb-check-label">F</span>
          <span className="cb-pressure" />
          <span className="cb-check-label">R</span>
          <span className="cb-pressure" />
        </div>
        <div className="cb-check-row">
          <Choices options={["Y", "N", "NA"]} />
          <span className="cb-check-label">Lock Tool Returned to</span>
          <span className="cb-spacer" />
          <Choices options={["Cup Holder", "Glove Box", "Trunk", "Other"]} className="cb-choices-wide" />
        </div>
      </div>

      <div className="cb-block">
        <div className="cb-rotation-header"><span /><span>Tire Rotation Chart</span></div>
        <div className="cb-rotation-body">
          <div className="cb-rotation-comments">
            <CommentLine first className="cb-comment-tall cb-comment-center" />
            <CommentLine className="cb-comment-tall" />
            <CommentLine className="cb-comment-tall" />
            <CommentLine className="cb-comment-tall" />
          </div>
          <div className="cb-rotation-picks">
            {ROTATIONS.map(rotation => (
              <span key={rotation.name} className="cb-pick">
                <span className="cb-rotation-name">{rotation.name}</span>
                <RotationIcon>{rotation.arrows}</RotationIcon>
              </span>
            ))}
          </div>
        </div>
      </div>
    </article>
  );
}
