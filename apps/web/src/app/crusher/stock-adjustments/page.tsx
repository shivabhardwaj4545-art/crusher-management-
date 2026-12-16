"use client";

import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Plus, RefreshCw, X } from "lucide-react";
import {
  CrusherShell,
  hasCrusherPermission,
} from "@/components/crusher/CrusherShell";
import { apiFetch } from "@/lib/api";

interface StockAdjustmentRow {
  id: string;
  adjustmentNumber: string;
  adjustmentType: string;
  systemQtySnapshot: string;
  physicalQty: string;
  deltaQty: string;
  reason: string;
  status: string;
  rejectionReason: string | null;
  createdAt: string;
  warehouse: { code: string; name: string };
  material: {
    code: string;
    name: string;
    classification: string;
    unit: { code: string };
  };
}

interface WarehouseOption {
  id: string;
  code: string;
  name: string;
}
interface MaterialOption {
  id: string;
  code: string;
  name: string;
  classification: string;
  unit: { code: string };
}

function StockAdjustmentsContent({
  canCreate,
  canManage,
}: {
  canCreate: boolean;
  canManage: boolean;
}) {
  const qc = useQueryClient();
  const [showModal, setShowModal] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [form, setForm] = useState({
    warehouseId: "",
    materialId: "",
    adjustmentType: "RECONCILIATION",
    physicalQty: "",
    reason: "",
  });

  const adjQ = useQuery({
    queryKey: ["crusher-stock-adjustments"],
    queryFn: () =>
      apiFetch<StockAdjustmentRow[]>("/api/v1/crusher/production/adjustments"),
  });
  const whQ = useQuery({
    queryKey: ["warehouses"],
    queryFn: () => apiFetch<WarehouseOption[]>("/api/v1/inventory/warehouses"),
  });
  const matQ = useQuery({
    queryKey: ["crusher-materials-list"],
    queryFn: () => apiFetch<MaterialOption[]>("/api/v1/crusher/config/materials"),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiFetch("/api/v1/crusher/production/adjustments", {
        method: "POST",
        body: JSON.stringify(form),
      }),
    onSuccess: () => {
      setShowModal(false);
      setErrorMsg(null);
      setForm({
        warehouseId: "",
        materialId: "",
        adjustmentType: "RECONCILIATION",
        physicalQty: "",
        reason: "",
      });
      qc.invalidateQueries({ queryKey: ["crusher-stock-adjustments"] });
    },
    onError: (e: Error) => setErrorMsg(e.message),
  });

  const decideMutation = useMutation({
    mutationFn: ({
      id,
      decision,
    }: {
      id: string;
      decision: "APPROVED" | "REJECTED";
    }) =>
      apiFetch(`/api/v1/crusher/production/adjustments/${id}/decide`, {
        method: "POST",
        body: JSON.stringify({ decision }),
      }),
    onSuccess: () => {
      setErrorMsg(null);
      qc.invalidateQueries({ queryKey: ["crusher-stock-adjustments"] });
      qc.invalidateQueries({ queryKey: ["crusher-inv"] });
    },
    onError: (e: Error) => setErrorMsg(e.message),
  });

  const rows = adjQ.data ?? [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Stock Adjustments & Reconciliation
          </h1>
          <p className="text-sm text-slate-500">
            Authorized physical stock corrections, wastage write-offs, and shrinkage reconciliation with approval audit trail.
          </p>
        </div>
        <div className="flex gap-2">
          {canCreate && (
            <button
              onClick={() => setShowModal(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-amber-700"
            >
              <Plus className="h-4 w-4" />
              Request Stock Adjustment
            </button>
          )}
          <button
            onClick={() => adjQ.refetch()}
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
          <p className="text-xs font-medium text-slate-500">Total Requests</p>
          <p className="mt-1 text-2xl font-bold text-slate-900">{rows.length}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Pending Approval</p>
          <p className="mt-1 text-2xl font-bold text-amber-700">
            {rows.filter((r) => r.status === "PENDING_APPROVAL").length}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Approved</p>
          <p className="mt-1 text-2xl font-bold text-emerald-700">
            {rows.filter((r) => r.status === "APPROVED").length}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Rejected</p>
          <p className="mt-1 text-2xl font-bold text-red-700">
            {rows.filter((r) => r.status === "REJECTED").length}
          </p>
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">Adjustment #</th>
              <th className="px-4 py-3">Yard / Material</th>
              <th className="px-4 py-3">Type</th>
              <th className="px-4 py-3 text-right">System Book</th>
              <th className="px-4 py-3 text-right">Physical Count</th>
              <th className="px-4 py-3 text-right">Delta</th>
              <th className="px-4 py-3">Mandatory Reason</th>
              <th className="px-4 py-3">Status</th>
              {canManage && <th className="px-4 py-3 text-right">Decision</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.length === 0 ? (
              <tr>
                <td colSpan={9} className="px-4 py-8 text-center text-slate-400">
                  No stock adjustment requests found.
                </td>
              </tr>
            ) : (
              rows.map((r) => (
                <tr key={r.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3 font-medium text-slate-900">
                    {r.adjustmentNumber}
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-medium text-slate-900">{r.material.name}</div>
                    <div className="text-xs text-slate-500">
                      {r.warehouse.code} · {r.material.unit.code}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-700">{r.adjustmentType}</td>
                  <td className="px-4 py-3 text-right font-mono">
                    {Number(r.systemQtySnapshot).toLocaleString("en-IN")}
                  </td>
                  <td className="px-4 py-3 text-right font-mono font-medium">
                    {Number(r.physicalQty).toLocaleString("en-IN")}
                  </td>
                  <td
                    className={`px-4 py-3 text-right font-mono font-semibold ${
                      Number(r.deltaQty) >= 0 ? "text-emerald-700" : "text-red-700"
                    }`}
                  >
                    {Number(r.deltaQty) >= 0 ? "+" : ""}
                    {Number(r.deltaQty).toLocaleString("en-IN")}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600 max-w-xs">
                    {r.reason}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${
                        r.status === "APPROVED"
                          ? "bg-emerald-100 text-emerald-700"
                          : r.status === "REJECTED"
                          ? "bg-red-100 text-red-700"
                          : "bg-amber-100 text-amber-800"
                      }`}
                    >
                      {r.status}
                    </span>
                  </td>
                  {canManage && (
                    <td className="px-4 py-3 text-right">
                      {r.status === "PENDING_APPROVAL" && (
                        <div className="inline-flex gap-1.5">
                          <button
                            onClick={() =>
                              decideMutation.mutate({ id: r.id, decision: "APPROVED" })
                            }
                            className="inline-flex items-center gap-1 rounded bg-emerald-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-emerald-700"
                          >
                            <Check className="h-3.5 w-3.5" />
                            Approve
                          </button>
                          <button
                            onClick={() =>
                              decideMutation.mutate({ id: r.id, decision: "REJECTED" })
                            }
                            className="inline-flex items-center gap-1 rounded border border-red-200 px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-50"
                          >
                            <X className="h-3.5 w-3.5" />
                            Reject
                          </button>
                        </div>
                      )}
                    </td>
                  )}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Create Adjustment Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl space-y-4">
            <h3 className="text-lg font-bold text-slate-900">
              Request Physical Stock Reconciliation
            </h3>
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-600">Yard / Warehouse</label>
                <select
                  value={form.warehouseId}
                  onChange={(e) => setForm({ ...form, warehouseId: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="">Select warehouse...</option>
                  {(whQ.data ?? []).map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.code} — {w.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600">Material</label>
                <select
                  value={form.materialId}
                  onChange={(e) => setForm({ ...form, materialId: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="">Select material...</option>
                  {(matQ.data ?? []).map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.code} — {m.name} ({m.unit.code})
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600">Type</label>
                  <select
                    value={form.adjustmentType}
                    onChange={(e) => setForm({ ...form, adjustmentType: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    <option value="RECONCILIATION">Reconciliation</option>
                    <option value="WASTAGE">Wastage</option>
                    <option value="DAMAGE">Damage</option>
                    <option value="OPENING_CORRECTION">Opening Correction</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600">
                    Measured Physical Qty
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    value={form.physicalQty}
                    onChange={(e) => setForm({ ...form, physicalQty: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600">
                  Mandatory Reason
                </label>
                <textarea
                  rows={3}
                  value={form.reason}
                  onChange={(e) => setForm({ ...form, reason: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  placeholder="Specify physical verification / shrinkage / wastage details..."
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                onClick={() => setShowModal(false)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm text-slate-700"
              >
                Cancel
              </button>
              <button
                disabled={createMutation.isPending}
                onClick={() => createMutation.mutate()}
                className="rounded-lg bg-amber-600 px-4 py-2 text-sm font-medium text-white hover:bg-amber-700"
              >
                {createMutation.isPending ? "Submitting..." : "Submit Request"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function StockAdjustmentsPage() {
  return (
    <CrusherShell title="Stock Adjustments & Reconciliation">
      {(user) => (
        <StockAdjustmentsContent
          canCreate={hasCrusherPermission(user.permissions, "inventory", "create")}
          canManage={hasCrusherPermission(user.permissions, "inventory", "manage")}
        />
      )}
    </CrusherShell>
  );
}
