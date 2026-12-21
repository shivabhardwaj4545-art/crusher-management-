"use client";

import React, { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import {
  BookOpen,
  Download,
  FileDown,
  History,
  Printer,
  RefreshCw,
  Search,
  Truck,
  Wallet,
} from "lucide-react";
import {
  CrusherDispatchSlipModal,
  type DispatchSlipData,
} from "@/components/crusher/CrusherDispatchSlipModal";
import { CrusherShell } from "@/components/crusher/CrusherShell";
import { apiFetch } from "@/lib/api";
import { buildCustomerHistoryPdfBlob } from "@/lib/pdfExport";

interface SearchMatchItem {
  customerId: string;
  code: string;
  name: string;
  businessName: string | null;
  phone: string | null;
  gstin: string | null;
  defaultTaxPercent: string;
  cashPaid: string;
  bankPaid: string;
  totalInvoiced: string;
  outstandingBalance: string;
  matchedBy: string;
  matchedRef: string;
}

interface FullCustomerHistoryResponse {
  firm: {
    firmName: string;
    address: string;
    contactPhones: string;
    gstin: string | null;
  };
  customer: {
    id: string;
    code: string;
    name: string;
    businessName: string | null;
    phone: string | null;
    billingAddress: string | null;
    gstin: string | null;
    defaultTaxPercent: string;
  };
  period: {
    dateFrom: string | null;
    dateTo: string | null;
  };
  summary: {
    openingBalance: string;
    openingDrCr: "Dr" | "Cr";
    periodDebitSales: string;
    periodTaxable: string;
    periodGst: string;
    periodCreditTotal: string;
    periodCashPaid: string;
    periodBankPaid: string;
    periodReturns: string;
    totalDebitSide: string;
    totalCreditSide: string;
    closingBalance: string;
    closingDrCr: "Dr" | "Cr";
  };
  gstSummary: Array<{
    taxPercent: string;
    invoiceCount: number;
    taxableRs: string;
    cgstRs: string;
    sgstRs: string;
    totalGstRs: string;
    totalBilledRs: string;
  }>;
  entries: Array<{
    date: string;
    drCr: "Cr" | "Dr";
    particulars: string;
    detail: string;
    vchType: "Sales" | "Receipt" | "Credit Note";
    vchNo: string;
    paymentMethod: string | null;
    taxPercent: string;
    debit: string;
    credit: string;
    runningBalance: string;
    runningDrCr: "Dr" | "Cr";
  }>;
  dispatches: Array<
    DispatchSlipData & {
      id: string;
      status: string;
      royaltyCharges?: string;
    }
  >;
  payments: Array<{
    id: string;
    paymentNumber: string;
    paymentDate: string;
    paymentMethod: string;
    transactionRef: string | null;
    amountReceived: string;
    unallocatedAdvance: string;
    status: string;
  }>;
}

function fmtInr(v: string | number) {
  return Number(v || 0).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function getCurrentFyDates() {
  const now = new Date();
  const yr = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
  return { from: `${yr}-04-01`, to: `${yr + 1}-03-31` };
}

function CustomerHistoryContent() {
  const searchParams = useSearchParams();
  const initialCustomerId = searchParams.get("customerId") || "";
  const initialQ = searchParams.get("q") || "";

  const [searchInput, setSearchInput] = useState(initialQ);
  const [appliedQuery, setAppliedQuery] = useState(initialQ);
  const [selectedCustomerId, setSelectedCustomerId] = useState(initialCustomerId);
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [slipModal, setSlipModal] = useState<DispatchSlipData | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setAppliedQuery(searchInput.trim());
    }, 200);
    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    if (initialCustomerId) setSelectedCustomerId(initialCustomerId);
  }, [initialCustomerId]);

  const searchQ = useQuery({
    queryKey: ["crusher-customer-history-search", appliedQuery],
    queryFn: () => {
      const qs = appliedQuery ? `?q=${encodeURIComponent(appliedQuery)}` : "";
      return apiFetch<{ matches: SearchMatchItem[] }>(
        `/api/v1/crusher/finance/customer-history/search${qs}`
      );
    },
  });

  const historyQ = useQuery({
    queryKey: ["crusher-customer-full-history", selectedCustomerId, dateFrom, dateTo],
    enabled: Boolean(selectedCustomerId),
    queryFn: () => {
      const qs = new URLSearchParams();
      if (dateFrom) qs.set("dateFrom", dateFrom);
      if (dateTo) qs.set("dateTo", dateTo);
      return apiFetch<FullCustomerHistoryResponse>(
        `/api/v1/crusher/finance/customer-history/${selectedCustomerId}${
          qs.toString() ? `?${qs.toString()}` : ""
        }`
      );
    },
  });

  const matches = searchQ.data?.matches ?? [];
  const h = historyQ.data;

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = searchInput.trim();
    setAppliedQuery(trimmed);
    if (matches.length === 1) {
      setSelectedCustomerId(matches[0].customerId);
    }
  };

  const handleDownloadPdf = () => {
    if (!h) return;
    const blob = buildCustomerHistoryPdfBlob(h);
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    const safeName = (h.customer.businessName || h.customer.name || h.customer.code)
      .replace(/[^a-zA-Z0-9_-]+/g, "_")
      .replace(/^_+|_+$/g, "");
    a.download = `${safeName}_Customer_History.pdf`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadCsv = () => {
    if (!h) return;
    const rows = [
      ["Section", "Date", "Reference / Vch No.", "Details", "Debit (INR)", "Credit (INR)", "Balance"],
      ...h.entries.map((e) => [
        "Ledger",
        e.date,
        `${e.vchType} ${e.vchNo}`,
        `${e.drCr} ${e.particulars}${e.detail ? ` (${e.detail})` : ""}`,
        e.debit,
        e.credit,
        `${e.runningBalance} ${e.runningDrCr}`,
      ]),
      ...h.dispatches.map((d) => [
        "Sales Slip",
        d.dispatchDate.slice(0, 10),
        d.serialNo ? `Sl.${d.serialNo}` : d.dispatchNumber,
        `${d.vehicleNumber} - ${d.items
          .map((i) => `${i.material.name} ${Number(i.dispatchedQty)} ${i.unitCode}`)
          .join(", ")}`,
        (
          d.items.reduce((s, i) => s + Number(i.totalLineAmount), 0) +
          Number(d.transportCharges || 0) +
          Number(d.royaltyCharges || 0)
        ).toFixed(2),
        "",
        d.status,
      ]),
      ...h.payments.map((p) => [
        "Payment",
        p.paymentDate.slice(0, 10),
        p.paymentNumber,
        `${p.paymentMethod}${p.transactionRef ? ` (${p.transactionRef})` : ""}`,
        "",
        p.amountReceived,
        p.status,
      ]),
    ];
    const csv = rows
      .map((r) =>
        r
          .map((c) => {
            const s = String(c ?? "");
            return s.includes(",") || s.includes('"') ? `"${s.replace(/"/g, '""')}"` : s;
          })
          .join(",")
      )
      .join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${h.customer.code}_Customer_History.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div>
          <h1 className="text-2xl font-bold text-[#094B66]">
            Customer History &amp; PDF Download
          </h1>
          <p className="text-sm text-slate-500">
            Search by customer name or sales slip number (Sl.No / Dispatch # / Invoice #) to view and download complete customer history in PDF form.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/crusher/customer-ledger"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#0F7097]/30 bg-white px-3 py-2 text-xs font-semibold text-[#0F7097] hover:bg-[#0F7097]/5"
          >
            <BookOpen className="h-3.5 w-3.5" />
            Customer-wise Ledger
          </Link>
          <Link
            href="/crusher/customer-gst"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#F58E26]/50 bg-[#FFF4E8] px-3 py-2 text-xs font-semibold text-[#B8590B] hover:bg-[#FFE8CE]"
          >
            Customer-wise GST
          </Link>
          <button
            type="button"
            onClick={() => {
              searchQ.refetch();
              if (selectedCustomerId) historyQ.refetch();
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
        </div>
      </div>

      {/* Prominent Search by Customer Name OR Slip Number */}
      <div className="rounded-2xl border-2 border-[#0F7097]/30 bg-white p-5 shadow-xs space-y-4 print:hidden">
        <form onSubmit={handleSearchSubmit} className="flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[260px]">
            <Search className="pointer-events-none absolute top-3 left-3.5 h-4 w-4 text-[#0F7097]" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Enter Customer Name, Phone, GSTIN, or Slip No. (e.g. 301, DSP-..., INV-...)..."
              className="w-full rounded-xl border border-slate-300 bg-slate-50/50 py-2.5 pr-4 pl-10 text-sm focus:border-[#0F7097] focus:bg-white focus:outline-none"
            />
          </div>
          <button
            type="submit"
            className="inline-flex items-center gap-2 rounded-xl bg-[#0F7097] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#0B5675]"
          >
            <History className="h-4 w-4" />
            Find Customer History
          </button>
          {searchInput && (
            <button
              type="button"
              onClick={() => {
                setSearchInput("");
                setAppliedQuery("");
              }}
              className="rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
            >
              Clear
            </button>
          )}
        </form>

        {/* Quick Matches */}
        <div>
          <div className="text-[11px] font-bold uppercase tracking-wide text-slate-500 mb-2">
            {appliedQuery
              ? `Matching Customers for "${appliedQuery}" (${matches.length})`
              : `Select a Customer (${matches.length})`}
          </div>
          {searchQ.isLoading ? (
            <div className="text-xs text-slate-400 py-2">Searching records...</div>
          ) : matches.length === 0 ? (
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-500">
              No customer matched &ldquo;{appliedQuery}&rdquo;. Try another name, phone, or slip number.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {matches.slice(0, 12).map((m) => {
                const isSelected = selectedCustomerId === m.customerId;
                const due = Number(m.outstandingBalance);
                return (
                  <button
                    key={m.customerId}
                    type="button"
                    onClick={() => setSelectedCustomerId(m.customerId)}
                    className={`flex items-center justify-between gap-2 rounded-xl border p-3 text-left transition ${
                      isSelected
                        ? "border-2 border-[#0F7097] bg-[#0F7097]/10"
                        : due > 0
                        ? "border-red-200 bg-red-50/40 hover:bg-red-50"
                        : "border-slate-200 bg-white hover:border-[#0F7097]/50 hover:bg-slate-50"
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="font-bold text-sm text-slate-900 truncate">
                        {m.businessName || m.name}
                      </div>
                      <div className="text-[11px] text-slate-500 truncate">
                        {m.matchedBy}: <strong className="text-slate-700">{m.matchedRef}</strong>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      {due > 0 ? (
                        <span className="inline-block rounded-full bg-red-600 px-2 py-0.5 text-[11px] font-bold text-white">
                          ₹{due.toLocaleString("en-IN")} Due
                        </span>
                      ) : (
                        <span className="inline-block rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                          Clear
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Selected Customer Full History & Downloadable PDF Panel */}
      {selectedCustomerId && (
        <div className="rounded-2xl border-2 border-[#0F7097]/30 bg-white p-5 shadow-md space-y-6">
          {/* Date Filter & Download Controls */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4 print:hidden">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setDateFrom("");
                  setDateTo("");
                }}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
              >
                All Past Data
              </button>
              <button
                type="button"
                onClick={() => {
                  const fy = getCurrentFyDates();
                  setDateFrom(fy.from);
                  setDateTo(fy.to);
                }}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
              >
                Current FY
              </button>
              <input
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs"
              />
              <span className="text-xs text-slate-400">to</span>
              <input
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs"
              />
            </div>

            {h && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleDownloadPdf}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#F58E26] px-4 py-2 text-xs font-bold text-white shadow-xs hover:bg-[#d97714]"
                >
                  <FileDown className="h-4 w-4" />
                  Download PDF
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F7097] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0B5675]"
                >
                  <Printer className="h-4 w-4" />
                  Print Official Form
                </button>
                <button
                  type="button"
                  onClick={handleDownloadCsv}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  CSV
                </button>
              </div>
            )}
          </div>

          {historyQ.isLoading || !h ? (
            <div className="py-12 text-center text-sm text-slate-500">
              Loading complete customer history...
            </div>
          ) : (
            <div className="space-y-6">
              {/* Printable Official Firm & Customer Header */}
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-300 pb-4">
                <div className="flex items-center gap-3">
                  <img
                    src="/jb-logo.jpg"
                    alt="JB Logo"
                    className="h-12 w-12 rounded-full border border-[#F58E26] bg-white object-contain p-0.5"
                  />
                  <div>
                    <div className="text-lg font-extrabold uppercase tracking-wide text-slate-900">
                      {h.firm.firmName}
                    </div>
                    <div className="text-xs text-slate-600">{h.firm.address}</div>
                    <div className="text-[11px] text-slate-500">
                      {h.firm.contactPhones}
                      {h.firm.gstin ? ` • GSTIN: ${h.firm.gstin}` : ""}
                    </div>
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-xs font-bold uppercase tracking-wide text-[#F58E26]">
                    Complete Customer History
                  </div>
                  <div className="text-base font-bold text-[#094B66]">
                    {h.customer.businessName || h.customer.name} ({h.customer.code})
                  </div>
                  <div className="text-xs text-slate-600">
                    {[
                      h.customer.phone ? `Mob: ${h.customer.phone}` : null,
                      h.customer.gstin ? `GSTIN: ${h.customer.gstin}` : null,
                      `GST: ${h.customer.defaultTaxPercent}%`,
                    ]
                      .filter(Boolean)
                      .join(" • ")}
                  </div>
                </div>
              </div>

              {/* Financial Snapshot */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-5 text-xs">
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <div className="text-[10px] uppercase text-slate-500">Opening Balance</div>
                  <div className="mt-1 text-base font-bold text-slate-900">
                    ₹{fmtInr(h.summary.openingBalance)} {h.summary.openingDrCr}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <div className="text-[10px] uppercase text-slate-500">Total Sales (w/ GST)</div>
                  <div className="mt-1 text-base font-bold text-slate-900">
                    ₹{fmtInr(h.summary.periodDebitSales)}
                  </div>
                  <div className="text-[10px] text-[#0F7097]">GST: ₹{fmtInr(h.summary.periodGst)}</div>
                </div>
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3">
                  <div className="text-[10px] uppercase text-emerald-700">Cash Paid</div>
                  <div className="mt-1 text-base font-bold text-emerald-800">
                    ₹{fmtInr(h.summary.periodCashPaid)}
                  </div>
                </div>
                <div className="rounded-xl border border-[#0F7097]/25 bg-[#0F7097]/5 p-3">
                  <div className="text-[10px] uppercase text-[#0F7097]">Bank / UPI Paid</div>
                  <div className="mt-1 text-base font-bold text-[#094B66]">
                    ₹{fmtInr(h.summary.periodBankPaid)}
                  </div>
                </div>
                <div
                  className={`rounded-xl border p-3 ${
                    Number(h.summary.closingBalance) > 0 && h.summary.closingDrCr === "Dr"
                      ? "border-red-400 bg-red-50"
                      : "border-emerald-200 bg-emerald-50"
                  }`}
                >
                  <div className="text-[10px] uppercase font-bold text-red-800">
                    Credit Balance Due
                  </div>
                  <div className="mt-1 text-base font-extrabold text-red-700">
                    ₹{fmtInr(h.summary.closingBalance)} {h.summary.closingDrCr}
                  </div>
                </div>
              </div>

              {/* Section 1: Chronological Ledger */}
              <div className="space-y-2">
                <h2 className="flex items-center gap-1.5 text-sm font-bold text-[#094B66]">
                  <BookOpen className="h-4 w-4 text-[#F58E26]" />
                  1. Complete Ledger Account ({h.entries.length} entries)
                </h2>
                <div className="overflow-x-auto rounded-xl border border-slate-200">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-[11px] font-bold text-slate-600 border-b border-slate-200">
                      <tr>
                        <th className="px-3 py-2">Date</th>
                        <th className="px-3 py-2">Particulars</th>
                        <th className="px-3 py-2">Vch Type</th>
                        <th className="px-3 py-2">Vch No.</th>
                        <th className="px-3 py-2 text-right">Debit (₹)</th>
                        <th className="px-3 py-2 text-right">Credit (₹)</th>
                        <th className="px-3 py-2 text-right">Running Balance</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {h.entries.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="px-3 py-5 text-center text-slate-400">
                            No ledger transactions in selected period.
                          </td>
                        </tr>
                      ) : (
                        h.entries.map((e, i) => (
                          <tr key={`${e.vchNo}-${i}`} className="hover:bg-slate-50">
                            <td className="px-3 py-2 font-mono whitespace-nowrap">{e.date}</td>
                            <td className="px-3 py-2">
                              <div className="font-semibold text-slate-900">
                                {e.drCr} {e.particulars}
                              </div>
                              {e.detail && <div className="text-[10px] text-slate-500">{e.detail}</div>}
                            </td>
                            <td className="px-3 py-2">{e.vchType}</td>
                            <td className="px-3 py-2 font-mono text-slate-600">{e.vchNo}</td>
                            <td className="px-3 py-2 text-right font-mono">
                              {Number(e.debit) > 0 ? fmtInr(e.debit) : ""}
                            </td>
                            <td className="px-3 py-2 text-right font-mono text-emerald-700">
                              {Number(e.credit) > 0 ? fmtInr(e.credit) : ""}
                            </td>
                            <td className="px-3 py-2 text-right font-mono font-semibold">
                              {fmtInr(e.runningBalance)} {e.runningDrCr}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Section 2: All Sales Slips */}
              <div className="space-y-2">
                <h2 className="flex items-center gap-1.5 text-sm font-bold text-[#094B66]">
                  <Truck className="h-4 w-4 text-[#0F7097]" />
                  2. All Sales Slips &amp; Dispatches ({h.dispatches.length})
                </h2>
                <div className="overflow-x-auto rounded-xl border border-slate-200">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-[11px] font-bold text-slate-600 border-b border-slate-200">
                      <tr>
                        <th className="px-3 py-2">Date</th>
                        <th className="px-3 py-2">Sl.No / Dispatch #</th>
                        <th className="px-3 py-2">Vehicle</th>
                        <th className="px-3 py-2">Materials &amp; Qty</th>
                        <th className="px-3 py-2 text-right">Amount (₹)</th>
                        <th className="px-3 py-2 text-right print:hidden">Slip</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {h.dispatches.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="px-3 py-5 text-center text-slate-400">
                            No sales slips found for this customer.
                          </td>
                        </tr>
                      ) : (
                        h.dispatches.map((d) => {
                          const totalAmt =
                            d.items.reduce((s, it) => s + Number(it.totalLineAmount), 0) +
                            Number(d.transportCharges || 0) +
                            Number(d.royaltyCharges || 0);
                          return (
                            <tr key={d.id} className="hover:bg-slate-50">
                              <td className="px-3 py-2 font-mono whitespace-nowrap">
                                {d.dispatchDate.slice(0, 10)}
                              </td>
                              <td className="px-3 py-2">
                                <span className="font-mono font-bold text-red-700">
                                  {d.serialNo ? `Sl.No ${d.serialNo}` : d.dispatchNumber}
                                </span>
                                <div className="text-[10px] text-slate-500">
                                  {d.dispatchNumber}
                                  {d.status === "CANCELLED" ? " · CANCELLED" : ""}
                                </div>
                              </td>
                              <td className="px-3 py-2 font-semibold">{d.vehicleNumber}</td>
                              <td className="px-3 py-2">
                                {d.items.map((it, idx) => (
                                  <div key={idx}>
                                    {it.material.name}: {Number(it.dispatchedQty)} {it.unitCode} @ ₹
                                    {it.approvedRate}
                                  </div>
                                ))}
                              </td>
                              <td className="px-3 py-2 text-right font-mono font-semibold">
                                ₹{fmtInr(totalAmt)}
                              </td>
                              <td className="px-3 py-2 text-right print:hidden">
                                <button
                                  type="button"
                                  onClick={() => setSlipModal(d)}
                                  className="inline-flex items-center gap-1 rounded border border-slate-300 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                                >
                                  <Printer className="h-3 w-3" />
                                  Slip
                                </button>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Section 3: Payment Receipts */}
              <div className="space-y-2">
                <h2 className="flex items-center gap-1.5 text-sm font-bold text-[#094B66]">
                  <Wallet className="h-4 w-4 text-emerald-700" />
                  3. Cash / Bank / UPI Payment Receipts ({h.payments.length})
                </h2>
                <div className="overflow-x-auto rounded-xl border border-slate-200">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-[11px] font-bold text-slate-600 border-b border-slate-200">
                      <tr>
                        <th className="px-3 py-2">Date</th>
                        <th className="px-3 py-2">Receipt #</th>
                        <th className="px-3 py-2">Method</th>
                        <th className="px-3 py-2">Ref #</th>
                        <th className="px-3 py-2">Status</th>
                        <th className="px-3 py-2 text-right">Amount (₹)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {h.payments.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="px-3 py-5 text-center text-slate-400">
                            No payment receipts found for this customer.
                          </td>
                        </tr>
                      ) : (
                        h.payments.map((p) => (
                          <tr key={p.id} className="hover:bg-slate-50">
                            <td className="px-3 py-2 font-mono">{p.paymentDate.slice(0, 10)}</td>
                            <td className="px-3 py-2 font-semibold">{p.paymentNumber}</td>
                            <td className="px-3 py-2">{p.paymentMethod}</td>
                            <td className="px-3 py-2 text-slate-500">{p.transactionRef || "—"}</td>
                            <td className="px-3 py-2">{p.status}</td>
                            <td className="px-3 py-2 text-right font-mono font-semibold text-emerald-700">
                              ₹{fmtInr(p.amountReceived)}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {slipModal && (
        <CrusherDispatchSlipModal
          slip={slipModal}
          onClose={() => setSlipModal(null)}
        />
      )}
    </div>
  );
}

export default function CustomerHistoryPage() {
  return (
    <CrusherShell title="Customer History">
      {() => (
        <Suspense
          fallback={
            <div className="py-12 text-center text-sm text-slate-500">
              Loading Customer History...
            </div>
          }
        >
          <CustomerHistoryContent />
        </Suspense>
      )}
    </CrusherShell>
  );
}
