"use client";

import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Factory, Plus } from "lucide-react";
import {
  CrusherShell,
  hasCrusherPermission,
} from "@/components/crusher/CrusherShell";
import { apiFetch } from "@/lib/api";

interface MachineryOverview {
  summary: {
    dgHoursToday: string;
    excavatorHoursToday: string;
  };
  machinery: Array<{
    id: string;
    code: string;
    name: string;
    category: string;
    assignedLocation: string | null;
    assignedOperator: string | null;
    currentHourMeter: string;
    status: string;
  }>;
  runningLogs: Array<{
    id: string;
    logDate: string;
    shift: string;
    operatorName: string | null;
    totalRunningHours: string;
    dieselIssuedLitres: string;
    electricityGeneratedKwh: string | null;
    reasonForOperation: string | null;
    sourceLocation: string | null;
    vehiclesLoadedCount: number | null;
    machinery: { id: string; code: string; name: string; category: string };
  }>;
}

function MachineryContent({
  canManage,
  canLog,
}: {
  canManage: boolean;
  canLog: boolean;
}) {
  const queryClient = useQueryClient();
  const [showAddMach, setShowAddMach] = useState(false);
  const [showLog, setShowLog] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Add Machinery
  const [mCode, setMCode] = useState("");
  const [mName, setMName] = useState("");
  const [mCategory, setMCategory] = useState("EXCAVATOR");
  const [mLoc, setMLoc] = useState("");
  const [mOp, setMOp] = useState("");

  // Log Running
  const [logMachId, setLogMachId] = useState("");
  const [logDate, setLogDate] = useState(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [startHm, setStartHm] = useState("");
  const [endHm, setEndHm] = useState("");
  const [manualHours, setManualHours] = useState("");
  const [dieselLitres, setDieselLitres] = useState("0");
  const [kwhGen, setKwhGen] = useState("");
  const [dgReason, setDgReason] = useState("");
  const [excSource, setExcSource] = useState("");
  const [vehiclesLoaded, setVehiclesLoaded] = useState("");

  const { data } = useQuery<MachineryOverview>({
    queryKey: ["crusher-fleet", "overview"],
    queryFn: () => apiFetch<MachineryOverview>("/api/v1/crusher-fleet/overview"),
  });

  const createMachinery = useMutation({
    mutationFn: () =>
      apiFetch("/api/v1/crusher-fleet/machinery", {
        method: "POST",
        body: JSON.stringify({
          code: mCode,
          name: mName,
          category: mCategory,
          assignedLocation: mLoc || undefined,
          assignedOperator: mOp || undefined,
        }),
      }),
    onSuccess: () => {
      setErrorMsg(null);
      setMCode("");
      setMName("");
      setShowAddMach(false);
      queryClient.invalidateQueries({ queryKey: ["crusher-fleet"] });
    },
    onError: (e) => setErrorMsg(e instanceof Error ? e.message : "Failed"),
  });

  const logRunning = useMutation({
    mutationFn: () =>
      apiFetch("/api/v1/crusher-fleet/machinery/logs", {
        method: "POST",
        body: JSON.stringify({
          machineryId: logMachId || data?.machinery[0]?.id,
          logDate,
          startHourMeter: startHm || undefined,
          endHourMeter: endHm || undefined,
          totalRunningHours: manualHours || undefined,
          dieselIssuedLitres: dieselLitres,
          electricityGeneratedKwh: kwhGen || undefined,
          reasonForOperation: dgReason || undefined,
          sourceLocation: excSource || undefined,
          vehiclesLoadedCount: vehiclesLoaded ? Number(vehiclesLoaded) : undefined,
        }),
      }),
    onSuccess: () => {
      setErrorMsg(null);
      setStartHm("");
      setEndHm("");
      setManualHours("");
      setKwhGen("");
      setDgReason("");
      setShowLog(false);
      queryClient.invalidateQueries({ queryKey: ["crusher-fleet"] });
    },
    onError: (e) => setErrorMsg(e instanceof Error ? e.message : "Failed"),
  });

  const selectedMach = data?.machinery.find(
    (m) => m.id === (logMachId || data?.machinery[0]?.id)
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-50 text-teal-700">
            <Factory className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-base font-bold text-slate-900">
              Machinery, Excavators &amp; DG Running Logs
            </h1>
            <p className="text-xs text-slate-500">
              Track excavator, DG set, crusher, loader, and screen running hours,
              diesel usage, and kWh output.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {canManage && (
            <button
              type="button"
              onClick={() => setShowAddMach((v) => !v)}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              + Add Machinery
            </button>
          )}
          {canLog && (
            <button
              type="button"
              onClick={() => setShowLog((v) => !v)}
              className="inline-flex items-center gap-1 rounded-xl bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-600"
            >
              <Plus className="h-3.5 w-3.5" />
              Log Running Hours
            </button>
          )}
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <p className="text-xs font-medium text-slate-500">Total Machinery</p>
          <p className="mt-1 text-xl font-bold text-slate-900">
            {data?.machinery.length ?? 0}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <p className="text-xs font-medium text-slate-500">Excavator Hours Today</p>
          <p className="mt-1 text-xl font-bold text-teal-700">
            {Number(data?.summary.excavatorHoursToday ?? 0)} hrs
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <p className="text-xs font-medium text-slate-500">DG Set Hours Today</p>
          <p className="mt-1 text-xl font-bold text-amber-700">
            {Number(data?.summary.dgHoursToday ?? 0)} hrs
          </p>
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700">
          {errorMsg}
        </div>
      )}

      {showAddMach && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createMachinery.mutate();
          }}
          className="grid gap-3 rounded-2xl border border-teal-200 bg-white p-4 sm:grid-cols-6"
        >
          <input
            type="text"
            required
            placeholder="Code (e.g. EXC-211)"
            value={mCode}
            onChange={(e) => setMCode(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
          />
          <input
            type="text"
            required
            placeholder="Asset Name"
            value={mName}
            onChange={(e) => setMName(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
          />
          <select
            value={mCategory}
            onChange={(e) => setMCategory(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
          >
            <option value="EXCAVATOR">Excavator</option>
            <option value="DG_SET">DG Set</option>
            <option value="LOADER">Loader</option>
            <option value="CRUSHER">Crusher Machine</option>
            <option value="SCREEN">Screening Equipment</option>
            <option value="CONVEYOR">Conveyor System</option>
          </select>
          <input
            type="text"
            placeholder="Location"
            value={mLoc}
            onChange={(e) => setMLoc(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
          />
          <input
            type="text"
            placeholder="Operator"
            value={mOp}
            onChange={(e) => setMOp(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
          />
          <button
            type="submit"
            className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white"
          >
            Save Asset
          </button>
        </form>
      )}

      {showLog && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            logRunning.mutate();
          }}
          className="grid gap-3 rounded-2xl border border-teal-200 bg-white p-4 sm:grid-cols-3 lg:grid-cols-6"
        >
          <select
            value={logMachId || data?.machinery[0]?.id || ""}
            onChange={(e) => setLogMachId(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
          >
            {(data?.machinery ?? []).map((m) => (
              <option key={m.id} value={m.id}>
                {m.code} — {m.name} ({m.category})
              </option>
            ))}
          </select>
          <input
            type="date"
            required
            value={logDate}
            onChange={(e) => setLogDate(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
          />
          <input
            type="number"
            step="0.01"
            placeholder="Start Hour Meter"
            value={startHm}
            onChange={(e) => setStartHm(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
          />
          <input
            type="number"
            step="0.01"
            placeholder="End Hour Meter"
            value={endHm}
            onChange={(e) => setEndHm(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
          />
          <input
            type="number"
            step="0.1"
            placeholder="Or Manual Hours"
            value={manualHours}
            onChange={(e) => setManualHours(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
          />
          <input
            type="number"
            step="0.1"
            placeholder="Diesel Issued (L)"
            value={dieselLitres}
            onChange={(e) => setDieselLitres(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
          />

          {selectedMach?.category === "DG_SET" && (
            <>
              <input
                type="number"
                step="0.1"
                placeholder="Electricity Generated (kWh)"
                value={kwhGen}
                onChange={(e) => setKwhGen(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
              <input
                type="text"
                placeholder="Reason for DG Operation"
                value={dgReason}
                onChange={(e) => setDgReason(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs lg:col-span-2"
              />
            </>
          )}

          {selectedMach?.category === "EXCAVATOR" && (
            <>
              <input
                type="text"
                placeholder="Source Location"
                value={excSource}
                onChange={(e) => setExcSource(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
              <input
                type="number"
                placeholder="Vehicles Loaded Count"
                value={vehiclesLoaded}
                onChange={(e) => setVehiclesLoaded(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </>
          )}

          <button
            type="submit"
            className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white"
          >
            Save Running Log
          </button>
        </form>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <h2 className="mb-3 text-sm font-bold text-slate-900">
            Machinery Assets ({data?.machinery.length ?? 0})
          </h2>
          <div className="divide-y divide-slate-100 text-xs">
            {(data?.machinery ?? []).map((m) => (
              <div key={m.id} className="flex items-center justify-between py-2.5">
                <div>
                  <p className="font-semibold text-slate-900">
                    {m.code} — {m.name}
                  </p>
                  <p className="text-slate-500">
                    {m.category} · {m.assignedLocation || "Plant"} · Op:{" "}
                    {m.assignedOperator || "—"}
                  </p>
                </div>
                <div className="text-right font-mono">
                  <p className="font-semibold text-slate-900">
                    {Number(m.currentHourMeter)} hrs
                  </p>
                  <p className="text-[11px] text-emerald-700">{m.status}</p>
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <h2 className="mb-3 text-sm font-bold text-slate-900">
            Recent Running Logs ({data?.runningLogs.length ?? 0})
          </h2>
          <div className="divide-y divide-slate-100 text-xs">
            {(data?.runningLogs ?? []).map((lg) => (
              <div key={lg.id} className="py-2.5 space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-900">
                    {lg.machinery.code} ({lg.machinery.category}) ·{" "}
                    {lg.logDate.slice(0, 10)}
                  </span>
                  <span className="font-mono font-bold text-teal-700">
                    {Number(lg.totalRunningHours)} hrs
                  </span>
                </div>
                <p className="text-slate-500">
                  Diesel: {Number(lg.dieselIssuedLitres)} L
                  {lg.electricityGeneratedKwh
                    ? ` · ${Number(lg.electricityGeneratedKwh)} kWh`
                    : ""}
                  {lg.vehiclesLoadedCount !== null
                    ? ` · ${lg.vehiclesLoadedCount} vehicles loaded`
                    : ""}
                </p>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}

export default function CrusherMachineryPage() {
  return (
    <CrusherShell title="Machinery & Running Logs">
      {(user) => (
        <MachineryContent
          canManage={hasCrusherPermission(user.permissions, "machinery", "manage")}
          canLog={hasCrusherPermission(user.permissions, "machinery", "create")}
        />
      )}
    </CrusherShell>
  );
}
