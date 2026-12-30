"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowRight,
  Calendar,
  ClipboardCheck,
  HardHat,
  KeyRound,
  RefreshCw,
  Scale,
  Users,
  Zap,
} from "lucide-react";
import {
  DepartmentWorkspace,
  DprList,
} from "@/components/DepartmentWorkspace";
import { InventoryTabPanel } from "@/components/ErpModulePanels";
import { ErpShell, type ErpTabId } from "@/components/ErpShell";
import { useNotifications } from "@/components/notifications/NotificationContext";
import { apiFetch } from "@/lib/api";
import { useRealtimeSocket } from "@/lib/useRealtimeSocket";

interface MeResponse {
  user: {
    userId: string;
    organizationId: string;
    email: string;
    fullName?: string;
    roles?: string[];
    isSiteEmployee?: boolean;
  };
}

interface DeptOverviewItem {
  id: string;
  code: string;
  name: string;
  totalProjectsCount: number;
  ongoingProjectsCount: number;
  completedProjectsCount: number;
  employeeLoginsCount: number;
  updatesTodayCount: number;
  workersTodayCount: number;
  ongoingProjects: Array<{
    id: string;
    code: string;
    name: string;
    status: string;
    startDate: string | null;
    deadlineDate: string | null;
    location: string | null;
    assignedCount: number;
    updatesCount: number;
  }>;
}

interface RecentUpdateItem {
  id: string;
  reportDate: string;
  status: string;
  workSummary: string;
  tomorrowPlan: string | null;
  otherDetails: string | null;
  labourCount: number;
  project: {
    id: string;
    code: string;
    name: string;
    department: { code: string; name: string };
  };
  submittedBy: { id: string; fullName: string; email: string };
  usages: Array<{
    id: string;
    materialName: string | null;
    unitLabel: string | null;
    quantityUsed: string;
    material: {
      code: string;
      name: string;
      unit: { code: string };
    } | null;
  }>;
}

interface DashboardOverviewResponse {
  generatedAt: string;
  summary: {
    totalProjects: number;
    ongoingProjects: number;
    completedProjects: number;
    employeeLogins: number;
    updatesToday: number;
    workersToday: number;
    pendingReviews: number;
  };
  departmentsOverview: DeptOverviewItem[];
  recentUpdates: RecentUpdateItem[];
  crusherLive?: {
    salesTodayRs: string;
    collectionsTodayRs: string;
    purchasesTodayRs: string;
    productionTodayQty: string;
    dispatchesTodayCount: number;
    rawStockQty: string;
    finishedStockQty: string;
    dieselAvailableL: string;
    receivableRs: string;
    staffPresentToday: number;
    recentActivity: Array<{
      module: string;
      title: string;
      detail: string;
      amountRs: string;
      date: string;
      href: string;
    }>;
  };
}

const DEPT_STYLE: Record<
  string,
  {
    tab: ErpTabId;
    icon: React.ComponentType<{ className?: string }>;
    accent: string;
    badge: string;
  }
> = {
  CIVIL: {
    tab: "civil",
    icon: HardHat,
    accent: "border-t-teal-600",
    badge: "bg-teal-50 text-teal-800",
  },
  ELECTRICAL: {
    tab: "electrical",
    icon: Zap,
    accent: "border-t-amber-500",
    badge: "bg-amber-50 text-amber-800",
  },
  CRUSHER: {
    tab: "crusher",
    icon: Scale,
    accent: "border-t-emerald-600",
    badge: "bg-emerald-50 text-emerald-800",
  },
};

export default function DashboardPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { setAuthenticated } = useNotifications();

  const [user, setUser] = useState<MeResponse["user"] | null>(null);
  const [activeTab, setActiveTab] = useState<ErpTabId>("dashboard");

  useEffect(() => {
    let mounted = true;
    apiFetch<MeResponse>("/api/v1/auth/me")
      .then((res) => {
        if (!mounted) return;
        if (res.user.isSiteEmployee) {
          router.replace("/site");
          return;
        }
        const roles = res.user.roles ?? [];
        if (
          roles.length > 0 &&
          !roles.some((r) => ["OWNER", "ADMIN", "VIEWER"].includes(r))
        ) {
          router.replace("/crusher");
          return;
        }
        setUser(res.user);
        setAuthenticated(true);
      })
      .catch(() => {
        if (mounted) router.replace("/login");
      });

    return () => {
      mounted = false;
    };
  }, [router, setAuthenticated]);

  const wsStatus = useRealtimeSocket(Boolean(user));

  const { data: overview, isLoading } = useQuery<DashboardOverviewResponse>({
    queryKey: ["dashboard", "overview"],
    queryFn: () =>
      apiFetch<DashboardOverviewResponse>("/api/v1/dashboard/overview"),
    enabled: Boolean(user),
  });

  const approveDpr = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/api/v1/projects/dprs/${id}/approve`, { method: "POST" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      queryClient.invalidateQueries({ queryKey: ["dpr"] });
    },
  });

  if (!user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-500">
        Verifying session...
      </div>
    );
  }

  return (
    <ErpShell
      userEmail={user.email}
      userName={user.fullName}
      wsStatus={wsStatus}
      activeTab={activeTab}
      onTabChange={setActiveTab}
    >
      {activeTab === "dashboard" && (
        <div className="space-y-6">
          {/* Header */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-xl font-bold tracking-tight text-slate-900">
                JB Groups — Three-Department Overview
              </h1>
              <p className="text-xs text-slate-500">
                Civil Construction, Electrical, and Stone Crusher projects, employee
                logins, and daily site updates.
              </p>
            </div>

            <button
              type="button"
              onClick={() => queryClient.invalidateQueries()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-xs hover:bg-slate-50"
            >
              <RefreshCw className="h-3.5 w-3.5 text-slate-500" />
              Refresh
            </button>
          </div>

          {/* 4 Simple Summary Cards */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span className="font-medium">Ongoing Projects</span>
                <HardHat className="h-4 w-4 text-teal-700" />
              </div>
              <p className="mt-2 text-2xl font-bold text-slate-900">
                {overview?.summary.ongoingProjects ?? 0}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                {overview?.summary.completedProjects ?? 0} completed
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span className="font-medium">Employee Logins</span>
                <KeyRound className="h-4 w-4 text-teal-700" />
              </div>
              <p className="mt-2 text-2xl font-bold text-slate-900">
                {overview?.summary.employeeLogins ?? 0}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Active mobile & sub-dept accounts
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span className="font-medium">Updates Today</span>
                <ClipboardCheck className="h-4 w-4 text-emerald-600" />
              </div>
              <p className="mt-2 text-2xl font-bold text-slate-900">
                {overview?.summary.updatesToday ?? 0}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                {overview?.summary.pendingReviews ?? 0} pending review
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span className="font-medium">Workers Today</span>
                <Users className="h-4 w-4 text-amber-600" />
              </div>
              <p className="mt-2 text-2xl font-bold text-slate-900">
                {overview?.summary.workersToday ?? 0}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Across all 3 departments
              </p>
            </div>
          </div>

          {/* 3 Department Overview Cards */}
          <div className="grid gap-5 lg:grid-cols-3">
            {isLoading && !overview ? (
              <div className="rounded-2xl border border-slate-200 bg-white p-6 text-xs text-slate-500 lg:col-span-3">
                Loading departments overview...
              </div>
            ) : (
              (overview?.departmentsOverview ?? []).map((dept) => {
                const style = DEPT_STYLE[dept.code] ?? DEPT_STYLE.CIVIL;
                const Icon = style.icon;
                return (
                  <div
                    key={dept.id}
                    className={`flex flex-col justify-between rounded-2xl border border-slate-200 border-t-4 ${style.accent} bg-white p-5 shadow-xs`}
                  >
                    <div className="space-y-4">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                          <span
                            className={`flex h-9 w-9 items-center justify-center rounded-xl ${style.badge}`}
                          >
                            <Icon className="h-5 w-5" />
                          </span>
                          <div>
                            <h2 className="text-sm font-bold text-slate-900">
                              {dept.name}
                            </h2>
                            <p className="text-[11px] text-slate-500">
                              {dept.employeeLoginsCount} employee login(s)
                            </p>
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-3 gap-2 rounded-xl bg-slate-50 p-3 text-center">
                        <div>
                          <p className="text-base font-bold text-slate-900">
                            {dept.ongoingProjectsCount}
                          </p>
                          <p className="text-[10px] font-medium text-slate-500">
                            Ongoing
                          </p>
                        </div>
                        <div>
                          <p className="text-base font-bold text-slate-900">
                            {dept.updatesTodayCount}
                          </p>
                          <p className="text-[10px] font-medium text-slate-500">
                            Updates Today
                          </p>
                        </div>
                        <div>
                          <p className="text-base font-bold text-slate-900">
                            {dept.workersTodayCount}
                          </p>
                          <p className="text-[10px] font-medium text-slate-500">
                            Workers
                          </p>
                        </div>
                      </div>

                      <div className="space-y-2">
                        {dept.code === "CRUSHER" && overview?.crusherLive ? (
                          <>
                            <p className="text-[11px] font-semibold uppercase tracking-wide text-amber-700">
                              Live Plant Operations
                            </p>
                            <div className="grid grid-cols-2 gap-2 text-xs">
                              <div className="rounded-xl border border-amber-100 bg-amber-50/50 px-3 py-2">
                                <div className="text-[10px] text-slate-500">Today Sales</div>
                                <div className="font-bold text-slate-900">
                                  ₹{Number(overview.crusherLive.salesTodayRs).toLocaleString("en-IN")}
                                </div>
                              </div>
                              <div className="rounded-xl border border-emerald-100 bg-emerald-50/50 px-3 py-2">
                                <div className="text-[10px] text-slate-500">Today Collections</div>
                                <div className="font-bold text-emerald-700">
                                  ₹{Number(overview.crusherLive.collectionsTodayRs).toLocaleString("en-IN")}
                                </div>
                              </div>
                              <div className="rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2">
                                <div className="text-[10px] text-slate-500">Production / Stock</div>
                                <div className="font-bold text-slate-900">
                                  {Number(overview.crusherLive.productionTodayQty).toFixed(0)} /{" "}
                                  {Number(overview.crusherLive.finishedStockQty).toFixed(0)}
                                </div>
                              </div>
                              <div className="rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2">
                                <div className="text-[10px] text-slate-500">Diesel / Receivable</div>
                                <div className="font-bold text-slate-900">
                                  {Number(overview.crusherLive.dieselAvailableL).toFixed(0)}L · ₹
                                  {Number(overview.crusherLive.receivableRs).toLocaleString("en-IN")}
                                </div>
                              </div>
                            </div>
                          </>
                        ) : (
                          <>
                            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                              Ongoing Projects
                            </p>
                            {dept.ongoingProjects.length === 0 ? (
                              <p className="text-xs text-slate-500">
                                No ongoing projects yet.
                              </p>
                            ) : (
                              <div className="space-y-2">
                                {dept.ongoingProjects.map((p) => (
                                  <div
                                    key={p.id}
                                    className="rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2 text-xs"
                                  >
                                    <div className="flex items-center justify-between gap-2">
                                      <span className="truncate font-semibold text-slate-900">
                                        {p.name}
                                      </span>
                                      <span className="shrink-0 font-mono text-[10px] text-slate-500">
                                        {p.code}
                                      </span>
                                    </div>
                                    <div className="mt-1 flex items-center justify-between text-[11px] text-slate-500">
                                      <span className="inline-flex items-center gap-1">
                                        <Calendar className="h-3 w-3" />
                                        Due:{" "}
                                        {p.deadlineDate
                                          ? p.deadlineDate.slice(0, 10)
                                          : "No deadline"}
                                      </span>
                                      <span>{p.updatesCount} updates</span>
                                    </div>
                                  </div>
                                ))}
                              </div>
                            )}
                          </>
                        )}
                      </div>
                    </div>

                    {dept.code === "CRUSHER" ? (
                      <Link
                        href="/crusher"
                        className="mt-5 inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-amber-600 px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-amber-700"
                      >
                        Open Crusher Executive Dashboard
                        <ArrowRight className="h-3.5 w-3.5" />
                      </Link>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setActiveTab(style.tab)}
                        className="mt-5 inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-teal-700"
                      >
                        Open {dept.code.charAt(0) + dept.code.slice(1).toLowerCase()}{" "}
                        Department
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {/* Live Stone Crusher Sub-Department Activity */}
          {overview?.crusherLive && overview.crusherLive.recentActivity.length > 0 && (
            <div className="rounded-2xl border border-amber-200 bg-white p-5 shadow-xs">
              <div className="mb-3 flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-bold text-slate-900">
                    Live Crusher Sub-Department Updates
                  </h2>
                  <p className="text-xs text-slate-500">
                    Procurement, Production, Sales Slips, and Collections linked in real time.
                  </p>
                </div>
                <Link
                  href="/crusher"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700 hover:underline"
                >
                  Crusher Dashboard
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                {overview.crusherLive.recentActivity.map((item, idx) => (
                  <Link
                    key={`${item.module}-${idx}`}
                    href={item.href}
                    className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 hover:border-amber-400"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                        {item.module}
                      </span>
                      <span className="text-[10px] text-slate-400">{item.date}</span>
                    </div>
                    <p className="mt-1.5 truncate text-xs font-semibold text-slate-900">
                      {item.title}
                    </p>
                    <div className="mt-1 flex items-center justify-between text-[11px] text-slate-500">
                      <span className="truncate">{item.detail}</span>
                      <span className="font-bold text-slate-900 shrink-0 ml-1">
                        ₹{Number(item.amountRs).toLocaleString("en-IN")}
                      </span>
                    </div>
                  </Link>
                ))}
              </div>
            </div>
          )}

          {/* Recent Daily Updates Across All 3 Departments */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
            <div className="mb-3 flex items-center justify-between">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  Latest Daily Site Updates (All Departments)
                </h2>
                <p className="text-xs text-slate-500">
                  Real-time updates submitted by employees from project sites.
                </p>
              </div>
            </div>
            <DprList
              dprs={overview?.recentUpdates ?? []}
              onApprove={(id) => approveDpr.mutate(id)}
            />
          </div>
        </div>
      )}

      {activeTab === "civil" && <DepartmentWorkspace deptCode="CIVIL" />}
      {activeTab === "electrical" && (
        <DepartmentWorkspace deptCode="ELECTRICAL" />
      )}
      {activeTab === "crusher" && <DepartmentWorkspace deptCode="CRUSHER" />}
      {activeTab === "inventory" && <InventoryTabPanel />}
    </ErpShell>
  );
}
