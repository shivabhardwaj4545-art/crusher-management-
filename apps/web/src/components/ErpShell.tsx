"use client";

import React, { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { motion } from "framer-motion";
import {
  ArrowRight,
  Boxes,
  Building2,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  FileSpreadsheet,
  FolderOpen,
  HardHat,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  PlusCircle,
  Receipt,
  Scale,
  Settings,
  ShieldCheck,
  ShoppingCart,
  Sparkles,
  Truck,
  Users,
  Wallet,
  Wrench,
  X,
  Zap,
} from "lucide-react";
import { CrusherLogo } from "@/components/CrusherLogo";
import { NotificationBell } from "@/components/notifications/NotificationBell";
import { apiFetch } from "@/lib/api";
import type { ConnectionStatus } from "@/lib/useRealtimeSocket";

export type ErpTabId =
  | "dashboard"
  | "civil"
  | "electrical"
  | "crusher"
  | "projects"
  | "inventory"
  | "procurement"
  | "billing"
  | "finance"
  | "customers"
  | "suppliers"
  | "employees"
  | "vehicles"
  | "machinery"
  | "approvals"
  | "reports"
  | "documents"
  | "notifications"
  | "audit"
  | "settings"
  | "motion";

export interface NavItem {
  id: ErpTabId;
  href: string;
  label: string;
  group: "MAIN MENU" | "ADMINISTRATION";
  icon: React.ComponentType<{ className?: string }>;
}

export const ERP_NAV_ITEMS: NavItem[] = [
  { id: "dashboard", href: "/dashboard", label: "Dashboard", group: "MAIN MENU", icon: LayoutDashboard },
  { id: "civil", href: "/projects", label: "Civil Department", group: "MAIN MENU", icon: HardHat },
  { id: "electrical", href: "/projects", label: "Electrical Department", group: "MAIN MENU", icon: Zap },
  { id: "crusher", href: "/crusher", label: "Crusher & Weighbridge", group: "MAIN MENU", icon: Scale },
  { id: "projects", href: "/projects", label: "Projects & DPR", group: "MAIN MENU", icon: Building2 },
  { id: "inventory", href: "/inventory", label: "Inventory & Stock", group: "MAIN MENU", icon: Boxes },
  { id: "procurement", href: "/inventory", label: "Procurement", group: "MAIN MENU", icon: ShoppingCart },
  { id: "billing", href: "/finance", label: "Sales & Billing", group: "MAIN MENU", icon: Receipt },
  { id: "finance", href: "/finance", label: "Finance & Expenses", group: "MAIN MENU", icon: Wallet },
  { id: "approvals", href: "/finance", label: "Approvals", group: "MAIN MENU", icon: ClipboardCheck },
  { id: "customers", href: "/finance", label: "Customers", group: "ADMINISTRATION", icon: Users },
  { id: "suppliers", href: "/finance", label: "Suppliers", group: "ADMINISTRATION", icon: Users },
  { id: "employees", href: "/hr", label: "Employees & HR", group: "ADMINISTRATION", icon: Users },
  { id: "vehicles", href: "/fleet", label: "Vehicles", group: "ADMINISTRATION", icon: Truck },
  { id: "machinery", href: "/fleet", label: "Machinery", group: "ADMINISTRATION", icon: Wrench },
  { id: "documents", href: "/dashboard", label: "Documents", group: "ADMINISTRATION", icon: FolderOpen },
  { id: "audit", href: "/dashboard", label: "Audit Logs", group: "ADMINISTRATION", icon: History },
  { id: "settings", href: "/dashboard", label: "System Settings", group: "ADMINISTRATION", icon: Settings },
  { id: "motion", href: "/", label: "Motion Studio", group: "ADMINISTRATION", icon: Sparkles },
];

export interface ErpShellProps {
  children: React.ReactNode;
  userEmail?: string;
  wsStatus?: ConnectionStatus;
  activeTab?: ErpTabId;
  onTabChange?: (tab: ErpTabId) => void;
  department?: string;
  onDepartmentChange?: (dept: string) => void;
  fiscalYear?: string;
  onFiscalYearChange?: (fy: string) => void;
}

export function ErpShell({
  children,
  userEmail,
  activeTab = "dashboard",
  onTabChange,
}: ErpShellProps) {
  const pathname = usePathname();
  const router = useRouter();

  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [quickActionsOpen, setQuickActionsOpen] = useState(false);

  const activeItem =
    ERP_NAV_ITEMS.find((i) => i.id === activeTab) ?? ERP_NAV_ITEMS[0];

  const handleLogout = async () => {
    await apiFetch("/api/v1/auth/logout", { method: "POST" }).catch(() => {});
    router.replace("/login");
  };

  const renderGroup = (group: "MAIN MENU" | "ADMINISTRATION") => {
    const items = ERP_NAV_ITEMS.filter((i) => i.group === group);
    return (
      <div className="space-y-0.5">
        {!collapsed && (
          <p className="px-3 pt-3 pb-1 text-[10px] font-semibold tracking-wider text-slate-400 uppercase">
            {group}
          </p>
        )}
        {items.map((item) => {
          const Icon = item.icon;
          const active = activeTab
            ? activeTab === item.id
            : pathname === item.href;

          if (onTabChange) {
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onTabChange(item.id);
                  setMobileOpen(false);
                }}
                className={`relative group flex w-full items-center rounded-lg py-1.5 text-left text-xs font-medium transition-colors ${
                  collapsed ? "justify-center px-0" : "gap-2.5 px-3"
                } ${
                  active
                    ? "text-teal-800"
                    : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="sidebar-active-pill"
                    transition={{ type: "spring", stiffness: 380, damping: 32 }}
                    className="absolute inset-0 rounded-lg bg-teal-50"
                  />
                )}
                <Icon
                  className={`relative z-10 h-4 w-4 shrink-0 ${
                    active ? "text-teal-700" : "text-slate-400 group-hover:text-slate-700"
                  }`}
                />
                {!collapsed && (
                  <span className="relative z-10 truncate">{item.label}</span>
                )}
              </button>
            );
          }

          return (
            <Link
              key={item.id}
              href={item.href}
              onClick={() => setMobileOpen(false)}
              className={`group flex items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium transition-colors ${
                active
                  ? "bg-teal-50 text-teal-800"
                  : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
              }`}
            >
              <Icon
                className={`h-4 w-4 shrink-0 ${
                  active ? "text-teal-700" : "text-slate-400 group-hover:text-slate-700"
                }`}
              />
              {!collapsed && <span className="truncate">{item.label}</span>}
            </Link>
          );
        })}
      </div>
    );
  };

  const SidebarContent = (
    <div className="flex h-full flex-col border-r border-slate-200 bg-white text-slate-800">
      {/* Brand */}
      <div
        className={`flex h-14 items-center border-b border-slate-100 ${
          collapsed ? "justify-center px-2" : "justify-between px-3.5"
        }`}
      >
        <div className="flex items-center gap-2.5 overflow-hidden">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-teal-950 text-teal-300">
            <CrusherLogo className="h-5 w-5" />
          </div>
          {!collapsed && (
            <div className="truncate">
              <p className="text-xs font-bold tracking-tight text-slate-900">
                aiKODX Crusher
              </p>
              <p className="text-[10px] text-slate-500">
                Crusher · Civil · Electrical
              </p>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          aria-label="Close menu"
          className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 lg:hidden"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Prominent Quick Actions Button */}
      <div className="px-3 pt-3">
        <button
          type="button"
          onClick={() => setQuickActionsOpen(true)}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-teal-700 px-3 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-teal-600"
        >
          <Sparkles className="h-3.5 w-3.5 shrink-0" />
          {!collapsed && <span>Quick Actions</span>}
        </button>
      </div>

      {/* Grouped Navigation */}
      <nav className="no-scrollbar flex-1 overflow-y-auto px-2.5 pb-3">
        {renderGroup("MAIN MENU")}
        {renderGroup("ADMINISTRATION")}
      </nav>

      {/* Sign Out */}
      <div className="border-t border-slate-100 p-3">
        <button
          type="button"
          onClick={handleLogout}
          className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900"
        >
          <LogOut className="h-4 w-4 shrink-0 text-slate-400" />
          {!collapsed && <span>Sign out</span>}
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen w-full overflow-x-clip bg-[#F8FAFC] text-slate-900">
      {/* Desktop Sidebar */}
      <aside
        className={`hidden shrink-0 transition-[width] duration-200 lg:block ${
          collapsed ? "w-[68px]" : "w-60"
        }`}
      >
        <div className="sticky top-0 h-screen">{SidebarContent}</div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            onClick={() => setMobileOpen(false)}
            className="fixed inset-0 bg-slate-950/40"
          />
          <aside className="relative z-10 h-full w-60 shadow-2xl">
            {SidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Clean Breadcrumb Top Bar (No Horizontal Tabs, No Notification Animation) */}
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-slate-200 bg-white px-4 sm:px-6">
          <div className="flex items-center gap-2.5 text-xs">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open menu"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 lg:hidden"
            >
              <Menu className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setCollapsed((c) => !c)}
              aria-label={collapsed ? "Open sidebar" : "Close sidebar"}
              title={collapsed ? "Open sidebar" : "Close sidebar"}
              className="hidden h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 lg:inline-flex"
            >
              {collapsed ? (
                <PanelLeftOpen className="h-4 w-4" />
              ) : (
                <PanelLeftClose className="h-4 w-4" />
              )}
            </button>
            <span className="font-semibold text-slate-900">aiKODX Crusher</span>
            <span className="text-slate-300">/</span>
            <span className="text-slate-500">{activeItem.label}</span>
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setQuickActionsOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-full bg-teal-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-600"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>Quick Actions</span>
            </button>

            <NotificationBell
              onNavigate={(tab) => onTabChange?.(tab as ErpTabId)}
            />

            <div className="flex items-center gap-2 border-l border-slate-200 pl-3">
              <div className="flex h-7 w-7 items-center justify-center rounded-full bg-teal-700 text-[11px] font-bold text-white">
                {userEmail ? userEmail.slice(0, 2).toUpperCase() : "AO"}
              </div>
              <div className="hidden text-left sm:block">
                <p className="text-xs font-semibold text-slate-800">
                  {userEmail ?? "Owner"}
                </p>
                <p className="text-[10px] font-medium text-slate-400">OWNER</p>
              </div>
            </div>
          </div>
        </header>

        <main className="w-full flex-1 p-4 sm:p-6">
          {children}
        </main>
      </div>

      {/* Quick Workspace Actions Modal (Matching Image 2) */}
      {quickActionsOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="w-full max-w-2xl rounded-2xl bg-white p-6 shadow-2xl">
            <div className="mb-5 flex items-start justify-between">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#0B1426] text-sky-400">
                  <CrusherLogo className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    Quick Workspace Actions
                  </h2>
                  <p className="text-xs text-slate-500">
                    Select a task to proceed in aiKODX Crusher & Infra workspace
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setQuickActionsOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <button
                type="button"
                onClick={() => {
                  onTabChange?.("projects");
                  setQuickActionsOpen(false);
                }}
                className="flex flex-col justify-between rounded-xl border border-slate-200 p-4 text-left transition-colors hover:border-teal-300 hover:bg-teal-50/40"
              >
                <div>
                  <div className="mb-3 flex items-center justify-between">
                    <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-teal-700 text-white">
                      <PlusCircle className="h-4 w-4" />
                    </span>
                    <span className="rounded-full bg-teal-50 px-2 py-0.5 text-[10px] font-semibold text-teal-800">
                      OPTION 1
                    </span>
                  </div>
                  <p className="text-sm font-semibold text-slate-900">
                    1. Submit DPR
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-slate-500">
                    Log daily site progress, labour muster, and material usage.
                  </p>
                </div>
                <span className="mt-4 inline-flex items-center justify-between text-xs font-semibold text-teal-700">
                  Create New <ArrowRight className="h-3.5 w-3.5" />
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onTabChange?.("crusher");
                  setQuickActionsOpen(false);
                }}
                className="flex flex-col justify-between rounded-xl border border-emerald-200 bg-emerald-50/20 p-4 text-left transition-colors hover:border-emerald-400 hover:bg-emerald-50/50"
              >
                <div>
                  <div className="mb-3 flex items-center justify-between">
                    <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-600 text-white">
                      <Scale className="h-4 w-4" />
                    </span>
                    <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                      OPTION 2
                    </span>
                  </div>
                  <p className="text-sm font-semibold text-slate-900">
                    2. Weighbridge Dispatch
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-slate-500">
                    Record tare/gross weights and post crusher aggregate dispatch.
                  </p>
                </div>
                <span className="mt-4 inline-flex items-center justify-between text-xs font-semibold text-emerald-700">
                  Open Weighbridge <ArrowRight className="h-3.5 w-3.5" />
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onTabChange?.("inventory");
                  setQuickActionsOpen(false);
                }}
                className="flex flex-col justify-between rounded-xl border border-slate-200 p-4 text-left transition-colors hover:border-teal-300 hover:bg-teal-50/40"
              >
                <div>
                  <div className="mb-3 flex items-center justify-between">
                    <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-teal-700 text-white">
                      <Boxes className="h-4 w-4" />
                    </span>
                    <span className="rounded-full bg-teal-50 px-2 py-0.5 text-[10px] font-semibold text-teal-800">
                      OPTION 3
                    </span>
                  </div>
                  <p className="text-sm font-semibold text-slate-900">
                    3. Inventory Details
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-slate-500">
                    View stock balances across warehouses and inter-dept transfers.
                  </p>
                </div>
                <span className="mt-4 inline-flex items-center justify-between text-xs font-semibold text-teal-700">
                  View Inventory <ArrowRight className="h-3.5 w-3.5" />
                </span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
