"use client";

import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Clock, Plus, RefreshCw, UserPlus } from "lucide-react";
import {
  CrusherShell,
  hasCrusherPermission,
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

function EmployeesContent({ canCreate }: { canCreate: boolean }) {
  const qc = useQueryClient();
  const [modal, setModal] = useState<null | "employee" | "attendance">(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [empForm, setEmpForm] = useState({
    employeeCode: "",
    fullName: "",
    roleTitle: "Crusher Operator",
    phone: "",
    salaryType: "MONTHLY",
    salaryRate: "",
    assignedAssetRef: "",
    drivingLicenseNo: "",
    identityDocRef: "",
    bankAccountRef: "",
    emergencyContact: "",
  });

  const [attForm, setAttForm] = useState({
    employeeId: "",
    workDate: new Date().toISOString().slice(0, 10),
    status: "PRESENT",
    shift: "DAY",
    workingHours: "8",
    overtimeHours: "0",
    remarks: "",
  });

  const hrQ = useQuery({
    queryKey: ["crusher-hr"],
    queryFn: () => apiFetch<HrOverviewData>("/api/v1/crusher/admin/hr"),
  });

  const createEmpMut = useMutation({
    mutationFn: () =>
      apiFetch("/api/v1/crusher/admin/employees", {
        method: "POST",
        body: JSON.stringify({
          ...empForm,
          salaryRate: empForm.salaryRate.trim() || "0",
        }),
      }),
    onSuccess: () => {
      setModal(null);
      setErrorMsg(null);
      qc.invalidateQueries({ queryKey: ["crusher-hr"] });
    },
    onError: (e: Error) => setErrorMsg(e.message),
  });

  const markAttMut = useMutation({
    mutationFn: () =>
      apiFetch("/api/v1/crusher/admin/attendance", {
        method: "POST",
        body: JSON.stringify(attForm),
      }),
    onSuccess: () => {
      setModal(null);
      setErrorMsg(null);
      qc.invalidateQueries({ queryKey: ["crusher-hr"] });
    },
    onError: (e: Error) => setErrorMsg(e.message),
  });

  const s = hrQ.data?.summary;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Crusher Employees & Attendance
          </h1>
          <p className="text-sm text-slate-500">
            Staff directory across plant operators, drivers, excavator/DG crew & daily shift attendance with overtime tracking. Confidential ID/bank numbers are automatically masked for non-HR managers.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canCreate && (
            <>
              <button
                onClick={() => setModal("attendance")}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                <Clock className="h-4 w-4" />
                Mark Attendance
              </button>
              <button
                onClick={() => setModal("employee")}
                className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-amber-700"
              >
                <UserPlus className="h-4 w-4" />
                Add Employee
              </button>
            </>
          )}
          <button
            onClick={() => hrQ.refetch()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className="h-4 w-4" />
            Refresh
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {errorMsg}
        </div>
      )}

      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Active Employees</p>
          <p className="mt-1 text-2xl font-bold text-slate-900">{s?.activeEmployees ?? 0}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Present Today</p>
          <p className="mt-1 text-2xl font-bold text-emerald-700">{s?.presentToday ?? 0}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Open Staff Advances</p>
          <p className="mt-1 text-2xl font-bold text-amber-700">
            ₹{Number(s?.openAdvancesRs ?? 0).toLocaleString("en-IN")}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Salary Payable</p>
          <p className="mt-1 text-2xl font-bold text-red-700">
            ₹{Number(s?.outstandingSalaryRs ?? 0).toLocaleString("en-IN")}
          </p>
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
        <div className="border-b border-slate-200 px-4 py-3">
          <h2 className="text-sm font-semibold text-slate-800">Staff Directory</h2>
        </div>
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">Code / Name</th>
              <th className="px-4 py-3">Designation</th>
              <th className="px-4 py-3">Salary Structure</th>
              <th className="px-4 py-3">Assigned Machine / Vehicle</th>
              <th className="px-4 py-3">Confidential ID / Bank</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {(hrQ.data?.employees ?? []).map((e) => (
              <tr key={e.id} className="hover:bg-slate-50">
                <td className="px-4 py-3">
                  <div className="font-semibold text-slate-900">{e.fullName}</div>
                  <div className="text-xs text-slate-500">
                    {e.employeeCode} · {e.phone || "—"}
                  </div>
                </td>
                <td className="px-4 py-3 text-slate-700">{e.roleTitle}</td>
                <td className="px-4 py-3 font-mono text-xs">
                  {e.salaryType} · ₹{Number(e.salaryRate).toLocaleString("en-IN")}
                </td>
                <td className="px-4 py-3 text-xs text-slate-600">
                  {e.assignedAssetRef || e.drivingLicenseNo || "—"}
                </td>
                <td className="px-4 py-3 font-mono text-xs text-slate-500">
                  {e.identityDocRef || "—"} / {e.bankAccountRef || "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
        <div className="border-b border-slate-200 px-4 py-3">
          <h2 className="text-sm font-semibold text-slate-800">
            Recent Shift Attendance & Overtime
          </h2>
        </div>
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-500">
            <tr>
              <th className="px-4 py-2.5">Date</th>
              <th className="px-4 py-2.5">Employee</th>
              <th className="px-4 py-2.5">Shift</th>
              <th className="px-4 py-2.5 text-right">Work Hrs</th>
              <th className="px-4 py-2.5 text-right">OT Hrs</th>
              <th className="px-4 py-2.5">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {(hrQ.data?.attendance ?? []).map((a) => (
              <tr key={a.id}>
                <td className="px-4 py-2.5 text-xs">{a.workDate.slice(0, 10)}</td>
                <td className="px-4 py-2.5 font-medium">
                  {a.employee.fullName} ({a.employee.roleTitle})
                </td>
                <td className="px-4 py-2.5 text-xs">{a.shift}</td>
                <td className="px-4 py-2.5 text-right font-mono">{a.workingHours}</td>
                <td className="px-4 py-2.5 text-right font-mono text-amber-700">
                  {a.overtimeHours}
                </td>
                <td className="px-4 py-2.5">
                  <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
                    {a.status}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {modal === "employee" && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl space-y-4">
            <h3 className="text-lg font-bold text-slate-900">Add Crusher Employee</h3>
            <div className="grid grid-cols-2 gap-3">
              <input
                type="text"
                placeholder="Employee Code (e.g. EMP-101)"
                value={empForm.employeeCode}
                onChange={(e) => setEmpForm({ ...empForm, employeeCode: e.target.value })}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <input
                type="text"
                placeholder="Full Name"
                value={empForm.fullName}
                onChange={(e) => setEmpForm({ ...empForm, fullName: e.target.value })}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <select
                value={empForm.roleTitle}
                onChange={(e) => setEmpForm({ ...empForm, roleTitle: e.target.value })}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                {DESIGNATIONS.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
              <input
                type="text"
                placeholder="Phone"
                value={empForm.phone}
                onChange={(e) => setEmpForm({ ...empForm, phone: e.target.value })}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <select
                value={empForm.salaryType}
                onChange={(e) => setEmpForm({ ...empForm, salaryType: e.target.value })}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="MONTHLY">Monthly Salary</option>
                <option value="DAILY">Daily Wages</option>
                <option value="PER_TRIP">Per-Trip Wages</option>
              </select>
              <input
                type="number"
                placeholder="Salary / Wage Rate (₹)"
                value={empForm.salaryRate}
                onChange={(e) => setEmpForm({ ...empForm, salaryRate: e.target.value })}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <input
                type="text"
                placeholder="Assigned Vehicle / Machinery"
                value={empForm.assignedAssetRef}
                onChange={(e) =>
                  setEmpForm({ ...empForm, assignedAssetRef: e.target.value })
                }
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <input
                type="text"
                placeholder="Bank Account Ref"
                value={empForm.bankAccountRef}
                onChange={(e) => setEmpForm({ ...empForm, bankAccountRef: e.target.value })}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setModal(null)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm"
              >
                Cancel
              </button>
              <button
                disabled={createEmpMut.isPending}
                onClick={() => createEmpMut.mutate()}
                className="inline-flex items-center gap-1 rounded-lg bg-amber-600 px-4 py-2 text-sm font-medium text-white hover:bg-amber-700"
              >
                <Plus className="h-4 w-4" />
                Save Employee
              </button>
            </div>
          </div>
        </div>
      )}

      {modal === "attendance" && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl space-y-4">
            <h3 className="text-lg font-bold text-slate-900">Record Shift Attendance</h3>
            <div className="space-y-3">
              <select
                value={attForm.employeeId}
                onChange={(e) => setAttForm({ ...attForm, employeeId: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="">Select employee...</option>
                {(hrQ.data?.employees ?? []).map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.employeeCode} — {e.fullName}
                  </option>
                ))}
              </select>
              <div className="grid grid-cols-2 gap-3">
                <input
                  type="date"
                  value={attForm.workDate}
                  onChange={(e) => setAttForm({ ...attForm, workDate: e.target.value })}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <select
                  value={attForm.status}
                  onChange={(e) => setAttForm({ ...attForm, status: e.target.value })}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="PRESENT">Present</option>
                  <option value="HALF_DAY">Half Day</option>
                  <option value="OVERTIME">Overtime Shift</option>
                  <option value="ABSENT">Absent</option>
                  <option value="LEAVE">Leave</option>
                  <option value="WEEKLY_OFF">Weekly Off</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <input
                  type="number"
                  placeholder="Working Hrs"
                  value={attForm.workingHours}
                  onChange={(e) =>
                    setAttForm({ ...attForm, workingHours: e.target.value })
                  }
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <input
                  type="number"
                  placeholder="Overtime Hrs"
                  value={attForm.overtimeHours}
                  onChange={(e) =>
                    setAttForm({ ...attForm, overtimeHours: e.target.value })
                  }
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setModal(null)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm"
              >
                Cancel
              </button>
              <button
                disabled={markAttMut.isPending}
                onClick={() => markAttMut.mutate()}
                className="rounded-lg bg-amber-600 px-4 py-2 text-sm font-medium text-white hover:bg-amber-700"
              >
                Save Attendance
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
        />
      )}
    </CrusherShell>
  );
}
