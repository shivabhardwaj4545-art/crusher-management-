"use client";

import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { io, Socket } from "socket.io-client";
import { API_BASE_URL } from "./api";

export type ConnectionStatus = "live" | "reconnecting" | "offline";

const EVENT_QUERY_MAP: Record<string, string[]> = {
  "dashboard.kpi.updated": ["dashboard", "crusher-executive-dash", "crusher-profitability"],
  "approval.requested": ["approvals", "crusher-orders", "crusher-expenses", "crusher-stock-adjustments"],
  "approval.decided": ["approvals", "crusher-orders", "crusher-expenses", "crusher-stock-adjustments"],
  "notification.created": ["notifications"],
  "inventory.low_stock": ["inventory", "crusher-inv", "crusher-production-inventory", "fuel", "crusher-executive-dash"],
  "inventory.movement.posted": ["inventory", "crusher-inv", "crusher-production-inventory", "crusher-executive-dash"],
  "transfer.status_changed": ["transfers", "crusher-civil-transfers", "inventory", "crusher-inv"],
  "dispatch.status_changed": [
    "crusher",
    "crusher-sales-register",
    "crusher-customer-ledger",
    "crusher-executive-dash",
    "crusher-inv",
    "crusher-production-inventory",
    "inventory",
  ],
  "weighment.completed": ["crusher", "crusher-sales-register", "crusher-executive-dash"],
  "dpr.submitted": ["dpr", "projects"],
  "dpr.reviewed": ["dpr", "projects"],
  "payment.received": [
    "finance",
    "crusher-payments",
    "crusher-customer-ledger",
    "crusher-customer-statement",
    "crusher-customer-gst-statement",
    "crusher-sales-register",
    "crusher-executive-dash",
  ],
  "invoice.issued": [
    "finance",
    "crusher-invoices",
    "crusher-sales-register",
    "crusher-customer-ledger",
    "crusher-customer-statement",
    "crusher-customer-gst-statement",
    "crusher-executive-dash",
  ],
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
