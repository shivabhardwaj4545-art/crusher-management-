"use client";

import React, { Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BookOpen, Pencil, Plus, RefreshCw, RotateCcw, Trash2, X } from "lucide-react";
import {
  CrusherShell,
  hasCrusherPermission,
  isCrusherOwner,
} from "@/components/crusher/CrusherShell";
import { apiFetch } from "@/lib/api";
import { invalidateCrusherGroups } from "@/lib/crusher-invalidate";

interface PaymentsOverviewData {
  summary: {
    todayCollectionsRs: string;
    totalCollectionsRs: string;
    cashCollectionsRs: string;
    bankUpiCollectionsRs: string;
    unallocatedAdvanceRs: string;
  };
  payments: Array<{
    id: string;
    paymentNumber: string;
    paymentDate: string;
    amountReceived: string;
    unallocatedAdvance: string;
    paymentMethod: string;
    accountName: string | null;
    transactionRef: string | null;
    status: string;
    customer: { id: string; code: string; name: string };
    allocations: Array<{
      id: string;
      allocatedAmount: string;
      invoice: { invoiceNumber: string; totalAmount: string };
    }>;
  }>;
  openInvoices: Array<{
    id: string;
    invoiceNumber: string;
    customerId: string | null;
    totalAmount: string;
    paidAmount: string;
    customer: { id: string; name: string } | null;
  }>;
}

interface PartyOption {
  id: string;
  code: string;
  name: string;
}

function PaymentsContent({
  canCreate,
  canManage,
  isOwner,
}: {
  canCreate: boolean;
  canManage: boolean;
  isOwner: boolean;
}) {
  const qc = useQueryClient();
  const searchParams = useSearchParams();
  const initialCustomerId = searchParams.get("customerId") || "";
  const [showModal, setShowModal] = useState(Boolean(initialCustomerId) && canCreate);
  const [reverseId, setReverseId] = useState<string | null>(null);
  const [reverseReason, setReverseReason] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [editPay, setEditPay] = useState<null | {
    id: string;
    paymentDate: string;
    amountReceived: string;
    paymentMethod: "CASH" | "UPI" | "BANK_TRANSFER" | "CHEQUE";
    transactionRef: string;
    remarks: string;
  }>(null);

  const [form, setForm] = useState({
    customerId: initialCustomerId,
    paymentDate: new Date().toISOString().slice(0, 10),
    amountReceived: "",
    paymentMethod: "UPI",
    accountName: "",
    transactionRef: "",
    receivingEmployee: "",
    remarks: "",
  });
  const [allocMap, setAllocMap] = useState<Record<string, string>>({});

  useEffect(() => {
    if (initialCustomerId) {
      setForm((prev) => ({ ...prev, customerId: initialCustomerId }));
      if (canCreate) setShowModal(true);
    }
  }, [initialCustomerId, canCreate]);

  const payQ = useQuery({
    queryKey: ["crusher-payments"],
    queryFn: () =>
      apiFetch<PaymentsOverviewData>("/api/v1/crusher/finance/payments"),
  });
  const partyQ = useQuery({
    queryKey: ["parties-customers"],
    queryFn: () => apiFetch<PartyOption[]>("/api/v1/parties?type=CUSTOMER"),
  });

  const customerOpenInvoices = useMemo(
    () =>
      (payQ.data?.openInvoices ?? []).filter(
        (i) => i.customerId === form.customerId
      ),
    [payQ.data?.openInvoices, form.customerId]
  );

  const collectMut = useMutation({
    mutationFn: () => {
      const allocations = Object.entries(allocMap)
        .filter(([, amt]) => Number(amt) > 0)
        .map(([invoiceId, amount]) => ({ invoiceId, amount }));
      return apiFetch("/api/v1/crusher/finance/payments", {
        method: "POST",
        body: JSON.stringify({ ...form, allocations }),
      });
    },
    onSuccess: () => {
      setShowModal(false);
      setAllocMap({});
      setErrorMsg(null);
      invalidateCrusherGroups(qc, [
        "payments",
        "sales",
        "ledger",
        "parties",
        "dashboard",
      ]);
    },
    onError: (e: Error) => setErrorMsg(e.message),
  });

  const reverseMut = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      apiFetch(`/api/v1/crusher/finance/payments/${id}/reverse`, {
        method: "POST",
        body: JSON.stringify({ reason }),
      }),
    onSuccess: () => {
      setReverseId(null);
      setReverseReason("");
      setErrorMsg(null);
      invalidateCrusherGroups(qc, [
        "payments",
        "sales",
        "ledger",
        "parties",
        "dashboard",
      ]);
    },
    onError: (e: Error) => setErrorMsg(e.message),
  });

  const s = payQ.data?.summary;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Customer Payment Collection
          </h1>
          <p className="text-sm text-slate-500">
            Collect Cash, UPI, Bank Transfer, or Cheque payments; split against multiple open invoices or retain unallocated advances.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            href="/crusher/customer-ledger"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#0F7097]/30 bg-[#0F7097]/10 px-3 py-2 text-sm font-medium text-[#0F7097] hover:bg-[#0F7097]/15"
          >
            <BookOpen className="h-4 w-4" />
            Customer Ledger & GST →
          </Link>
          {canCreate && (
            <button
              onClick={() => setShowModal(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F7097] px-3.5 py-2 text-sm font-medium text-white hover:bg-[#0b5878]"
            >
              <Plus className="h-4 w-4" />
              Record Payment Receipt
            </button>
          )}
          <button
            onClick={() => payQ.refetch()}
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

      <div className="grid grid-cols-2 gap-4 md:grid-cols-5">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Today Collections</p>
          <p className="mt-1 text-2xl font-bold text-emerald-700">
            ₹{Number(s?.todayCollectionsRs ?? 0).toLocaleString("en-IN")}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Total Collections</p>
          <p className="mt-1 text-2xl font-bold text-slate-900">
            ₹{Number(s?.totalCollectionsRs ?? 0).toLocaleString("en-IN")}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Cash Received</p>
          <p className="mt-1 text-2xl font-bold text-slate-900">
            ₹{Number(s?.cashCollectionsRs ?? 0).toLocaleString("en-IN")}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">UPI / Bank / Cheque</p>
          <p className="mt-1 text-2xl font-bold text-slate-900">
            ₹{Number(s?.bankUpiCollectionsRs ?? 0).toLocaleString("en-IN")}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Unallocated Advances</p>
          <p className="mt-1 text-2xl font-bold text-amber-700">
            ₹{Number(s?.unallocatedAdvanceRs ?? 0).toLocaleString("en-IN")}
          </p>
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">Receipt # / Date</th>
              <th className="px-4 py-3">Customer</th>
              <th className="px-4 py-3">Mode / Reference</th>
              <th className="px-4 py-3">Allocated Invoices</th>
              <th className="px-4 py-3 text-right">Received</th>
              <th className="px-4 py-3 text-right">Advance</th>
              <th className="px-4 py-3">Status</th>
              {(canManage || isOwner) && <th className="px-4 py-3 text-right">Action</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {(payQ.data?.payments ?? []).length === 0 ? (
              <tr>
                <td colSpan={8} className="px-4 py-8 text-center text-slate-400">
                  No customer payments recorded yet.
                </td>
              </tr>
            ) : (
              (payQ.data?.payments ?? []).map((p) => (
                <tr key={p.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3">
                    <div className="font-semibold text-slate-900">{p.paymentNumber}</div>
                    <div className="text-xs text-slate-500">{p.paymentDate.slice(0, 10)}</div>
                  </td>
                  <td className="px-4 py-3 font-medium">
                    <Link
                      href={`/crusher/customer-ledger?customerId=${p.customer.id}`}
                      className="text-[#0F7097] hover:underline"
                    >
                      {p.customer.name}
                    </Link>
                  </td>
                  <td className="px-4 py-3 text-xs">
                    <div className="font-medium">{p.paymentMethod}</div>
                    <div className="text-slate-500">{p.transactionRef || p.accountName || "—"}</div>
                  </td>
                  <td className="px-4 py-3 text-xs">
                    {p.allocations.length === 0
                      ? "Unallocated Advance"
                      : p.allocations.map((a) => (
                          <div key={a.id}>
                            {a.invoice.invoiceNumber}: ₹
                            {Number(a.allocatedAmount).toLocaleString("en-IN")}
                          </div>
                        ))}
                  </td>
                  <td className="px-4 py-3 text-right font-mono font-semibold text-emerald-700">
                    ₹{Number(p.amountReceived).toLocaleString("en-IN")}
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-amber-700">
                    ₹{Number(p.unallocatedAdvance).toLocaleString("en-IN")}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${
                        p.status === "POSTED"
                          ? "bg-emerald-100 text-emerald-700"
                          : "bg-red-100 text-red-700"
                      }`}
                    >
                      {p.status}
                    </span>
                  </td>
                  {(canManage || isOwner) && (
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        {isOwner && (
                          <>
                            <button
                              type="button"
                              title="Edit Payment (Owner)"
                              onClick={() =>
                                setEditPay({
                                  id: p.id,
                                  paymentDate: p.paymentDate.slice(0, 10),
                                  amountReceived: String(Number(p.amountReceived)),
                                  paymentMethod:
                                    (p.paymentMethod as "CASH" | "UPI" | "BANK_TRANSFER" | "CHEQUE") ||
                                    "CASH",
                                  transactionRef: p.transactionRef || "",
                                  remarks: "",
                                })
                              }
                              className="rounded border border-slate-200 p-1 text-xs text-slate-700 hover:bg-slate-100"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              title="Delete Payment & Recalculate Invoice (Owner)"
                              onClick={async () => {
                                if (
                                  window.confirm(
                                    `Delete payment receipt ${p.paymentNumber} (₹${Number(
                                      p.amountReceived
                                    ).toLocaleString("en-IN")})?`
                                  )
                                ) {
                                  try {
                                    await apiFetch(
                                      `/api/v1/crusher/finance/payments/${p.id}`,
                                      { method: "DELETE" }
                                    );
                                    invalidateCrusherGroups(qc, [
                                      "payments",
                                      "sales",
                                      "ledger",
                                      "parties",
                                      "dashboard",
                                    ]);
                                  } catch (e) {
                                    setErrorMsg(
                                      e instanceof Error ? e.message : "Delete failed"
                                    );
                                  }
                                }
                              }}
                              className="rounded border border-rose-200 bg-rose-50 p-1 text-xs text-rose-700 hover:bg-rose-100"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </>
                        )}
                        {canManage && p.status === "POSTED" && (
                          <button
                            onClick={() => setReverseId(p.id)}
                            className="inline-flex items-center gap-1 rounded border border-red-200 px-2 py-1 text-xs text-red-700 hover:bg-red-50"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            Reverse
                          </button>
                        )}
                      </div>
                    </td>
                  )}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Collect Payment Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 overflow-y-auto">
          <div className="w-full max-w-2xl rounded-2xl bg-white p-6 shadow-xl space-y-4 my-8">
            <h3 className="text-lg font-bold text-slate-900">Collect Customer Payment</h3>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600">Customer</label>
                <select
                  value={form.customerId}
                  onChange={(e) => {
                    setForm({ ...form, customerId: e.target.value });
                    setAllocMap({});
                  }}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="">Select customer...</option>
                  {(partyQ.data ?? []).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.code} — {c.name}
                    </option>
                  ))}
                </select>
                {form.customerId && (
                  <Link
                    href={`/crusher/customer-ledger?customerId=${form.customerId}`}
                    className="mt-1 inline-block text-xs font-semibold text-[#0F7097] hover:underline"
                  >
                    View Full Ledger →
                  </Link>
                )}
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600">Payment Date</label>
                <input
                  type="date"
                  value={form.paymentDate}
                  onChange={(e) => setForm({ ...form, paymentDate: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600">Amount Received (₹)</label>
                <input
                  type="number"
                  step="0.01"
                  value={form.amountReceived}
                  onChange={(e) => setForm({ ...form, amountReceived: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600">Method</label>
                <select
                  value={form.paymentMethod}
                  onChange={(e) => setForm({ ...form, paymentMethod: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="UPI">UPI</option>
                  <option value="CASH">Cash</option>
                  <option value="BANK_TRANSFER">Bank Transfer (NEFT/RTGS/IMPS)</option>
                  <option value="CHEQUE">Cheque</option>
                </select>
              </div>
              <input
                type="text"
                placeholder="UTR / Cheque / Reference #"
                value={form.transactionRef}
                onChange={(e) => setForm({ ...form, transactionRef: e.target.value })}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <input
                type="text"
                placeholder="Cash Box / Bank Account Name"
                value={form.accountName}
                onChange={(e) => setForm({ ...form, accountName: e.target.value })}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            {customerOpenInvoices.length > 0 && (
              <div className="rounded-xl border border-slate-200 p-3 space-y-2">
                <div className="text-xs font-semibold uppercase text-slate-600">
                  Allocate Against Open Invoices (Leave Blank for Advance)
                </div>
                {customerOpenInvoices.map((inv) => {
                  const openBal = (
                    Number(inv.totalAmount) - Number(inv.paidAmount)
                  ).toFixed(2);
                  return (
                    <div
                      key={inv.id}
                      className="flex items-center justify-between gap-3 text-xs"
                    >
                      <span>
                        <strong>{inv.invoiceNumber}</strong> — Due ₹{openBal}
                      </span>
                      <input
                        type="number"
                        step="0.01"
                        placeholder="0.00"
                        value={allocMap[inv.id] ?? ""}
                        onChange={(e) =>
                          setAllocMap({ ...allocMap, [inv.id]: e.target.value })
                        }
                        className="w-32 rounded border border-slate-300 px-2 py-1 text-right font-mono"
                      />
                    </div>
                  );
                })}
              </div>
            )}

            <div className="flex justify-end gap-2">
              <button
                onClick={() => setShowModal(false)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm"
              >
                Cancel
              </button>
              <button
                disabled={collectMut.isPending}
                onClick={() => collectMut.mutate()}
                className="rounded-lg bg-amber-600 px-4 py-2 text-sm font-medium text-white hover:bg-amber-700"
              >
                {collectMut.isPending ? "Saving..." : "Post Receipt"}
              </button>
            </div>
          </div>
        </div>
      )}

      {editPay && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl space-y-3 text-xs">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <h3 className="text-base font-bold text-slate-900">
                Edit Customer Payment (Owner)
              </h3>
              <button type="button" onClick={() => setEditPay(null)}>
                <X className="h-5 w-5 text-slate-400" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block font-semibold">Date</label>
                <input
                  type="date"
                  value={editPay.paymentDate}
                  onChange={(e) =>
                    setEditPay({ ...editPay, paymentDate: e.target.value })
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold">Amount (₹)</label>
                <input
                  type="number"
                  step="0.01"
                  value={editPay.amountReceived}
                  onChange={(e) =>
                    setEditPay({ ...editPay, amountReceived: e.target.value })
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono font-bold"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block font-semibold">Method</label>
                <select
                  value={editPay.paymentMethod}
                  onChange={(e) =>
                    setEditPay({
                      ...editPay,
                      paymentMethod: e.target.value as typeof editPay.paymentMethod,
                    })
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                >
                  <option value="CASH">Cash</option>
                  <option value="UPI">UPI</option>
                  <option value="BANK_TRANSFER">Bank Transfer</option>
                  <option value="CHEQUE">Cheque</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block font-semibold">Ref / UTR</label>
                <input
                  type="text"
                  value={editPay.transactionRef}
                  onChange={(e) =>
                    setEditPay({ ...editPay, transactionRef: e.target.value })
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditPay(null)}
                className="rounded-lg border border-slate-300 px-4 py-2"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  try {
                    await apiFetch(
                      `/api/v1/crusher/finance/payments/${editPay.id}`,
                      {
                        method: "PATCH",
                        body: JSON.stringify({
                          paymentDate: editPay.paymentDate,
                          amountReceived: editPay.amountReceived,
                          paymentMethod: editPay.paymentMethod,
                          transactionRef: editPay.transactionRef,
                        }),
                      }
                    );
                    setEditPay(null);
                    invalidateCrusherGroups(qc, [
                      "payments",
                      "sales",
                      "ledger",
                      "parties",
                      "dashboard",
                    ]);
                  } catch (e) {
                    setErrorMsg(e instanceof Error ? e.message : "Update failed");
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

      {reverseId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl space-y-4">
            <h3 className="text-lg font-bold text-red-700">Reverse Customer Payment</h3>
            <textarea
              rows={3}
              value={reverseReason}
              onChange={(e) => setReverseReason(e.target.value)}
              placeholder="Mandatory reason (e.g. cheque bounced / wrong entry)..."
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setReverseId(null)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm"
              >
                Cancel
              </button>
              <button
                disabled={!reverseReason.trim() || reverseMut.isPending}
                onClick={() =>
                  reverseMut.mutate({ id: reverseId, reason: reverseReason })
                }
                className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700"
              >
                Confirm Reversal
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function CrusherPaymentsPage() {
  return (
    <CrusherShell title="Customer Payment Collection">
      {(user) => (
        <Suspense
          fallback={
            <div className="py-12 text-center text-sm text-slate-500">
              Loading Payment Collection...
            </div>
          }
        >
          <PaymentsContent
            canCreate={hasCrusherPermission(user.permissions, "finance", "create")}
            canManage={hasCrusherPermission(user.permissions, "finance", "manage")}
            isOwner={isCrusherOwner(user)}
          />
        </Suspense>
      )}
    </CrusherShell>
  );
}
