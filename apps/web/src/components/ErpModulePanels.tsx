"use client";

import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, CheckCircle2, Plus, X } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { MotionCard, RippleButton } from "@/motion";

function useOrgMaster() {
  return useQuery<{
    departments: Array<{ id: string; code: string; name: string }>;
    branches: Array<{ id: string; code: string; name: string }>;
    legalEntities: Array<{ id: string; code: string; name: string; gstin: string | null }>;
    financialYears: Array<{ id: string; code: string; isCurrent: boolean }>;
  }>({
    queryKey: ["org", "overview"],
    queryFn: () => apiFetch("/api/v1/org/overview"),
  });
}

export function ProjectsTabPanel() {
  const queryClient = useQueryClient();
  const [projectId, setProjectId] = useState("");
  const [warehouseId, setWarehouseId] = useState("");
  const [workSummary, setWorkSummary] = useState("");
  const [labourCount, setLabourCount] = useState("10");

  const { data: projects = [] } = useQuery<
    Array<{
      id: string;
      code: string;
      name: string;
      department: { code: string };
    }>
  >({
    queryKey: ["projects"],
    queryFn: () => apiFetch("/api/v1/projects"),
  });

  const { data: warehouses = [] } = useQuery<
    Array<{ id: string; code: string; name: string }>
  >({
    queryKey: ["warehouses"],
    queryFn: () => apiFetch("/api/v1/inventory/warehouses"),
  });

  const { data: dprs = [] } = useQuery<
    Array<{
      id: string;
      reportDate: string;
      status: string;
      workSummary: string;
      labourCount: number;
      project: { code: string; name: string };
    }>
  >({
    queryKey: ["dpr"],
    queryFn: () => apiFetch("/api/v1/projects/dprs"),
  });

  const submitDpr = useMutation({
    mutationFn: () =>
      apiFetch("/api/v1/projects/dprs", {
        method: "POST",
        body: JSON.stringify({
          projectId,
          warehouseId,
          reportDate: new Date().toISOString().slice(0, 10),
          workSummary,
          labourCount: Number(labourCount) || 0,
          usages: [],
        }),
      }),
    onSuccess: () => {
      setWorkSummary("");
      queryClient.invalidateQueries({ queryKey: ["dpr"] });
    },
  });

  const approveDpr = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/api/v1/projects/dprs/${id}/approve`, { method: "POST" }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["dpr"] }),
  });

  return (
    <div className="space-y-6">
      <DepartmentProjectsPanel />

      <MotionCard className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <h2 className="mb-4 text-sm font-semibold text-[#0B1426]">
          Submit Daily Progress Report (DPR)
        </h2>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submitDpr.mutate();
          }}
          className="grid gap-4 sm:grid-cols-2"
        >
          <select
            value={projectId}
            onChange={(e) => setProjectId(e.target.value)}
            required
            className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 text-xs"
          >
            <option value="">Select project...</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.code} — {p.name} ({p.department.code})
              </option>
            ))}
          </select>

          <select
            value={warehouseId}
            onChange={(e) => setWarehouseId(e.target.value)}
            required
            className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 text-xs"
          >
            <option value="">Select site warehouse...</option>
            {warehouses.map((w) => (
              <option key={w.id} value={w.id}>
                {w.code} — {w.name}
              </option>
            ))}
          </select>

          <textarea
            rows={2}
            required
            value={workSummary}
            onChange={(e) => setWorkSummary(e.target.value)}
            placeholder="Work summary..."
            className="rounded-lg border border-slate-300 p-3 text-xs sm:col-span-2"
          />

          <input
            type="number"
            min={0}
            value={labourCount}
            onChange={(e) => setLabourCount(e.target.value)}
            placeholder="Labour count"
            className="min-h-[40px] rounded-lg border border-slate-300 px-3 text-xs"
          />

          <RippleButton type="submit" disabled={submitDpr.isPending} className="text-xs">
            {submitDpr.isPending ? "Submitting..." : "Submit DPR"}
          </RippleButton>
        </form>
      </MotionCard>

      <MotionCard
        index={1}
        className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs"
      >
        <h2 className="mb-3 text-sm font-semibold text-[#0B1426]">
          Recent DPRs ({dprs.length})
        </h2>
        {dprs.length === 0 ? (
          <p className="text-xs text-slate-500">No DPR entries recorded yet.</p>
        ) : (
          <div className="divide-y divide-slate-100 text-xs">
            {dprs.map((d) => (
              <div key={d.id} className="flex items-center justify-between py-2.5">
                <div>
                  <p className="font-semibold text-slate-900">
                    {d.project.code} — {d.project.name}
                  </p>
                  <p className="text-slate-600">{d.workSummary}</p>
                </div>
                {d.status === "SUBMITTED" ? (
                  <button
                    type="button"
                    onClick={() => approveDpr.mutate(d.id)}
                    className="inline-flex items-center gap-1 rounded-lg bg-sky-500 px-3 py-1.5 font-medium text-white"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Approve
                  </button>
                ) : (
                  <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-medium text-slate-600">
                    {d.status}
                  </span>
                )}
              </div>
            ))}
          </div>
        )}
      </MotionCard>
    </div>
  );
}

export function DepartmentProjectsPanel({
  deptCode,
}: {
  deptCode?: "CIVIL" | "ELECTRICAL";
}) {
  const queryClient = useQueryClient();
  const { data: org } = useOrgMaster();
  const [showAdd, setShowAdd] = useState(false);
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [budgetAmount, setBudgetAmount] = useState("");
  const [selectedDeptId, setSelectedDeptId] = useState("");

  const { data: projects = [] } = useQuery<
    Array<{
      id: string;
      code: string;
      name: string;
      status: string;
      budgetAmount: string;
      department: { code: string; name: string };
    }>
  >({
    queryKey: ["projects"],
    queryFn: () => apiFetch("/api/v1/projects"),
  });

  const createProject = useMutation({
    mutationFn: () => {
      const dept = deptCode
        ? org?.departments.find((d) => d.code === deptCode)
        : org?.departments.find((d) => d.id === selectedDeptId) ?? org?.departments[0];
      const branch = org?.branches[0];
      return apiFetch("/api/v1/projects", {
        method: "POST",
        body: JSON.stringify({
          departmentId: dept?.id,
          branchId: branch?.id,
          code,
          name,
          budgetAmount,
        }),
      });
    },
    onSuccess: () => {
      setCode("");
      setName("");
      setBudgetAmount("");
      setShowAdd(false);
      queryClient.invalidateQueries({ queryKey: ["projects"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard"] });
    },
  });

  const filtered = deptCode
    ? projects.filter((p) => p.department.code === deptCode)
    : projects;

  return (
    <MotionCard className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-sm font-semibold text-[#0B1426]">
          {deptCode ? `${deptCode} Department Projects` : "All Projects"} (
          {filtered.length})
        </h2>
        <button
          type="button"
          onClick={() => setShowAdd((v) => !v)}
          className="inline-flex items-center gap-1 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500"
        >
          <Plus className="h-3.5 w-3.5" />
          Add Project
        </button>
      </div>

      {showAdd && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createProject.mutate();
          }}
          className="mb-4 grid gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:grid-cols-4"
        >
          {!deptCode && (
            <select
              value={selectedDeptId}
              onChange={(e) => setSelectedDeptId(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
            >
              {(org?.departments ?? []).map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          )}
          <input
            type="text"
            required
            placeholder="Code (e.g. CIV-006)"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
          />
          <input
            type="text"
            required
            placeholder="Project Name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
          />
          <input
            type="number"
            required
            placeholder="Budget (₹)"
            value={budgetAmount}
            onChange={(e) => setBudgetAmount(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
          />
          <RippleButton type="submit" disabled={createProject.isPending} className="text-xs">
            Save Project
          </RippleButton>
        </form>
      )}

      {filtered.length === 0 ? (
        <p className="text-xs text-slate-500">No projects found.</p>
      ) : (
        <div className="divide-y divide-slate-100 text-xs">
          {filtered.map((p) => (
            <div key={p.id} className="flex items-center justify-between py-2.5">
              <div>
                <p className="font-semibold text-slate-900">
                  {p.code} — {p.name}
                </p>
                <p className="text-slate-500">
                  {p.department.name} · Status: {p.status}
                </p>
              </div>
              <span className="font-mono font-semibold text-slate-900">
                ₹{Number(p.budgetAmount).toLocaleString("en-IN")}
              </span>
            </div>
          ))}
        </div>
      )}
    </MotionCard>
  );
}

export function InventoryTabPanel() {
  const queryClient = useQueryClient();
  const [showAddMat, setShowAddMat] = useState(false);
  const [matCode, setMatCode] = useState("");
  const [matName, setMatName] = useState("");
  const [unitId, setUnitId] = useState("");
  const [reorderLevel, setReorderLevel] = useState("100");

  const [showMove, setShowMove] = useState(false);
  const [mvWarehouseId, setMvWarehouseId] = useState("");
  const [mvMaterialId, setMvMaterialId] = useState("");
  const [mvType, setMvType] = useState<"IN" | "OUT">("IN");
  const [mvQty, setMvQty] = useState("");

  const { data: balances = [] } = useQuery<
    Array<{
      id: string;
      quantityOnHand: string;
      warehouse: { code: string; name: string };
      material: { code: string; name: string; unit: { code: string } };
    }>
  >({
    queryKey: ["inventory"],
    queryFn: () => apiFetch("/api/v1/inventory/balances"),
  });

  const { data: units = [] } = useQuery<Array<{ id: string; code: string; name: string }>>({
    queryKey: ["units"],
    queryFn: () => apiFetch("/api/v1/inventory/units"),
  });

  const { data: warehouses = [] } = useQuery<Array<{ id: string; code: string; name: string }>>({
    queryKey: ["warehouses"],
    queryFn: () => apiFetch("/api/v1/inventory/warehouses"),
  });

  const { data: materials = [] } = useQuery<Array<{ id: string; code: string; name: string }>>({
    queryKey: ["materials"],
    queryFn: () => apiFetch("/api/v1/inventory/materials"),
  });

  const { data: transfers = [] } = useQuery<
    Array<{
      id: string;
      status: string;
      fromDept: { code: string };
      toDept: { code: string };
    }>
  >({
    queryKey: ["transfers"],
    queryFn: () => apiFetch("/api/v1/transfers"),
  });

  const createMaterial = useMutation({
    mutationFn: () =>
      apiFetch("/api/v1/inventory/materials", {
        method: "POST",
        body: JSON.stringify({
          unitId: unitId || units[0]?.id,
          code: matCode,
          name: matName,
          reorderLevel,
        }),
      }),
    onSuccess: () => {
      setMatCode("");
      setMatName("");
      setShowAddMat(false);
      queryClient.invalidateQueries({ queryKey: ["materials"] });
    },
  });

  const postMovement = useMutation({
    mutationFn: () =>
      apiFetch("/api/v1/inventory/movements", {
        method: "POST",
        body: JSON.stringify({
          warehouseId: mvWarehouseId || warehouses[0]?.id,
          materialId: mvMaterialId || materials[0]?.id,
          movementType: mvType,
          quantityDelta: mvType === "OUT" ? `-${mvQty}` : mvQty,
          referenceType: "MANUAL_ENTRY",
          referenceId: `ADM-${Date.now()}`,
        }),
      }),
    onSuccess: () => {
      setMvQty("");
      setShowMove(false);
      queryClient.invalidateQueries({ queryKey: ["inventory"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard"] });
    },
  });

  const transition = useMutation({
    mutationFn: ({ id, action }: { id: string; action: "approve" | "dispatch" | "receive" }) =>
      apiFetch(`/api/v1/transfers/${id}/${action}`, { method: "POST" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["transfers"] });
      queryClient.invalidateQueries({ queryKey: ["inventory"] });
    },
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setShowAddMat((v) => !v)}
          className="inline-flex items-center gap-1 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white"
        >
          <Plus className="h-3.5 w-3.5" /> Add Material
        </button>
        <button
          type="button"
          onClick={() => setShowMove((v) => !v)}
          className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white"
        >
          <Plus className="h-3.5 w-3.5" /> Record Stock In/Out
        </button>
      </div>

      {showAddMat && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createMaterial.mutate();
          }}
          className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-5"
        >
          <input
            type="text"
            required
            placeholder="Code (e.g. STEEL-12MM)"
            value={matCode}
            onChange={(e) => setMatCode(e.target.value)}
            className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
          />
          <input
            type="text"
            required
            placeholder="Material Name"
            value={matName}
            onChange={(e) => setMatName(e.target.value)}
            className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
          />
          <select
            value={unitId}
            onChange={(e) => setUnitId(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
          >
            {units.map((u) => (
              <option key={u.id} value={u.id}>
                {u.code} — {u.name}
              </option>
            ))}
          </select>
          <input
            type="number"
            required
            placeholder="Reorder Level"
            value={reorderLevel}
            onChange={(e) => setReorderLevel(e.target.value)}
            className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
          />
          <RippleButton type="submit" className="text-xs">Save Material</RippleButton>
        </form>
      )}

      {showMove && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            postMovement.mutate();
          }}
          className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-5"
        >
          <select
            value={mvWarehouseId}
            onChange={(e) => setMvWarehouseId(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
          >
            {warehouses.map((w) => (
              <option key={w.id} value={w.id}>
                {w.code} — {w.name}
              </option>
            ))}
          </select>
          <select
            value={mvMaterialId}
            onChange={(e) => setMvMaterialId(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
          >
            {materials.map((m) => (
              <option key={m.id} value={m.id}>
                {m.code} — {m.name}
              </option>
            ))}
          </select>
          <select
            value={mvType}
            onChange={(e) => setMvType(e.target.value as "IN" | "OUT")}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
          >
            <option value="IN">Stock IN (+)</option>
            <option value="OUT">Stock OUT (-)</option>
          </select>
          <input
            type="number"
            step="0.01"
            required
            placeholder="Quantity"
            value={mvQty}
            onChange={(e) => setMvQty(e.target.value)}
            className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
          />
          <RippleButton type="submit" className="text-xs">Post Stock</RippleButton>
        </form>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <MotionCard className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <h2 className="mb-3 text-sm font-semibold text-[#0B1426]">
            Stock Balances ({balances.length})
          </h2>
          <div className="divide-y divide-slate-100 text-xs">
            {balances.map((b) => (
              <div key={b.id} className="flex items-center justify-between py-2.5">
                <div>
                  <p className="font-semibold">
                    {b.material.code} — {b.material.name}
                  </p>
                  <p className="text-slate-500">{b.warehouse.name}</p>
                </div>
                <span className="font-mono font-semibold text-slate-900">
                  {b.quantityOnHand} {b.material.unit.code}
                </span>
              </div>
            ))}
          </div>
        </MotionCard>

        <MotionCard index={1} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <h2 className="mb-3 text-sm font-semibold text-[#0B1426]">
            Inter-Department Transfers ({transfers.length})
          </h2>
          {transfers.length === 0 ? (
            <p className="text-xs text-slate-500">No transfers recorded.</p>
          ) : (
            <div className="divide-y divide-slate-100 text-xs">
              {transfers.map((t) => (
                <div key={t.id} className="flex items-center justify-between py-2.5">
                  <div>
                    <p className="font-semibold">
                      {t.fromDept.code} → {t.toDept.code}
                    </p>
                    <p className="text-slate-500">Status: {t.status}</p>
                  </div>
                  <div className="flex gap-2">
                    {t.status === "REQUESTED" && (
                      <button
                        type="button"
                        onClick={() => transition.mutate({ id: t.id, action: "approve" })}
                        className="rounded-lg bg-[#0B1426] px-2.5 py-1 text-white"
                      >
                        Approve
                      </button>
                    )}
                    {t.status === "APPROVED" && (
                      <button
                        type="button"
                        onClick={() => transition.mutate({ id: t.id, action: "dispatch" })}
                        className="rounded-lg bg-sky-500 px-2.5 py-1 text-white"
                      >
                        Dispatch
                      </button>
                    )}
                    {t.status === "IN_TRANSIT" && (
                      <button
                        type="button"
                        onClick={() => transition.mutate({ id: t.id, action: "receive" })}
                        className="rounded-lg bg-emerald-600 px-2.5 py-1 text-white"
                      >
                        Receive
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </MotionCard>
      </div>
    </div>
  );
}

export function CrusherTabPanel() {
  const queryClient = useQueryClient();
  const [showAdd, setShowAdd] = useState(false);
  const [warehouseId, setWarehouseId] = useState("");
  const [materialId, setMaterialId] = useState("");
  const [ticketNumber, setTicketNumber] = useState("");
  const [vehicleNumber, setVehicleNumber] = useState("");
  const [tareWeight, setTareWeight] = useState("");

  const { data: warehouses = [] } = useQuery<Array<{ id: string; code: string; name: string }>>({
    queryKey: ["warehouses"],
    queryFn: () => apiFetch("/api/v1/inventory/warehouses"),
  });

  const { data: materials = [] } = useQuery<Array<{ id: string; code: string; name: string }>>({
    queryKey: ["materials"],
    queryFn: () => apiFetch("/api/v1/inventory/materials"),
  });

  const { data: tickets = [] } = useQuery<
    Array<{
      id: string;
      ticketNumber: string;
      vehicleNumber: string;
      netWeight: string | null;
      tareWeight: string;
      status: string;
      material: { code: string; name: string };
    }>
  >({
    queryKey: ["crusher"],
    queryFn: () => apiFetch("/api/v1/crusher/tickets"),
  });

  const createWeighIn = useMutation({
    mutationFn: () =>
      apiFetch("/api/v1/crusher/tickets", {
        method: "POST",
        body: JSON.stringify({
          warehouseId: warehouseId || warehouses[0]?.id,
          materialId: materialId || materials[0]?.id,
          ticketNumber,
          vehicleNumber,
          tareWeight,
        }),
      }),
    onSuccess: () => {
      setTicketNumber("");
      setVehicleNumber("");
      setTareWeight("");
      setShowAdd(false);
      queryClient.invalidateQueries({ queryKey: ["crusher"] });
    },
  });

  return (
    <MotionCard className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-sm font-semibold text-[#0B1426]">
          Stone Crusher · Weighbridge & Dispatches ({tickets.length})
        </h2>
        <button
          type="button"
          onClick={() => setShowAdd((v) => !v)}
          className="inline-flex items-center gap-1 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white"
        >
          <Plus className="h-3.5 w-3.5" /> New Weigh-In Ticket
        </button>
      </div>

      {showAdd && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createWeighIn.mutate();
          }}
          className="mb-4 grid gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:grid-cols-3"
        >
          <select
            value={warehouseId}
            onChange={(e) => setWarehouseId(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
          >
            {warehouses.map((w) => (
              <option key={w.id} value={w.id}>{w.code} — {w.name}</option>
            ))}
          </select>
          <select
            value={materialId}
            onChange={(e) => setMaterialId(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
          >
            {materials.map((m) => (
              <option key={m.id} value={m.id}>{m.code} — {m.name}</option>
            ))}
          </select>
          <input
            type="text"
            required
            placeholder="Ticket # (e.g. WB-26-002)"
            value={ticketNumber}
            onChange={(e) => setTicketNumber(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
          />
          <input
            type="text"
            required
            placeholder="Vehicle # (e.g. KA01AK1024)"
            value={vehicleNumber}
            onChange={(e) => setVehicleNumber(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
          />
          <input
            type="number"
            step="0.01"
            required
            placeholder="Tare Weight (MT)"
            value={tareWeight}
            onChange={(e) => setTareWeight(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
          />
          <RippleButton type="submit" className="text-xs">Create Weigh-In</RippleButton>
        </form>
      )}

      <div className="divide-y divide-slate-100 text-xs">
        {tickets.map((t) => (
          <div key={t.id} className="flex items-center justify-between py-2.5">
            <div>
              <p className="font-semibold">
                {t.ticketNumber} · {t.vehicleNumber}
              </p>
              <p className="text-slate-500">
                {t.material.code} — {t.material.name}
              </p>
            </div>
            <div className="text-right font-mono">
              <p>Net: {t.netWeight ?? `Tare ${t.tareWeight}`}</p>
              <p className="text-slate-500">{t.status}</p>
            </div>
          </div>
        ))}
      </div>
    </MotionCard>
  );
}

export function FinanceTabPanel() {
  const queryClient = useQueryClient();
  const [showAddInv, setShowAddInv] = useState(false);
  const [customerName, setCustomerName] = useState("");
  const [subtotal, setSubtotal] = useState("");
  const [taxConfigId, setTaxConfigId] = useState("");

  const { data: taxes = [] } = useQuery<Array<{ id: string; code: string; name: string }>>({
    queryKey: ["taxes"],
    queryFn: () => apiFetch("/api/v1/finance/tax-configs"),
  });

  const { data: invoices = [] } = useQuery<
    Array<{
      id: string;
      invoiceNumber: string;
      customerName: string;
      totalAmount: string;
      paidAmount: string;
      status: string;
    }>
  >({
    queryKey: ["finance"],
    queryFn: () => apiFetch("/api/v1/finance/invoices"),
  });

  const { data: approvals = [] } = useQuery<
    Array<{ id: string; resource: string; amount: string; status: string }>
  >({
    queryKey: ["approvals"],
    queryFn: () => apiFetch("/api/v1/approvals"),
  });

  const issueInvoice = useMutation({
    mutationFn: () =>
      apiFetch("/api/v1/finance/invoices", {
        method: "POST",
        body: JSON.stringify({
          sequenceCode: "DEFAULT",
          taxConfigId: taxConfigId || taxes[0]?.id,
          customerName,
          subtotal,
        }),
      }),
    onSuccess: () => {
      setCustomerName("");
      setSubtotal("");
      setShowAddInv(false);
      queryClient.invalidateQueries({ queryKey: ["finance"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard"] });
    },
  });

  const decide = useMutation({
    mutationFn: ({ id, decision }: { id: string; decision: "APPROVED" | "REJECTED" }) =>
      apiFetch(`/api/v1/approvals/${id}/decide`, {
        method: "POST",
        body: JSON.stringify({ decision }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["approvals"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard"] });
    },
  });

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <MotionCard className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-[#0B1426]">
            Invoices ({invoices.length})
          </h2>
          <button
            type="button"
            onClick={() => setShowAddInv((v) => !v)}
            className="inline-flex items-center gap-1 rounded-lg bg-teal-700 px-3 py-1 text-xs font-semibold text-white"
          >
            <Plus className="h-3.5 w-3.5" /> Issue Invoice
          </button>
        </div>

        {showAddInv && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              issueInvoice.mutate();
            }}
            className="mb-4 grid gap-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3 sm:grid-cols-2"
          >
            <input
              type="text"
              required
              placeholder="Customer Name"
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
            />
            <input
              type="number"
              required
              placeholder="Subtotal (₹)"
              value={subtotal}
              onChange={(e) => setSubtotal(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
            />
            <select
              value={taxConfigId}
              onChange={(e) => setTaxConfigId(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
            >
              {taxes.map((t) => (
                <option key={t.id} value={t.id}>{t.code} — {t.name}</option>
              ))}
            </select>
            <RippleButton type="submit" className="text-xs">Create Invoice</RippleButton>
          </form>
        )}

        <div className="divide-y divide-slate-100 text-xs">
          {invoices.map((inv) => (
            <div key={inv.id} className="flex items-center justify-between py-2.5">
              <div>
                <p className="font-mono font-semibold">{inv.invoiceNumber}</p>
                <p className="text-slate-500">{inv.customerName}</p>
              </div>
              <div className="text-right font-mono">
                <p>₹{Number(inv.totalAmount).toLocaleString("en-IN")}</p>
                <p className="text-slate-500">{inv.status}</p>
              </div>
            </div>
          ))}
        </div>
      </MotionCard>

      <MotionCard index={1} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <h2 className="mb-3 text-sm font-semibold text-[#0B1426]">
          Approval Queue ({approvals.length})
        </h2>
        <div className="divide-y divide-slate-100 text-xs">
          {approvals.map((a) => (
            <div key={a.id} className="flex items-center justify-between py-2.5">
              <div>
                <p className="font-semibold">
                  {a.resource} · ₹{Number(a.amount).toLocaleString("en-IN")}
                </p>
                <p className="text-slate-500">{a.status}</p>
              </div>
              {a.status === "PENDING" && (
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => decide.mutate({ id: a.id, decision: "APPROVED" })}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-white"
                  >
                    <Check className="h-3 w-3" /> Approve
                  </button>
                  <button
                    type="button"
                    onClick={() => decide.mutate({ id: a.id, decision: "REJECTED" })}
                    className="inline-flex items-center gap-1 rounded-lg border border-red-200 px-2.5 py-1 text-red-600"
                  >
                    <X className="h-3 w-3" /> Reject
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      </MotionCard>
    </div>
  );
}

export function ProcurementTabPanel() {
  const queryClient = useQueryClient();
  const [showAddVendor, setShowAddVendor] = useState(false);
  const [vCode, setVCode] = useState("");
  const [vName, setVName] = useState("");

  const { data: pos = [] } = useQuery<
    Array<{
      id: string;
      poNumber: string;
      orderedQty: string;
      receivedQty: string;
      unitPrice: string;
      status: string;
      vendor: { name: string };
      material: { code: string; name: string };
    }>
  >({
    queryKey: ["procurement", "pos"],
    queryFn: () => apiFetch("/api/v1/procurement/purchase-orders"),
  });

  const createVendor = useMutation({
    mutationFn: () =>
      apiFetch("/api/v1/procurement/vendors", {
        method: "POST",
        body: JSON.stringify({ code: vCode, name: vName }),
      }),
    onSuccess: () => {
      setVCode("");
      setVName("");
      setShowAddVendor(false);
      queryClient.invalidateQueries({ queryKey: ["procurement"] });
    },
  });

  return (
    <MotionCard className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-sm font-semibold text-[#0B1426]">
          Purchase Orders & Vendors ({pos.length})
        </h2>
        <button
          type="button"
          onClick={() => setShowAddVendor((v) => !v)}
          className="inline-flex items-center gap-1 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white"
        >
          <Plus className="h-3.5 w-3.5" /> Add Vendor
        </button>
      </div>

      {showAddVendor && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createVendor.mutate();
          }}
          className="mb-4 grid gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:grid-cols-3"
        >
          <input
            type="text"
            required
            placeholder="Vendor Code"
            value={vCode}
            onChange={(e) => setVCode(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
          />
          <input
            type="text"
            required
            placeholder="Vendor Name"
            value={vName}
            onChange={(e) => setVName(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
          />
          <RippleButton type="submit" className="text-xs">Save Vendor</RippleButton>
        </form>
      )}

      {pos.length === 0 ? (
        <p className="text-xs text-slate-500">No purchase orders yet.</p>
      ) : (
        <div className="divide-y divide-slate-100 text-xs">
          {pos.map((po) => (
            <div key={po.id} className="flex items-center justify-between py-2.5">
              <div>
                <p className="font-semibold">
                  {po.poNumber} · {po.vendor.name}
                </p>
                <p className="text-slate-500">
                  {po.material.code} — {po.material.name}
                </p>
              </div>
              <div className="text-right font-mono">
                <p>
                  {po.receivedQty}/{po.orderedQty} @ ₹{po.unitPrice}
                </p>
                <p className="text-slate-500">{po.status}</p>
              </div>
            </div>
          ))}
        </div>
      )}
    </MotionCard>
  );
}

export function PartiesTabPanel({ type }: { type: "customer" | "supplier" }) {
  const queryClient = useQueryClient();
  const [showAdd, setShowAdd] = useState(false);
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [gstin, setGstin] = useState("");

  const { data: parties = [] } = useQuery<
    Array<{
      id: string;
      code: string;
      name: string;
      phone: string | null;
      gstin: string | null;
      creditLimit: string;
    }>
  >({
    queryKey: ["parties", type],
    queryFn: () => apiFetch(`/api/v1/parties?type=${type}`),
  });

  const createParty = useMutation({
    mutationFn: () =>
      apiFetch("/api/v1/parties", {
        method: "POST",
        body: JSON.stringify({
          code,
          name,
          isCustomer: type === "customer",
          isSupplier: type === "supplier",
          phone: phone || undefined,
          gstin: gstin || undefined,
        }),
      }),
    onSuccess: () => {
      setCode("");
      setName("");
      setPhone("");
      setGstin("");
      setShowAdd(false);
      queryClient.invalidateQueries({ queryKey: ["parties", type] });
    },
  });

  return (
    <MotionCard className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-sm font-semibold text-[#0B1426] capitalize">
          {type}s ({parties.length})
        </h2>
        <button
          type="button"
          onClick={() => setShowAdd((v) => !v)}
          className="inline-flex items-center gap-1 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white capitalize"
        >
          <Plus className="h-3.5 w-3.5" /> Add {type}
        </button>
      </div>

      {showAdd && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createParty.mutate();
          }}
          className="mb-4 grid gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:grid-cols-5"
        >
          <input
            type="text"
            required
            placeholder="Code"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
          />
          <input
            type="text"
            required
            placeholder="Business Name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
          />
          <input
            type="text"
            placeholder="Phone"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
          />
          <input
            type="text"
            placeholder="GSTIN (optional)"
            value={gstin}
            onChange={(e) => setGstin(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
          />
          <RippleButton type="submit" className="text-xs">Save</RippleButton>
        </form>
      )}

      <div className="divide-y divide-slate-100 text-xs">
        {parties.map((p) => (
          <div key={p.id} className="flex items-center justify-between py-2.5">
            <div>
              <p className="font-semibold">
                {p.code} — {p.name}
              </p>
              <p className="text-slate-500">
                GSTIN: {p.gstin || "N/A"} · Phone: {p.phone || "N/A"}
              </p>
            </div>
            <span className="font-mono text-slate-700">
              Limit: ₹{Number(p.creditLimit).toLocaleString("en-IN")}
            </span>
          </div>
        ))}
      </div>
    </MotionCard>
  );
}

export function ExpensesTabPanel() {
  const queryClient = useQueryClient();
  const [showAdd, setShowAdd] = useState(false);
  const [category, setCategory] = useState("Fuel");
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [departmentCode, setDepartmentCode] = useState("CIVIL");

  const { data: expenses = [] } = useQuery<
    Array<{
      id: string;
      category: string;
      description: string;
      amount: string;
      expenseDate: string;
      departmentCode: string | null;
    }>
  >({
    queryKey: ["expenses"],
    queryFn: () => apiFetch("/api/v1/expenses"),
  });

  const createExpense = useMutation({
    mutationFn: () =>
      apiFetch("/api/v1/expenses", {
        method: "POST",
        body: JSON.stringify({
          category,
          description,
          amount,
          expenseDate: new Date().toISOString().slice(0, 10),
          departmentCode,
        }),
      }),
    onSuccess: () => {
      setDescription("");
      setAmount("");
      setShowAdd(false);
      queryClient.invalidateQueries({ queryKey: ["expenses"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard"] });
    },
  });

  return (
    <MotionCard className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-sm font-semibold text-[#0B1426]">
          Department & Site Expenses ({expenses.length})
        </h2>
        <button
          type="button"
          onClick={() => setShowAdd((v) => !v)}
          className="inline-flex items-center gap-1 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white"
        >
          <Plus className="h-3.5 w-3.5" /> Add Expense
        </button>
      </div>

      {showAdd && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createExpense.mutate();
          }}
          className="mb-4 grid gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:grid-cols-5"
        >
          <input
            type="text"
            required
            placeholder="Category (e.g. Fuel, Labour)"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
          />
          <input
            type="text"
            required
            placeholder="Description"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
          />
          <input
            type="number"
            required
            placeholder="Amount (₹)"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
          />
          <select
            value={departmentCode}
            onChange={(e) => setDepartmentCode(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
          >
            <option value="CIVIL">Civil</option>
            <option value="ELECTRICAL">Electrical</option>
            <option value="CRUSHER">Crusher</option>
          </select>
          <RippleButton type="submit" className="text-xs">Save Expense</RippleButton>
        </form>
      )}

      <div className="divide-y divide-slate-100 text-xs">
        {expenses.map((ex) => (
          <div key={ex.id} className="flex items-center justify-between py-2.5">
            <div>
              <p className="font-semibold">
                {ex.category} · {ex.description}
              </p>
              <p className="text-slate-500">
                Dept: {ex.departmentCode || "GENERAL"} · {ex.expenseDate.slice(0, 10)}
              </p>
            </div>
            <span className="font-mono font-semibold text-rose-600">
              ₹{Number(ex.amount).toLocaleString("en-IN")}
            </span>
          </div>
        ))}
      </div>
    </MotionCard>
  );
}

export function FleetTabPanel() {
  const queryClient = useQueryClient();
  const [showAddVeh, setShowAddVeh] = useState(false);
  const [regNo, setRegNo] = useState("");
  const [model, setModel] = useState("");

  const [showAddMach, setShowAddMach] = useState(false);
  const [machCode, setMachCode] = useState("");
  const [machName, setMachName] = useState("");

  const { data: vehicles = [] } = useQuery<
    Array<{ id: string; registrationNo: string; model: string; status: string }>
  >({
    queryKey: ["fleet", "vehicles"],
    queryFn: () => apiFetch("/api/v1/fleet/vehicles"),
  });

  const { data: machinery = [] } = useQuery<
    Array<{ id: string; code: string; name: string; status: string }>
  >({
    queryKey: ["fleet", "machinery"],
    queryFn: () => apiFetch("/api/v1/fleet/machinery"),
  });

  const addVehicle = useMutation({
    mutationFn: () =>
      apiFetch("/api/v1/fleet/vehicles", {
        method: "POST",
        body: JSON.stringify({ registrationNo: regNo, model }),
      }),
    onSuccess: () => {
      setRegNo("");
      setModel("");
      setShowAddVeh(false);
      queryClient.invalidateQueries({ queryKey: ["fleet", "vehicles"] });
    },
  });

  const addMachinery = useMutation({
    mutationFn: () =>
      apiFetch("/api/v1/fleet/machinery", {
        method: "POST",
        body: JSON.stringify({ code: machCode, name: machName }),
      }),
    onSuccess: () => {
      setMachCode("");
      setMachName("");
      setShowAddMach(false);
      queryClient.invalidateQueries({ queryKey: ["fleet", "machinery"] });
    },
  });

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <MotionCard className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-[#0B1426]">
            Vehicles ({vehicles.length})
          </h2>
          <button
            type="button"
            onClick={() => setShowAddVeh((v) => !v)}
            className="inline-flex items-center gap-1 rounded-lg bg-teal-700 px-3 py-1 text-xs font-semibold text-white"
          >
            <Plus className="h-3.5 w-3.5" /> Add Vehicle
          </button>
        </div>
        {showAddVeh && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              addVehicle.mutate();
            }}
            className="mb-3 grid gap-2 rounded-xl bg-slate-50 p-3 sm:grid-cols-3"
          >
            <input
              type="text"
              required
              placeholder="Reg No (e.g. KA01XX9999)"
              value={regNo}
              onChange={(e) => setRegNo(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            />
            <input
              type="text"
              required
              placeholder="Model"
              value={model}
              onChange={(e) => setModel(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            />
            <RippleButton type="submit" className="text-xs">Save</RippleButton>
          </form>
        )}
        <div className="divide-y divide-slate-100 text-xs">
          {vehicles.map((v) => (
            <div key={v.id} className="flex justify-between py-2">
              <span className="font-semibold">{v.registrationNo}</span>
              <span className="text-slate-500">{v.model}</span>
            </div>
          ))}
        </div>
      </MotionCard>

      <MotionCard index={1} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-[#0B1426]">
            Machinery ({machinery.length})
          </h2>
          <button
            type="button"
            onClick={() => setShowAddMach((v) => !v)}
            className="inline-flex items-center gap-1 rounded-lg bg-teal-700 px-3 py-1 text-xs font-semibold text-white"
          >
            <Plus className="h-3.5 w-3.5" /> Add Machinery
          </button>
        </div>
        {showAddMach && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              addMachinery.mutate();
            }}
            className="mb-3 grid gap-2 rounded-xl bg-slate-50 p-3 sm:grid-cols-3"
          >
            <input
              type="text"
              required
              placeholder="Asset Code"
              value={machCode}
              onChange={(e) => setMachCode(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            />
            <input
              type="text"
              required
              placeholder="Machine Name"
              value={machName}
              onChange={(e) => setMachName(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            />
            <RippleButton type="submit" className="text-xs">Save</RippleButton>
          </form>
        )}
        <div className="divide-y divide-slate-100 text-xs">
          {machinery.map((m) => (
            <div key={m.id} className="flex justify-between py-2">
              <span className="font-semibold">
                {m.code} — {m.name}
              </span>
              <span className="text-slate-500">{m.status}</span>
            </div>
          ))}
        </div>
      </MotionCard>
    </div>
  );
}

export function HrTabPanel() {
  const queryClient = useQueryClient();
  const [showAdd, setShowAdd] = useState(false);
  const [employeeCode, setEmployeeCode] = useState("");
  const [fullName, setFullName] = useState("");
  const [roleTitle, setRoleTitle] = useState("");

  const { data: employees = [] } = useQuery<
    Array<{ id: string; employeeCode: string; fullName: string; roleTitle: string }>
  >({
    queryKey: ["hr", "employees"],
    queryFn: () => apiFetch("/api/v1/hr/employees"),
  });

  const addEmployee = useMutation({
    mutationFn: () =>
      apiFetch("/api/v1/hr/employees", {
        method: "POST",
        body: JSON.stringify({ employeeCode, fullName, roleTitle }),
      }),
    onSuccess: () => {
      setEmployeeCode("");
      setFullName("");
      setRoleTitle("");
      setShowAdd(false);
      queryClient.invalidateQueries({ queryKey: ["hr", "employees"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard"] });
    },
  });

  const mark = useMutation({
    mutationFn: ({
      employeeId,
      status,
    }: {
      employeeId: string;
      status: "PRESENT" | "HALF_DAY" | "ABSENT";
    }) =>
      apiFetch("/api/v1/hr/attendance", {
        method: "POST",
        body: JSON.stringify({
          employeeId,
          workDate: new Date().toISOString().slice(0, 10),
          status,
        }),
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["hr"] }),
  });

  return (
    <MotionCard className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-sm font-semibold text-[#0B1426]">
          Employees & Attendance ({employees.length})
        </h2>
        <button
          type="button"
          onClick={() => setShowAdd((v) => !v)}
          className="inline-flex items-center gap-1 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white"
        >
          <Plus className="h-3.5 w-3.5" /> Add Employee
        </button>
      </div>

      {showAdd && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            addEmployee.mutate();
          }}
          className="mb-4 grid gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:grid-cols-4"
        >
          <input
            type="text"
            required
            placeholder="Code (e.g. EMP-103)"
            value={employeeCode}
            onChange={(e) => setEmployeeCode(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
          />
          <input
            type="text"
            required
            placeholder="Full Name"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
          />
          <input
            type="text"
            required
            placeholder="Designation"
            value={roleTitle}
            onChange={(e) => setRoleTitle(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
          />
          <RippleButton type="submit" className="text-xs">Save Employee</RippleButton>
        </form>
      )}

      <div className="divide-y divide-slate-100 text-xs">
        {employees.map((e) => (
          <div key={e.id} className="flex items-center justify-between py-2.5">
            <div>
              <p className="font-semibold">
                {e.employeeCode} — {e.fullName}
              </p>
              <p className="text-slate-500">{e.roleTitle}</p>
            </div>
            <div className="flex gap-1.5">
              {(["PRESENT", "HALF_DAY", "ABSENT"] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => mark.mutate({ employeeId: e.id, status: st })}
                  className="rounded-lg border border-slate-200 px-2.5 py-1 hover:bg-slate-100"
                >
                  {st}
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
    </MotionCard>
  );
}

export function DocumentsTabPanel() {
  const { data: docs = [] } = useQuery<
    Array<{
      id: string;
      originalName: string;
      mimeType: string;
      sizeBytes: number;
      scanStatus: string;
      createdAt: string;
    }>
  >({
    queryKey: ["documents"],
    queryFn: () => apiFetch("/api/v1/documents"),
  });

  return (
    <MotionCard className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
      <h2 className="mb-3 text-sm font-semibold text-[#0B1426]">
        Private Document Vault (R2 Signed URLs) ({docs.length})
      </h2>
      {docs.length === 0 ? (
        <p className="text-xs text-slate-500">No documents uploaded yet.</p>
      ) : (
        <div className="divide-y divide-slate-100 text-xs">
          {docs.map((d) => (
            <div key={d.id} className="flex justify-between py-2.5">
              <span>{d.originalName}</span>
              <span className="text-slate-500">{d.scanStatus}</span>
            </div>
          ))}
        </div>
      )}
    </MotionCard>
  );
}

export function NotificationsTabPanel() {
  const { data: alerts = [] } = useQuery<
    Array<{ id: string; severity: string; title: string; detail: string }>
  >({
    queryKey: ["notifications"],
    queryFn: () => apiFetch("/api/v1/notifications"),
  });

  return (
    <MotionCard className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
      <h2 className="mb-3 text-sm font-semibold text-[#0B1426]">
        Actionable Alerts & Notifications ({alerts.length})
      </h2>
      {alerts.length === 0 ? (
        <p className="text-xs text-slate-500">All clear — no active alerts.</p>
      ) : (
        <div className="space-y-2 text-xs">
          {alerts.map((a) => (
            <div key={a.id} className="rounded-xl border border-slate-200 bg-[#F4F6F9] p-3">
              <p className="font-semibold text-slate-900">{a.title}</p>
              <p className="text-slate-500">{a.detail}</p>
            </div>
          ))}
        </div>
      )}
    </MotionCard>
  );
}

export function AuditLogsTabPanel() {
  const { data: logs = [] } = useQuery<
    Array<{
      id: string;
      action: string;
      resource: string;
      ipAddress: string | null;
      createdAt: string;
    }>
  >({
    queryKey: ["audit"],
    queryFn: () => apiFetch("/api/v1/audit-logs"),
  });

  return (
    <MotionCard className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
      <h2 className="mb-3 text-sm font-semibold text-[#0B1426]">
        Append-Only Audit Logs ({logs.length})
      </h2>
      <div className="divide-y divide-slate-100 text-xs">
        {logs.map((l) => (
          <div key={l.id} className="flex items-center justify-between py-2">
            <div>
              <p className="font-mono font-semibold">{l.action}</p>
              <p className="text-slate-500">
                {l.resource} · IP: {l.ipAddress || "n/a"}
              </p>
            </div>
            <span className="text-slate-400">
              {new Date(l.createdAt).toLocaleString()}
            </span>
          </div>
        ))}
      </div>
    </MotionCard>
  );
}

export function SettingsTabPanel() {
  const { data: org } = useOrgMaster();

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <MotionCard className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <h2 className="mb-3 text-sm font-semibold text-[#0B1426]">
          Legal Entities & GST Registrations
        </h2>
        <div className="divide-y divide-slate-100 text-xs">
          {(org?.legalEntities ?? []).map((le) => (
            <div key={le.id} className="py-2">
              <p className="font-semibold">
                {le.code} — {le.name}
              </p>
              <p className="text-slate-500">GSTIN: {le.gstin || "Unregistered"}</p>
            </div>
          ))}
        </div>
      </MotionCard>

      <MotionCard index={1} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <h2 className="mb-3 text-sm font-semibold text-[#0B1426]">
          Departments & Financial Years
        </h2>
        <div className="space-y-2 text-xs">
          {(org?.departments ?? []).map((d) => (
            <div key={d.id} className="rounded-lg bg-[#F4F6F9] px-3 py-2">
              <span className="font-semibold">{d.code}</span> — {d.name}
            </div>
          ))}
          {(org?.financialYears ?? []).map((fy) => (
            <div key={fy.id} className="rounded-lg bg-sky-50 px-3 py-2 text-sky-900">
              {fy.code} {fy.isCurrent ? "(Active)" : ""}
            </div>
          ))}
        </div>
      </MotionCard>
    </div>
  );
}
