"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Truck, Wrench } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { useRealtimeSocket } from "@/lib/useRealtimeSocket";

interface VehicleItem {
  id: string;
  registrationNo: string;
  model: string;
  documentExpiryDate: string | null;
  status: string;
}

interface MachineryItem {
  id: string;
  code: string;
  name: string;
  nextMaintenanceAt: string | null;
  status: string;
}

export default function FleetPage() {
  const router = useRouter();
  const [authed, setAuthed] = useState(false);

  useEffect(() => {
    apiFetch<{ user: { isSiteEmployee?: boolean; roles?: string[] } }>("/api/v1/auth/me")
      .then((res) => {
        if (res.user?.isSiteEmployee) {
          router.replace("/site");
          return;
        }
        const roles = res.user?.roles ?? [];
        if (
          roles.length > 0 &&
          !roles.some((r) => ["OWNER", "ADMIN", "VIEWER"].includes(r))
        ) {
          router.replace("/crusher");
          return;
        }
        setAuthed(true);
      })
      .catch(() => router.replace("/login"));
  }, [router]);

  const wsStatus = useRealtimeSocket(authed);

  const { data: vehicles = [] } = useQuery<VehicleItem[]>({
    queryKey: ["fleet", "vehicles"],
    queryFn: () => apiFetch<VehicleItem[]>("/api/v1/fleet/vehicles"),
    enabled: authed,
  });

  const { data: machinery = [] } = useQuery<MachineryItem[]>({
    queryKey: ["fleet", "machinery"],
    queryFn: () => apiFetch<MachineryItem[]>("/api/v1/fleet/machinery"),
    enabled: authed,
  });

  if (!authed) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F4F6F9] text-sm text-slate-500">
        Loading Fleet & Machinery...
      </div>
    );
  }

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
              <Truck className="h-5 w-5 text-sky-500" />
              <h1 className="text-sm font-semibold text-slate-900">
                Vehicles & Machinery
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
          <h2 className="mb-4 text-sm font-semibold text-slate-900">
            Vehicles
          </h2>
          {vehicles.length === 0 ? (
            <p className="text-xs text-slate-500">No vehicles registered.</p>
          ) : (
            <div className="divide-y divide-slate-100 text-xs">
              {vehicles.map((v) => (
                <div
                  key={v.id}
                  className="flex items-center justify-between py-2.5"
                >
                  <div>
                    <p className="font-semibold">{v.registrationNo}</p>
                    <p className="text-slate-500">{v.model}</p>
                  </div>
                  <div className="text-right">
                    <p>{v.status}</p>
                    <p className="text-slate-500">
                      Doc Expiry:{" "}
                      {v.documentExpiryDate
                        ? v.documentExpiryDate.slice(0, 10)
                        : "N/A"}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-4 flex items-center gap-2">
            <Wrench className="h-4 w-4 text-sky-500" />
            <h2 className="text-sm font-semibold text-slate-900">Machinery</h2>
          </div>
          {machinery.length === 0 ? (
            <p className="text-xs text-slate-500">No machinery registered.</p>
          ) : (
            <div className="divide-y divide-slate-100 text-xs">
              {machinery.map((m) => (
                <div
                  key={m.id}
                  className="flex items-center justify-between py-2.5"
                >
                  <div>
                    <p className="font-semibold">
                      {m.code} — {m.name}
                    </p>
                  </div>
                  <div className="text-right">
                    <p>{m.status}</p>
                    <p className="text-slate-500">
                      Next Service:{" "}
                      {m.nextMaintenanceAt
                        ? m.nextMaintenanceAt.slice(0, 10)
                        : "Unscheduled"}
                    </p>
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
