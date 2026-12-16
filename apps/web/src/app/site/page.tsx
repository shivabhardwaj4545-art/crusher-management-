"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  HardHat,
  LogOut,
  MapPin,
  Plus,
  Trash2,
  Users,
} from "lucide-react";
import { CrusherLogo } from "@/components/CrusherLogo";
import { apiFetch } from "@/lib/api";

interface MeResponse {
  user: {
    userId: string;
    email: string;
    fullName?: string;
    isSiteEmployee?: boolean;
    department?: { id: string; code: string; name: string } | null;
  };
}

interface AssignedProject {
  id: string;
  code: string;
  name: string;
  status: string;
  startDate: string | null;
  deadlineDate: string | null;
  location: string | null;
  description: string | null;
  department: { id: string; code: string; name: string };
  _count: { dprs: number };
}

interface RawMaterial {
  id: string;
  code: string;
  name: string;
  unit: { code: string; name: string };
}

interface SiteUpdateItem {
  id: string;
  reportDate: string;
  status: string;
  workSummary: string;
  tomorrowPlan: string | null;
  otherDetails: string | null;
  labourCount: number;
  createdAt: string;
  submittedBy: { id: string; fullName: string; email: string };
  usages: Array<{
    id: string;
    materialId: string | null;
    materialName: string | null;
    unitLabel: string | null;
    quantityUsed: string;
    material: { code: string; name: string; unit: { code: string } } | null;
  }>;
}

interface ExtraMaterialRow {
  materialId: string; // "" for custom
  customName: string;
  unitLabel: string;
  quantity: string;
}

function formatDate(d: string | null | undefined) {
  if (!d) return "Not set";
  return d.slice(0, 10);
}

export default function EmployeeSitePortalPage() {
  const router = useRouter();
  const queryClient = useQueryClient();

  const [user, setUser] = useState<MeResponse["user"] | null>(null);
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);

  // Daily update form state
  const [reportDate, setReportDate] = useState(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [workersCount, setWorkersCount] = useState("");
  const [cementBags, setCementBags] = useState("");
  const [extraMaterials, setExtraMaterials] = useState<ExtraMaterialRow[]>([]);
  const [workDoneToday, setWorkDoneToday] = useState("");
  const [workTomorrow, setWorkTomorrow] = useState("");
  const [otherDetails, setOtherDetails] = useState("");
  const [savedBanner, setSavedBanner] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    apiFetch<MeResponse>("/api/v1/auth/me")
      .then((res) => {
        if (mounted) setUser(res.user);
      })
      .catch(() => {
        if (mounted) router.replace("/login");
      });
    return () => {
      mounted = false;
    };
  }, [router]);

  const { data: projects = [], isLoading: loadingProjects } = useQuery<
    AssignedProject[]
  >({
    queryKey: ["field", "projects"],
    queryFn: () => apiFetch<AssignedProject[]>("/api/v1/field/projects"),
    enabled: Boolean(user),
  });

  const { data: materials = [] } = useQuery<RawMaterial[]>({
    queryKey: ["field", "materials"],
    queryFn: () => apiFetch<RawMaterial[]>("/api/v1/field/materials"),
    enabled: Boolean(user),
  });

  const cementMaterial = useMemo(
    () =>
      materials.find(
        (m) =>
          m.code.toUpperCase().includes("CEM") ||
          m.name.toLowerCase().includes("cement")
      ),
    [materials]
  );

  const selectedProject = useMemo(
    () => projects.find((p) => p.id === selectedProjectId) ?? null,
    [projects, selectedProjectId]
  );

  const { data: projectUpdates = [], isLoading: loadingUpdates } = useQuery<
    SiteUpdateItem[]
  >({
    queryKey: ["field", "updates", selectedProjectId],
    queryFn: () =>
      apiFetch<SiteUpdateItem[]>(
        `/api/v1/field/projects/${selectedProjectId}/updates`
      ),
    enabled: Boolean(user && selectedProjectId),
  });

  const submitUpdate = useMutation({
    mutationFn: async () => {
      if (!selectedProjectId) throw new Error("Select a project first");
      const materialsUsed: Array<{
        materialId?: string;
        materialName?: string;
        unitLabel?: string;
        quantityUsed: string;
      }> = [];

      if (cementBags && Number(cementBags) > 0) {
        materialsUsed.push({
          materialId: cementMaterial?.id,
          materialName: cementMaterial?.name ?? "Cement",
          unitLabel: cementMaterial?.unit.code ?? "BAG",
          quantityUsed: cementBags,
        });
      }

      for (const row of extraMaterials) {
        if (!row.quantity || Number(row.quantity) <= 0) continue;
        if (row.materialId && row.materialId !== "CUSTOM") {
          const mat = materials.find((m) => m.id === row.materialId);
          materialsUsed.push({
            materialId: mat?.id,
            materialName: mat?.name ?? row.customName,
            unitLabel: mat?.unit.code ?? row.unitLabel,
            quantityUsed: row.quantity,
          });
        } else if (row.customName.trim()) {
          materialsUsed.push({
            materialName: row.customName.trim(),
            unitLabel: row.unitLabel.trim() || "Units",
            quantityUsed: row.quantity,
          });
        }
      }

      return apiFetch(`/api/v1/field/projects/${selectedProjectId}/updates`, {
        method: "POST",
        body: JSON.stringify({
          reportDate,
          labourCount: Number(workersCount) || 0,
          workSummary: workDoneToday,
          tomorrowPlan: workTomorrow || undefined,
          otherDetails: otherDetails || undefined,
          materialsUsed,
        }),
      });
    },
    onSuccess: () => {
      setFormError(null);
      setSavedBanner(true);
      setWorkersCount("");
      setCementBags("");
      setExtraMaterials([]);
      setWorkDoneToday("");
      setWorkTomorrow("");
      setOtherDetails("");
      queryClient.invalidateQueries({
        queryKey: ["field", "updates", selectedProjectId],
      });
      queryClient.invalidateQueries({ queryKey: ["field", "projects"] });
    },
    onError: (err) => {
      setSavedBanner(false);
      setFormError(err instanceof Error ? err.message : "Failed to save update");
    },
  });

  const handleLogout = async () => {
    await apiFetch("/api/v1/auth/logout", { method: "POST" }).catch(() => {});
    router.replace("/login");
  };

  const addExtraMaterial = () => {
    const firstNonCement = materials.find((m) => m.id !== cementMaterial?.id);
    setExtraMaterials((prev) => [
      ...prev,
      {
        materialId: firstNonCement?.id ?? "CUSTOM",
        customName: "",
        unitLabel: firstNonCement?.unit.code ?? "MT",
        quantity: "",
      },
    ]);
  };

  if (!user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-500">
        Loading your workspace...
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Clean Mobile-First Header */}
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-2xl items-center justify-between px-4 py-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-teal-950 text-teal-300">
              <CrusherLogo className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-bold text-slate-900">
                {user.fullName || user.email}
              </p>
              <p className="truncate text-[11px] font-medium text-teal-700">
                {user.department ? user.department.name : "Site Employee"}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-xs font-medium text-slate-700 hover:bg-slate-100"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign Out
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-2xl space-y-5 px-4 py-5 pb-12">
        {/* Screen 1: Ongoing Projects Assigned to Employee */}
        {!selectedProject && (
          <section className="space-y-3">
            <div>
              <h1 className="text-lg font-bold text-slate-900">
                My Ongoing Projects
              </h1>
              <p className="text-xs text-slate-500">
                Select a project assigned to you to submit today&apos;s site update.
              </p>
            </div>

            {loadingProjects ? (
              <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">
                Loading assigned projects...
              </div>
            ) : projects.length === 0 ? (
              <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center">
                <HardHat className="mx-auto mb-2 h-8 w-8 text-slate-300" />
                <p className="text-sm font-semibold text-slate-800">
                  No ongoing projects assigned yet
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Ask your department admin to assign you to an ongoing project.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {projects.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      setSelectedProjectId(p.id);
                      setSavedBanner(false);
                      setFormError(null);
                    }}
                    className="w-full rounded-2xl border border-slate-200 bg-white p-4 text-left shadow-xs transition-all hover:border-teal-400 hover:shadow-sm active:scale-[0.99]"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <span className="inline-block rounded-full bg-teal-50 px-2.5 py-0.5 text-[11px] font-semibold text-teal-800">
                          {p.department.name}
                        </span>
                        <h2 className="mt-1.5 text-base font-bold text-slate-900">
                          {p.name}
                        </h2>
                        <p className="text-xs font-mono text-slate-500">
                          {p.code}
                        </p>
                      </div>
                      <span className="shrink-0 rounded-xl bg-teal-700 px-3 py-2 text-xs font-semibold text-white">
                        Update →
                      </span>
                    </div>

                    <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 border-t border-slate-100 pt-3 text-xs text-slate-600">
                      <span className="inline-flex items-center gap-1">
                        <Calendar className="h-3.5 w-3.5 text-slate-400" />
                        Start: {formatDate(p.startDate)}
                      </span>
                      <span className="inline-flex items-center gap-1 font-medium text-slate-800">
                        <Calendar className="h-3.5 w-3.5 text-amber-500" />
                        Deadline: {formatDate(p.deadlineDate)}
                      </span>
                      {p.location && (
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="h-3.5 w-3.5 text-slate-400" />
                          {p.location}
                        </span>
                      )}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </section>
        )}

        {/* Screen 2: Selected Project Daily Update Form */}
        {selectedProject && (
          <div className="space-y-5">
            <button
              type="button"
              onClick={() => setSelectedProjectId(null)}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              <ArrowLeft className="h-4 w-4" />
              Back to My Projects
            </button>

            {/* Project Header */}
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
              <span className="inline-block rounded-full bg-teal-50 px-2.5 py-0.5 text-[11px] font-semibold text-teal-800">
                {selectedProject.department.name}
              </span>
              <h1 className="mt-1 text-lg font-bold text-slate-900">
                {selectedProject.name}
              </h1>
              <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
                <span className="font-mono">{selectedProject.code}</span>
                <span>Start: {formatDate(selectedProject.startDate)}</span>
                <span className="font-semibold text-slate-800">
                  Deadline: {formatDate(selectedProject.deadlineDate)}
                </span>
                {selectedProject.location && (
                  <span>Location: {selectedProject.location}</span>
                )}
              </div>
              {selectedProject.description && (
                <p className="mt-2 text-xs text-slate-500">
                  {selectedProject.description}
                </p>
              )}
            </div>

            {/* Daily Update Form */}
            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
              <div className="mb-4 flex items-center gap-2">
                <ClipboardCheck className="h-5 w-5 text-teal-700" />
                <h2 className="text-base font-bold text-slate-900">
                  Daily Site Update
                </h2>
              </div>

              {savedBanner && (
                <div className="mb-4 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-3 text-xs font-semibold text-emerald-800">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                  Daily update submitted successfully!
                </div>
              )}

              {formError && (
                <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-xs text-rose-700">
                  {formError}
                </div>
              )}

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  submitUpdate.mutate();
                }}
                className="space-y-4"
              >
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Date
                    </label>
                    <input
                      type="date"
                      required
                      value={reportDate}
                      onChange={(e) => setReportDate(e.target.value)}
                      className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Workers Today
                    </label>
                    <input
                      type="number"
                      inputMode="numeric"
                      min={0}
                      required
                      placeholder="e.g. 24"
                      value={workersCount}
                      onChange={(e) => setWorkersCount(e.target.value)}
                      className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm"
                    />
                  </div>
                </div>

                {/* Cement Used Today */}
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-3">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-800">
                      Cement Used Today ({cementMaterial?.unit.code ?? "Bags"})
                    </label>
                    <input
                      type="number"
                      inputMode="decimal"
                      min={0}
                      step="0.5"
                      placeholder="0 (e.g. 45 bags)"
                      value={cementBags}
                      onChange={(e) => setCementBags(e.target.value)}
                      className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm"
                    />
                  </div>

                  {/* Other Raw Materials Used */}
                  <div className="space-y-2 pt-1">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-800">
                        Other Raw Materials Used
                      </span>
                      <button
                        type="button"
                        onClick={addExtraMaterial}
                        className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1.5 text-xs font-semibold text-teal-700 border border-teal-200 hover:bg-teal-50"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Add Material
                      </button>
                    </div>

                    {extraMaterials.map((row, idx) => (
                      <div
                        key={idx}
                        className="grid grid-cols-12 gap-2 rounded-xl border border-slate-200 bg-white p-2.5"
                      >
                        <select
                          value={row.materialId}
                          onChange={(e) => {
                            const val = e.target.value;
                            const mat = materials.find((m) => m.id === val);
                            setExtraMaterials((prev) =>
                              prev.map((item, i) =>
                                i === idx
                                  ? {
                                      ...item,
                                      materialId: val,
                                      unitLabel: mat?.unit.code ?? item.unitLabel,
                                    }
                                  : item
                              )
                            );
                          }}
                          className="col-span-12 min-h-[40px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs sm:col-span-6"
                        >
                          {materials
                            .filter((m) => m.id !== cementMaterial?.id)
                            .map((m) => (
                              <option key={m.id} value={m.id}>
                                {m.name} ({m.unit.code})
                              </option>
                            ))}
                          <option value="CUSTOM">+ Other / Custom Material</option>
                        </select>

                        {row.materialId === "CUSTOM" && (
                          <input
                            type="text"
                            placeholder="Material name (e.g. Sand)"
                            value={row.customName}
                            onChange={(e) =>
                              setExtraMaterials((prev) =>
                                prev.map((item, i) =>
                                  i === idx
                                    ? { ...item, customName: e.target.value }
                                    : item
                                )
                              )
                            }
                            className="col-span-12 min-h-[40px] rounded-lg border border-slate-300 px-2.5 text-xs"
                          />
                        )}

                        <input
                          type="number"
                          inputMode="decimal"
                          step="0.01"
                          min={0}
                          placeholder="Qty"
                          value={row.quantity}
                          onChange={(e) =>
                            setExtraMaterials((prev) =>
                              prev.map((item, i) =>
                                i === idx
                                  ? { ...item, quantity: e.target.value }
                                  : item
                              )
                            )
                          }
                          className="col-span-6 min-h-[40px] rounded-lg border border-slate-300 px-2.5 text-xs sm:col-span-3"
                        />

                        <input
                          type="text"
                          placeholder="Unit"
                          value={row.unitLabel}
                          disabled={row.materialId !== "CUSTOM"}
                          onChange={(e) =>
                            setExtraMaterials((prev) =>
                              prev.map((item, i) =>
                                i === idx
                                  ? { ...item, unitLabel: e.target.value }
                                  : item
                              )
                            )
                          }
                          className="col-span-4 min-h-[40px] rounded-lg border border-slate-300 bg-slate-50 px-2 text-xs sm:col-span-2"
                        />

                        <button
                          type="button"
                          aria-label="Remove material"
                          onClick={() =>
                            setExtraMaterials((prev) =>
                              prev.filter((_, i) => i !== idx)
                            )
                          }
                          className="col-span-2 flex min-h-[40px] items-center justify-center rounded-lg text-rose-500 hover:bg-rose-50 sm:col-span-1"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    What Work Was Done Today?
                  </label>
                  <textarea
                    rows={3}
                    required
                    value={workDoneToday}
                    onChange={(e) => setWorkDoneToday(e.target.value)}
                    placeholder="Describe today's completed work..."
                    className="w-full rounded-xl border border-slate-300 bg-white p-3 text-sm"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    What Work Will Be Done Tomorrow?
                  </label>
                  <textarea
                    rows={2}
                    value={workTomorrow}
                    onChange={(e) => setWorkTomorrow(e.target.value)}
                    placeholder="Plan for tomorrow's work..."
                    className="w-full rounded-xl border border-slate-300 bg-white p-3 text-sm"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Other Details / Site Notes (Optional)
                  </label>
                  <textarea
                    rows={2}
                    value={otherDetails}
                    onChange={(e) => setOtherDetails(e.target.value)}
                    placeholder="Machinery hours, material requests, weather, or issues..."
                    className="w-full rounded-xl border border-slate-300 bg-white p-3 text-sm"
                  />
                </div>

                <button
                  type="submit"
                  disabled={submitUpdate.isPending}
                  className="min-h-[48px] w-full rounded-xl bg-teal-700 px-4 py-3 text-sm font-bold text-white shadow-xs transition-colors hover:bg-teal-600 disabled:opacity-50"
                >
                  {submitUpdate.isPending
                    ? "Submitting Update..."
                    : "Submit Daily Update"}
                </button>
              </form>
            </section>

            {/* Recent Updates Submitted for this Project */}
            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
              <h2 className="mb-3 text-sm font-bold text-slate-900">
                Recent Updates ({projectUpdates.length})
              </h2>

              {loadingUpdates ? (
                <p className="text-xs text-slate-500">Loading updates...</p>
              ) : projectUpdates.length === 0 ? (
                <p className="text-xs text-slate-500">
                  No updates submitted for this project yet.
                </p>
              ) : (
                <div className="space-y-3">
                  {projectUpdates.map((u) => (
                    <div
                      key={u.id}
                      className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-slate-900">
                          {formatDate(u.reportDate)}
                        </span>
                        <div className="flex items-center gap-2">
                          <span className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-0.5 font-medium text-slate-700 border border-slate-200">
                            <Users className="h-3 w-3 text-teal-700" />
                            {u.labourCount} workers
                          </span>
                          <span className="rounded-full bg-teal-50 px-2.5 py-0.5 font-semibold text-teal-800">
                            {u.status}
                          </span>
                        </div>
                      </div>

                      <div>
                        <p className="font-semibold text-slate-700">Work Done:</p>
                        <p className="text-slate-600">{u.workSummary}</p>
                      </div>

                      {u.tomorrowPlan && (
                        <div>
                          <p className="font-semibold text-slate-700">
                            Tomorrow&apos;s Plan:
                          </p>
                          <p className="text-slate-600">{u.tomorrowPlan}</p>
                        </div>
                      )}

                      {u.usages.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {u.usages.map((mat) => (
                            <span
                              key={mat.id}
                              className="rounded-lg bg-white border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-700"
                            >
                              {mat.material?.name ?? mat.materialName}:{" "}
                              <strong className="text-slate-900">
                                {Number(mat.quantityUsed)}
                              </strong>{" "}
                              {mat.material?.unit.code ?? mat.unitLabel ?? ""}
                            </span>
                          ))}
                        </div>
                      )}

                      {u.otherDetails && (
                        <p className="text-slate-500 italic">
                          Notes: {u.otherDetails}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}
      </main>
    </div>
  );
}
