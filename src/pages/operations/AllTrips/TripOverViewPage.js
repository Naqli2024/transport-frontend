import React, { useMemo } from "react";
import { useSelector } from "react-redux";

function titleCase(s) {
  if (!s) return "";
  return s.toUpperCase();
}

function daysUntil(dateStr) {
  if (!dateStr) return null;
  const target = new Date(dateStr);
  const now = new Date();
  const msPerDay = 1000 * 60 * 60 * 24;
  return Math.ceil(
    (target.setHours(0, 0, 0, 0) - now.setHours(0, 0, 0, 0)) / msPerDay,
  );
}

function urgency(days) {
  if (days === null) return "unknown";
  if (days < 0) return "expired";
  if (days <= 7) return "critical";
  if (days <= 30) return "warning";
  return "ok";
}

function fmtDate(dateStr) {
  if (!dateStr) return "—";
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}
const URGENCY_STYLE = {
  expired: { bg: "#FBE7E4", fg: "#A5352A", dot: "#C1443A", label: "Expired" },
  critical: { bg: "#FCEEE0", fg: "#9C5A16", dot: "#E0942C", label: "Due soon" },
  warning: { bg: "#FDF6DE", fg: "#8A7414", dot: "#D9B93B", label: "Upcoming" },
  ok: { bg: "#E7F1EA", fg: "#2F6146", dot: "#3E7A5C", label: "Valid" },
  unknown: { bg: "#EFEEEA", fg: "#6B6459", dot: "#B8B2A2", label: "—" },
};

function fmtCurrency(n) {
  if (typeof n !== "number" || isNaN(n)) return "—";
  return "₹" + n.toLocaleString("en-IN");
}

const DOC_TYPE_LABELS = {
  EWAY_BILL: "E-Way Bill",
  INVOICE: "Invoice",
  LR: "Lorry Receipt",
  DELIVERY_CHALLAN: "Delivery Challan",
};

function docTypeLabel(type) {
  if (!type) {
    return "Document";
  }
  return DOC_TYPE_LABELS[type];
}

const TripOverViewPage = ({
  onBack,
  tripDetail,
  documents = [],
  expenses = [],
  weighBridge = [],
  fuelEntries = [],
}) => {
  const vehicle = tripDetail?.vehicleId || {};
  const legs = tripDetail?.journeyLegs || [];

  // ==========================================
  // UNIQUE DRIVERS ACROSS ALL LEGS
  // ==========================================
  const uniqueDrivers = useMemo(() => {
    const seen = new Map();

    legs.forEach((leg) => {
      if (leg.driver1?._id && !seen.has(leg.driver1._id)) {
        seen.set(leg.driver1._id, leg.driver1);
      }

      if (leg.driver2?._id && !seen.has(leg.driver2._id)) {
        seen.set(leg.driver2._id, leg.driver2);
      }
    });

    return [...seen.values()];
  }, [legs]);

  // ==========================================
  // DOCUMENT VALIDITY TRACKER
  // ==========================================
  const complianceItems = useMemo(() => {
    const list = [
      {
        label: "Insurance",
        date: vehicle.insuranceExpiryDate,
        owner: vehicle.regNo,
      },
      {
        label: "RC Book",
        date: vehicle.rcBookExpiryDate,
        owner: vehicle.regNo,
      },
      {
        label: "Fitness Cert.",
        date: vehicle.fcExpiryDate,
        owner: vehicle.regNo,
      },
      {
        label: "Road Tax",
        date: vehicle.taxExpiryDate,
        owner: vehicle.regNo,
      },
      {
        label: "Permit",
        date: vehicle.permitExpiryDate,
        owner: vehicle.regNo,
      },
      {
        label: "Pollution (PUC)",
        date: vehicle.pollutionExpiryDate,
        owner: vehicle.regNo,
      },
      ...uniqueDrivers.map((driver) => ({
        label: `Driver License (${driver.name})`,
        date: driver.licenseExpiryDate,
        owner: driver.name,
      })),
    ];

    return list
      .map((item) => ({
        ...item,
        days: daysUntil(item.date),
        level: urgency(daysUntil(item.date)),
      }))
      .sort((a, b) => (a.days ?? Infinity) - (b.days ?? Infinity));
  }, [vehicle, uniqueDrivers]);

  // ==========================================
  // FINANCIAL SUMMARY
  // ==========================================

  const toAmount = (value) => {
    const amount = Number(value);

    return Number.isFinite(amount) && amount > 0 ? amount : 0;
  };

  // Estimated freight across all legs
  const totalFreight = legs.reduce(
    (sum, leg) => sum + toAmount(leg.estimatedFreightAmount),
    0
  );

  // Driver salaries across all legs
  const totalDriverSalary = legs.reduce(
    (sum, leg) => sum + toAmount(leg.driverSalary),
    0
  );

  // Driver advances across all legs
  const totalDriverAdvance = legs.reduce(
    (sum, leg) =>
      sum +
      (Array.isArray(leg.driverAdvance)
        ? leg.driverAdvance.reduce(
            (advanceSum, advance) =>
              advanceSum + toAmount(advance.amount),
            0
          )
        : 0),
    0
  );

  // Expense records from the expense API,
  // falling back to expenses embedded in the journey legs.
  const expenseEntries =
    Array.isArray(expenses) && expenses.length > 0
      ? expenses
      : legs.flatMap((leg) =>
          Array.isArray(leg.tripExpense) ? leg.tripExpense : []
        );

  const getExpenseAmount = (expense) =>
    toAmount(
      expense.amount ??
        expense.totalAmount ??
        expense.expenseAmount ??
        expense.cost
    );

  // Categorize expenses
  const categorizedExpenses = expenseEntries.reduce(
    (totals, expense) => {
      const type = String(expense.expenseType || "")
        .trim()
        .toLowerCase();

      const amount = getExpenseAmount(expense);

      if (type.includes("unloading")) {
        totals.unloading += amount;
      } else if (type.includes("loading")) {
        totals.loading += amount;
      } else if (
        type === "pc" ||
        type.includes("pc charge") ||
        type.includes("pc expense")
      ) {
        totals.pc += amount;
      } else if (
        type.includes("fuel") ||
        type.includes("weighbridge")
      ) {
        // Fuel and weighbridge costs are calculated separately.
        // Do not count these records again as other expenses.
      } else {
        totals.other += amount;
      }

      return totals;
    },
    {
      loading: 0,
      unloading: 0,
      pc: 0,
      other: 0,
    }
  );

  const totalLoadingCost = categorizedExpenses.loading;

  const totalUnloadingCost = categorizedExpenses.unloading;

  const totalPCCost = categorizedExpenses.pc;

  const totalOtherExpenses = categorizedExpenses.other;

  // Fuel cost from fuel entries
  const totalFuelCost =
    Array.isArray(fuelEntries) && fuelEntries.length > 0
      ? fuelEntries.reduce(
          (sum, fuel) =>
            sum +
            toAmount(
              fuel.amount ??
                fuel.totalAmount ??
                fuel.fuelCost ??
                fuel.cost
            ),
          0
        )
      : toAmount(tripDetail?.totalFuelCost);

  // Total fuel quantity
  const totalFuelQuantity = Array.isArray(fuelEntries)
    ? fuelEntries.reduce(
        (sum, fuel) => sum + toAmount(fuel.quantity),
        0
      )
    : toAmount(tripDetail?.totalFuelQuantity);

  // Weighbridge fees across all legs
  const totalWeighbridgeFee = legs.reduce(
    (sum, leg) =>
      sum + toAmount(leg.weighbridge?.weighbridgeFee),
    0
  );

  // Total expense includes ONLY:
  // Loading + Unloading + Fuel + PC + Weighbridge
  //
  // Excludes:
  // Estimated freight, driver salary, driver advances,
  // and other trip expenses.
  const totalExpenses =
    totalLoadingCost +
    totalUnloadingCost +
    // totalFuelCost +
    totalPCCost +
    totalWeighbridgeFee;

  // ==========================================
  // JOURNEY ROUTE
  // ==========================================
  const firstLeg = legs[0];
  const lastLeg = legs[legs.length - 1];

  return (
    <div>
      {/* ==========================================
          TOP BAR
      ========================================== */}
      <div className="trip-overview-topbar">
        <button className="trip-overview-back" onClick={onBack}>
          ← Back to trips
        </button>
      </div>

      {/* ==========================================
          TRIP HEADER
      ========================================== */}
      <div className="trip-overview-header">
        <div>
          <div className="trip-overview-tripno">
            {tripDetail?.tripNo || "—"}
          </div>

          <div className="trip-overview-lrno">
            {tripDetail?.fleetSource || "—"} &nbsp;·&nbsp; Leg{" "}
            {tripDetail?.currentLeg || 1} of {legs.length}
          </div>
        </div>

        <span className="trip-overview-status-pill">
          {tripDetail?.tripStatus || "—"}
        </span>
      </div>

      {/* ==========================================
          ROUTE
      ========================================== */}
      <div className="trip-overview-route">
        <div className="trip-overview-route-point">
          <div className="trip-overview-route-city">
            {titleCase(firstLeg?.from)}
          </div>
        </div>

        <div className="trip-overview-route-line">
          <span className="trip-overview-route-badge">
            {tripDetail?.journeyType || "One Way"} · {legs.length}{" "}
            {legs.length === 1 ? "Leg" : "Legs"}
          </span>
        </div>

        <div className="trip-overview-route-point end">
          <div className="trip-overview-route-city">
            {titleCase(lastLeg?.to)}
          </div>
        </div>
      </div>

      {/* ==========================================
          DOCUMENT VALIDITY TRACKER
      ========================================== */}
      <div className="trip-overview-card" style={{ marginBottom: 14 }}>
        <div className="trip-overview-radar-title">
          Document validity tracker
        </div>

        <div className="trip-overview-radar">
          {complianceItems.map((item) => {
            const style = URGENCY_STYLE[item.level];

            return (
              <div
                key={item.label}
                className="trip-overview-chip"
                style={{ background: style.bg }}
                title={`${item.label}: ${fmtDate(item.date)}`}
              >
                <div
                  className="trip-overview-chip-label"
                  style={{ color: style.fg }}
                >
                  <span
                    className="trip-overview-chip-dot"
                    style={{ background: style.dot }}
                  />

                  {item.label}
                </div>

                <div
                  className="trip-overview-chip-days"
                  style={{ color: style.fg }}
                >
                  {item.days === null
                    ? "no date on file"
                    : item.days < 0
                      ? `expired ${Math.abs(item.days)}d ago`
                      : item.days === 0
                        ? "expires today"
                        : `${item.days}d remaining`}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* ==========================================
          VEHICLE AND FINANCIAL SUMMARY
      ========================================== */}
      <div className="trip-overview-grid">
        {/* VEHICLE DETAILS */}
        <div className="trip-overview-card">
          <div className="trip-overview-card-title">Vehicle</div>

          <div className="trip-overview-row">
            <span className="k">Reg. no.</span>
            <span className="v">{vehicle.regNo || "—"}</span>
          </div>

          <div className="trip-overview-row">
            <span className="k">Make / model</span>
            <span className="v">
              {vehicle.make} {vehicle.model}
            </span>
          </div>

          <div className="trip-overview-row">
            <span className="k">Type / axle</span>
            <span className="v">
              {vehicle.type} · {vehicle.axle}
            </span>
          </div>

          <div className="trip-overview-row">
            <span className="k">GVW</span>
            <span className="v">{vehicle.gvw} T</span>
          </div>

          <div className="trip-overview-row">
            <span className="k">Status</span>
            <span className="v">{vehicle.status}</span>
          </div>

          <div className="trip-overview-row">
            <span className="k">Health</span>
            <span className="v">{vehicle.healthStatus}</span>
          </div>

          {/* DRIVER DETAILS */}
          <div
            className="trip-overview-card-title"
            style={{ marginTop: 16 }}
          >
            Drivers ({uniqueDrivers.length})
          </div>

          {uniqueDrivers.length > 0 ? (
            uniqueDrivers.map((driver) => (
              <div
                key={driver._id}
                className="trip-overview-driver-block"
              >
                <div className="trip-overview-row">
                  <span className="k">Name</span>
                  <span className="v">{driver.name || "—"}</span>
                </div>

                <div className="trip-overview-row">
                  <span className="k">Driver ID</span>
                  <span className="v">{driver.driverId || "—"}</span>
                </div>

                <div className="trip-overview-row">
                  <span className="k">Mobile</span>
                  <span className="v">{driver.mobile || "—"}</span>
                </div>

                <div className="trip-overview-row">
                  <span className="k">DL no. / class</span>
                  <span className="v">
                    {driver.dlNo} · {driver.dlClass}
                  </span>
                </div>

                <div className="trip-overview-row">
                  <span className="k">Availability</span>
                  <span className="v">
                    {driver.availableStatus}
                  </span>
                </div>
              </div>
            ))
          ) : (
            <div className="trip-overview-doc-empty">
              No driver assigned yet.
            </div>
          )}
        </div>

        {/* FINANCIAL SUMMARY */}
        <div className="trip-overview-card">
          <div className="trip-overview-card-title">
            Financial Summary
          </div>

          <div className="trip-overview-row">
            <span className="k">Estimated freight</span>
            <span className="v">{fmtCurrency(totalFreight)}</span>
          </div>

          <div className="trip-overview-row">
            <span className="k">Driver salary</span>
            <span className="v">{fmtCurrency(totalDriverSalary)}</span>
          </div>

          <div className="trip-overview-row">
            <span className="k">Driver advances</span>
            <span className="v">{fmtCurrency(totalDriverAdvance)}</span>
          </div>

          <div className="trip-overview-row">
            <span className="k">Loading cost</span>
            <span className="v">{fmtCurrency(totalLoadingCost)}</span>
          </div>

          <div className="trip-overview-row">
            <span className="k">Unloading cost</span>
            <span className="v">{fmtCurrency(totalUnloadingCost)}</span>
          </div>

          <div className="trip-overview-row">
            <span className="k">PC cost</span>
            <span className="v">{fmtCurrency(totalPCCost)}</span>
          </div>

          <div className="trip-overview-row">
            <span className="k">Fuel cost</span>
            <span className="v">{fmtCurrency(totalFuelCost)}</span>
          </div>

          <div className="trip-overview-row">
            <span className="k">Fuel quantity</span>
            <span className="v">
              {totalFuelQuantity.toLocaleString("en-IN")} L
            </span>
          </div>

          <div className="trip-overview-row">
            <span className="k">Other trip expenses</span>
            <span className="v">
              {fmtCurrency(totalOtherExpenses)}
            </span>
          </div>

          <div className="trip-overview-row">
            <span className="k">Weighbridge fees</span>
            <span className="v">
              {fmtCurrency(totalWeighbridgeFee)}
            </span>
          </div>

          {/* TOTAL EXPENSE */}
          <div className="trip-overview-row trip-overview-total-row">
            <span className="k">Total expense</span>
            <span className="v">{fmtCurrency(totalExpenses)}</span>
          </div>
        </div>
      </div>

      {/* ==========================================
          JOURNEY LEGS
      ========================================== */}
      <div className="trip-overview-card mt-3">
        <div className="trip-overview-card-title">Journey Legs</div>

        {legs.length > 0 ? (
          legs.map((leg) => (
            <div
              key={leg._id}
              className="trip-overview-leg-block"
            >
              <div className="trip-overview-leg-head">
                <span className="trip-overview-leg-route">
                  Leg {leg.legNo}: {titleCase(leg.from)} →{" "}
                  {titleCase(leg.to)}
                </span>

                <span className="trip-overview-leg-status">
                  {leg.legStatus}
                </span>
              </div>

              <div className="trip-overview-row">
                <span className="k">Commodity</span>
                <span className="v">
                  {leg.commodity || "—"} ({leg.weight} {leg.uom})
                </span>
              </div>

              <div className="trip-overview-row">
                <span className="k">Load / Payment</span>
                <span className="v">
                  {leg.loadType} · {leg.paymentType}
                </span>
              </div>

              <div className="trip-overview-row">
                <span className="k">Rate / Est. Amount</span>
                <span className="v">
                  ₹{leg.amountPerTon}/{leg.uom} ·{" "}
                  {fmtCurrency(leg.estimatedFreightAmount)}
                </span>
              </div>

              <div className="trip-overview-row">
                <span className="k">Driver</span>
                <span className="v">
                  {leg.driver1?.name || "—"}
                </span>
              </div>

              <div className="trip-overview-row">
                <span className="k">Driver salary / advance</span>
                <span className="v">
                  {fmtCurrency(leg.driverSalary)} ·{" "}
                  {fmtCurrency(
                    (Array.isArray(leg.driverAdvance)
                      ? leg.driverAdvance
                      : []
                    ).reduce(
                      (sum, advance) =>
                        sum + (Number(advance.amount) || 0),
                      0
                    )
                  )}
                </span>
              </div>
            </div>
          ))
        ) : (
          <div className="trip-overview-doc-empty">
            No journey legs on this trip.
          </div>
        )}
      </div>

      {/* ==========================================
          TRIP DOCUMENTS
      ========================================== */}
      <div className="trip-overview-card mt-3">
        <div className="trip-overview-card-title">Trip documents</div>

        {documents.length > 0 ? (
          <div className="trip-overview-docs">
            {documents.map((doc) => (
              <div className="trip-overview-doc" key={doc._id}>
                <span className="trip-overview-doc-type">
                  {docTypeLabel(doc.documentType)}
                </span>

                <a
                  className="trip-overview-doc-link"
                  href={doc.fileUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  View
                </a>
              </div>
            ))}
          </div>
        ) : (
          <div className="trip-overview-doc-empty">
            No documents uploaded for this trip yet.
          </div>
        )}
      </div>

      {/* ==========================================
          TRIP EXPENSES
      ========================================== */}
      <div className="trip-overview-card mt-3">
        <div className="trip-overview-card-title">Trip Expenses</div>

        {expenses.length > 0 ? (
          <div className="trip-overview-docs">
            {expenses.map((expense) => (
              <div className="trip-overview-doc" key={expense._id}>
                <span className="trip-overview-doc-type">
                  {expense.expenseType}
                </span>

                <a
                  className="trip-overview-doc-link"
                  href={expense.billUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  View
                </a>
              </div>
            ))}
          </div>
        ) : (
          <div className="trip-overview-doc-empty">
            No Trip Expenses uploaded for this trip yet.
          </div>
        )}
      </div>

      {/* ==========================================
          FUEL ENTRIES
      ========================================== */}
      <div className="trip-overview-card mt-3">
        <div className="trip-overview-card-title">Fuel Entries</div>

        {fuelEntries.length > 0 ? (
          <div className="trip-overview-docs">
            {fuelEntries.map((fuel) => (
              <div className="trip-overview-doc" key={fuel._id}>
                <span className="trip-overview-doc-type">
                  {fuel.fuelType} ({fuel.quantity}L)
                </span>

                <a
                  className="trip-overview-doc-link"
                  href={fuel.billUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  View
                </a>
              </div>
            ))}
          </div>
        ) : (
          <div className="trip-overview-doc-empty">
            No Fuel Entries uploaded for this trip yet.
          </div>
        )}
      </div>

      {/* ==========================================
          WEIGH BRIDGE BILLS
      ========================================== */}
      <div className="trip-overview-card mt-3">
        <div className="trip-overview-card-title">
          Weigh Bridge Bills
        </div>

        {weighBridge?.length > 0 ? (
          <div className="trip-overview-docs">
            {weighBridge.map((wb, index) => (
              <div
                className="trip-overview-doc"
                key={`${wb.tripId || "trip"}-${wb.legNo || index}`}
              >
                <span className="trip-overview-doc-type">
                  {wb.legNo ? `Leg ${wb.legNo} · ` : ""}
                  Weight {wb.grossWeight ?? "—"} {wb.uom || "Kg"}
                  {wb.ticketNumber
                    ? ` · Ticket ${wb.ticketNumber}`
                    : ""}
                  {wb.weighbridgeFee != null
                    ? ` · Fee ₹${wb.weighbridgeFee}`
                    : ""}
                </span>

                {wb.receiptUrl ? (
                  <a
                    className="trip-overview-doc-link"
                    href={wb.receiptUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    View
                  </a>
                ) : (
                  <span className="trip-overview-doc-empty">
                    No receipt available
                  </span>
                )}
              </div>
            ))}
          </div>
        ) : (
          <div className="trip-overview-doc-empty">
            No Weigh Bridge uploaded for this trip yet.
          </div>
        )}
      </div>
    </div>
  );
};

export default TripOverViewPage;
