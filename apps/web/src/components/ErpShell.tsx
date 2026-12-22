check"use client";

import React, { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Boxes,
  HardHat,
  LayoutDashboard,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Scale,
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
  | "inventory";

export interface NavItem {
  id: ErpTabId;
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

export const ERP_NAV_ITEMS: NavItem[] = [
  { id: "dashboard", href: "/dashboard", label: "Overview", icon: LayoutDashboard },
  { id: "civil", href: "/dashboard", label: "Civil Department", icon: HardHat },
  { id: "electrical", href: "/dashboard", label: "Electrical Department", icon: Zap },
  { id: "crusher", href: "/dashboard", label: "Crusher Department", icon: Scale },
  { id: "inventory", href: "/inventory", label: "Materials & Stock", icon: Boxes },
];

export interface ErpShellProps {
  children: React.ReactNode;
  userEmail?: string;
  userName?: string;
  wsStatus?: ConnectionStatus;
  activeTab?: ErpTabId;
  onTabChange?: (tab: ErpTabId) => void;
}

export function ErpShell({
  children,
  userEmail,
  userName,
  activeTab = "dashboard",
  onTabChange,
}: ErpShellProps) {
  const pathname = usePathname();
  const router = useRouter();

  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  const activeItem =
    ERP_NAV_ITEMS.find((i) => i.id === activeTab) ?? ERP_NAV_ITEMS[0];

  const handleLogout = async () => {
    await apiFetch("/api/v1/auth/logout", { method: "POST" }).catch(() => {});
    router.replace("/login");
  };

  const displayName = userName || userEmail || "Admin";
  const initials = displayName.slice(0, 2).toUpperCase();

  const SidebarContent = (
    <div className="flex h-full flex-col border-r border-slate-200 bg-white text-slate-800">
      {/* Brand */}
      <div
        className={`flex h-14 items-center border-b border-slate-100 ${
          collapsed ? "justify-center px-2" : "justify-between px-3.5"
        }`}
      >
        <div className="flex items-center gap-2.5 overflow-hidden">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[#F58E26]/60 bg-white p-0.5 shadow-xs">
            <CrusherLogo className="h-full w-full" />
          </div>
          {!collapsed && (
            <div className="truncate">
              <p className="text-xs font-bold tracking-tight text-[#094B66]">
                JB Electronics
              </p>
              <p className="text-[10px] text-[#D97214]">
                Operations Control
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

      {/* Simple Navigation */}
      <nav className="flex-1 space-y-1 overflow-y-auto px-2.5 py-4">
        {!collapsed && (
          <p className="px-3 pb-1.5 text-[10px] font-semibold tracking-wider text-slate-400 uppercase">
            Departments & Stock
          </p>
        )}
        {ERP_NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeTab ? activeTab === item.id : pathname === item.href;

          if (onTabChange) {
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onTabChange(item.id);
                  setMobileOpen(false);
                }}
                className={`flex w-full items-center rounded-xl py-2.5 text-left text-xs font-semibold transition-colors ${
                  collapsed ? "justify-center px-0" : "gap-3 px-3"
                } ${
                  active
                    ? "bg-teal-50 text-teal-800"
                    : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                }`}
              >
                <Icon
                  className={`h-4 w-4 shrink-0 ${
                    active ? "text-teal-700" : "text-slate-400"
                  }`}
                />
                {!collapsed && <span className="truncate">{item.label}</span>}
              </button>
            );
          }

          return (
            <Link
              key={item.id}
              href={item.href}
              onClick={() => setMobileOpen(false)}
              className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-xs font-semibold transition-colors ${
                active
                  ? "bg-teal-50 text-teal-800"
                  : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
              }`}
            >
              <Icon
                className={`h-4 w-4 shrink-0 ${
                  active ? "text-teal-700" : "text-slate-400"
                }`}
              />
              {!collapsed && <span className="truncate">{item.label}</span>}
            </Link>
          );
        })}
      </nav>

      {/* Sign Out */}
      <div className="border-t border-slate-100 p-3">
        <button
          type="button"
          onClick={handleLogout}
          className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900"
        >
          <LogOut className="h-4 w-4 shrink-0 text-slate-400" />
          {!collapsed && <span>Sign out</span>}
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen w-full overflow-x-clip bg-slate-50 text-slate-900">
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
              className="hidden h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 lg:inline-flex"
            >
              {collapsed ? (
                <PanelLeftOpen className="h-4 w-4" />
              ) : (
                <PanelLeftClose className="h-4 w-4" />
              )}
            </button>
            <span className="font-semibold text-slate-900">JB Electronics</span>
            <span className="text-slate-300">/</span>
            <span className="font-medium text-slate-600">{activeItem.label}</span>
          </div>

          <div className="flex items-center gap-3">
            <NotificationBell
              onNavigate={(tab) => {
                if (
                  tab === "dashboard" ||
                  tab === "civil" ||
                  tab === "electrical" ||
                  tab === "crusher" ||
                  tab === "inventory"
                ) {
                  onTabChange?.(tab);
                }
              }}
            />

            <div className="flex items-center gap-2 border-l border-slate-200 pl-3">
              <div className="flex h-7 w-7 items-center justify-center rounded-full bg-teal-700 text-[11px] font-bold text-white">
                {initials}
              </div>
              <div className="hidden text-left sm:block">
                <p className="text-xs font-semibold text-slate-800">
                  {displayName}
                </p>
                <p className="text-[10px] font-medium text-slate-400">ADMIN</p>
              </div>
            </div>
          </div>
        </header>

        <main className="w-full flex-1 p-4 sm:p-6">{children}</main>
      </div>
    </div>
  );
}
