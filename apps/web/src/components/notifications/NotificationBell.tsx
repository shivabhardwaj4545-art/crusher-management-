"use client";

import React, { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Bell, CheckCheck } from "lucide-react";
import { MOTION_DURATIONS, useMotionSettings } from "@/motion";
import { useNotifications } from "./NotificationContext";

export function NotificationBell({
  onNavigate,
}: {
  onNavigate?: (tabId: string) => void;
}) {
  const { reducedMotion } = useMotionSettings();
  const { notifications, unreadCount, markRead, markAllRead } =
    useNotifications();
  const [open, setOpen] = useState(false);

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label="Notifications"
        className="relative inline-flex h-8 w-8 items-center justify-center rounded-full text-slate-600 hover:bg-slate-100"
      >
        <Bell className="h-4 w-4" />
        {unreadCount > 0 && (
          <motion.span
            initial={reducedMotion ? false : { scale: 0.6 }}
            animate={{ scale: 1 }}
            className="absolute -top-0.5 -right-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-teal-700 px-1 text-[10px] font-bold text-white"
          >
            {unreadCount}
          </motion.span>
        )}
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={
              reducedMotion ? { opacity: 0 } : { opacity: 0, y: -6, scale: 0.97 }
            }
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={
              reducedMotion ? { opacity: 0 } : { opacity: 0, y: -6, scale: 0.97 }
            }
            transition={{ duration: MOTION_DURATIONS.micro }}
            className="absolute right-0 z-50 mt-2 w-80 rounded-2xl border border-slate-200 bg-white p-3 shadow-xl"
          >
            <div className="mb-2 flex items-center justify-between px-1">
              <span className="text-xs font-semibold text-slate-900">
                Notifications ({unreadCount} unread)
              </span>
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={() => markAllRead()}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-teal-700 hover:text-teal-600"
                >
                  <CheckCheck className="h-3.5 w-3.5" />
                  Mark all read
                </button>
              )}
            </div>

            {notifications.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-400">
                No notifications yet.
              </p>
            ) : (
              <div className="max-h-72 space-y-1.5 overflow-y-auto">
                {notifications.map((n) => (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => {
                      if (!n.readAt) markRead(n.id);
                      if (n.href && onNavigate) onNavigate(n.href);
                      setOpen(false);
                    }}
                    className={`w-full rounded-xl p-2.5 text-left text-xs transition-colors ${
                      n.readAt
                        ? "bg-white text-slate-500 hover:bg-slate-50"
                        : "bg-teal-50/60 text-slate-900 hover:bg-teal-50"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold">{n.title}</span>
                      {!n.readAt && (
                        <span className="h-2 w-2 shrink-0 rounded-full bg-teal-600" />
                      )}
                    </div>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      {n.detail}
                    </p>
                  </button>
                ))}
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
