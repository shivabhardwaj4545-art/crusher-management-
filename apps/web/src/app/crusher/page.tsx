"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Factory,
  FileSpreadsheet,
  Fuel,
  Percent,
  PlusCircle,
  RefreshCw,
  Settings,
  Truck,
  Users,
  Wallet,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  CrusherShell,
  canAccessCrusherRoute,
  hasCrusherPermission,
  type CrusherMeUser,
} from "@/components/crusher/CrusherShell";
import { apiFetch } from "@/lib/api";

interface ExecutiveDashboardData {
  financial: {
    todaySalesRs: string;
    todayCollectionsRs: string;
    todayPurchasesRs: string;
    todayExpensesRs: string;
    monthlySalesRs: string;
    monthlyExpensesRs: string;
    outstandingCustomerRs: string;
    outstandingSupplierRs: string;
    estimatedOperatingProfitRs: string;
    cashCollectionsRs: string;
    bankCollectionsRs: string;
    openAdvancesRs?: string;
    unpaidSalaryRs?: string;
    paidSalaryMonthRs?: string;
  };
  operational: {
    rawReceivedTodayQty: string;
    ownSourceReceivedTodayQty: string;
    productionTodayQty: string;
    finishedSoldTodayQty: string;
    rawStockQty?: string;
    finishedStockQty?: string;
    dispatchTripsToday: number;
    uniqueTrucksDispatchedToday: number;
    activeVehiclesCount: number;
    totalTripsAll: number;
    totalKmTravelled: string;
    dieselPurchasedTodayL: string;
    dieselIssuedTodayL: string;
    availableDieselL: string;
    crusherRunningHours?: string;
    dgRunningHours: string;
    excavatorRunningHours: string;
    employeesTotal: number;
    employeesPresentToday: number;
    staffLoginsCount?: number;
    pendingRateApprovals: number;
  };
  charts: {
    dailySalesTrend: Array<{ date: string; sales: number; collections: number }>;
    materialWiseSales: Array<{ name: string; qty: number; value: number }>;
    materialWiseProduction: Array<{ name: string; qty: number }>;
    purchaseSourceDistribution: Array<{ mode: string; amount: number }>;
    expenseCategoryDistribution: Array<{ category: string; amount: number }>;
  };
  alerts: Array<{ severity: string; title: string; href: string }>;
  recentActivity?: Array<{
    type: string;
    department: string;
    title: string;
    detail: string;
    amountRs: string;
    date: string;
    href: string;
  }>;
}

interface PlantOption {
  id: string;
  code: string;
  name: string;
}

function DashboardInner() {
  const [plantId, setPlantId] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");

  const plantsQ = useQuery({
    queryKey: ["crusher-plants"],
    queryFn: () => apiFetch<PlantOption[]>("/api/v1/crusher-master/plants"),
  });

  const dashQ = useQuery({
    queryKey: ["crusher-executive-dash", plantId, dateFrom, dateTo],
    queryFn: () => {
      const params = new URLSearchParams();
      if (plantId) params.set("crusherPlantId", plantId);
      if (dateFrom) params.set("dateFrom", dateFrom);
      if (dateTo) params.set("dateTo", dateTo);
      const qs = params.toString();
      return apiFetch<ExecutiveDashboardData>(
        `/api/v1/crusher/hub/dashboard${qs ? `?${qs}` : ""}`
      );
    },
  });

  const ledgerQ = useQuery({
    queryKey: ["crusher-customer-ledger"],
    queryFn: () =>
      apiFetch<{
        totals: { totalOutstandingRs: string };
        ledgers: Array<{
          customerId: string;
          code: string;
          name: string;
          phone: string | null;
          cashPaid: string;
          bankPaid: string;
          outstandingBalance: string;
        }>;
      }>("/api/v1/crusher/finance/customer-ledger"),
  });

  const dueCustomers = (ledgerQ.data?.ledgers ?? [])
    .filter((l) => Number(l.outstandingBalance) > 0)
    .sort((a, b) => Number(b.outstandingBalance) - Number(a.outstandingBalance));

  const f = dashQ.data?.financial;
  const o = dashQ.data?.operational;
  const charts = dashQ.data?.charts;
  const alerts = dashQ.data?.alerts ?? [];
  const recentActivity = dashQ.data?.recentActivity ?? [];

  return (
    <div className="space-y-6">
      {/* Header & Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Crusher Department — Executive Operations Dashboard
          </h1>
          <p className="text-xs text-slate-500">
            Real-time financial, sourcing, production, dispatch, fleet, fuel, machinery & compliance control tower.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={plantId}
            onChange={(e) => setPlantId(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
          >
            <option value="">All Crusher Plants</option>
            {(plantsQ.data ?? []).map((p) => (
              <option key={p.id} value={p.id}>
                {p.code} — {p.name}
              </option>
            ))}
          </select>
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs"
          />
          <input
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs"
          />
          <button
            onClick={() => dashQ.refetch()}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
          <Link
            href="/crusher/access"
            className="inline-flex items-center gap-1 rounded-lg border border-[#F58E26]/50 bg-[#FFF4E8] px-3 py-1.5 text-xs font-medium text-[#B8590B] hover:bg-[#FFE8CE]"
          >
            Staff Logins ({o?.staffLoginsCount ?? 0})
          </Link>
          <Link
            href="/crusher/settings"
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Settings className="h-3.5 w-3.5" />
            Config
          </Link>
        </div>
      </div>

      {/* Big Dedicated Quick-Access Buttons */}
      <div className="space-y-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Link
            href="/crusher/customer-ledger"
            className="group flex flex-col justify-between rounded-2xl border-2 border-[#0F7097] bg-gradient-to-br from-[#073D54] via-[#0B5675] to-[#0F7097] p-4 text-white shadow-sm transition hover:shadow-md"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/15 text-[#FFD09B]">
                <BookOpen className="h-5 w-5" />
              </div>
              <span className="rounded-full bg-[#F58E26] px-2.5 py-0.5 text-[11px] font-bold text-white">
                Due ₹{Number(f?.outstandingCustomerRs ?? 0).toLocaleString("en-IN")}
              </span>
            </div>
            <div className="mt-3">
              <div className="flex items-center justify-between gap-2 text-base font-bold">
                <span>1. Customer-wise Ledger</span>
                <ArrowRight className="h-4 w-4 shrink-0 transition group-hover:translate-x-0.5" />
              </div>
              <p className="mt-1 text-xs text-sky-100">
                All past data, Credit Balance, Cash Paid, Bank/UPI Paid &amp; full statement
              </p>
            </div>
          </Link>

          <Link
            href="/crusher/customer-gst"
            className="group flex flex-col justify-between rounded-2xl border-2 border-[#F58E26] bg-[#FFF8F1] p-4 shadow-xs transition hover:bg-[#FFEEDF] hover:shadow-md"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#F58E26] text-white">
                <Percent className="h-5 w-5" />
              </div>
              <span className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-bold text-[#B8590B] border border-[#F58E26]/40">
                Tally Format
              </span>
            </div>
            <div className="mt-3">
              <div className="flex items-center justify-between gap-2 text-base font-bold text-slate-900 group-hover:text-[#094B66]">
                <span>2. Customer-wise GST</span>
                <ArrowRight className="h-4 w-4 shrink-0 text-[#B8590B] transition group-hover:translate-x-0.5" />
              </div>
              <p className="mt-1 text-xs text-slate-600">
                Customer GST % (0%–28%), CGST/SGST &amp; Tally GST Ledger Account print
              </p>
            </div>
          </Link>

          <Link
            href="/crusher/dispatch"
            className="group flex flex-col justify-between rounded-2xl border-2 border-[#0F7097]/30 bg-white p-4 shadow-xs transition hover:border-[#0F7097] hover:bg-[#0F7097]/5"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#0F7097]/10 text-[#0F7097]">
                <Truck className="h-5 w-5" />
              </div>
              <span className="rounded-full bg-[#0F7097]/10 px-2.5 py-0.5 text-[11px] font-bold text-[#0F7097]">
                Save &amp; Print
              </span>
            </div>
            <div className="mt-3">
              <div className="flex items-center justify-between gap-2 text-base font-bold text-slate-900 group-hover:text-[#0F7097]">
                <span>Sales Slip &amp; Dispatch</span>
                <ArrowRight className="h-4 w-4 shrink-0 text-[#0F7097] transition group-hover:translate-x-0.5" />
              </div>
              <p className="mt-1 text-xs text-slate-600">
                Post weighbridge/cft slip with auto customer GST &amp; Cash/UPI/Credit
              </p>
            </div>
          </Link>

          <Link
            href="/crusher/payments"
            className="group flex flex-col justify-between rounded-2xl border-2 border-emerald-500/35 bg-white p-4 shadow-xs transition hover:border-emerald-600 hover:bg-emerald-50/50"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700">
                <Wallet className="h-5 w-5" />
              </div>
              <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700">
                Receipts
              </span>
            </div>
            <div className="mt-3">
              <div className="flex items-center justify-between gap-2 text-base font-bold text-slate-900 group-hover:text-emerald-800">
                <span>Collect Payment (Cash / UPI)</span>
                <ArrowRight className="h-4 w-4 shrink-0 text-emerald-700 transition group-hover:translate-x-0.5" />
              </div>
              <p className="mt-1 text-xs text-slate-600">
                Record customer Cash, UPI &amp; Bank receipts; syncs with Ledger
              </p>
            </div>
          </Link>
        </div>

        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
          {[
            { label: "Customer History (PDF)", href: "/crusher/customer-history", icon: FileSpreadsheet },
            { label: "Customer Master", href: "/crusher/customers", icon: Users },
            { label: "Sales Register", href: "/crusher/sales", icon: FileSpreadsheet },
            { label: "New Purchase / Sourcing", href: "/crusher/purchases", icon: PlusCircle },
            { label: "Record Production", href: "/crusher/production", icon: Factory },
            { label: "Issue Diesel / Fuel", href: "/crusher/fuel", icon: Fuel },
          ].map((q) => (
            <Link
              key={q.href}
              href={q.href}
              className="flex items-center justify-center gap-2 rounded-xl border border-[#0F7097]/25 bg-white px-3.5 py-3 text-xs font-bold text-[#094B66] shadow-xs transition hover:border-[#0F7097] hover:bg-[#0F7097] hover:text-white"
            >
              <q.icon className="h-4 w-4 shrink-0" />
              <span className="truncate">{q.label}</span>
            </Link>
          ))}
        </div>
      </div>

      {/* Customers With Pending Balance to be Paid */}
      {dueCustomers.length > 0 && (
        <div className="rounded-2xl border border-red-200 bg-white p-4 shadow-xs space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-red-800">
                Customers With Pending Balance to be Paid ({dueCustomers.length})
              </h2>
              <p className="text-xs text-slate-500">
                Customers who currently have pending balance due (sorted highest first).
              </p>
            </div>
            <Link
              href="/crusher/customer-ledger?filter=DUE"
              className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700"
            >
              Open Due Ledger ({dueCustomers.length}) →
            </Link>
          </div>
          <div className="overflow-x-auto rounded-xl border border-red-100">
            <table className="w-full text-left text-xs">
              <thead className="bg-red-50/70 text-[11px] font-semibold uppercase text-red-900 border-b border-red-100">
                <tr>
                  <th className="px-3 py-2">Customer</th>
                  <th className="px-3 py-2 text-right">Cash Paid</th>
                  <th className="px-3 py-2 text-right">Bank / UPI Paid</th>
                  <th className="px-3 py-2 text-right">Balance to be Paid</th>
                  <th className="px-3 py-2 text-right">Quick Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {dueCustomers.slice(0, 8).map((c) => (
                  <tr key={c.customerId} className="hover:bg-red-50/30">
                    <td className="px-3 py-2">
                      <div className="font-semibold text-slate-900">{c.name}</div>
                      <div className="text-[11px] text-slate-500">
                        {c.code}
                        {c.phone ? ` · ${c.phone}` : ""}
                      </div>
                    </td>
                    <td className="px-3 py-2 text-right font-mono text-emerald-700">
                      ₹{Number(c.cashPaid).toLocaleString("en-IN")}
                    </td>
                    <td className="px-3 py-2 text-right font-mono text-[#0F7097]">
                      ₹{Number(c.bankPaid).toLocaleString("en-IN")}
                    </td>
                    <td className="px-3 py-2 text-right font-mono font-bold text-red-700">
                      ₹{Number(c.outstandingBalance).toLocaleString("en-IN")}
                    </td>
                    <td className="px-3 py-2 text-right space-x-1.5 whitespace-nowrap">
                      <Link
                        href={`/crusher/customer-ledger?customerId=${c.customerId}`}
                        className="inline-block rounded border border-red-200 bg-red-50 px-2.5 py-1 text-[11px] font-semibold text-red-800 hover:bg-red-100"
                      >
                        Ledger
                      </Link>
                      <Link
                        href={`/crusher/payments?customerId=${c.customerId}`}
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

      {/* Actionable Alerts */}
      {alerts.length > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 space-y-2">
          <div className="flex items-center gap-2 text-xs font-bold uppercase text-amber-900">
            <AlertTriangle className="h-4 w-4 text-amber-600" />
            Actionable Alerts ({alerts.length})
          </div>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {alerts.map((a, idx) => (
              <Link
                key={idx}
                href={a.href}
                className={`flex items-center justify-between rounded-lg border px-3 py-2 text-xs font-medium transition ${
                  a.severity === "critical"
                    ? "border-red-200 bg-red-50 text-red-800 hover:bg-red-100"
                    : "border-amber-200 bg-white text-amber-900 hover:bg-amber-100/60"
                }`}
              >
                <span>{a.title}</span>
                <ArrowRight className="h-3.5 w-3.5 shrink-0" />
              </Link>
            ))}
          </div>
        </div>
      )}

      {/* 4.1 Financial KPIs */}
      <div>
        <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2.5">
          Financial Overview (Sales vs Actual Collections)
        </h2>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
          <Link href="/crusher/sales" className="rounded-xl border border-slate-200 bg-white p-3.5 hover:border-amber-400">
            <div className="text-xs text-slate-500">Sales (Dispatched)</div>
            <div className="mt-1 text-xl font-bold text-slate-900">
              ₹{Number(f?.todaySalesRs ?? 0).toLocaleString("en-IN")}
            </div>
          </Link>
          <Link href="/crusher/payments" className="rounded-xl border border-slate-200 bg-white p-3.5 hover:border-amber-400">
            <div className="text-xs text-slate-500">Collections</div>
            <div className="mt-1 text-xl font-bold text-emerald-700">
              ₹{Number(f?.todayCollectionsRs ?? 0).toLocaleString("en-IN")}
            </div>
            <div className="text-[11px] text-slate-400">
              Cash ₹{Number(f?.cashCollectionsRs ?? 0).toLocaleString("en-IN")} · Bank/UPI ₹
              {Number(f?.bankCollectionsRs ?? 0).toLocaleString("en-IN")}
            </div>
          </Link>
          <Link href="/crusher/purchases" className="rounded-xl border border-slate-200 bg-white p-3.5 hover:border-amber-400">
            <div className="text-xs text-slate-500">Sourcing / Purchases</div>
            <div className="mt-1 text-xl font-bold text-slate-900">
              ₹{Number(f?.todayPurchasesRs ?? 0).toLocaleString("en-IN")}
            </div>
          </Link>
          <Link href="/crusher/customer-ledger" className="rounded-xl border border-slate-200 bg-white p-3.5 hover:border-amber-400">
            <div className="text-xs text-slate-500">Customer Udhari</div>
            <div className="mt-1 text-xl font-bold text-red-700">
              ₹{Number(f?.outstandingCustomerRs ?? 0).toLocaleString("en-IN")}
            </div>
          </Link>
          <Link href="/crusher/purchase-payments" className="rounded-xl border border-slate-200 bg-white p-3.5 hover:border-amber-400">
            <div className="text-xs text-slate-500">Supplier Payables</div>
            <div className="mt-1 text-xl font-bold text-amber-700">
              ₹{Number(f?.outstandingSupplierRs ?? 0).toLocaleString("en-IN")}
            </div>
            <div className="text-[11px] text-slate-500">
              Salary Due: ₹{Number(f?.unpaidSalaryRs ?? 0).toLocaleString("en-IN")}
            </div>
          </Link>
          <Link href="/crusher/profitability" className="rounded-xl border border-slate-200 bg-white p-3.5 hover:border-amber-400">
            <div className="text-xs text-slate-500">Monthly Revenue / Margin</div>
            <div className="mt-1 text-xl font-bold text-slate-900">
              ₹{Number(f?.monthlySalesRs ?? 0).toLocaleString("en-IN")}
            </div>
            <div className="text-[11px] text-slate-500">
              Est. Op Margin: ₹
              {Number(f?.estimatedOperatingProfitRs ?? 0).toLocaleString("en-IN")}
            </div>
          </Link>
        </div>
      </div>

      {/* 4.2 Operational KPIs */}
      <div>
        <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2.5">
          Operational Pulse Today
        </h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
          <Link href="/crusher/purchases" className="rounded-xl border border-slate-200 bg-white p-3.5 hover:border-amber-400">
            <div className="text-xs text-slate-500">Raw Received</div>
            <div className="mt-1 text-lg font-bold text-slate-900">
              {o?.rawReceivedTodayQty ?? "0"}
            </div>
            <div className="text-[11px] text-slate-500">
              Own Source: {o?.ownSourceReceivedTodayQty ?? "0"}
            </div>
          </Link>
          <Link href="/crusher/production" className="rounded-xl border border-slate-200 bg-white p-3.5 hover:border-amber-400">
            <div className="text-xs text-slate-500">Production Output</div>
            <div className="mt-1 text-lg font-bold text-emerald-700">
              {o?.productionTodayQty ?? "0"}
            </div>
          </Link>
          <Link href="/crusher/finished-inventory" className="rounded-xl border border-slate-200 bg-white p-3.5 hover:border-amber-400">
            <div className="text-xs text-slate-500">Yard Stock (Raw / Ready)</div>
            <div className="mt-1 text-lg font-bold text-slate-900">
              {Number(o?.rawStockQty ?? 0).toFixed(0)} / {Number(o?.finishedStockQty ?? 0).toFixed(0)}
            </div>
            <div className="text-[11px] text-slate-500">Live inventory balance</div>
          </Link>
          <Link href="/crusher/sales" className="rounded-xl border border-slate-200 bg-white p-3.5 hover:border-amber-400">
            <div className="text-xs text-slate-500">Trucks / Trips</div>
            <div className="mt-1 text-lg font-bold text-slate-900">
              {o?.uniqueTrucksDispatchedToday ?? 0} trucks / {o?.dispatchTripsToday ?? 0} trips
            </div>
            <div className="text-[11px] text-slate-500">
              Qty Sold: {o?.finishedSoldTodayQty ?? "0"}
            </div>
          </Link>
          <Link href="/crusher/fuel" className="rounded-xl border border-slate-200 bg-white p-3.5 hover:border-amber-400">
            <div className="text-xs text-slate-500">Diesel Available</div>
            <div className="mt-1 text-lg font-bold text-amber-700">
              {o?.availableDieselL ?? "0"} L
            </div>
            <div className="text-[11px] text-slate-500">
              Issued: {o?.dieselIssuedTodayL ?? "0"} L
            </div>
          </Link>
          <Link href="/crusher/machinery" className="rounded-xl border border-slate-200 bg-white p-3.5 hover:border-amber-400">
            <div className="text-xs text-slate-500">Plant / Exc / DG Hrs</div>
            <div className="mt-1 text-lg font-bold text-slate-900">
              {o?.crusherRunningHours ?? "0"} / {o?.excavatorRunningHours ?? "0"} / {o?.dgRunningHours ?? "0"}h
            </div>
          </Link>
          <Link href="/crusher/employees" className="rounded-xl border border-slate-200 bg-white p-3.5 hover:border-amber-400">
            <div className="text-xs text-slate-500">Staff Present Today</div>
            <div className="mt-1 text-lg font-bold text-slate-900">
              {o?.employeesPresentToday ?? 0} / {o?.employeesTotal ?? 0}
            </div>
            <div className="text-[11px] text-amber-700">
              Advances: ₹{Number(f?.openAdvancesRs ?? 0).toLocaleString("en-IN")}
            </div>
          </Link>
        </div>
      </div>

      {/* 4.3 Live Charts */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <h3 className="text-sm font-semibold text-slate-800 mb-3">
            Daily Sales vs Collections Trend (₹)
          </h3>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={charts?.dailySalesTrend ?? []}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip />
                <Bar dataKey="sales" name="Dispatched Sales ₹" fill="#d97706" />
                <Bar dataKey="collections" name="Collections ₹" fill="#059669" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <h3 className="text-sm font-semibold text-slate-800 mb-3">
            Material-wise Production Output
          </h3>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={charts?.materialWiseProduction ?? []}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip />
                <Bar dataKey="qty" name="Produced Qty" fill="#0f766e" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>
      {/* 4.4 Live Sub-Department Activity Feed */}
      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <div className="mb-3 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-slate-800">
              Live Sub-Department Activity
            </h3>
            <p className="text-xs text-slate-500">
              Latest entries updated by Procurement, Production, Sales & Accounts staff.
            </p>
          </div>
          <Link href="/crusher/reports" className="text-xs font-semibold text-amber-700 hover:underline">
            View Reports →
          </Link>
        </div>
        {recentActivity.length === 0 ? (
          <p className="text-xs text-slate-500 py-4 text-center">
            No crusher department activity recorded yet.
          </p>
        ) : (
          <div className="divide-y divide-slate-100">
            {recentActivity.map((item, idx) => (
              <Link
                key={`${item.type}-${idx}`}
                href={item.href}
                className="flex items-center justify-between gap-3 py-2.5 px-2 rounded-lg hover:bg-slate-50"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-700">
                      {item.department}
                    </span>
                    <span className="truncate text-xs font-semibold text-slate-900">
                      {item.title}
                    </span>
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-500">
                    {item.detail} • {item.date}
                  </div>
                </div>
                <div className="shrink-0 text-right">
                  <div className="text-xs font-bold text-slate-900">
                    ₹{Number(item.amountRs).toLocaleString("en-IN")}
                  </div>
                </div>
              </Link>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

interface QuickPortalCard {
  title: string;
  subtitle: string;
  href: string;
  resource: string;
  action: string;
}

const SUB_DEPT_CARDS: QuickPortalCard[] = [
  {
    title: "Purchases & Sourcing",
    subtitle: "Record boulder/soling purchases & supplier shipments",
    href: "/crusher/purchases",
    resource: "sourcing",
    action: "read",
  },
  {
    title: "Own Source Master",
    subtitle: "Log material extracted from owned/leased quarries",
    href: "/crusher/sources",
    resource: "sources",
    action: "read",
  },
  {
    title: "Supplier Master",
    subtitle: "View & update raw material suppliers",
    href: "/crusher/suppliers",
    resource: "parties",
    action: "read",
  },
  {
    title: "Purchase Payments & Ledger",
    subtitle: "Check supplier bills & record payments",
    href: "/crusher/purchase-payments",
    resource: "sourcing",
    action: "read",
  },
  {
    title: "Crusher Production",
    subtitle: "Enter daily raw material used, aggregates produced & diesel",
    href: "/crusher/production",
    resource: "production",
    action: "read",
  },
  {
    title: "Raw Material Inventory",
    subtitle: "View live raw material & boulder yard stock",
    href: "/crusher/raw-inventory",
    resource: "inventory",
    action: "read",
  },
  {
    title: "Finished Goods Inventory",
    subtitle: "Check 6mm, 10mm, 20mm & dust ready stock",
    href: "/crusher/finished-inventory",
    resource: "inventory",
    action: "read",
  },
  {
    title: "Stock Adjustments",
    subtitle: "Update physical yard stock corrections",
    href: "/crusher/stock-adjustments",
    resource: "inventory",
    action: "manage",
  },
  {
    title: "Loading & Dispatch (Sales Slip)",
    subtitle: "Create & print customer sales slips",
    href: "/crusher/dispatch",
    resource: "dispatches",
    action: "read",
  },
  {
    title: "Sales Register",
    subtitle: "View all past slips & dispatch history",
    href: "/crusher/sales",
    resource: "dispatches",
    action: "read",
  },
  {
    title: "Customer Master",
    subtitle: "View & update customer details",
    href: "/crusher/customers",
    resource: "parties",
    action: "read",
  },
  {
    title: "Vehicles & Trips",
    subtitle: "Manage trucks, drivers & transport trips",
    href: "/crusher/vehicles",
    resource: "fleet",
    action: "read",
  },
  {
    title: "Machinery & Running Logs",
    subtitle: "Log excavator, DG set & crusher hours",
    href: "/crusher/machinery",
    resource: "machinery",
    action: "read",
  },
  {
    title: "Repairs & Maintenance",
    subtitle: "Record repairs, oil changes & service costs",
    href: "/crusher/maintenance",
    resource: "fleet",
    action: "read",
  },
  {
    title: "Vehicle Documents",
    subtitle: "Track insurance, PUC, fitness & permits",
    href: "/crusher/vehicle-documents",
    resource: "fleet",
    action: "read",
  },
  {
    title: "GPS Tracking",
    subtitle: "View live vehicle trackers & geofences",
    href: "/crusher/gps",
    resource: "fleet",
    action: "read",
  },
  {
    title: "Fuel Management",
    subtitle: "Track diesel tank stock, purchases & fuel issues",
    href: "/crusher/fuel",
    resource: "fuel",
    action: "read",
  },
  {
    title: "Payment Collection",
    subtitle: "Record cash / UPI / bank receipts from customers",
    href: "/crusher/payments",
    resource: "finance",
    action: "create",
  },
  {
    title: "Customer-wise Ledger",
    subtitle: "All past data, Credit Balance, Cash Paid, Bank/UPI Paid & statements",
    href: "/crusher/customer-ledger",
    resource: "finance",
    action: "read",
  },
  {
    title: "Customer-wise GST",
    subtitle: "Customer GST % (0%–28%), CGST/SGST & Tally GST Ledger Account print",
    href: "/crusher/customer-gst",
    resource: "finance",
    action: "read",
  },
  {
    title: "Customer History & PDF",
    subtitle: "Search by customer name or slip # and download complete PDF history",
    href: "/crusher/customer-history",
    resource: "finance",
    action: "read",
  },
  {
    title: "Overhead Expenses",
    subtitle: "Log electricity, royalty & plant expenses",
    href: "/crusher/expenses",
    resource: "expenses",
    action: "read",
  },
  {
    title: "Costing & Profitability",
    subtitle: "Review product margins, overheads & revenue",
    href: "/crusher/profitability",
    resource: "reports",
    action: "read",
  },
  {
    title: "Reports & Exports",
    subtitle: "Download CSV / ledger operational reports",
    href: "/crusher/reports",
    resource: "reports",
    action: "read",
  },
  {
    title: "Employees & Attendance",
    subtitle: "Tick Present, Late or Absent & add staff",
    href: "/crusher/employees",
    resource: "hr",
    action: "read",
  },
  {
    title: "Salary & Advances",
    subtitle: "Process monthly salaries & staff advances",
    href: "/crusher/salary",
    resource: "hr",
    action: "create",
  },
  {
    title: "Compliance & Licenses",
    subtitle: "Manage quarry permits, PCB NOC & renewals",
    href: "/crusher/compliance",
    resource: "compliance",
    action: "read",
  },
  {
    title: "Renewal Calendar",
    subtitle: "View upcoming statutory & plant permit expiries",
    href: "/crusher/renewals",
    resource: "compliance",
    action: "read",
  },
];

function DepartmentQuickHome({ user }: { user: CrusherMeUser }) {
  const allowedCards = SUB_DEPT_CARDS.filter(
    (c) =>
      canAccessCrusherRoute(user, c.href) &&
      hasCrusherPermission(user.permissions, c.resource, c.action)
  );
  const roleLabel = (user.roles ?? []).join(", ").replace(/_/g, " ") || "Staff";

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-[#0F7097]/20 bg-gradient-to-r from-[#073D54] via-[#0F7097] to-[#1684AE] p-6 text-white shadow-sm">
        <p className="text-xs font-semibold uppercase tracking-wider text-[#FFD09B]">
          {roleLabel} Workspace
        </p>
        <h1 className="mt-1 text-2xl font-bold">
          Welcome, {user.fullName || user.email}
        </h1>
        <p className="mt-1 text-sm text-sky-100">
          Select an option below to enter or update your department records.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {allowedCards.map((card) => (
          <Link
            key={card.href}
            href={card.href}
            className="group flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-xs transition hover:border-[#F58E26] hover:shadow-md"
          >
            <div>
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-bold text-slate-900 group-hover:text-[#0F7097]">
                  {card.title}
                </h2>
                <ArrowRight className="h-4 w-4 text-slate-400 group-hover:translate-x-0.5 group-hover:text-[#F58E26] transition" />
              </div>
              <p className="mt-1.5 text-xs text-slate-500">{card.subtitle}</p>
            </div>
            <div className="mt-4 text-xs font-semibold text-[#0F7097]">
              Open →
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
}

export default function CrusherExecutiveDashboardPage() {
  return (
    <CrusherShell title="Workspace">
      {(user) => {
        const isAdminOrExec = Boolean(
          user.roles?.some((r) =>
            ["OWNER", "ADMIN", "CRUSHER_MANAGER", "AUDITOR"].includes(r)
          )
        );
        return isAdminOrExec ? (
          <DashboardInner />
        ) : (
          <DepartmentQuickHome user={user} />
        );
      }}
    </CrusherShell>
  );
}
