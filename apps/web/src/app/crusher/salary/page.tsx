"use client";

import React, { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Clock, Plus, RefreshCw, Wallet } from "lucide-react";
import {
  CrusherShell,
  hasCrusherPermission,
} from "@/components/crusher/CrusherShell";
import { apiFetch } from "@/lib/api";

interface HrSalaryData {
  summary: {
    activeEmployees: number;
    openAdvancesRs: string;
    outstandingSalaryRs: string;
  };
  employees: Array<{
    id: string;
    employeeCode: string;
    fullName: string;
    roleTitle: string;
    salaryType: string;
    salaryRate: string;
  }>;
  attendance: Array<{
    id: string;
    employeeId: string;
    workDate: string;
    status: string;
  }>;
  advances: Array<{
    id: string;
    employeeId: string;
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
    employeeId: string;
    salaryMonth: string;
    daysPresent: string;
    basicSalary: string;
    advanceAdjusted: string;
    netSalary: string;
    paidAmount: string;
    paymentStatus: string;
    paymentMethod: string | null;
    employee: { employeeCode: string; fullName: string; roleTitle: string };
  }>;
}

function SalaryContent({ canCreate }: { canCreate: boolean }) {
  const qc = useQueryClient();
  const [selectedMonth, setSelectedMonth] = useState(() =>
    new Date().toISOString().slice(0, 7)
  );
  const [paymentMethod, setPaymentMethod] = useState<
    "CASH" | "UPI" | "BANK_TRANSFER"
  >("CASH");
  const [amountOverrides, setAmountOverrides] = useState<Record<string, string>>(
    {}
  );
  const [deductAdvMap, setDeductAdvMap] = useState<Record<string, boolean>>({});
  const [partPayTarget, setPartPayTarget] = useState<{
    employeeId: string;
    salaryId?: string;
    maxPayable: number;
    amount: string;
  } | null>(null);
  const [showAdvModal, setShowAdvModal] = useState(false);
  const [showAdvancesList, setShowAdvancesList] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [advForm, setAdvForm] = useState({
    employeeId: "",
    advanceDate: new Date().toISOString().slice(0, 10),
    amount: "",
    paymentMethod: "CASH",
    reason: "",
  });

  const hrQ = useQuery({
    queryKey: ["crusher-hr"],
    queryFn: () => apiFetch<HrSalaryData>("/api/v1/crusher/admin/hr"),
  });

  const employees = hrQ.data?.employees ?? [];

  const monthStatsByEmployee = useMemo(() => {
    const map = new Map<
      string,
      { present: number; late: number; absent: number; halfDay: number; effectiveDays: number }
    >();
    for (const a of hrQ.data?.attendance ?? []) {
      if (a.workDate.slice(0, 7) !== selectedMonth) continue;
      const cur = map.get(a.employeeId) ?? {
        present: 0,
        late: 0,
        absent: 0,
        halfDay: 0,
        effectiveDays: 0,
      };
      if (a.status === "PRESENT" || a.status === "OVERTIME") {
        cur.present += 1;
        cur.effectiveDays += 1;
      } else if (a.status === "LATE") {
        cur.late += 1;
        cur.effectiveDays += 1;
      } else if (a.status === "HALF_DAY") {
        cur.halfDay += 1;
        cur.effectiveDays += 0.5;
      } else if (a.status === "ABSENT") {
        cur.absent += 1;
      }
      map.set(a.employeeId, cur);
    }
    return map;
  }, [hrQ.data?.attendance, selectedMonth]);

  const openAdvanceByEmployee = useMemo(() => {
    const map = new Map<string, number>();
    for (const adv of hrQ.data?.advances ?? []) {
      if (adv.status === "RECOVERED") continue;
      const rem = Number(adv.amount) - Number(adv.recoveredAmount);
      if (rem > 0) {
        map.set(adv.employeeId, (map.get(adv.employeeId) ?? 0) + rem);
      }
    }
    return map;
  }, [hrQ.data?.advances]);

  const salaryByEmployeeForMonth = useMemo(() => {
    const map = new Map<string, HrSalaryData["salaries"][number]>();
    for (const s of hrQ.data?.salaries ?? []) {
      if (s.salaryMonth === selectedMonth) {
        map.set(s.employeeId, s);
      }
    }
    return map;
  }, [hrQ.data?.salaries, selectedMonth]);

  const getSuggestedBasic = (emp: HrSalaryData["employees"][number]) => {
    const rate = Number(emp.salaryRate || 0);
    if (emp.salaryType === "DAILY") {
      const days = monthStatsByEmployee.get(emp.id)?.effectiveDays ?? 0;
      return Math.round(rate * days);
    }
    return Math.round(rate);
  };

  const recordSalaryMut = useMutation({
    mutationFn: ({
      employeeId,
      daysPresent,
      basicSalary,
      advanceAdjusted,
      paidAmount,
    }: {
      employeeId: string;
      daysPresent: number;
      basicSalary: string;
      advanceAdjusted?: string;
      paidAmount: string;
    }) =>
      apiFetch("/api/v1/crusher/admin/salary", {
        method: "POST",
        body: JSON.stringify({
          employeeId,
          salaryMonth: selectedMonth,
          daysPresent: String(daysPresent),
          basicSalary,
          advanceAdjusted: advanceAdjusted || "0",
          paidAmount,
          paymentMethod,
          paymentDate: new Date().toISOString().slice(0, 10),
        }),
      }),
    onSuccess: () => {
      setPartPayTarget(null);
      setErrorMsg(null);
      qc.invalidateQueries({ queryKey: ["crusher-hr"] });
      qc.invalidateQueries({ queryKey: ["crusher-expenses"] });
    },
    onError: (e: Error) => setErrorMsg(e.message),
  });

  const payExistingMut = useMutation({
    mutationFn: ({
      salaryId,
      paidAmount,
    }: {
      salaryId: string;
      paidAmount?: string;
    }) =>
      apiFetch(`/api/v1/crusher/admin/salary/${salaryId}/pay`, {
        method: "POST",
        body: JSON.stringify({
          ...(paidAmount ? { paidAmount } : {}),
          paymentMethod,
          paymentDate: new Date().toISOString().slice(0, 10),
        }),
      }),
    onSuccess: () => {
      setPartPayTarget(null);
      setErrorMsg(null);
      qc.invalidateQueries({ queryKey: ["crusher-hr"] });
      qc.invalidateQueries({ queryKey: ["crusher-expenses"] });
    },
    onError: (e: Error) => setErrorMsg(e.message),
  });

  const advMut = useMutation({
    mutationFn: () => {
      if (!advForm.employeeId) throw new Error("Select an employee.");
      if (!(Number(advForm.amount) > 0)) throw new Error("Enter positive advance amount.");
      return apiFetch("/api/v1/crusher/admin/advances", {
        method: "POST",
        body: JSON.stringify(advForm),
      });
    },
    onSuccess: () => {
      setShowAdvModal(false);
      setErrorMsg(null);
      setAdvForm({
        employeeId: "",
        advanceDate: new Date().toISOString().slice(0, 10),
        amount: "",
        paymentMethod: "CASH",
        reason: "",
      });
      qc.invalidateQueries({ queryKey: ["crusher-hr"] });
    },
    onError: (e: Error) => setErrorMsg(e.message),
  });

  const monthSummary = useMemo(() => {
    let totalPaid = 0;
    let totalPending = 0;
    for (const emp of employees) {
      const rec = salaryByEmployeeForMonth.get(emp.id);
      if (rec) {
        totalPaid += Number(rec.paidAmount);
        totalPending += Math.max(0, Number(rec.netSalary) - Number(rec.paidAmount));
      } else {
        const est = Number(
          amountOverrides[emp.id] ?? getSuggestedBasic(emp)
        );
        if (est > 0) totalPending += est;
      }
    }
    return { totalPaid, totalPending };
  }, [employees, salaryByEmployeeForMonth, amountOverrides, monthStatsByEmployee]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Salary &amp; Advances
          </h1>
          <p className="text-sm text-slate-500">
            Auto-calculated from employee rate &amp; ticked attendance — mark Paid, Part Pay, or Pending in one tap.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canCreate && (
            <button
              type="button"
              onClick={() => setShowAdvModal(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              <Plus className="h-4 w-4 text-amber-600" />
              Give Advance
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowAdvancesList((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            <Wallet className="h-4 w-4" />
            {showAdvancesList
              ? "Hide Advances"
              : `Advances (${(hrQ.data?.advances ?? []).length})`}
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
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">
            Paid ({selectedMonth})
          </p>
          <p className="mt-1 text-2xl font-bold text-emerald-700">
            ₹{monthSummary.totalPaid.toLocaleString("en-IN")}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">
            Pending / Balance ({selectedMonth})
          </p>
          <p className="mt-1 text-2xl font-bold text-red-600">
            ₹{monthSummary.totalPending.toLocaleString("en-IN")}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Open Advances</p>
          <p className="mt-1 text-2xl font-bold text-amber-700">
            ₹{Number(hrQ.data?.summary?.openAdvancesRs ?? 0).toLocaleString("en-IN")}
          </p>
        </div>
      </div>

      {/* 1-Tap Monthly Salary Checklist */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50/70 px-4 py-3">
          <div className="flex flex-wrap items-center gap-3">
            <label className="text-xs font-semibold uppercase text-slate-600">
              Month:
            </label>
            <input
              type="month"
              value={selectedMonth}
              onChange={(e) => {
                setSelectedMonth(e.target.value);
                setAmountOverrides({});
                setPartPayTarget(null);
              }}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium"
            />
          </div>

          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold uppercase text-slate-500">
              Pay Mode:
            </span>
            <select
              value={paymentMethod}
              onChange={(e) =>
                setPaymentMethod(
                  e.target.value as "CASH" | "UPI" | "BANK_TRANSFER"
                )
              }
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium"
            >
              <option value="CASH">Cash</option>
              <option value="UPI">UPI</option>
              <option value="BANK_TRANSFER">Bank Transfer</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Employee</th>
                <th className="px-4 py-3">Attendance ({selectedMonth})</th>
                <th className="px-4 py-3">Payable Amount (₹)</th>
                <th className="px-4 py-3 text-right">Status / Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {employees.length === 0 ? (
                <tr>
                  <td
                    colSpan={4}
                    className="px-4 py-8 text-center text-slate-400"
                  >
                    No employees found. Add employees under Employees &amp; Daily Attendance first.
                  </td>
                </tr>
              ) : (
                employees.map((emp) => {
                  const stats = monthStatsByEmployee.get(emp.id) ?? {
                    present: 0,
                    late: 0,
                    absent: 0,
                    halfDay: 0,
                    effectiveDays: 0,
                  };
                  const existingRec = salaryByEmployeeForMonth.get(emp.id);
                  const openAdv = openAdvanceByEmployee.get(emp.id) ?? 0;
                  const suggested = getSuggestedBasic(emp);
                  const draftAmt = amountOverrides[emp.id] ?? String(suggested);
                  const grossNum = Number(draftAmt || 0);
                  const deductEnabled = Boolean(deductAdvMap[emp.id]) && openAdv > 0 && !existingRec;
                  const advToDeduct = deductEnabled
                    ? Math.min(openAdv, Math.max(0, grossNum))
                    : 0;
                  const netPayableNum = Math.max(0, grossNum - advToDeduct);

                  const isBusy =
                    recordSalaryMut.isPending || payExistingMut.isPending;

                  const showPartInput =
                    partPayTarget?.employeeId === emp.id;

                  return (
                    <tr key={emp.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-900">
                          {emp.fullName}
                        </div>
                        <div className="text-xs text-slate-500">
                          {emp.roleTitle} ·{" "}
                          {emp.salaryType === "DAILY" ? "Daily" : "Monthly"} ₹
                          {Number(emp.salaryRate).toLocaleString("en-IN")}
                        </div>
                        {openAdv > 0 && (
                          <div className="mt-0.5 space-y-1">
                            <div className="text-[11px] font-medium text-amber-700">
                              Open Advance: ₹{openAdv.toLocaleString("en-IN")}
                            </div>
                            {!existingRec && (
                              <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-700 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={Boolean(deductAdvMap[emp.id])}
                                  onChange={(e) =>
                                    setDeductAdvMap((prev) => ({
                                      ...prev,
                                      [emp.id]: e.target.checked,
                                    }))
                                  }
                                  className="rounded border-slate-300 text-amber-600"
                                />
                                Deduct advance (₹
                                {Math.min(
                                  openAdv,
                                  Math.max(0, grossNum)
                                ).toLocaleString("en-IN")}
                                )
                              </label>
                            )}
                          </div>
                        )}
                      </td>

                      <td className="px-4 py-3 text-xs text-slate-600">
                        <span className="font-semibold text-emerald-700">
                          {stats.present}P
                        </span>{" "}
                        ·{" "}
                        <span className="font-semibold text-amber-600">
                          {stats.late}L
                        </span>{" "}
                        ·{" "}
                        <span className="font-semibold text-red-600">
                          {stats.absent}A
                        </span>
                        {stats.halfDay > 0 ? ` · ${stats.halfDay}H` : ""}
                      </td>

                      <td className="px-4 py-3">
                        {existingRec ? (
                          <div>
                            <div className="font-mono font-bold text-slate-900">
                              ₹
                              {Number(existingRec.netSalary).toLocaleString(
                                "en-IN"
                              )}
                            </div>
                            {existingRec.paymentStatus !== "PAID" && (
                              <div className="text-[11px] text-slate-500">
                                Paid: ₹
                                {Number(existingRec.paidAmount).toLocaleString(
                                  "en-IN"
                                )}{" "}
                                · Due: ₹
                                {(
                                  Number(existingRec.netSalary) -
                                  Number(existingRec.paidAmount)
                                ).toLocaleString("en-IN")}
                              </div>
                            )}
                          </div>
                        ) : (
                          <div className="space-y-1">
                            <input
                              type="number"
                              min="0"
                              step="any"
                              value={draftAmt}
                              onChange={(e) =>
                                setAmountOverrides({
                                  ...amountOverrides,
                                  [emp.id]: e.target.value,
                                })
                              }
                              placeholder="Enter salary ₹"
                              className="w-32 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-sm font-semibold"
                            />
                            {advToDeduct > 0 && (
                              <div className="text-[11px] font-medium text-emerald-700">
                                Net after adv: ₹
                                {netPayableNum.toLocaleString("en-IN")}
                              </div>
                            )}
                          </div>
                        )}
                      </td>

                      <td className="px-4 py-3 text-right">
                        {existingRec?.paymentStatus === "PAID" ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-3 py-1 text-xs font-semibold text-emerald-700">
                            <Check className="h-3.5 w-3.5" />
                            PAID ({existingRec.paymentMethod || "Cash"})
                          </span>
                        ) : (
                          <div className="flex flex-col items-end gap-1.5">
                            <div className="flex flex-wrap items-center justify-end gap-1.5">
                              {existingRec && (
                                <span
                                  className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                                    existingRec.paymentStatus === "PARTIAL"
                                      ? "bg-amber-100 text-amber-800"
                                      : "bg-red-100 text-red-700"
                                  }`}
                                >
                                  {existingRec.paymentStatus}
                                </span>
                              )}

                              {canCreate && (
                                <>
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => {
                                      if (existingRec) {
                                        payExistingMut.mutate({
                                          salaryId: existingRec.id,
                                        });
                                      } else {
                                        recordSalaryMut.mutate({
                                          employeeId: emp.id,
                                          daysPresent: stats.effectiveDays,
                                          basicSalary: String(Math.max(0, grossNum)),
                                          advanceAdjusted: String(advToDeduct),
                                          paidAmount: String(netPayableNum),
                                        });
                                      }
                                    }}
                                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                                  >
                                    <Check className="h-3.5 w-3.5" />
                                    Paid
                                  </button>

                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => {
                                      const maxPay = existingRec
                                        ? Number(existingRec.netSalary) -
                                          Number(existingRec.paidAmount)
                                        : netPayableNum;
                                      setPartPayTarget({
                                        employeeId: emp.id,
                                        salaryId: existingRec?.id,
                                        maxPayable: maxPay,
                                        amount: "",
                                      });
                                    }}
                                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                                  >
                                    Part Pay
                                  </button>

                                  {!existingRec && (
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() =>
                                        recordSalaryMut.mutate({
                                          employeeId: emp.id,
                                          daysPresent: stats.effectiveDays,
                                          basicSalary: String(Math.max(0, grossNum)),
                                          advanceAdjusted: String(advToDeduct),
                                          paidAmount: "0",
                                        })
                                      }
                                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100"
                                    >
                                      <Clock className="h-3 w-3" />
                                      Pending
                                    </button>
                                  )}
                                </>
                              )}
                            </div>

                            {showPartInput && partPayTarget && (
                              <div className="flex items-center gap-1.5 pt-1">
                                <input
                                  type="number"
                                  min="1"
                                  step="any"
                                  placeholder={`Max ₹${partPayTarget.maxPayable}`}
                                  value={partPayTarget.amount}
                                  onChange={(e) =>
                                    setPartPayTarget({
                                      ...partPayTarget,
                                      amount: e.target.value,
                                    })
                                  }
                                  className="w-28 rounded border border-amber-400 px-2 py-1 text-xs"
                                />
                                <button
                                  type="button"
                                  disabled={
                                    isBusy || !(Number(partPayTarget.amount) > 0)
                                  }
                                  onClick={() => {
                                    if (partPayTarget.salaryId) {
                                      payExistingMut.mutate({
                                        salaryId: partPayTarget.salaryId,
                                        paidAmount: partPayTarget.amount,
                                      });
                                    } else {
                                      recordSalaryMut.mutate({
                                        employeeId: emp.id,
                                        daysPresent: stats.effectiveDays,
                                        basicSalary: String(Math.max(0, grossNum)),
                                        advanceAdjusted: String(advToDeduct),
                                        paidAmount: partPayTarget.amount,
                                      });
                                    }
                                  }}
                                  className="rounded bg-amber-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
                                >
                                  Pay
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setPartPayTarget(null)}
                                  className="rounded border border-slate-200 px-2 py-1 text-xs text-slate-500"
                                >
                                  ✕
                                </button>
                              </div>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Advances History (Toggleable) */}
      {showAdvancesList && (
        <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
          <div className="border-b border-slate-200 px-4 py-3">
            <h2 className="text-sm font-semibold text-slate-800">
              Employee Advances Ledger
            </h2>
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
                  <td className="px-4 py-2.5 text-xs">
                    {a.advanceDate.slice(0, 10)}
                  </td>
                  <td className="px-4 py-2.5 font-medium">
                    {a.employee.fullName}
                  </td>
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
                  <td className="px-4 py-2.5 text-xs text-slate-500">
                    {a.reason || "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Simple Issue Advance Modal */}
      {showAdvModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl space-y-4">
            <h3 className="text-lg font-bold text-slate-900">
              Give Employee Advance
            </h3>
            <div className="space-y-3">
              <select
                value={advForm.employeeId}
                onChange={(e) =>
                  setAdvForm({ ...advForm, employeeId: e.target.value })
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="">Select employee...</option>
                {employees.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.fullName} ({e.roleTitle})
                  </option>
                ))}
              </select>
              <div className="grid grid-cols-2 gap-3">
                <input
                  type="date"
                  value={advForm.advanceDate}
                  onChange={(e) =>
                    setAdvForm({ ...advForm, advanceDate: e.target.value })
                  }
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <input
                  type="number"
                  placeholder="Amount (₹)"
                  value={advForm.amount}
                  onChange={(e) =>
                    setAdvForm({ ...advForm, amount: e.target.value })
                  }
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <input
                type="text"
                placeholder="Reason (optional)"
                value={advForm.reason}
                onChange={(e) =>
                  setAdvForm({ ...advForm, reason: e.target.value })
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAdvModal(false)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={advMut.isPending}
                onClick={() => advMut.mutate()}
                className="rounded-lg bg-amber-600 px-4 py-2 text-sm font-medium text-white hover:bg-amber-700 disabled:opacity-50"
              >
                {advMut.isPending ? "Saving..." : "Save Advance"}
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
