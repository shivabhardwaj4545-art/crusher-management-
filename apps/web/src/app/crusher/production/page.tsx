"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  CheckCircle2,
  Eye,
  Factory,
  History,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
} from "lucide-react";
import {
  CrusherShell,
  hasCrusherPermission,
} from "@/components/crusher/CrusherShell";
import { MaterialAutocompleteInput } from "@/components/crusher/MaterialAutocompleteInput";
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
  crusherRunningHours: string;
  dieselConsumedLitres: string;
  labourCount: number;
  labourCost: string;
  utilityFuelCost: string;
  machineryMaintCost: string;
  rawMaterialCost: string;
  totalBatchCost: string;
  costAllocationMethod: string;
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
  tripPurchaseRate?: string;
  unit: { code: string };
}

interface HrAttendanceOverview {
  employees: Array<{
    id: string;
    fullName: string;
    roleTitle: string;
  }>;
  attendance: Array<{
    employeeId: string;
    workDate: string;
    status: string;
    employee: { fullName: string; roleTitle: string };
  }>;
}

function ProductionContent({
  canCreate,
  canManage,
}: {
  canCreate: boolean;
  canManage: boolean;
}) {
  const qc = useQueryClient();
  const [view, setView] = useState<"form" | "past">(canCreate ? "form" : "past");
  const [detailBatch, setDetailBatch] = useState<ProductionBatchRow | null>(null);
  const [reverseTarget, setReverseTarget] = useState<ProductionBatchRow | null>(null);
  const [reverseReason, setReverseReason] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [productionDate, setProductionDate] = useState(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [runningHours, setRunningHours] = useState("");
  const [supervisorName, setSupervisorName] = useState("");
  const [supervisorManual, setSupervisorManual] = useState(false);
  const [labourCount, setLabourCount] = useState("");
  const [labourManual, setLabourManual] = useState(false);
  const [dieselUsed, setDieselUsed] = useState("");
  const [dailyNote, setDailyNote] = useState("");
  const [postImmediately, setPostImmediately] = useState(true);

  const [inputs, setInputs] = useState<
    Array<{ materialId: string; materialName: string; unitCode: string; qty: string }>
  >([{ materialId: "", materialName: "", unitCode: "CM", qty: "" }]);
  const [outputs, setOutputs] = useState<
    Array<{ materialId: string; materialName: string; unitCode: string; qty: string }>
  >([{ materialId: "", materialName: "", unitCode: "CM", qty: "" }]);

  const prodQ = useQuery({
    queryKey: ["crusher-production"],
    queryFn: () =>
      apiFetch<ProductionOverviewResponse>("/api/v1/crusher/production/batches"),
  });
  const plantsQ = useQuery({
    queryKey: ["crusher-plants"],
    queryFn: () => apiFetch<PlantOption[]>("/api/v1/crusher-master/plants"),
  });
  const whQ = useQuery({
    queryKey: ["warehouses"],
    queryFn: () => apiFetch<WarehouseOption[]>("/api/v1/inventory/warehouses"),
  });
  const matQ = useQuery({
    queryKey: ["crusher-materials-list"],
    queryFn: () => apiFetch<MaterialOption[]>("/api/v1/crusher-master/materials"),
  });
  const hrQ = useQuery({
    queryKey: ["crusher-hr"],
    queryFn: () => apiFetch<HrAttendanceOverview>("/api/v1/crusher/admin/hr"),
  });

  const attendanceForDay = useMemo(() => {
    const presentRows = (hrQ.data?.attendance ?? []).filter(
      (a) =>
        a.workDate.slice(0, 10) === productionDate &&
        ["PRESENT", "LATE", "HALF_DAY", "OVERTIME"].includes(a.status)
    );
    const supervisors = presentRows
      .filter((a) =>
        /supervisor|manager/i.test(a.employee?.roleTitle || "")
      )
      .map((a) => a.employee.fullName);
    const allSupervisors = (hrQ.data?.employees ?? [])
      .filter((e) => /supervisor|manager/i.test(e.roleTitle || ""))
      .map((e) => e.fullName);
    return {
      presentCount: presentRows.length,
      supervisorSuggestions: Array.from(
        new Set([...supervisors, ...allSupervisors])
      ),
      presentSupervisors: supervisors,
    };
  }, [hrQ.data, productionDate]);

  useEffect(() => {
    if (!labourManual && attendanceForDay.presentCount > 0) {
      setLabourCount(String(attendanceForDay.presentCount));
    }
  }, [attendanceForDay.presentCount, labourManual]);

  useEffect(() => {
    if (
      !supervisorManual &&
      attendanceForDay.presentSupervisors.length === 1
    ) {
      setSupervisorName(attendanceForDay.presentSupervisors[0]);
    }
  }, [attendanceForDay.presentSupervisors, supervisorManual]);

  const rawMaterials = useMemo(
    () =>
      (matQ.data ?? []).filter(
        (m) => m.classification === "RAW_MATERIAL" || m.canConsumeInProd
      ),
    [matQ.data]
  );

  const fgMaterials = useMemo(
    () =>
      (matQ.data ?? []).filter(
        (m) => m.classification === "FINISHED_GOOD" || m.canProduceInProd
      ),
    [matQ.data]
  );

  const rawYard = useMemo(
    () =>
      (whQ.data ?? []).find((w) => w.warehouseType === "RAW_YARD") ??
      whQ.data?.[0],
    [whQ.data]
  );

  const fgYard = useMemo(
    () =>
      (whQ.data ?? []).find((w) => w.warehouseType === "FINISHED_YARD") ??
      whQ.data?.[0],
    [whQ.data]
  );

  const totalInputQty = useMemo(
    () =>
      inputs.reduce((sum, row) => {
        const n = Number(row.qty);
        return sum + (Number.isFinite(n) && n > 0 ? n : 0);
      }, 0),
    [inputs]
  );

  const totalOutputQty = useMemo(
    () =>
      outputs.reduce((sum, row) => {
        const n = Number(row.qty);
        return sum + (Number.isFinite(n) && n > 0 ? n : 0);
      }, 0),
    [outputs]
  );

  const liveYield =
    totalInputQty > 0 && totalOutputQty > 0
      ? ((totalOutputQty / totalInputQty) * 100).toFixed(1)
      : null;

  const createMutation = useMutation({
    mutationFn: async () => {
      if (!rawYard || !fgYard) {
        throw new Error("Raw/Finished yards are not configured yet.");
      }

      const preparedInputs = inputs.map((row) => {
        const cleanName = row.materialName.trim();
        const mat =
          (row.materialId
            ? rawMaterials.find((m) => m.id === row.materialId)
            : undefined) ??
          (cleanName
            ? rawMaterials.find(
                (m) => m.name.toLowerCase() === cleanName.toLowerCase()
              )
            : undefined);
        if (!mat && !cleanName) {
          throw new Error("Please enter or select a raw material used.");
        }
        const q = Number(row.qty);
        if (!Number.isFinite(q) || q <= 0) {
          throw new Error(
            `Enter a valid quantity used for ${mat?.name ?? cleanName}.`
          );
        }
        const resolvedUnit = row.unitCode || mat?.unit.code || "CM";
        const unitCost =
          resolvedUnit === "TRIP"
            ? mat?.tripPurchaseRate ?? mat?.defaultPurchaseRate
            : mat?.defaultPurchaseRate;
        return {
          warehouseId: rawYard.id,
          ...(mat ? { materialId: mat.id } : { materialName: cleanName }),
          unitCode: resolvedUnit,
          quantityConsumed: String(q),
          ...(unitCost ? { unitCost } : {}),
        };
      });

      const preparedOutputs = outputs.map((row) => {
        const cleanName = row.materialName.trim();
        const mat =
          (row.materialId
            ? fgMaterials.find((m) => m.id === row.materialId)
            : undefined) ??
          (cleanName
            ? fgMaterials.find(
                (m) => m.name.toLowerCase() === cleanName.toLowerCase()
              )
            : undefined);
        if (!mat && !cleanName) {
          throw new Error("Please enter or select an output aggregate/product.");
        }
        const q = Number(row.qty);
        if (!Number.isFinite(q) || q <= 0) {
          throw new Error(
            `Enter a valid quantity produced for ${mat?.name ?? cleanName}.`
          );
        }
        return {
          warehouseId: fgYard.id,
          ...(mat ? { materialId: mat.id } : { materialName: cleanName }),
          unitCode: mat?.unit.code || row.unitCode || "CM",
          quantityProduced: String(q),
          isByProduct: /dust/i.test(mat?.name ?? cleanName),
        };
      });

      const created = await apiFetch<{ id: string; batchNumber: string }>(
        "/api/v1/crusher/production/batches",
        {
          method: "POST",
          body: JSON.stringify({
            crusherPlantId: plantsQ.data?.[0]?.id || undefined,
            cadence: "DAILY",
            productionDate,
            shift: "DAY",
            supervisorName: supervisorName.trim() || undefined,
            crusherRunningHours: runningHours.trim() || "0",
            dieselConsumedLitres: dieselUsed.trim() || "0",
            labourCount: labourCount.trim() ? Number(labourCount) : 0,
            labourCost: "0",
            utilityFuelCost: "0",
            machineryMaintCost: "0",
            costAllocationMethod: "PROPORTIONAL_OUTPUT_QTY",
            qualityRemarks: dailyNote.trim() || undefined,
            submitImmediately: true,
            idempotencyKey: `prod-${Date.now()}`,
            inputs: preparedInputs,
            outputs: preparedOutputs,
          }),
        }
      );

      let posted = false;
      if (canManage && postImmediately) {
        await apiFetch(
          `/api/v1/crusher/production/batches/${created.id}/transition`,
          {
            method: "POST",
            body: JSON.stringify({ status: "APPROVED" }),
          }
        );
        try {
          await apiFetch(`/api/v1/crusher/production/batches/${created.id}/post`, {
            method: "POST",
            body: JSON.stringify({}),
          });
          posted = true;
        } catch (postErr) {
          const msg =
            postErr instanceof Error ? postErr.message : "Stock posting failed";
          throw new Error(
            `Batch ${created.batchNumber} saved & approved, but stock update failed: ${msg}`
          );
        }
      }

      return { batchNumber: created.batchNumber, posted };
    },
    onSuccess: (res) => {
      setErrorMsg(null);
      setSuccessMsg(
        res.posted
          ? `Production ${res.batchNumber} saved — Raw & Finished Inventory updated!`
          : `Production ${res.batchNumber} submitted for approval.`
      );
      setRunningHours("");
      setSupervisorManual(false);
      setSupervisorName("");
      setLabourManual(false);
      setLabourCount("");
      setDieselUsed("");
      setDailyNote("");
      setInputs([{ materialId: "", materialName: "", unitCode: "CM", qty: "" }]);
      setOutputs([{ materialId: "", materialName: "", unitCode: "CM", qty: "" }]);
      qc.invalidateQueries({ queryKey: ["crusher-production"] });
      qc.invalidateQueries({ queryKey: ["crusher-inv"] });
      qc.invalidateQueries({ queryKey: ["crusher-master"] });
      qc.invalidateQueries({ queryKey: ["crusher-materials-list"] });
      qc.invalidateQueries({ queryKey: ["crusher-dashboard"] });
      qc.invalidateQueries({ queryKey: ["fuel"] });
      qc.invalidateQueries({ queryKey: ["crusher-fleet"] });
      qc.invalidateQueries({ queryKey: ["crusher-executive-dash"] });
    },
    onError: (e: Error) => {
      setSuccessMsg(null);
      setErrorMsg(e.message);
      qc.invalidateQueries({ queryKey: ["crusher-production"] });
    },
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
      qc.invalidateQueries({ queryKey: ["crusher-executive-dash"] });
    },
    onError: (e: Error) => setErrorMsg(e.message),
  });

  const batches = prodQ.data?.batches ?? [];
  const s = prodQ.data?.summary;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-50 text-amber-700">
            <Factory className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-base font-bold text-slate-900">
              Crusher Production
            </h1>
            <p className="text-xs text-slate-500">
              Log daily raw material consumed, aggregate sizes produced, plant hours, supervisor, labour, diesel &amp; daily notes.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setView("past")}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
              view === "past"
                ? "bg-slate-900 text-white"
                : "border border-slate-300 bg-white text-slate-800 hover:bg-slate-50"
            }`}
          >
            <History className="h-4 w-4" />
            Past Production ({batches.length})
          </button>
          {canCreate && view === "past" && (
            <button
              type="button"
              onClick={() => setView("form")}
              className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-amber-700"
            >
              <Plus className="h-4 w-4" />
              New Production Entry
            </button>
          )}
          <button
            type="button"
            onClick={() => prodQ.refetch()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
        </div>
      </div>

      {successMsg && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-800">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            {successMsg}
          </span>
          <button
            type="button"
            onClick={() => setView("past")}
            className="rounded-lg bg-emerald-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-600"
          >
            View Past Production
          </button>
        </div>
      )}

      {errorMsg && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700">
          {errorMsg}
        </div>
      )}

      {/* Daily Production Entry Form */}
      {view === "form" && canCreate && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createMutation.mutate();
          }}
          className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs space-y-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <h2 className="text-sm font-bold text-slate-900">
              Daily Production Entry
            </h2>
            <span className="text-[11px] text-slate-500">
              All fields are manual entry
            </span>
          </div>

          {/* 1. Day Details */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-slate-700">Date *</span>
              <input
                type="date"
                required
                value={productionDate}
                onChange={(e) => {
                  setProductionDate(e.target.value);
                  setLabourManual(false);
                  setSupervisorManual(false);
                }}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-slate-700">
                Plant Running Hours
              </span>
              <input
                type="number"
                step="0.5"
                min="0"
                placeholder="e.g. 8 hrs"
                value={runningHours}
                onChange={(e) => setRunningHours(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-slate-700">
                Supervisor Name
              </span>
              <input
                type="text"
                list="production-supervisor-list"
                placeholder="e.g. Rajesh Kumar"
                value={supervisorName}
                onChange={(e) => {
                  setSupervisorManual(true);
                  setSupervisorName(e.target.value);
                }}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
              />
              <datalist id="production-supervisor-list">
                {attendanceForDay.supervisorSuggestions.map((name) => (
                  <option key={name} value={name} />
                ))}
              </datalist>
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-slate-700">
                Labours Used
              </span>
              <input
                type="number"
                min="0"
                placeholder="e.g. 10 labours"
                value={labourCount}
                onChange={(e) => {
                  setLabourManual(true);
                  setLabourCount(e.target.value);
                }}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
              />
              {attendanceForDay.presentCount > 0 && (
                <span className="block text-[10px] text-emerald-700">
                  From attendance: {attendanceForDay.presentCount} present
                </span>
              )}
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-slate-700">
                Diesel Used (Litres)
              </span>
              <input
                type="number"
                step="0.1"
                min="0"
                placeholder="e.g. 120 L"
                value={dieselUsed}
                onChange={(e) => setDieselUsed(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
              />
            </label>
          </div>

          {/* 2. Raw Material Used & Output Produced side-by-side / stacked */}
          <div className="grid gap-5 lg:grid-cols-2">
            {/* Raw Material Used */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-xs font-bold text-slate-900">
                    Raw Material Used
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    e.g. Soling, Boulders, Raw Stone
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setInputs([
                      ...inputs,
                      { materialId: "", materialName: "", unitCode: "CM", qty: "" },
                    ])
                  }
                  className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-amber-800 hover:bg-amber-50"
                >
                  <Plus className="h-3 w-3" />
                  Add Raw Material
                </button>
              </div>

              <div className="space-y-2.5">
                {inputs.map((inp, idx) => {
                  const selectedMat = inp.materialId
                    ? rawMaterials.find((m) => m.id === inp.materialId)
                    : undefined;
                  const unitLabel = selectedMat?.unit.code || inp.unitCode || "CM";
                  return (
                    <div key={idx} className="flex items-start gap-2">
                      <div className="flex-1">
                        <MaterialAutocompleteInput
                          materials={rawMaterials}
                          selectedMaterialId={inp.materialId}
                          value={inp.materialName}
                          placeholder="Type raw material (e.g. Soling, Boulder)..."
                          className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                          onChange={({ materialId: nextId, materialName: nextName, material }) => {
                            const next = [...inputs];
                            next[idx] = {
                              ...next[idx],
                              materialId: nextId,
                              materialName: nextName,
                              ...(material?.unit?.code ? { unitCode: material.unit.code } : {}),
                            };
                            setInputs(next);
                          }}
                        />
                      </div>
                      <select
                        value={unitLabel}
                        disabled={Boolean(selectedMat)}
                        onChange={(e) => {
                          const next = [...inputs];
                          next[idx].unitCode = e.target.value;
                          setInputs(next);
                        }}
                        className="w-16 shrink-0 rounded-xl border border-slate-300 bg-white px-2 py-2 text-xs font-semibold disabled:bg-slate-100"
                      >
                        <option value="CM">CM</option>
                        <option value="TRIP">TRIP</option>
                        {unitLabel && !["CM", "TRIP"].includes(unitLabel) && (
                          <option value={unitLabel}>{unitLabel}</option>
                        )}
                      </select>
                      <input
                        type="number"
                        step="0.01"
                        min="0.01"
                        required
                        placeholder={`Qty (${unitLabel})`}
                        value={inp.qty}
                        onChange={(e) => {
                          const next = [...inputs];
                          next[idx].qty = e.target.value;
                          setInputs(next);
                        }}
                        className="w-28 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                      />
                      {inputs.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setInputs(inputs.filter((_, i) => i !== idx))
                          }
                          className="p-1.5 text-rose-500 hover:text-rose-700"
                          title="Remove line"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Finished Output Produced */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-xs font-bold text-slate-900">
                    Output Aggregates Produced
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    e.g. 6mm, 10mm, 20mm, 30mm, Dust, Sand
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setOutputs([
                      ...outputs,
                      { materialId: "", materialName: "", unitCode: "CM", qty: "" },
                    ])
                  }
                  className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-50"
                >
                  <Plus className="h-3 w-3" />
                  Add Aggregate Size
                </button>
              </div>

              <div className="space-y-2.5">
                {outputs.map((out, idx) => {
                  const selectedMat = out.materialId
                    ? fgMaterials.find((m) => m.id === out.materialId)
                    : undefined;
                  const unitLabel = selectedMat?.unit.code || out.unitCode || "CM";
                  return (
                    <div key={idx} className="flex items-start gap-2">
                      <div className="flex-1">
                        <MaterialAutocompleteInput
                          materials={fgMaterials}
                          selectedMaterialId={out.materialId}
                          value={out.materialName}
                          placeholder="Type aggregate (e.g. 6mm, 10mm, Dust)..."
                          className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                          onChange={({ materialId: nextId, materialName: nextName, material }) => {
                            const next = [...outputs];
                            next[idx] = {
                              ...next[idx],
                              materialId: nextId,
                              materialName: nextName,
                              ...(material?.unit?.code ? { unitCode: material.unit.code } : {}),
                            };
                            setOutputs(next);
                          }}
                        />
                      </div>
                      <select
                        value={unitLabel}
                        disabled={Boolean(selectedMat)}
                        onChange={(e) => {
                          const next = [...outputs];
                          next[idx].unitCode = e.target.value;
                          setOutputs(next);
                        }}
                        className="w-16 shrink-0 rounded-xl border border-slate-300 bg-white px-2 py-2 text-xs font-semibold disabled:bg-slate-100"
                      >
                        <option value="CM">CM</option>
                        <option value="TRIP">TRIP</option>
                        {unitLabel && !["CM", "TRIP"].includes(unitLabel) && (
                          <option value={unitLabel}>{unitLabel}</option>
                        )}
                      </select>
                      <input
                        type="number"
                        step="0.01"
                        min="0.01"
                        required
                        placeholder={`Qty (${unitLabel})`}
                        value={out.qty}
                        onChange={(e) => {
                          const next = [...outputs];
                          next[idx].qty = e.target.value;
                          setOutputs(next);
                        }}
                        className="w-28 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                      />
                      {outputs.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setOutputs(outputs.filter((_, i) => i !== idx))
                          }
                          className="p-1.5 text-rose-500 hover:text-rose-700"
                          title="Remove line"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Live Totals Strip */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-slate-50 px-4 py-3 text-xs">
            <div className="flex flex-wrap gap-6">
              <span>
                Total Raw Used:{" "}
                <strong className="font-mono text-slate-900">
                  {totalInputQty.toLocaleString("en-IN")} CM
                </strong>
              </span>
              <span>
                Total Production Output:{" "}
                <strong className="font-mono text-emerald-700">
                  {totalOutputQty.toLocaleString("en-IN")} CM
                </strong>
              </span>
              {liveYield && (
                <span>
                  Yield:{" "}
                  <strong className="font-mono text-slate-900">{liveYield}%</strong>
                </span>
              )}
            </div>
          </div>

          {/* 3. Extra Note */}
          <label className="block space-y-1.5">
            <span className="text-xs font-semibold text-slate-700">
              Daily Note / Extra Remarks (Optional)
            </span>
            <textarea
              rows={2}
              placeholder="e.g. Heavy rain today so production was lower, or jaw crusher belt changed..."
              value={dailyNote}
              onChange={(e) => setDailyNote(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
            />
          </label>

          {/* Footer */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
            {canManage ? (
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-teal-800">
                <input
                  type="checkbox"
                  checked={postImmediately}
                  onChange={(e) => setPostImmediately(e.target.checked)}
                />
                Update Raw &amp; Finished Inventory immediately on save
              </label>
            ) : (
              <span className="text-xs text-slate-500">
                Submits for manager approval &amp; stock posting
              </span>
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setView("past")}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <History className="h-4 w-4" />
                Past Production
              </button>
              <button
                type="submit"
                disabled={createMutation.isPending}
                className="rounded-xl bg-amber-600 px-6 py-2.5 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
              >
                {createMutation.isPending ? "Saving..." : "Save Production"}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Past Production History View */}
      {view === "past" && (
        <div className="space-y-5">
          {canCreate && (
            <div>
              <button
                type="button"
                onClick={() => setView("form")}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Back to Daily Entry
              </button>
            </div>
          )}

          {/* KPIs */}
          <div className="grid grid-cols-2 gap-4 md:grid-cols-5">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs font-medium text-slate-500">Posted Entries</p>
              <p className="mt-1 text-2xl font-bold text-slate-900">
                {s?.postedBatches ?? 0}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs font-medium text-slate-500">Pending Posting</p>
              <p className="mt-1 text-2xl font-bold text-amber-700">
                {s?.pendingApprovalBatches ?? 0}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs font-medium text-slate-500">Plant Hours</p>
              <p className="mt-1 text-2xl font-bold text-slate-900">
                {s?.totalRunningHours ?? "0.00"} h
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs font-medium text-slate-500">Total Raw Used</p>
              <p className="mt-1 text-2xl font-bold text-slate-900">
                {Number(s?.totalInputWeightMt ?? 0).toLocaleString("en-IN")} CM
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs font-medium text-slate-500">Total Output</p>
              <p className="mt-1 text-2xl font-bold text-emerald-700">
                {Number(s?.totalOutputWeightMt ?? 0).toLocaleString("en-IN")} CM
              </p>
            </div>
          </div>

          {/* Aggregate-wise Summary */}
          {(prodQ.data?.outputByMaterial ?? []).length > 0 && (
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <h2 className="mb-3 text-xs font-bold uppercase tracking-wide text-slate-500">
                Aggregate Size-wise Production Summary
              </h2>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
                {(prodQ.data?.outputByMaterial ?? []).map((item) => (
                  <div
                    key={`${item.code}-${item.unitCode}`}
                    className="rounded-lg border border-slate-100 bg-slate-50 p-3"
                  >
                    <p className="truncate text-xs font-medium text-slate-600">
                      {item.name}
                    </p>
                    <p className="mt-1 font-mono text-base font-bold text-slate-900">
                      {item.quantity.toLocaleString("en-IN")} {item.unitCode}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Production History Table */}
          <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-xs">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 font-semibold uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Date &amp; Ref</th>
                  <th className="px-4 py-3">Hours · Labour · Diesel · Supervisor</th>
                  <th className="px-4 py-3">Raw Material Used</th>
                  <th className="px-4 py-3">Output Produced</th>
                  <th className="px-4 py-3">Note</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {batches.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-slate-400">
                      No production entries logged yet.
                    </td>
                  </tr>
                ) : (
                  batches.map((b) => (
                    <tr key={b.id} className="hover:bg-slate-50/60">
                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-900">
                          {b.productionDate.slice(0, 10)}
                        </div>
                        <div className="font-mono text-[10px] text-slate-400">
                          {b.batchNumber}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-slate-700">
                        <div>
                          {Number(b.crusherRunningHours)} hrs · {b.labourCount} labours ·{" "}
                          {Number(b.dieselConsumedLitres)} L diesel
                        </div>
                        <div className="text-[11px] text-slate-500">
                          Supervisor: {b.supervisorName || "—"}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-slate-700">
                        {b.inputs.map((i) => (
                          <div key={i.id}>
                            {i.material.name}:{" "}
                            <strong className="font-mono">
                              {Number(i.quantityConsumed).toLocaleString("en-IN")}{" "}
                              {i.unitCode}
                            </strong>
                          </div>
                        ))}
                      </td>
                      <td className="px-4 py-3 text-slate-700">
                        {b.outputs.map((o) => (
                          <div key={o.id}>
                            {o.material.name}:{" "}
                            <strong className="font-mono text-emerald-700">
                              {Number(o.quantityProduced).toLocaleString("en-IN")}{" "}
                              {o.unitCode}
                            </strong>
                          </div>
                        ))}
                      </td>
                      <td className="px-4 py-3 max-w-[200px] text-slate-600">
                        {b.qualityRemarks || "—"}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                            b.status === "INVENTORY_POSTED"
                              ? "bg-emerald-100 text-emerald-700"
                              : b.status === "REVERSED"
                              ? "bg-red-100 text-red-700"
                              : "bg-amber-100 text-amber-800"
                          }`}
                        >
                          {b.status === "INVENTORY_POSTED" ? "POSTED" : b.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex flex-wrap justify-end gap-1.5">
                          <button
                            onClick={() => setDetailBatch(b)}
                            className="inline-flex items-center gap-1 rounded border border-slate-200 px-2 py-1 text-[11px] text-slate-700 hover:bg-slate-100"
                          >
                            <Eye className="h-3 w-3" />
                            View
                          </button>
                          {b.status === "DRAFT" && canCreate && (
                            <button
                              onClick={() =>
                                actionMutation.mutate({
                                  url: `/api/v1/crusher/production/batches/${b.id}/submit`,
                                })
                              }
                              className="rounded bg-slate-800 px-2 py-1 text-[11px] font-medium text-white hover:bg-slate-900"
                            >
                              Submit
                            </button>
                          )}
                          {(b.status === "SUBMITTED" || b.status === "REVIEWED") &&
                            canManage && (
                              <button
                                onClick={() =>
                                  actionMutation.mutate({
                                    url: `/api/v1/crusher/production/batches/${b.id}/transition`,
                                    body: { status: "APPROVED" },
                                  })
                                }
                                className="rounded bg-blue-600 px-2 py-1 text-[11px] font-medium text-white hover:bg-blue-700"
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
                              className="inline-flex items-center gap-1 rounded bg-emerald-600 px-2 py-1 text-[11px] font-medium text-white hover:bg-emerald-700"
                            >
                              <CheckCircle2 className="h-3 w-3" />
                              Post Stock
                            </button>
                          )}
                          {b.status === "INVENTORY_POSTED" && canManage && (
                            <button
                              onClick={() => setReverseTarget(b)}
                              className="inline-flex items-center gap-1 rounded border border-red-200 px-2 py-1 text-[11px] font-medium text-red-700 hover:bg-red-50"
                            >
                              <RotateCcw className="h-3 w-3" />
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
        </div>
      )}

      {/* Batch Detail Modal */}
      {detailBatch && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="max-h-[90vh] w-full max-w-2xl space-y-4 overflow-y-auto rounded-2xl bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                {detailBatch.batchNumber} — Production Details
              </h3>
              <button
                onClick={() => setDetailBatch(null)}
                className="text-xs text-slate-500 hover:text-slate-700"
              >
                Close
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3 rounded-xl bg-slate-50 p-3 text-xs sm:grid-cols-4">
              <div>
                <span className="text-slate-500">Date:</span>{" "}
                <strong>{detailBatch.productionDate.slice(0, 10)}</strong>
              </div>
              <div>
                <span className="text-slate-500">Hours:</span>{" "}
                <strong>{detailBatch.crusherRunningHours} h</strong>
              </div>
              <div>
                <span className="text-slate-500">Labours:</span>{" "}
                <strong>{detailBatch.labourCount}</strong>
              </div>
              <div>
                <span className="text-slate-500">Diesel:</span>{" "}
                <strong>{detailBatch.dieselConsumedLitres} L</strong>
              </div>
              <div className="col-span-2 sm:col-span-4">
                <span className="text-slate-500">Supervisor:</span>{" "}
                <strong>{detailBatch.supervisorName || "—"}</strong>
              </div>
              {detailBatch.qualityRemarks && (
                <div className="col-span-2 sm:col-span-4">
                  <span className="text-slate-500">Note:</span>{" "}
                  <span>{detailBatch.qualityRemarks}</span>
                </div>
              )}
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <h4 className="mb-1.5 text-xs font-semibold uppercase text-slate-500">
                  Raw Material Used
                </h4>
                <div className="space-y-1 text-xs">
                  {detailBatch.inputs.map((i) => (
                    <div
                      key={i.id}
                      className="flex justify-between rounded bg-slate-50 px-2.5 py-1.5"
                    >
                      <span>{i.material.name}</span>
                      <strong className="font-mono">
                        {i.quantityConsumed} {i.unitCode}
                      </strong>
                    </div>
                  ))}
                </div>
              </div>
              <div>
                <h4 className="mb-1.5 text-xs font-semibold uppercase text-slate-500">
                  Output Produced
                </h4>
                <div className="space-y-1 text-xs">
                  {detailBatch.outputs.map((o) => (
                    <div
                      key={o.id}
                      className="flex justify-between rounded bg-emerald-50 px-2.5 py-1.5"
                    >
                      <span>{o.material.name}</span>
                      <strong className="font-mono text-emerald-800">
                        {o.quantityProduced} {o.unitCode}
                      </strong>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Reversal Modal */}
      {reverseTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md space-y-4 rounded-2xl bg-white p-6 shadow-xl">
            <h3 className="text-base font-bold text-red-700">
              Reverse Production ({reverseTarget.batchNumber})
            </h3>
            <p className="text-xs text-slate-600">
              This restores raw materials back to Raw Material Inventory and deducts produced aggregates from Finished Goods Inventory.
            </p>
            <textarea
              rows={3}
              value={reverseReason}
              onChange={(e) => setReverseReason(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              placeholder="Explain reason for reversing..."
            />
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setReverseTarget(null)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs text-slate-700"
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
                className="rounded-lg bg-red-600 px-4 py-2 text-xs font-medium text-white hover:bg-red-700 disabled:opacity-50"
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
    <CrusherShell title="Crusher Production">
      {(user) => (
        <ProductionContent
          canCreate={hasCrusherPermission(user.permissions, "production", "create")}
          canManage={hasCrusherPermission(user.permissions, "production", "manage")}
        />
      )}
    </CrusherShell>
  );
}
