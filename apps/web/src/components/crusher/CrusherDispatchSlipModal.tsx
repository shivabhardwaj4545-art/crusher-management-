"use client";

import React, { useEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api";
import {
  CrusherSlipPrintShell,
  useSlipPaperFormat,
} from "./CrusherSlipPrintShell";

export interface DispatchSlipData {
  serialNo?: string | null;
  dispatchNumber: string;
  challanNumber: string;
  supplyChallanNo?: string | null;
  dispatchDate: string;
  dispatchTime?: string | null;
  fromLocation?: string | null;
  vehicleNumber: string;
  transitDocNo?: string | null;
  transportCharges?: string | number;
  royaltyCharges?: string | number;
  driverName?: string | null;
  dispatchOperatorName?: string | null;
  customer: { name: string };
  paymentSummary?: {
    paymentNumber?: string;
    paymentMethod?: string;
    amountReceived?: string | number;
    balanceRemaining?: string | number;
  };
  items: Array<{
    dispatchedQty: string;
    unitCode: string;
    approvedRate: string;
    taxPercent?: string;
    taxAmount?: string;
    totalLineAmount: string;
    material: { name: string; code: string };
  }>;
}

function formatReceiptDate(dateStr: string, timeStr?: string | null): string {
  const isoDay = dateStr.slice(0, 10);
  const parts = isoDay.split("-");
  const ddmmyyyy =
    parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : isoDay;
  if (!timeStr) return ddmmyyyy;
  const [hhStr, mmStr] = timeStr.split(":");
  const hh = Number(hhStr);
  if (!Number.isFinite(hh) || !mmStr) return `${ddmmyyyy} ${timeStr}`;
  const suffix = hh >= 12 ? "PM" : "AM";
  const h12 = hh % 12 === 0 ? 12 : hh % 12;
  return `${ddmmyyyy} ${h12}:${mmStr.slice(0, 2)} ${suffix}`;
}

export function CrusherDispatchSlipModal({
  slip,
  firmName,
  firmAddress,
  firmPhones,
  autoPrint = false,
  onClose,
}: {
  slip: DispatchSlipData;
  firmName?: string;
  firmAddress?: string;
  firmPhones?: string;
  autoPrint?: boolean;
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

  const printedRef = useRef(false);
  useEffect(() => {
    if (!autoPrint || printedRef.current || firmQ.isLoading) return;
    printedRef.current = true;
    const timer = setTimeout(() => {
      window.print();
    }, 150);
    return () => clearTimeout(timer);
  }, [autoPrint, firmQ.isLoading]);

  const resolvedName = firmName ?? firmQ.data?.firmName ?? "JADUMONI STONE CRUSHER";
  const resolvedAddr =
    firmAddress ?? firmQ.data?.address ?? "DIPA, DIST.- LOWER SIANG (A.P.)";
  const resolvedPhones =
    firmPhones ?? firmQ.data?.contactPhones ?? "Mob.- 7002435921, 8822885116";

  const materialsSummary = slip.items.map((i) => i.material.name).join(", ");
  const qtySummary = slip.items
    .map((i) => `${Number(i.dispatchedQty)} ${i.unitCode}`)
    .join(" + ");
  const totalTax = slip.items.reduce((s, i) => s + Number(i.taxAmount ?? 0), 0);
  const gstPct = Number(
    slip.items.find((i) => Number(i.taxPercent ?? 0) > 0)?.taxPercent ?? 0
  );
  const itemsGrossTotal = slip.items.reduce(
    (s, i) => s + Number(i.totalLineAmount),
    0
  );
  const subtotalExclTax = Math.max(0, itemsGrossTotal - totalTax);
  const transportCharges = Number(slip.transportCharges ?? 0);
  const royaltyCharges = Number(slip.royaltyCharges ?? 0);
  const totalAmt = itemsGrossTotal + transportCharges + royaltyCharges;

  const hasPaySummary = Boolean(slip.paymentSummary);
  const paidAmt = hasPaySummary
    ? Number(slip.paymentSummary?.amountReceived ?? 0)
    : null;
  const balanceDue = hasPaySummary
    ? Number(slip.paymentSummary?.balanceRemaining ?? 0)
    : null;
  const payModeLabel =
    slip.paymentSummary?.paymentMethod ||
    (paidAmt !== null && paidAmt <= 0 ? "CREDIT" : "—");

  return (
    <CrusherSlipPrintShell
      title="Printable Sales / Dispatch Receipt"
      format={format}
      onFormatChange={setFormat}
      onClose={onClose}
    >
      {format === "80mm" ? (
        <div className="crusher-slip-sheet-80mm w-[72mm] rounded border border-slate-200 bg-white px-3.5 py-4 font-sans text-[12px] leading-snug text-neutral-900 shadow-inner">
          {/* Firm Header */}
          <div className="text-center">
            <div className="text-[16px] font-bold tracking-tight text-black uppercase">
              {resolvedName}
            </div>
            <div className="mt-0.5 text-[11px] text-neutral-600 print:text-black">
              {resolvedAddr}
            </div>
            <div className="text-[11px] text-neutral-600 print:text-black">
              {resolvedPhones}
            </div>
          </div>

          <div className="my-2.5 border-t border-neutral-400 print:border-black/70" />

          {/* Receipt Title & Meta */}
          <div className="text-center text-[13px] font-semibold tracking-wide text-black uppercase">
            SALES RECEIPT
          </div>
          <div className="mt-2 space-y-0.5 text-[11px] text-neutral-800 print:text-black">
            <div>
              Slip No: <span className="font-medium text-black">{slip.serialNo || slip.dispatchNumber}</span>
            </div>
            <div>
              Date: {formatReceiptDate(slip.dispatchDate, slip.dispatchTime)}
            </div>
            <div>Customer: {slip.customer.name}</div>
            <div>
              Vehicle No:{" "}
              <span className="font-medium uppercase">{slip.vehicleNumber}</span>
            </div>
            {(slip.supplyChallanNo || slip.challanNumber) && (
              <div>Challan No: {slip.supplyChallanNo || slip.challanNumber}</div>
            )}
            {slip.transitDocNo && <div>T.P. No: {slip.transitDocNo}</div>}
          </div>

          <div className="my-2.5 border-t border-neutral-400 print:border-black/70" />

          {/* Items Table */}
          <div className="grid grid-cols-12 pb-1.5 text-[11px] font-bold text-black">
            <span className="col-span-6">Item</span>
            <span className="col-span-2 text-right">Qty</span>
            <span className="col-span-4 text-right">Amount</span>
          </div>
          <div className="space-y-1 text-[11px] text-neutral-900 print:text-black">
            {slip.items.map((item, idx) => (
              <div
                key={`${item.material.code}-${idx}`}
                className="grid grid-cols-12 items-start gap-1"
              >
                <span className="col-span-6 break-words">
                  {item.material.name}
                </span>
                <span className="col-span-2 text-right tabular-nums">
                  {Number(item.dispatchedQty)}
                </span>
                <span className="col-span-4 text-right tabular-nums">
                  {Number(item.totalLineAmount).toLocaleString("en-IN", {
                    minimumFractionDigits: 2,
                  })}
                </span>
              </div>
            ))}
          </div>

          <div className="my-2.5 border-t border-neutral-300 print:border-black/50" />

          {/* Subtotal / GST / Charges */}
          <div className="space-y-1 text-[11px] text-neutral-900 print:text-black">
            <div className="flex justify-between">
              <span>Subtotal</span>
              <span className="tabular-nums">
                {subtotalExclTax.toLocaleString("en-IN", {
                  minimumFractionDigits: 2,
                })}
              </span>
            </div>
            {totalTax > 0 && (
              <div className="flex justify-between">
                <span>GST ({gstPct}%)</span>
                <span className="tabular-nums">
                  {totalTax.toLocaleString("en-IN", {
                    minimumFractionDigits: 2,
                  })}
                </span>
              </div>
            )}
            {transportCharges > 0 && (
              <div className="flex justify-between">
                <span>Transport Charges</span>
                <span className="tabular-nums">
                  {transportCharges.toLocaleString("en-IN", {
                    minimumFractionDigits: 2,
                  })}
                </span>
              </div>
            )}
            {royaltyCharges > 0 && (
              <div className="flex justify-between">
                <span>Royalty Charges</span>
                <span className="tabular-nums">
                  {royaltyCharges.toLocaleString("en-IN", {
                    minimumFractionDigits: 2,
                  })}
                </span>
              </div>
            )}
          </div>

          <div className="my-2.5 border-t border-neutral-400 print:border-black/70" />

          {/* Total + Payment Breakdown */}
          <div className="flex items-baseline justify-between text-[15px] font-bold text-black">
            <span>TOTAL</span>
            <span className="tabular-nums">
              ₹
              {totalAmt.toLocaleString("en-IN", {
                minimumFractionDigits: 2,
              })}
            </span>
          </div>

          {hasPaySummary && (
            <div className="mt-2 space-y-1 text-[11px] text-neutral-800 print:text-black">
              <div className="flex justify-between">
                <span>Payment Mode</span>
                <span className="font-medium uppercase">{payModeLabel}</span>
              </div>
              <div className="flex justify-between">
                <span>Paid Amount</span>
                <span className="tabular-nums">
                  {(paidAmt ?? 0).toLocaleString("en-IN", {
                    minimumFractionDigits: 2,
                  })}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Balance Due</span>
                <span className="tabular-nums">
                  {(balanceDue ?? 0).toLocaleString("en-IN", {
                    minimumFractionDigits: 2,
                  })}
                </span>
              </div>
            </div>
          )}

          {(slip.driverName || slip.dispatchOperatorName) && (
            <div className="mt-2.5 flex justify-between text-[10px] text-neutral-600 print:text-black">
              <span>Driver: {slip.driverName || "—"}</span>
              <span>Issued: {slip.dispatchOperatorName || "—"}</span>
            </div>
          )}

          <div className="my-2.5 border-t border-neutral-400 print:border-black/70" />

          {/* Footer */}
          <div className="text-center">
            <div className="text-[13px] font-semibold text-black">
              Thank you for your business!
            </div>
            <div className="mt-0.5 text-[11px] text-neutral-700 print:text-black">
              Please visit again
            </div>
            <div className="mt-1 text-[10px] text-neutral-600 print:text-black">
              *** Computer Generated Receipt ***
            </div>
          </div>
        </div>
      ) : (
        /* Standard A4/Card Paper Slip Layout */
        <div className="w-full rounded-lg border-2 border-[#0F7097] bg-rose-50/70 p-4 font-serif text-indigo-950 shadow-inner">
          <div className="flex items-center justify-center gap-3 border-b border-indigo-900/30 pb-2 text-center">
            <img
              src="/jb-logo.jpg"
              alt="JB Logo"
              className="h-11 w-11 rounded-full border border-[#F58E26] bg-white object-contain p-0.5"
            />
            <div>
              <div className="text-lg font-extrabold tracking-wide uppercase">
                {resolvedName}
              </div>
              <div className="text-xs font-bold tracking-wider uppercase">
                {resolvedAddr}
              </div>
              <div className="mt-0.5 text-xs font-semibold">{resolvedPhones}</div>
            </div>
          </div>

          <div className="mt-2.5 flex items-center justify-between text-xs">
            <div>
              Sl. No:{" "}
              <span className="ml-1 font-mono text-base font-extrabold text-red-700">
                {slip.serialNo || slip.dispatchNumber}
              </span>
            </div>
            <div className="font-mono text-[11px] text-indigo-900/75">
              {slip.dispatchNumber}
            </div>
          </div>

          <div className="mt-3 space-y-2.5 text-xs">
            <div className="flex justify-between gap-4 border-b border-dotted border-indigo-900/50 pb-1">
              <span>
                Time:{" "}
                <strong className="ml-1 font-sans">
                  {slip.dispatchTime || "—"}
                </strong>
              </span>
              <span>
                Date:{" "}
                <strong className="ml-1 font-sans">
                  {slip.dispatchDate.slice(0, 10)}
                </strong>
              </span>
            </div>

            <div className="border-b border-dotted border-indigo-900/50 pb-1">
              From:{" "}
              <strong className="ml-1 font-sans">
                {slip.fromLocation || "Dipa Crusher Plant"}
              </strong>
            </div>

            <div className="border-b border-dotted border-indigo-900/50 pb-1">
              A/C: <strong className="ml-1 font-sans">{slip.customer.name}</strong>
            </div>

            <div className="border-b border-dotted border-indigo-900/50 pb-1">
              Vehicle No:{" "}
              <strong className="ml-1 font-sans uppercase">
                {slip.vehicleNumber}
              </strong>
            </div>

            <div className="border-b border-dotted border-indigo-900/50 pb-1">
              Supply Challan No.:{" "}
              <strong className="ml-1 font-sans">
                {slip.supplyChallanNo || slip.challanNumber}
              </strong>
            </div>

            <div className="border-b border-dotted border-indigo-900/50 pb-1">
              T.P. No.:{" "}
              <strong className="ml-1 font-sans">
                {slip.transitDocNo || "—"}
              </strong>
            </div>

            <div className="border-b border-dotted border-indigo-900/50 pb-1">
              Materials: <strong className="ml-1 font-sans">{materialsSummary}</strong>
            </div>

            <div className="border-b border-dotted border-indigo-900/50 pb-1">
              Quantity: <strong className="ml-1 font-sans">{qtySummary}</strong>
            </div>

            <div className="border-b border-dotted border-indigo-900/50 pb-1">
              Amount:{" "}
              <strong className="ml-1 font-sans text-sm">
                ₹{totalAmt.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
              </strong>
              {totalTax > 0 && (
                <span className="ml-2 font-sans text-[11px] font-semibold text-[#0F7097]">
                  (incl. GST {gstPct}%: ₹
                  {totalTax.toLocaleString("en-IN", { minimumFractionDigits: 2 })})
                </span>
              )}
            </div>
          </div>

          <div className="mt-8 flex items-end justify-between text-xs font-bold italic">
            <div className="text-center">
              <div className="mb-1 text-[10px] font-normal not-italic text-indigo-900/70">
                {slip.driverName || ""}
              </div>
              <div className="border-t border-indigo-900/60 px-2 pt-1">
                Sign of Driver
              </div>
            </div>
            <div className="text-center">
              <div className="mb-1 text-[10px] font-normal not-italic text-indigo-900/70">
                {slip.dispatchOperatorName || ""}
              </div>
              <div className="border-t border-indigo-900/60 px-2 pt-1">
                Sign of Issuing
              </div>
            </div>
          </div>
        </div>
      )}
    </CrusherSlipPrintShell>
  );
}
