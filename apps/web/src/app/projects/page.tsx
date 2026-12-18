"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, CheckCircle2, ClipboardList, HardHat } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { useRealtimeSocket } from "@/lib/useRealtimeSocket";

interface ProjectItem {
  id: string;
  code: string;
  name: string;
  status: string;
  department: { code: string; name: string };
  branch: { code: string; name: string };
}

interface DprItem {
  id: string;
  reportDate: string;
  status: string;
  workSummary: string;
  labourCount: number;
  project: { code: string; name: string };
}

const DRAFT_STORAGE_KEY = "aikodx_dpr_draft_v1";

export default function ProjectsDprPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [authed, setAuthed] = useState(false);

  const [projectId, setProjectId] = useState("");
  const [warehouseId, setWarehouseId] = useState("");
  const [workSummary, setWorkSummary] = useState("");
  const [labourCount, setLabourCount] = useState("10");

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

  // Mobile-first draft autosave
  useEffect(() => {
    const saved = localStorage.getItem(DRAFT_STORAGE_KEY);
    if (saved) {
      try {
        const parsed = JSON.parse(saved) as {
          projectId?: string;
          warehouseId?: string;
          workSummary?: string;
          labourCount?: string;
        };
        if (parsed.projectId) setProjectId(parsed.projectId);
        if (parsed.warehouseId) setWarehouseId(parsed.warehouseId);
        if (parsed.workSummary) setWorkSummary(parsed.workSummary);
        if (parsed.labourCount) setLabourCount(parsed.labourCount);
      } catch {
        // Ignore corrupt draft
      }
    }
  }, []);

  useEffect(() => {
    localStorage.setItem(
      DRAFT_STORAGE_KEY,
      JSON.stringify({ projectId, warehouseId, workSummary, labourCount })
    );
  }, [projectId, warehouseId, workSummary, labourCount]);

  const wsStatus = useRealtimeSocket(authed);

  const { data: projects = [] } = useQuery<ProjectItem[]>({
    queryKey: ["projects"],
    queryFn: () => apiFetch<ProjectItem[]>("/api/v1/projects"),
    enabled: authed,
  });

  const { data: dprs = [] } = useQuery<DprItem[]>({
    queryKey: ["dpr"],
    queryFn: () => apiFetch<DprItem[]>("/api/v1/projects/dprs"),
    enabled: authed,
  });

  const submitDpr = useMutation({
    mutationFn: () =>
      apiFetch("/api/v1/projects/dprs", {
        method: "POST",
        body: JSON.stringify({
          projectId,
          warehouseId,
          reportDate: new Date().toISOString().slice(0, 10),
          workSummary,
          labourCount: Number(labourCount) || 0,
          usages: [],
        }),
      }),
    onSuccess: () => {
      localStorage.removeItem(DRAFT_STORAGE_KEY);
      setWorkSummary("");
      queryClient.invalidateQueries({ queryKey: ["dpr"] });
    },
  });

  const approveDpr = useMutation({
    mutationFn: (dprId: string) =>
      apiFetch(`/api/v1/projects/dprs/${dprId}/approve`, { method: "POST" }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["dpr"] }),
  });

  if (!authed) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F4F6F9] text-sm text-slate-500">
        Loading Projects & DPR...
      </div>
    );
  }

  // Mobile data-entry screen: strictly NO heavy visual effects (speed first)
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
              <HardHat className="h-5 w-5 text-sky-500" />
              <h1 className="text-sm font-semibold text-slate-900">
                Projects & Mobile DPR
              </h1>
            </div>
          </div>
          <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-medium capitalize text-slate-600">
            {wsStatus}
          </span>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-6 px-4 py-6 sm:px-6">
        {/* Mobile-first DPR entry */}
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">
              Submit Daily Progress Report (Draft Autosaved)
            </h2>
            <ClipboardList className="h-4 w-4 text-sky-500" />
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              submitDpr.mutate();
            }}
            className="grid gap-4 sm:grid-cols-2"
          >
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">
                Project ID
              </label>
              <select
                value={projectId}
                onChange={(e) => setProjectId(e.target.value)}
                required
                className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"
              >
                <option value="">Select project...</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.code} — {p.name} ({p.department.code})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">
                Site Warehouse UUID
              </label>
              <input
                type="text"
                required
                value={warehouseId}
                onChange={(e) => setWarehouseId(e.target.value)}
                placeholder="Warehouse UUID"
                className="min-h-[44px] w-full rounded-lg border border-slate-300 px-3 text-sm"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium text-slate-600">
                Work Summary
              </label>
              <textarea
                rows={3}
                required
                value={workSummary}
                onChange={(e) => setWorkSummary(e.target.value)}
                placeholder="Describe site progress, pours, cabling, or milestones..."
                className="w-full rounded-lg border border-slate-300 p-3 text-sm"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">
                Labour Count
              </label>
              <input
                type="number"
                min={0}
                value={labourCount}
                onChange={(e) => setLabourCount(e.target.value)}
                className="min-h-[44px] w-full rounded-lg border border-slate-300 px-3 text-sm"
              />
            </div>

            <div className="flex items-end">
              <button
                type="submit"
                disabled={submitDpr.isPending}
                className="min-h-[44px] w-full rounded-lg bg-[#0B1426] px-4 text-sm font-medium text-white hover:bg-[#13223F] disabled:opacity-50"
              >
                {submitDpr.isPending ? "Submitting..." : "Submit DPR"}
              </button>
            </div>
          </form>
        </section>

        {/* DPR List */}
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="mb-4 text-sm font-semibold text-slate-900">
            Recent Daily Progress Reports
          </h2>
          {dprs.length === 0 ? (
            <p className="text-xs text-slate-500">No DPR entries yet.</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {dprs.map((d) => (
                <div
                  key={d.id}
                  className="flex flex-wrap items-center justify-between gap-3 py-3 text-xs"
                >
                  <div>
                    <p className="font-semibold text-slate-900">
                      {d.project.code} — {d.project.name}
                    </p>
                    <p className="text-slate-600">{d.workSummary}</p>
                    <p className="mt-0.5 text-slate-400">
                      Date: {d.reportDate.slice(0, 10)} · Labour:{" "}
                      {d.labourCount} · Status: {d.status}
                    </p>
                  </div>
                  {d.status === "SUBMITTED" && (
                    <button
                      type="button"
                      onClick={() => approveDpr.mutate(d.id)}
                      className="inline-flex min-h-[36px] items-center gap-1 rounded-lg bg-sky-500 px-3 font-medium text-white hover:bg-sky-400"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Approve & Post Stock
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
