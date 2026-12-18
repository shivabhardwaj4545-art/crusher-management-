"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Users } from "lucide-react";
import { apiFetch } from "@/lib/api";

interface EmployeeItem {
  id: string;
  employeeCode: string;
  fullName: string;
  roleTitle: string;
}

export default function HrAttendancePage() {
  const router = useRouter();
  const queryClient = useQueryClient();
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

  const { data: employees = [] } = useQuery<EmployeeItem[]>({
    queryKey: ["hr", "employees"],
    queryFn: () => apiFetch<EmployeeItem[]>("/api/v1/hr/employees"),
    enabled: authed,
  });

  const markAttendance = useMutation({
    mutationFn: ({
      employeeId,
      status,
    }: {
      employeeId: string;
      status: "PRESENT" | "ABSENT" | "HALF_DAY";
    }) =>
      apiFetch("/api/v1/hr/attendance", {
        method: "POST",
        body: JSON.stringify({
          employeeId,
          workDate: new Date().toISOString().slice(0, 10),
          status,
        }),
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["hr"] }),
  });

  if (!authed) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F4F6F9] text-sm text-slate-500">
        Loading HR & Attendance...
      </div>
    );
  }

  // Mobile-first attendance screen: large touch targets, no heavy effects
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
              <Users className="h-5 w-5 text-sky-500" />
              <h1 className="text-sm font-semibold text-slate-900">
                Employees & Mobile Attendance
              </h1>
            </div>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-6 sm:px-6">
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="mb-4 text-sm font-semibold text-slate-900">
            Today&apos;s Attendance ({new Date().toISOString().slice(0, 10)})
          </h2>
          {employees.length === 0 ? (
            <p className="text-xs text-slate-500">No employees found.</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {employees.map((emp) => (
                <div
                  key={emp.id}
                  className="flex flex-wrap items-center justify-between gap-3 py-3 text-xs"
                >
                  <div>
                    <p className="font-semibold text-slate-900">
                      {emp.employeeCode} — {emp.fullName}
                    </p>
                    <p className="text-slate-500">{emp.roleTitle}</p>
                  </div>
                  <div className="flex gap-2">
                    {(["PRESENT", "HALF_DAY", "ABSENT"] as const).map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() =>
                          markAttendance.mutate({
                            employeeId: emp.id,
                            status: st,
                          })
                        }
                        className="min-h-[40px] rounded-lg border border-slate-200 px-3 font-medium text-slate-700 hover:bg-slate-100"
                      >
                        {st}
                      </button>
                    ))}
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
