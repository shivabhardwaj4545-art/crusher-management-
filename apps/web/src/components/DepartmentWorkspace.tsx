"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  ArrowRight,
  Calendar,
  CheckCircle2,
  ClipboardList,
  Eye,
  EyeOff,
  HardHat,
  KeyRound,
  MapPin,
  Plus,
  Scale,
  UserCheck,
  UserPlus,
  Users,
  Zap,
} from "lucide-react";
import { CrusherTabPanel } from "@/components/ErpModulePanels";
import { apiFetch } from "@/lib/api";

export type DeptCode = "CIVIL" | "ELECTRICAL" | "CRUSHER";

interface DepartmentProject {
  id: string;
  code: string;
  name: string;
  status: string;
  startDate: string | null;
  deadlineDate: string | null;
  location: string | null;
  description: string | null;
  department: { id: string; code: string; name: string };
  assignments: Array<{
    user: { id: string; fullName: string; email: string };
  }>;
  _count: { dprs: number };
}

interface EmployeeLoginItem {
  id: string;
  loginId: string;
  fullName: string;
  isActive: boolean;
  createdAt: string;
  department: { id: string; code: string; name: string } | null;
  assignedProjects: Array<{
    id: string;
    code: string;
    name: string;
    status: string;
  }>;
}

interface DprItem {
  id: string;
  reportDate: string;
  status: string;
  workSummary: string;
  tomorrowPlan: string | null;
  otherDetails: string | null;
  labourCount: number;
  project: {
    id: string;
    code: string;
    name: string;
    department: { code: string; name: string };
  };
  submittedBy: { id: string; fullName: string; email: string };
  usages: Array<{
    id: string;
    materialName: string | null;
    unitLabel: string | null;
    quantityUsed: string;
    material: {
      code: string;
      name: string;
      unit: { code: string };
    } | null;
  }>;
}

const DEPT_META: Record<
  DeptCode,
  {
    title: string;
    subtitle: string;
    icon: React.ComponentType<{ className?: string }>;
    badgeClass: string;
  }
> = {
  CIVIL: {
    title: "Civil Department",
    subtitle: "Manage civil projects, deadlines, employee logins, and daily site updates.",
    icon: HardHat,
    badgeClass: "bg-teal-50 text-teal-800 border-teal-200",
  },
  ELECTRICAL: {
    title: "Electrical Department",
    subtitle: "Manage electrical projects, deadlines, employee logins, and daily updates.",
    icon: Zap,
    badgeClass: "bg-amber-50 text-amber-800 border-amber-200",
  },
  CRUSHER: {
    title: "Stone Crusher Department",
    subtitle: "Manage crusher projects, employee logins, daily updates, and weighbridge dispatches.",
    icon: Scale,
    badgeClass: "bg-emerald-50 text-emerald-800 border-emerald-200",
  },
};

function fmtDate(d: string | null | undefined) {
  if (!d) return "Not set";
  return d.slice(0, 10);
}

export function DepartmentWorkspace({ deptCode }: { deptCode: DeptCode }) {
  const queryClient = useQueryClient();
  const meta = DEPT_META[deptCode];
  const DeptIcon = meta.icon;

  const [subTab, setSubTab] = useState<
    "projects" | "logins" | "updates" | "weighbridge"
  >("projects");
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);

  // Create Project Form
  const [showCreateProject, setShowCreateProject] = useState(false);
  const [projName, setProjName] = useState("");
  const [projCode, setProjCode] = useState("");
  const [projStart, setProjStart] = useState(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [projDeadline, setProjDeadline] = useState("");
  const [projLocation, setProjLocation] = useState("");
  const [projDesc, setProjDesc] = useState("");
  const [projAssignedUsers, setProjAssignedUsers] = useState<string[]>([]);
  const [projError, setProjError] = useState<string | null>(null);

  // Create Employee Login Form
  const [showCreateLogin, setShowCreateLogin] = useState(false);
  const [empFullName, setEmpFullName] = useState("");
  const [empLoginId, setEmpLoginId] = useState("");
  const [empPassword, setEmpPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [empProjectIds, setEmpProjectIds] = useState<string[]>([]);
  const [empError, setEmpError] = useState<string | null>(null);
  const [empSuccess, setEmpSuccess] = useState<string | null>(null);

  // Inline Employee Edit (Assign Projects / Reset Password)
  const [editingEmpId, setEditingEmpId] = useState<string | null>(null);
  const [editEmpProjects, setEditEmpProjects] = useState<string[]>([]);
  const [resetPwdEmpId, setResetPwdEmpId] = useState<string | null>(null);
  const [resetPwdValue, setResetPwdValue] = useState("");

  const { data: projects = [] } = useQuery<DepartmentProject[]>({
    queryKey: ["projects", deptCode],
    queryFn: () =>
      apiFetch<DepartmentProject[]>(`/api/v1/projects?departmentCode=${deptCode}`),
  });

  const { data: employees = [] } = useQuery<EmployeeLoginItem[]>({
    queryKey: ["users", deptCode],
    queryFn: () =>
      apiFetch<EmployeeLoginItem[]>(`/api/v1/users?departmentCode=${deptCode}`),
  });

  const { data: dprs = [] } = useQuery<DprItem[]>({
    queryKey: ["dpr", deptCode],
    queryFn: () =>
      apiFetch<DprItem[]>(`/api/v1/projects/dprs?departmentCode=${deptCode}`),
  });

  const ongoingProjects = useMemo(
    () => projects.filter((p) => p.status === "ACTIVE"),
    [projects]
  );

  const selectedProject = useMemo(
    () => projects.find((p) => p.id === selectedProjectId) ?? null,
    [projects, selectedProjectId]
  );

  const selectedProjectDprs = useMemo(
    () =>
      selectedProject
        ? dprs.filter((d) => d.project.id === selectedProject.id)
        : [],
    [dprs, selectedProject]
  );

  const createProject = useMutation({
    mutationFn: () =>
      apiFetch("/api/v1/projects", {
        method: "POST",
        body: JSON.stringify({
          departmentCode: deptCode,
          name: projName,
          code: projCode || undefined,
          startDate: projStart || undefined,
          deadlineDate: projDeadline || undefined,
          location: projLocation || undefined,
          description: projDesc || undefined,
          assignedUserIds: projAssignedUsers,
        }),
      }),
    onSuccess: () => {
      setProjError(null);
      setProjName("");
      setProjCode("");
      setProjDeadline("");
      setProjLocation("");
      setProjDesc("");
      setProjAssignedUsers([]);
      setShowCreateProject(false);
      queryClient.invalidateQueries({ queryKey: ["projects", deptCode] });
      queryClient.invalidateQueries({ queryKey: ["users", deptCode] });
      queryClient.invalidateQueries({ queryKey: ["dashboard"] });
    },
    onError: (err) => {
      setProjError(err instanceof Error ? err.message : "Failed to create project");
    },
  });

  const updateProject = useMutation({
    mutationFn: ({
      id,
      status,
      assignedUserIds,
    }: {
      id: string;
      status?: string;
      assignedUserIds?: string[];
    }) =>
      apiFetch(`/api/v1/projects/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ status, assignedUserIds }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["projects", deptCode] });
      queryClient.invalidateQueries({ queryKey: ["users", deptCode] });
      queryClient.invalidateQueries({ queryKey: ["dashboard"] });
    },
  });

  const createEmployee = useMutation({
    mutationFn: () =>
      apiFetch<{ loginId: string; fullName: string }>("/api/v1/users", {
        method: "POST",
        body: JSON.stringify({
          loginId: empLoginId,
          fullName: empFullName,
          password: empPassword,
          departmentCode: deptCode,
          projectIds: empProjectIds,
        }),
      }),
    onSuccess: (created) => {
      setEmpError(null);
      setEmpSuccess(
        `Login created for ${created.fullName} (Login ID: ${created.loginId})`
      );
      setEmpFullName("");
      setEmpLoginId("");
      setEmpPassword("");
      setEmpProjectIds([]);
      setShowCreateLogin(false);
      queryClient.invalidateQueries({ queryKey: ["users", deptCode] });
      queryClient.invalidateQueries({ queryKey: ["projects", deptCode] });
      queryClient.invalidateQueries({ queryKey: ["dashboard"] });
    },
    onError: (err) => {
      setEmpSuccess(null);
      setEmpError(
        err instanceof Error ? err.message : "Failed to create employee login"
      );
    },
  });

  const updateEmployee = useMutation({
    mutationFn: ({
      id,
      isActive,
      password,
      projectIds,
    }: {
      id: string;
      isActive?: boolean;
      password?: string;
      projectIds?: string[];
    }) =>
      apiFetch(`/api/v1/users/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ isActive, password, projectIds }),
      }),
    onSuccess: () => {
      setEditingEmpId(null);
      setResetPwdEmpId(null);
      setResetPwdValue("");
      queryClient.invalidateQueries({ queryKey: ["users", deptCode] });
      queryClient.invalidateQueries({ queryKey: ["projects", deptCode] });
      queryClient.invalidateQueries({ queryKey: ["dashboard"] });
    },
  });

  const approveDpr = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/api/v1/projects/dprs/${id}/approve`, { method: "POST" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["dpr", deptCode] });
      queryClient.invalidateQueries({ queryKey: ["dashboard"] });
    },
  });

  const toggleId = (list: string[], id: string, setter: (v: string[]) => void) => {
    setter(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  };

  return (
    <div className="space-y-5">
      {/* Department Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="flex items-center gap-3.5">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-teal-50 text-teal-700">
            <DeptIcon className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-lg font-bold text-slate-900">{meta.title}</h1>
            <p className="text-xs text-slate-500">{meta.subtitle}</p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {deptCode === "CRUSHER" && (
            <Link
              href="/crusher"
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800"
            >
              Crusher ERP Workspace
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          )}
          <button
            type="button"
            onClick={() => {
              setSelectedProjectId(null);
              setSubTab("projects");
              setShowCreateProject(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-600"
          >
            <Plus className="h-4 w-4" />
            New Project
          </button>
          <button
            type="button"
            onClick={() => {
              setSelectedProjectId(null);
              setSubTab("logins");
              setShowCreateLogin(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-teal-200 bg-teal-50 px-3.5 py-2 text-xs font-semibold text-teal-800 hover:bg-teal-100"
          >
            <UserPlus className="h-4 w-4" />
            Create Employee Login
          </button>
        </div>
      </div>

      {/* Simple Department Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        {(
          [
            {
              id: "projects",
              label: `Projects (${projects.length})`,
              icon: HardHat,
            },
            {
              id: "logins",
              label: `Employee Logins (${employees.length})`,
              icon: KeyRound,
            },
            {
              id: "updates",
              label: `Daily Updates (${dprs.length})`,
              icon: ClipboardList,
            },
            ...(deptCode === "CRUSHER"
              ? [
                  {
                    id: "weighbridge" as const,
                    label: "Weighbridge & Dispatch",
                    icon: Scale,
                  },
                ]
              : []),
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setSubTab(tab.id);
                setSelectedProjectId(null);
              }}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition-colors ${
                active
                  ? "bg-slate-900 text-white"
                  : "bg-white text-slate-600 border border-slate-200 hover:bg-slate-100"
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: PROJECTS */}
      {subTab === "projects" && !selectedProject && (
        <div className="space-y-4">
          {showCreateProject && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                createProject.mutate();
              }}
              className="rounded-2xl border border-teal-200 bg-white p-5 shadow-xs space-y-4"
            >
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-slate-900">
                  Create New Project in {meta.title}
                </h2>
                <button
                  type="button"
                  onClick={() => setShowCreateProject(false)}
                  className="text-xs text-slate-500 hover:text-slate-800"
                >
                  Cancel
                </button>
              </div>

              {projError && (
                <div className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">
                  {projError}
                </div>
              )}

              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Project Name *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Project A — Block 2 Foundation"
                    value={projName}
                    onChange={(e) => setProjName(e.target.value)}
                    className="min-h-[40px] w-full rounded-lg border border-slate-300 px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Project Code (Optional)
                  </label>
                  <input
                    type="text"
                    placeholder="Auto if blank"
                    value={projCode}
                    onChange={(e) => setProjCode(e.target.value)}
                    className="min-h-[40px] w-full rounded-lg border border-slate-300 px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Site Location
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Sector 4, Highway"
                    value={projLocation}
                    onChange={(e) => setProjLocation(e.target.value)}
                    className="min-h-[40px] w-full rounded-lg border border-slate-300 px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Start Date
                  </label>
                  <input
                    type="date"
                    value={projStart}
                    onChange={(e) => setProjStart(e.target.value)}
                    className="min-h-[40px] w-full rounded-lg border border-slate-300 px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Deadline Date
                  </label>
                  <input
                    type="date"
                    value={projDeadline}
                    onChange={(e) => setProjDeadline(e.target.value)}
                    className="min-h-[40px] w-full rounded-lg border border-slate-300 px-3 text-sm"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Scope / Details
                  </label>
                  <input
                    type="text"
                    placeholder="Brief description of work..."
                    value={projDesc}
                    onChange={(e) => setProjDesc(e.target.value)}
                    className="min-h-[40px] w-full rounded-lg border border-slate-300 px-3 text-sm"
                  />
                </div>
              </div>

              {employees.length > 0 && (
                <div>
                  <p className="mb-2 text-xs font-semibold text-slate-700">
                    Assign Employees to this Project
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {employees
                      .filter((e) => e.isActive)
                      .map((emp) => {
                        const checked = projAssignedUsers.includes(emp.id);
                        return (
                          <label
                            key={emp.id}
                            className={`inline-flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-medium ${
                              checked
                                ? "border-teal-500 bg-teal-50 text-teal-800"
                                : "border-slate-200 bg-slate-50 text-slate-700"
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                toggleId(
                                  projAssignedUsers,
                                  emp.id,
                                  setProjAssignedUsers
                                )
                              }
                            />
                            {emp.fullName} ({emp.loginId})
                          </label>
                        );
                      })}
                  </div>
                </div>
              )}

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={createProject.isPending}
                  className="rounded-xl bg-teal-700 px-5 py-2.5 text-xs font-semibold text-white hover:bg-teal-600 disabled:opacity-50"
                >
                  {createProject.isPending ? "Saving..." : "Save Project"}
                </button>
              </div>
            </form>
          )}

          {projects.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-xs text-slate-500">
              No projects in {meta.title} yet. Click &ldquo;New Project&rdquo; above to
              create one.
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {projects.map((p) => (
                <div
                  key={p.id}
                  onClick={() => setSelectedProjectId(p.id)}
                  className="cursor-pointer rounded-2xl border border-slate-200 bg-white p-5 shadow-xs transition-all hover:border-teal-400 hover:shadow-sm"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="font-mono text-[11px] font-semibold text-slate-500">
                        {p.code}
                      </span>
                      <h3 className="text-sm font-bold text-slate-900">
                        {p.name}
                      </h3>
                    </div>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                        p.status === "ACTIVE"
                          ? "bg-emerald-50 text-emerald-700"
                          : p.status === "COMPLETED"
                            ? "bg-slate-100 text-slate-600"
                            : "bg-amber-50 text-amber-700"
                      }`}
                    >
                      {p.status === "ACTIVE" ? "ONGOING" : p.status}
                    </span>
                  </div>

                  <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
                    <span className="inline-flex items-center gap-1">
                      <Calendar className="h-3.5 w-3.5 text-slate-400" />
                      Start: {fmtDate(p.startDate)}
                    </span>
                    <span className="inline-flex items-center gap-1 font-medium text-slate-800">
                      <Calendar className="h-3.5 w-3.5 text-amber-500" />
                      Deadline: {fmtDate(p.deadlineDate)}
                    </span>
                    {p.location && (
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="h-3.5 w-3.5 text-slate-400" />
                        {p.location}
                      </span>
                    )}
                  </div>

                  <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-3 text-xs">
                    <span className="inline-flex items-center gap-1 text-slate-600">
                      <UserCheck className="h-3.5 w-3.5 text-teal-600" />
                      {p.assignments.length} assigned
                    </span>
                    <span className="font-semibold text-teal-700">
                      {p._count.dprs} daily updates →
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* PROJECT DETAIL & UPDATES VIEW */}
      {subTab === "projects" && selectedProject && (
        <div className="space-y-4">
          <button
            type="button"
            onClick={() => setSelectedProjectId(null)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to {meta.title} Projects
          </button>

          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="font-mono text-xs text-slate-500">
                  {selectedProject.code}
                </p>
                <h2 className="text-lg font-bold text-slate-900">
                  {selectedProject.name}
                </h2>
                <div className="mt-1 flex flex-wrap gap-4 text-xs text-slate-600">
                  <span>Start: {fmtDate(selectedProject.startDate)}</span>
                  <span className="font-semibold text-slate-800">
                    Deadline: {fmtDate(selectedProject.deadlineDate)}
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

              <div className="flex items-center gap-2">
                <label className="text-xs font-medium text-slate-500">
                  Status:
                </label>
                <select
                  value={selectedProject.status}
                  onChange={(e) =>
                    updateProject.mutate({
                      id: selectedProject.id,
                      status: e.target.value,
                    })
                  }
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold"
                >
                  <option value="ACTIVE">ONGOING</option>
                  <option value="ON_HOLD">ON HOLD</option>
                  <option value="COMPLETED">COMPLETED</option>
                </select>
              </div>
            </div>

            {/* Assign / Unassign Employees directly on this project */}
            <div className="border-t border-slate-100 pt-3">
              <p className="mb-2 text-xs font-semibold text-slate-700">
                Assigned Site Employees (can submit daily updates for this project)
              </p>
              {employees.length === 0 ? (
                <p className="text-xs text-slate-500">
                  No employee logins created in {meta.title} yet. Go to &ldquo;Employee
                  Logins&rdquo; to create credentials.
                </p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {employees.map((emp) => {
                    const isAssigned = selectedProject.assignments.some(
                      (a) => a.user.id === emp.id
                    );
                    const currentIds = selectedProject.assignments.map(
                      (a) => a.user.id
                    );
                    return (
                      <label
                        key={emp.id}
                        className={`inline-flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-medium ${
                          isAssigned
                            ? "border-teal-500 bg-teal-50 text-teal-800"
                            : "border-slate-200 bg-slate-50 text-slate-600"
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={isAssigned}
                          onChange={() => {
                            const nextIds = isAssigned
                              ? currentIds.filter((id) => id !== emp.id)
                              : [...currentIds, emp.id];
                            updateProject.mutate({
                              id: selectedProject.id,
                              assignedUserIds: nextIds,
                            });
                          }}
                        />
                        {emp.fullName} ({emp.loginId})
                      </label>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Daily Updates for this Project */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
            <h3 className="mb-3 text-sm font-bold text-slate-900">
              Daily Updates Submitted ({selectedProjectDprs.length})
            </h3>
            <DprList
              dprs={selectedProjectDprs}
              onApprove={(id) => approveDpr.mutate(id)}
            />
          </div>
        </div>
      )}

      {/* TAB 2: EMPLOYEE LOGINS */}
      {subTab === "logins" && (
        <div className="space-y-4">
          {empSuccess && (
            <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-800">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
              {empSuccess}
            </div>
          )}

          {showCreateLogin && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                createEmployee.mutate();
              }}
              className="rounded-2xl border border-teal-200 bg-white p-5 shadow-xs space-y-4"
            >
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-bold text-slate-900">
                    Create Employee Login ({meta.title})
                  </h2>
                  <p className="text-xs text-slate-500">
                    The employee will sign in with this Login ID &amp; Password on their
                    phone and only see their assigned projects.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowCreateLogin(false)}
                  className="text-xs text-slate-500 hover:text-slate-800"
                >
                  Cancel
                </button>
              </div>

              {empError && (
                <div className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">
                  {empError}
                </div>
              )}

              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Employee Full Name *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Suresh Patil"
                    value={empFullName}
                    onChange={(e) => setEmpFullName(e.target.value)}
                    className="min-h-[40px] w-full rounded-lg border border-slate-300 px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Login ID *
                  </label>
                  <input
                    type="text"
                    required
                    minLength={3}
                    placeholder="e.g. suresh.civil"
                    value={empLoginId}
                    onChange={(e) => setEmpLoginId(e.target.value)}
                    className="min-h-[40px] w-full rounded-lg border border-slate-300 px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Password * (min 6 chars)
                  </label>
                  <div className="relative">
                    <input
                      type={showPassword ? "text" : "password"}
                      required
                      minLength={6}
                      placeholder="Set password"
                      value={empPassword}
                      onChange={(e) => setEmpPassword(e.target.value)}
                      className="min-h-[40px] w-full rounded-lg border border-slate-300 pr-9 pl-3 text-sm"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label="Toggle password visibility"
                      className="absolute top-2.5 right-2.5 text-slate-400 hover:text-slate-700"
                    >
                      {showPassword ? (
                        <EyeOff className="h-4 w-4" />
                      ) : (
                        <Eye className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                </div>
              </div>

              <div>
                <p className="mb-2 text-xs font-semibold text-slate-700">
                  Assign to Ongoing Projects
                </p>
                {ongoingProjects.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    No ongoing projects in {meta.title} yet. You can create a project first
                    or assign later.
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {ongoingProjects.map((p) => {
                      const checked = empProjectIds.includes(p.id);
                      return (
                        <label
                          key={p.id}
                          className={`inline-flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-medium ${
                            checked
                              ? "border-teal-500 bg-teal-50 text-teal-800"
                              : "border-slate-200 bg-slate-50 text-slate-700"
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              toggleId(empProjectIds, p.id, setEmpProjectIds)
                            }
                          />
                          {p.code} — {p.name}
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={createEmployee.isPending}
                  className="rounded-xl bg-teal-700 px-5 py-2.5 text-xs font-semibold text-white hover:bg-teal-600 disabled:opacity-50"
                >
                  {createEmployee.isPending
                    ? "Creating Login..."
                    : "Create Login Credentials"}
                </button>
              </div>
            </form>
          )}

          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900">
                {meta.title} Employee Logins ({employees.length})
              </h2>
              {!showCreateLogin && (
                <button
                  type="button"
                  onClick={() => setShowCreateLogin(true)}
                  className="inline-flex items-center gap-1 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-600"
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  New Login
                </button>
              )}
            </div>

            {employees.length === 0 ? (
              <p className="text-xs text-slate-500">
                No employee login accounts created for {meta.title} yet.
              </p>
            ) : (
              <div className="divide-y divide-slate-100">
                {employees.map((emp) => (
                  <div key={emp.id} className="py-3.5 space-y-2.5 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-slate-900">
                            {emp.fullName}
                          </span>
                          <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-700">
                            ID: {emp.loginId}
                          </span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                              emp.isActive
                                ? "bg-emerald-50 text-emerald-700"
                                : "bg-rose-50 text-rose-700"
                            }`}
                          >
                            {emp.isActive ? "Active" : "Disabled"}
                          </span>
                        </div>

                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                          {emp.assignedProjects.length === 0 ? (
                            <span className="text-slate-400">
                              No projects assigned
                            </span>
                          ) : (
                            emp.assignedProjects.map((ap) => (
                              <span
                                key={ap.id}
                                className="rounded-md bg-teal-50 px-2 py-0.5 text-[11px] font-medium text-teal-800"
                              >
                                {ap.code} — {ap.name}
                              </span>
                            ))
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            if (editingEmpId === emp.id) {
                              setEditingEmpId(null);
                            } else {
                              setEditingEmpId(emp.id);
                              setEditEmpProjects(
                                emp.assignedProjects.map((ap) => ap.id)
                              );
                            }
                          }}
                          className="rounded-lg border border-slate-200 px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-50"
                        >
                          Assign Projects
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setResetPwdEmpId(
                              resetPwdEmpId === emp.id ? null : emp.id
                            );
                            setResetPwdValue("");
                          }}
                          className="rounded-lg border border-slate-200 px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-50"
                        >
                          Reset Password
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            updateEmployee.mutate({
                              id: emp.id,
                              isActive: !emp.isActive,
                            })
                          }
                          className={`rounded-lg border px-2.5 py-1.5 font-medium ${
                            emp.isActive
                              ? "border-rose-200 text-rose-600 hover:bg-rose-50"
                              : "border-emerald-200 text-emerald-700 hover:bg-emerald-50"
                          }`}
                        >
                          {emp.isActive ? "Disable" : "Enable"}
                        </button>
                      </div>
                    </div>

                    {editingEmpId === emp.id && (
                      <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2">
                        <p className="font-semibold text-slate-700">
                          Select Assigned Ongoing Projects:
                        </p>
                        <div className="flex flex-wrap gap-2">
                          {ongoingProjects.map((p) => {
                            const checked = editEmpProjects.includes(p.id);
                            return (
                              <label
                                key={p.id}
                                className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1"
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() =>
                                    toggleId(
                                      editEmpProjects,
                                      p.id,
                                      setEditEmpProjects
                                    )
                                  }
                                />
                                {p.code} — {p.name}
                              </label>
                            );
                          })}
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            updateEmployee.mutate({
                              id: emp.id,
                              projectIds: editEmpProjects,
                            })
                          }
                          className="rounded-lg bg-teal-700 px-3 py-1.5 font-semibold text-white"
                        >
                          Save Assignments
                        </button>
                      </div>
                    )}

                    {resetPwdEmpId === emp.id && (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          updateEmployee.mutate({
                            id: emp.id,
                            password: resetPwdValue,
                          });
                        }}
                        className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3"
                      >
                        <input
                          type="password"
                          required
                          minLength={6}
                          placeholder="New password (min 6 chars)"
                          value={resetPwdValue}
                          onChange={(e) => setResetPwdValue(e.target.value)}
                          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
                        />
                        <button
                          type="submit"
                          className="rounded-lg bg-slate-900 px-3 py-1.5 font-semibold text-white"
                        >
                          Update Password
                        </button>
                      </form>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: ALL DAILY UPDATES */}
      {subTab === "updates" && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <h2 className="mb-3 text-sm font-bold text-slate-900">
            All Daily Updates — {meta.title} ({dprs.length})
          </h2>
          <DprList dprs={dprs} onApprove={(id) => approveDpr.mutate(id)} />
        </div>
      )}

      {/* TAB 4: CRUSHER WEIGHBRIDGE (Crusher dept only) */}
      {subTab === "weighbridge" && deptCode === "CRUSHER" && <CrusherTabPanel />}
    </div>
  );
}

export function DprList({
  dprs,
  onApprove,
}: {
  dprs: DprItem[];
  onApprove: (id: string) => void;
}) {
  if (dprs.length === 0) {
    return (
      <p className="text-xs text-slate-500">
        No daily updates submitted yet.
      </p>
    );
  }

  return (
    <div className="space-y-3">
      {dprs.map((d) => (
        <div
          key={d.id}
          className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-xs space-y-2"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-md bg-white border border-slate-200 px-2 py-0.5 font-mono font-semibold text-slate-700">
                {fmtDate(d.reportDate)}
              </span>
              <span className="font-bold text-slate-900">
                {d.project.code} — {d.project.name}
              </span>
              <span className="text-slate-500">
                by <strong>{d.submittedBy?.fullName || d.submittedBy?.email}</strong>
              </span>
            </div>

            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-full bg-white border border-slate-200 px-2.5 py-0.5 font-semibold text-slate-700">
                <Users className="h-3 w-3 text-teal-700" />
                {d.labourCount} workers
              </span>

              {d.status === "SUBMITTED" ? (
                <button
                  type="button"
                  onClick={() => onApprove(d.id)}
                  className="inline-flex items-center gap-1 rounded-lg bg-teal-700 px-2.5 py-1 font-semibold text-white hover:bg-teal-600"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Approve
                </button>
              ) : (
                <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 font-semibold text-emerald-700">
                  {d.status}
                </span>
              )}
            </div>
          </div>

          <div className="grid gap-2 sm:grid-cols-2">
            <div>
              <p className="font-semibold text-slate-700">Work Done Today:</p>
              <p className="text-slate-600">{d.workSummary}</p>
            </div>
            {d.tomorrowPlan && (
              <div>
                <p className="font-semibold text-slate-700">
                  Work Plan for Tomorrow:
                </p>
                <p className="text-slate-600">{d.tomorrowPlan}</p>
              </div>
            )}
          </div>

          {d.usages.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 pt-1">
              <span className="font-semibold text-slate-600">Materials:</span>
              {d.usages.map((u) => (
                <span
                  key={u.id}
                  className="rounded-lg border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700"
                >
                  {u.material?.name ?? u.materialName}:{" "}
                  <strong>{Number(u.quantityUsed)}</strong>{" "}
                  {u.material?.unit.code ?? u.unitLabel ?? ""}
                </span>
              ))}
            </div>
          )}

          {d.otherDetails && (
            <p className="text-slate-500">
              <strong className="text-slate-700">Other Details:</strong>{" "}
              {d.otherDetails}
            </p>
          )}
        </div>
      ))}
    </div>
  );
}
