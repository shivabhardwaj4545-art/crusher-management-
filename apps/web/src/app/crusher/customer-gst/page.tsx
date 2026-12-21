"use client";

import React, { Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BookOpen,
  Download,
  FileSpreadsheet,
  Percent,
  Printer,
  RefreshCw,
  Search,
  X,
} from "lucide-react";
import { CrusherShell } from "@/components/crusher/CrusherShell";
import { apiFetch } from "@/lib/api";

interface CustomerLedgerRow {
  customerId: string;
  code: string;
  name: string;
  businessName: string | null;
  phone: string | null;
  gstin: string | null;
  billingAddress: string | null;
  defaultTaxPercent: string;
  openingBalance: string;
  totalTaxable: string;
  totalGst: string;
  totalInvoiced: string;
  cashPaid: string;
  bankPaid: string;
  totalPayments: string;
  outstandingBalance: string;
  invoicesCount: number;
  lastActivityDate: string | null;
}

interface CustomerLedgerResponse {
  totals: {
    totalOutstandingRs: string;
    totalTaxableRs: string;
    totalGstRs: string;
    totalInvoicedRs: string;
  };
  ledgers: CustomerLedgerRow[];
}

interface StatementEntry {
  date: string;
  drCr: "Cr" | "Dr";
  particulars: string;
  detail: string;
  vchType: "Sales" | "Receipt" | "Credit Note";
  vchNo: string;
  paymentMethod: string | null;
  taxPercent: string;
  taxableAmount: string;
  gstAmount: string;
  debit: string;
  credit: string;
  runningBalance: string;
  runningDrCr: "Dr" | "Cr";
}

interface CustomerStatementResponse {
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
  entries: StatementEntry[];
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function fmtTallyDate(iso: string | null | undefined) {
  if (!iso) return "";
  const parts = iso.slice(0, 10).split("-");
  if (parts.length !== 3) return iso;
  const yr = parts[0].slice(2);
  const mo = MONTHS[Math.max(0, Number(parts[1]) - 1)] || parts[1];
  const day = String(Number(parts[2]));
  return `${day}-${mo}-${yr}`;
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
  return {
    label: `FY${yr}-${String(yr + 1).slice(2)}`,
    from: `${yr}-04-01`,
    to: `${yr + 1}-03-31`,
  };
}

function CustomerGstContent() {
  const searchParams = useSearchParams();
  const qc = useQueryClient();
  const initialCustomerId = searchParams.get("customerId") || "";
  const currentFy = useMemo(() => getCurrentFyDates(), []);

  const [selectedCustomerId, setSelectedCustomerId] = useState<string>(initialCustomerId);
  const [search, setSearch] = useState("");
  const [filterMode, setFilterMode] = useState<"ALL" | "GST_RATED" | "GSTIN" | "GST_BILLED">("ALL");
  const [dateFrom, setDateFrom] = useState(currentFy.from);
  const [dateTo, setDateTo] = useState(currentFy.to);

  useEffect(() => {
    if (initialCustomerId) {
      setSelectedCustomerId(initialCustomerId);
    }
  }, [initialCustomerId]);

  const ledgerQ = useQuery({
    queryKey: ["crusher-customer-ledger"],
    queryFn: () =>
      apiFetch<CustomerLedgerResponse>("/api/v1/crusher/finance/customer-ledger"),
  });

  const statementQ = useQuery({
    queryKey: ["crusher-customer-gst-statement", selectedCustomerId, dateFrom, dateTo],
    enabled: Boolean(selectedCustomerId),
    queryFn: () => {
      const qs = new URLSearchParams();
      if (dateFrom) qs.set("dateFrom", dateFrom);
      if (dateTo) qs.set("dateTo", dateTo);
      return apiFetch<CustomerStatementResponse>(
        `/api/v1/crusher/finance/customer-ledger/${selectedCustomerId}/statement${
          qs.toString() ? `?${qs.toString()}` : ""
        }`
      );
    },
  });

  const updateGstMut = useMutation({
    mutationFn: ({ customerId, gstPercent }: { customerId: string; gstPercent: string }) =>
      apiFetch(`/api/v1/parties/${customerId}`, {
        method: "PATCH",
        body: JSON.stringify({ defaultTaxPercent: gstPercent }),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["crusher-customer-ledger"] });
      qc.invalidateQueries({ queryKey: ["parties", "customer"] });
      if (selectedCustomerId) {
        qc.invalidateQueries({ queryKey: ["crusher-customer-gst-statement", selectedCustomerId] });
      }
    },
  });

  const filteredCustomers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (ledgerQ.data?.ledgers ?? []).filter((row) => {
      if (filterMode === "GST_RATED" && Number(row.defaultTaxPercent) <= 0) return false;
      if (filterMode === "GSTIN" && !row.gstin) return false;
      if (filterMode === "GST_BILLED" && Number(row.totalGst) <= 0) return false;
      if (!q) return true;
      return (
        row.name.toLowerCase().includes(q) ||
        (row.businessName ?? "").toLowerCase().includes(q) ||
        row.code.toLowerCase().includes(q) ||
        (row.gstin ?? "").toLowerCase().includes(q)
      );
    });
  }, [ledgerQ.data?.ledgers, search, filterMode]);

  const totals = ledgerQ.data?.totals;
  const gstRegisteredCount = (ledgerQ.data?.ledgers ?? []).filter(
    (c) => Boolean(c.gstin) || Number(c.defaultTaxPercent) > 0
  ).length;
  const st = statementQ.data;

  const downloadGstCsv = () => {
    if (!st) return;
    const rows = [
      ["Date", "Particulars", "Vch Type", "Vch No.", "GST %", "Taxable (INR)", "CGST (INR)", "SGST (INR)", "Total GST (INR)", "Debit (INR)", "Credit (INR)"],
      [
        fmtTallyDate(st.period.dateFrom) || "Opening",
        "Cr Opening Balance",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        st.summary.openingDrCr === "Dr" ? st.summary.openingBalance : "",
        st.summary.openingDrCr === "Cr" ? st.summary.openingBalance : "",
      ],
      ...st.entries.map((e) => {
        const halfGst = (Number(e.gstAmount) / 2).toFixed(2);
        return [
          fmtTallyDate(e.date),
          `${e.drCr} ${e.particulars}`,
          e.vchType,
          e.vchNo,
          e.taxPercent ? `${e.taxPercent}%` : "",
          e.taxableAmount,
          halfGst,
          halfGst,
          e.gstAmount,
          Number(e.debit) > 0 ? e.debit : "",
          Number(e.credit) > 0 ? e.credit : "",
        ];
      }),
      [
        "",
        "Dr Closing Balance",
        "",
        "",
        "",
        st.summary.periodTaxable,
        (Number(st.summary.periodGst) / 2).toFixed(2),
        (Number(st.summary.periodGst) / 2).toFixed(2),
        st.summary.periodGst,
        st.summary.closingDrCr === "Cr" ? st.summary.closingBalance : "",
        st.summary.closingDrCr === "Dr" ? st.summary.closingBalance : "",
      ],
    ];
    const csv = rows
      .map((r) =>
        r
          .map((c) => {
            const v = String(c ?? "");
            return v.includes(",") || v.includes('"') ? `"${v.replace(/"/g, '""')}"` : v;
          })
          .join(",")
      )
      .join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${st.customer.code}_GST_Ledger.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const grandTotal = st
    ? Math.max(Number(st.summary.totalDebitSide), Number(st.summary.totalCreditSide))
    : 0;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div>
          <h1 className="text-2xl font-bold text-[#094B66]">
            Customer-wise GST &amp; Tally GST Ledger
          </h1>
          <p className="text-sm text-slate-500">
            Configure customer-wise GST rates (0%–28%), track CGST/SGST per party, and print Tally-style GST Ledger Account statements.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/crusher/customer-ledger"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#F58E26]/50 bg-[#FFF4E8] px-3 py-2 text-xs font-semibold text-[#B8590B] hover:bg-[#FFE8CE]"
          >
            <BookOpen className="h-3.5 w-3.5" />
            Customer-wise Ledger →
          </Link>
          <Link
            href="/crusher/dispatch"
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F7097] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0B5675]"
          >
            + New GST Sales Slip
          </Link>
          <button
            onClick={() => ledgerQ.refetch()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 print:hidden">
        <div className="rounded-xl border border-slate-200 border-t-4 border-t-[#0F7097] bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Total GST Taxable Value</p>
          <p className="mt-1 text-xl font-bold text-slate-900">
            ₹{Number(totals?.totalTaxableRs ?? 0).toLocaleString("en-IN")}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 border-t-4 border-t-[#F58E26] bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Total GST Charged (CGST + SGST)</p>
          <p className="mt-1 text-xl font-bold text-[#0F7097]">
            ₹{Number(totals?.totalGstRs ?? 0).toLocaleString("en-IN")}
          </p>
          <p className="text-[11px] text-slate-500">
            CGST ₹{(Number(totals?.totalGstRs ?? 0) / 2).toLocaleString("en-IN")} · SGST ₹
            {(Number(totals?.totalGstRs ?? 0) / 2).toLocaleString("en-IN")}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Total Billed (with GST)</p>
          <p className="mt-1 text-xl font-bold text-slate-900">
            ₹{Number(totals?.totalInvoicedRs ?? 0).toLocaleString("en-IN")}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">GST Active / Rated Customers</p>
          <p className="mt-1 text-xl font-bold text-[#B8590B]">{gstRegisteredCount}</p>
        </div>
      </div>

      {/* Tally Reference PDF Layout Statement */}
      {selectedCustomerId && (
        <div className="rounded-2xl border-2 border-[#0F7097]/30 bg-white p-5 shadow-md space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3 print:hidden">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 text-sm font-bold text-[#094B66]">
                <Percent className="h-4 w-4 text-[#F58E26]" />
                GST Ledger Account Statement
              </span>
              <button
                type="button"
                onClick={() => {
                  setDateFrom(currentFy.from);
                  setDateTo(currentFy.to);
                }}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
              >
                {currentFy.label}
              </button>
              <button
                type="button"
                onClick={() => {
                  const now = new Date();
                  setDateFrom(new Date(now.getFullYear(), now.getMonth(), 1).toISOString().slice(0, 10));
                  setDateTo(now.toISOString().slice(0, 10));
                }}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
              >
                This Month
              </button>
              <button
                type="button"
                onClick={() => {
                  setDateFrom("");
                  setDateTo("");
                }}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
              >
                All Past Data
              </button>
              <input
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                className="rounded-lg border border-slate-300 px-2 py-1 text-xs"
              />
              <span className="text-xs text-slate-400">to</span>
              <input
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                className="rounded-lg border border-slate-300 px-2 py-1 text-xs"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {st && (
                <>
                  <button
                    type="button"
                    onClick={downloadGstCsv}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Export GST CSV
                  </button>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex items-center gap-1 rounded-lg bg-[#0F7097] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#0B5675]"
                  >
                    <Printer className="h-3.5 w-3.5" />
                    Print GST Ledger
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => setSelectedCustomerId("")}
                className="rounded-lg border border-slate-200 p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {statementQ.isLoading || !st ? (
            <div className="py-10 text-center text-xs text-slate-500">
              Loading Tally GST Ledger statement...
            </div>
          ) : (
            <div className="space-y-5">
              {/* Tally Print Sheet Matching Reference PDF */}
              <div className="border border-slate-200 rounded-xl p-5 bg-white">
                <div className="flex flex-col items-center text-center">
                  <div className="flex items-center gap-3">
                    <img
                      src="/jb-logo.jpg"
                      alt="JB Logo"
                      className="h-10 w-10 rounded-full border border-[#F58E26] bg-white object-contain p-0.5"
                    />
                    <div className="text-base font-extrabold uppercase tracking-wide text-slate-900">
                      {st.firm.firmName} - ( {currentFy.label})
                    </div>
                  </div>
                  <div className="text-xs text-slate-700 mt-0.5">{st.firm.address}</div>
                  <div className="text-[11px] text-slate-500">
                    {st.firm.contactPhones}
                    {st.firm.gstin ? ` • GSTIN: ${st.firm.gstin}` : ""}
                  </div>

                  <div className="mt-3">
                    <div className="text-sm font-bold uppercase underline underline-offset-4 text-slate-900">
                      {st.customer.businessName || st.customer.name}
                    </div>
                    <div className="text-xs font-medium text-slate-800 mt-1">
                      Ledger Account
                    </div>
                    <div className="text-xs uppercase text-slate-700">
                      {st.customer.billingAddress || st.customer.code}
                      {st.customer.gstin ? ` • GSTIN: ${st.customer.gstin}` : ""}
                    </div>
                    <div className="mt-2 text-xs text-slate-700">
                      {st.period.dateFrom || st.period.dateTo
                        ? `${fmtTallyDate(st.period.dateFrom) || "Beginning"} to ${
                            fmtTallyDate(st.period.dateTo) || "Today"
                          }`
                        : "All Past Transactions"}
                    </div>
                  </div>
                </div>

                <div className="mt-2 text-right text-[11px] text-slate-600">Page 1</div>

                <div className="mt-1 overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="border-t border-b border-slate-800 text-[11px] font-semibold text-slate-800">
                        <th className="py-1.5 px-2">Date</th>
                        <th className="py-1.5 px-2">Particulars</th>
                        <th className="py-1.5 px-2">Vch Type</th>
                        <th className="py-1.5 px-2 text-right">Vch No.</th>
                        <th className="py-1.5 px-2 text-right">Debit</th>
                        <th className="py-1.5 px-2 text-right">Credit</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <td className="py-1.5 px-2 font-mono whitespace-nowrap">
                          {fmtTallyDate(st.period.dateFrom) || "—"}
                        </td>
                        <td className="py-1.5 px-2 font-bold text-slate-900">
                          <span className="inline-block w-6 font-normal text-slate-600">
                            {st.summary.openingDrCr === "Dr" ? "Cr" : "Dr"}
                          </span>
                          Opening Balance
                        </td>
                        <td className="py-1.5 px-2" />
                        <td className="py-1.5 px-2" />
                        <td className="py-1.5 px-2 text-right font-mono font-bold">
                          {st.summary.openingDrCr === "Dr" && Number(st.summary.openingBalance) > 0
                            ? fmtInr(st.summary.openingBalance)
                            : ""}
                        </td>
                        <td className="py-1.5 px-2 text-right font-mono font-bold">
                          {st.summary.openingDrCr === "Cr" && Number(st.summary.openingBalance) > 0
                            ? fmtInr(st.summary.openingBalance)
                            : ""}
                        </td>
                      </tr>

                      {st.entries.map((entry, idx) => (
                        <tr key={`${entry.vchNo}-${idx}`} className="hover:bg-slate-50/70">
                          <td className="py-1 px-2 font-mono whitespace-nowrap">
                            {fmtTallyDate(entry.date)}
                          </td>
                          <td className="py-1 px-2 font-bold text-slate-900">
                            <span className="inline-block w-6 font-normal text-slate-600">
                              {entry.drCr}
                            </span>
                            {entry.particulars}
                          </td>
                          <td className="py-1 px-2 font-medium text-slate-800">
                            {entry.vchType}
                          </td>
                          <td className="py-1 px-2 text-right font-mono text-slate-700">
                            {entry.vchNo}
                          </td>
                          <td className="py-1 px-2 text-right font-mono text-slate-900">
                            {Number(entry.debit) > 0 ? fmtInr(entry.debit) : ""}
                          </td>
                          <td className="py-1 px-2 text-right font-mono text-slate-900">
                            {Number(entry.credit) > 0 ? fmtInr(entry.credit) : ""}
                          </td>
                        </tr>
                      ))}

                      <tr>
                        <td colSpan={4} />
                        <td className="border-t border-slate-500 py-1 px-2 text-right font-mono">
                          {fmtInr(st.summary.totalDebitSide)}
                        </td>
                        <td className="border-t border-slate-500 py-1 px-2 text-right font-mono">
                          {fmtInr(st.summary.totalCreditSide)}
                        </td>
                      </tr>

                      <tr>
                        <td className="py-1 px-2" />
                        <td className="py-1 px-2 font-bold text-slate-900">
                          <span className="inline-block w-6 font-normal text-slate-600">
                            {st.summary.closingDrCr}
                          </span>
                          Closing Balance
                        </td>
                        <td colSpan={2} />
                        <td className="py-1 px-2 text-right font-mono font-semibold">
                          {st.summary.closingDrCr === "Cr" ? fmtInr(st.summary.closingBalance) : ""}
                        </td>
                        <td className="py-1 px-2 text-right font-mono font-semibold">
                          {st.summary.closingDrCr === "Dr" ? fmtInr(st.summary.closingBalance) : ""}
                        </td>
                      </tr>

                      <tr>
                        <td colSpan={4} />
                        <td className="border-t border-b-4 border-double border-slate-900 py-1.5 px-2 text-right font-mono font-extrabold">
                          {fmtInr(grandTotal)}
                        </td>
                        <td className="border-t border-b-4 border-double border-slate-900 py-1.5 px-2 text-right font-mono font-extrabold">
                          {fmtInr(grandTotal)}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Rate-wise CGST / SGST Breakdown */}
              <div className="space-y-2">
                <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-[#094B66]">
                  <FileSpreadsheet className="h-3.5 w-3.5 text-[#F58E26]" />
                  Customer GST Rate Breakdown (Taxable + CGST + SGST)
                </h3>
                <div className="overflow-x-auto rounded-lg border border-slate-200">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-[11px] font-semibold text-slate-600 border-b border-slate-200">
                      <tr>
                        <th className="px-3 py-2">GST Ledger Group</th>
                        <th className="px-3 py-2 text-right">Invoices</th>
                        <th className="px-3 py-2 text-right">Taxable Value</th>
                        <th className="px-3 py-2 text-right">CGST</th>
                        <th className="px-3 py-2 text-right">SGST</th>
                        <th className="px-3 py-2 text-right">Total GST</th>
                        <th className="px-3 py-2 text-right">Total Billed</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {st.gstSummary.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="px-3 py-4 text-center text-slate-400">
                            No sales invoices in the selected period.
                          </td>
                        </tr>
                      ) : (
                        st.gstSummary.map((g) => (
                          <tr key={g.taxPercent}>
                            <td className="px-3 py-2 font-semibold text-[#0F7097]">
                              {Number(g.taxPercent) > 0
                                ? `SALE GST ${g.taxPercent}%`
                                : "0% (Bill of Supply)"}
                            </td>
                            <td className="px-3 py-2 text-right font-mono">{g.invoiceCount}</td>
                            <td className="px-3 py-2 text-right font-mono">₹{fmtInr(g.taxableRs)}</td>
                            <td className="px-3 py-2 text-right font-mono">₹{fmtInr(g.cgstRs)}</td>
                            <td className="px-3 py-2 text-right font-mono">₹{fmtInr(g.sgstRs)}</td>
                            <td className="px-3 py-2 text-right font-mono font-semibold text-[#0F7097]">
                              ₹{fmtInr(g.totalGstRs)}
                            </td>
                            <td className="px-3 py-2 text-right font-mono font-bold">
                              ₹{fmtInr(g.totalBilledRs)}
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

      {/* Search & Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div className="relative w-full sm:w-80">
          <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search customer, GSTIN, or code..."
            className="w-full rounded-xl border border-slate-300 bg-white py-2 pr-3 pl-9 text-xs focus:border-[#0F7097] focus:outline-none"
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              { id: "ALL", label: "All Customers" },
              { id: "GST_RATED", label: "GST Rate > 0%" },
              { id: "GSTIN", label: "Has GSTIN" },
              { id: "GST_BILLED", label: "Has GST Sales" },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilterMode(f.id)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                filterMode === f.id
                  ? "bg-[#0F7097] text-white"
                  : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {/* Customer-wise GST Table */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto print:hidden">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 text-[11px] font-semibold uppercase text-slate-500 border-b border-slate-200">
            <tr>
              <th className="px-4 py-3">Customer &amp; GSTIN</th>
              <th className="px-4 py-3">Default GST %</th>
              <th className="px-4 py-3 text-right">Taxable Value</th>
              <th className="px-4 py-3 text-right">CGST</th>
              <th className="px-4 py-3 text-right">SGST</th>
              <th className="px-4 py-3 text-right">Total GST</th>
              <th className="px-4 py-3 text-right">Total Billed</th>
              <th className="px-4 py-3 text-right">GST Statement</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {ledgerQ.isLoading ? (
              <tr>
                <td colSpan={8} className="px-4 py-8 text-center text-slate-400">
                  Loading customer GST data...
                </td>
              </tr>
            ) : filteredCustomers.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-4 py-8 text-center text-slate-400">
                  No customers match this filter.
                </td>
              </tr>
            ) : (
              filteredCustomers.map((c) => {
                const halfGst = Number(c.totalGst) / 2;
                const isSelected = selectedCustomerId === c.customerId;
                return (
                  <tr
                    key={c.customerId}
                    className={isSelected ? "bg-[#0F7097]/5" : "hover:bg-slate-50/70"}
                  >
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900">
                        {c.businessName || c.name}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {c.code}
                        {c.gstin ? ` · GSTIN: ${c.gstin}` : " · Unregistered"}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <select
                        value={c.defaultTaxPercent ?? "0"}
                        disabled={updateGstMut.isPending}
                        onChange={(e) =>
                          updateGstMut.mutate({
                            customerId: c.customerId,
                            gstPercent: e.target.value,
                          })
                        }
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-[#094B66]"
                      >
                        <option value="0">0% (No GST)</option>
                        <option value="5">5% GST</option>
                        <option value="12">12% GST</option>
                        <option value="18">18% GST</option>
                        <option value="28">28% GST</option>
                      </select>
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-slate-700">
                      ₹{Number(c.totalTaxable).toLocaleString("en-IN")}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-slate-600">
                      ₹{halfGst.toLocaleString("en-IN", { maximumFractionDigits: 2 })}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-slate-600">
                      ₹{halfGst.toLocaleString("en-IN", { maximumFractionDigits: 2 })}
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-semibold text-[#0F7097]">
                      ₹{Number(c.totalGst).toLocaleString("en-IN")}
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-bold text-slate-900">
                      ₹{Number(c.totalInvoiced).toLocaleString("en-IN")}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => setSelectedCustomerId(c.customerId)}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#0F7097] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#0B5675]"
                      >
                        <Printer className="h-3.5 w-3.5" />
                        GST Ledger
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
  );
}

export default function CustomerGstPage() {
  return (
    <CrusherShell title="Customer-wise GST">
      {() => (
        <Suspense
          fallback={
            <div className="py-12 text-center text-sm text-slate-500">
              Loading Customer-wise GST...
            </div>
          }
        >
          <CustomerGstContent />
        </Suspense>
      )}
    </CrusherShell>
  );
}
