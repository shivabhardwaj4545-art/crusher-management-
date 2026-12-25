"use client";

import React, { Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import {
  BookOpen,
  Download,
  ExternalLink,
  Printer,
  RefreshCw,
  Search,
  Wallet,
  X,
} from "lucide-react";
import { BalanceReminderButton } from "@/components/crusher/BalanceReminderButton";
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
  creditLimit: string;
  paymentTermsDays: number;
  openingBalance: string;
  totalTaxable: string;
  totalGst: string;
  totalInvoiced: string;
  cashPaid: string;
  bankPaid: string;
  totalPayments: string;
  totalCreditNotes: string;
  availableAdvance: string;
  outstandingBalance: string;
  overdueAmount: string;
  invoicesCount: number;
  lastActivityDate: string | null;
  ageing: {
    current: string;
    days1To30: string;
    days31To60: string;
    days61To90: string;
    days90Plus: string;
  };
}

interface CustomerLedgerResponse {
  totals: {
    totalOutstandingRs: string;
    totalOverdueRs: string;
    totalAdvancesRs: string;
    totalInvoicedRs?: string;
    totalTaxableRs?: string;
    totalGstRs?: string;
    totalCashPaidRs?: string;
    totalBankPaidRs?: string;
  };
  ledgers: CustomerLedgerRow[];
}

interface CustomerStatementResponse {
  firm: {
    firmName: string;
    address: string;
    contactPhones: string;
    gstin: string | null;
    email: string | null;
  };
  customer: {
    id: string;
    code: string;
    name: string;
    businessName: string | null;
    phone: string | null;
    email: string | null;
    billingAddress: string | null;
    gstin: string | null;
    pan: string | null;
    defaultTaxPercent: string;
    creditLimit: string;
    paymentTermsDays: number;
  };
  period: {
    dateFrom: string | null;
    dateTo: string | null;
  };
  summary: {
    openingBalance: string;
    openingDrCr: string;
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
    closingDrCr: string;
    signedClosingBalance: string;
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
    taxableAmount: string;
    gstAmount: string;
    debit: string;
    credit: string;
    runningBalance: string;
    runningDrCr: "Dr" | "Cr";
  }>;
}

function fmtInr(val: string | number | undefined | null): string {
  return Number(val ?? 0).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function getCurrentFyDates() {
  const now = new Date();
  const y = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
  return { from: `${y}-04-01`, to: `${y + 1}-03-31` };
}

function LedgerInner() {
  const searchParams = useSearchParams();
  const initialCustomerId = searchParams.get("customerId") || "";
  const initialFilter = (searchParams.get("filter") || "").toUpperCase();

  const [search, setSearch] = useState("");
  const [filterMode, setFilterMode] = useState<"ALL" | "DUE" | "GST" | "OVERDUE">(
    initialFilter === "DUE" || initialFilter === "GST" || initialFilter === "OVERDUE"
      ? initialFilter
      : "ALL"
  );
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>(initialCustomerId);
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");

  useEffect(() => {
    if (initialCustomerId) {
      setSelectedCustomerId(initialCustomerId);
    }
  }, [initialCustomerId]);

  useEffect(() => {
    if (initialFilter === "DUE" || initialFilter === "GST" || initialFilter === "OVERDUE") {
      setFilterMode(initialFilter);
    }
  }, [initialFilter]);

  const ledgerQ = useQuery({
    queryKey: ["crusher-customer-ledger"],
    queryFn: () =>
      apiFetch<CustomerLedgerResponse>("/api/v1/crusher/finance/customer-ledger"),
  });

  const statementQ = useQuery({
    queryKey: ["crusher-customer-statement", selectedCustomerId, dateFrom, dateTo],
    enabled: Boolean(selectedCustomerId),
    queryFn: () => {
      const qs = new URLSearchParams();
      if (dateFrom) qs.set("dateFrom", dateFrom);
      if (dateTo) qs.set("dateTo", dateTo);
      const suffix = qs.toString();
      return apiFetch<CustomerStatementResponse>(
        `/api/v1/crusher/finance/customer-ledger/${selectedCustomerId}/statement${
          suffix ? `?${suffix}` : ""
        }`
      );
    },
  });

  const dueLedgers = useMemo(
    () =>
      (ledgerQ.data?.ledgers ?? [])
        .filter((row) => Number(row.outstandingBalance) > 0)
        .sort((a, b) => Number(b.outstandingBalance) - Number(a.outstandingBalance)),
    [ledgerQ.data?.ledgers]
  );

  const filteredLedgers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (ledgerQ.data?.ledgers ?? []).filter((row) => {
      if (filterMode === "DUE" && Number(row.outstandingBalance) <= 0) return false;
      if (filterMode === "OVERDUE" && Number(row.overdueAmount) <= 0) return false;
      if (
        filterMode === "GST" &&
        !(Number(row.defaultTaxPercent) > 0 || Number(row.totalGst) > 0 || Boolean(row.gstin))
      ) {
        return false;
      }
      if (!q) return true;
      return (
        row.name.toLowerCase().includes(q) ||
        (row.businessName ?? "").toLowerCase().includes(q) ||
        row.code.toLowerCase().includes(q) ||
        (row.gstin ?? "").toLowerCase().includes(q) ||
        (row.phone ?? "").toLowerCase().includes(q)
      );
    });
  }, [ledgerQ.data?.ledgers, search, filterMode]);

  const t = ledgerQ.data?.totals;
  const st = statementQ.data;

  const downloadStatementCsv = () => {
    if (!st) return;
    const rows = [
      ["Date", "Particulars", "Detail", "Vch Type", "Vch No", "GST %", "Taxable", "GST Amt", "Debit (INR)", "Credit (INR)", "Balance"],
      [
        st.period.dateFrom || "Opening",
        "Opening Balance",
        "",
        "Opening",
        "",
        "",
        "",
        "",
        st.summary.openingDrCr === "Dr" ? st.summary.openingBalance : "0.00",
        st.summary.openingDrCr === "Cr" ? st.summary.openingBalance : "0.00",
        `${st.summary.openingBalance} ${st.summary.openingDrCr}`,
      ],
      ...st.entries.map((e) => [
        e.date,
        e.particulars,
        e.detail,
        e.vchType,
        e.vchNo,
        e.taxPercent,
        e.taxableAmount,
        e.gstAmount,
        e.debit,
        e.credit,
        `${e.runningBalance} ${e.runningDrCr}`,
      ]),
      [
        st.period.dateTo || "Closing",
        "Closing Balance",
        "",
        "",
        "",
        "",
        st.summary.periodTaxable,
        st.summary.periodGst,
        st.summary.totalDebitSide,
        st.summary.totalCreditSide,
        `${st.summary.closingBalance} ${st.summary.closingDrCr}`,
      ],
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
    a.download = `${st.customer.code}_ledger.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* Header + Quick Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div>
          <h1 className="text-2xl font-bold text-[#094B66]">
            Customer-wise Ledger &amp; Past Data
          </h1>
          <p className="text-sm text-slate-500">
            All past transactions per customer — Opening Balance, Credit Balance (Due), Cash Paid, Bank/UPI Paid &amp; full Ledger Account statements.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/crusher/customer-history"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#0F7097]/30 bg-white px-3 py-2 text-xs font-semibold text-[#0F7097] hover:bg-[#0F7097]/5"
          >
            Customer History (PDF) →
          </Link>
          <Link
            href="/crusher/customer-gst"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#F58E26]/50 bg-[#FFF4E8] px-3 py-2 text-xs font-semibold text-[#B8590B] hover:bg-[#FFE8CE]"
          >
            Customer-wise GST →
          </Link>
          <Link
            href="/crusher/dispatch"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#0F7097]/30 bg-white px-3 py-2 text-xs font-semibold text-[#0F7097] hover:bg-[#0F7097]/5"
          >
            + New Sales Slip
          </Link>
          <Link
            href="/crusher/payments"
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F7097] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0B5675]"
          >
            <Wallet className="h-3.5 w-3.5" />
            Collect Payment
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

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5 print:hidden">
        <div className="rounded-xl border border-slate-200 border-t-4 border-t-[#0F7097] bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Credit Balance (Due)</p>
          <p className="mt-1 text-xl font-bold text-red-700">
            ₹{Number(t?.totalOutstandingRs ?? 0).toLocaleString("en-IN")}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 border-t-4 border-t-[#F58E26] bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Total Sales (incl. GST)</p>
          <p className="mt-1 text-xl font-bold text-slate-900">
            ₹{Number(t?.totalInvoicedRs ?? 0).toLocaleString("en-IN")}
          </p>
          <p className="text-[11px] text-slate-500">
            GST: ₹{Number(t?.totalGstRs ?? 0).toLocaleString("en-IN")}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Total Cash Paid</p>
          <p className="mt-1 text-xl font-bold text-emerald-700">
            ₹{Number(t?.totalCashPaidRs ?? 0).toLocaleString("en-IN")}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Bank / UPI Paid</p>
          <p className="mt-1 text-xl font-bold text-[#0F7097]">
            ₹{Number(t?.totalBankPaidRs ?? 0).toLocaleString("en-IN")}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Overdue Receivables</p>
          <p className="mt-1 text-xl font-bold text-[#B8590B]">
            ₹{Number(t?.totalOverdueRs ?? 0).toLocaleString("en-IN")}
          </p>
        </div>
      </div>

      {/* Selected Customer Full Tally-Style Statement Panel */}
      {selectedCustomerId && (
        <div className="rounded-2xl border-2 border-[#0F7097]/30 bg-white p-5 shadow-md space-y-5">
          {/* Controls bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3 print:hidden">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 text-sm font-bold text-[#094B66]">
                <BookOpen className="h-4 w-4 text-[#F58E26]" />
                Customer Ledger Account
              </span>
              <button
                type="button"
                onClick={() => {
                  const fy = getCurrentFyDates();
                  setDateFrom(fy.from);
                  setDateTo(fy.to);
                }}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
              >
                Current FY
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
                  <Link
                    href={`/crusher/payments?customerId=${st.customer.id}`}
                    className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
                  >
                    + Collect Cash/Bank
                  </Link>
                  <BalanceReminderButton
                    customerId={st.customer.id}
                    customerName={st.customer.businessName || st.customer.name}
                    customerCode={st.customer.code}
                    phone={st.customer.phone}
                    outstandingBalance={
                      st.summary.closingDrCr === "Dr" ? st.summary.closingBalance : "0"
                    }
                    openingBalance={
                      st.summary.openingDrCr === "Dr" ? st.summary.openingBalance : "0"
                    }
                    totalInvoiced={st.summary.periodDebitSales}
                    totalPaid={
                      Number(st.summary.periodCashPaid) + Number(st.summary.periodBankPaid)
                    }
                    creditNotes={st.summary.periodReturns}
                    firm={st.firm}
                    compact={false}
                    label="1-Click Balance Reminder"
                  />
                  <button
                    type="button"
                    onClick={downloadStatementCsv}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <Download className="h-3.5 w-3.5" />
                    CSV
                  </button>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex items-center gap-1 rounded-lg bg-[#0F7097] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#0B5675]"
                  >
                    <Printer className="h-3.5 w-3.5" />
                    Print Ledger
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => setSelectedCustomerId("")}
                className="rounded-lg border border-slate-200 p-1.5 text-slate-500 hover:bg-slate-100"
                title="Close statement"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {statementQ.isLoading || !st ? (
            <div className="py-10 text-center text-xs text-slate-500">
              Loading full customer statement...
            </div>
          ) : (
            <div className="space-y-4">
              {/* Tally-style Header */}
              <div className="flex flex-col items-center border-b border-slate-300 pb-3 text-center">
                <div className="flex items-center gap-3">
                  <img
                    src="/jb-logo.jpg"
                    alt="JB Logo"
                    className="h-11 w-11 rounded-full border border-[#F58E26] bg-white object-contain p-0.5"
                  />
                  <div>
                    <div className="text-base font-extrabold uppercase tracking-wide text-slate-900">
                      {st.firm.firmName}
                    </div>
                    <div className="text-xs text-slate-600">{st.firm.address}</div>
                    <div className="text-[11px] text-slate-500">
                      {st.firm.contactPhones}
                      {st.firm.gstin ? ` • GSTIN: ${st.firm.gstin}` : ""}
                    </div>
                  </div>
                </div>

                <div className="mt-3">
                  <div className="text-sm font-bold uppercase text-[#094B66]">
                    {st.customer.businessName || st.customer.name}
                  </div>
                  <div className="text-xs font-semibold text-slate-700">Ledger Account</div>
                  <div className="text-xs text-slate-600">
                    {[
                      st.customer.billingAddress,
                      st.customer.phone ? `Mob: ${st.customer.phone}` : null,
                      st.customer.gstin ? `GSTIN: ${st.customer.gstin}` : null,
                      Number(st.customer.defaultTaxPercent) > 0
                        ? `Default GST: ${st.customer.defaultTaxPercent}%`
                        : null,
                    ]
                      .filter(Boolean)
                      .join(" • ") || st.customer.code}
                  </div>
                  <div className="mt-1 text-[11px] text-slate-500">
                    {st.period.dateFrom || st.period.dateTo
                      ? `${st.period.dateFrom || "Beginning"} to ${st.period.dateTo || "Today"}`
                      : "All Past Transactions"}
                  </div>
                </div>
              </div>

              {/* Quick Cash vs Bank vs Credit Balance pills */}
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-5 text-xs">
                <div className="rounded-lg bg-slate-50 p-2.5 border border-slate-200">
                  <div className="text-[10px] text-slate-500 uppercase">Opening Balance</div>
                  <div className="font-bold text-slate-900">
                    ₹{fmtInr(st.summary.openingBalance)} {st.summary.openingDrCr}
                  </div>
                </div>
                <div className="rounded-lg bg-slate-50 p-2.5 border border-slate-200">
                  <div className="text-[10px] text-slate-500 uppercase">Sales (Taxable + GST)</div>
                  <div className="font-bold text-slate-900">
                    ₹{fmtInr(st.summary.periodDebitSales)}
                  </div>
                  <div className="text-[10px] text-slate-500">
                    GST: ₹{fmtInr(st.summary.periodGst)}
                  </div>
                </div>
                <div className="rounded-lg bg-emerald-50/70 p-2.5 border border-emerald-200">
                  <div className="text-[10px] text-emerald-700 uppercase">Cash Paid</div>
                  <div className="font-bold text-emerald-800">
                    ₹{fmtInr(st.summary.periodCashPaid)}
                  </div>
                </div>
                <div className="rounded-lg bg-[#0F7097]/5 p-2.5 border border-[#0F7097]/20">
                  <div className="text-[10px] text-[#0F7097] uppercase">Bank / UPI Paid</div>
                  <div className="font-bold text-[#094B66]">
                    ₹{fmtInr(st.summary.periodBankPaid)}
                  </div>
                </div>
                <div className="rounded-lg bg-amber-50 p-2.5 border border-[#F58E26]/40">
                  <div className="text-[10px] text-[#B8590B] uppercase">Closing Credit Bal</div>
                  <div className="font-bold text-red-700">
                    ₹{fmtInr(st.summary.closingBalance)} {st.summary.closingDrCr}
                  </div>
                </div>
              </div>

              {/* Tally Ledger Account Table */}
              <div className="overflow-x-auto border border-slate-300 rounded-lg">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-300 bg-slate-100 text-[11px] font-bold text-slate-700">
                    <tr>
                      <th className="px-3 py-2">Date</th>
                      <th className="px-3 py-2">Particulars</th>
                      <th className="px-3 py-2">Vch Type</th>
                      <th className="px-3 py-2">Vch No.</th>
                      <th className="px-3 py-2 text-right">Debit (₹)</th>
                      <th className="px-3 py-2 text-right">Credit (₹)</th>
                      <th className="px-3 py-2 text-right">Balance</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    <tr className="bg-slate-50/70 font-semibold">
                      <td className="px-3 py-2 font-mono">{st.period.dateFrom || "—"}</td>
                      <td className="px-3 py-2">
                        {st.summary.openingDrCr} &nbsp; Opening Balance
                      </td>
                      <td className="px-3 py-2">—</td>
                      <td className="px-3 py-2">—</td>
                      <td className="px-3 py-2 text-right font-mono">
                        {st.summary.openingDrCr === "Dr" && Number(st.summary.openingBalance) > 0
                          ? fmtInr(st.summary.openingBalance)
                          : ""}
                      </td>
                      <td className="px-3 py-2 text-right font-mono">
                        {st.summary.openingDrCr === "Cr" && Number(st.summary.openingBalance) > 0
                          ? fmtInr(st.summary.openingBalance)
                          : ""}
                      </td>
                      <td className="px-3 py-2 text-right font-mono">
                        {fmtInr(st.summary.openingBalance)} {st.summary.openingDrCr}
                      </td>
                    </tr>

                    {st.entries.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="px-3 py-6 text-center text-slate-400">
                          No sales or payment entries in the selected period.
                        </td>
                      </tr>
                    ) : (
                      st.entries.map((entry, idx) => (
                        <tr key={`${entry.vchNo}-${idx}`} className="hover:bg-slate-50">
                          <td className="px-3 py-2 font-mono whitespace-nowrap">{entry.date}</td>
                          <td className="px-3 py-2">
                            <div className="font-semibold text-slate-900">
                              <span className="mr-1.5 text-[10px] font-bold text-slate-500">
                                {entry.drCr}
                              </span>
                              {entry.particulars}
                            </div>
                            {entry.detail && (
                              <div className="text-[10px] text-slate-500">{entry.detail}</div>
                            )}
                          </td>
                          <td className="px-3 py-2 font-medium text-slate-700">{entry.vchType}</td>
                          <td className="px-3 py-2 font-mono text-slate-600">{entry.vchNo}</td>
                          <td className="px-3 py-2 text-right font-mono font-semibold text-slate-900">
                            {Number(entry.debit) > 0 ? fmtInr(entry.debit) : ""}
                          </td>
                          <td className="px-3 py-2 text-right font-mono font-semibold text-emerald-700">
                            {Number(entry.credit) > 0 ? fmtInr(entry.credit) : ""}
                          </td>
                          <td className="px-3 py-2 text-right font-mono text-slate-700">
                            {fmtInr(entry.runningBalance)} {entry.runningDrCr}
                          </td>
                        </tr>
                      ))
                    )}

                    {/* Subtotal Row */}
                    <tr className="border-t-2 border-slate-300 bg-slate-50 font-semibold">
                      <td colSpan={4} className="px-3 py-2 text-right text-slate-600">
                        Period Totals
                      </td>
                      <td className="px-3 py-2 text-right font-mono">
                        {fmtInr(st.summary.totalDebitSide)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono text-emerald-700">
                        {fmtInr(st.summary.totalCreditSide)}
                      </td>
                      <td className="px-3 py-2" />
                    </tr>

                    {/* Closing Balance Balancing Row (matches Tally reference) */}
                    <tr className="bg-amber-50/70 font-bold text-slate-900">
                      <td className="px-3 py-2" />
                      <td className="px-3 py-2">
                        {st.summary.closingDrCr === "Dr" ? "By" : "To"} &nbsp; Closing Balance
                      </td>
                      <td colSpan={2} className="px-3 py-2" />
                      <td className="px-3 py-2 text-right font-mono">
                        {st.summary.closingDrCr === "Cr" ? fmtInr(st.summary.closingBalance) : ""}
                      </td>
                      <td className="px-3 py-2 text-right font-mono text-red-700">
                        {st.summary.closingDrCr === "Dr" ? fmtInr(st.summary.closingBalance) : ""}
                      </td>
                      <td className="px-3 py-2 text-right font-mono text-red-700">
                        {fmtInr(st.summary.closingBalance)} {st.summary.closingDrCr}
                      </td>
                    </tr>

                    <tr className="border-t-2 border-b-2 border-slate-800 bg-slate-100 font-extrabold text-slate-900">
                      <td colSpan={4} className="px-3 py-2 text-right">
                        Grand Total
                      </td>
                      <td className="px-3 py-2 text-right font-mono">
                        {fmtInr(
                          Math.max(
                            Number(st.summary.totalDebitSide),
                            Number(st.summary.totalCreditSide)
                          )
                        )}
                      </td>
                      <td className="px-3 py-2 text-right font-mono">
                        {fmtInr(
                          Math.max(
                            Number(st.summary.totalDebitSide),
                            Number(st.summary.totalCreditSide)
                          )
                        )}
                      </td>
                      <td className="px-3 py-2" />
                    </tr>
                  </tbody>
                </table>
              </div>

              {/* Customer-wise GST Breakdown Table */}
              {st.gstSummary.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[#094B66]">
                    Customer GST Summary
                  </h3>
                  <div className="overflow-x-auto rounded-lg border border-slate-200">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 text-[11px] font-semibold text-slate-600">
                        <tr>
                          <th className="px-3 py-2">GST Rate</th>
                          <th className="px-3 py-2 text-right">Invoices</th>
                          <th className="px-3 py-2 text-right">Taxable Value</th>
                          <th className="px-3 py-2 text-right">CGST</th>
                          <th className="px-3 py-2 text-right">SGST</th>
                          <th className="px-3 py-2 text-right">Total GST</th>
                          <th className="px-3 py-2 text-right">Total Billed</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {st.gstSummary.map((g) => (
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
                            <td className="px-3 py-2 text-right font-mono font-semibold">
                              ₹{fmtInr(g.totalGstRs)}
                            </td>
                            <td className="px-3 py-2 text-right font-mono font-bold">
                              ₹{fmtInr(g.totalBilledRs)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Customers With Pending Balance Due List */}
      {dueLedgers.length > 0 && (
        <div className="rounded-xl border border-red-200 bg-red-50/50 p-4 space-y-3 print:hidden">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-red-800">
                Customers With Balance to be Paid ({dueLedgers.length})
              </h2>
              <p className="text-xs text-red-700/80">
                Listed highest pending balance first — only customers who owe a balance appear here.
              </p>
            </div>
            <span className="rounded-full bg-red-600 px-3 py-1 text-xs font-bold text-white">
              Total Due: ₹{Number(t?.totalOutstandingRs ?? 0).toLocaleString("en-IN")}
            </span>
          </div>
          <div className="overflow-x-auto rounded-lg border border-red-200 bg-white">
            <table className="w-full text-left text-xs">
              <thead className="bg-red-50 text-[11px] font-semibold uppercase text-red-800 border-b border-red-200">
                <tr>
                  <th className="px-3 py-2">Customer</th>
                  <th className="px-3 py-2 text-right">Cash Paid</th>
                  <th className="px-3 py-2 text-right">Bank / UPI Paid</th>
                  <th className="px-3 py-2 text-right">Pending Balance</th>
                  <th className="px-3 py-2 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-red-100">
                {dueLedgers.map((d) => (
                  <tr key={d.customerId} className="hover:bg-red-50/40">
                    <td className="px-3 py-2">
                      <div className="font-semibold text-slate-900">{d.name}</div>
                      <div className="text-[11px] text-slate-500">
                        {d.code}
                        {d.phone ? ` · ${d.phone}` : ""}
                      </div>
                    </td>
                    <td className="px-3 py-2 text-right font-mono text-emerald-700">
                      ₹{Number(d.cashPaid).toLocaleString("en-IN")}
                    </td>
                    <td className="px-3 py-2 text-right font-mono text-[#0F7097]">
                      ₹{Number(d.bankPaid).toLocaleString("en-IN")}
                    </td>
                    <td className="px-3 py-2 text-right font-mono font-bold text-red-700">
                      ₹{Number(d.outstandingBalance).toLocaleString("en-IN")}
                    </td>
                    <td className="px-3 py-2 text-right space-x-1.5 whitespace-nowrap">
                      <BalanceReminderButton
                        customerId={d.customerId}
                        customerName={d.name}
                        customerCode={d.code}
                        phone={d.phone}
                        outstandingBalance={d.outstandingBalance}
                        openingBalance={d.openingBalance}
                        totalInvoiced={d.totalInvoiced}
                        totalPaid={d.totalPayments}
                        creditNotes={d.totalCreditNotes}
                        label="Remind"
                      />
                      <button
                        type="button"
                        onClick={() => setSelectedCustomerId(d.customerId)}
                        className="rounded border border-red-300 bg-red-50 px-2.5 py-1 text-[11px] font-semibold text-red-800 hover:bg-red-100"
                      >
                        Full Ledger
                      </button>
                      <Link
                        href={`/crusher/payments?customerId=${d.customerId}`}
                        className="inline-block rounded bg-[#0F7097] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#0B5675]"
                      >
                        Collect
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Search & Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div className="relative w-full sm:w-80">
          <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search customer, GSTIN, phone, or code..."
            className="w-full rounded-xl border border-slate-300 bg-white py-2 pr-3 pl-9 text-xs focus:border-[#0F7097] focus:outline-none"
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              { id: "ALL", label: "All Customers" },
              { id: "DUE", label: "Has Credit Balance" },
              { id: "GST", label: "GST Customers" },
              { id: "OVERDUE", label: "Overdue" },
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

      {/* Customer-wise Summary Ledger Table */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto print:hidden">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 text-[11px] font-semibold uppercase text-slate-500 border-b border-slate-200">
            <tr>
              <th className="px-4 py-3">Customer &amp; GSTIN</th>
              <th className="px-4 py-3 text-center">GST %</th>
              <th className="px-4 py-3 text-right">Opening</th>
              <th className="px-4 py-3 text-right">Sales (w/ GST)</th>
              <th className="px-4 py-3 text-right">Cash Paid</th>
              <th className="px-4 py-3 text-right">Bank / UPI Paid</th>
              <th className="px-4 py-3 text-right">Credit Balance</th>
              <th className="px-4 py-3 text-right">Ledger &amp; Print</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {ledgerQ.isLoading ? (
              <tr>
                <td colSpan={8} className="px-4 py-8 text-center text-slate-400">
                  Loading customer ledgers...
                </td>
              </tr>
            ) : filteredLedgers.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-4 py-8 text-center text-slate-400">
                  No matching customers found.
                </td>
              </tr>
            ) : (
              filteredLedgers.map((l) => {
                const isSelected = selectedCustomerId === l.customerId;
                return (
                  <tr
                    key={l.customerId}
                    className={
                      isSelected ? "bg-[#0F7097]/5" : "hover:bg-slate-50/70"
                    }
                  >
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900">
                        {l.name}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {l.code}
                        {l.gstin ? ` · GSTIN: ${l.gstin}` : ""}
                        {l.phone ? ` · ${l.phone}` : ""}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-center">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                          Number(l.defaultTaxPercent) > 0
                            ? "bg-[#0F7097]/10 text-[#0F7097]"
                            : "bg-slate-100 text-slate-600"
                        }`}
                      >
                        {l.defaultTaxPercent}%
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-slate-600">
                      ₹{Number(l.openingBalance).toLocaleString("en-IN")}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="font-mono font-semibold text-slate-900">
                        ₹{Number(l.totalInvoiced).toLocaleString("en-IN")}
                      </div>
                      {Number(l.totalGst) > 0 && (
                        <div className="text-[10px] text-[#0F7097]">
                          GST: ₹{Number(l.totalGst).toLocaleString("en-IN")}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-semibold text-emerald-700">
                      ₹{Number(l.cashPaid).toLocaleString("en-IN")}
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-semibold text-[#0F7097]">
                      ₹{Number(l.bankPaid).toLocaleString("en-IN")}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <span
                        className={`font-mono font-bold ${
                          Number(l.outstandingBalance) > 0
                            ? "text-red-700"
                            : "text-emerald-700"
                        }`}
                      >
                        ₹{Number(l.outstandingBalance).toLocaleString("en-IN")}
                      </span>
                      {Number(l.totalCreditNotes) > 0 && (
                        <div className="text-[10px] text-slate-400">
                          Ret: ₹{Number(l.totalCreditNotes).toLocaleString("en-IN")}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right space-x-1.5 whitespace-nowrap">
                      {Number(l.outstandingBalance) > 0 && (
                        <BalanceReminderButton
                          customerId={l.customerId}
                          customerName={l.name}
                          customerCode={l.code}
                          phone={l.phone}
                          outstandingBalance={l.outstandingBalance}
                          openingBalance={l.openingBalance}
                          totalInvoiced={l.totalInvoiced}
                          totalPaid={l.totalPayments}
                          creditNotes={l.totalCreditNotes}
                          label="Remind"
                        />
                      )}
                      <button
                        type="button"
                        onClick={() => setSelectedCustomerId(l.customerId)}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#F58E26]/50 bg-[#FFF4E8] px-3 py-1.5 text-[11px] font-semibold text-[#B8590B] hover:bg-[#FFE8CE]"
                      >
                        <BookOpen className="h-3.5 w-3.5" />
                        Full Ledger
                        <ExternalLink className="h-3 w-3" />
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

export default function CustomerLedgerPage() {
  return (
    <CrusherShell title="Customer Ledger & GST">
      {() => (
        <Suspense
          fallback={
            <div className="p-6 text-xs text-slate-500">
              Loading Customer Ledger &amp; GST...
            </div>
          }
        >
          <LedgerInner />
        </Suspense>
      )}
    </CrusherShell>
  );
}
