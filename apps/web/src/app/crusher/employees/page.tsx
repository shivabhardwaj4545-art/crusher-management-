"use client";

import React, { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Check,
  CheckCheck,
  Clock,
  Pencil,
  RefreshCw,
  Trash2,
  UserPlus,
  X,
} from "lucide-react";
import {
  CrusherShell,
  hasCrusherPermission,
  isCrusherOwner,
} from "@/components/crusher/CrusherShell";
import { apiFetch } from "@/lib/api";

interface HrOverviewData {
  summary: {
    activeEmployees: number;
    presentToday: number;
    openAdvancesRs: string;
    outstandingSalaryRs: string;
  };
  employees: Array<{
    id: string;
    employeeCode: string;
    fullName: string;
    roleTitle: string;
    departmentCode: string;
    phone: string | null;
    employmentType: string;
    salaryType: string;
    salaryRate: string;
    assignedAssetRef: string | null;
    drivingLicenseNo: string | null;
    identityDocRef: string | null;
    bankAccountRef: string | null;
  }>;
  attendance: Array<{
    id: string;
    employeeId: string;
    workDate: string;
    status: string;
    shift: string;
    workingHours: string;
    overtimeHours: string;
    employee: { employeeCode: string; fullName: string; roleTitle: string };
  }>;
}

const DESIGNATIONS = [
  "Crusher Manager",
  "Production Supervisor",
  "Crusher Operator",
  "Driver",
  "Excavator Operator",
  "Loader Operator",
  "DG Operator",
  "Storekeeper",
  "Billing Operator",
  "Accountant",
  "Helper",
  "Security Staff",
  "Office Staff",
];

type AttStatus = "PRESENT" | "LATE" | "ABSENT" | "HALF_DAY";

function EmployeesContent({
  canCreate,
  isOwner,
}: {
  canCreate: boolean;
  isOwner: boolean;
}) {
  const qc = useQueryClient();
  const [selectedDate, setSelectedDate] = useState(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [search, setSearch] = useState("");
  const [showAddModal, setShowAddModal] = useState(false);
  const [showMoreFields, setShowMoreFields] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [savingEmpId, setSavingEmpId] = useState<string | null>(null);
  const [editEmp, setEditEmp] = useState<null | {
    id: string;
    fullName: string;
    roleTitle: string;
    phone: string;
    salaryType: string;
    salaryRate: string;
  }>(null);

  const [empForm, setEmpForm] = useState({
    fullName: "",
    phone: "",
    roleTitle: "Crusher Operator",
    salaryType: "MONTHLY",
    salaryRate: "",
    initialAttendance: "PRESENT" as AttStatus | "",
    employeeCode: "",
    assignedAssetRef: "",
    bankAccountRef: "",
  });

  const hrQ = useQuery({
    queryKey: ["crusher-hr"],
    queryFn: () => apiFetch<HrOverviewData>("/api/v1/crusher/admin/hr"),
  });

  const createEmpMut = useMutation({
    mutationFn: () => {
      if (!empForm.fullName.trim()) {
        throw new Error("Please enter employee full name.");
      }
      return apiFetch("/api/v1/crusher/admin/employees", {
        method: "POST",
        body: JSON.stringify({
          fullName: empForm.fullName.trim(),
          phone: empForm.phone.trim() || undefined,
          roleTitle: empForm.roleTitle,
          salaryType: empForm.salaryType,
          salaryRate: empForm.salaryRate.trim() || "0",
          employeeCode: empForm.employeeCode.trim() || undefined,
          assignedAssetRef: empForm.assignedAssetRef.trim() || undefined,
          bankAccountRef: empForm.bankAccountRef.trim() || undefined,
          ...(empForm.initialAttendance
            ? {
                initialAttendance: empForm.initialAttendance,
                initialWorkDate: selectedDate,
              }
            : {}),
        }),
      });
    },
    onSuccess: () => {
      setShowAddModal(false);
      setShowMoreFields(false);
      setErrorMsg(null);
      setEmpForm({
        fullName: "",
        phone: "",
        roleTitle: "Crusher Operator",
        salaryType: "MONTHLY",
        salaryRate: "",
        initialAttendance: "PRESENT",
        employeeCode: "",
        assignedAssetRef: "",
        bankAccountRef: "",
      });
      qc.invalidateQueries({ queryKey: ["crusher-hr"] });
    },
    onError: (e: Error) => setErrorMsg(e.message),
  });

  const tickMut = useMutation({
    mutationFn: async ({
      employeeId,
      status,
    }: {
      employeeId: string;
      status: AttStatus;
    }) => {
      setSavingEmpId(employeeId);
      return apiFetch("/api/v1/crusher/admin/attendance", {
        method: "POST",
        body: JSON.stringify({
          employeeId,
          workDate: selectedDate,
          status,
        }),
      });
    },
    onSuccess: () => {
      setErrorMsg(null);
      setSavingEmpId(null);
      qc.invalidateQueries({ queryKey: ["crusher-hr"] });
    },
    onError: (e: Error) => {
      setSavingEmpId(null);
      setErrorMsg(e.message);
    },
  });

  const bulkPresentMut = useMutation({
    mutationFn: () => {
      const items = (hrQ.data?.employees ?? []).map((e) => ({
        employeeId: e.id,
        status: "PRESENT" as const,
      }));
      if (items.length === 0) {
        throw new Error("No active employees to mark.");
      }
      return apiFetch("/api/v1/crusher/admin/attendance/bulk", {
        method: "POST",
        body: JSON.stringify({
          workDate: selectedDate,
          items,
        }),
      });
    },
    onSuccess: () => {
      setErrorMsg(null);
      qc.invalidateQueries({ queryKey: ["crusher-hr"] });
    },
    onError: (e: Error) => setErrorMsg(e.message),
  });

  const employees = hrQ.data?.employees ?? [];

  const statusByEmployeeOnDate = useMemo(() => {
    const map = new Map<string, string>();
    for (const a of hrQ.data?.attendance ?? []) {
      if (a.workDate.slice(0, 10) === selectedDate) {
        map.set(a.employeeId, a.status);
      }
    }
    return map;
  }, [hrQ.data?.attendance, selectedDate]);

  const filteredEmployees = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return employees;
    return employees.filter(
      (e) =>
        e.fullName.toLowerCase().includes(q) ||
        e.roleTitle.toLowerCase().includes(q) ||
        (e.phone ?? "").toLowerCase().includes(q)
    );
  }, [employees, search]);

  const countsForDate = useMemo(() => {
    let present = 0;
    let late = 0;
    let absent = 0;
    for (const emp of employees) {
      const st = statusByEmployeeOnDate.get(emp.id);
      if (st === "PRESENT" || st === "HALF_DAY" || st === "OVERTIME") present += 1;
      else if (st === "LATE") late += 1;
      else if (st === "ABSENT") absent += 1;
    }
    return { present, late, absent };
  }, [employees, statusByEmployeeOnDate]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Employees &amp; Daily Attendance
          </h1>
          <p className="text-sm text-slate-500">
            Add staff details once, then just tick Present, Late, or Absent each day in one tap.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canCreate && (
            <button
              type="button"
              onClick={() => setShowAddModal(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-amber-700"
            >
              <UserPlus className="h-4 w-4" />
              Add Employee
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowHistory((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            <Clock className="h-4 w-4" />
            {showHistory ? "Hide Log" : "Past Log"}
          </button>
          <button
            type="button"
            onClick={() => hrQ.refetch()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className="h-4 w-4" />
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {errorMsg}
        </div>
      )}

      {/* KPIs */}
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Total Staff</p>
          <p className="mt-1 text-2xl font-bold text-slate-900">
            {employees.length}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">
            Present ({selectedDate})
          </p>
          <p className="mt-1 text-2xl font-bold text-emerald-700">
            {countsForDate.present}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">
            Late ({selectedDate})
          </p>
          <p className="mt-1 text-2xl font-bold text-amber-600">
            {countsForDate.late}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">
            Absent ({selectedDate})
          </p>
          <p className="mt-1 text-2xl font-bold text-red-600">
            {countsForDate.absent}
          </p>
        </div>
      </div>

      {/* 1-Tap Daily Attendance Sheet */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50/70 px-4 py-3">
          <div className="flex flex-wrap items-center gap-3">
            <label className="text-xs font-semibold uppercase text-slate-600">
              Date:
            </label>
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium"
            />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name or role..."
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
            />
          </div>

          {canCreate && employees.length > 0 && (
            <button
              type="button"
              disabled={bulkPresentMut.isPending}
              onClick={() => bulkPresentMut.mutate()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              <CheckCheck className="h-4 w-4" />
              {bulkPresentMut.isPending ? "Marking..." : "Mark All Present"}
            </button>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Employee</th>
                <th className="px-4 py-3">Role</th>
                <th className="px-4 py-3">Salary Rate</th>
                <th className="px-4 py-3 text-right">
                  Tick Attendance ({selectedDate})
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredEmployees.length === 0 ? (
                <tr>
                  <td
                    colSpan={4}
                    className="px-4 py-8 text-center text-slate-400"
                  >
                    No employees added yet. Click &ldquo;Add Employee&rdquo; to register your first staff member.
                  </td>
                </tr>
              ) : (
                filteredEmployees.map((e) => {
                  const currentStatus = statusByEmployeeOnDate.get(e.id);
                  const isBusy = savingEmpId === e.id && tickMut.isPending;

                  return (
                    <tr key={e.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-900">
                          {e.fullName}
                        </div>
                        <div className="text-xs text-slate-500">
                          {e.employeeCode}
                          {e.phone ? ` · ${e.phone}` : ""}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-slate-700">{e.roleTitle}</td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-600">
                        {e.salaryType === "DAILY"
                          ? "Daily"
                          : e.salaryType === "PER_TRIP"
                          ? "Per-Trip"
                          : "Monthly"}{" "}
                        · ₹{Number(e.salaryRate).toLocaleString("en-IN")}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center justify-end gap-1.5">
                          <button
                            type="button"
                            disabled={!canCreate || isBusy}
                            onClick={() =>
                              tickMut.mutate({
                                employeeId: e.id,
                                status: "PRESENT",
                              })
                            }
                            className={`inline-flex items-center gap-1 rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                              currentStatus === "PRESENT"
                                ? "border-emerald-600 bg-emerald-600 text-white shadow-xs"
                                : "border-slate-300 bg-white text-slate-700 hover:border-emerald-400 hover:bg-emerald-50"
                            }`}
                          >
                            <Check className="h-3.5 w-3.5" />
                            Present
                          </button>

                          <button
                            type="button"
                            disabled={!canCreate || isBusy}
                            onClick={() =>
                              tickMut.mutate({
                                employeeId: e.id,
                                status: "LATE",
                              })
                            }
                            className={`inline-flex items-center gap-1 rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                              currentStatus === "LATE"
                                ? "border-amber-500 bg-amber-500 text-white shadow-xs"
                                : "border-slate-300 bg-white text-slate-700 hover:border-amber-400 hover:bg-amber-50"
                            }`}
                          >
                            <Clock className="h-3.5 w-3.5" />
                            Late
                          </button>

                          <button
                            type="button"
                            disabled={!canCreate || isBusy}
                            onClick={() =>
                              tickMut.mutate({
                                employeeId: e.id,
                                status: "ABSENT",
                              })
                            }
                            className={`inline-flex items-center gap-1 rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                              currentStatus === "ABSENT"
                                ? "border-red-600 bg-red-600 text-white shadow-xs"
                                : "border-slate-300 bg-white text-slate-700 hover:border-red-400 hover:bg-red-50"
                            }`}
                          >
                            <X className="h-3.5 w-3.5" />
                            Absent
                          </button>

                          <button
                            type="button"
                            disabled={!canCreate || isBusy}
                            onClick={() =>
                              tickMut.mutate({
                                employeeId: e.id,
                                status: "HALF_DAY",
                              })
                            }
                            className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                              currentStatus === "HALF_DAY"
                                ? "border-indigo-600 bg-indigo-600 text-white"
                                : "border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100"
                            }`}
                            title="Half Day"
                          >
                            ½ Day
                          </button>

                          {isOwner && (
                            <>
                              <button
                                type="button"
                                title="Edit Employee (Owner)"
                                onClick={() =>
                                  setEditEmp({
                                    id: e.id,
                                    fullName: e.fullName,
                                    roleTitle: e.roleTitle,
                                    phone: e.phone || "",
                                    salaryType: e.salaryType || "MONTHLY",
                                    salaryRate: String(Number(e.salaryRate || 0)),
                                  })
                                }
                                className="rounded-lg border border-slate-200 p-1.5 text-slate-700 hover:bg-slate-100"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                title="Delete / Deactivate Employee (Owner)"
                                onClick={async () => {
                                  if (
                                    window.confirm(
                                      `Delete or deactivate employee "${e.fullName}"?`
                                    )
                                  ) {
                                    try {
                                      await apiFetch(
                                        `/api/v1/crusher/admin/employees/${e.id}`,
                                        { method: "DELETE" }
                                      );
                                      qc.invalidateQueries({
                                        queryKey: ["crusher-hr"],
                                      });
                                    } catch (err) {
                                      setErrorMsg(
                                        err instanceof Error
                                          ? err.message
                                          : "Delete failed"
                                      );
                                    }
                                  }
                                }}
                                className="rounded-lg border border-rose-200 bg-rose-50 p-1.5 text-rose-700 hover:bg-rose-100"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Optional Past Attendance Log */}
      {showHistory && (
        <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
          <div className="border-b border-slate-200 px-4 py-3">
            <h2 className="text-sm font-semibold text-slate-800">
              Recent Attendance Log
            </h2>
          </div>
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-500">
              <tr>
                <th className="px-4 py-2.5">Date</th>
                <th className="px-4 py-2.5">Employee</th>
                <th className="px-4 py-2.5">Role</th>
                <th className="px-4 py-2.5">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(hrQ.data?.attendance ?? []).slice(0, 60).map((a) => (
                <tr key={a.id}>
                  <td className="px-4 py-2.5 text-xs">
                    {a.workDate.slice(0, 10)}
                  </td>
                  <td className="px-4 py-2.5 font-medium">
                    {a.employee.fullName}
                  </td>
                  <td className="px-4 py-2.5 text-xs text-slate-500">
                    {a.employee.roleTitle}
                  </td>
                  <td className="px-4 py-2.5">
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                        a.status === "PRESENT"
                          ? "bg-emerald-100 text-emerald-700"
                          : a.status === "LATE"
                          ? "bg-amber-100 text-amber-800"
                          : a.status === "ABSENT"
                          ? "bg-red-100 text-red-700"
                          : "bg-slate-100 text-slate-700"
                      }`}
                    >
                      {a.status}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Simple Add Employee Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl space-y-4">
            <h3 className="text-lg font-bold text-slate-900">
              Add New Employee
            </h3>
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-600">
                  Full Name *
                </label>
                <input
                  type="text"
                  placeholder="e.g. Raju Kumar"
                  value={empForm.fullName}
                  onChange={(e) =>
                    setEmpForm({ ...empForm, fullName: e.target.value })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600">
                    Phone
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. 9876543210"
                    value={empForm.phone}
                    onChange={(e) =>
                      setEmpForm({ ...empForm, phone: e.target.value })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600">
                    Role
                  </label>
                  <select
                    value={empForm.roleTitle}
                    onChange={(e) =>
                      setEmpForm({ ...empForm, roleTitle: e.target.value })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    {DESIGNATIONS.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600">
                    Salary Type
                  </label>
                  <select
                    value={empForm.salaryType}
                    onChange={(e) =>
                      setEmpForm({ ...empForm, salaryType: e.target.value })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    <option value="MONTHLY">Monthly Salary</option>
                    <option value="DAILY">Daily Wages</option>
                    <option value="PER_TRIP">Per-Trip Wages</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600">
                    Rate (₹)
                  </label>
                  <input
                    type="number"
                    placeholder="e.g. 15000"
                    value={empForm.salaryRate}
                    onChange={(e) =>
                      setEmpForm({ ...empForm, salaryRate: e.target.value })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600">
                  Mark First Attendance ({selectedDate})
                </label>
                <div className="mt-1 grid grid-cols-4 gap-1.5">
                  {(
                    [
                      { id: "PRESENT", label: "Present" },
                      { id: "LATE", label: "Late" },
                      { id: "ABSENT", label: "Absent" },
                      { id: "", label: "Skip" },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.label}
                      type="button"
                      onClick={() =>
                        setEmpForm({ ...empForm, initialAttendance: opt.id })
                      }
                      className={`rounded-lg border px-2 py-1.5 text-xs font-semibold ${
                        empForm.initialAttendance === opt.id
                          ? "border-amber-600 bg-amber-600 text-white"
                          : "border-slate-300 bg-white text-slate-700"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="button"
                onClick={() => setShowMoreFields((v) => !v)}
                className="text-xs font-medium text-amber-700 hover:underline"
              >
                {showMoreFields
                  ? "Hide optional details"
                  : "+ Optional details (Code, Vehicle/Bank)"}
              </button>

              {showMoreFields && (
                <div className="grid grid-cols-2 gap-3 pt-1">
                  <input
                    type="text"
                    placeholder="Code (auto if blank)"
                    value={empForm.employeeCode}
                    onChange={(e) =>
                      setEmpForm({ ...empForm, employeeCode: e.target.value })
                    }
                    className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                  <input
                    type="text"
                    placeholder="Assigned Vehicle / Machine"
                    value={empForm.assignedAssetRef}
                    onChange={(e) =>
                      setEmpForm({
                        ...empForm,
                        assignedAssetRef: e.target.value,
                      })
                    }
                    className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                  <input
                    type="text"
                    placeholder="Bank / UPI Ref"
                    value={empForm.bankAccountRef}
                    onChange={(e) =>
                      setEmpForm({ ...empForm, bankAccountRef: e.target.value })
                    }
                    className="col-span-2 rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={createEmpMut.isPending}
                onClick={() => createEmpMut.mutate()}
                className="inline-flex items-center gap-1 rounded-lg bg-amber-600 px-4 py-2 text-sm font-medium text-white hover:bg-amber-700 disabled:opacity-50"
              >
                <UserPlus className="h-4 w-4" />
                {createEmpMut.isPending ? "Saving..." : "Save Employee"}
              </button>
            </div>
          </div>
        </div>
      )}

      {editEmp && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl space-y-3 text-xs">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <h3 className="text-base font-bold text-slate-900">
                Edit Employee (Owner)
              </h3>
              <button type="button" onClick={() => setEditEmp(null)}>
                <X className="h-5 w-5 text-slate-400" />
              </button>
            </div>
            <div>
              <label className="mb-1 block font-semibold">Full Name</label>
              <input
                type="text"
                value={editEmp.fullName}
                onChange={(e) =>
                  setEditEmp({ ...editEmp, fullName: e.target.value })
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block font-semibold">Role / Designation</label>
                <input
                  type="text"
                  value={editEmp.roleTitle}
                  onChange={(e) =>
                    setEditEmp({ ...editEmp, roleTitle: e.target.value })
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold">Phone</label>
                <input
                  type="text"
                  value={editEmp.phone}
                  onChange={(e) =>
                    setEditEmp({ ...editEmp, phone: e.target.value })
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block font-semibold">Salary Type</label>
                <select
                  value={editEmp.salaryType}
                  onChange={(e) =>
                    setEditEmp({ ...editEmp, salaryType: e.target.value })
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                >
                  <option value="MONTHLY">Monthly</option>
                  <option value="DAILY">Daily</option>
                  <option value="PER_TRIP">Per-Trip</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block font-semibold">Salary Rate (₹)</label>
                <input
                  type="number"
                  step="0.01"
                  value={editEmp.salaryRate}
                  onChange={(e) =>
                    setEditEmp({ ...editEmp, salaryRate: e.target.value })
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditEmp(null)}
                className="rounded-lg border border-slate-300 px-4 py-2"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  try {
                    await apiFetch(
                      `/api/v1/crusher/admin/employees/${editEmp.id}`,
                      {
                        method: "PATCH",
                        body: JSON.stringify({
                          fullName: editEmp.fullName,
                          roleTitle: editEmp.roleTitle,
                          phone: editEmp.phone,
                          salaryType: editEmp.salaryType,
                          salaryRate: editEmp.salaryRate,
                        }),
                      }
                    );
                    setEditEmp(null);
                    qc.invalidateQueries({ queryKey: ["crusher-hr"] });
                  } catch (err) {
                    setErrorMsg(
                      err instanceof Error ? err.message : "Update failed"
                    );
                  }
                }}
                className="rounded-lg bg-[#09435B] px-5 py-2 font-bold text-[#F58E26] hover:bg-[#0F7097] hover:text-white"
              >
                Save Changes
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function CrusherEmployeesPage() {
  return (
    <CrusherShell title="Employees & Attendance">
      {(user) => (
        <EmployeesContent
          canCreate={hasCrusherPermission(user.permissions, "hr", "create")}
          isOwner={isCrusherOwner(user)}
        />
      )}
    </CrusherShell>
  );
}
