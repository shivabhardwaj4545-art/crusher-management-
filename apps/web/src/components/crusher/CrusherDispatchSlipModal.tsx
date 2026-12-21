"use client";

import React, { useEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { Printer, X } from "lucide-react";
import { apiFetch } from "@/lib/api";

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

  const materialsSummary = slip.items
    .map((i) => i.material.name)
    .join(", ");
  const qtySummary = slip.items
    .map((i) => `${Number(i.dispatchedQty)} ${i.unitCode}`)
    .join(" + ");
  const totalTax = slip.items.reduce((s, i) => s + Number(i.taxAmount ?? 0), 0);
  const gstPct = Number(slip.items.find((i) => Number(i.taxPercent ?? 0) > 0)?.taxPercent ?? 0);
  const totalAmt =
    slip.items.reduce((s, i) => s + Number(i.totalLineAmount), 0) +
    Number(slip.transportCharges ?? 0) +
    Number(slip.royaltyCharges ?? 0);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 overflow-y-auto">
      <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl space-y-4">
        <div className="flex items-center justify-between print:hidden">
          <h3 className="text-sm font-semibold text-slate-700">
            Printable Crusher Dispatch / Bill Slip
          </h3>
          <div className="flex gap-2">
            <button
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
            >
              <Printer className="h-3.5 w-3.5" />
              Print Slip
            </button>
            <button
              onClick={onClose}
              className="rounded-lg border border-slate-300 p-1.5 text-slate-600 hover:bg-slate-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Exact Paper Slip Replica Styled Cleanly (Pink/Amber Bordered Card) */}
        <div className="rounded-lg border-2 border-[#0F7097] bg-rose-50/70 p-4 font-serif text-indigo-950 shadow-inner">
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
              <div className="text-xs font-semibold mt-0.5">{resolvedPhones}</div>
            </div>
          </div>

          <div className="mt-2.5 flex items-center justify-between text-xs">
            <div>
              Sl. No:{" "}
              <span className="font-mono text-base font-extrabold text-red-700 ml-1">
                {slip.serialNo || slip.dispatchNumber}
              </span>
            </div>
            <div className="text-[11px] font-mono text-indigo-900/75">
              {slip.dispatchNumber}
            </div>
          </div>

          <div className="mt-3 space-y-2.5 text-xs">
            <div className="flex justify-between gap-4 border-b border-dotted border-indigo-900/50 pb-1">
              <span>
                Time:{" "}
                <strong className="font-sans ml-1">
                  {slip.dispatchTime || "—"}
                </strong>
              </span>
              <span>
                Date:{" "}
                <strong className="font-sans ml-1">
                  {slip.dispatchDate.slice(0, 10)}
                </strong>
              </span>
            </div>

            <div className="border-b border-dotted border-indigo-900/50 pb-1">
              From:{" "}
              <strong className="font-sans ml-1">
                {slip.fromLocation || "Dipa Crusher Plant"}
              </strong>
            </div>

            <div className="border-b border-dotted border-indigo-900/50 pb-1">
              A/C: <strong className="font-sans ml-1">{slip.customer.name}</strong>
            </div>

            <div className="border-b border-dotted border-indigo-900/50 pb-1">
              Vehicle No:{" "}
              <strong className="font-sans uppercase ml-1">
                {slip.vehicleNumber}
              </strong>
            </div>

            <div className="border-b border-dotted border-indigo-900/50 pb-1">
              Supply Challan No.:{" "}
              <strong className="font-sans ml-1">
                {slip.supplyChallanNo || slip.challanNumber}
              </strong>
            </div>

            <div className="border-b border-dotted border-indigo-900/50 pb-1">
              T.P. No.:{" "}
              <strong className="font-sans ml-1">
                {slip.transitDocNo || "—"}
              </strong>
            </div>

            <div className="border-b border-dotted border-indigo-900/50 pb-1">
              Materials: <strong className="font-sans ml-1">{materialsSummary}</strong>
            </div>

            <div className="border-b border-dotted border-indigo-900/50 pb-1">
              Quantity: <strong className="font-sans ml-1">{qtySummary}</strong>
            </div>

            <div className="border-b border-dotted border-indigo-900/50 pb-1">
              Amount:{" "}
              <strong className="font-sans text-sm ml-1">
                ₹{totalAmt.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
              </strong>
              {totalTax > 0 && (
                <span className="ml-2 font-sans text-[11px] font-semibold text-[#0F7097]">
                  (incl. GST {gstPct}%: ₹{totalTax.toLocaleString("en-IN", { minimumFractionDigits: 2 })})
                </span>
              )}
            </div>
          </div>

          <div className="mt-8 flex items-end justify-between text-xs font-bold italic">
            <div className="text-center">
              <div className="text-[10px] font-normal not-italic text-indigo-900/70 mb-1">
                {slip.driverName || ""}
              </div>
              <div className="border-t border-indigo-900/60 pt-1 px-2">
                Sign of Driver
              </div>
            </div>
            <div className="text-center">
              <div className="text-[10px] font-normal not-italic text-indigo-900/70 mb-1">
                {slip.dispatchOperatorName || ""}
              </div>
              <div className="border-t border-indigo-900/60 pt-1 px-2">
                Sign of Issuing
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
