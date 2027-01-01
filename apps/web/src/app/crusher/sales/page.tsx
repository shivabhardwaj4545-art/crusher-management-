"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Ban, BookOpen, Pencil, Printer, RefreshCw, Trash2, X } from "lucide-react";
import {
  CrusherDispatchSlipModal,
  type DispatchSlipData,
} from "@/components/crusher/CrusherDispatchSlipModal";
import {
  CrusherShell,
  canAccessCrusherRoute,
  hasCrusherPermission,
  isCrusherOwner,
} from "@/components/crusher/CrusherShell";
import { apiFetch } from "@/lib/api";
import { invalidateCrusherGroups } from "@/lib/crusher-invalidate";

interface SalesRegisterData {
  summary: {
    dispatchesToday: number;
    uniqueTrucksToday: number;
    todaySalesValueRs: string;
    pendingInvoicingCount: number;
    totalInvoicesIssued: number;
    totalInvoicedRs: string;
    totalCollectedRs: string;
    totalOutstandingRs: string;
  };
  materialBreakdown: Array<{
    code: string;
    name: string;
    unitCode: string;
    truckloads: number;
    qty: number;
    valueRs: number;
  }>;
  dispatches: Array<{
    id: string;
    serialNo?: string | null;
    dispatchNumber: string;
    challanNumber: string;
    supplyChallanNo?: string | null;
    dispatchDate: string;
    dispatchTime?: string | null;
    fromLocation?: string | null;
    vehicleNumber: string;
    vehicleOwnership: string;
    measurementMethod: string;
    transitDocNo?: string | null;
    driverName?: string | null;
    dispatchOperatorName?: string | null;
    transportCharges: string;
    royaltyCharges?: string;
    status: string;
    invoicedFlag: boolean;
    customer: { id: string; code: string; name: string };
    order: { orderNumber: string; paymentTerms: string } | null;
    items: Array<{
      id: string;
      unitCode: string;
      dispatchedQty: string;
      approvedRate: string;
      taxPercent?: string;
      taxAmount?: string;
      totalLineAmount: string;
      material: { code: string; name: string };
    }>;
  }>;
}

function SalesRegisterContent({
  canManage,
  isOwner,
  canViewFinanceLinks = true,
}: {
  canManage: boolean;
  isOwner: boolean;
  canViewFinanceLinks?: boolean;
}) {
  const qc = useQueryClient();
  const [search, setSearch] = useState("");
  const [cancelTarget, setCancelTarget] = useState<string | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [slipTarget, setSlipTarget] = useState<DispatchSlipData | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [editSlip, setEditSlip] = useState<null | {
    id: string;
    serialNo: string;
    supplyChallanNo: string;
    dispatchDate: string;
    dispatchTime: string;
    customerName: string;
    vehicleNumber: string;
    driverName: string;
    transitDocNo: string;
    materialId: string;
    materialName: string;
    unitCode: string;
    quantity: string;
    rate: string;
    gstPercent: string;
  }>(null);

  const matQ = useQuery({
    queryKey: ["crusher-materials-list"],
    queryFn: () =>
      apiFetch<Array<{ id: string; name: string; unit: { code: string } }>>(
        "/api/v1/crusher-master/materials"
      ),
  });

  const regQ = useQuery({
    queryKey: ["crusher-sales-register"],
    queryFn: () => apiFetch<SalesRegisterData>("/api/v1/crusher/sales/register"),
  });

  const updateSlipMut = useMutation({
    mutationFn: () => {
      if (!editSlip) throw new Error("No slip selected");
      return apiFetch(`/api/v1/crusher/sales/dispatches/${editSlip.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          serialNo: editSlip.serialNo,
          supplyChallanNo: editSlip.supplyChallanNo,
          dispatchDate: editSlip.dispatchDate,
          dispatchTime: editSlip.dispatchTime || undefined,
          customerName: editSlip.customerName.trim() || undefined,
          vehicleNumber: editSlip.vehicleNumber.trim().toUpperCase(),
          driverName: editSlip.driverName,
          transitDocNo: editSlip.transitDocNo,
          gstPercent: editSlip.gstPercent || "0",
          ...(editSlip.materialId && Number(editSlip.quantity) > 0
            ? {
                items: [
                  {
                    materialId: editSlip.materialId,
                    unitCode: editSlip.unitCode || "CM",
                    dispatchedQty: String(editSlip.quantity),
                    unitRate: String(editSlip.rate),
                    taxPercent: editSlip.gstPercent || "0",
                  },
                ],
              }
            : {}),
        }),
      });
    },
    onSuccess: () => {
      setEditSlip(null);
      setErrorMsg(null);
      invalidateCrusherGroups(qc, ["sales", "payments", "ledger", "inventory", "dashboard"]);
    },
    onError: (e: Error) => setErrorMsg(e.message),
  });

  const deleteSlipMut = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/api/v1/crusher/sales/dispatches/${id}`, {
        method: "DELETE",
      }),
    onSuccess: () => {
      setErrorMsg(null);
      invalidateCrusherGroups(qc, ["sales", "payments", "ledger", "inventory", "dashboard"]);
    },
    onError: (e: Error) => setErrorMsg(e.message),
  });

  const cancelMut = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      apiFetch(`/api/v1/crusher/sales/dispatches/${id}/cancel`, {
        method: "POST",
        body: JSON.stringify({ reason }),
      }),
    onSuccess: () => {
      setCancelTarget(null);
      setCancelReason("");
      setErrorMsg(null);
      invalidateCrusherGroups(qc, ["sales", "payments", "ledger", "inventory", "dashboard"]);
    },
    onError: (e: Error) => setErrorMsg(e.message),
  });

  const filtered = useMemo(() => {
    const rows = regQ.data?.dispatches ?? [];
    if (!search.trim()) return rows;
    const q = search.trim().toLowerCase();
    return rows.filter(
      (d) =>
        d.customer.name.toLowerCase().includes(q) ||
        d.vehicleNumber.toLowerCase().includes(q) ||
        (d.serialNo ?? "").toLowerCase().includes(q) ||
        (d.supplyChallanNo ?? "").toLowerCase().includes(q) ||
        (d.transitDocNo ?? "").toLowerCase().includes(q) ||
        d.dispatchNumber.toLowerCase().includes(q) ||
        d.challanNumber.toLowerCase().includes(q) ||
        d.items.some((i) => i.material.name.toLowerCase().includes(q))
    );
  }, [regQ.data?.dispatches, search]);

  const s = regQ.data?.summary;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Sales Register</h1>
          <p className="text-sm text-slate-500">
            Daily & historical sales overview tracking unique trucks vs dispatch trips, material-wise truckloads, invoiced billing vs collections.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canViewFinanceLinks && (
            <Link
              href="/crusher/customer-ledger"
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#0F7097]/30 bg-[#0F7097]/10 px-3 py-2 text-sm font-medium text-[#0F7097] hover:bg-[#0F7097]/15"
            >
              <BookOpen className="h-4 w-4" />
              Customer Ledger & GST →
            </Link>
          )}
          <button
            onClick={() => regQ.refetch()}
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

      <div className="grid grid-cols-2 gap-4 md:grid-cols-6">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Dispatches Today</p>
          <p className="mt-1 text-2xl font-bold text-slate-900">{s?.dispatchesToday ?? 0}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Unique Trucks Today</p>
          <p className="mt-1 text-2xl font-bold text-amber-700">
            {s?.uniqueTrucksToday ?? 0}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Today Dispatch Value</p>
          <p className="mt-1 text-2xl font-bold text-slate-900">
            ₹{Number(s?.todaySalesValueRs ?? 0).toLocaleString("en-IN")}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Pending Invoicing</p>
          <p className="mt-1 text-2xl font-bold text-blue-700">
            {s?.pendingInvoicingCount ?? 0}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Total Invoiced</p>
          <p className="mt-1 text-2xl font-bold text-slate-900">
            ₹{Number(s?.totalInvoicedRs ?? 0).toLocaleString("en-IN")}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Outstanding</p>
          <p className="mt-1 text-2xl font-bold text-red-700">
            ₹{Number(s?.totalOutstandingRs ?? 0).toLocaleString("en-IN")}
          </p>
        </div>
      </div>

      {/* Material Breakdown */}
      {(regQ.data?.materialBreakdown ?? []).length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <h2 className="text-sm font-semibold text-slate-800 mb-3">
            Material-wise Sales & Truckloads
          </h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
            {regQ.data!.materialBreakdown.map((m) => (
              <div
                key={`${m.code}-${m.unitCode}`}
                className="rounded-lg border border-slate-100 bg-slate-50 p-3"
              >
                <div className="text-xs font-medium text-slate-600 truncate">{m.name}</div>
                <div className="mt-1 text-base font-bold text-slate-900">
                  {m.qty.toLocaleString("en-IN")} {m.unitCode}
                </div>
                <div className="text-[11px] text-slate-500">
                  {m.truckloads} loads · ₹{m.valueRs.toLocaleString("en-IN")}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="flex items-center">
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search customer, vehicle number, material, dispatch # or challan #..."
          className="w-full max-w-md rounded-lg border border-slate-300 px-3 py-2 text-sm"
        />
      </div>

      <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">Dispatch / Challan #</th>
              <th className="px-4 py-3">Customer / Terms</th>
              <th className="px-4 py-3">Vehicle & Method</th>
              <th className="px-4 py-3">Materials & Approved Rate</th>
              <th className="px-4 py-3 text-right">Total Value</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-slate-400">
                  No sales dispatches found.
                </td>
              </tr>
            ) : (
              filtered.map((d) => {
                const lineTotal = d.items.reduce(
                  (s, i) => s + Number(i.totalLineAmount),
                  0
                );
                const taxTotal = d.items.reduce(
                  (s, i) => s + Number(i.taxAmount ?? 0),
                  0
                );
                const gstPct = Number(
                  d.items.find((i) => Number(i.taxPercent ?? 0) > 0)?.taxPercent ?? 0
                );
                const grandTotal =
                  lineTotal +
                  Number(d.transportCharges) +
                  Number(d.royaltyCharges ?? 0);
                return (
                  <tr key={d.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900">
                        {d.serialNo ? (
                          <span className="font-mono text-red-700 mr-1.5">
                            Sl.No {d.serialNo}
                          </span>
                        ) : null}
                        <span className="text-xs font-normal text-slate-500">
                          {d.dispatchNumber}
                        </span>
                      </div>
                      <div className="text-xs text-slate-500">
                        {d.supplyChallanNo || d.challanNumber} · {d.dispatchDate.slice(0, 10)}
                        {d.dispatchTime ? ` ${d.dispatchTime}` : ""}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      {canViewFinanceLinks ? (
                        <Link
                          href={`/crusher/customer-ledger?customerId=${d.customer.id}`}
                          className="font-medium text-[#0F7097] hover:underline"
                        >
                          {d.customer.name}
                        </Link>
                      ) : (
                        <span className="font-medium text-slate-900">
                          {d.customer.name}
                        </span>
                      )}
                      <div className="text-xs text-slate-500">
                        {d.order ? `${d.order.orderNumber} (${d.order.paymentTerms})` : "Spot"}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <div className="font-semibold text-slate-800">{d.vehicleNumber}</div>
                      <div className="text-slate-500">
                        {d.vehicleOwnership} · {d.measurementMethod}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs">
                      {d.items.map((i) => (
                        <div key={i.id}>
                          {i.material.name}: {Number(i.dispatchedQty)} {i.unitCode} @ ₹{i.approvedRate}
                        </div>
                      ))}
                      {taxTotal > 0 && (
                        <div className="mt-0.5 font-medium text-[#0F7097]">
                          GST {gstPct}%: ₹{taxTotal.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-semibold">
                      ₹{grandTotal.toLocaleString("en-IN")}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${
                          d.status === "INVOICED"
                            ? "bg-emerald-100 text-emerald-700"
                            : d.status === "CANCELLED"
                            ? "bg-red-100 text-red-700"
                            : "bg-amber-100 text-amber-800"
                        }`}
                      >
                        {d.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right space-x-1.5 whitespace-nowrap">
                      <button
                        onClick={() => setSlipTarget(d)}
                        className="inline-flex items-center gap-1 rounded border border-slate-200 px-2 py-1 text-xs text-slate-700 hover:bg-slate-100"
                      >
                        <Printer className="h-3.5 w-3.5" />
                        Slip
                      </button>
                      {isOwner && (
                        <>
                          <button
                            type="button"
                            title="Edit Sales Slip (Owner)"
                            onClick={() => {
                              const first = d.items[0];
                              const matMatch = (matQ.data ?? []).find(
                                (m) => m.name === first?.material.name
                              );
                              setEditSlip({
                                id: d.id,
                                serialNo: d.serialNo || "",
                                supplyChallanNo: d.supplyChallanNo || "",
                                dispatchDate: d.dispatchDate.slice(0, 10),
                                dispatchTime: d.dispatchTime || "",
                                customerName: d.customer.name,
                                vehicleNumber: d.vehicleNumber,
                                driverName: d.driverName || "",
                                transitDocNo: d.transitDocNo || "",
                                materialId: matMatch?.id || "",
                                materialName: first?.material.name || "",
                                unitCode: first?.unitCode || "CM",
                                quantity: first ? String(Number(first.dispatchedQty)) : "",
                                rate: first ? String(Number(first.approvedRate)) : "",
                                gstPercent: first?.taxPercent ? String(Number(first.taxPercent)) : "0",
                              });
                            }}
                            className="inline-flex items-center gap-1 rounded border border-slate-200 px-2 py-1 text-xs text-slate-700 hover:bg-slate-100"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            Edit
                          </button>
                          <button
                            type="button"
                            title="Delete Sales Slip (Owner)"
                            onClick={() => {
                              if (
                                window.confirm(
                                  `Delete slip ${d.serialNo || d.dispatchNumber}? Stock will be restored automatically.`
                                )
                              ) {
                                deleteSlipMut.mutate(d.id);
                              }
                            }}
                            className="inline-flex items-center gap-1 rounded border border-rose-200 bg-rose-50 px-2 py-1 text-xs text-rose-700 hover:bg-rose-100"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </>
                      )}
                      {canManage && d.status !== "CANCELLED" && (
                        <button
                          onClick={() => setCancelTarget(d.id)}
                          className="inline-flex items-center gap-1 rounded border border-red-200 px-2 py-1 text-xs text-red-700 hover:bg-red-50"
                        >
                          <Ban className="h-3.5 w-3.5" />
                          Cancel
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {cancelTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl space-y-4">
            <h3 className="text-lg font-bold text-red-700">
              Cancel Sales Slip
            </h3>
            <p className="text-xs text-slate-600">
              Stock will be returned back to the finished goods warehouse and Customer Ledger balance will be reversed (as long as no payment has been applied).
            </p>
            <textarea
              rows={3}
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder="Mandatory reason..."
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setCancelTarget(null)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm"
              >
                Close
              </button>
              <button
                disabled={!cancelReason.trim() || cancelMut.isPending}
                onClick={() =>
                  cancelMut.mutate({ id: cancelTarget, reason: cancelReason })
                }
                className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700"
              >
                Confirm Cancellation
              </button>
            </div>
          </div>
        </div>
      )}
      {editSlip && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl space-y-3 text-xs">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <h3 className="text-base font-bold text-slate-900">
                Edit Sales Slip (Owner)
              </h3>
              <button type="button" onClick={() => setEditSlip(null)}>
                <X className="h-5 w-5 text-slate-400" />
              </button>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="mb-1 block font-semibold text-slate-700">Serial No.</label>
                <input
                  type="text"
                  value={editSlip.serialNo}
                  onChange={(e) => setEditSlip({ ...editSlip, serialNo: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-700">Date</label>
                <input
                  type="date"
                  value={editSlip.dispatchDate}
                  onChange={(e) => setEditSlip({ ...editSlip, dispatchDate: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-700">Time</label>
                <input
                  type="time"
                  value={editSlip.dispatchTime}
                  onChange={(e) => setEditSlip({ ...editSlip, dispatchTime: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block font-semibold text-slate-700">Customer</label>
                <input
                  type="text"
                  value={editSlip.customerName}
                  onChange={(e) => setEditSlip({ ...editSlip, customerName: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-700">Vehicle No.</label>
                <input
                  type="text"
                  value={editSlip.vehicleNumber}
                  onChange={(e) =>
                    setEditSlip({ ...editSlip, vehicleNumber: e.target.value.toUpperCase() })
                  }
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2 uppercase"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block font-semibold text-slate-700">Supply Challan No.</label>
                <input
                  type="text"
                  value={editSlip.supplyChallanNo}
                  onChange={(e) => setEditSlip({ ...editSlip, supplyChallanNo: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-700">Driver Name</label>
                <input
                  type="text"
                  value={editSlip.driverName}
                  onChange={(e) => setEditSlip({ ...editSlip, driverName: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2"
                />
              </div>
            </div>
            <div className="grid grid-cols-4 gap-2">
              <div className="col-span-2">
                <label className="mb-1 block font-semibold text-slate-700">Material</label>
                <select
                  value={editSlip.materialId}
                  onChange={(e) => setEditSlip({ ...editSlip, materialId: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2"
                >
                  {(matQ.data ?? []).map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-700">Qty</label>
                <input
                  type="number"
                  step="any"
                  value={editSlip.quantity}
                  onChange={(e) => setEditSlip({ ...editSlip, quantity: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono font-bold"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-700">Rate (₹)</label>
                <input
                  type="number"
                  step="any"
                  value={editSlip.rate}
                  onChange={(e) => setEditSlip({ ...editSlip, rate: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditSlip(null)}
                className="rounded-lg border border-slate-300 px-4 py-2 font-medium"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={updateSlipMut.isPending}
                onClick={() => updateSlipMut.mutate()}
                className="rounded-lg bg-[#09435B] px-5 py-2 font-bold text-[#F58E26] hover:bg-[#0F7097] hover:text-white"
              >
                {updateSlipMut.isPending ? "Saving..." : "Save Changes"}
              </button>
            </div>
          </div>
        </div>
      )}

      {slipTarget && (
        <CrusherDispatchSlipModal
          slip={slipTarget}
          onClose={() => setSlipTarget(null)}
        />
      )}
    </div>
  );
}

export default function CrusherSalesRegisterPage() {
  return (
    <CrusherShell title="Sales Register">
      {(user) => (
        <SalesRegisterContent
          canManage={hasCrusherPermission(user.permissions, "dispatches", "manage")}
          isOwner={isCrusherOwner(user)}
          canViewFinanceLinks={canAccessCrusherRoute(user, "/crusher/customer-ledger")}
        />
      )}
    </CrusherShell>
  );
}
