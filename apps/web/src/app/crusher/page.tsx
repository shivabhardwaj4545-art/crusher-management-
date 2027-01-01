"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Check,
  Droplets,
  Factory,
  FileCheck2,
  FileSpreadsheet,
  Fuel,
  IndianRupee,
  Percent,
  PlusCircle,
  RefreshCw,
  Settings,
  Trash2,
  Truck,
  Upload,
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
import { BalanceReminderButton } from "@/components/crusher/BalanceReminderButton";
import { MonthlyRecordDownloadCard } from "@/components/crusher/MonthlyRecordDownloadCard";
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

interface DashboardMaterialRow {
  id: string;
  code: string;
  name: string;
  classification: string;
  canPurchase: boolean;
  canSell: boolean;
  defaultPurchaseRate: string;
  defaultSellingRate: string;
  tripPurchaseRate: string;
  tripSellingRate: string;
  unit: { code: string };
}

function DashboardInner({ user }: { user: CrusherMeUser }) {
  const queryClient = useQueryClient();
  const [plantId, setPlantId] = useState("");
  const [datePreset, setDatePreset] = useState<"TODAY" | "WEEK" | "MONTH" | "ALL" | "CUSTOM">("TODAY");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [rateSearch, setRateSearch] = useState("");
  const [rateDrafts, setRateDrafts] = useState<
    Record<
      string,
      { cmBuy: string; cmSell: string; tripBuy: string; tripSell: string }
    >
  >({});
  const [rateSavedId, setRateSavedId] = useState<string | null>(null);
  const [rateError, setRateError] = useState<string | null>(null);

  const canManageRates = hasCrusherPermission(
    user.permissions,
    "materials",
    "manage"
  );
  const isOwner = Boolean(user.roles?.includes("OWNER"));

  const applyPreset = (preset: "TODAY" | "WEEK" | "MONTH" | "ALL") => {
    setDatePreset(preset);
    const now = new Date();
    const todayIso = now.toISOString().slice(0, 10);
    if (preset === "TODAY") {
      setDateFrom(todayIso);
      setDateTo(todayIso);
    } else if (preset === "WEEK") {
      const start = new Date(now);
      start.setDate(now.getDate() - 6);
      setDateFrom(start.toISOString().slice(0, 10));
      setDateTo(todayIso);
    } else if (preset === "MONTH") {
      setDateFrom(new Date(now.getFullYear(), now.getMonth(), 1).toISOString().slice(0, 10));
      setDateTo(todayIso);
    } else {
      setDateFrom("");
      setDateTo("");
    }
  };

  const hour = new Date().getHours();
  const greeting =
    hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";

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

  const materialsQ = useQuery({
    queryKey: ["crusher-master", "materials"],
    queryFn: () =>
      apiFetch<DashboardMaterialRow[]>("/api/v1/crusher-master/materials"),
  });

  const saveMaterialRateMut = useMutation({
    mutationFn: ({
      id,
      defaultPurchaseRate,
      defaultSellingRate,
      tripPurchaseRate,
      tripSellingRate,
    }: {
      id: string;
      defaultPurchaseRate: string;
      defaultSellingRate: string;
      tripPurchaseRate: string;
      tripSellingRate: string;
    }) =>
      apiFetch(`/api/v1/crusher-master/materials/${id}`, {
        method: "PATCH",
        body: JSON.stringify({
          defaultPurchaseRate: defaultPurchaseRate || "0",
          defaultSellingRate: defaultSellingRate || "0",
          tripPurchaseRate: tripPurchaseRate || "0",
          tripSellingRate: tripSellingRate || "0",
          ...(Number(defaultSellingRate) > 0 || Number(tripSellingRate) > 0
            ? { canSell: true }
            : {}),
        }),
      }),
    onSuccess: (_data, vars) => {
      setRateError(null);
      setRateSavedId(vars.id);
      setRateDrafts((prev) => {
        const next = { ...prev };
        delete next[vars.id];
        return next;
      });
      queryClient.invalidateQueries({ queryKey: ["crusher-master"] });
      queryClient.invalidateQueries({ queryKey: ["crusher-materials-list"] });
      setTimeout(() => setRateSavedId((cur) => (cur === vars.id ? null : cur)), 2000);
    },
    onError: (err) => {
      setRateError(
        err instanceof Error ? err.message : "Failed to update material rate"
      );
    },
  });

  const deleteMaterialMut = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/api/v1/crusher-master/materials/${id}`, {
        method: "DELETE",
      }),
    onSuccess: () => {
      setRateError(null);
      queryClient.invalidateQueries({ queryKey: ["crusher-master"] });
      queryClient.invalidateQueries({ queryKey: ["crusher-materials-list"] });
    },
    onError: (err) => {
      setRateError(
        err instanceof Error ? err.message : "Failed to delete material"
      );
    },
  });

  const sortedRateMaterials = useMemo(() => {
    const q = rateSearch.trim().toLowerCase();
    return (materialsQ.data ?? [])
      .filter((m) => {
        if (!q) return true;
        return (
          m.name.toLowerCase().includes(q) || m.code.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const aUnrated =
          Number(a.defaultSellingRate || 0) <= 0 &&
          Number(a.tripSellingRate || 0) <= 0
            ? 0
            : 1;
        const bUnrated =
          Number(b.defaultSellingRate || 0) <= 0 &&
          Number(b.tripSellingRate || 0) <= 0
            ? 0
            : 1;
        if (aUnrated !== bUnrated) return aUnrated - bUnrated;
        return a.name.localeCompare(b.name);
      });
  }, [materialsQ.data, rateSearch]);

  const unratedMaterialsCount = useMemo(
    () =>
      (materialsQ.data ?? []).filter(
        (m) =>
          Number(m.defaultSellingRate || 0) <= 0 &&
          Number(m.tripSellingRate || 0) <= 0
      ).length,
    [materialsQ.data]
  );

  const f = dashQ.data?.financial;
  const o = dashQ.data?.operational;
  const charts = dashQ.data?.charts;
  const alerts = dashQ.data?.alerts ?? [];
  const recentActivity = dashQ.data?.recentActivity ?? [];

  return (
    <div className="space-y-5">
      {/* Command Centre Banner */}
      <div className="relative overflow-hidden rounded-2xl border border-[#0F7097]/35 bg-gradient-to-r from-[#09435B] via-[#0D5A79] to-[#0F7097] px-6 py-5 text-white shadow-md">
        <div className="pointer-events-none absolute -top-20 -right-12 h-56 w-56 rounded-full bg-[#F58E26]/15 blur-3xl" />
        <div className="relative flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest text-[#F58E26]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#F58E26]" />
              JB STONE CRUSHER · COMMAND CENTRE
            </div>
            <h1 className="text-xl font-extrabold tracking-tight text-white sm:text-2xl">
              {greeting},{" "}
              {user.fullName === "aiKODX Owner"
                ? "JB Stone Crusher"
                : user.fullName || user.email || "Administrator"}
              .
            </h1>
            <p className="text-xs text-sky-100/90">
              Production, dispatch, customer ledger, GST, sourcing, fuel &amp; compliance powered by JB Groups.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="rounded-xl border border-white/15 bg-white/5 px-4 py-2 text-left backdrop-blur-xs">
              <div className="text-[10px] text-slate-400">Status</div>
              <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-300">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                Live • real-time sync
              </div>
            </div>
            <Link
              href="/crusher/access"
              className="rounded-xl bg-[#F58E26] px-3.5 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-[#e07d1b]"
            >
              Staff Logins ({o?.staffLoginsCount ?? 0})
            </Link>
            <Link
              href="/crusher/settings"
              className="inline-flex items-center gap-1 rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-xs font-semibold text-white transition hover:bg-white/20"
            >
              <Settings className="h-3.5 w-3.5" />
              Config
            </Link>
          </div>
        </div>
      </div>

      {/* Date Range Pill Tabs + Filter Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: "TODAY", label: "Today" },
              { id: "WEEK", label: "This week" },
              { id: "MONTH", label: "This month" },
              { id: "ALL", label: "All time" },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => applyPreset(tab.id)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${datePreset === tab.id
                ? "bg-[#F58E26] text-white shadow-xs"
                : "text-slate-600 hover:bg-white hover:text-slate-900"
                }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => {
              setDatePreset("CUSTOM");
              setDateFrom(e.target.value);
            }}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-700"
          />
          <span className="text-xs text-slate-400">to</span>
          <input
            type="date"
            value={dateTo}
            onChange={(e) => {
              setDatePreset("CUSTOM");
              setDateTo(e.target.value);
            }}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-700"
          />
          <select
            value={plantId}
            onChange={(e) => setPlantId(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700"
          >
            <option value="">All Crusher Plants</option>
            {(plantsQ.data ?? []).map((p) => (
              <option key={p.id} value={p.id}>
                {p.code} — {p.name}
              </option>
            ))}
          </select>
          <button
            onClick={() => dashQ.refetch()}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
        </div>
      </div>

      {/* 6 Metric Cards (#09435B Teal Navy + JB Saffron Orange Numbers) */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
        <Link
          href="/crusher/sales"
          className="group rounded-xl border border-[#136586] bg-[#09435B] p-4 text-white shadow-xs transition hover:-translate-y-0.5 hover:border-[#F58E26]"
        >
          <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-sky-100/80">
            <span>Sales Dispatched</span>
            <Truck className="h-3.5 w-3.5 text-sky-300 group-hover:text-[#F58E26]" />
          </div>
          <div className="mt-2 text-2xl font-extrabold text-[#F58E26] tabular-nums">
            ₹{Number(f?.todaySalesRs ?? 0).toLocaleString("en-IN")}
          </div>
          <div className="mt-1 text-[11px] text-sky-100/75">
            {o?.dispatchTripsToday ?? 0} trips • {o?.finishedSoldTodayQty ?? "0"} sold
          </div>
        </Link>

        <Link
          href="/crusher/payments"
          className="group rounded-xl border border-[#136586] bg-[#09435B] p-4 text-white shadow-xs transition hover:-translate-y-0.5 hover:border-[#F58E26]"
        >
          <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-sky-100/80">
            <span>Collections</span>
            <Wallet className="h-3.5 w-3.5 text-sky-300 group-hover:text-[#F58E26]" />
          </div>
          <div className="mt-2 text-2xl font-extrabold text-[#F58E26] tabular-nums">
            ₹{Number(f?.todayCollectionsRs ?? 0).toLocaleString("en-IN")}
          </div>
          <div className="mt-1 text-[11px] text-sky-100/75">
            Cash ₹{Number(f?.cashCollectionsRs ?? 0).toLocaleString("en-IN")} · Bank ₹
            {Number(f?.bankCollectionsRs ?? 0).toLocaleString("en-IN")}
          </div>
        </Link>

        <Link
          href="/crusher/customer-ledger?filter=DUE"
          className="group rounded-xl border border-[#136586] bg-[#09435B] p-4 text-white shadow-xs transition hover:-translate-y-0.5 hover:border-[#F58E26]"
        >
          <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-sky-100/80">
            <span>Receivables Due</span>
            <BookOpen className="h-3.5 w-3.5 text-[#F58E26]" />
          </div>
          <div className="mt-2 text-2xl font-extrabold text-[#F58E26] tabular-nums">
            ₹{Number(f?.outstandingCustomerRs ?? 0).toLocaleString("en-IN")}
          </div>
          <div className="mt-1 text-[11px] text-sky-100/75">
            {dueCustomers.length} customer(s) due
          </div>
        </Link>

        <Link
          href="/crusher/production"
          className="group rounded-xl border border-[#136586] bg-[#09435B] p-4 text-white shadow-xs transition hover:-translate-y-0.5 hover:border-[#F58E26]"
        >
          <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-sky-100/80">
            <span>Production Output</span>
            <Factory className="h-3.5 w-3.5 text-sky-300 group-hover:text-[#F58E26]" />
          </div>
          <div className="mt-2 text-2xl font-extrabold text-[#F58E26] tabular-nums">
            {o?.productionTodayQty ?? "0"}
          </div>
          <div className="mt-1 text-[11px] text-sky-100/75">
            Raw in: {o?.rawReceivedTodayQty ?? "0"}
          </div>
        </Link>

        <Link
          href="/crusher/raw-inventory"
          className="group rounded-xl border border-[#136586] bg-[#09435B] p-4 text-white shadow-xs transition hover:-translate-y-0.5 hover:border-[#F58E26]"
        >
          <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-sky-100/80">
            <span>Stock Inventory</span>
            <FileSpreadsheet className="h-3.5 w-3.5 text-sky-300 group-hover:text-[#F58E26]" />
          </div>
          <div className="mt-2 text-2xl font-extrabold text-[#F58E26] tabular-nums">
            {Number(o?.finishedStockQty ?? 0).toFixed(0)}
          </div>
          <div className="mt-1 text-[11px] text-sky-100/75">
            Raw yard: {Number(o?.rawStockQty ?? 0).toFixed(0)}
          </div>
        </Link>

        <Link
          href="/crusher/fuel"
          className="group rounded-xl border border-[#136586] bg-[#09435B] p-4 text-white shadow-xs transition hover:-translate-y-0.5 hover:border-[#F58E26]"
        >
          <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-sky-100/80">
            <span>Diesel &amp; Staff</span>
            <Fuel className="h-3.5 w-3.5 text-sky-300 group-hover:text-[#F58E26]" />
          </div>
          <div className="mt-2 text-2xl font-extrabold text-[#F58E26] tabular-nums">
            {o?.availableDieselL ?? "0"} L
          </div>
          <div className="mt-1 text-[11px] text-sky-100/75">
            Staff: {o?.employeesPresentToday ?? 0}/{o?.employeesTotal ?? 0} present
          </div>
        </Link>
      </div>

      {/* Big Dedicated Quick-Access Buttons */}
      <div className="space-y-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Link
            href="/crusher/dispatch"
            className="group flex flex-col justify-between rounded-2xl border-2 border-[#0F7097] bg-gradient-to-br from-[#09435B] via-[#0D5B7A] to-[#0F7097] p-4 text-white shadow-sm transition hover:shadow-md"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/15 text-[#FFD09B]">
                <Truck className="h-5 w-5" />
              </div>
              <span className="rounded-full bg-[#F58E26] px-2.5 py-0.5 text-[11px] font-bold text-white">
                Save &amp; Print
              </span>
            </div>
            <div className="mt-3">
              <div className="flex items-center justify-between gap-2 text-base font-bold">
                <span>1. Sales Slip Generator</span>
                <ArrowRight className="h-4 w-4 shrink-0 transition group-hover:translate-x-0.5" />
              </div>
              <p className="mt-1 text-xs text-sky-100">
                Create CM / Trip sales slip with auto GST, Cash/UPI/Credit &amp; dispatch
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
                <span>2. Collect Payment (Cash / UPI)</span>
                <ArrowRight className="h-4 w-4 shrink-0 text-emerald-700 transition group-hover:translate-x-0.5" />
              </div>
              <p className="mt-1 text-xs text-slate-600">
                Record customer Cash, UPI &amp; Bank receipts; syncs with Ledger
              </p>
            </div>
          </Link>

          <Link
            href="/crusher/customer-ledger"
            className="group flex flex-col justify-between rounded-2xl border-2 border-[#0F7097]/30 bg-white p-4 shadow-xs transition hover:border-[#0F7097] hover:bg-[#0F7097]/5"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#0F7097]/10 text-[#0F7097]">
                <BookOpen className="h-5 w-5" />
              </div>
              <span className="rounded-full bg-[#F58E26] px-2.5 py-0.5 text-[11px] font-bold text-white">
                Due ₹{Number(f?.outstandingCustomerRs ?? 0).toLocaleString("en-IN")}
              </span>
            </div>
            <div className="mt-3">
              <div className="flex items-center justify-between gap-2 text-base font-bold text-slate-900 group-hover:text-[#0F7097]">
                <span>3. Customer-wise Ledger</span>
                <ArrowRight className="h-4 w-4 shrink-0 text-[#0F7097] transition group-hover:translate-x-0.5" />
              </div>
              <p className="mt-1 text-xs text-slate-600">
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
                <span>4. Customer-wise GST</span>
                <ArrowRight className="h-4 w-4 shrink-0 text-[#B8590B] transition group-hover:translate-x-0.5" />
              </div>
              <p className="mt-1 text-xs text-slate-600">
                Customer GST % (0%–28%), CGST/SGST &amp; Tally GST Ledger Account print
              </p>
            </div>
          </Link>
        </div>

        <div className="grid grid-cols-1 gap-3 lg:grid-cols-4">
          <Link
            href="/crusher/fuel?action=ticket"
            className="group flex flex-wrap items-center justify-between gap-3 rounded-2xl border-2 border-[#F58E26] bg-gradient-to-r from-[#09435B] via-[#0C5775] to-[#0F7097] p-4 text-white shadow-sm transition hover:shadow-md"
          >
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#F58E26] text-white shadow-xs">
                <Fuel className="h-5 w-5" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-sm font-extrabold">
                    Generate Fuel Slip
                  </span>
                  <span className="rounded-full bg-white/15 px-2 py-0.5 font-mono text-[10px] font-bold text-[#FFD09B]">
                    {o?.availableDieselL ?? "0"} L
                  </span>
                </div>
                <p className="mt-0.5 text-[11px] text-sky-100">
                  Issue Diesel / Petrol to vehicle or JCB (deducts tank)
                </p>
              </div>
            </div>
            <span className="inline-flex items-center gap-1 rounded-xl bg-[#F58E26] px-3 py-1.5 text-xs font-extrabold text-white shadow-xs transition group-hover:bg-[#e07d1b]">
              Issue
              <ArrowRight className="h-3.5 w-3.5 transition group-hover:translate-x-0.5" />
            </span>
          </Link>

          <Link
            href="/crusher/fuel?action=refill"
            className="group flex flex-wrap items-center justify-between gap-3 rounded-2xl border-2 border-[#0F7097] bg-white p-4 shadow-xs transition hover:border-[#09435B] hover:bg-sky-50/50"
          >
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#09435B] text-[#F58E26] shadow-xs">
                <Droplets className="h-5 w-5" />
              </div>
              <div>
                <span className="text-sm font-extrabold text-slate-900">
                  Refill Tank
                </span>
                <p className="mt-0.5 text-[11px] text-slate-600">
                  Add Diesel or Petrol litres into storage tank
                </p>
              </div>
            </div>
            <span className="inline-flex items-center gap-1 rounded-xl bg-[#0F7097] px-3 py-1.5 text-xs font-extrabold text-white transition group-hover:bg-[#09435B]">
              Refill
              <ArrowRight className="h-3.5 w-3.5 transition group-hover:translate-x-0.5" />
            </span>
          </Link>

          <a
            href="#material-rates"
            className="group flex flex-wrap items-center justify-between gap-3 rounded-2xl border-2 border-[#0F7097] bg-white p-4 shadow-xs transition hover:border-[#F58E26] hover:bg-[#FFF9F2]"
          >
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#0F7097] text-white shadow-xs">
                <IndianRupee className="h-5 w-5" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-sm font-extrabold text-slate-900">
                    Material Rates
                  </span>
                  {unratedMaterialsCount > 0 ? (
                    <span className="rounded-full bg-[#F58E26] px-2 py-0.5 text-[10px] font-bold text-white">
                      {unratedMaterialsCount} Needs Rate
                    </span>
                  ) : (
                    <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                      {materialsQ.data?.length ?? 0} Rated
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-[11px] text-slate-600">
                  Set CM &amp; TRIP buy/sell rates
                </p>
              </div>
            </div>
            <span className="inline-flex items-center gap-1 rounded-xl bg-[#09435B] px-3 py-1.5 text-xs font-extrabold text-[#F58E26] transition group-hover:bg-[#0F7097] group-hover:text-white">
              Rates
              <ArrowRight className="h-3.5 w-3.5 transition group-hover:translate-x-0.5" />
            </span>
          </a>

          <Link
            href="/crusher/vehicle-documents"
            className="group flex flex-wrap items-center justify-between gap-3 rounded-2xl border-2 border-[#09435B]/25 bg-white p-4 shadow-xs transition hover:border-[#0F7097] hover:bg-sky-50/40"
          >
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#09435B] text-[#F58E26] shadow-xs">
                <FileCheck2 className="h-5 w-5" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-sm font-extrabold text-slate-900">
                    Vehicle Docs
                  </span>
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700">
                    PDF
                  </span>
                </div>
                <p className="mt-0.5 text-[11px] text-slate-600">
                  RC, Insurance, PUC &amp; Fitness scans
                </p>
              </div>
            </div>
            <span className="inline-flex items-center gap-1 rounded-xl bg-[#0F7097] px-3 py-1.5 text-xs font-extrabold text-white transition group-hover:bg-[#094B66]">
              View
              <ArrowRight className="h-3.5 w-3.5 transition group-hover:translate-x-0.5" />
            </span>
          </Link>
        </div>

        {hasCrusherPermission(user.permissions, "crusher", "manage") && (
          <Link
            href="/crusher/past-records"
            className="group flex flex-wrap items-center justify-between gap-3 rounded-2xl border-2 border-[#09435B]/35 bg-gradient-to-r from-[#F0F7FA] via-white to-[#FFF7EE] p-4 shadow-xs transition hover:border-[#F58E26] hover:shadow-md"
          >
            <div className="flex items-center gap-3.5">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#09435B] text-[#F58E26] shadow-xs">
                <Upload className="h-5 w-5" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-base font-extrabold text-[#09435B]">
                    Upload Past Records &amp; Opening Balances
                  </span>
                  <span className="rounded-full bg-[#F58E26]/15 px-2.5 py-0.5 text-[11px] font-bold text-[#B8590B]">
                    PDF / Excel / CSV
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-slate-600">
                  Upload Past PDFs &amp; Register Scans, or import Customer Credit Balances, Cash/UPI Receipts &amp; Past Bills
                </p>
              </div>
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-xl bg-[#09435B] px-4 py-2 text-xs font-extrabold text-white transition group-hover:bg-[#F58E26]">
              Upload Past Records
              <ArrowRight className="h-3.5 w-3.5 transition group-hover:translate-x-0.5" />
            </span>
          </Link>
        )}

        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
          {[
            { label: "Customer History (PDF)", href: "/crusher/customer-history", icon: FileSpreadsheet },
            { label: "Customer Master", href: "/crusher/customers", icon: Users },
            { label: "Sales Register", href: "/crusher/sales", icon: FileSpreadsheet },
            { label: "New Purchase / Sourcing", href: "/crusher/purchases", icon: PlusCircle },
            { label: "Record Production", href: "/crusher/production", icon: Factory },
            { label: "Update Diesel / Petrol Tank", href: "/crusher/fuel?action=refill", icon: Fuel },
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

        {/* 1-Click Monthly Complete Record Download (Sales, Purchases & Credit) */}
        <MonthlyRecordDownloadCard />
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
                      <BalanceReminderButton
                        customerId={c.customerId}
                        customerName={c.name}
                        customerCode={c.code}
                        phone={c.phone}
                        outstandingBalance={c.outstandingBalance}
                        label="Remind"
                      />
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

      {/* 4.3 Live Chart + Attention Queue (Side-by-Side like Reference UI) */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-8">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                FLOW OF REVENUE &amp; COLLECTIONS
              </p>
              <h3 className="text-base font-bold text-slate-900">
                Daily Sales vs Collections Trend
              </h3>
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#0F7097]/10 px-2.5 py-0.5 text-[11px] font-semibold text-[#0F7097]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#0F7097]" />
              {(charts?.dailySalesTrend ?? []).length} active days
            </span>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={charts?.dailySalesTrend ?? []}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip />
                <Bar dataKey="sales" name="Dispatched Sales ₹" fill="#F58E26" radius={[4, 4, 0, 0]} />
                <Bar dataKey="collections" name="Collections ₹" fill="#0F7097" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-4 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                ATTENTION QUEUE
              </p>
              <h3 className="text-base font-bold text-slate-900">
                Alerts &amp; Exceptions ({alerts.length})
              </h3>
            </div>
            <AlertTriangle className="h-4 w-4 text-[#F58E26]" />
          </div>
          {alerts.length === 0 ? (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-4 text-xs font-medium text-emerald-800">
              All operational &amp; compliance checks clear.
            </div>
          ) : (
            <div className="space-y-2.5 max-h-60 overflow-y-auto pr-1">
              {alerts.map((a, idx) => (
                <Link
                  key={idx}
                  href={a.href}
                  className={`block rounded-xl border p-3 transition ${a.severity === "critical"
                    ? "border-rose-200 bg-rose-50/70 hover:bg-rose-100/70"
                    : "border-amber-200/80 bg-[#FBF9EE] hover:bg-amber-50"
                    }`}
                >
                  <div className="flex items-center justify-between gap-2 text-xs font-bold text-slate-900">
                    <span>{a.title}</span>
                    <ArrowRight className="h-3.5 w-3.5 shrink-0 text-[#B8590B]" />
                  </div>
                </Link>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Production Chart & Bottom 4 Summary Cards */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-6">
          <h3 className="text-sm font-bold text-slate-900 mb-3">
            Material-wise Production Output
          </h3>
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={charts?.materialWiseProduction ?? []}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip />
                <Bar dataKey="qty" name="Produced Qty" fill="#0F7097" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 lg:col-span-6">
          <Link href="/crusher/purchases" className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs transition hover:border-[#0F7097]">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-600">
              <span>Sourcing &amp; Quarry</span>
              <ArrowRight className="h-3.5 w-3.5 text-slate-400" />
            </div>
            <div className="mt-2 text-xl font-extrabold text-slate-900 tabular-nums">
              ₹{Number(f?.todayPurchasesRs ?? 0).toLocaleString("en-IN")}
            </div>
            <div className="mt-1 text-[11px] text-slate-500">
              Own Source: {o?.ownSourceReceivedTodayQty ?? "0"} · Payables: ₹{Number(f?.outstandingSupplierRs ?? 0).toLocaleString("en-IN")}
            </div>
          </Link>
          <Link href="/crusher/machinery" className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs transition hover:border-[#0F7097]">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-600">
              <span>Crusher Plant</span>
              <ArrowRight className="h-3.5 w-3.5 text-slate-400" />
            </div>
            <div className="mt-2 text-xl font-extrabold text-slate-900 tabular-nums">
              {o?.crusherRunningHours ?? "0"} hrs running
            </div>
            <div className="mt-1 text-[11px] text-slate-500">
              Exc: {o?.excavatorRunningHours ?? "0"}h · DG: {o?.dgRunningHours ?? "0"}h
            </div>
          </Link>
          <Link href="/crusher/sales" className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs transition hover:border-[#0F7097]">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-600">
              <span>Sales &amp; Dispatch</span>
              <ArrowRight className="h-3.5 w-3.5 text-slate-400" />
            </div>
            <div className="mt-2 text-xl font-extrabold text-slate-900 tabular-nums">
              {o?.dispatchTripsToday ?? 0} loads ({o?.uniqueTrucksDispatchedToday ?? 0} trucks)
            </div>
            <div className="mt-1 text-[11px] text-slate-500">
              Monthly Sales: ₹{Number(f?.monthlySalesRs ?? 0).toLocaleString("en-IN")}
            </div>
          </Link>
          <Link href="/crusher/employees" className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs transition hover:border-[#0F7097]">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-600">
              <span>People &amp; Salary</span>
              <ArrowRight className="h-3.5 w-3.5 text-slate-400" />
            </div>
            <div className="mt-2 text-xl font-extrabold text-slate-900 tabular-nums">
              {o?.employeesPresentToday ?? 0} present
            </div>
            <div className="mt-1 text-[11px] text-slate-500">
              Salary Due: ₹{Number(f?.unpaidSalaryRs ?? 0).toLocaleString("en-IN")} · Adv: ₹{Number(f?.openAdvancesRs ?? 0).toLocaleString("en-IN")}
            </div>
          </Link>
        </div>
      </div>
      {/* Material Rates Manager (All Bought, Sourced & Produced Materials) */}
      <div
        id="material-rates"
        className="rounded-2xl border-2 border-[#0F7097]/30 bg-white p-5 shadow-xs space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              Material Rates (Bought, Sourced &amp; Produced Materials)
            </h2>
            <p className="text-xs text-slate-500">
              Every material entered in Purchases, Own Source, or Crusher
              Production appears here automatically. Set Selling Rate to
              auto-calculate amounts in the Sale Slip.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={rateSearch}
              onChange={(e) => setRateSearch(e.target.value)}
              placeholder="Search material..."
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
            />
          </div>
        </div>

        {rateError && (
          <div className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">
            {rateError}
          </div>
        )}

        <div className="overflow-x-auto rounded-xl border border-slate-200">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase text-slate-600">
              <tr>
                <th className="px-3 py-2">Material Name</th>
                <th className="px-3 py-2">Category</th>
                <th className="px-3 py-2">CM Buy (₹/CM)</th>
                <th className="px-3 py-2">CM Sell (₹/CM)</th>
                <th className="px-3 py-2">TRIP Buy (₹/TRIP)</th>
                <th className="px-3 py-2">TRIP Sell (₹/TRIP)</th>
                <th className="px-3 py-2 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {sortedRateMaterials.length === 0 ? (
                <tr>
                  <td
                    colSpan={7}
                    className="px-3 py-4 text-center text-slate-500"
                  >
                    No materials found.
                  </td>
                </tr>
              ) : (
                sortedRateMaterials.map((m) => {
                  const draft = rateDrafts[m.id];
                  const cmBuyVal = draft ? draft.cmBuy : m.defaultPurchaseRate;
                  const cmSellVal = draft ? draft.cmSell : m.defaultSellingRate;
                  const tripBuyVal = draft
                    ? draft.tripBuy
                    : m.tripPurchaseRate ?? "0";
                  const tripSellVal = draft
                    ? draft.tripSell
                    : m.tripSellingRate ?? "0";
                  const isUnrated =
                    Number(cmSellVal || 0) <= 0 && Number(tripSellVal || 0) <= 0;
                  const isDirty = Boolean(draft);
                  const justSaved = rateSavedId === m.id;
                  const updateDraftField = (
                    field: "cmBuy" | "cmSell" | "tripBuy" | "tripSell",
                    val: string
                  ) =>
                    setRateDrafts((prev) => ({
                      ...prev,
                      [m.id]: {
                        cmBuy: prev[m.id]?.cmBuy ?? m.defaultPurchaseRate,
                        cmSell: prev[m.id]?.cmSell ?? m.defaultSellingRate,
                        tripBuy: prev[m.id]?.tripBuy ?? m.tripPurchaseRate ?? "0",
                        tripSell:
                          prev[m.id]?.tripSell ?? m.tripSellingRate ?? "0",
                        [field]: val,
                      },
                    }));
                  return (
                    <tr
                      key={m.id}
                      className={isUnrated ? "bg-amber-50/40" : "hover:bg-slate-50/60"}
                    >
                      <td className="px-3 py-2">
                        <span className="font-bold text-slate-900">
                          {m.name}
                        </span>
                        <span className="ml-1.5 font-mono text-[11px] text-slate-400">
                          ({m.unit.code})
                        </span>
                      </td>
                      <td className="px-3 py-2">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            m.classification === "FINISHED_GOOD"
                              ? "bg-sky-100 text-sky-800"
                              : "bg-amber-100 text-amber-800"
                          }`}
                        >
                          {m.classification === "FINISHED_GOOD"
                            ? "Crusher Output"
                            : "Bought / Raw"}
                        </span>
                      </td>
                      <td className="px-3 py-2">
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          disabled={!canManageRates}
                          value={cmBuyVal}
                          onChange={(e) => updateDraftField("cmBuy", e.target.value)}
                          className="w-24 rounded-lg border border-slate-300 bg-white px-2 py-1 font-mono text-xs disabled:bg-slate-100"
                        />
                      </td>
                      <td className="px-3 py-2">
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          disabled={!canManageRates}
                          value={cmSellVal}
                          onChange={(e) => updateDraftField("cmSell", e.target.value)}
                          className={`w-24 rounded-lg border bg-white px-2 py-1 font-mono text-xs font-bold disabled:bg-slate-100 ${
                            isUnrated
                              ? "border-[#F58E26] text-[#B8590B]"
                              : "border-slate-300 text-slate-900"
                          }`}
                        />
                      </td>
                      <td className="px-3 py-2">
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          disabled={!canManageRates}
                          value={tripBuyVal}
                          onChange={(e) => updateDraftField("tripBuy", e.target.value)}
                          className="w-24 rounded-lg border border-slate-300 bg-white px-2 py-1 font-mono text-xs disabled:bg-slate-100"
                        />
                      </td>
                      <td className="px-3 py-2">
                        <div className="flex items-center gap-1.5">
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            disabled={!canManageRates}
                            value={tripSellVal}
                            onChange={(e) =>
                              updateDraftField("tripSell", e.target.value)
                            }
                            className={`w-24 rounded-lg border bg-white px-2 py-1 font-mono text-xs font-bold disabled:bg-slate-100 ${
                              isUnrated
                                ? "border-[#F58E26] text-[#B8590B]"
                                : "border-slate-300 text-slate-900"
                            }`}
                          />
                          {isUnrated && (
                            <span className="text-[10px] font-semibold text-[#B8590B]">
                              Set rate
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-2 text-right">
                        {canManageRates ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={saveMaterialRateMut.isPending}
                              onClick={() =>
                                saveMaterialRateMut.mutate({
                                  id: m.id,
                                  defaultPurchaseRate: cmBuyVal,
                                  defaultSellingRate: cmSellVal,
                                  tripPurchaseRate: tripBuyVal,
                                  tripSellingRate: tripSellVal,
                                })
                              }
                              className={`inline-flex items-center gap-1 rounded-lg px-3 py-1 text-[11px] font-bold transition ${
                                justSaved
                                  ? "bg-emerald-600 text-white"
                                  : isDirty
                                    ? "bg-[#F58E26] text-white hover:bg-[#e07d1b]"
                                    : "bg-[#09435B] text-white hover:bg-[#0F7097]"
                              }`}
                            >
                              {justSaved ? (
                                <>
                                  <Check className="h-3 w-3" />
                                  Saved
                                </>
                              ) : (
                                "Save Rate"
                              )}
                            </button>
                            {isOwner && (
                              <button
                                type="button"
                                title="Delete Material (Owner)"
                                disabled={deleteMaterialMut.isPending}
                                onClick={() => {
                                  if (
                                    window.confirm(
                                      `Delete or hide material "${m.name}"?`
                                    )
                                  ) {
                                    deleteMaterialMut.mutate(m.id);
                                  }
                                }}
                                className="rounded-lg border border-rose-200 bg-rose-50 p-1.5 text-rose-700 hover:bg-rose-100"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        ) : (
                          <span className="text-[11px] text-slate-400">
                            View only
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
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
    title: "Stock Inventory",
    subtitle: "View live stock across raw yard & crushed aggregates",
    href: "/crusher/raw-inventory",
    resource: "inventory",
    action: "read",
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
    title: "Vehicle-wise Docs",
    subtitle: "View all vehicle-wise RC, Insurance, PUC, Fitness & uploaded scans",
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
    title: "Fuel Tanks & Vehicle Tickets",
    subtitle: "Update Diesel/Petrol tanks, generate vehicle tickets & save fuel log",
    href: "/crusher/fuel?action=ticket",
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
      <div className="relative overflow-hidden rounded-2xl border border-[#0F7097]/35 bg-gradient-to-r from-[#09435B] via-[#0D5A79] to-[#0F7097] p-6 text-white shadow-md">
        <div className="pointer-events-none absolute -top-20 -right-12 h-56 w-56 rounded-full bg-[#F58E26]/15 blur-3xl" />
        <p className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest text-[#F58E26]">
          <span className="h-1.5 w-1.5 rounded-full bg-[#F58E26]" />
          JB STONE CRUSHER · {roleLabel} WORKSPACE
        </p>
        <h1 className="mt-1 text-2xl font-extrabold text-white">
          Welcome,{" "}
          {user.fullName === "aiKODX Owner"
            ? "JB Stone Crusher"
            : user.fullName || user.email}
        </h1>
        <p className="mt-1 text-xs text-slate-300">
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
          <DashboardInner user={user} />
        ) : (
          <DepartmentQuickHome user={user} />
        );
      }}
    </CrusherShell>
  );
}
