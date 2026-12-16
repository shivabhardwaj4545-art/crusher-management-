"use client";

import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2,
  Eye,
  Factory,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
} from "lucide-react";
import {
  CrusherShell,
  hasCrusherPermission,
} from "@/components/crusher/CrusherShell";
import { apiFetch } from "@/lib/api";

interface ProductionBatchLineInput {
  id: string;
  unitCode: string;
  quantityConsumed: string;
  unitCost: string;
  totalCost: string;
  weightMt: string | null;
  warehouse: { code: string; name: string };
  material: { code: string; name: string };
}

interface ProductionBatchLineOutput {
  id: string;
  unitCode: string;
  quantityProduced: string;
  isByProduct: boolean;
  allocationSharePct: string;
  allocatedUnitCost: string;
  allocatedTotalCost: string;
  weightMt: string | null;
  warehouse: { code: string; name: string };
  material: { code: string; name: string };
}

interface ProductionBatchRow {
  id: string;
  batchNumber: string;
  cadence: string;
  productionDate: string;
  shift: string;
  supervisorName: string | null;
  startTime: string | null;
  endTime: string | null;
  crusherRunningHours: string;
  electricityKwh: string;
  dgRunningHours: string;
  dieselConsumedLitres: string;
  labourCount: number;
  labourCost: string;
  utilityFuelCost: string;
  machineryMaintCost: string;
  rawMaterialCost: string;
  totalBatchCost: string;
  costAllocationMethod: string;
  downtimeMinutes: number;
  breakdownReason: string | null;
  qualityRemarks: string | null;
  hasMixedUnits: boolean;
  totalInputWeightMt: string | null;
  totalOutputWeightMt: string | null;
  lossWeightMt: string | null;
  yieldPercent: string | null;
  status: string;
  reversalReason: string | null;
  crusherPlant: { id: string; code: string; name: string } | null;
  machinery: { id: string; code: string; name: string } | null;
  inputs: ProductionBatchLineInput[];
  outputs: ProductionBatchLineOutput[];
}

interface ProductionOverviewResponse {
  summary: {
    totalBatches: number;
    postedBatches: number;
    pendingApprovalBatches: number;
    totalRunningHours: string;
    totalBatchCostRs: string;
    totalInputWeightMt: string;
    totalOutputWeightMt: string;
    avgYieldPercent: string | null;
    productionPerRunningHourMt: string | null;
  };
  outputByMaterial: Array<{
    code: string;
    name: string;
    unitCode: string;
    quantity: number;
    costRs: number;
  }>;
  batches: ProductionBatchRow[];
}

interface PlantOption {
  id: string;
  code: string;
  name: string;
}
interface WarehouseOption {
  id: string;
  code: string;
  name: string;
  warehouseType?: string;
}
interface MaterialOption {
  id: string;
  code: string;
  name: string;
  classification: string;
  canConsumeInProd: boolean;
  canProduceInProd: boolean;
  defaultPurchaseRate: string;
  unit: { code: string };
}
interface MachineryOption {
  id: string;
  code: string;
  name: string;
  category: string;
}

function ProductionContent({
  canCreate,
  canManage,
}: {
  canCreate: boolean;
  canManage: boolean;
}) {
  const qc = useQueryClient();
  const [showCreate, setShowCreate] = useState(false);
  const [detailBatch, setDetailBatch] = useState<ProductionBatchRow | null>(null);
  const [reverseTarget, setReverseTarget] = useState<ProductionBatchRow | null>(null);
  const [reverseReason, setReverseReason] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [form, setForm] = useState({
    crusherPlantId: "",
    machineryId: "",
    cadence: "DAILY",
    productionDate: new Date().toISOString().slice(0, 10),
    shift: "DAY",
    supervisorName: "",
    startTime: "08:00",
    endTime: "16:30",
    crusherRunningHours: "8",
    electricityKwh: "0",
    dgRunningHours: "0",
    dieselConsumedLitres: "0",
    labourCount: "8",
    labourCost: "4500",
    utilityFuelCost: "6000",
    machineryMaintCost: "1000",
    costAllocationMethod: "PROPORTIONAL_OUTPUT_QTY",
    downtimeMinutes: "0",
    breakdownReason: "",
    qualityRemarks: "",
    submitImmediately: true,
  });

  const [inputs, setInputs] = useState([
    { warehouseId: "", materialId: "", unitCode: "MT", quantityConsumed: "", unitCost: "" },
  ]);
  const [outputs, setOutputs] = useState([
    {
      warehouseId: "",
      materialId: "",
      unitCode: "MT",
      quantityProduced: "",
      isByProduct: false,
      allocationSharePct: "",
    },
  ]);

  const prodQ = useQuery({
    queryKey: ["crusher-production"],
    queryFn: () =>
      apiFetch<ProductionOverviewResponse>("/api/v1/crusher/production/batches"),
  });
  const plantsQ = useQuery({
    queryKey: ["crusher-plants"],
    queryFn: () => apiFetch<PlantOption[]>("/api/v1/crusher/config/plants"),
  });
  const whQ = useQuery({
    queryKey: ["warehouses"],
    queryFn: () => apiFetch<WarehouseOption[]>("/api/v1/inventory/warehouses"),
  });
  const matQ = useQuery({
    queryKey: ["crusher-materials-list"],
    queryFn: () => apiFetch<MaterialOption[]>("/api/v1/crusher/config/materials"),
  });
  const fleetQ = useQuery({
    queryKey: ["crusher-fleet-machinery"],
    queryFn: () =>
      apiFetch<{ machinery: MachineryOption[] }>("/api/v1/crusher/fleet/overview"),
  });

  const rawMaterials = (matQ.data ?? []).filter(
    (m) => m.canConsumeInProd || m.classification === "RAW_MATERIAL"
  );
  const fgMaterials = (matQ.data ?? []).filter(
    (m) => m.canProduceInProd || m.classification === "FINISHED_GOOD"
  );

  const createMutation = useMutation({
    mutationFn: () =>
      apiFetch("/api/v1/crusher/production/batches", {
        method: "POST",
        body: JSON.stringify({
          crusherPlantId: form.crusherPlantId || undefined,
          machineryId: form.machineryId || undefined,
          cadence: form.cadence,
          productionDate: form.productionDate,
          shift: form.shift,
          supervisorName: form.supervisorName || undefined,
          startTime: form.startTime || undefined,
          endTime: form.endTime || undefined,
          crusherRunningHours: form.crusherRunningHours || "0",
          electricityKwh: form.electricityKwh || "0",
          dgRunningHours: form.dgRunningHours || "0",
          dieselConsumedLitres: form.dieselConsumedLitres || "0",
          labourCount: Number(form.labourCount || 0),
          labourCost: form.labourCost || "0",
          utilityFuelCost: form.utilityFuelCost || "0",
          machineryMaintCost: form.machineryMaintCost || "0",
          costAllocationMethod: form.costAllocationMethod,
          downtimeMinutes: Number(form.downtimeMinutes || 0),
          breakdownReason: form.breakdownReason || undefined,
          qualityRemarks: form.qualityRemarks || undefined,
          submitImmediately: form.submitImmediately,
          inputs: inputs.map((i) => ({
            warehouseId: i.warehouseId,
            materialId: i.materialId,
            unitCode: i.unitCode,
            quantityConsumed: i.quantityConsumed,
            ...(i.unitCost ? { unitCost: i.unitCost } : {}),
          })),
          outputs: outputs.map((o) => ({
            warehouseId: o.warehouseId,
            materialId: o.materialId,
            unitCode: o.unitCode,
            quantityProduced: o.quantityProduced,
            isByProduct: o.isByProduct,
            ...(o.allocationSharePct
              ? { allocationSharePct: o.allocationSharePct }
              : {}),
          })),
        }),
      }),
    onSuccess: () => {
      setShowCreate(false);
      setErrorMsg(null);
      qc.invalidateQueries({ queryKey: ["crusher-production"] });
    },
    onError: (e: Error) => setErrorMsg(e.message),
  });

  const actionMutation = useMutation({
    mutationFn: ({
      url,
      body,
    }: {
      url: string;
      body?: Record<string, unknown>;
    }) =>
      apiFetch(url, {
        method: "POST",
        body: JSON.stringify(body ?? {}),
      }),
    onSuccess: () => {
      setErrorMsg(null);
      setReverseTarget(null);
      setReverseReason("");
      qc.invalidateQueries({ queryKey: ["crusher-production"] });
      qc.invalidateQueries({ queryKey: ["crusher-inv"] });
    },
    onError: (e: Error) => setErrorMsg(e.message),
  });

  const s = prodQ.data?.summary;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Crusher Production & History
          </h1>
          <p className="text-sm text-slate-500">
            Multi-input & multi-output crushing batches, compatible mass-yield analytics, joint cost allocation, and atomic stock posting.
          </p>
        </div>
        <div className="flex gap-2">
          {canCreate && (
            <button
              onClick={() => setShowCreate(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-amber-700"
            >
              <Plus className="h-4 w-4" />
              Record Production Batch
            </button>
          )}
          <button
            onClick={() => prodQ.refetch()}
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

      {/* KPIs */}
      <div className="grid grid-cols-2 gap-4 md:grid-cols-6">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Posted Batches</p>
          <p className="mt-1 text-2xl font-bold text-slate-900">{s?.postedBatches ?? 0}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Pending Posting</p>
          <p className="mt-1 text-2xl font-bold text-amber-700">
            {s?.pendingApprovalBatches ?? 0}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Running Hours</p>
          <p className="mt-1 text-2xl font-bold text-slate-900">
            {s?.totalRunningHours ?? "0.00"} h
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Output (Weight MT)</p>
          <p className="mt-1 text-2xl font-bold text-emerald-700">
            {Number(s?.totalOutputWeightMt ?? 0).toLocaleString("en-IN")}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Mass Yield %</p>
          <p className="mt-1 text-2xl font-bold text-slate-900">
            {s?.avgYieldPercent ? `${s.avgYieldPercent}%` : "Mixed Units"}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Total Cost Allocated</p>
          <p className="mt-1 text-2xl font-bold text-slate-900">
            ₹{Number(s?.totalBatchCostRs ?? 0).toLocaleString("en-IN")}
          </p>
        </div>
      </div>

      {/* Material-wise output breakdown */}
      {(prodQ.data?.outputByMaterial ?? []).length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <h2 className="text-sm font-semibold text-slate-800 mb-3">
            Material-wise Posted Production Summary
          </h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
            {(prodQ.data?.outputByMaterial ?? []).map((item) => (
              <div
                key={`${item.code}-${item.unitCode}`}
                className="rounded-lg border border-slate-100 bg-slate-50 p-3"
              >
                <p className="text-xs font-medium text-slate-500 truncate">{item.name}</p>
                <p className="mt-1 text-lg font-bold text-slate-900">
                  {item.quantity.toLocaleString("en-IN")} {item.unitCode}
                </p>
                <p className="text-xs text-slate-500">
                  Cost: ₹{item.costRs.toLocaleString("en-IN")}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Production Batches Table */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
        <div className="border-b border-slate-200 px-4 py-3">
          <h2 className="text-sm font-semibold text-slate-800">
            Production Register (Workflow: Draft → Submitted → Reviewed → Approved → Inventory Posted)
          </h2>
        </div>
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">Batch # / Date</th>
              <th className="px-4 py-3">Shift / Machine</th>
              <th className="px-4 py-3">Inputs Consumed</th>
              <th className="px-4 py-3">Outputs Produced</th>
              <th className="px-4 py-3 text-right">Yield</th>
              <th className="px-4 py-3 text-right">Batch Cost</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Workflow Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {(prodQ.data?.batches ?? []).length === 0 ? (
              <tr>
                <td colSpan={8} className="px-4 py-8 text-center text-slate-400">
                  No production batches logged yet.
                </td>
              </tr>
            ) : (
              (prodQ.data?.batches ?? []).map((b) => (
                <tr key={b.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3">
                    <div className="font-semibold text-slate-900">{b.batchNumber}</div>
                    <div className="text-xs text-slate-500">
                      {b.productionDate.slice(0, 10)} · {b.cadence}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-slate-700">
                    <div>{b.shift} Shift ({b.crusherRunningHours} h)</div>
                    <div className="text-xs text-slate-500">
                      {b.machinery ? `${b.machinery.code}` : "Crusher"} · {b.supervisorName || "—"}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-700">
                    {b.inputs.map((i) => (
                      <div key={i.id}>
                        {i.material.code}: {Number(i.quantityConsumed).toLocaleString("en-IN")} {i.unitCode}
                      </div>
                    ))}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-700">
                    {b.outputs.map((o) => (
                      <div key={o.id}>
                        {o.material.code}: {Number(o.quantityProduced).toLocaleString("en-IN")} {o.unitCode}
                        {o.isByProduct ? " (By-prod)" : ""}
                      </div>
                    ))}
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-xs">
                    {b.hasMixedUnits ? (
                      <span className="text-amber-700">Mixed Units</span>
                    ) : b.yieldPercent ? (
                      <span className="font-semibold text-emerald-700">{b.yieldPercent}%</span>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td className="px-4 py-3 text-right font-mono font-medium">
                    ₹{Number(b.totalBatchCost).toLocaleString("en-IN")}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${
                        b.status === "INVENTORY_POSTED"
                          ? "bg-emerald-100 text-emerald-700"
                          : b.status === "REVERSED"
                          ? "bg-red-100 text-red-700"
                          : "bg-amber-100 text-amber-800"
                      }`}
                    >
                      {b.status}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex flex-wrap justify-end gap-1.5">
                      <button
                        onClick={() => setDetailBatch(b)}
                        className="inline-flex items-center gap-1 rounded border border-slate-200 px-2 py-1 text-xs text-slate-700 hover:bg-slate-100"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        View
                      </button>
                      {b.status === "DRAFT" && canCreate && (
                        <button
                          onClick={() =>
                            actionMutation.mutate({
                              url: `/api/v1/crusher/production/batches/${b.id}/submit`,
                            })
                          }
                          className="rounded bg-slate-800 px-2 py-1 text-xs font-medium text-white hover:bg-slate-900"
                        >
                          Submit
                        </button>
                      )}
                      {b.status === "SUBMITTED" && canManage && (
                        <button
                          onClick={() =>
                            actionMutation.mutate({
                              url: `/api/v1/crusher/production/batches/${b.id}/transition`,
                              body: { status: "APPROVED" },
                            })
                          }
                          className="rounded bg-blue-600 px-2 py-1 text-xs font-medium text-white hover:bg-blue-700"
                        >
                          Approve
                        </button>
                      )}
                      {b.status === "REVIEWED" && canManage && (
                        <button
                          onClick={() =>
                            actionMutation.mutate({
                              url: `/api/v1/crusher/production/batches/${b.id}/transition`,
                              body: { status: "APPROVED" },
                            })
                          }
                          className="rounded bg-blue-600 px-2 py-1 text-xs font-medium text-white hover:bg-blue-700"
                        >
                          Approve
                        </button>
                      )}
                      {b.status === "APPROVED" && canManage && (
                        <button
                          onClick={() =>
                            actionMutation.mutate({
                              url: `/api/v1/crusher/production/batches/${b.id}/post`,
                            })
                          }
                          className="inline-flex items-center gap-1 rounded bg-emerald-600 px-2 py-1 text-xs font-medium text-white hover:bg-emerald-700"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Post Stock
                        </button>
                      )}
                      {b.status === "INVENTORY_POSTED" && canManage && (
                        <button
                          onClick={() => setReverseTarget(b)}
                          className="inline-flex items-center gap-1 rounded border border-red-200 px-2 py-1 text-xs font-medium text-red-700 hover:bg-red-50"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          Reverse
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Create Batch Modal */}
      {showCreate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 overflow-y-auto">
          <div className="w-full max-w-4xl rounded-2xl bg-white p-6 shadow-xl space-y-5 my-8 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Factory className="h-5 w-5 text-amber-600" />
                <h3 className="text-lg font-bold text-slate-900">
                  Record Crusher Production Batch
                </h3>
              </div>
              <button
                onClick={() => setShowCreate(false)}
                className="text-sm text-slate-500 hover:text-slate-700"
              >
                Close
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <div>
                <label className="block text-xs font-medium text-slate-600">Crusher Plant</label>
                <select
                  value={form.crusherPlantId}
                  onChange={(e) => setForm({ ...form, crusherPlantId: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="">Default Plant</option>
                  {(plantsQ.data ?? []).map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.code} — {p.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600">Crusher Machinery</label>
                <select
                  value={form.machineryId}
                  onChange={(e) => setForm({ ...form, machineryId: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="">Optional...</option>
                  {(fleetQ.data?.machinery ?? []).map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.code} — {m.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600">Date</label>
                <input
                  type="date"
                  value={form.productionDate}
                  onChange={(e) => setForm({ ...form, productionDate: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600">Cadence / Shift</label>
                <div className="mt-1 flex gap-1.5">
                  <select
                    value={form.cadence}
                    onChange={(e) => setForm({ ...form, cadence: e.target.value })}
                    className="w-1/2 rounded-lg border border-slate-300 px-2 py-2 text-xs"
                  >
                    <option value="DAILY">DAILY</option>
                    <option value="SHIFT">SHIFT</option>
                    <option value="BATCH">BATCH</option>
                  </select>
                  <select
                    value={form.shift}
                    onChange={(e) => setForm({ ...form, shift: e.target.value })}
                    className="w-1/2 rounded-lg border border-slate-300 px-2 py-2 text-xs"
                  >
                    <option value="DAY">DAY</option>
                    <option value="NIGHT">NIGHT</option>
                    <option value="GENERAL">GENERAL</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600">Supervisor</label>
                <input
                  type="text"
                  value={form.supervisorName}
                  onChange={(e) => setForm({ ...form, supervisorName: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600">Crusher Hours</label>
                <input
                  type="number"
                  step="0.5"
                  value={form.crusherRunningHours}
                  onChange={(e) => setForm({ ...form, crusherRunningHours: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600">DG Hours / Diesel (L)</label>
                <div className="mt-1 flex gap-1.5">
                  <input
                    type="number"
                    placeholder="DG h"
                    value={form.dgRunningHours}
                    onChange={(e) => setForm({ ...form, dgRunningHours: e.target.value })}
                    className="w-1/2 rounded-lg border border-slate-300 px-2 py-2 text-sm"
                  />
                  <input
                    type="number"
                    placeholder="Diesel L"
                    value={form.dieselConsumedLitres}
                    onChange={(e) => setForm({ ...form, dieselConsumedLitres: e.target.value })}
                    className="w-1/2 rounded-lg border border-slate-300 px-2 py-2 text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600">Cost Allocation Method</label>
                <select
                  value={form.costAllocationMethod}
                  onChange={(e) => setForm({ ...form, costAllocationMethod: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="PROPORTIONAL_OUTPUT_QTY">Proportional Output Qty</option>
                  <option value="MARKET_VALUE">Market Value</option>
                  <option value="MANUAL_WEIGHTS">Manual Share %</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600">Labour Cost (₹)</label>
                <input
                  type="number"
                  value={form.labourCost}
                  onChange={(e) => setForm({ ...form, labourCost: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600">Electricity / Fuel Cost (₹)</label>
                <input
                  type="number"
                  value={form.utilityFuelCost}
                  onChange={(e) => setForm({ ...form, utilityFuelCost: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600">Maint. Allocation (₹)</label>
                <input
                  type="number"
                  value={form.machineryMaintCost}
                  onChange={(e) => setForm({ ...form, machineryMaintCost: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600">Quality Remarks</label>
                <input
                  type="text"
                  value={form.qualityRemarks}
                  onChange={(e) => setForm({ ...form, qualityRemarks: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>

            {/* Raw Material Inputs */}
            <div className="rounded-xl border border-slate-200 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-semibold text-slate-800">
                  Raw Material Inputs (Consumed From Raw Store)
                </h4>
                <button
                  type="button"
                  onClick={() =>
                    setInputs([
                      ...inputs,
                      {
                        warehouseId: inputs[0]?.warehouseId || "",
                        materialId: "",
                        unitCode: "MT",
                        quantityConsumed: "",
                        unitCost: "",
                      },
                    ])
                  }
                  className="text-xs font-medium text-amber-700 hover:underline"
                >
                  + Add Input Line
                </button>
              </div>
              {inputs.map((inp, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                  <select
                    value={inp.warehouseId}
                    onChange={(e) => {
                      const next = [...inputs];
                      next[idx].warehouseId = e.target.value;
                      setInputs(next);
                    }}
                    className="col-span-3 rounded border border-slate-300 px-2 py-1.5 text-xs"
                  >
                    <option value="">Raw Yard...</option>
                    {(whQ.data ?? []).map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.code} — {w.name}
                      </option>
                    ))}
                  </select>
                  <select
                    value={inp.materialId}
                    onChange={(e) => {
                      const mat = rawMaterials.find((m) => m.id === e.target.value);
                      const next = [...inputs];
                      next[idx].materialId = e.target.value;
                      if (mat) {
                        next[idx].unitCode = mat.unit.code;
                        next[idx].unitCost = mat.defaultPurchaseRate;
                      }
                      setInputs(next);
                    }}
                    className="col-span-4 rounded border border-slate-300 px-2 py-1.5 text-xs"
                  >
                    <option value="">Raw Material...</option>
                    {rawMaterials.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.code} — {m.name}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={inp.unitCode}
                    onChange={(e) => {
                      const next = [...inputs];
                      next[idx].unitCode = e.target.value;
                      setInputs(next);
                    }}
                    placeholder="Unit"
                    className="col-span-1 rounded border border-slate-300 px-2 py-1.5 text-xs"
                  />
                  <input
                    type="number"
                    step="0.01"
                    value={inp.quantityConsumed}
                    onChange={(e) => {
                      const next = [...inputs];
                      next[idx].quantityConsumed = e.target.value;
                      setInputs(next);
                    }}
                    placeholder="Qty"
                    className="col-span-2 rounded border border-slate-300 px-2 py-1.5 text-xs"
                  />
                  <input
                    type="number"
                    step="0.01"
                    value={inp.unitCost}
                    onChange={(e) => {
                      const next = [...inputs];
                      next[idx].unitCost = e.target.value;
                      setInputs(next);
                    }}
                    placeholder="₹ Rate"
                    className="col-span-1 rounded border border-slate-300 px-2 py-1.5 text-xs"
                  />
                  <div className="col-span-1 text-right">
                    {inputs.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setInputs(inputs.filter((_, i) => i !== idx))}
                        className="text-red-500 hover:text-red-700"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {/* Finished Outputs */}
            <div className="rounded-xl border border-slate-200 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-semibold text-slate-800">
                  Finished Goods & By-Product Outputs
                </h4>
                <button
                  type="button"
                  onClick={() =>
                    setOutputs([
                      ...outputs,
                      {
                        warehouseId: outputs[0]?.warehouseId || "",
                        materialId: "",
                        unitCode: "MT",
                        quantityProduced: "",
                        isByProduct: false,
                        allocationSharePct: "",
                      },
                    ])
                  }
                  className="text-xs font-medium text-amber-700 hover:underline"
                >
                  + Add Output Product
                </button>
              </div>
              {outputs.map((out, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                  <select
                    value={out.warehouseId}
                    onChange={(e) => {
                      const next = [...outputs];
                      next[idx].warehouseId = e.target.value;
                      setOutputs(next);
                    }}
                    className="col-span-3 rounded border border-slate-300 px-2 py-1.5 text-xs"
                  >
                    <option value="">Finished Yard...</option>
                    {(whQ.data ?? []).map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.code} — {w.name}
                      </option>
                    ))}
                  </select>
                  <select
                    value={out.materialId}
                    onChange={(e) => {
                      const mat = fgMaterials.find((m) => m.id === e.target.value);
                      const next = [...outputs];
                      next[idx].materialId = e.target.value;
                      if (mat) next[idx].unitCode = mat.unit.code;
                      setOutputs(next);
                    }}
                    className="col-span-4 rounded border border-slate-300 px-2 py-1.5 text-xs"
                  >
                    <option value="">Finished Product...</option>
                    {fgMaterials.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.code} — {m.name}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={out.unitCode}
                    onChange={(e) => {
                      const next = [...outputs];
                      next[idx].unitCode = e.target.value;
                      setOutputs(next);
                    }}
                    placeholder="Unit"
                    className="col-span-1 rounded border border-slate-300 px-2 py-1.5 text-xs"
                  />
                  <input
                    type="number"
                    step="0.01"
                    value={out.quantityProduced}
                    onChange={(e) => {
                      const next = [...outputs];
                      next[idx].quantityProduced = e.target.value;
                      setOutputs(next);
                    }}
                    placeholder="Qty"
                    className="col-span-2 rounded border border-slate-300 px-2 py-1.5 text-xs"
                  />
                  <label className="col-span-1 flex items-center gap-1 text-xs text-slate-600">
                    <input
                      type="checkbox"
                      checked={out.isByProduct}
                      onChange={(e) => {
                        const next = [...outputs];
                        next[idx].isByProduct = e.target.checked;
                        setOutputs(next);
                      }}
                    />
                    By-prod
                  </label>
                  <div className="col-span-1 text-right">
                    {outputs.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setOutputs(outputs.filter((_, i) => i !== idx))}
                        className="text-red-500 hover:text-red-700"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <div className="flex items-center justify-between pt-2">
              <label className="flex items-center gap-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={form.submitImmediately}
                  onChange={(e) =>
                    setForm({ ...form, submitImmediately: e.target.checked })
                  }
                />
                Submit immediately for manager approval
              </label>
              <div className="flex gap-2">
                <button
                  onClick={() => setShowCreate(false)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm text-slate-700"
                >
                  Cancel
                </button>
                <button
                  disabled={createMutation.isPending}
                  onClick={() => createMutation.mutate()}
                  className="rounded-lg bg-amber-600 px-4 py-2 text-sm font-medium text-white hover:bg-amber-700"
                >
                  {createMutation.isPending ? "Saving..." : "Save Production Batch"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Batch Detail Modal */}
      {detailBatch && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-2xl rounded-2xl bg-white p-6 shadow-xl space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900">
                {detailBatch.batchNumber} — Cost & Yield Breakdown
              </h3>
              <button
                onClick={() => setDetailBatch(null)}
                className="text-sm text-slate-500 hover:text-slate-700"
              >
                Close
              </button>
            </div>
            <div className="grid grid-cols-3 gap-3 rounded-lg bg-slate-50 p-3 text-xs">
              <div>
                <span className="text-slate-500">Raw Cost:</span>{" "}
                <strong className="font-mono">₹{detailBatch.rawMaterialCost}</strong>
              </div>
              <div>
                <span className="text-slate-500">Utilities/Fuel:</span>{" "}
                <strong className="font-mono">₹{detailBatch.utilityFuelCost}</strong>
              </div>
              <div>
                <span className="text-slate-500">Labour + Maint:</span>{" "}
                <strong className="font-mono">
                  ₹{Number(detailBatch.labourCost) + Number(detailBatch.machineryMaintCost)}
                </strong>
              </div>
            </div>
            <div>
              <h4 className="text-xs font-semibold uppercase text-slate-500 mb-1.5">
                Allocated Output Unit Costs ({detailBatch.costAllocationMethod})
              </h4>
              <table className="w-full text-xs border border-slate-200">
                <thead className="bg-slate-50">
                  <tr>
                    <th className="p-2 text-left">Material</th>
                    <th className="p-2 text-right">Qty</th>
                    <th className="p-2 text-right">Share %</th>
                    <th className="p-2 text-right">Unit Cost</th>
                    <th className="p-2 text-right">Allocated Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {detailBatch.outputs.map((o) => (
                    <tr key={o.id}>
                      <td className="p-2">{o.material.name}</td>
                      <td className="p-2 text-right font-mono">
                        {o.quantityProduced} {o.unitCode}
                      </td>
                      <td className="p-2 text-right font-mono">{o.allocationSharePct}%</td>
                      <td className="p-2 text-right font-mono">₹{o.allocatedUnitCost}</td>
                      <td className="p-2 text-right font-mono font-semibold">
                        ₹{o.allocatedTotalCost}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Reversal Modal */}
      {reverseTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl space-y-4">
            <h3 className="text-lg font-bold text-red-700">
              Reverse Posted Production ({reverseTarget.batchNumber})
            </h3>
            <p className="text-xs text-slate-600">
              This restores raw materials back to hopper stock and deducts produced finished goods. Reversal fails safely if finished stock has already been dispatched.
            </p>
            <div>
              <label className="block text-xs font-medium text-slate-600">
                Mandatory Reversal Reason
              </label>
              <textarea
                rows={3}
                value={reverseReason}
                onChange={(e) => setReverseReason(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                placeholder="Explain audit reason for reversing..."
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setReverseTarget(null)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm text-slate-700"
              >
                Cancel
              </button>
              <button
                disabled={!reverseReason.trim() || actionMutation.isPending}
                onClick={() =>
                  actionMutation.mutate({
                    url: `/api/v1/crusher/production/batches/${reverseTarget.id}/reverse`,
                    body: { reason: reverseReason },
                  })
                }
                className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-50"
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

export default function CrusherProductionPage() {
  return (
    <CrusherShell title="Crusher Production & History">
      {(user) => (
        <ProductionContent
          canCreate={hasCrusherPermission(user.permissions, "production", "create")}
          canManage={hasCrusherPermission(user.permissions, "production", "manage")}
        />
      )}
    </CrusherShell>
  );
}
