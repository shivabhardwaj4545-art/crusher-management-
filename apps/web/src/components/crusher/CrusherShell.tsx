"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  ArrowLeft,
  BarChart3,
  BookOpen,
  Boxes,
  CalendarClock,
  ChevronDown,
  ChevronRight,
  Factory,
  FileCheck2,
  FileSpreadsheet,
  Fuel,
  History,
  Home,
  KeyRound,
  Layers,
  LayoutDashboard,
  LogOut,
  MapPin,
  Menu,
  Navigation,
  PackageCheck,
  PanelLeftClose,
  PanelLeftOpen,
  Radar,
  Receipt,
  Settings,
  Shield,
  ShoppingCart,
  SlidersHorizontal,
  TrendingUp,
  Truck,
  Upload,
  Users,
  Wallet,
  Wrench,
  X,
} from "lucide-react";
import { CrusherLogo } from "@/components/CrusherLogo";
import { NotificationBell } from "@/components/notifications/NotificationBell";
import { apiFetch, refreshSessionOnce } from "@/lib/api";
import { useRealtimeSocket } from "@/lib/useRealtimeSocket";

export interface CrusherMeUser {
  userId: string;
  organizationId: string;
  email: string;
  fullName?: string;
  roles?: string[];
  permissions?: string[];
  isSiteEmployee?: boolean;
}

interface CrusherNavItem {
  label: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  requiredPerm?: { resource: string; action: string };
}

interface CrusherNavGroup {
  id: string;
  title: string;
  items: CrusherNavItem[];
}

const CRUSHER_NAV_GROUPS: CrusherNavGroup[] = [
  {
    id: "overview",
    title: "Overview",
    items: [
      {
        label: "Crusher Dashboard",
        href: "/crusher",
        icon: LayoutDashboard,
        requiredPerm: { resource: "crusher", action: "read" },
      },
    ],
  },
  {
    id: "procurement",
    title: "Procurement & Sourcing",
    items: [
      {
        label: "Purchases & Sourcing",
        href: "/crusher/purchases",
        icon: ShoppingCart,
        requiredPerm: { resource: "sourcing", action: "read" },
      },
      {
        label: "Own Source Master",
        href: "/crusher/sources",
        icon: MapPin,
        requiredPerm: { resource: "sources", action: "read" },
      },
      {
        label: "Supplier Master",
        href: "/crusher/suppliers",
        icon: Truck,
        requiredPerm: { resource: "parties", action: "read" },
      },
      {
        label: "Purchase Payments & Ledger",
        href: "/crusher/purchase-payments",
        icon: Receipt,
        requiredPerm: { resource: "sourcing", action: "read" },
      },
    ],
  },
  {
    id: "production",
    title: "Production & Inventory",
    items: [
      {
        label: "Raw Material Inventory",
        href: "/crusher/raw-inventory",
        icon: Layers,
        requiredPerm: { resource: "inventory", action: "read" },
      },
      {
        label: "Crusher Production",
        href: "/crusher/production",
        icon: Factory,
        requiredPerm: { resource: "production", action: "read" },
      },
      {
        label: "Finished Goods Inventory",
        href: "/crusher/finished-inventory",
        icon: PackageCheck,
        requiredPerm: { resource: "inventory", action: "read" },
      },
      {
        label: "Stock Adjustments",
        href: "/crusher/stock-adjustments",
        icon: SlidersHorizontal,
        requiredPerm: { resource: "inventory", action: "read" },
      },
      {
        label: "Material Master & Units",
        href: "/crusher/materials",
        icon: Boxes,
        requiredPerm: { resource: "materials", action: "read" },
      },
    ],
  },
  {
    id: "sales",
    title: "Sales & Dispatch",
    items: [
      {
        label: "Loading & Dispatch",
        href: "/crusher/dispatch",
        icon: Truck,
        requiredPerm: { resource: "dispatches", action: "read" },
      },
      {
        label: "Sales Register",
        href: "/crusher/sales",
        icon: TrendingUp,
        requiredPerm: { resource: "dispatches", action: "read" },
      },
      {
        label: "Customer Master",
        href: "/crusher/customers",
        icon: Users,
        requiredPerm: { resource: "parties", action: "read" },
      },
    ],
  },
  {
    id: "finance",
    title: "Finance & Fuel",
    items: [
      {
        label: "Payment Collection",
        href: "/crusher/payments",
        icon: Wallet,
        requiredPerm: { resource: "finance", action: "read" },
      },
      {
        label: "Customer-wise Ledger",
        href: "/crusher/customer-ledger",
        icon: BookOpen,
        requiredPerm: { resource: "finance", action: "read" },
      },
      {
        label: "Customer-wise GST",
        href: "/crusher/customer-gst",
        icon: BarChart3,
        requiredPerm: { resource: "finance", action: "read" },
      },
      {
        label: "Customer History (PDF)",
        href: "/crusher/customer-history",
        icon: Receipt,
        requiredPerm: { resource: "finance", action: "read" },
      },
      {
        label: "Overhead Expenses",
        href: "/crusher/expenses",
        icon: Receipt,
        requiredPerm: { resource: "expenses", action: "read" },
      },
      {
        label: "Costing & Profitability",
        href: "/crusher/profitability",
        icon: BarChart3,
        requiredPerm: { resource: "reports", action: "read" },
      },
      {
        label: "Fuel Tanks & Tickets",
        href: "/crusher/fuel",
        icon: Fuel,
        requiredPerm: { resource: "fuel", action: "read" },
      },
    ],
  },
  {
    id: "fleet",
    title: "Vehicles & Machinery",
    items: [
      {
        label: "Vehicles & Trips",
        href: "/crusher/vehicles",
        icon: Navigation,
        requiredPerm: { resource: "fleet", action: "read" },
      },
      {
        label: "Machinery & Running Logs",
        href: "/crusher/machinery",
        icon: Factory,
        requiredPerm: { resource: "machinery", action: "read" },
      },
      {
        label: "Repairs & Maintenance",
        href: "/crusher/maintenance",
        icon: Wrench,
        requiredPerm: { resource: "fleet", action: "read" },
      },
      {
        label: "Vehicle-wise Docs",
        href: "/crusher/vehicle-documents",
        icon: FileCheck2,
        requiredPerm: { resource: "fleet", action: "read" },
      },
      {
        label: "GPS Tracking",
        href: "/crusher/gps",
        icon: Radar,
        requiredPerm: { resource: "fleet", action: "read" },
      },
    ],
  },
  {
    id: "admin",
    title: "Administration",
    items: [
      {
        label: "Employees & Attendance",
        href: "/crusher/employees",
        icon: Users,
        requiredPerm: { resource: "hr", action: "read" },
      },
      {
        label: "Salary & Advances",
        href: "/crusher/salary",
        icon: Wallet,
        requiredPerm: { resource: "hr", action: "read" },
      },
      {
        label: "Firm & Compliance",
        href: "/crusher/compliance",
        icon: Shield,
        requiredPerm: { resource: "compliance", action: "read" },
      },
      {
        label: "Renewal Calendar",
        href: "/crusher/renewals",
        icon: CalendarClock,
        requiredPerm: { resource: "compliance", action: "read" },
      },
      {
        label: "Reports & Exports",
        href: "/crusher/reports",
        icon: FileSpreadsheet,
        requiredPerm: { resource: "reports", action: "read" },
      },
      {
        label: "Audit Logs",
        href: "/crusher/audit-logs",
        icon: History,
        requiredPerm: { resource: "audit", action: "read" },
      },
      {
        label: "Staff Logins & Access",
        href: "/crusher/access",
        icon: KeyRound,
        requiredPerm: { resource: "users", action: "manage" },
      },
      {
        label: "Past Records & Import",
        href: "/crusher/past-records",
        icon: Upload,
        requiredPerm: { resource: "crusher", action: "manage" },
      },
      {
        label: "Plant Config & Roles",
        href: "/crusher/settings",
        icon: Settings,
        requiredPerm: { resource: "crusher", action: "manage" },
      },
    ],
  },
];

const EXEC_OR_ADMIN_ROLES = new Set([
  "OWNER",
  "ADMIN",
  "CRUSHER_MANAGER",
  "AUDITOR",
  "VIEWER",
]);

const SUB_DEPT_ALLOWED_PATHS: Record<string, string[]> = {
  PURCHASE_OPERATOR: [
    "/crusher",
    "/crusher/purchases",
    "/crusher/sources",
    "/crusher/suppliers",
    "/crusher/purchase-payments",
  ],
  PRODUCTION_SUPERVISOR: [
    "/crusher",
    "/crusher/production",
    "/crusher/raw-inventory",
    "/crusher/finished-inventory",
    "/crusher/stock-adjustments",
    "/crusher/materials",
  ],
  STOREKEEPER: [
    "/crusher",
    "/crusher/raw-inventory",
    "/crusher/finished-inventory",
    "/crusher/stock-adjustments",
    "/crusher/fuel",
  ],
  BILLING_OPERATOR: [
    "/crusher",
    "/crusher/dispatch",
    "/crusher/sales",
    "/crusher/customers",
  ],
  VEHICLE_MANAGER: [
    "/crusher",
    "/crusher/vehicles",
    "/crusher/machinery",
    "/crusher/maintenance",
    "/crusher/vehicle-documents",
    "/crusher/gps",
    "/crusher/fuel",
  ],
  ACCOUNTANT: [
    "/crusher",
    "/crusher/payments",
    "/crusher/customer-ledger",
    "/crusher/customer-gst",
    "/crusher/customer-history",
    "/crusher/expenses",
    "/crusher/profitability",
  ],
  HR_OPERATOR: [
    "/crusher",
    "/crusher/employees",
    "/crusher/salary",
    "/crusher/compliance",
    "/crusher/renewals",
  ],
  COMPLIANCE_OFFICER: [
    "/crusher",
    "/crusher/compliance",
    "/crusher/renewals",
  ],
};

export function isSubDeptScopedUser(user: CrusherMeUser | null | undefined): boolean {
  if (!user?.roles || user.roles.length === 0) return false;
  if (user.roles.some((r) => EXEC_OR_ADMIN_ROLES.has(r))) return false;
  return user.roles.some((r) => Boolean(SUB_DEPT_ALLOWED_PATHS[r]));
}

export function canAccessCrusherRoute(
  user: CrusherMeUser | null | undefined,
  href: string
): boolean {
  if (!user) return false;
  if (!isSubDeptScopedUser(user)) return true;
  const normalized = href.split("?")[0];
  for (const role of user.roles ?? []) {
    const allowed = SUB_DEPT_ALLOWED_PATHS[role];
    if (
      allowed?.some(
        (p) => normalized === p || (p !== "/crusher" && normalized.startsWith(`${p}/`))
      )
    ) {
      return true;
    }
  }
  return false;
}

export function hasCrusherPermission(
  permissions: string[] | undefined,
  resource: string,
  action: string
): boolean {
  if (!permissions || permissions.length === 0) return false;
  return (
    permissions.includes("*:*") ||
    permissions.includes(`${resource}:*`) ||
    permissions.includes(`${resource}:${action}`)
  );
}

export function CrusherShell({
  title,
  children,
}: {
  title: string;
  children: (user: CrusherMeUser) => React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [user, setUser] = useState<CrusherMeUser | null>(null);
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({
    overview: true,
    procurement: true,
    production: true,
    sales: true,
    finance: true,
    fleet: true,
    admin: true,
  });

  useEffect(() => {
    let mounted = true;
    apiFetch<{ user: CrusherMeUser }>("/api/v1/auth/me")
      .then((res) => {
        if (!mounted) return;
        if (res.user?.isSiteEmployee) {
          router.replace("/site");
          return;
        }
        if (
          pathname &&
          pathname !== "/crusher" &&
          !canAccessCrusherRoute(res.user, pathname)
        ) {
          router.replace("/crusher");
          return;
        }
        setUser(res.user);
      })
      .catch(() => {
        if (mounted) router.replace("/login");
      });

    const onProfileUpdated = (evt: Event) => {
      const detail = (evt as CustomEvent<{ email?: string; fullName?: string }>).detail;
      if (!detail || !mounted) return;
      setUser((prev) =>
        prev
          ? {
              ...prev,
              email: detail.email ?? prev.email,
              fullName: detail.fullName ?? prev.fullName,
            }
          : prev
      );
    };
    window.addEventListener("aikodx:profile-updated", onProfileUpdated);

    return () => {
      mounted = false;
      window.removeEventListener("aikodx:profile-updated", onProfileUpdated);
    };
  }, [router]);

  const wsStatus = useRealtimeSocket(Boolean(user));

  // Keep the 15-minute access cookie fresh while the operator stays in the workspace
  useEffect(() => {
    if (!user) return;
    const interval = setInterval(() => {
      if (document.visibilityState === "visible") {
        void refreshSessionOnce();
      }
    }, 10 * 60 * 1000);
    return () => clearInterval(interval);
  }, [user]);

  const handleLogout = async () => {
    await apiFetch("/api/v1/auth/logout", { method: "POST" }).catch(() => { });
    router.replace("/login");
  };

  if (!user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-500">
        Verifying Crusher Workspace session...
      </div>
    );
  }

  const visibleGroups = CRUSHER_ROLE_FILTER(CRUSHER_NAV_GROUPS, user);

  const isAdminPanelUser =
    hasCrusherPermission(user.permissions, "users", "manage") ||
    Boolean(
      user.roles?.some((r) => ["OWNER", "ADMIN", "VIEWER"].includes(r))
    );

  const SidebarBody = (
    <div className="flex h-full flex-col bg-[#09435B] text-slate-100 border-r border-white/15">
      <div
        className={`flex h-14 items-center border-b border-white/15 ${collapsed ? "justify-center px-2" : "justify-between px-4"
          }`}
      >
        <div className="flex items-center gap-3 overflow-hidden">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border-2 border-[#F58E26] bg-white p-0.5 shadow-sm">
            <CrusherLogo className="h-full w-full" />
          </div>
          {!collapsed && (
            <div className="truncate">
              <p className="text-sm font-bold tracking-tight text-white">
                Jadumoni Stone Crusher
              </p>
              <p className="text-[10px] font-medium text-sky-200/85">
                JB Electronics ERP
              </p>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          aria-label="Close menu"
          className="rounded-lg p-1 text-slate-300 hover:bg-white/10 lg:hidden"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {isAdminPanelUser && (
        <div className="px-3 pt-3">
          <Link
            href="/dashboard"
            className="flex items-center justify-center gap-2 rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-xs font-semibold text-slate-200 transition hover:bg-white/10"
          >
            <ArrowLeft className="h-3.5 w-3.5 shrink-0 text-[#F58E26]" />
            {!collapsed && <span>Central ERP</span>}
          </Link>
        </div>
      )}

      <nav className="no-scrollbar flex-1 space-y-3 overflow-y-auto px-3 py-3.5">
        {visibleGroups.map((group) => {
          const isOpen = openGroups[group.id] ?? true;
          return (
            <div key={group.id} className="space-y-1">
              {!collapsed && (
                <button
                  type="button"
                  onClick={() =>
                    setOpenGroups((prev) => ({
                      ...prev,
                      [group.id]: !isOpen,
                    }))
                  }
                  className="flex w-full items-center justify-between px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400/70 hover:text-slate-200"
                >
                  <span>{group.title}</span>
                  {isOpen ? (
                    <ChevronDown className="h-3 w-3" />
                  ) : (
                    <ChevronRight className="h-3 w-3" />
                  )}
                </button>
              )}

              {(collapsed || isOpen) &&
                group.items.map((item) => {
                  const Icon = item.icon;
                  const active = pathname === item.href;
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      onClick={() => setMobileOpen(false)}
                      className={`flex items-center rounded-lg py-2 text-xs font-medium transition-all duration-150 ${collapsed ? "justify-center px-0" : "gap-2.5 px-3"
                        } ${active
                          ? "bg-[#F58E26] font-semibold text-white shadow-sm"
                          : "text-slate-300 hover:bg-white/8 hover:text-white"
                        }`}
                    >
                      <Icon
                        className={`h-4 w-4 shrink-0 ${active ? "text-white" : "text-slate-400"
                          }`}
                      />
                      {!collapsed && <span className="truncate">{item.label}</span>}
                    </Link>
                  );
                })}
            </div>
          );
        })}
      </nav>

      <div className="border-t border-white/10 p-3">
        <button
          type="button"
          onClick={handleLogout}
          className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-slate-300 transition hover:bg-white/8 hover:text-white"
        >
          <LogOut className="h-4 w-4 shrink-0 text-slate-400" />
          {!collapsed && <span>Sign out</span>}
        </button>
      </div>
    </div>
  );

  const rawName = user.fullName || user.email;
  const displayName =
    rawName === "aiKODX Owner" ? "Jadumoni Stone Crusher" : rawName;
  const roleLabel = user.roles?.[0] ?? "USER";

  return (
    <div className="flex min-h-screen w-full overflow-x-clip bg-[#ECF1F6] text-slate-900">
      <aside
        className={`hidden shrink-0 transition-[width] duration-200 lg:block print:hidden ${collapsed ? "w-[68px]" : "w-64"
          }`}
      >
        <div className="sticky top-0 h-screen">{SidebarBody}</div>
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden print:hidden">
          <div
            onClick={() => setMobileOpen(false)}
            className="fixed inset-0 bg-slate-950/50 backdrop-blur-xs"
          />
          <aside className="relative z-10 h-full w-64 shadow-2xl">
            {SidebarBody}
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col bg-[#ECF1F6]">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-slate-200/90 bg-white/95 px-4 backdrop-blur-md sm:px-6 print:hidden">
          <div className="flex items-center gap-2.5 text-sm">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open menu"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 lg:hidden"
            >
              <Menu className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setCollapsed((c) => !c)}
              aria-label="Toggle sidebar"
              className="hidden h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 lg:inline-flex"
            >
              {collapsed ? (
                <PanelLeftOpen className="h-4 w-4" />
              ) : (
                <PanelLeftClose className="h-4 w-4" />
              )}
            </button>
            <span className="font-bold tracking-tight text-slate-900">
              {title === "Workspace" ? "Executive Operations Dashboard" : title}
            </span>
          </div>

          <div className="flex items-center gap-2.5">
            <span className="hidden items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-[11px] font-medium text-slate-600 md:inline-flex">
              {new Date().toLocaleDateString("en-IN", {
                weekday: "short",
                day: "2-digit",
                month: "short",
                year: "numeric",
              })}
            </span>
            <span className="hidden items-center gap-1.5 rounded-full border border-[#0F7097]/25 bg-[#0F7097]/8 px-2.5 py-1 text-[11px] font-semibold capitalize text-[#0F7097] sm:inline-flex">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
              {wsStatus}
            </span>
            {!isSubDeptScopedUser(user) && <NotificationBell />}
            <div className="flex items-center gap-2 border-l border-slate-200 pl-3">
              <div className="flex h-8 w-8 items-center justify-center rounded-full bg-[#F58E26] text-[11px] font-bold text-white shadow-xs">
                {displayName.slice(0, 1).toUpperCase()}
              </div>
              <div className="hidden text-left sm:block">
                <p className="text-xs font-bold leading-tight text-slate-800">{displayName}</p>
                <p className="inline-flex items-center gap-1 text-[10px] font-medium text-slate-500">
                  <Shield className="h-2.5 w-2.5 text-[#0F7097]" />
                  {roleLabel}
                </p>
              </div>
            </div>
          </div>
        </header>

        <div className="flex items-center gap-1.5 border-b border-slate-200/70 bg-white/60 px-4 py-1.5 text-[11px] text-slate-500 sm:px-6 print:hidden">
          <Link href="/crusher" className="inline-flex items-center gap-1 hover:text-[#0F7097]">
            <Home className="h-3 w-3" />
          </Link>
          <span>&rsaquo;</span>
          <span className="font-semibold text-slate-700">
            {title === "Workspace" ? "Dashboard" : title}
          </span>
        </div>

        <main className="mx-auto w-full max-w-[1600px] flex-1 p-4 sm:p-5 print:p-0">
          {children(user)}
        </main>
      </div>
    </div>
  );
}

function CRUSHER_ROLE_FILTER(
  groups: CrusherNavGroup[],
  user: CrusherMeUser
) {
  return groups
    .map((g) => ({
      ...g,
      items: g.items.filter(
        (item) =>
          canAccessCrusherRoute(user, item.href) &&
          (!item.requiredPerm ||
            hasCrusherPermission(
              user.permissions,
              item.requiredPerm.resource,
              item.requiredPerm.action
            ))
      ),
    }))
    .filter((g) => g.items.length > 0);
}
