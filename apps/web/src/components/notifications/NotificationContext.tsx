"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { io } from "socket.io-client";
import { API_BASE_URL, apiFetch } from "@/lib/api";

export interface AppNotification {
  id: string;
  severity: "info" | "warning" | "critical";
  title: string;
  detail: string;
  href?: string | null;
  readAt: string | null;
  createdAt: string;
}

interface NotificationContextValue {
  notifications: AppNotification[];
  unreadCount: number;
  toasts: AppNotification[];
  dismissToast: (id: string) => void;
  markRead: (id: string) => Promise<void>;
  markAllRead: () => Promise<void>;
  setAuthenticated: (authed: boolean) => void;
}

const NotificationContext = createContext<NotificationContextValue | null>(null);

export function NotificationProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const queryClient = useQueryClient();
  const [authed, setAuthed] = useState(false);
  const [toasts, setToasts] = useState<AppNotification[]>([]);

  const { data: notifications = [] } = useQuery<AppNotification[]>({
    queryKey: ["notifications"],
    queryFn: () =>
      apiFetch<AppNotification[]>("/api/v1/notifications?limit=30"),
    enabled: authed,
  });

  useEffect(() => {
    if (!authed) return;

    const wsUrl = process.env.NEXT_PUBLIC_WS_URL || API_BASE_URL;
    const socket = io(wsUrl, {
      withCredentials: true,
      transports: ["websocket", "polling"],
    });

    socket.on("notification.created", (notif: AppNotification) => {
      queryClient.invalidateQueries({ queryKey: ["notifications"] });
      setToasts((prev) => [notif, ...prev].slice(0, 3));
    });

    const refreshEvents = [
      "dashboard.kpi.updated",
      "invoice.issued",
      "payment.received",
      "dispatch.status_changed",
      "inventory.movement.posted",
      "dpr.submitted",
      "dpr.reviewed",
    ];
    refreshEvents.forEach((ev) => {
      socket.on(ev, () => {
        queryClient.invalidateQueries({ queryKey: ["dashboard"] });
        queryClient.invalidateQueries({ queryKey: ["dpr"] });
      });
    });

    return () => {
      socket.disconnect();
    };
  }, [authed, queryClient]);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const markRead = useCallback(
    async (id: string) => {
      await apiFetch(`/api/v1/notifications/${id}/read`, { method: "PATCH" });
      queryClient.invalidateQueries({ queryKey: ["notifications"] });
    },
    [queryClient]
  );

  const markAllRead = useCallback(async () => {
    await apiFetch("/api/v1/notifications/read-all", { method: "PATCH" });
    queryClient.invalidateQueries({ queryKey: ["notifications"] });
  }, [queryClient]);

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.readAt).length,
    [notifications]
  );

  const value = useMemo<NotificationContextValue>(
    () => ({
      notifications,
      unreadCount,
      toasts,
      dismissToast,
      markRead,
      markAllRead,
      setAuthenticated: setAuthed,
    }),
    [
      notifications,
      unreadCount,
      toasts,
      dismissToast,
      markRead,
      markAllRead,
    ]
  );

  return (
    <NotificationContext.Provider value={value}>
      {children}
    </NotificationContext.Provider>
  );
}

export function useNotifications() {
  const ctx = useContext(NotificationContext);
  if (!ctx) {
    throw new Error("useNotifications must be used inside NotificationProvider");
  }
  return ctx;
}
