"use client";

import React, { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Check,
  Download,
  Pencil,
  Plus,
  Search,
  Trash2,
  UserCheck,
  Wallet,
  X,
} from "lucide-react";
import {
  CrusherShell,
  hasCrusherPermission,
  isCrusherOwner,
} from "@/components/crusher/CrusherShell";
import { apiFetch } from "@/lib/api";
import { invalidateCrusherGroups } from "@/lib/crusher-invalidate";
import { buildDailyExpensesSettlementPdfBlob } from "@/lib/pdfExport";

interface SpenderBalance {
  personName: string;
  employeeId: string | null;
  isOwner: boolean;
  entriesCount: number;
  totalSpent: string;
  accountPayTotal: string;
  cashPayTotal: string;
  cashGivenByOwner: string;
  cashReturnedToOwner: string;
  netBalance: string;
  signedNetBalance: string;
  status: "OWNER" | "TO_RECEIVE_FROM_OWNER" | "OWES_TO_OWNER" | "SETTLED";
}

interface SettlementRow {
  id: string;
  personName: string;
  employeeId: string | null;
  direction: "GIVEN_BY_OWNER" | "RETURNED_TO_OWNER";
  amount: string;
  settlementDate: string;
  paymentMethod: string;
  remarks: string | null;
}

interface ExpenseRow {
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
  sourceModule: string | null;
  metadata: Record<string, unknown> | null;
}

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
  totalExpenditure?: string;
  totalOwedToEmployees?: string;
  totalOwedByEmployees?: string;
  spenderBalances?: SpenderBalance[];
  settlements?: SettlementRow[];
  employees?: Array<{
    id: string;
    employeeCode: string;
    fullName: string;
    roleTitle: string;
  }>;
  expenses: ExpenseRow[];
}

function ExpensesContent({
  canCreate,
  canManage,
  isOwner,
}: {
  canCreate: boolean;
  canManage: boolean;
  isOwner: boolean;
}) {
  const qc = useQueryClient();
  const [modal, setModal] = useState<null | "expense" | "settlement">(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [monthFilter, setMonthFilter] = useState("");
  const [personFilter, setPersonFilter] = useState("ALL");
  const [search, setSearch] = useState("");

  const emptyExpenseForm = () => ({
    expenseDate: new Date().toISOString().slice(0, 10),
    categoryCode: "DAILY_SITE_EXPENSE",
    description: "",
    billNo: "",
    quantity: "",
    rate: "",
    amount: "",
    paidByType: "OWNER" as "OWNER" | "EMPLOYEE",
    paidByEmployeeId: "",
    paidByName: "Owner (JB)",
    payMode: "Cash Pay",
    costBucket: "DIRECT_PRODUCTION",
    remarks: "",
  });

  const [form, setForm] = useState(emptyExpenseForm);

  const [settleForm, setSettleForm] = useState({
    personName: "",
    employeeId: "",
    direction: "GIVEN_BY_OWNER" as "GIVEN_BY_OWNER" | "RETURNED_TO_OWNER",
    amount: "",
    settlementDate: new Date().toISOString().slice(0, 10),
    paymentMethod: "CASH",
    remarks: "",
  });

  const expQ = useQuery({
    queryKey: ["crusher-expenses"],
    queryFn: () =>
      apiFetch<ExpensesOverviewResponse>("/api/v1/crusher/finance/expenses"),
  });

  const allCategories = useMemo(() => {
    const builtins = (expQ.data?.builtinCategories ?? []).filter(
      (c) => c.code !== "FUEL_CHARGES"
    );
    const hasDaily = builtins.some((c) => c.code === "DAILY_SITE_EXPENSE");
    const list = hasDaily
      ? builtins
      : [
          {
            code: "DAILY_SITE_EXPENSE",
            name: "Daily Site Expense",
            defaultCostBucket: "DIRECT_PRODUCTION",
          },
          ...builtins,
        ];
    return [...list, ...(expQ.data?.customCategories ?? [])];
  }, [expQ.data?.builtinCategories, expQ.data?.customCategories]);

  const spenderSuggestions = useMemo(() => {
    const names = new Set<string>(["Owner (JB)"]);
    for (const emp of expQ.data?.employees ?? []) {
      if (emp.fullName) names.add(emp.fullName);
    }
    for (const sb of expQ.data?.spenderBalances ?? []) {
      if (sb.personName) names.add(sb.personName);
    }
    return Array.from(names);
  }, [expQ.data?.employees, expQ.data?.spenderBalances]);

  const handleQtyOrRateChange = (nextQty: string, nextRate: string) => {
    const q = Number(nextQty);
    const r = Number(nextRate);
    const autoAmt =
      nextQty !== "" &&
      nextRate !== "" &&
      Number.isFinite(q) &&
      Number.isFinite(r) &&
      q > 0 &&
      r > 0
        ? (q * r).toFixed(2)
        : form.amount;
    setForm((prev) => ({
      ...prev,
      quantity: nextQty,
      rate: nextRate,
      amount: autoAmt,
    }));
  };

  const saveExpenseMut = useMutation({
    mutationFn: () => {
      if (!form.description.trim()) {
        throw new Error("Please enter expense description.");
      }
      if (!(Number(form.amount) > 0)) {
        throw new Error("Please enter a valid positive amount.");
      }
      const cleanPaidBy =
        form.paidByType === "OWNER"
          ? form.paidByName.trim() || "Owner (JB)"
          : form.paidByName.trim() || "Staff";

      const metadata: Record<string, unknown> = {
        billNo: form.billNo.trim() || null,
        quantity: form.quantity.trim() || null,
        rate: form.rate.trim() || null,
        paidByType: form.paidByType,
        paidByEmployeeId: form.paidByEmployeeId || null,
        paidByName: cleanPaidBy,
        payMode: form.payMode,
        remarks: form.remarks.trim() || null,
      };

      const mappedMethod = /account|bank/i.test(form.payMode)
        ? "BANK_TRANSFER"
        : /upi/i.test(form.payMode)
          ? "UPI"
          : "CASH";

      if (editingId) {
        return apiFetch(`/api/v1/crusher/finance/expenses/${editingId}`, {
          method: "PATCH",
          body: JSON.stringify({
            categoryCode: form.categoryCode,
            description: form.description.trim(),
            amount: String(form.amount),
            paymentMethod: mappedMethod,
            expenseDate: form.expenseDate,
            costBucket: form.costBucket,
            metadata,
          }),
        });
      }

      return apiFetch("/api/v1/crusher/finance/expenses", {
        method: "POST",
        body: JSON.stringify({
          categoryCode: form.categoryCode,
          categoryName:
            allCategories.find((c) => c.code === form.categoryCode)?.name ??
            "Daily Site Expense",
          description: form.description.trim(),
          amount: String(form.amount),
          taxAmount: "0",
          paymentMethod: mappedMethod,
          expenseDate: form.expenseDate,
          costBucket: form.costBucket,
          metadata,
        }),
      });
    },
    onSuccess: () => {
      setModal(null);
      setEditingId(null);
      setErrorMsg(null);
      setForm(emptyExpenseForm());
      invalidateCrusherGroups(qc, ["expenses", "dashboard"]);
    },
    onError: (e: Error) => setErrorMsg(e.message),
  });

  const deleteExpenseMut = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/api/v1/crusher/finance/expenses/${id}`, {
        method: "DELETE",
      }),
    onSuccess: () => {
      setErrorMsg(null);
      invalidateCrusherGroups(qc, ["expenses", "dashboard"]);
    },
    onError: (e: Error) => setErrorMsg(e.message),
  });

  const saveSettlementMut = useMutation({
    mutationFn: () => {
      if (!settleForm.personName.trim()) {
        throw new Error("Please choose or enter employee / person name.");
      }
      if (!(Number(settleForm.amount) > 0)) {
        throw new Error("Please enter a positive amount.");
      }
      return apiFetch("/api/v1/crusher/finance/expense-settlements", {
        method: "POST",
        body: JSON.stringify({
          personName: settleForm.personName.trim(),
          employeeId: settleForm.employeeId || undefined,
          direction: settleForm.direction,
          amount: String(settleForm.amount),
          settlementDate: settleForm.settlementDate,
          paymentMethod: settleForm.paymentMethod,
          remarks: settleForm.remarks.trim() || undefined,
        }),
      });
    },
    onSuccess: () => {
      setModal(null);
      setErrorMsg(null);
      setSettleForm({
        personName: "",
        employeeId: "",
        direction: "GIVEN_BY_OWNER",
        amount: "",
        settlementDate: new Date().toISOString().slice(0, 10),
        paymentMethod: "CASH",
        remarks: "",
      });
      invalidateCrusherGroups(qc, ["expenses", "dashboard"]);
    },
    onError: (e: Error) => setErrorMsg(e.message),
  });

  const deleteSettlementMut = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/api/v1/crusher/finance/expense-settlements/${id}`, {
        method: "DELETE",
      }),
    onSuccess: () => {
      setErrorMsg(null);
      invalidateCrusherGroups(qc, ["expenses", "dashboard"]);
    },
    onError: (e: Error) => setErrorMsg(e.message),
  });

  const decideMut = useMutation({
    mutationFn: ({
      id,
      decision,
    }: {
      id: string;
      decision: "APPROVED" | "REJECTED";
    }) =>
      apiFetch(`/api/v1/crusher/finance/expenses/${id}/decide`, {
        method: "POST",
        body: JSON.stringify({ decision }),
      }),
    onSuccess: () => {
      invalidateCrusherGroups(qc, ["expenses", "dashboard"]);
    },
    onError: (e: Error) => setErrorMsg(e.message),
  });

  const filteredExpenses = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (expQ.data?.expenses ?? []).filter((e) => {
      if (monthFilter && !e.expenseDate.slice(0, 7).startsWith(monthFilter)) {
        return false;
      }
      const meta = (e.metadata ?? {}) as Record<string, unknown>;
      const paidByName = String(
        meta.paidByName ||
          (meta.paidByType === "EMPLOYEE" ? "Staff" : "Owner (JB)")
      );
      if (
        personFilter !== "ALL" &&
        paidByName.toLowerCase() !== personFilter.toLowerCase()
      ) {
        return false;
      }
      if (q) {
        const hay = [
          e.description,
          e.category,
          e.expenseNumber || "",
          paidByName,
          String(meta.billNo || ""),
          String(meta.payMode || e.paymentMethod || ""),
          String(meta.remarks || ""),
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [expQ.data?.expenses, monthFilter, personFilter, search]);

  const filteredTotalRs = useMemo(
    () => filteredExpenses.reduce((s, e) => s + Number(e.amount || 0), 0),
    [filteredExpenses]
  );

  const openEditExpense = (e: ExpenseRow) => {
    const meta = (e.metadata ?? {}) as Record<string, unknown>;
    const pType =
      String(meta.paidByType || "OWNER").toUpperCase() === "EMPLOYEE"
        ? "EMPLOYEE"
        : "OWNER";
    setEditingId(e.id);
    setForm({
      expenseDate: e.expenseDate.slice(0, 10),
      categoryCode: e.categoryCode || "DAILY_SITE_EXPENSE",
      description: e.description,
      billNo: String(meta.billNo || ""),
      quantity: String(meta.quantity || ""),
      rate: String(meta.rate || ""),
      amount: String(Number(e.amount)),
      paidByType: pType,
      paidByEmployeeId: String(meta.paidByEmployeeId || ""),
      paidByName: String(
        meta.paidByName || (pType === "OWNER" ? "Owner (JB)" : "Staff")
      ),
      payMode: String(meta.payMode || e.paymentMethod || "Cash Pay"),
      costBucket: e.costBucket || "DIRECT_PRODUCTION",
      remarks: String(meta.remarks || ""),
    });
    setModal("expense");
  };

  const exportCsv = () => {
    const header = [
      "Sl No",
      "Date",
      "Description",
      "Bill No",
      "Qty",
      "Rate",
      "Amount",
      "Paid By",
      "Pay Mode",
      "Remarks",
    ];
    const rows = filteredExpenses.map((e, idx) => {
      const meta = (e.metadata ?? {}) as Record<string, unknown>;
      return [
        idx + 1,
        e.expenseDate.slice(0, 10),
        e.description,
        meta.billNo ?? "",
        meta.quantity ?? "",
        meta.rate ?? "",
        Number(e.amount).toFixed(2),
        meta.paidByName ?? "Owner (JB)",
        meta.payMode ?? e.paymentMethod ?? "",
        meta.remarks ?? "",
      ]
        .map((v) => `"${String(v).replace(/"/g, '""')}"`)
        .join(",");
    });
    const csv = [header.join(","), ...rows].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `JB_Daily_Expenses_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const exportSettlementPdf = () => {
    const filterParts: string[] = [];
    if (monthFilter) filterParts.push(`Month: ${monthFilter}`);
    if (personFilter !== "ALL") filterParts.push(`Person: ${personFilter}`);
    if (search.trim()) filterParts.push(`Search: "${search.trim()}"`);
    const filterLabel =
      filterParts.length > 0 ? filterParts.join(" | ") : "All Recorded Dates & Accounts";

    const blob = buildDailyExpensesSettlementPdfBlob({
      firmName: "JB STONE CRUSHER",
      filterLabel,
      generatedAt: new Date().toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      }),
      summary: {
        totalExpenditureRs: expQ.data?.totalExpenditure ?? "0",
        totalOwedToEmployeesRs: expQ.data?.totalOwedToEmployees ?? "0",
        totalOwedByEmployeesRs: expQ.data?.totalOwedByEmployees ?? "0",
        filteredRowsCount: filteredExpenses.length,
        filteredTotalRs: filteredTotalRs.toFixed(2),
      },
      spenders: (expQ.data?.spenderBalances ?? []).map((s) => ({
        personName: s.personName,
        isOwner: s.isOwner,
        entriesCount: s.entriesCount,
        accountPayTotal: s.accountPayTotal,
        cashPayTotal: s.cashPayTotal,
        totalSpent: s.totalSpent,
        cashGivenByOwner: s.cashGivenByOwner,
        cashReturnedToOwner: s.cashReturnedToOwner,
        netBalance: s.netBalance,
        status: s.status,
      })),
      settlements: (expQ.data?.settlements ?? []).filter(
        (st) =>
          (personFilter === "ALL" ||
            st.personName.toLowerCase() === personFilter.toLowerCase()) &&
          (!monthFilter || st.settlementDate.startsWith(monthFilter))
      ),
      expenses: filteredExpenses.map((e, idx) => {
        const meta = (e.metadata ?? {}) as Record<string, unknown>;
        return {
          slNo: idx + 1,
          expenseDate: e.expenseDate.slice(0, 10),
          description: e.description,
          billNo: String(meta.billNo ?? ""),
          quantity: String(meta.quantity ?? ""),
          rate: String(meta.rate ?? ""),
          amount: Number(e.amount).toFixed(2),
          paidByName: String(meta.paidByName ?? "Owner (JB)"),
          payMode: String(meta.payMode ?? e.paymentMethod ?? ""),
          remarks: String(meta.remarks ?? ""),
        };
      }),
    });

    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `JB_Internal_Settlement_${monthFilter || new Date().toISOString().slice(0, 10)}.pdf`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const spenders = expQ.data?.spenderBalances ?? [];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Daily Expenses &amp; Staff Expense Settlement
          </h1>
          <p className="text-sm text-slate-500">
            Record daily site spending by Owner or any Employee (Account Pay /
            Cash Pay), and instantly see who owes money or has to receive money
            from the Owner.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={exportSettlementPdf}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#09435B] bg-white px-3.5 py-2 text-xs font-bold text-[#09435B] hover:bg-sky-50"
          >
            <Download className="h-4 w-4 text-[#0F7097]" />
            Internal Settlement (PDF)
          </button>
          <button
            type="button"
            onClick={exportCsv}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Download className="h-4 w-4" />
            Export Excel/CSV
          </button>
          {canCreate && (
            <>
              <button
                type="button"
                onClick={() => {
                  setSettleForm({
                    personName: "",
                    employeeId: "",
                    direction: "GIVEN_BY_OWNER",
                    amount: "",
                    settlementDate: new Date().toISOString().slice(0, 10),
                    paymentMethod: "CASH",
                    remarks: "",
                  });
                  setModal("settlement");
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border-2 border-[#0F7097] bg-white px-4 py-2 text-xs font-bold text-[#09435B] hover:bg-sky-50"
              >
                <Wallet className="h-4 w-4 text-[#0F7097]" />
                Give Advance / Settle Employee
              </button>
              <button
                type="button"
                onClick={() => {
                  setEditingId(null);
                  setForm(emptyExpenseForm());
                  setModal("expense");
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#09435B] px-4 py-2 text-xs font-bold text-[#F58E26] shadow-xs hover:bg-[#0F7097] hover:text-white"
              >
                <Plus className="h-4 w-4" />
                + Add Daily Expense
              </button>
            </>
          )}
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {errorMsg}
        </div>
      )}

      {/* Overall Summary Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-2xl border border-[#136586] bg-[#09435B] p-4 text-white shadow-xs">
          <p className="text-xs font-bold uppercase tracking-wider text-sky-100/80">
            Total Expenditure
          </p>
          <p className="mt-1 text-2xl font-extrabold text-[#F58E26] tabular-nums">
            ₹
            {Number(expQ.data?.totalExpenditure ?? 0).toLocaleString("en-IN", {
              maximumFractionDigits: 2,
            })}
          </p>
          <p className="mt-0.5 text-[11px] text-sky-100/75">
            {expQ.data?.expenses.length ?? 0} total expense rows
          </p>
        </div>

        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 shadow-xs">
          <p className="text-xs font-bold uppercase tracking-wider text-emerald-800">
            Employees to Receive from Owner
          </p>
          <p className="mt-1 text-2xl font-extrabold text-emerald-700 tabular-nums">
            ₹
            {Number(expQ.data?.totalOwedToEmployees ?? 0).toLocaleString(
              "en-IN",
              { maximumFractionDigits: 2 }
            )}
          </p>
          <p className="mt-0.5 text-[11px] text-emerald-700/80">
            Spent out-of-pocket by staff above cash advances
          </p>
        </div>

        <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4 shadow-xs">
          <p className="text-xs font-bold uppercase tracking-wider text-amber-800">
            Employees Owe Back to Owner
          </p>
          <p className="mt-1 text-2xl font-extrabold text-amber-700 tabular-nums">
            ₹
            {Number(expQ.data?.totalOwedByEmployees ?? 0).toLocaleString(
              "en-IN",
              { maximumFractionDigits: 2 }
            )}
          </p>
          <p className="mt-0.5 text-[11px] text-amber-800/80">
            Unspent owner advance cash still with staff
          </p>
        </div>
      </div>

      {/* Person-wise Balance Summary (Who Owes / Who Has to Receive from Owner) */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <UserCheck className="h-4 w-4 text-[#0F7097]" />
            <h2 className="text-sm font-bold text-slate-900">
              Person-wise Summary &amp; Owner Balance ({spenders.length})
            </h2>
          </div>
          <span className="text-xs text-slate-500">
            Click a person to filter their expense sheet below
          </span>
        </div>

        {spenders.length === 0 ? (
          <p className="text-xs text-slate-500">
            No daily expenses recorded yet. Click &ldquo;+ Add Daily Expense&rdquo;
            to start tracking.
          </p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {spenders.map((s) => (
              <div
                key={s.personName}
                onClick={() =>
                  setPersonFilter((prev) =>
                    prev === s.personName ? "ALL" : s.personName
                  )
                }
                className={`cursor-pointer rounded-xl border p-4 transition ${
                  personFilter === s.personName
                    ? "border-[#0F7097] bg-sky-50/70 ring-1 ring-[#0F7097]"
                    : "border-slate-200 bg-slate-50/50 hover:border-slate-300"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-bold text-slate-900">
                      {s.personName}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {s.entriesCount} bill(s) · Account: ₹
                      {Number(s.accountPayTotal).toLocaleString("en-IN")} · Cash: ₹
                      {Number(s.cashPayTotal).toLocaleString("en-IN")}
                    </p>
                  </div>
                  {s.status === "TO_RECEIVE_FROM_OWNER" && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[10px] font-bold text-emerald-800">
                      <ArrowDownLeft className="h-3 w-3" />
                      Receive ₹{Number(s.netBalance).toLocaleString("en-IN")}
                    </span>
                  )}
                  {s.status === "OWES_TO_OWNER" && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2.5 py-0.5 text-[10px] font-bold text-rose-800">
                      <ArrowUpRight className="h-3 w-3" />
                      Owes Owner ₹{Number(s.netBalance).toLocaleString("en-IN")}
                    </span>
                  )}
                  {s.status === "SETTLED" && (
                    <span className="rounded-full bg-slate-200 px-2.5 py-0.5 text-[10px] font-bold text-slate-700">
                      Settled ₹0
                    </span>
                  )}
                  {s.status === "OWNER" && (
                    <span className="rounded-full bg-[#09435B] px-2.5 py-0.5 text-[10px] font-bold text-[#F58E26]">
                      Owner Account
                    </span>
                  )}
                </div>

                <div className="mt-3 flex items-center justify-between border-t border-slate-200/80 pt-2.5 text-xs">
                  <div>
                    <span className="text-slate-500">Total Spent: </span>
                    <strong className="font-mono text-slate-900">
                      ₹{Number(s.totalSpent).toLocaleString("en-IN")}
                    </strong>
                    {!s.isOwner && (
                      <span className="block text-[10px] text-slate-500">
                        Advance/Given: ₹
                        {Number(s.cashGivenByOwner).toLocaleString("en-IN")}
                      </span>
                    )}
                  </div>
                  {!s.isOwner && canCreate && (
                    <button
                      type="button"
                      onClick={(ev) => {
                        ev.stopPropagation();
                        setSettleForm({
                          personName: s.personName,
                          employeeId: s.employeeId || "",
                          direction:
                            s.status === "OWES_TO_OWNER"
                              ? "RETURNED_TO_OWNER"
                              : "GIVEN_BY_OWNER",
                          amount:
                            Number(s.netBalance) > 0 ? String(s.netBalance) : "",
                          settlementDate: new Date().toISOString().slice(0, 10),
                          paymentMethod: "CASH",
                          remarks:
                            s.status === "TO_RECEIVE_FROM_OWNER"
                              ? "Reimbursed employee out-of-pocket expenses"
                              : s.status === "OWES_TO_OWNER"
                                ? "Cash balance returned to Owner"
                                : "",
                        });
                        setModal("settlement");
                      }}
                      className="rounded-lg bg-[#0F7097] px-2.5 py-1 text-[11px] font-bold text-white hover:bg-[#09435B]"
                    >
                      Settle
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Filters + Daily Expense Sheet (Excel Style) */}
      <div className="rounded-2xl border border-slate-200 bg-white shadow-xs overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50/70 px-4 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search description, bill #, person..."
                className="rounded-lg border border-slate-300 bg-white pl-8 pr-3 py-1.5 text-xs"
              />
            </div>
            <input
              type="month"
              value={monthFilter}
              onChange={(e) => setMonthFilter(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            />
            <select
              value={personFilter}
              onChange={(e) => setPersonFilter(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium"
            >
              <option value="ALL">All Spenders</option>
              {spenderSuggestions.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
            {(monthFilter || personFilter !== "ALL" || search) && (
              <button
                type="button"
                onClick={() => {
                  setMonthFilter("");
                  setPersonFilter("ALL");
                  setSearch("");
                }}
                className="text-xs font-semibold text-[#0F7097] hover:underline"
              >
                Clear
              </button>
            )}
          </div>
          <div className="text-xs font-bold text-slate-800">
            Showing {filteredExpenses.length} row(s) · Total:{" "}
            <span className="font-mono text-[#B8590B]">
              ₹{filteredTotalRs.toLocaleString("en-IN", { maximumFractionDigits: 2 })}
            </span>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-xs">
            <thead className="bg-[#09435B] text-[11px] font-bold uppercase text-white">
              <tr>
                <th className="px-3 py-2.5 text-left">Sl No</th>
                <th className="px-3 py-2.5 text-left">Date</th>
                <th className="px-3 py-2.5 text-left">Description</th>
                <th className="px-3 py-2.5 text-left">Bill No</th>
                <th className="px-3 py-2.5 text-right">Qty</th>
                <th className="px-3 py-2.5 text-right">Rate</th>
                <th className="px-3 py-2.5 text-right">Amount (₹)</th>
                <th className="px-3 py-2.5 text-left">Paid By &amp; Mode</th>
                <th className="px-3 py-2.5 text-left">Remark</th>
                {(canManage || isOwner) && (
                  <th className="px-3 py-2.5 text-right">Action</th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredExpenses.map((e, idx) => {
                const meta = (e.metadata ?? {}) as Record<string, unknown>;
                const paidByName = String(
                  meta.paidByName ||
                    (meta.paidByType === "EMPLOYEE" ? "Staff" : "Owner (JB)")
                );
                const payMode = String(
                  meta.payMode || e.paymentMethod || "Cash Pay"
                );
                return (
                  <tr key={e.id} className="hover:bg-slate-50">
                    <td className="px-3 py-2 font-mono text-slate-500">
                      {idx + 1}
                    </td>
                    <td className="px-3 py-2 font-mono whitespace-nowrap text-slate-700">
                      {e.expenseDate.slice(0, 10)}
                    </td>
                    <td className="px-3 py-2">
                      <div className="font-semibold text-slate-900">
                        {e.description}
                      </div>
                      <div className="text-[10px] text-slate-400">
                        {e.category}
                      </div>
                    </td>
                    <td className="px-3 py-2 font-mono text-slate-600">
                      {meta.billNo ? String(meta.billNo) : "—"}
                    </td>
                    <td className="px-3 py-2 text-right font-mono text-slate-600">
                      {meta.quantity ? String(meta.quantity) : "—"}
                    </td>
                    <td className="px-3 py-2 text-right font-mono text-slate-600">
                      {meta.rate ? `₹${String(meta.rate)}` : "—"}
                    </td>
                    <td className="px-3 py-2 text-right font-mono font-bold text-slate-900">
                      ₹{Number(e.amount).toLocaleString("en-IN")}
                    </td>
                    <td className="px-3 py-2">
                      <span className="font-semibold text-[#09435B]">
                        {paidByName}
                      </span>
                      <span className="ml-1.5 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                        {payMode}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-slate-600">
                      {meta.remarks ? String(meta.remarks) : "—"}
                    </td>
                    {(canManage || isOwner) && (
                      <td className="px-3 py-2 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          {canManage && e.approvalStatus === "PENDING_APPROVAL" && (
                            <>
                              <button
                                onClick={() =>
                                  decideMut.mutate({ id: e.id, decision: "APPROVED" })
                                }
                                title="Approve"
                                className="rounded bg-emerald-600 p-1 text-white hover:bg-emerald-700"
                              >
                                <Check className="h-3.5 w-3.5" />
                              </button>
                              <button
                                onClick={() =>
                                  decideMut.mutate({ id: e.id, decision: "REJECTED" })
                                }
                                title="Reject"
                                className="rounded bg-red-600 p-1 text-white hover:bg-red-700"
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            </>
                          )}
                          {isOwner && (
                            <>
                              <button
                                type="button"
                                onClick={() => openEditExpense(e)}
                                title="Edit Expense (Owner)"
                                className="rounded border border-slate-200 p-1 text-slate-700 hover:bg-slate-100"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  if (
                                    window.confirm(
                                      `Delete expense "${e.description}" (₹${Number(
                                        e.amount
                                      ).toLocaleString("en-IN")})?`
                                    )
                                  ) {
                                    deleteExpenseMut.mutate(e.id);
                                  }
                                }}
                                title="Delete Expense (Owner)"
                                className="rounded border border-rose-200 bg-rose-50 p-1 text-rose-700 hover:bg-rose-100"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                );
              })}
              {filteredExpenses.length === 0 && (
                <tr>
                  <td
                    colSpan={10}
                    className="px-4 py-8 text-center text-slate-400"
                  >
                    No daily expense rows match this filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Advance / Settlement History */}
      {(expQ.data?.settlements ?? []).length > 0 && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-3">
          <h3 className="text-sm font-bold text-slate-900">
            Employee Advances &amp; Settlements History (
            {expQ.data?.settlements?.length ?? 0})
          </h3>
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-xs">
              <thead className="bg-slate-50 text-[11px] font-semibold uppercase text-slate-600">
                <tr>
                  <th className="px-3 py-2 text-left">Date</th>
                  <th className="px-3 py-2 text-left">Employee / Person</th>
                  <th className="px-3 py-2 text-left">Type</th>
                  <th className="px-3 py-2 text-left">Method</th>
                  <th className="px-3 py-2 text-right">Amount (₹)</th>
                  <th className="px-3 py-2 text-left">Remarks</th>
                  {isOwner && <th className="px-3 py-2 text-right">Action</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(expQ.data?.settlements ?? []).map((st) => (
                  <tr key={st.id} className="hover:bg-slate-50">
                    <td className="px-3 py-2 font-mono">{st.settlementDate}</td>
                    <td className="px-3 py-2 font-semibold text-slate-900">
                      {st.personName}
                    </td>
                    <td className="px-3 py-2">
                      {st.direction === "RETURNED_TO_OWNER" ? (
                        <span className="rounded-full bg-sky-100 px-2 py-0.5 text-[10px] font-bold text-sky-800">
                          Returned to Owner
                        </span>
                      ) : (
                        <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                          Given / Reimbursed by Owner
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-slate-600">{st.paymentMethod}</td>
                    <td className="px-3 py-2 text-right font-mono font-bold text-slate-900">
                      ₹{Number(st.amount).toLocaleString("en-IN")}
                    </td>
                    <td className="px-3 py-2 text-slate-500">
                      {st.remarks || "—"}
                    </td>
                    {isOwner && (
                      <td className="px-3 py-2 text-right">
                        <button
                          type="button"
                          onClick={() => {
                            if (window.confirm("Delete this settlement entry?")) {
                              deleteSettlementMut.mutate(st.id);
                            }
                          }}
                          className="rounded border border-rose-200 bg-rose-50 p-1 text-rose-700 hover:bg-rose-100"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Modal: Add / Edit Daily Expense */}
      {modal === "expense" && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 overflow-y-auto">
          <div className="w-full max-w-2xl rounded-2xl bg-white p-6 shadow-xl space-y-4 my-8">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-lg font-bold text-slate-900">
                {editingId ? "Edit Daily Expense (Owner)" : "Add Daily Expense"}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setModal(null);
                  setEditingId(null);
                }}
              >
                <X className="h-5 w-5 text-slate-400" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Date *
                </label>
                <input
                  type="date"
                  value={form.expenseDate}
                  onChange={(e) =>
                    setForm({ ...form, expenseDate: e.target.value })
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Description (Item / Work / Expense) *
                </label>
                <input
                  type="text"
                  placeholder="e.g. Welding Machine Repair, Driver party khorsha, DG Mobil, Oxigen..."
                  value={form.description}
                  onChange={(e) =>
                    setForm({ ...form, description: e.target.value })
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Bill No (optional)
                </label>
                <input
                  type="text"
                  placeholder="Bill / Ref #"
                  value={form.billNo}
                  onChange={(e) => setForm({ ...form, billNo: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Qty (optional)
                </label>
                <input
                  type="text"
                  placeholder="e.g. 2 or 5 Ltr"
                  value={form.quantity}
                  onChange={(e) =>
                    handleQtyOrRateChange(e.target.value, form.rate)
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Rate (optional)
                </label>
                <input
                  type="number"
                  step="any"
                  placeholder="₹/unit"
                  value={form.rate}
                  onChange={(e) =>
                    handleQtyOrRateChange(form.quantity, e.target.value)
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Total Amount (₹) *
                </label>
                <input
                  type="number"
                  step="0.01"
                  required
                  placeholder="e.g. 1500"
                  value={form.amount}
                  onChange={(e) => setForm({ ...form, amount: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-bold text-[#09435B]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Paid From Whose Money? *
                </label>
                <select
                  value={form.paidByType}
                  onChange={(e) => {
                    const nextType = e.target.value as "OWNER" | "EMPLOYEE";
                    setForm({
                      ...form,
                      paidByType: nextType,
                      paidByName:
                        nextType === "OWNER"
                          ? "Owner (JB)"
                          : expQ.data?.employees?.[0]?.fullName || "",
                      paidByEmployeeId:
                        nextType === "OWNER"
                          ? ""
                          : expQ.data?.employees?.[0]?.id || "",
                    });
                  }}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold"
                >
                  <option value="OWNER">Owner Money (JB)</option>
                  <option value="EMPLOYEE">Employee Own Money (Due to Staff)</option>
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  {form.paidByType === "OWNER"
                    ? "Owner / Account Name"
                    : "Employee / Person Name *"}
                </label>
                <input
                  type="text"
                  list="crusher-spender-suggestions"
                  placeholder={
                    form.paidByType === "OWNER"
                      ? "Owner (JB)"
                      : "e.g. Rohit, Bajarangi"
                  }
                  value={form.paidByName}
                  onChange={(e) => {
                    const val = e.target.value;
                    const emp = (expQ.data?.employees ?? []).find(
                      (em) =>
                        em.fullName.toLowerCase() === val.trim().toLowerCase()
                    );
                    setForm({
                      ...form,
                      paidByName: val,
                      paidByEmployeeId: emp?.id || "",
                    });
                  }}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold"
                />
                <datalist id="crusher-spender-suggestions">
                  {spenderSuggestions.map((n) => (
                    <option key={n} value={n} />
                  ))}
                </datalist>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Pay Mode
                </label>
                <select
                  value={form.payMode}
                  onChange={(e) => setForm({ ...form, payMode: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold"
                >
                  <option value="Cash Pay">Cash Pay</option>
                  <option value="Account Pay">Account Pay</option>
                  <option value="UPI">UPI</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Category
                </label>
                <select
                  value={form.categoryCode}
                  onChange={(e) => {
                    const cat = allCategories.find(
                      (c) => c.code === e.target.value
                    );
                    setForm({
                      ...form,
                      categoryCode: e.target.value,
                      costBucket: cat?.defaultCostBucket ?? form.costBucket,
                    });
                  }}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                >
                  {allCategories.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Remarks
                </label>
                <input
                  type="text"
                  placeholder="Optional remark"
                  value={form.remarks}
                  onChange={(e) => setForm({ ...form, remarks: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setModal(null);
                  setEditingId(null);
                }}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={saveExpenseMut.isPending}
                onClick={() => saveExpenseMut.mutate()}
                className="rounded-lg bg-[#09435B] px-5 py-2 text-xs font-bold text-[#F58E26] hover:bg-[#0F7097] hover:text-white"
              >
                {saveExpenseMut.isPending
                  ? "Saving..."
                  : editingId
                    ? "Save Changes"
                    : "Save Daily Expense"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Record Advance / Employee Settlement */}
      {modal === "settlement" && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900">
                Give Advance / Settle Employee
              </h3>
              <button type="button" onClick={() => setModal(null)}>
                <X className="h-5 w-5 text-slate-400" />
              </button>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Employee / Person Name *
              </label>
              <input
                type="text"
                list="crusher-spender-suggestions"
                placeholder="e.g. Rohit, Bajarangi"
                value={settleForm.personName}
                onChange={(e) => {
                  const val = e.target.value;
                  const emp = (expQ.data?.employees ?? []).find(
                    (em) =>
                      em.fullName.toLowerCase() === val.trim().toLowerCase()
                  );
                  setSettleForm({
                    ...settleForm,
                    personName: val,
                    employeeId: emp?.id || "",
                  });
                }}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Entry Type
              </label>
              <select
                value={settleForm.direction}
                onChange={(e) =>
                  setSettleForm({
                    ...settleForm,
                    direction: e.target.value as
                      | "GIVEN_BY_OWNER"
                      | "RETURNED_TO_OWNER",
                  })
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold"
              >
                <option value="GIVEN_BY_OWNER">
                  Owner Paid / Gave Cash Advance to Employee
                </option>
                <option value="RETURNED_TO_OWNER">
                  Employee Returned Balance Cash to Owner
                </option>
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Amount (₹) *
                </label>
                <input
                  type="number"
                  step="0.01"
                  value={settleForm.amount}
                  onChange={(e) =>
                    setSettleForm({ ...settleForm, amount: e.target.value })
                  }
                  placeholder="e.g. 5000"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-bold"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Date *
                </label>
                <input
                  type="date"
                  value={settleForm.settlementDate}
                  onChange={(e) =>
                    setSettleForm({
                      ...settleForm,
                      settlementDate: e.target.value,
                    })
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Method
                </label>
                <select
                  value={settleForm.paymentMethod}
                  onChange={(e) =>
                    setSettleForm({
                      ...settleForm,
                      paymentMethod: e.target.value,
                    })
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                >
                  <option value="CASH">Cash</option>
                  <option value="UPI">UPI</option>
                  <option value="BANK_TRANSFER">Bank / Account Pay</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Remarks
                </label>
                <input
                  type="text"
                  placeholder="Optional note"
                  value={settleForm.remarks}
                  onChange={(e) =>
                    setSettleForm({ ...settleForm, remarks: e.target.value })
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setModal(null)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={saveSettlementMut.isPending}
                onClick={() => saveSettlementMut.mutate()}
                className="rounded-lg bg-[#0F7097] px-5 py-2 text-xs font-bold text-white hover:bg-[#09435B]"
              >
                {saveSettlementMut.isPending ? "Saving..." : "Save Settlement"}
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
    <CrusherShell title="Daily Expenses & Staff Settlement">
      {(user) => (
        <ExpensesContent
          canCreate={hasCrusherPermission(user.permissions, "expenses", "create")}
          canManage={hasCrusherPermission(user.permissions, "expenses", "manage")}
          isOwner={isCrusherOwner(user)}
        />
      )}
    </CrusherShell>
  );
}
