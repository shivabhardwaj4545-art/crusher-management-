"use client";

import React, { useState } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NotificationProvider } from "@/components/notifications/NotificationContext";
import { NotificationToaster } from "@/components/notifications/NotificationToaster";
import { MotionProvider } from "@/motion";

export function Providers({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 30_000,
            retry: 1,
          },
        },
      })
  );

  return (
    <QueryClientProvider client={queryClient}>
      <MotionProvider>
        <NotificationProvider>
          {children}
          <NotificationToaster />
        </NotificationProvider>
      </MotionProvider>
    </QueryClientProvider>
  );
}
