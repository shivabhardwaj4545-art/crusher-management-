"use client";

import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, RefreshCw, Wallet } from "lucide-react";
import {
  CrusherShell,
  hasCrusherPermission,
} from "@/components/crusher/CrusherShell";
import { apiFetch } from "@/lib/api";

interface HrSalaryData {
  employees: Array<{
    id: string;
    employeeCode: string;
    fullName: string;
    roleTitle: string;
    salaryType: string;
    salaryRate: string;
  }>;
  advances: Array<{
    id: string;
    advanceDate: string;
    amount: string;
    recoveredAmount: string;
    paymentMethod: string;
    reason: string | null;
    status: string;
    employee: { employeeCode: string; fullName: string };
  }>;
  salaries: Array<{
    id: string;
    salaryMonth: string;
    basicSalary: string;
    overtimeAmount: string;
    allowances: string;
    deductions: string;
    advanceAdjusted: string;
    netSalary: string;
    paidAmount: string;
    paymentStatus: string;
    employee: { employeeCode: string; fullName: string; roleTitle: string };
  }>;
}

function SalaryContent({ canCreate }: { canCreate: boolean }) {
  const qc = useQueryClient();
  const [modal, setModal] = useState<null | "advance" | "salary">(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [advForm, setAdvForm] = useState({
    employeeId: "",
    advanceDate: new Date().toISOString().slice(0, 10),
    amount: "",
    paymentMethod: "CASH",
    reason: "",
  });

  const [salForm, setSalForm] = useState({
    employeeId: "",
    salaryMonth: new Date().toISOString().slice(0, 7),
    daysPresent: "26",
    overtimeHours: "0",
    basicSalary: "",
    overtimeAmount: "0",
    allowances: "0",
    deductions: "0",
    advanceAdjusted: "0",
    paidAmount: "",
    paymentMethod: "BANK_TRANSFER",
  });

  const hrQ = useQuery({
    queryKey: ["crusher-hr"],
    queryFn: () => apiFetch<HrSalaryData>("/api/v1/crusher/admin/hr"),
  });

  const advMut = useMutation({
    mutationFn: () =>
      apiFetch("/api/v1/crusher/admin/advances", {
        method: "POST",
        body: JSON.stringify(advForm),
      }),
    onSuccess: () => {
      setModal(null);
      setErrorMsg(null);
      qc.invalidateQueries({ queryKey: ["crusher-hr"] });
    },
    onError: (e: Error) => setErrorMsg(e.message),
  });

  const salMut = useMutation({
    mutationFn: () =>
      apiFetch("/api/v1/crusher/admin/salary", {
        method: "POST",
        body: JSON.stringify({
          ...salForm,
          overtimeHours: salForm.overtimeHours || "0",
          overtimeAmount: salForm.overtimeAmount || "0",
          allowances: salForm.allowances || "0",
          deductions: salForm.deductions || "0",
          advanceAdjusted: salForm.advanceAdjusted || "0",
          paidAmount: salForm.paidAmount || undefined,
        }),
      }),
    onSuccess: () => {
      setModal(null);
      setErrorMsg(null);
      qc.invalidateQueries({ queryKey: ["crusher-hr"] });
      qc.invalidateQueries({ queryKey: ["crusher-expenses"] });
    },
    onError: (e: Error) => setErrorMsg(e.message),
  });

  const estNet = Math.max(
    0,
    Number(salForm.basicSalary || 0) +
      Number(salForm.overtimeAmount || 0) +
      Number(salForm.allowances || 0) -
      Number(salForm.deductions || 0) -
      Number(salForm.advanceAdjusted || 0)
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Salary Management & Staff Advances
          </h1>
          <p className="text-sm text-slate-500">
            Process Monthly / Daily / Per-Trip payroll with overtime, allowances, FIFO advance recovery, and non-duplicated overhead expense linking.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canCreate && (
            <>
              <button
                onClick={() => setModal("advance")}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                <Wallet className="h-4 w-4" />
                Issue Advance
              </button>
              <button
                onClick={() => setModal("salary")}
                className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-amber-700"
              >
                <Plus className="h-4 w-4" />
                Process Salary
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

      <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
        <div className="border-b border-slate-200 px-4 py-3">
          <h2 className="text-sm font-semibold text-slate-800">Salary Register</h2>
        </div>
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">Month / Employee</th>
              <th className="px-4 py-3 text-right">Basic + OT + Allow</th>
              <th className="px-4 py-3 text-right">Adv. Adjusted</th>
              <th className="px-4 py-3 text-right">Net Salary</th>
              <th className="px-4 py-3 text-right">Paid</th>
              <th className="px-4 py-3">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {(hrQ.data?.salaries ?? []).length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-6 text-center text-slate-400">
                  No salary sheets processed yet.
                </td>
              </tr>
            ) : (
              (hrQ.data?.salaries ?? []).map((sr) => (
                <tr key={sr.id}>
                  <td className="px-4 py-3">
                    <div className="font-semibold text-slate-900">{sr.employee.fullName}</div>
                    <div className="text-xs text-slate-500">
                      {sr.salaryMonth} · {sr.employee.roleTitle}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-xs">
                    ₹
                    {(
                      Number(sr.basicSalary) +
                      Number(sr.overtimeAmount) +
                      Number(sr.allowances)
                    ).toLocaleString("en-IN")}
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-amber-700">
                    -₹{Number(sr.advanceAdjusted).toLocaleString("en-IN")}
                  </td>
                  <td className="px-4 py-3 text-right font-mono font-bold">
                    ₹{Number(sr.netSalary).toLocaleString("en-IN")}
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-emerald-700">
                    ₹{Number(sr.paidAmount).toLocaleString("en-IN")}
                  </td>
                  <td className="px-4 py-3">
                    <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-medium text-emerald-700">
                      {sr.paymentStatus}
                    </span>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
        <div className="border-b border-slate-200 px-4 py-3">
          <h2 className="text-sm font-semibold text-slate-800">Employee Advances Ledger</h2>
        </div>
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-500">
            <tr>
              <th className="px-4 py-2.5">Date</th>
              <th className="px-4 py-2.5">Employee</th>
              <th className="px-4 py-2.5 text-right">Advance</th>
              <th className="px-4 py-2.5 text-right">Recovered</th>
              <th className="px-4 py-2.5">Status</th>
              <th className="px-4 py-2.5">Reason</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {(hrQ.data?.advances ?? []).map((a) => (
              <tr key={a.id}>
                <td className="px-4 py-2.5 text-xs">{a.advanceDate.slice(0, 10)}</td>
                <td className="px-4 py-2.5 font-medium">{a.employee.fullName}</td>
                <td className="px-4 py-2.5 text-right font-mono">
                  ₹{Number(a.amount).toLocaleString("en-IN")}
                </td>
                <td className="px-4 py-2.5 text-right font-mono text-emerald-700">
                  ₹{Number(a.recoveredAmount).toLocaleString("en-IN")}
                </td>
                <td className="px-4 py-2.5">
                  <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">
                    {a.status}
                  </span>
                </td>
                <td className="px-4 py-2.5 text-xs text-slate-500">{a.reason || "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {modal === "advance" && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl space-y-4">
            <h3 className="text-lg font-bold text-slate-900">Issue Employee Advance</h3>
            <div className="space-y-3">
              <select
                value={advForm.employeeId}
                onChange={(e) => setAdvForm({ ...advForm, employeeId: e.target.value })}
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
                  value={advForm.advanceDate}
                  onChange={(e) => setAdvForm({ ...advForm, advanceDate: e.target.value })}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <input
                  type="number"
                  placeholder="Amount (₹)"
                  value={advForm.amount}
                  onChange={(e) => setAdvForm({ ...advForm, amount: e.target.value })}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <input
                type="text"
                placeholder="Reason"
                value={advForm.reason}
                onChange={(e) => setAdvForm({ ...advForm, reason: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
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
                disabled={advMut.isPending}
                onClick={() => advMut.mutate()}
                className="rounded-lg bg-amber-600 px-4 py-2 text-sm font-medium text-white hover:bg-amber-700"
              >
                Issue Advance
              </button>
            </div>
          </div>
        </div>
      )}

      {modal === "salary" && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl space-y-4">
            <h3 className="text-lg font-bold text-slate-900">Process & Pay Monthly Salary</h3>
            <div className="grid grid-cols-2 gap-3">
              <select
                value={salForm.employeeId}
                onChange={(e) => {
                  const emp = (hrQ.data?.employees ?? []).find(
                    (x) => x.id === e.target.value
                  );
                  setSalForm({
                    ...salForm,
                    employeeId: e.target.value,
                    basicSalary: emp?.salaryRate || "",
                  });
                }}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="">Select employee...</option>
                {(hrQ.data?.employees ?? []).map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.employeeCode} — {e.fullName}
                  </option>
                ))}
              </select>
              <input
                type="month"
                value={salForm.salaryMonth}
                onChange={(e) => setSalForm({ ...salForm, salaryMonth: e.target.value })}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <input
                type="number"
                placeholder="Basic Salary (₹)"
                value={salForm.basicSalary}
                onChange={(e) => setSalForm({ ...salForm, basicSalary: e.target.value })}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <input
                type="number"
                placeholder="Overtime Pay (₹)"
                value={salForm.overtimeAmount}
                onChange={(e) =>
                  setSalForm({ ...salForm, overtimeAmount: e.target.value })
                }
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <input
                type="number"
                placeholder="Allowances (₹)"
                value={salForm.allowances}
                onChange={(e) => setSalForm({ ...salForm, allowances: e.target.value })}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <input
                type="number"
                placeholder="Advance Adjusted (₹)"
                value={salForm.advanceAdjusted}
                onChange={(e) =>
                  setSalForm({ ...salForm, advanceAdjusted: e.target.value })
                }
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-700 flex justify-between">
              <span>Computed Net Salary Payable:</span>
              <strong className="font-mono text-sm">
                ₹{estNet.toLocaleString("en-IN")}
              </strong>
            </div>
            <input
              type="number"
              placeholder={`Paid Amount (blank = full ₹${estNet})`}
              value={salForm.paidAmount}
              onChange={(e) => setSalForm({ ...salForm, paidAmount: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setModal(null)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm"
              >
                Cancel
              </button>
              <button
                disabled={salMut.isPending}
                onClick={() => salMut.mutate()}
                className="rounded-lg bg-amber-600 px-4 py-2 text-sm font-medium text-white hover:bg-amber-700"
              >
                Post & Pay Salary
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function CrusherSalaryPage() {
  return (
    <CrusherShell title="Salary & Advances">
      {(user) => (
        <SalaryContent
          canCreate={hasCrusherPermission(user.permissions, "hr", "create")}
        />
      )}
    </CrusherShell>
  );
}
