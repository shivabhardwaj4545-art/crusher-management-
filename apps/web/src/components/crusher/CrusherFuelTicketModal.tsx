"use client";

import React from "react";
import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api";
import { CrusherLogo } from "@/components/CrusherLogo";
import {
  CrusherSlipPrintShell,
  useSlipPaperFormat,
} from "./CrusherSlipPrintShell";

export interface FuelTicketIssueData {
  id: string;
  issueNumber: string;
  targetType: "VEHICLE" | "MACHINERY" | string;
  issuedAt: string;
  quantityLitres: string;
  estimatedCost: string;
  abnormalFlag: boolean;
  operatorOrDriver: string | null;
  odometerReading: string | null;
  hourMeterReading: string | null;
  remarks: string | null;
  tank: { code: string; name: string; fuelType?: string };
  vehicle: {
    id?: string;
    registrationNo: string;
    model?: string;
    vehicleCategory?: string;
    currentOdometer?: string;
  } | null;
  machinery: {
    id?: string;
    code: string;
    name: string;
    category?: string;
  } | null;
}

export interface FuelTicketMetrics {
  lastOdometer: number | null;
  currentOdometer: number | null;
  distanceKm: number | null;
  avgKmPerL: number | null;
}

export interface ActiveFuelTicket {
  issue: FuelTicketIssueData;
  metrics?: FuelTicketMetrics;
  tankBalanceBefore?: string;
  tankBalanceAfter?: string;
}

function formatFuelType(fuelType?: string | null): string {
  return String(fuelType || "HSD_DIESEL").toUpperCase().includes("PETROL")
    ? "Petrol"
    : "Diesel";
}

function formatFuelReceiptDate(isoStr: string): string {
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return isoStr;
  const pad = (n: number) => String(n).padStart(2, "0");
  const datePart = `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
  const h = d.getHours();
  const m = pad(d.getMinutes());
  const suffix = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${datePart} ${h12}:${m} ${suffix}`;
}

export function CrusherFuelTicketModal({
  ticket,
  issuerName,
  onClose,
}: {
  ticket: ActiveFuelTicket;
  issuerName: string;
  onClose: () => void;
}) {
  const [format, setFormat] = useSlipPaperFormat();

  const firmQ = useQuery({
    queryKey: ["crusher-firm-header"],
    queryFn: () =>
      apiFetch<{
        firmName: string;
        address: string;
        contactPhones: string;
      }>("/api/v1/crusher/admin/firm-header"),
  });

  const resolvedFirmName = firmQ.data?.firmName ?? "JADUMONI STONE CRUSHER";
  const resolvedFirmAddr =
    firmQ.data?.address ?? "DIPA, DIST.- LOWER SIANG (A.P.)";
  const resolvedFirmPhones =
    firmQ.data?.contactPhones ?? "Mob.- 7002435921, 8822885116";

  const { issue, metrics, tankBalanceBefore, tankBalanceAfter } = ticket;
  const fuelLabel = formatFuelType(issue.tank.fuelType);
  const targetPrimary =
    issue.vehicle?.registrationNo ?? issue.machinery?.code ?? issue.targetType;
  const targetSub = issue.vehicle
    ? [issue.vehicle.vehicleCategory, issue.vehicle.model]
        .filter(Boolean)
        .join(" · ")
    : issue.machinery?.name ?? "";

  return (
    <CrusherSlipPrintShell
      title="Printable Fuel Issue Ticket"
      format={format}
      onFormatChange={setFormat}
      onClose={onClose}
    >
      {format === "80mm" ? (
        <div className="crusher-slip-sheet-80mm w-[72mm] rounded border border-slate-200 bg-white px-3.5 py-4 font-sans text-[12px] leading-snug text-neutral-900 shadow-inner">
          {/* Firm Header */}
          <div className="text-center">
            <div className="text-[16px] font-bold tracking-tight text-black uppercase">
              {resolvedFirmName}
            </div>
            <div className="mt-0.5 text-[11px] text-neutral-600 print:text-black">
              {resolvedFirmAddr}
            </div>
            <div className="text-[11px] text-neutral-600 print:text-black">
              {resolvedFirmPhones}
            </div>
          </div>

          <div className="my-2.5 border-t border-neutral-400 print:border-black/70" />

          {/* Receipt Title & Meta */}
          <div className="text-center text-[13px] font-semibold tracking-wide text-black uppercase">
            FUEL ISSUE RECEIPT
          </div>
          <div className="mt-2 space-y-0.5 text-[11px] text-neutral-800 print:text-black">
            <div>
              Ticket No: <span className="font-medium text-black">{issue.issueNumber}</span>
            </div>
            <div>Date: {formatFuelReceiptDate(issue.issuedAt)}</div>
            <div>
              {issue.targetType === "VEHICLE" ? "Vehicle No:" : "Machinery:"}{" "}
              <span className="font-medium uppercase">{targetPrimary}</span>
              {targetSub ? ` (${targetSub})` : ""}
            </div>
            <div>Driver: {issue.operatorOrDriver || "—"}</div>
          </div>

          <div className="my-2.5 border-t border-neutral-400 print:border-black/70" />

          {/* Fuel & Meter Table */}
          <div className="flex justify-between pb-1.5 text-[11px] font-bold text-black">
            <span>Particulars</span>
            <span>Reading / Qty</span>
          </div>
          <div className="space-y-1 text-[11px] text-neutral-900 print:text-black">
            <div className="flex justify-between gap-2">
              <span>
                {fuelLabel} ({issue.tank.code})
              </span>
              <span className="font-medium tabular-nums">
                {Number(issue.quantityLitres).toLocaleString("en-IN")} L
              </span>
            </div>
            {issue.targetType === "VEHICLE" && (
              <>
                <div className="flex justify-between gap-2">
                  <span>Last Odometer</span>
                  <span className="tabular-nums">
                    {metrics?.lastOdometer !== null &&
                    metrics?.lastOdometer !== undefined
                      ? `${metrics.lastOdometer.toLocaleString("en-IN")} km`
                      : "—"}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span>Current Odometer</span>
                  <span className="tabular-nums">
                    {issue.odometerReading
                      ? `${Number(issue.odometerReading).toLocaleString("en-IN")} km`
                      : "—"}
                  </span>
                </div>
                {metrics?.distanceKm !== null &&
                  metrics?.distanceKm !== undefined && (
                    <div className="flex justify-between gap-2">
                      <span>Distance Covered</span>
                      <span className="tabular-nums">+{metrics.distanceKm} km</span>
                    </div>
                  )}
              </>
            )}
          </div>

          <div className="my-2.5 border-t border-neutral-300 print:border-black/50" />

          {/* Tank Balance & Remarks */}
          <div className="space-y-1 text-[11px] text-neutral-900 print:text-black">
            {tankBalanceBefore !== undefined &&
              tankBalanceAfter !== undefined && (
                <>
                  <div className="flex justify-between">
                    <span>Tank Opening</span>
                    <span className="tabular-nums">{tankBalanceBefore} L</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Tank Closing</span>
                    <span className="tabular-nums">{tankBalanceAfter} L</span>
                  </div>
                </>
              )}
            {issue.remarks && (
              <div className="text-[10px] text-neutral-700 print:text-black">
                Note: {issue.remarks}
              </div>
            )}
          </div>

          <div className="my-2.5 border-t border-neutral-400 print:border-black/70" />

          {/* Prominent Total Fuel Issued + Average */}
          <div className="flex items-baseline justify-between text-[15px] font-bold text-black">
            <span>ISSUED</span>
            <span className="tabular-nums">
              {Number(issue.quantityLitres).toLocaleString("en-IN")} Litres
            </span>
          </div>
          <div className="mt-2 space-y-1 text-[11px] text-neutral-800 print:text-black">
            {issue.targetType === "VEHICLE" && (
              <div className="flex justify-between">
                <span>Calculated Average</span>
                <span className="font-semibold tabular-nums">
                  {metrics?.avgKmPerL !== null &&
                  metrics?.avgKmPerL !== undefined
                    ? `${metrics.avgKmPerL.toFixed(2)} km/L`
                    : "—"}
                </span>
              </div>
            )}
            <div className="flex justify-between">
              <span>Issued By</span>
              <span>{issuerName}</span>
            </div>
            <div className="flex justify-between">
              <span>Receiver / Driver</span>
              <span>{issue.operatorOrDriver || "—"}</span>
            </div>
          </div>

          <div className="my-2.5 border-t border-neutral-400 print:border-black/70" />

          {/* Footer */}
          <div className="text-center">
            <div className="text-[13px] font-semibold text-black">
              Drive Safe!
            </div>
            <div className="mt-0.5 text-[11px] text-neutral-700 print:text-black">
              {resolvedFirmName}
            </div>
            <div className="mt-1 text-[10px] text-neutral-600 print:text-black">
              *** Computer Generated Fuel Ticket ***
            </div>
          </div>
        </div>
      ) : (
        /* Standard Fuel Ticket Card Layout */
        <div className="w-full rounded-xl border-2 border-[#09435B] bg-white p-5">
          <div className="flex items-center justify-between border-b border-slate-200 pb-4">
            <div className="flex items-center gap-3">
              <CrusherLogo className="h-10 w-10" />
              <div>
                <h2 className="text-base font-extrabold text-[#09435B]">
                  {resolvedFirmName} · Fuel Issue Ticket
                </h2>
                <p className="text-xs text-slate-500">
                  Diesel &amp; Petrol Issue Voucher · JB Electronics ERP
                </p>
              </div>
            </div>
            <div className="text-right font-mono">
              <div className="text-[10px] font-bold uppercase text-slate-400">
                Ticket No.
              </div>
              <div className="text-sm font-extrabold text-[#B8590B]">
                {issue.issueNumber}
              </div>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-3 text-xs">
            <div className="rounded-lg bg-slate-50 p-2.5">
              <div className="text-[10px] font-semibold uppercase text-slate-500">
                Date &amp; Time
              </div>
              <div className="mt-0.5 font-mono font-bold text-slate-900">
                {new Date(issue.issuedAt).toLocaleString("en-IN")}
              </div>
            </div>
            <div className="rounded-lg bg-slate-50 p-2.5">
              <div className="text-[10px] font-semibold uppercase text-slate-500">
                Fuel &amp; Tank
              </div>
              <div className="mt-0.5 font-bold text-slate-900">
                {fuelLabel} · {issue.tank.code} ({issue.tank.name})
              </div>
            </div>
            <div className="rounded-lg bg-slate-50 p-2.5">
              <div className="text-[10px] font-semibold uppercase text-slate-500">
                {issue.targetType === "VEHICLE"
                  ? "Vehicle & Vehicle No."
                  : "Machinery"}
              </div>
              <div className="mt-0.5 font-mono font-bold text-[#094B66]">
                {targetPrimary}
              </div>
              {targetSub && (
                <div className="text-[11px] text-slate-600">{targetSub}</div>
              )}
            </div>
            <div className="rounded-lg bg-slate-50 p-2.5">
              <div className="text-[10px] font-semibold uppercase text-slate-500">
                Driver Name
              </div>
              <div className="mt-0.5 font-bold text-slate-900">
                {issue.operatorOrDriver || "—"}
              </div>
            </div>

            <div className="rounded-lg border border-[#F58E26]/40 bg-[#FFF8F1] p-3">
              <div className="text-[10px] font-semibold uppercase text-[#B8590B]">
                {fuelLabel} Issued
              </div>
              <div className="mt-0.5 font-mono text-xl font-extrabold text-[#B8590B]">
                {Number(issue.quantityLitres).toLocaleString("en-IN")} L
              </div>
            </div>

            <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-3">
              <div className="text-[10px] font-semibold uppercase text-emerald-800">
                Calculated Average
              </div>
              <div className="mt-0.5 font-mono text-xl font-extrabold text-emerald-700">
                {metrics?.avgKmPerL !== null && metrics?.avgKmPerL !== undefined
                  ? `${metrics.avgKmPerL.toFixed(2)} km/L`
                  : "—"}
              </div>
              {metrics?.distanceKm !== null &&
                metrics?.distanceKm !== undefined && (
                  <div className="font-mono text-[11px] text-emerald-700">
                    Distance: +{metrics.distanceKm} km
                  </div>
                )}
            </div>

            {issue.targetType === "VEHICLE" && (
              <>
                <div className="rounded-lg bg-slate-50 p-2.5">
                  <div className="text-[10px] font-semibold uppercase text-slate-500">
                    Last Odometer
                  </div>
                  <div className="mt-0.5 font-mono font-bold text-slate-800">
                    {metrics?.lastOdometer !== null &&
                    metrics?.lastOdometer !== undefined
                      ? `${metrics.lastOdometer.toLocaleString("en-IN")} km`
                      : "—"}
                  </div>
                </div>
                <div className="rounded-lg bg-slate-50 p-2.5">
                  <div className="text-[10px] font-semibold uppercase text-slate-500">
                    Current Odometer
                  </div>
                  <div className="mt-0.5 font-mono font-bold text-slate-900">
                    {issue.odometerReading
                      ? `${Number(issue.odometerReading).toLocaleString("en-IN")} km`
                      : "—"}
                  </div>
                </div>
              </>
            )}
          </div>

          {tankBalanceBefore !== undefined && tankBalanceAfter !== undefined && (
            <div className="mt-3 flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-xs">
              <span>
                Tank Before:{" "}
                <strong className="font-mono">{tankBalanceBefore} L</strong>
              </span>
              <span>
                Tank After:{" "}
                <strong className="font-mono text-emerald-700">
                  {tankBalanceAfter} L
                </strong>
              </span>
            </div>
          )}

          {issue.remarks && (
            <div className="mt-3 text-xs text-slate-600">
              <strong>Remarks:</strong> {issue.remarks}
            </div>
          )}

          <div className="mt-8 grid grid-cols-2 gap-6 border-t border-dashed border-slate-300 pt-4 text-center text-[11px] text-slate-600">
            <div>
              <div className="h-6" />
              <div className="border-t border-slate-400 pt-1 font-semibold">
                Driver / Receiver Sign
              </div>
            </div>
            <div>
              <div className="h-6" />
              <div className="border-t border-slate-400 pt-1 font-semibold">
                Issued By ({issuerName})
              </div>
            </div>
          </div>
        </div>
      )}
    </CrusherSlipPrintShell>
  );
}
