"use client";

import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { io, Socket } from "socket.io-client";
import { API_BASE_URL } from "./api";

export type ConnectionStatus = "live" | "reconnecting" | "offline";

const EVENT_QUERY_MAP: Record<string, string[]> = {
  "dashboard.kpi.updated": ["dashboard"],
  "approval.requested": ["approvals"],
  "approval.decided": ["approvals"],
  "notification.created": ["notifications"],
  "inventory.low_stock": ["inventory"],
  "inventory.movement.posted": ["inventory"],
  "transfer.status_changed": ["transfers", "inventory"],
  "dispatch.status_changed": ["crusher", "inventory"],
  "weighment.completed": ["crusher"],
  "dpr.submitted": ["dpr", "projects"],
  "dpr.reviewed": ["dpr", "projects"],
  "payment.received": ["finance"],
  "invoice.issued": ["finance"],
};

export function useRealtimeSocket(enabled: boolean) {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<ConnectionStatus>("offline");

  useEffect(() => {
    if (!enabled) {
      setStatus("offline");
      return;
    }

    const socket: Socket = io(API_BASE_URL, {
      withCredentials: true,
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 15_000,
      transports: ["websocket", "polling"],
    });

    socket.on("connect", () => {
      setStatus("live");
      // Resync missed state on reconnect via REST
      queryClient.invalidateQueries();
    });

    socket.on("reconnect_attempt", () => {
      setStatus("reconnecting");
    });

    socket.on("disconnect", () => {
      setStatus("offline");
    });

    socket.on("connect_error", () => {
      setStatus("reconnecting");
    });

    Object.entries(EVENT_QUERY_MAP).forEach(([eventName, keys]) => {
      socket.on(eventName, () => {
        keys.forEach((k) => {
          queryClient.invalidateQueries({ queryKey: [k] });
        });
      });
    });

    return () => {
      socket.disconnect();
    };
  }, [enabled, queryClient]);

  return status;
}
