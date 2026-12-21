import { useEffect, useMemo, useState } from "react";
import type { CustomerConfig, PillColor } from "@brakewise/shared";
import type { InspectionRecord } from "../../shared/models";
import {
  buildGeneralReport,
  type ReportBrakeCell,
  type ReportColor,
  type ReportTireCell,
} from "../../shared/report";
import { fetchInspection } from "../api";
import { ClipboardForm } from "./ClipboardForm";
import { useShopAccess, useShopLogo } from "../hooks";

// The general customer report, printed to PDF from the browser. Layout, text
// and sizes are a 1:1 port of design #13 ("Vehicle Inspection Report") and
// must not change; status colors come from the app palette (report.css).

interface InspectionReportPageProps {
  shopId: string;
  sessionId: string;
}

const STATUS_CLASS: Record<PillColor, string> = {
  green: "gr-status-green",
  yellow: "gr-status-yellow",
  red: "gr-status-red",
  gray: "gr-status-gray",
};

const BORDER_CLASS: Record<ReportColor, string> = {
  green: "gr-border-green",
  yellow: "gr-border-yellow",
  red: "gr-border-red",
};

function formatDate(ms: number): string {
  return new Date(ms).toLocaleDateString("en-US", { month: "2-digit", day: "2-digit", year: "numeric" });
}

function Field({ label, value }: { label: string; value: string | null | undefined }) {
  return (
    <div className="gr-field">
      <span className="gr-field-label">{label}</span>
      <span className="gr-field-value">{value ?? ""}</span>
    </div>
  );
}

function BrakeColumn({ cell }: { cell: ReportBrakeCell }) {
  return (
    <span className="gr-wheel-col">
      <span className="gr-wheel-name">{cell.name}</span>
      <span className="gr-photo">
        {cell.photoUrl ? (
          <span className="gr-photo-frame"><img src={cell.photoUrl} alt="" /></span>
        ) : (
          <span className="gr-photo-empty" />
        )}
      </span>
      {cell.kind === "incomplete" ? (
        <span className="gr-status gr-status-brake gr-status-incomplete">
          <span className="gr-status-range gr-hidden" aria-hidden="true">&nbsp;</span>
          <span className="gr-status-label">Incomplete</span>
        </span>
      ) : (
        <span className={`gr-status gr-status-brake ${STATUS_CLASS[cell.color]}`}>
          {cell.rangeText
            ? <span className="gr-status-range">{cell.rangeText}</span>
            : <span className="gr-status-range gr-hidden" aria-hidden="true">&nbsp;</span>}
          <span className="gr-status-label">{cell.label}</span>
        </span>
      )}
    </span>
  );
}

function TireColumn({ cell }: { cell: ReportTireCell }) {
  return (
    <span className="gr-wheel-col">
      <span className="gr-wheel-name">{cell.name}</span>
      <span className={`gr-status${cell.color ? ` ${STATUS_CLASS[cell.color]}` : " gr-status-incomplete"}`}>
        <span className="gr-status-label">{cell.label ?? "Incomplete"}</span>
      </span>
    </span>
  );
}

export function ReportContent({
  inspection,
  customer,
  shopLogo,
}: {
  inspection: InspectionRecord;
  customer: CustomerConfig;
  shopLogo: string | null;
}) {
  const report = buildGeneralReport(inspection, customer);

  return (
    <article className="gr-sheet">
      <section className="gr-card gr-card-header">
        <div className="gr-header-row">
          <h1 className="gr-title">Vehicle Inspection Report</h1>
          <img src="/brakewise-logo-pdf.png" alt="BrakeWise" className="gr-brand-logo" />
          <span className="gr-shop-logo">{shopLogo && <img src={shopLogo} alt="Shop logo" />}</span>
        </div>
      </section>

      <section className="gr-card gr-card-info">
        <h2 className="gr-h2">Vehicle Information</h2>
        <div className="gr-fields">
          <Field label="VEHICLE ID" value={inspection.customerVehicleId} />
          <Field label="LICENSE" value={inspection.licensePlate} />
          <Field label="VIN" value={inspection.vin} />
          <Field label="INSPECTION DATE" value={formatDate(inspection.createdAt)} />
          <Field label="YEAR" value={inspection.year == null ? null : String(inspection.year)} />
          <Field label="MAKE" value={inspection.make} />
          <Field label="MODEL" value={inspection.model} />
          <Field label="MILEAGE" value={inspection.mileage == null ? null : inspection.mileage.toLocaleString("en-US")} />
        </div>
      </section>

      <section className={`gr-card gr-card-status ${report.brakeColor ? BORDER_CLASS[report.brakeColor] : ""}`}>
        <h2 className="gr-h2 gr-h2-status">Brakes</h2>
        <span className="gr-wheel-row gr-wheel-row-brakes">
          <span className="gr-wheel-cols">
            {report.brakes.map(cell => <BrakeColumn key={cell.name} cell={cell} />)}
          </span>
        </span>
      </section>

      <section className="gr-card gr-card-info gr-card-info-2">
        <h2 className="gr-h2">Tire Information</h2>
        <div className="gr-fields">
          <Field label="TIRE MAKE" value={inspection.tire?.make} />
          <Field label="TIRE MODEL" value={inspection.tire?.model} />
          <Field label="YEAR" value={inspection.tire?.year == null ? null : String(inspection.tire.year)} />
          <Field label="SIZE" value={inspection.tire?.size} />
        </div>
      </section>

      <section className={`gr-card gr-card-status ${report.tireColor ? BORDER_CLASS[report.tireColor] : ""}`}>
        <h2 className="gr-h2 gr-h2-status">Tires</h2>
        <div className="gr-wheel-row" aria-label="Tire inspection">
          <span className="gr-wheel-cols">
            {report.tires.map(cell => <TireColumn key={cell.name} cell={cell} />)}
          </span>
        </div>
      </section>

      <section className="gr-card gr-card-notes" aria-label="Notes">
        <h2 className="gr-h2">Notes</h2>
        {/* Left blank for handwritten notes; technician notes from the app are never printed */}
        <p className="gr-notes gr-placeholder">Add notes...</p>
      </section>

      <div className="gr-footer">
        <span className="gr-footer-id">Inspection ID:<span>{inspection.sessionId}</span></span>
        <span>Powered by Brake<span className="gr-wise">Wise</span></span>
      </div>
    </article>
  );
}

export function InspectionReportPage({ shopId, sessionId }: InspectionReportPageProps) {
  const { deviceIds, customerConfig, clipboardReport, error: accessError } = useShopAccess(shopId);
  const { logoUrl: shopLogo } = useShopLogo(shopId);
  const [inspection, setInspection] = useState<InspectionRecord | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!deviceIds) return;
    const controller = new AbortController();
    setInspection(null);
    setError(null);
    fetchInspection(sessionId, shopId, { signal: controller.signal })
      .then(data => {
        if (!controller.signal.aborted) setInspection(data.inspection);
      })
      .catch(fetchError => {
        if (!controller.signal.aborted) {
          setError(fetchError instanceof Error ? fetchError.message : String(fetchError));
        }
      });
    return () => controller.abort();
  }, [deviceIds, sessionId, shopId]);

  const documentTitle = useMemo(() => {
    if (!inspection) return "Vehicle Inspection Report";
    const vehicle = inspection.customerVehicleId.trim() || "vehicle";
    const date = new Date(inspection.createdAt).toISOString().slice(0, 10);
    return `${clipboardReport ? "Vehicle Check In" : "BrakeWise Report"} - ${vehicle} - ${date}`;
  }, [inspection, clipboardReport]);

  useEffect(() => {
    const previousTitle = document.title;
    document.title = documentTitle;
    return () => { document.title = previousTitle; };
  }, [documentTitle]);

  const pageError = accessError ?? error;

  return (
    <main className="report-page-shell">
      <nav className="report-actions" aria-label="Report actions">
        <button type="button" onClick={() => window.print()}>Print / Save as PDF</button>
      </nav>
      {pageError ? (
        <section className="report-state report-state-error">
          <h1>Unable to load report</h1>
          <p>{pageError}</p>
        </section>
      ) : inspection ? (
        // Clipboard customers get the paper form in place of the general report
        clipboardReport
          ? <ClipboardForm inspection={inspection} />
          : <ReportContent inspection={inspection} customer={customerConfig} shopLogo={shopLogo} />
      ) : (
        <section className="report-state"><p>Loading report…</p></section>
      )}
    </main>
  );
}
