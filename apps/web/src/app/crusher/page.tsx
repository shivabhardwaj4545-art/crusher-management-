"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowRight,
  Factory,
  Fuel,
  PlusCircle,
  RefreshCw,
  Settings,
  Truck,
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
import { CrusherShell } from "@/components/crusher/CrusherShell";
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
  };
  operational: {
    rawReceivedTodayQty: string;
    ownSourceReceivedTodayQty: string;
    productionTodayQty: string;
    finishedSoldTodayQty: string;
    dispatchTripsToday: number;
    uniqueTrucksDispatchedToday: number;
    activeVehiclesCount: number;
    totalTripsAll: number;
    totalKmTravelled: string;
    dieselPurchasedTodayL: string;
    dieselIssuedTodayL: string;
    availableDieselL: string;
    dgRunningHours: string;
    excavatorRunningHours: string;
    employeesTotal: number;
    employeesPresentToday: number;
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
    queryFn: () => apiFetch<PlantOption[]>("/api/v1/crusher/config/plants"),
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

  const f = dashQ.data?.financial;
  const o = dashQ.data?.operational;
  const charts = dashQ.data?.charts;
  const alerts = dashQ.data?.alerts ?? [];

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
            href="/crusher/settings"
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Settings className="h-3.5 w-3.5" />
            Config
          </Link>
        </div>
      </div>

      {/* Quick Entry Actions */}
      <div className="flex flex-wrap gap-2">
        {[
          { label: "New Purchase / Sourcing", href: "/crusher/purchases", icon: PlusCircle },
          { label: "Record Production", href: "/crusher/production", icon: Factory },
          { label: "Post Gate Dispatch", href: "/crusher/dispatch", icon: Truck },
          { label: "Issue Fuel", href: "/crusher/fuel", icon: Fuel },
          { label: "Collect Payment", href: "/crusher/payments", icon: PlusCircle },
        ].map((q) => (
          <Link
            key={q.href}
            href={q.href}
            className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700"
          >
            <q.icon className="h-3.5 w-3.5" />
            {q.label}
          </Link>
        ))}
      </div>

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
        <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
          <Link href="/crusher/sales" className="rounded-xl border border-slate-200 bg-white p-3.5 hover:border-amber-400">
            <div className="text-xs text-slate-500">Today Sales (Dispatched)</div>
            <div className="mt-1 text-xl font-bold text-slate-900">
              ₹{Number(f?.todaySalesRs ?? 0).toLocaleString("en-IN")}
            </div>
          </Link>
          <Link href="/crusher/payments" className="rounded-xl border border-slate-200 bg-white p-3.5 hover:border-amber-400">
            <div className="text-xs text-slate-500">Today Collections</div>
            <div className="mt-1 text-xl font-bold text-emerald-700">
              ₹{Number(f?.todayCollectionsRs ?? 0).toLocaleString("en-IN")}
            </div>
            <div className="text-[11px] text-slate-400">
              Cash ₹{Number(f?.cashCollectionsRs ?? 0).toLocaleString("en-IN")} · Bank/UPI ₹
              {Number(f?.bankCollectionsRs ?? 0).toLocaleString("en-IN")}
            </div>
          </Link>
          <Link href="/crusher/purchases" className="rounded-xl border border-slate-200 bg-white p-3.5 hover:border-amber-400">
            <div className="text-xs text-slate-500">Today Sourcing / Purchases</div>
            <div className="mt-1 text-xl font-bold text-slate-900">
              ₹{Number(f?.todayPurchasesRs ?? 0).toLocaleString("en-IN")}
            </div>
          </Link>
          <Link href="/crusher/customer-ledger" className="rounded-xl border border-slate-200 bg-white p-3.5 hover:border-amber-400">
            <div className="text-xs text-slate-500">Customer Outstanding</div>
            <div className="mt-1 text-xl font-bold text-red-700">
              ₹{Number(f?.outstandingCustomerRs ?? 0).toLocaleString("en-IN")}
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
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
          <Link href="/crusher/purchases" className="rounded-xl border border-slate-200 bg-white p-3.5">
            <div className="text-xs text-slate-500">Raw Received Today</div>
            <div className="mt-1 text-lg font-bold text-slate-900">
              {o?.rawReceivedTodayQty ?? "0"}
            </div>
            <div className="text-[11px] text-slate-500">
              Own Source: {o?.ownSourceReceivedTodayQty ?? "0"}
            </div>
          </Link>
          <Link href="/crusher/production" className="rounded-xl border border-slate-200 bg-white p-3.5">
            <div className="text-xs text-slate-500">Production Today</div>
            <div className="mt-1 text-lg font-bold text-emerald-700">
              {o?.productionTodayQty ?? "0"}
            </div>
          </Link>
          <Link href="/crusher/sales" className="rounded-xl border border-slate-200 bg-white p-3.5">
            <div className="text-xs text-slate-500">Trucks / Trips Today</div>
            <div className="mt-1 text-lg font-bold text-slate-900">
              {o?.uniqueTrucksDispatchedToday ?? 0} trucks / {o?.dispatchTripsToday ?? 0} trips
            </div>
            <div className="text-[11px] text-slate-500">
              Qty Sold: {o?.finishedSoldTodayQty ?? "0"}
            </div>
          </Link>
          <Link href="/crusher/fuel" className="rounded-xl border border-slate-200 bg-white p-3.5">
            <div className="text-xs text-slate-500">Diesel Available</div>
            <div className="mt-1 text-lg font-bold text-amber-700">
              {o?.availableDieselL ?? "0"} L
            </div>
            <div className="text-[11px] text-slate-500">
              Issued Today: {o?.dieselIssuedTodayL ?? "0"} L
            </div>
          </Link>
          <Link href="/crusher/machinery" className="rounded-xl border border-slate-200 bg-white p-3.5">
            <div className="text-xs text-slate-500">Excavator / DG Hours</div>
            <div className="mt-1 text-lg font-bold text-slate-900">
              {o?.excavatorRunningHours ?? "0"} / {o?.dgRunningHours ?? "0"} h
            </div>
          </Link>
          <Link href="/crusher/employees" className="rounded-xl border border-slate-200 bg-white p-3.5">
            <div className="text-xs text-slate-500">Staff Present / Approvals</div>
            <div className="mt-1 text-lg font-bold text-slate-900">
              {o?.employeesPresentToday ?? 0} / {o?.employeesTotal ?? 0}
            </div>
            <div className="text-[11px] text-amber-700">
              Pending Rates: {o?.pendingRateApprovals ?? 0}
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
    </div>
  );
}

export default function CrusherExecutiveDashboardPage() {
  return (
    <CrusherShell title="Executive Dashboard">
      {() => <DashboardInner />}
    </CrusherShell>
  );
}
