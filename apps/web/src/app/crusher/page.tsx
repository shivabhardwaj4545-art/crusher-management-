"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Scale, Truck } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { useRealtimeSocket } from "@/lib/useRealtimeSocket";

interface WeighbridgeTicket {
  id: string;
  ticketNumber: string;
  vehicleNumber: string;
  tareWeight: string;
  grossWeight: string | null;
  netWeight: string | null;
  status: string;
  material: { code: string; name: string };
  warehouse: { code: string; name: string };
}

export default function CrusherWeighbridgePage() {
  const router = useRouter();
  const [authed, setAuthed] = useState(false);

  useEffect(() => {
    apiFetch<{ user: { isSiteEmployee?: boolean } }>("/api/v1/auth/me")
      .then((res) => {
        if (res.user?.isSiteEmployee) {
          router.replace("/site");
          return;
        }
        setAuthed(true);
      })
      .catch(() => router.replace("/login"));
  }, [router]);

  const wsStatus = useRealtimeSocket(authed);

  const { data: tickets = [] } = useQuery<WeighbridgeTicket[]>({
    queryKey: ["crusher"],
    queryFn: () => apiFetch<WeighbridgeTicket[]>("/api/v1/crusher/tickets"),
    enabled: authed,
  });

  if (!authed) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F4F6F9] text-sm text-slate-500">
        Loading Crusher & Weighbridge...
      </div>
    );
  }

  // Mobile-first weighment screen: no heavy effects (speed first)
  return (
    <div className="min-h-screen bg-[#F4F6F9] text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <Link
              href="/dashboard"
              className="inline-flex min-h-[40px] items-center gap-1 rounded-lg border border-slate-200 px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Console
            </Link>
            <div className="flex items-center gap-2">
              <Scale className="h-5 w-5 text-sky-500" />
              <h1 className="text-sm font-semibold text-slate-900">
                Crusher & Weighbridge Dispatch
              </h1>
            </div>
          </div>
          <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-medium capitalize text-slate-600">
            {wsStatus}
          </span>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-6 px-4 py-6 sm:px-6">
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">
              Weighbridge Tickets
            </h2>
            <Truck className="h-4 w-4 text-sky-500" />
          </div>

          {tickets.length === 0 ? (
            <p className="text-xs text-slate-500">
              No weighbridge tickets recorded yet.
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {tickets.map((t) => (
                <div
                  key={t.id}
                  className="flex flex-wrap items-center justify-between gap-3 py-3 text-xs"
                >
                  <div>
                    <p className="font-semibold text-slate-900">
                      {t.ticketNumber} · {t.vehicleNumber}
                    </p>
                    <p className="text-slate-600">
                      {t.material.code} — {t.material.name} ({t.warehouse.code})
                    </p>
                  </div>
                  <div className="text-right font-mono">
                    <p className="text-slate-900">
                      Net: {t.netWeight ?? "Pending"} | Tare: {t.tareWeight}
                    </p>
                    <p className="text-slate-500">Status: {t.status}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
