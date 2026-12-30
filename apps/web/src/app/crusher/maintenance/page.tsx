"use client";

import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Wrench } from "lucide-react";
import {
  CrusherShell,
  hasCrusherPermission,
} from "@/components/crusher/CrusherShell";
import { apiFetch } from "@/lib/api";
import { invalidateCrusherGroups } from "@/lib/crusher-invalidate";

interface FleetOverview {
  vehicles: Array<{ id: string; registrationNo: string; model: string }>;
  machinery: Array<{ id: string; code: string; name: string }>;
  maintenance: Array<{
    id: string;
    assetType: string;
    maintenanceType: string;
    reportedIssue: string;
    serviceDate: string;
    workshopOrTechnician: string | null;
    totalCost: string;
    downtimeHours: string;
    nextServiceDate: string | null;
    vehicle: { registrationNo: string; model: string } | null;
    machinery: { code: string; name: string } | null;
  }>;
}

function MaintenanceContent({ canCreate }: { canCreate: boolean }) {
  const queryClient = useQueryClient();
  const [showAdd, setShowAdd] = useState(false);
  const [assetType, setAssetType] = useState<"VEHICLE" | "MACHINERY">("VEHICLE");
  const [vehicleId, setVehicleId] = useState("");
  const [machineryId, setMachineryId] = useState("");
  const [mType, setMType] = useState("PREVENTIVE");
  const [issue, setIssue] = useState("");
  const [workshop, setWorkshop] = useState("");
  const [partsCost, setPartsCost] = useState("0");
  const [labourCost, setLabourCost] = useState("0");
  const [nextDate, setNextDate] = useState("");

  const { data } = useQuery<FleetOverview>({
    queryKey: ["crusher-fleet", "overview"],
    queryFn: () => apiFetch<FleetOverview>("/api/v1/crusher-fleet/overview"),
  });

  const recordMaintenance = useMutation({
    mutationFn: () =>
      apiFetch("/api/v1/crusher-fleet/maintenance", {
        method: "POST",
        body: JSON.stringify({
          assetType,
          vehicleId:
            assetType === "VEHICLE"
              ? vehicleId || data?.vehicles[0]?.id
              : undefined,
          machineryId:
            assetType === "MACHINERY"
              ? machineryId || data?.machinery[0]?.id
              : undefined,
          maintenanceType: mType,
          reportedIssue: issue,
          serviceDate: new Date().toISOString().slice(0, 10),
          workshopOrTechnician: workshop || undefined,
          sparePartsCost: partsCost,
          labourCharges: labourCost,
          nextServiceDate: nextDate || undefined,
        }),
      }),
    onSuccess: () => {
      setIssue("");
      setWorkshop("");
      setPartsCost("0");
      setLabourCost("0");
      setShowAdd(false);
      invalidateCrusherGroups(queryClient, ["fleet", "expenses", "dashboard"]);
    },
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-50 text-teal-700">
            <Wrench className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-base font-bold text-slate-900">
              Shared Vehicle &amp; Machinery Maintenance
            </h1>
            <p className="text-xs text-slate-500">
              Scheduled, preventive, breakdown repairs, and oil/tyre logs linked
              to expenses without double-counting.
            </p>
          </div>
        </div>

        {canCreate && (
          <button
            type="button"
            onClick={() => setShowAdd((v) => !v)}
            className="inline-flex items-center gap-1 rounded-xl bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-600"
          >
            <Plus className="h-3.5 w-3.5" />
            Record Repair / Service
          </button>
        )}
      </div>

      {showAdd && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            recordMaintenance.mutate();
          }}
          className="grid gap-3 rounded-2xl border border-teal-200 bg-white p-4 sm:grid-cols-3 lg:grid-cols-4"
        >
          <select
            value={assetType}
            onChange={(e) =>
              setAssetType(e.target.value as "VEHICLE" | "MACHINERY")
            }
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
          >
            <option value="VEHICLE">Vehicle</option>
            <option value="MACHINERY">Machinery</option>
          </select>

          {assetType === "VEHICLE" ? (
            <select
              value={vehicleId || data?.vehicles[0]?.id || ""}
              onChange={(e) => setVehicleId(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
            >
              {(data?.vehicles ?? []).map((v) => (
                <option key={v.id} value={v.id}>
                  {v.registrationNo} — {v.model}
                </option>
              ))}
            </select>
          ) : (
            <select
              value={machineryId || data?.machinery[0]?.id || ""}
              onChange={(e) => setMachineryId(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
            >
              {(data?.machinery ?? []).map((m) => (
                <option key={m.id} value={m.id}>
                  {m.code} — {m.name}
                </option>
              ))}
            </select>
          )}

          <select
            value={mType}
            onChange={(e) => setMType(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
          >
            <option value="SCHEDULED">Scheduled</option>
            <option value="PREVENTIVE">Preventive</option>
            <option value="BREAKDOWN">Breakdown Repair</option>
            <option value="OIL_CHANGE">Oil Change</option>
            <option value="TYRE">Tyre Replacement</option>
          </select>

          <input
            type="text"
            required
            placeholder="Reported Issue / Service Details *"
            value={issue}
            onChange={(e) => setIssue(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
          />
          <input
            type="text"
            placeholder="Workshop / Technician"
            value={workshop}
            onChange={(e) => setWorkshop(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
          />
          <input
            type="number"
            step="0.01"
            placeholder="Spare Parts Cost (₹)"
            value={partsCost}
            onChange={(e) => setPartsCost(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
          />
          <input
            type="number"
            step="0.01"
            placeholder="Labour Charges (₹)"
            value={labourCost}
            onChange={(e) => setLabourCost(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
          />
          <input
            type="date"
            value={nextDate}
            onChange={(e) => setNextDate(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
          />
          <button
            type="submit"
            className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white sm:col-span-3 lg:col-span-4"
          >
            Save Maintenance Record
          </button>
        </form>
      )}

      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        {(data?.maintenance ?? []).length === 0 ? (
          <p className="text-xs text-slate-500">No maintenance records logged yet.</p>
        ) : (
          <div className="divide-y divide-slate-100 text-xs">
            {data?.maintenance.map((m) => (
              <div
                key={m.id}
                className="flex flex-wrap items-center justify-between gap-2 py-3"
              >
                <div>
                  <p className="font-semibold text-slate-900">
                    {m.vehicle?.registrationNo ?? m.machinery?.code} ·{" "}
                    {m.maintenanceType}
                  </p>
                  <p className="text-slate-600">{m.reportedIssue}</p>
                  <p className="text-[11px] text-slate-400">
                    {m.serviceDate.slice(0, 10)} · {m.workshopOrTechnician || "In-house"}
                  </p>
                </div>
                <div className="text-right font-mono">
                  <p className="font-bold text-slate-900">
                    ₹{Number(m.totalCost).toLocaleString("en-IN")}
                  </p>
                  {m.nextServiceDate && (
                    <p className="text-[11px] text-slate-500">
                      Next: {m.nextServiceDate.slice(0, 10)}
                    </p>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export default function CrusherMaintenancePage() {
  return (
    <CrusherShell title="Repairs & Maintenance">
      {(user) => (
        <MaintenanceContent
          canCreate={hasCrusherPermission(user.permissions, "maintenance", "create")}
        />
      )}
    </CrusherShell>
  );
}
