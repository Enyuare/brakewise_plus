import { useState } from "react";
import { Dashboard } from "./components/Dashboard";
import { InspectionReportPage } from "./components/InspectionReportPage";
import {
  useInspections,
  useShopAccess,
  useShopLogo,
  type InspectionFilters,
} from "./hooks";
import DatePicker, { type ReactDatePickerCustomHeaderProps } from "react-datepicker";

// Default range: the last 7 days, today included.
const DEFAULT_RANGE_DAYS = 7;

function daysAgo(days: number): Date {
  const date = new Date();
  date.setDate(date.getDate() - days);
  return date;
}

function DatePickerHeader({
  date: viewDate,
  decreaseMonth,
  increaseMonth,
  prevMonthButtonDisabled,
  nextMonthButtonDisabled,
}: ReactDatePickerCustomHeaderProps) {
  return (
    <div className="datepicker-header">
      <button
        type="button"
        className="datepicker-nav-btn"
        onClick={decreaseMonth}
        disabled={prevMonthButtonDisabled}
        aria-label="Previous month"
      >‹</button>
      <span className="datepicker-header-label">
        {viewDate.toLocaleDateString("en-US", { month: "long", year: "numeric" })}
      </span>
      <button
        type="button"
        className="datepicker-nav-btn"
        onClick={increaseMonth}
        disabled={nextMonthButtonDisabled}
        aria-label="Next month"
      >›</button>
    </div>
  );
}

const pathSegments = window.location.pathname
  .split("/")
  .filter(Boolean)
  .map(segment => {
    try { return decodeURIComponent(segment); } catch { return segment; }
  });
const shopId = pathSegments[0] ?? "";
const reportSessionId = pathSegments[1] === "report" ? pathSegments[2] ?? null : null;

export function App() {
  if (reportSessionId) {
    return <InspectionReportPage shopId={shopId} sessionId={reportSessionId} />;
  }

  return <DashboardApp shopId={shopId} />;
}

function DashboardApp({ shopId }: { shopId: string }) {
  const [startDate, setStartDate] = useState<Date | null>(() => daysAgo(DEFAULT_RANGE_DAYS - 1));
  const [endDate, setEndDate] = useState<Date | null>(() => new Date());
  const [searchTerm, setSearchTerm] = useState("");
  const [appliedFilters, setAppliedFilters] = useState<InspectionFilters>(() => ({
    startDate,
    endDate,
    searchTerm: null,
  }));
  const { deviceIds: accessibleDevices, customerConfig, error: accessError } = useShopAccess(shopId);
  const { logoUrl: shopLogo } = useShopLogo(shopId);
  const {
    inspections,
    error: inspectionsError,
    truncated,
  } = useInspections(shopId, appliedFilters, { enabled: Boolean(accessibleDevices) });

  const header = (
    <header>
      <div className="logo-container">
        <img src="/brakewise-banner.png" alt="BrakeWise" className="brand-banner" />
      </div>
      {shopLogo && <img src={shopLogo} alt="Shop Logo" className="shop-logo" />}
    </header>
  );

  if (accessError) {
    return (
      <>
        {header}
        <section style={{ padding: "2rem", textAlign: "center" }}>
          <h2 style={{ color: "red" }}>Access Error</h2>
          <p>{accessError}</p>
        </section>
      </>
    );
  }

  return (
    <>
      {header}
      {inspectionsError ? (
        <section style={{ padding: "2rem", textAlign: "center" }}>
          <h2 style={{ color: "red" }}>Inspections Error</h2>
          <p>{inspectionsError}</p>
        </section>
      ) : inspections ? (
        <>
          <form
            className="filter-bar"
            onSubmit={e => {
              e.preventDefault();
              setAppliedFilters({ startDate, endDate, searchTerm: searchTerm.trim() || null });
            }}
          >
            <input
              className="filter-search"
              type="text"
              placeholder="Search vehicle ID…"
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
            />
            <label className="date-field">
              <span>From</span>
              <DatePicker
                selected={startDate}
                onChange={(date: Date | null) => {
                  setStartDate(date);
                  if (date && endDate && date > endDate) setEndDate(date);
                }}
                todayButton="Today"
                popperProps={{ strategy: "fixed" }}
                placeholderText="Start date"
                renderCustomHeader={DatePickerHeader}
              />
            </label>
            <label className="date-field">
              <span>To</span>
              <DatePicker
                selected={endDate}
                onChange={(date: Date | null) => setEndDate(date)}
                minDate={startDate ?? undefined}
                todayButton="Today"
                popperProps={{ strategy: "fixed" }}
                placeholderText="End date"
                renderCustomHeader={DatePickerHeader}
              />
            </label>
            <button type="submit" className="filter-apply-btn">
              Apply
            </button>
          </form>
          {truncated && (
            <div className="truncation-notice">
              Showing the 500 most recent inspections. Narrow your date range to see others.
            </div>
          )}
          <Dashboard
            inspections={inspections}
            shopId={shopId}
            customerConfig={customerConfig}
          />
        </>
      ) : (
        <section style={{ padding: "2rem", textAlign: "center" }}>
          <p>Loading inspections…</p>
        </section>
      )}
    </>
  );
}

export default App;
