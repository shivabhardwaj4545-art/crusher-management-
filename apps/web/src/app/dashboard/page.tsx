"use client";

import React, { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowRight,
  BarChart3,
  Boxes,
  ClipboardCheck,
  HardHat,
  IndianRupee,
  KeyRound,
  RefreshCw,
  Scale,
  Trash2,
  Wallet,
} from "lucide-react";
import { ErpShell, type ErpTabId } from "@/components/ErpShell";
import {
  AuditLogsTabPanel,
  CrusherTabPanel,
  DepartmentProjectsPanel,
  DocumentsTabPanel,
  ExpensesTabPanel,
  FinanceTabPanel,
  FleetTabPanel,
  HrTabPanel,
  InventoryTabPanel,
  NotificationsTabPanel,
  PartiesTabPanel,
  ProcurementTabPanel,
  ProjectsTabPanel,
  SettingsTabPanel,
} from "@/components/ErpModulePanels";
import { KpiCard } from "@/components/dashboard/kpi-card";
import { ProgressRow } from "@/components/dashboard/progress-row";
import { useNotifications } from "@/components/notifications/NotificationContext";
import { RippleButton, SkeletonShimmer } from "@/motion";
import type { BubblyBarDatum } from "@/motion/effects/BubblyBarChart";
import { apiFetch } from "@/lib/api";
import { useRealtimeSocket } from "@/lib/useRealtimeSocket";

const BubblyBarChart = dynamic(
  () => import("@/motion/effects/BubblyBarChart").then((m) => m.BubblyBarChart),
  {
    ssr: false,
    loading: () => <SkeletonShimmer className="h-[260px] w-full rounded-xl" />,
  }
);

const MotionStudio = dynamic(
  () => import("@/components/MotionStudio").then((m) => m.MotionStudio),
  {
    ssr: false,
    loading: () => <SkeletonShimmer className="h-[400px] w-full rounded-2xl" />,
  }
);

interface MeResponse {
  user: {
    userId: string;
    organizationId: string;
    email: string;
    jti: string;
    sessionId: string;
  };
}

interface KpiMetric {
  value: number;
  series: number[];
  deltaPct?: number;
  sub?: string;
}

interface DashboardOverviewResponse {
  generatedAt: string;
  kpis: {
    invoicedRevenue: KpiMetric;
    collections: KpiMetric;
    expenses: KpiMetric;
    activeProjects: KpiMetric;
    pendingApprovals: KpiMetric;
    crusherDispatches: KpiMetric;
  };
  revenueVsExpenses: Array<{ label: string; revenue: number; expenses: number }>;
  projectsByBudget: Array<{
    id: string;
    code: string;
    name: string;
    budget: number;
    spent: number;
  }>;
  stockByMaterial: Array<{
    id: string;
    name: string;
    qty: number;
    unit: string;
    minLevel: number;
    targetLevel: number;
  }>;
  alerts: Array<{
    id: string;
    severity: "info" | "warning" | "critical";
    title: string;
    detail: string;
    href: string;
  }>;
}

interface SessionItem {
  id: string;
  jti: string;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: string;
  expiresAt: string;
}

type RangeKey = "today" | "7d" | "30d" | "fy";

export default function DashboardPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { setAuthenticated } = useNotifications();

  const [user, setUser] = useState<MeResponse["user"] | null>(null);
  const [sessions, setSessions] = useState<SessionItem[]>([]);
  const [activeTab, setActiveTab] = useState<ErpTabId>("dashboard");
  const [range, setRange] = useState<RangeKey>("30d");

  const [mfaSecret, setMfaSecret] = useState<string | null>(null);
  const [mfaCode, setMfaCode] = useState("");
  const [mfaSaved, setMfaSaved] = useState(false);

  useEffect(() => {
    let mounted = true;
    apiFetch<MeResponse>("/api/v1/auth/me")
      .then((res) => {
        if (!mounted) return;
        setUser(res.user);
        setAuthenticated(true);
        return apiFetch<SessionItem[]>("/api/v1/auth/sessions").then((s) => {
          if (mounted) setSessions(s);
        });
      })
      .catch(() => {
        if (mounted) router.replace("/login");
      });

    return () => {
      mounted = false;
    };
  }, [router, setAuthenticated]);

  const wsStatus = useRealtimeSocket(Boolean(user));

  const { data: overview } = useQuery<DashboardOverviewResponse>({
    queryKey: ["dashboard", range],
    queryFn: () =>
      apiFetch<DashboardOverviewResponse>(
        `/api/v1/dashboard/overview?range=${range}`
      ),
    enabled: Boolean(user),
  });

  const revVsExpChartData: BubblyBarDatum[] = (
    overview?.revenueVsExpenses ?? []
  ).map((m) => ({
    label: m.label,
    primary: Math.round(m.revenue / 1000),
    secondary: Math.round(m.expenses / 1000),
  }));

  const handleRevokeSession = async (id: string) => {
    await apiFetch(`/api/v1/auth/sessions/${id}`, { method: "DELETE" });
    setSessions((prev) => prev.filter((s) => s.id !== id));
  };

  const handleSetupMfa = async () => {
    const res = await apiFetch<{ secret: string; otpauthUrl: string }>(
      "/api/v1/auth/mfa/setup",
      { method: "POST" }
    );
    setMfaSecret(res.secret);
  };

  const handleEnableMfa = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch("/api/v1/auth/mfa/enable", {
      method: "POST",
      body: JSON.stringify({ code: mfaCode }),
    });
    setMfaSecret(null);
    setMfaCode("");
    setMfaSaved(true);
  };

  if (!user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F8FAFC] text-sm text-slate-500">
        Verifying session...
      </div>
    );
  }

  return (
    <ErpShell
      userEmail={user.email}
      wsStatus={wsStatus}
      activeTab={activeTab}
      onTabChange={setActiveTab}
    >
      {(activeTab === "dashboard" || activeTab === "reports") && (
        <div className="space-y-6">
          {/* Header Row with Range Switcher */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-xl font-bold tracking-tight text-slate-900">
                Operations Dashboard
              </h1>
              <p className="text-xs text-slate-500">
                Real-time projects, inventory, crusher dispatches, and financial metrics.
              </p>
            </div>

            <div className="flex items-center gap-2">
              <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-xs">
                {(
                  [
                    { id: "today", label: "Today" },
                    { id: "7d", label: "7D" },
                    { id: "30d", label: "30D" },
                    { id: "fy", label: "FY" },
                  ] as const
                ).map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => setRange(r.id)}
                    className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                      range === r.id
                        ? "bg-teal-700 text-white"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    {r.label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() => queryClient.invalidateQueries()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 shadow-xs hover:bg-slate-50"
              >
                <RefreshCw className="h-3.5 w-3.5 text-slate-500" />
                Refresh
              </button>
            </div>
          </div>

          {/* 6 Animated KPI Cards with 10-Day SparkBars */}
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            <KpiCard
              index={0}
              title="Invoiced Revenue"
              prefix="₹"
              value={Math.round(overview?.kpis.invoicedRevenue.value ?? 0)}
              deltaPct={overview?.kpis.invoicedRevenue.deltaPct}
              sub={overview?.kpis.invoicedRevenue.sub}
              series={overview?.kpis.invoicedRevenue.series ?? []}
              tone="emerald"
              icon={IndianRupee}
              onClick={() => setActiveTab("billing")}
            />

            <KpiCard
              index={1}
              title="Collections"
              prefix="₹"
              value={Math.round(overview?.kpis.collections.value ?? 0)}
              deltaPct={overview?.kpis.collections.deltaPct}
              sub={overview?.kpis.collections.sub}
              series={overview?.kpis.collections.series ?? []}
              tone="blue"
              live={true}
              icon={Wallet}
              onClick={() => setActiveTab("finance")}
            />

            <KpiCard
              index={2}
              title="Expenses"
              prefix="₹"
              value={Math.round(overview?.kpis.expenses.value ?? 0)}
              deltaPct={overview?.kpis.expenses.deltaPct}
              sub={overview?.kpis.expenses.sub}
              series={overview?.kpis.expenses.series ?? []}
              tone="rose"
              icon={Wallet}
              onClick={() => setActiveTab("finance")}
            />

            <KpiCard
              index={3}
              title="Total Projects"
              value={overview?.kpis.activeProjects.value ?? 0}
              deltaPct={overview?.kpis.activeProjects.deltaPct}
              sub={overview?.kpis.activeProjects.sub}
              series={overview?.kpis.activeProjects.series ?? []}
              tone="purple"
              icon={HardHat}
              onClick={() => setActiveTab("projects")}
            />

            <KpiCard
              index={4}
              title="Pending Approvals"
              value={overview?.kpis.pendingApprovals.value ?? 0}
              sub={overview?.kpis.pendingApprovals.sub}
              series={overview?.kpis.pendingApprovals.series ?? []}
              tone="amber"
              icon={ClipboardCheck}
              onClick={() => setActiveTab("approvals")}
            />

            <KpiCard
              index={5}
              title="Crusher Dispatches"
              value={overview?.kpis.crusherDispatches.value ?? 0}
              deltaPct={overview?.kpis.crusherDispatches.deltaPct}
              sub={overview?.kpis.crusherDispatches.sub}
              series={overview?.kpis.crusherDispatches.series ?? []}
              tone="emerald"
              live={true}
              icon={Scale}
              onClick={() => setActiveTab("crusher")}
            />
          </div>

          {/* Animated Progress Rows: Projects by Budget & Stock by Material */}
          <div className="grid gap-6 lg:grid-cols-2">
            <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-900">
                  Projects by Budget
                </h2>
                <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium text-slate-600">
                  {overview?.projectsByBudget.length ?? 0} Projects
                </span>
              </div>
              <div className="space-y-3">
                {(overview?.projectsByBudget ?? []).slice(0, 5).map((p) => (
                  <ProgressRow
                    key={p.id}
                    label={`${p.code} · ${p.name}`}
                    ratio={p.budget > 0 ? p.spent / p.budget : 0}
                    danger={p.spent > p.budget}
                    tone="teal"
                    rightText={`₹${Math.round(p.budget / 100000)}L`}
                  />
                ))}
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-900">
                  Stock by Material
                </h2>
                <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium text-slate-600">
                  {overview?.stockByMaterial.length ?? 0} Materials
                </span>
              </div>
              <div className="space-y-3">
                {(overview?.stockByMaterial ?? []).slice(0, 5).map((s) => (
                  <ProgressRow
                    key={s.id}
                    label={s.name}
                    ratio={s.targetLevel > 0 ? s.qty / s.targetLevel : 0}
                    danger={s.qty <= s.minLevel}
                    tone="emerald"
                    rightText={`${s.qty.toLocaleString("en-IN")} ${s.unit}`}
                  />
                ))}
              </div>
            </div>
          </div>

          {/* Featured Operations Banner */}
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-gradient-to-r from-emerald-600 to-teal-700 p-6 text-white shadow-sm">
            <div className="max-w-xl">
              <h2 className="text-base font-bold">
                Active Operations & Inventory Register
              </h2>
              <p className="mt-1 text-xs text-emerald-50">
                Manage warehouse stock lots, track inter-department transfers,
                and review live Civil, Electrical, and Crusher operations.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setActiveTab("inventory")}
              className="inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2.5 text-xs font-semibold text-emerald-700 shadow-xs hover:bg-emerald-50"
            >
              <Boxes className="h-4 w-4" />
              Open Inventory Table
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* Bubbly Bar Chart + Actionable Alerts */}
          <div className="grid gap-6 lg:grid-cols-3">
            <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs lg:col-span-2">
              <div className="mb-4 flex items-center gap-2">
                <BarChart3 className="h-4 w-4 text-teal-700" />
                <h2 className="text-sm font-semibold text-slate-900">
                  Monthly Revenue vs Expenses (₹ Thousands)
                </h2>
              </div>
              <BubblyBarChart
                data={revVsExpChartData}
                primaryLabel="Revenue"
                secondaryLabel="Expenses"
                valuePrefix="₹"
                valueSuffix="k"
                height={250}
              />
            </div>

            <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
              <h2 className="mb-3 text-sm font-semibold text-slate-900">
                Actionable Alerts
              </h2>
              {(overview?.alerts ?? []).length === 0 ? (
                <p className="text-xs text-slate-500">
                  No active alerts for this period.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {(overview?.alerts ?? []).map((al) => (
                    <button
                      key={al.id}
                      type="button"
                      onClick={() => setActiveTab(al.href as ErpTabId)}
                      className="w-full rounded-xl border border-slate-100 bg-slate-50 p-3 text-left text-xs transition-colors hover:border-teal-200 hover:bg-teal-50/40"
                    >
                      <p className="font-semibold text-slate-900">{al.title}</p>
                      <p className="mt-0.5 text-[11px] text-slate-500">
                        {al.detail}
                      </p>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Security & Active Sessions */}
          <div className="grid gap-6 lg:grid-cols-2">
            <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    Two-Factor Authentication (TOTP MFA)
                  </h3>
                  <p className="text-xs text-slate-500">
                    {mfaSaved
                      ? "TOTP MFA is enabled on your account."
                      : "Mandatory for Owner/Admin roles by org configuration."}
                  </p>
                </div>
                <RippleButton onClick={handleSetupMfa} className="text-xs">
                  <KeyRound className="h-3.5 w-3.5" />
                  Configure TOTP MFA
                </RippleButton>
              </div>

              {mfaSecret && (
                <form
                  onSubmit={handleEnableMfa}
                  className="mt-4 space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4"
                >
                  <p className="text-xs text-slate-700">
                    Authenticator Secret:{" "}
                    <code className="rounded bg-white px-2 py-0.5 font-mono font-semibold text-slate-900">
                      {mfaSecret}
                    </code>
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      maxLength={6}
                      value={mfaCode}
                      onChange={(e) => setMfaCode(e.target.value)}
                      placeholder="6-digit code"
                      className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs"
                    />
                    <RippleButton type="submit" className="text-xs">
                      Verify & Enable
                    </RippleButton>
                  </div>
                </form>
              )}
            </div>

            <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
              <h3 className="text-sm font-semibold text-slate-900">
                Active Sessions ({sessions.length})
              </h3>
              <div className="mt-3 divide-y divide-slate-100">
                {sessions.map((s) => (
                  <div
                    key={s.id}
                    className="flex items-center justify-between gap-3 py-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium text-slate-900">
                        {s.userAgent || "Unknown client"}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        IP: {s.ipAddress || "n/a"} ·{" "}
                        {new Date(s.createdAt).toLocaleString()}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRevokeSession(s.id)}
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-red-200 px-2.5 py-1 text-red-600 hover:bg-red-50"
                    >
                      <Trash2 className="h-3 w-3" />
                      Revoke
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {activeTab === "civil" && <DepartmentProjectsPanel deptCode="CIVIL" />}
      {activeTab === "electrical" && (
        <DepartmentProjectsPanel deptCode="ELECTRICAL" />
      )}
      {activeTab === "crusher" && <CrusherTabPanel />}
      {activeTab === "projects" && <ProjectsTabPanel />}
      {activeTab === "inventory" && <InventoryTabPanel />}
      {activeTab === "procurement" && <ProcurementTabPanel />}
      {(activeTab === "billing" || activeTab === "approvals") && (
        <FinanceTabPanel />
      )}
      {activeTab === "finance" && (
        <div className="space-y-6">
          <ExpensesTabPanel />
          <FinanceTabPanel />
        </div>
      )}
      {activeTab === "customers" && <PartiesTabPanel type="customer" />}
      {activeTab === "suppliers" && <PartiesTabPanel type="supplier" />}
      {activeTab === "employees" && <HrTabPanel />}
      {(activeTab === "vehicles" || activeTab === "machinery") && (
        <FleetTabPanel />
      )}
      {activeTab === "documents" && <DocumentsTabPanel />}
      {activeTab === "notifications" && <NotificationsTabPanel />}
      {activeTab === "audit" && <AuditLogsTabPanel />}
      {activeTab === "settings" && <SettingsTabPanel />}
      {activeTab === "motion" && (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
          <MotionStudio />
        </div>
      )}
    </ErpShell>
  );
}
