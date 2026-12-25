"use client";

import React, { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Download, MessageCircle, Share2 } from "lucide-react";
import { apiFetch } from "@/lib/api";
import {
  blobToBase64,
  buildDispatchSlipPdfBlob,
  triggerPdfDownload,
} from "@/lib/pdfExport";
import {
  CrusherSlipPrintShell,
  useSlipPaperFormat,
} from "./CrusherSlipPrintShell";

export interface DispatchSlipData {
  id?: string;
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
  customerTotalBalanceRs?: string;
  customer: { id?: string; name: string; phone?: string | null };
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

export interface WhatsappDispatchResult {
  sent: boolean;
  mode: "CLOUD_API" | "WEBHOOK" | "WA_ME_FALLBACK";
  messageId?: string | null;
  phone: string;
  waDigits?: string;
  missingPhone?: boolean;
  slipNumber: string;
  customerName: string;
  totalOutstandingRs: string;
  formattedMessage: string;
  waMeUrl: string;
  fileName: string;
}

export function buildPdfFromDispatchSlip(
  slip: DispatchSlipData,
  firm: { firmName: string; address: string; contactPhones: string },
  overridePhone?: string,
  overrideTotalBalanceRs?: number
): { blob: Blob; fileName: string } {
  const slipNo = String(slip.serialNo || slip.dispatchNumber);
  const safeName = slip.customer.name.replace(/[^A-Za-z0-9_-]+/g, "_").slice(0, 28);
  const fileName = `Slip_${slipNo.replace(/[^A-Za-z0-9_-]/g, "_")}_${safeName || "Customer"}.pdf`;

  const itemsGross = slip.items.reduce((s, i) => s + Number(i.totalLineAmount || 0), 0);
  const extraCharges = Number(slip.transportCharges ?? 0) + Number(slip.royaltyCharges ?? 0);
  const totalAmt = itemsGross + extraCharges;
  const paidAmt = slip.paymentSummary ? Number(slip.paymentSummary.amountReceived ?? 0) : 0;
  const thisSlipDue = slip.paymentSummary
    ? Number(slip.paymentSummary.balanceRemaining ?? Math.max(0, totalAmt - paidAmt))
    : Math.max(0, totalAmt - paidAmt);

  const resolvedTotalBal =
    overrideTotalBalanceRs !== undefined
      ? overrideTotalBalanceRs
      : slip.customerTotalBalanceRs !== undefined
      ? Number(slip.customerTotalBalanceRs)
      : thisSlipDue;

  const blob = buildDispatchSlipPdfBlob({
    firmName: firm.firmName,
    firmAddress: firm.address,
    firmPhones: firm.contactPhones,
    slipNumber: slipNo,
    dispatchNumber: slip.dispatchNumber,
    challanNumber: slip.supplyChallanNo || slip.challanNumber,
    transitDocNo: slip.transitDocNo,
    dispatchDate: slip.dispatchDate,
    dispatchTime: slip.dispatchTime,
    fromLocation: slip.fromLocation,
    vehicleNumber: slip.vehicleNumber,
    driverName: slip.driverName,
    dispatchOperatorName: slip.dispatchOperatorName,
    customerName: slip.customer.name,
    customerPhone: overridePhone ?? slip.customer.phone ?? null,
    paymentMode: slip.paymentSummary?.paymentMethod || (paidAmt > 0 ? "PAID" : "CREDIT"),
    paidAmountRs: paidAmt,
    thisSlipDueRs: thisSlipDue,
    totalCustomerBalanceDueRs: resolvedTotalBal,
    transportChargesRs: Number(slip.transportCharges ?? 0),
    royaltyChargesRs: Number(slip.royaltyCharges ?? 0),
    items: slip.items.map((i) => ({
      materialName: i.material.name,
      qty: Number(i.dispatchedQty),
      unitCode: i.unitCode,
      rate: Number(i.approvedRate),
      taxPercent: Number(i.taxPercent ?? 0),
      taxAmount: Number(i.taxAmount ?? 0),
      totalLineAmount: Number(i.totalLineAmount),
    })),
  });

  return { blob, fileName };
}

export async function executeSlipWhatsappSend(
  slip: DispatchSlipData,
  firm: { firmName: string; address: string; contactPhones: string },
  phone?: string,
  options?: { openWindow?: boolean; downloadPdfInFallback?: boolean; totalBalanceOverrideRs?: number }
): Promise<WhatsappDispatchResult & { pdfBlob: Blob }> {
  const cleanPhone = (phone ?? slip.customer.phone ?? "").trim();
  const initialPdf = buildPdfFromDispatchSlip(
    slip,
    firm,
    cleanPhone || undefined,
    options?.totalBalanceOverrideRs
  );
  const pdfBase64 = await blobToBase64(initialPdf.blob);

  if (!slip.id) {
    throw new Error("Dispatch slip ID is missing — cannot prepare WhatsApp reminder.");
  }

  const res = await apiFetch<Omit<WhatsappDispatchResult, "fileName">>(
    `/api/v1/crusher/sales/dispatches/${slip.id}/whatsapp`,
    {
      method: "POST",
      body: JSON.stringify({
        ...(cleanPhone ? { phone: cleanPhone } : {}),
        pdfBase64,
        fileName: initialPdf.fileName,
      }),
    }
  );

  // Re-generate final PDF using exact authoritative totalOutstandingRs returned from ledger
  const finalPdf = buildPdfFromDispatchSlip(
    slip,
    firm,
    res.phone || cleanPhone || undefined,
    Number(res.totalOutstandingRs)
  );

  const result: WhatsappDispatchResult & { pdfBlob: Blob } = {
    ...res,
    fileName: initialPdf.fileName,
    pdfBlob: finalPdf.blob,
  };

  if (result.mode === "WA_ME_FALLBACK") {
    if (options?.downloadPdfInFallback !== false) {
      triggerPdfDownload(finalPdf.blob, result.fileName);
    }
    if (options?.openWindow !== false && !result.missingPhone && typeof window !== "undefined") {
      window.open(result.waMeUrl, "_blank", "noopener,noreferrer");
    }
  }

  return result;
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
  initialWhatsapp = null,
  onClose,
}: {
  slip: DispatchSlipData;
  firmName?: string;
  firmAddress?: string;
  firmPhones?: string;
  autoPrint?: boolean;
  initialWhatsapp?: (WhatsappDispatchResult & { pdfBlob?: Blob; error?: string }) | null;
  onClose: () => void;
}) {
  const [format, setFormat] = useSlipPaperFormat();
  const [waPhone, setWaPhone] = useState(slip.customer.phone ?? "");
  const [waSending, setWaSending] = useState(false);
  const [waError, setWaError] = useState<string | null>(initialWhatsapp?.error ?? null);
  const [waState, setWaState] = useState<(WhatsappDispatchResult & { pdfBlob?: Blob }) | null>(
    initialWhatsapp
  );
  const [canShareFiles, setCanShareFiles] = useState(false);

  useEffect(() => {
    setWaPhone(slip.customer.phone ?? "");
  }, [slip.customer.phone]);

  useEffect(() => {
    if (typeof navigator !== "undefined" && typeof navigator.canShare === "function") {
      try {
        const testFile = new File(["test"], "test.pdf", { type: "application/pdf" });
        setCanShareFiles(navigator.canShare({ files: [testFile] }));
      } catch {
        setCanShareFiles(false);
      }
    }
  }, []);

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

  const handleSendWhatsapp = async () => {
    setWaError(null);
    setWaSending(true);
    try {
      const res = await executeSlipWhatsappSend(
        slip,
        {
          firmName: resolvedName,
          address: resolvedAddr,
          contactPhones: resolvedPhones,
        },
        waPhone.trim() || undefined,
        {
          openWindow: true,
          downloadPdfInFallback: true,
          totalBalanceOverrideRs:
            slip.customerTotalBalanceRs !== undefined
              ? Number(slip.customerTotalBalanceRs)
              : undefined,
        }
      );
      setWaState(res);
      if (res.phone) setWaPhone(res.phone);
    } catch (err) {
      setWaError(
        err instanceof Error ? err.message : "Failed to send WhatsApp reminder"
      );
    } finally {
      setWaSending(false);
    }
  };

  const handleDownloadSlipPdf = () => {
    const built = buildPdfFromDispatchSlip(
      slip,
      {
        firmName: resolvedName,
        address: resolvedAddr,
        contactPhones: resolvedPhones,
      },
      waPhone.trim() || undefined,
      waState?.totalOutstandingRs !== undefined
        ? Number(waState.totalOutstandingRs)
        : undefined
    );
    triggerPdfDownload(built.blob, built.fileName);
  };

  const handleNativeSharePdf = async () => {
    try {
      const built = buildPdfFromDispatchSlip(
        slip,
        {
          firmName: resolvedName,
          address: resolvedAddr,
          contactPhones: resolvedPhones,
        },
        waPhone.trim() || undefined,
        waState?.totalOutstandingRs !== undefined
          ? Number(waState.totalOutstandingRs)
          : undefined
      );
      const file = new File([built.blob], built.fileName, {
        type: "application/pdf",
      });
      await navigator.share({
        title: `Sales Slip #${slip.serialNo || slip.dispatchNumber}`,
        text:
          waState?.formattedMessage ||
          `${resolvedName} - Sales Slip #${slip.serialNo || slip.dispatchNumber} (${slip.customer.name})`,
        files: [file],
      });
    } catch {
      // User dismissed share sheet
    }
  };

  return (
    <CrusherSlipPrintShell
      title="Printable Sales / Dispatch Receipt"
      format={format}
      onFormatChange={setFormat}
      onClose={onClose}
    >
      {/* WhatsApp PDF + Balance Reminder Bar (hidden on print) */}
      <div className="print:hidden rounded-xl border border-emerald-200 bg-emerald-50/80 p-3 space-y-2 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 font-bold text-emerald-900">
            <MessageCircle className="h-4 w-4 text-emerald-600" />
            WhatsApp Slip PDF &amp; Balance Reminder
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={handleDownloadSlipPdf}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
            >
              <Download className="h-3 w-3" />
              Slip PDF
            </button>
            {canShareFiles && (
              <button
                type="button"
                onClick={handleNativeSharePdf}
                className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100"
              >
                <Share2 className="h-3 w-3" />
                Share PDF
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="tel"
            value={waPhone}
            onChange={(e) => setWaPhone(e.target.value)}
            placeholder="Customer WhatsApp (10 digits)"
            className="min-w-[160px] flex-1 rounded-lg border border-emerald-300 bg-white px-2.5 py-1.5 text-xs focus:border-emerald-600 focus:outline-none"
          />
          {slip.id && (
            <button
              type="button"
              disabled={waSending}
              onClick={handleSendWhatsapp}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white shadow-xs hover:bg-emerald-700 disabled:opacity-50"
            >
              <MessageCircle className="h-3.5 w-3.5" />
              {waSending ? "Sending..." : "Send WhatsApp"}
            </button>
          )}
        </div>

        {waError && (
          <p className="text-[11px] font-medium text-rose-700">{waError}</p>
        )}

        {waState && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white/90 px-2.5 py-1.5 border border-emerald-200 text-[11px] text-emerald-900">
            <span>
              {waState.sent
                ? `Sent automatically via ${waState.mode === "CLOUD_API" ? "WhatsApp Cloud API" : "Webhook"} to ${waState.phone} · Pending Balance: ₹${Number(waState.totalOutstandingRs).toLocaleString("en-IN")}`
                : waState.missingPhone
                ? `PDF downloaded · Enter WhatsApp number above and click Send WhatsApp (Pending Balance: ₹${Number(waState.totalOutstandingRs).toLocaleString("en-IN")})`
                : `Slip PDF downloaded (${waState.fileName}) · Pending Balance: ₹${Number(waState.totalOutstandingRs).toLocaleString("en-IN")}`}
            </span>
            {!waState.sent && !waState.missingPhone && (
              <a
                href={waState.waMeUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="font-bold text-emerald-700 underline hover:text-emerald-900"
              >
                Open WhatsApp Chat →
              </a>
            )}
          </div>
        )}
      </div>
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
