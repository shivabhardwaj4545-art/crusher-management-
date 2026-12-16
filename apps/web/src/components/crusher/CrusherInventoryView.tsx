"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Lock, Plus, RefreshCw, SlidersHorizontal } from "lucide-react";
import {
  CrusherShell,
  hasCrusherPermission,
} from "@/components/crusher/CrusherShell";
import { apiFetch } from "@/lib/api";

interface InventoryOverviewData {
  totals: {
    skuLocations: number;
    totalOnHandQty: string;
    totalReservedQty: string;
    totalAvailableQty: string;
    lowStockCount: number;
    totalValuationRs: string;
  };
  items: Array<{
    id: string;
    warehouseId: string;
    warehouse: { id: string; code: string; name: string; warehouseType: string };
    materialId: string;
    material: {
      id: string;
      code: string;
      name: string;
      classification: string;
      reorderLevel: string;
      unit: { code: string; name: string };
    };
    onHandQty: string;
    reservedQty: string;
    availableQty: string;
    valuationRate: string;
    estimatedValuation: string;
    isLowStock: boolean;
    updatedAt: string;
  }>;
  movements: Array<{
    id: string;
    movementType: string;
    quantityDelta: string;
    balanceAfter: string;
    referenceType: string;
    referenceId: string;
    createdAt: string;
    warehouse: { code: string; name: string };
    material: { code: string; name: string };
  }>;
}

interface ReservationRow {
  id: string;
  warehouseId: string;
  materialId: string;
  referenceType: string;
  referenceId: string;
  reservedQty: string;
  releasedQty: string;
  status: string;
  remarks: string | null;
  createdAt: string;
  warehouse: { code: string; name: string };
  material: { code: string; name: string; unit: { code: string } };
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

function InventoryInner({
  classification,
  title,
  subtitle,
  canCreate,
}: {
  classification: "RAW_MATERIAL" | "FINISHED_GOOD";
  title: string;
  subtitle: string;
  canCreate: boolean;
}) {
  const qc = useQueryClient();
  const [whFilter, setWhFilter] = useState("");
  const [search, setSearch] = useState("");
  const [showReserveModal, setShowReserveModal] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [resForm, setResForm] = useState({
    warehouseId: "",
    materialId: "",
    referenceType: "CUSTOMER_ORDER",
    referenceId: "",
    reservedQty: "",
    remarks: "",
  });

  const invQ = useQuery({
    queryKey: ["crusher-inv", classification, whFilter],
    queryFn: () =>
      apiFetch<InventoryOverviewData>(
        `/api/v1/crusher/production/inventory?classification=${classification}${
          whFilter ? `&warehouseId=${whFilter}` : ""
        }`
      ),
  });

  const whQ = useQuery({
    queryKey: ["warehouses"],
    queryFn: () => apiFetch<WarehouseOption[]>("/api/v1/inventory/warehouses"),
  });

  const matQ = useQuery({
    queryKey: ["crusher-materials-list"],
    queryFn: () => apiFetch<MaterialOption[]>("/api/v1/crusher/config/materials"),
  });

  const resQ = useQuery({
    queryKey: ["crusher-stock-reservations"],
    queryFn: () => apiFetch<ReservationRow[]>("/api/v1/crusher/production/reservations"),
    enabled: classification === "FINISHED_GOOD",
  });

  const reserveMutation = useMutation({
    mutationFn: () =>
      apiFetch("/api/v1/crusher/production/reservations", {
        method: "POST",
        body: JSON.stringify(resForm),
      }),
    onSuccess: () => {
      setShowReserveModal(false);
      setErrorMsg(null);
      setResForm({
        warehouseId: "",
        materialId: "",
        referenceType: "CUSTOMER_ORDER",
        referenceId: "",
        reservedQty: "",
        remarks: "",
      });
      qc.invalidateQueries({ queryKey: ["crusher-inv"] });
      qc.invalidateQueries({ queryKey: ["crusher-stock-reservations"] });
    },
    onError: (e: Error) => setErrorMsg(e.message),
  });

  const releaseMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: "RELEASED" | "FULFILLED" }) =>
      apiFetch(`/api/v1/crusher/production/reservations/${id}/release`, {
        method: "POST",
        body: JSON.stringify({ status }),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["crusher-inv"] });
      qc.invalidateQueries({ queryKey: ["crusher-stock-reservations"] });
    },
    onError: (e: Error) => setErrorMsg(e.message),
  });

  const filteredItems = useMemo(() => {
    const rows = invQ.data?.items ?? [];
    if (!search.trim()) return rows;
    const q = search.trim().toLowerCase();
    return rows.filter(
      (r) =>
        r.material.name.toLowerCase().includes(q) ||
        r.material.code.toLowerCase().includes(q) ||
        r.warehouse.name.toLowerCase().includes(q)
    );
  }, [invQ.data?.items, search]);

  const classMaterials = useMemo(
    () => (matQ.data ?? []).filter((m) => m.classification === classification),
    [matQ.data, classification]
  );

  const totals = invQ.data?.totals;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">{title}</h1>
          <p className="text-sm text-slate-500">{subtitle}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            href="/crusher/stock-adjustments"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            <SlidersHorizontal className="h-4 w-4" />
            Stock Adjustments
          </Link>
          {classification === "FINISHED_GOOD" && canCreate && (
            <button
              onClick={() => setShowReserveModal(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-amber-700"
            >
              <Lock className="h-4 w-4" />
              Reserve Stock
            </button>
          )}
          <button
            onClick={() => invQ.refetch()}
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

      {(totals?.lowStockCount ?? 0) > 0 && (
        <div className="flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-4 py-2.5 text-sm text-amber-900">
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
          <span>
            {totals?.lowStockCount} stock location(s) are at or below configured minimum reorder level.
          </span>
        </div>
      )}

      <div className="grid grid-cols-2 gap-4 md:grid-cols-5">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Tracked Yard SKUs</p>
          <p className="mt-1 text-2xl font-bold text-slate-900">
            {totals?.skuLocations ?? 0}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Physical On-Hand</p>
          <p className="mt-1 text-2xl font-bold text-slate-900">
            {Number(totals?.totalOnHandQty ?? 0).toLocaleString("en-IN")}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Reserved Stock</p>
          <p className="mt-1 text-2xl font-bold text-amber-700">
            {Number(totals?.totalReservedQty ?? 0).toLocaleString("en-IN")}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Free Available</p>
          <p className="mt-1 text-2xl font-bold text-emerald-700">
            {Number(totals?.totalAvailableQty ?? 0).toLocaleString("en-IN")}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Est. Valuation</p>
          <p className="mt-1 text-2xl font-bold text-slate-900">
            ₹{Number(totals?.totalValuationRs ?? 0).toLocaleString("en-IN")}
          </p>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3">
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search material code, name or yard..."
          className="w-64 rounded-lg border border-slate-300 px-3 py-2 text-sm"
        />
        <select
          value={whFilter}
          onChange={(e) => setWhFilter(e.target.value)}
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
        >
          <option value="">All Yards / Warehouses</option>
          {(whQ.data ?? []).map((w) => (
            <option key={w.id} value={w.id}>
              {w.code} — {w.name}
            </option>
          ))}
        </select>
      </div>

      {/* Stock Balance Table */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
        <div className="border-b border-slate-200 px-4 py-3">
          <h2 className="text-sm font-semibold text-slate-800">
            Yard & Material Balances (No Direct Edits — Transaction Linked Only)
          </h2>
        </div>
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">Material</th>
              <th className="px-4 py-3">Yard / Warehouse</th>
              <th className="px-4 py-3 text-right">Physical On-Hand</th>
              <th className="px-4 py-3 text-right">Reserved</th>
              <th className="px-4 py-3 text-right">Net Available</th>
              <th className="px-4 py-3 text-right">Min Level</th>
              <th className="px-4 py-3 text-right">Est. Value</th>
              <th className="px-4 py-3">Health</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filteredItems.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-4 py-8 text-center text-slate-400">
                  No stock balances recorded for this filter yet.
                </td>
              </tr>
            ) : (
              filteredItems.map((row) => (
                <tr key={row.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3">
                    <div className="font-medium text-slate-900">{row.material.name}</div>
                    <div className="text-xs text-slate-500">
                      {row.material.code} · {row.material.unit.code}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-slate-700">
                    {row.warehouse.code} — {row.warehouse.name}
                  </td>
                  <td className="px-4 py-3 text-right font-mono font-medium">
                    {Number(row.onHandQty).toLocaleString("en-IN")}
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-amber-700">
                    {Number(row.reservedQty).toLocaleString("en-IN")}
                  </td>
                  <td className="px-4 py-3 text-right font-mono font-semibold text-emerald-700">
                    {Number(row.availableQty).toLocaleString("en-IN")}
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-slate-500">
                    {Number(row.material.reorderLevel).toLocaleString("en-IN")}
                  </td>
                  <td className="px-4 py-3 text-right font-mono">
                    ₹{Number(row.estimatedValuation).toLocaleString("en-IN")}
                  </td>
                  <td className="px-4 py-3">
                    {row.isLowStock ? (
                      <span className="inline-flex rounded-full bg-red-100 px-2.5 py-0.5 text-xs font-medium text-red-700">
                        Low Stock
                      </span>
                    ) : (
                      <span className="inline-flex rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-medium text-emerald-700">
                        Adequate
                      </span>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Finished Goods Active Reservations */}
      {classification === "FINISHED_GOOD" && (
        <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
          <div className="border-b border-slate-200 px-4 py-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-800">
              Stock Reservations (Customer Orders & Internal Civil Transfers)
            </h2>
          </div>
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Reference</th>
                <th className="px-4 py-3">Material</th>
                <th className="px-4 py-3">Yard</th>
                <th className="px-4 py-3 text-right">Reserved Qty</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Remarks</th>
                {canCreate && <th className="px-4 py-3 text-right">Action</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(resQ.data ?? []).length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-6 text-center text-slate-400">
                    No reservations found.
                  </td>
                </tr>
              ) : (
                (resQ.data ?? []).map((r) => (
                  <tr key={r.id}>
                    <td className="px-4 py-2.5 font-medium text-slate-900">
                      {r.referenceId}
                      <span className="ml-1.5 text-xs text-slate-500">({r.referenceType})</span>
                    </td>
                    <td className="px-4 py-2.5">{r.material.name}</td>
                    <td className="px-4 py-2.5 text-slate-600">{r.warehouse.code}</td>
                    <td className="px-4 py-2.5 text-right font-mono">
                      {Number(r.reservedQty).toLocaleString("en-IN")} {r.material.unit.code}
                    </td>
                    <td className="px-4 py-2.5">
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
                        {r.status}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-slate-500">{r.remarks || "—"}</td>
                    {canCreate && (
                      <td className="px-4 py-2.5 text-right space-x-2">
                        {(r.status === "ACTIVE" || r.status === "PARTIAL") && (
                          <button
                            onClick={() =>
                              releaseMutation.mutate({ id: r.id, status: "RELEASED" })
                            }
                            className="text-xs font-medium text-amber-700 hover:underline"
                          >
                            Release
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Immutable Ledger Movements */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
        <div className="border-b border-slate-200 px-4 py-3">
          <h2 className="text-sm font-semibold text-slate-800">
            Recent Inventory Movements
          </h2>
        </div>
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">Timestamp</th>
              <th className="px-4 py-3">Yard</th>
              <th className="px-4 py-3">Material</th>
              <th className="px-4 py-3">Type</th>
              <th className="px-4 py-3 text-right">Delta</th>
              <th className="px-4 py-3 text-right">Balance After</th>
              <th className="px-4 py-3">Source Transaction</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {(invQ.data?.movements ?? []).length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-6 text-center text-slate-400">
                  No stock movements recorded yet.
                </td>
              </tr>
            ) : (
              (invQ.data?.movements ?? []).map((mv) => (
                <tr key={mv.id}>
                  <td className="px-4 py-2.5 text-xs text-slate-500">
                    {new Date(mv.createdAt).toLocaleString()}
                  </td>
                  <td className="px-4 py-2.5">{mv.warehouse.code}</td>
                  <td className="px-4 py-2.5 font-medium">{mv.material.name}</td>
                  <td className="px-4 py-2.5">
                    <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
                      {mv.movementType}
                    </span>
                  </td>
                  <td
                    className={`px-4 py-2.5 text-right font-mono font-semibold ${
                      Number(mv.quantityDelta) >= 0 ? "text-emerald-700" : "text-red-700"
                    }`}
                  >
                    {Number(mv.quantityDelta) >= 0 ? "+" : ""}
                    {Number(mv.quantityDelta).toLocaleString("en-IN")}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono">
                    {Number(mv.balanceAfter).toLocaleString("en-IN")}
                  </td>
                  <td className="px-4 py-2.5 text-xs text-slate-600">{mv.referenceType}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Reserve Finished Stock Modal */}
      {showReserveModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl space-y-4">
            <h3 className="text-lg font-bold text-slate-900">Reserve Finished Goods</h3>
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-600">Yard / Warehouse</label>
                <select
                  value={resForm.warehouseId}
                  onChange={(e) => setResForm({ ...resForm, warehouseId: e.target.value })}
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
                <label className="block text-xs font-medium text-slate-600">Finished Material</label>
                <select
                  value={resForm.materialId}
                  onChange={(e) => setResForm({ ...resForm, materialId: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="">Select material...</option>
                  {classMaterials.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.code} — {m.name} ({m.unit.code})
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600">Reference Type</label>
                  <select
                    value={resForm.referenceType}
                    onChange={(e) => setResForm({ ...resForm, referenceType: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    <option value="CUSTOMER_ORDER">Customer Order</option>
                    <option value="INTER_DEPT_TRANSFER">Civil Site Transfer</option>
                    <option value="MANUAL">Manual Allocation</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600">Reference No.</label>
                  <input
                    type="text"
                    value={resForm.referenceId}
                    onChange={(e) => setResForm({ ...resForm, referenceId: e.target.value })}
                    placeholder="ORD-2026-01"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600">Quantity to Reserve</label>
                <input
                  type="number"
                  step="0.01"
                  value={resForm.reservedQty}
                  onChange={(e) => setResForm({ ...resForm, reservedQty: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600">Remarks</label>
                <input
                  type="text"
                  value={resForm.remarks}
                  onChange={(e) => setResForm({ ...resForm, remarks: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                onClick={() => setShowReserveModal(false)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm text-slate-700"
              >
                Cancel
              </button>
              <button
                disabled={reserveMutation.isPending}
                onClick={() => reserveMutation.mutate()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-4 py-2 text-sm font-medium text-white hover:bg-amber-700"
              >
                <Plus className="h-4 w-4" />
                {reserveMutation.isPending ? "Saving..." : "Confirm Reservation"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export function CrusherInventoryView(props: {
  classification: "RAW_MATERIAL" | "FINISHED_GOOD";
  title: string;
  subtitle: string;
}) {
  return (
    <CrusherShell title={props.title}>
      {(user) => (
        <InventoryInner
          {...props}
          canCreate={hasCrusherPermission(user.permissions, "inventory", "create")}
        />
      )}
    </CrusherShell>
  );
}
