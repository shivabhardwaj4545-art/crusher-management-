"use client";

import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeftRight, CheckCircle2, Plus, RefreshCw } from "lucide-react";
import {
  CrusherShell,
  hasCrusherPermission,
} from "@/components/crusher/CrusherShell";
import { apiFetch } from "@/lib/api";

interface TransferRow {
  id: string;
  status: string;
  vehicleNumber: string | null;
  driverName: string | null;
  isInterEntitySale: boolean;
  valuationAmount: string;
  remarks: string | null;
  createdAt: string;
  fromDept: { code: string; name: string };
  toDept: { code: string; name: string };
  fromWarehouse: { code: string; name: string };
  toWarehouse: { code: string; name: string };
  project: { code: string; name: string } | null;
  items: Array<{
    id: string;
    requestedQty: string;
    dispatchedQty: string;
    receivedQty: string;
    transitLossQty: string;
    rejectedQty: string;
    material: { code: string; name: string; unit: { code: string } };
  }>;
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
  defaultSellingRate: string;
  unit: { code: string };
}
interface ProjectOption {
  id: string;
  code: string;
  name: string;
}

function CivilTransfersContent({ canCreate }: { canCreate: boolean }) {
  const qc = useQueryClient();
  const [showCreate, setShowCreate] = useState(false);
  const [receiveTarget, setReceiveTarget] = useState<TransferRow | null>(null);
  const [recQty, setRecQty] = useState("");
  const [lossQty, setLossQty] = useState("0");
  const [rejQty, setRejQty] = useState("0");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [form, setForm] = useState({
    fromWarehouseId: "",
    toWarehouseId: "",
    projectId: "",
    materialId: "",
    quantity: "",
    unitRate: "800",
    vehicleNumber: "",
    driverName: "",
    isInterEntitySale: false,
    remarks: "",
  });

  const trQ = useQuery({
    queryKey: ["crusher-civil-transfers"],
    queryFn: () => apiFetch<TransferRow[]>("/api/v1/crusher/hub/transfers"),
  });
  const whQ = useQuery({
    queryKey: ["warehouses"],
    queryFn: () => apiFetch<WarehouseOption[]>("/api/v1/inventory/warehouses"),
  });
  const matQ = useQuery({
    queryKey: ["crusher-materials-list"],
    queryFn: () => apiFetch<MaterialOption[]>("/api/v1/crusher-master/materials"),
  });
  const projQ = useQuery({
    queryKey: ["projects"],
    queryFn: () => apiFetch<ProjectOption[]>("/api/v1/projects"),
  });

  const createMut = useMutation({
    mutationFn: () =>
      apiFetch("/api/v1/crusher/hub/transfers", {
        method: "POST",
        body: JSON.stringify({
          fromWarehouseId: form.fromWarehouseId,
          toWarehouseId: form.toWarehouseId,
          projectId: form.projectId || undefined,
          vehicleNumber: form.vehicleNumber || undefined,
          driverName: form.driverName || undefined,
          isInterEntitySale: form.isInterEntitySale,
          remarks: form.remarks || undefined,
          items: [
            {
              materialId: form.materialId,
              quantity: form.quantity,
              unitRate: form.unitRate,
            },
          ],
        }),
      }),
    onSuccess: () => {
      setShowCreate(false);
      setErrorMsg(null);
      qc.invalidateQueries({ queryKey: ["crusher-civil-transfers"] });
      qc.invalidateQueries({ queryKey: ["crusher-inv"] });
    },
    onError: (e: Error) => setErrorMsg(e.message),
  });

  const receiveMut = useMutation({
    mutationFn: () =>
      apiFetch(`/api/v1/crusher/hub/transfers/${receiveTarget?.id}/receive`, {
        method: "POST",
        body: JSON.stringify({
          items: [
            {
              itemId: receiveTarget?.items[0]?.id,
              receivedQty: recQty,
              transitLossQty: lossQty || "0",
              rejectedQty: rejQty || "0",
            },
          ],
        }),
      }),
    onSuccess: () => {
      setReceiveTarget(null);
      setErrorMsg(null);
      qc.invalidateQueries({ queryKey: ["crusher-civil-transfers"] });
      qc.invalidateQueries({ queryKey: ["crusher-inv"] });
    },
    onError: (e: Error) => setErrorMsg(e.message),
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Inter-Department Material Transfers (Crusher ↔ Civil Sites)
          </h1>
          <p className="text-sm text-slate-500">
            Supply crushed aggregate & sand directly to internal Civil Construction projects without inflating external sales revenue, with site receipt & transit loss tracking.
          </p>
        </div>
        <div className="flex gap-2">
          {canCreate && (
            <button
              onClick={() => setShowCreate(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-amber-700"
            >
              <Plus className="h-4 w-4" />
              Dispatch to Civil Site
            </button>
          )}
          <button
            onClick={() => trQ.refetch()}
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
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">Date / Project</th>
              <th className="px-4 py-3">Route</th>
              <th className="px-4 py-3">Vehicle & Materials</th>
              <th className="px-4 py-3 text-right">Valuation</th>
              <th className="px-4 py-3">Accounting Type</th>
              <th className="px-4 py-3">Status</th>
              {canCreate && <th className="px-4 py-3 text-right">Action</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {(trQ.data ?? []).length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-slate-400">
                  No inter-department transfers recorded yet.
                </td>
              </tr>
            ) : (
              (trQ.data ?? []).map((t) => (
                <tr key={t.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3">
                    <div className="font-semibold text-slate-900">
                      {t.project?.name || `${t.toDept.name} Site`}
                    </div>
                    <div className="text-xs text-slate-500">
                      {t.createdAt.slice(0, 10)}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-xs">
                    <span className="font-medium">{t.fromWarehouse.code}</span>{" "}
                    <ArrowLeftRight className="inline h-3 w-3 mx-1 text-slate-400" />{" "}
                    <span className="font-medium">{t.toWarehouse.code}</span>
                  </td>
                  <td className="px-4 py-3 text-xs">
                    <div className="font-semibold">{t.vehicleNumber || "—"}</div>
                    {t.items.map((i) => (
                      <div key={i.id}>
                        {i.material.name}: Sent {i.dispatchedQty || i.requestedQty}, Rec{" "}
                        {i.receivedQty} {i.material.unit.code}
                      </div>
                    ))}
                  </td>
                  <td className="px-4 py-3 text-right font-mono">
                    ₹{Number(t.valuationAmount).toLocaleString("en-IN")}
                  </td>
                  <td className="px-4 py-3 text-xs">
                    {t.isInterEntitySale ? "Inter-Entity Sale" : "Internal Stock Transfer"}
                  </td>
                  <td className="px-4 py-3">
                    <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-medium text-amber-800">
                      {t.status}
                    </span>
                  </td>
                  {canCreate && (
                    <td className="px-4 py-3 text-right">
                      {t.status === "IN_TRANSIT" && (
                        <button
                          onClick={() => {
                            setReceiveTarget(t);
                            setRecQty(t.items[0]?.requestedQty || "0");
                            setLossQty("0");
                            setRejQty("0");
                          }}
                          className="inline-flex items-center gap-1 rounded bg-emerald-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-emerald-700"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Receive at Site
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

      {showCreate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl space-y-4">
            <h3 className="text-lg font-bold text-slate-900">
              Dispatch Crusher Material to Civil Site
            </h3>
            <div className="grid grid-cols-2 gap-3">
              <select
                value={form.fromWarehouseId}
                onChange={(e) =>
                  setForm({ ...form, fromWarehouseId: e.target.value })
                }
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="">From Crusher Yard...</option>
                {(whQ.data ?? []).map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.code} — {w.name}
                  </option>
                ))}
              </select>
              <select
                value={form.toWarehouseId}
                onChange={(e) => setForm({ ...form, toWarehouseId: e.target.value })}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="">To Civil Site Store...</option>
                {(whQ.data ?? []).map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.code} — {w.name}
                  </option>
                ))}
              </select>
              <select
                value={form.projectId}
                onChange={(e) => setForm({ ...form, projectId: e.target.value })}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="">Civil Project (Optional)...</option>
                {(projQ.data ?? []).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.code} — {p.name}
                  </option>
                ))}
              </select>
              <select
                value={form.materialId}
                onChange={(e) => setForm({ ...form, materialId: e.target.value })}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="">Material...</option>
                {(matQ.data ?? []).map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.code} — {m.name}
                  </option>
                ))}
              </select>
              <input
                type="number"
                placeholder="Quantity"
                value={form.quantity}
                onChange={(e) => setForm({ ...form, quantity: e.target.value })}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <input
                type="text"
                placeholder="Vehicle Reg No."
                value={form.vehicleNumber}
                onChange={(e) =>
                  setForm({ ...form, vehicleNumber: e.target.value })
                }
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <label className="flex items-center gap-2 text-xs text-slate-600">
              <input
                type="checkbox"
                checked={form.isInterEntitySale}
                onChange={(e) =>
                  setForm({ ...form, isInterEntitySale: e.target.checked })
                }
              />
              Treat as Inter-Entity Sale (unchecked = internal stock transfer, not sales revenue)
            </label>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setShowCreate(false)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm"
              >
                Cancel
              </button>
              <button
                disabled={createMut.isPending}
                onClick={() => createMut.mutate()}
                className="rounded-lg bg-amber-600 px-4 py-2 text-sm font-medium text-white hover:bg-amber-700"
              >
                Dispatch Transfer
              </button>
            </div>
          </div>
        </div>
      )}

      {receiveTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl space-y-4">
            <h3 className="text-lg font-bold text-slate-900">
              Verify Site Receipt ({receiveTarget.items[0]?.material.name})
            </h3>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block text-xs text-slate-600">Accepted Qty</label>
                <input
                  type="number"
                  value={recQty}
                  onChange={(e) => setRecQty(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-600">Transit Loss</label>
                <input
                  type="number"
                  value={lossQty}
                  onChange={(e) => setLossQty(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-600">Rejected (Return)</label>
                <input
                  type="number"
                  value={rejQty}
                  onChange={(e) => setRejQty(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setReceiveTarget(null)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm"
              >
                Cancel
              </button>
              <button
                disabled={receiveMut.isPending}
                onClick={() => receiveMut.mutate()}
                className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700"
              >
                Confirm Receipt
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function CrusherTransfersPage() {
  return (
    <CrusherShell title="Material Transfers (Civil)">
      {(user) => (
        <CivilTransfersContent
          canCreate={hasCrusherPermission(user.permissions, "transfers", "create")}
        />
      )}
    </CrusherShell>
  );
}
