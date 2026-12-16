"use client";

import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Plus, RefreshCw, Tag, X } from "lucide-react";
import {
  CrusherShell,
  hasCrusherPermission,
} from "@/components/crusher/CrusherShell";
import { apiFetch } from "@/lib/api";

interface ExpensesOverviewResponse {
  builtinCategories: Array<{
    code: string;
    name: string;
    defaultCostBucket: string;
  }>;
  customCategories: Array<{
    id: string;
    code: string;
    name: string;
    defaultCostBucket: string;
  }>;
  bucketTotals: {
    DIRECT_PRODUCTION: string;
    TRANSPORTATION: string;
    INVENTORY_ACQUISITION: string;
    OVERHEAD: string;
  };
  expenses: Array<{
    id: string;
    expenseNumber: string | null;
    categoryCode: string | null;
    category: string;
    description: string;
    amount: string;
    expenseDate: string;
    costBucket: string;
    paymentMethod: string | null;
    approvalStatus: string;
    isRecurring: boolean;
    sourceModule: string | null;
    metadata: Record<string, unknown> | null;
  }>;
}

function ExpensesContent({
  canCreate,
  canManage,
}: {
  canCreate: boolean;
  canManage: boolean;
}) {
  const qc = useQueryClient();
  const [modal, setModal] = useState<null | "expense" | "category">(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [form, setForm] = useState({
    categoryCode: "ELECTRICITY_BILL",
    description: "",
    amount: "",
    taxAmount: "0",
    paymentMethod: "BANK_TRANSFER",
    expenseDate: new Date().toISOString().slice(0, 10),
    costBucket: "DIRECT_PRODUCTION",
    isRecurring: false,
    recurrenceFreq: "MONTHLY",
    requireApproval: false,
    // Dynamic category fields stored into metadata:
    meterNumber: "",
    previousReading: "",
    currentReading: "",
    vehicleRegNo: "",
    rentalType: "MONTHLY",
    employeesFed: "",
    phoneNumber: "",
    landownerName: "",
    royaltyChallanNo: "",
    documentRef: "",
  });

  const [catForm, setCatForm] = useState({
    code: "",
    name: "",
    defaultCostBucket: "OVERHEAD",
  });

  const expQ = useQuery({
    queryKey: ["crusher-expenses"],
    queryFn: () =>
      apiFetch<ExpensesOverviewResponse>("/api/v1/crusher/finance/expenses"),
  });

  const recordMut = useMutation({
    mutationFn: () => {
      const metadata: Record<string, unknown> = {};
      if (form.categoryCode === "ELECTRICITY_BILL") {
        metadata.meterNumber = form.meterNumber;
        if (form.previousReading !== "")
          metadata.previousReading = Number(form.previousReading);
        if (form.currentReading !== "")
          metadata.currentReading = Number(form.currentReading);
      } else if (form.categoryCode === "VEHICLE_RENT") {
        metadata.vehicleRegNo = form.vehicleRegNo;
        metadata.rentalType = form.rentalType;
      } else if (form.categoryCode === "STAFF_FOOD") {
        metadata.employeesFed = Number(form.employeesFed || 0);
      } else if (form.categoryCode === "PHONE_EXPENSE") {
        metadata.phoneNumber = form.phoneNumber;
      } else if (form.categoryCode === "LAND_LEASE") {
        metadata.landownerName = form.landownerName;
      } else if (form.categoryCode === "ROYALTY_MINING") {
        metadata.royaltyChallanNo = form.royaltyChallanNo;
      } else if (form.categoryCode === "RENEWAL_CHARGES") {
        metadata.documentRef = form.documentRef;
      }

      return apiFetch("/api/v1/crusher/finance/expenses", {
        method: "POST",
        body: JSON.stringify({
          categoryCode: form.categoryCode,
          description: form.description,
          amount: form.amount,
          taxAmount: form.taxAmount,
          paymentMethod: form.paymentMethod,
          expenseDate: form.expenseDate,
          costBucket: form.costBucket,
          isRecurring: form.isRecurring,
          recurrenceFreq: form.isRecurring ? form.recurrenceFreq : undefined,
          requireApproval: form.requireApproval,
          metadata,
        }),
      });
    },
    onSuccess: () => {
      setModal(null);
      setErrorMsg(null);
      qc.invalidateQueries({ queryKey: ["crusher-expenses"] });
      qc.invalidateQueries({ queryKey: ["crusher-profitability"] });
    },
    onError: (e: Error) => setErrorMsg(e.message),
  });

  const catMut = useMutation({
    mutationFn: () =>
      apiFetch("/api/v1/crusher/finance/expense-categories", {
        method: "POST",
        body: JSON.stringify(catForm),
      }),
    onSuccess: () => {
      setModal(null);
      setCatForm({ code: "", name: "", defaultCostBucket: "OVERHEAD" });
      qc.invalidateQueries({ queryKey: ["crusher-expenses"] });
    },
    onError: (e: Error) => setErrorMsg(e.message),
  });

  const decideMut = useMutation({
    mutationFn: ({ id, decision }: { id: string; decision: "APPROVED" | "REJECTED" }) =>
      apiFetch(`/api/v1/crusher/finance/expenses/${id}/decide`, {
        method: "POST",
        body: JSON.stringify({ decision }),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["crusher-expenses"] });
    },
    onError: (e: Error) => setErrorMsg(e.message),
  });

  const allCategories = [
    ...(expQ.data?.builtinCategories ?? []).filter((c) => c.code !== "FUEL_CHARGES"),
    ...(expQ.data?.customCategories ?? []),
  ];
  const bt = expQ.data?.bucketTotals;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Overhead & Operating Expenses
          </h1>
          <p className="text-sm text-slate-500">
            Dynamic category forms covering Electricity, Staff Food, Vehicle Rent, Land Lease, Phone, Royalty, Accessories & Custom Categories (Fuel stays in Fuel Management to prevent double-counting).
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canManage && (
            <button
              onClick={() => setModal("category")}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              <Tag className="h-4 w-4" />
              Custom Category
            </button>
          )}
          {canCreate && (
            <button
              onClick={() => setModal("expense")}
              className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-amber-700"
            >
              <Plus className="h-4 w-4" />
              Record Expense
            </button>
          )}
          <button
            onClick={() => expQ.refetch()}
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
          <p className="text-xs font-medium text-slate-500">Direct Production Cost</p>
          <p className="mt-1 text-2xl font-bold text-slate-900">
            ₹{Number(bt?.DIRECT_PRODUCTION ?? 0).toLocaleString("en-IN")}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Transportation & Repairs</p>
          <p className="mt-1 text-2xl font-bold text-slate-900">
            ₹{Number(bt?.TRANSPORTATION ?? 0).toLocaleString("en-IN")}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Acquisition / Royalty</p>
          <p className="mt-1 text-2xl font-bold text-slate-900">
            ₹{Number(bt?.INVENTORY_ACQUISITION ?? 0).toLocaleString("en-IN")}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">General Overheads</p>
          <p className="mt-1 text-2xl font-bold text-amber-700">
            ₹{Number(bt?.OVERHEAD ?? 0).toLocaleString("en-IN")}
          </p>
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">Ref # / Date</th>
              <th className="px-4 py-3">Category & Bucket</th>
              <th className="px-4 py-3">Description & Details</th>
              <th className="px-4 py-3 text-right">Amount</th>
              <th className="px-4 py-3">Approval</th>
              {canManage && <th className="px-4 py-3 text-right">Action</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {(expQ.data?.expenses ?? []).map((e) => (
              <tr key={e.id} className="hover:bg-slate-50">
                <td className="px-4 py-3">
                  <div className="font-medium text-slate-900">
                    {e.expenseNumber || "EXP"}
                  </div>
                  <div className="text-xs text-slate-500">{e.expenseDate.slice(0, 10)}</div>
                </td>
                <td className="px-4 py-3">
                  <div className="font-medium text-slate-900">{e.category}</div>
                  <div className="text-xs text-slate-500">
                    {e.costBucket} {e.sourceModule ? `· Linked (${e.sourceModule})` : ""}
                  </div>
                </td>
                <td className="px-4 py-3 text-xs text-slate-700 max-w-md">
                  <div>{e.description}</div>
                  {e.metadata && Object.keys(e.metadata).length > 0 && (
                    <div className="text-[11px] text-slate-500 mt-0.5 font-mono">
                      {JSON.stringify(e.metadata)}
                    </div>
                  )}
                </td>
                <td className="px-4 py-3 text-right font-mono font-semibold">
                  ₹{Number(e.amount).toLocaleString("en-IN")}
                </td>
                <td className="px-4 py-3">
                  <span
                    className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${
                      e.approvalStatus === "APPROVED"
                        ? "bg-emerald-100 text-emerald-700"
                        : e.approvalStatus === "REJECTED"
                        ? "bg-red-100 text-red-700"
                        : "bg-amber-100 text-amber-800"
                    }`}
                  >
                    {e.approvalStatus}
                  </span>
                </td>
                {canManage && (
                  <td className="px-4 py-3 text-right">
                    {e.approvalStatus === "PENDING_APPROVAL" && (
                      <div className="inline-flex gap-1.5">
                        <button
                          onClick={() =>
                            decideMut.mutate({ id: e.id, decision: "APPROVED" })
                          }
                          className="rounded bg-emerald-600 p-1.5 text-white hover:bg-emerald-700"
                        >
                          <Check className="h-3.5 w-3.5" />
                        </button>
                        <button
                          onClick={() =>
                            decideMut.mutate({ id: e.id, decision: "REJECTED" })
                          }
                          className="rounded border border-red-200 p-1.5 text-red-700 hover:bg-red-50"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Record Expense Modal with Conditional Category Fields */}
      {modal === "expense" && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 overflow-y-auto">
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl space-y-4 my-8">
            <h3 className="text-lg font-bold text-slate-900">Record Crusher Expense</h3>
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600">Category</label>
                  <select
                    value={form.categoryCode}
                    onChange={(e) => {
                      const found = allCategories.find((c) => c.code === e.target.value);
                      setForm({
                        ...form,
                        categoryCode: e.target.value,
                        costBucket: found?.defaultCostBucket || "OVERHEAD",
                      });
                    }}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    {allCategories.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600">Cost Bucket</label>
                  <select
                    value={form.costBucket}
                    onChange={(e) => setForm({ ...form, costBucket: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    <option value="DIRECT_PRODUCTION">Direct Production</option>
                    <option value="TRANSPORTATION">Transportation</option>
                    <option value="INVENTORY_ACQUISITION">Acquisition / Royalty</option>
                    <option value="OVERHEAD">General Overhead</option>
                  </select>
                </div>
              </div>

              {form.categoryCode === "ELECTRICITY_BILL" && (
                <div className="grid grid-cols-3 gap-2 rounded-lg bg-slate-50 p-3">
                  <input
                    type="text"
                    placeholder="Meter #"
                    value={form.meterNumber}
                    onChange={(e) => setForm({ ...form, meterNumber: e.target.value })}
                    className="rounded border border-slate-300 bg-white px-2 py-1.5 text-xs"
                  />
                  <input
                    type="number"
                    placeholder="Prev Reading"
                    value={form.previousReading}
                    onChange={(e) =>
                      setForm({ ...form, previousReading: e.target.value })
                    }
                    className="rounded border border-slate-300 bg-white px-2 py-1.5 text-xs"
                  />
                  <input
                    type="number"
                    placeholder="Curr Reading"
                    value={form.currentReading}
                    onChange={(e) =>
                      setForm({ ...form, currentReading: e.target.value })
                    }
                    className="rounded border border-slate-300 bg-white px-2 py-1.5 text-xs"
                  />
                </div>
              )}

              {form.categoryCode === "VEHICLE_RENT" && (
                <div className="grid grid-cols-2 gap-2 rounded-lg bg-slate-50 p-3">
                  <input
                    type="text"
                    placeholder="Vehicle Reg No."
                    value={form.vehicleRegNo}
                    onChange={(e) => setForm({ ...form, vehicleRegNo: e.target.value })}
                    className="rounded border border-slate-300 bg-white px-2 py-1.5 text-xs"
                  />
                  <select
                    value={form.rentalType}
                    onChange={(e) => setForm({ ...form, rentalType: e.target.value })}
                    className="rounded border border-slate-300 bg-white px-2 py-1.5 text-xs"
                  >
                    <option value="PER_TRIP">Per Trip</option>
                    <option value="DAILY">Daily</option>
                    <option value="MONTHLY">Monthly</option>
                  </select>
                </div>
              )}

              {form.categoryCode === "STAFF_FOOD" && (
                <input
                  type="number"
                  placeholder="Number of employees fed"
                  value={form.employeesFed}
                  onChange={(e) => setForm({ ...form, employeesFed: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              )}

              {form.categoryCode === "LAND_LEASE" && (
                <input
                  type="text"
                  placeholder="Landowner / Agreement Reference"
                  value={form.landownerName}
                  onChange={(e) => setForm({ ...form, landownerName: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              )}

              <input
                type="text"
                placeholder="Description"
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />

              <div className="grid grid-cols-3 gap-2">
                <input
                  type="number"
                  step="0.01"
                  placeholder="Amount (₹)"
                  value={form.amount}
                  onChange={(e) => setForm({ ...form, amount: e.target.value })}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <input
                  type="date"
                  value={form.expenseDate}
                  onChange={(e) => setForm({ ...form, expenseDate: e.target.value })}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <select
                  value={form.paymentMethod}
                  onChange={(e) => setForm({ ...form, paymentMethod: e.target.value })}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="BANK_TRANSFER">Bank Transfer</option>
                  <option value="CASH">Cash</option>
                  <option value="UPI">UPI</option>
                </select>
              </div>
              <div className="flex items-center gap-4 text-xs text-slate-600">
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={form.isRecurring}
                    onChange={(e) => setForm({ ...form, isRecurring: e.target.checked })}
                  />
                  Recurring Expense
                </label>
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={form.requireApproval}
                    onChange={(e) =>
                      setForm({ ...form, requireApproval: e.target.checked })
                    }
                  />
                  Route For Approval
                </label>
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
                disabled={recordMut.isPending}
                onClick={() => recordMut.mutate()}
                className="rounded-lg bg-amber-600 px-4 py-2 text-sm font-medium text-white hover:bg-amber-700"
              >
                Save Expense
              </button>
            </div>
          </div>
        </div>
      )}

      {modal === "category" && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl space-y-4">
            <h3 className="text-lg font-bold text-slate-900">Add Custom Expense Category</h3>
            <div className="space-y-3">
              <input
                type="text"
                placeholder="Category Code (e.g. SECURITY_SERVICE)"
                value={catForm.code}
                onChange={(e) => setCatForm({ ...catForm, code: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <input
                type="text"
                placeholder="Display Name"
                value={catForm.name}
                onChange={(e) => setCatForm({ ...catForm, name: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <select
                value={catForm.defaultCostBucket}
                onChange={(e) =>
                  setCatForm({ ...catForm, defaultCostBucket: e.target.value })
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="OVERHEAD">General Overhead</option>
                <option value="DIRECT_PRODUCTION">Direct Production</option>
                <option value="TRANSPORTATION">Transportation</option>
              </select>
            </div>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setModal(null)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm"
              >
                Cancel
              </button>
              <button
                disabled={catMut.isPending}
                onClick={() => catMut.mutate()}
                className="rounded-lg bg-amber-600 px-4 py-2 text-sm font-medium text-white hover:bg-amber-700"
              >
                Create Category
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function CrusherExpensesPage() {
  return (
    <CrusherShell title="Overhead Expenses">
      {(user) => (
        <ExpensesContent
          canCreate={hasCrusherPermission(user.permissions, "expenses", "create")}
          canManage={hasCrusherPermission(user.permissions, "expenses", "manage")}
        />
      )}
    </CrusherShell>
  );
}
