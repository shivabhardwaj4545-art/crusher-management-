"use client";

import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Fuel, Plus, RefreshCw } from "lucide-react";
import {
  CrusherShell,
  hasCrusherPermission,
} from "@/components/crusher/CrusherShell";
import { apiFetch } from "@/lib/api";

interface FuelDashboardData {
  summary: {
    openingBalance: string;
    purchasedToday: string;
    issuedToday: string;
    returnedTotal: string;
    actualConsumedTotal: string;
    availableStock: string;
    dailySpend: string;
    monthlySpend: string;
    lowTanksCount: number;
    abnormalIssuesCount: number;
  };
  tanks: Array<{
    id: string;
    code: string;
    name: string;
    location: string | null;
    fuelType: string;
    capacityLitres: string;
    currentBalance: string;
    minStockThreshold: string;
  }>;
  purchases: Array<{
    id: string;
    purchaseNumber: string;
    purchaseMode: string;
    supplierName: string;
    purchaseDate: string;
    quantityLitres: string;
    ratePerLitre: string;
    totalCost: string;
  }>;
  issues: Array<{
    id: string;
    issueNumber: string;
    targetType: string;
    issuedAt: string;
    quantityLitres: string;
    estimatedCost: string;
    abnormalFlag: boolean;
    operatorOrDriver: string | null;
    tank: { code: string; name: string };
    vehicle: { registrationNo: string } | null;
    machinery: { code: string; name: string } | null;
  }>;
  vehicleEfficiency: Array<{
    vehicleNumber: string;
    issuedLitres: number;
    actualConsumedLitres: number;
    distanceKm: number;
    tripCount: number;
    isEstimatedMileage: boolean;
    mileageKmPerL: number | null;
    costPerTrip: number | null;
    costPerKm: number | null;
  }>;
  machineryConsumption: Array<{
    code: string;
    name: string;
    category: string;
    issuedLitres: number;
    runningHours: number;
    litresPerHour: number | null;
    isEstimatedRate: boolean;
  }>;
}

interface FleetListData {
  vehicles: Array<{ id: string; registrationNo: string; model: string }>;
  machinery: Array<{ id: string; code: string; name: string; category: string }>;
}

function FuelContent({ canCreate }: { canCreate: boolean }) {
  const queryClient = useQueryClient();
  const [modal, setModal] = useState<
    null | "tank" | "purchase" | "issue" | "reconcile"
  >(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Tank form
  const [tankCode, setTankCode] = useState("");
  const [tankName, setTankName] = useState("");
  const [tankCap, setTankCap] = useState("10000");
  const [tankOpen, setTankOpen] = useState("0");

  // Purchase form
  const [pMode, setPMode] = useState<
    "BULK_TANK" | "DIRECT_PUMP" | "DIRECT_VEHICLE" | "DIRECT_MACHINERY"
  >("BULK_TANK");
  const [pTankId, setPTankId] = useState("");
  const [pSupplier, setPSupplier] = useState("");
  const [pQty, setPQty] = useState("");
  const [pRate, setPRate] = useState("91.50");
  const [pInv, setPInv] = useState("");

  // Issue form
  const [iTankId, setITankId] = useState("");
  const [iTargetType, setITargetType] = useState<"VEHICLE" | "MACHINERY">(
    "VEHICLE"
  );
  const [iVehicleId, setIVehicleId] = useState("");
  const [iMachineryId, setIMachineryId] = useState("");
  const [iQty, setIQty] = useState("");
  const [iMeter, setIMeter] = useState("");
  const [iDriver, setIDriver] = useState("");

  // Reconcile form
  const [rTankId, setRTankId] = useState("");
  const [rPhysical, setRPhysical] = useState("");
  const [rReason, setRReason] = useState("");

  const { data: fuel, isLoading } = useQuery<FuelDashboardData>({
    queryKey: ["fuel", "dashboard"],
    queryFn: () => apiFetch<FuelDashboardData>("/api/v1/fuel/dashboard"),
  });

  const { data: fleet } = useQuery<FleetListData>({
    queryKey: ["crusher-fleet", "overview"],
    queryFn: () => apiFetch<FleetListData>("/api/v1/crusher-fleet/overview"),
  });

  const createTank = useMutation({
    mutationFn: () =>
      apiFetch("/api/v1/fuel/tanks", {
        method: "POST",
        body: JSON.stringify({
          code: tankCode,
          name: tankName,
          capacityLitres: tankCap,
          openingBalance: tankOpen,
        }),
      }),
    onSuccess: () => {
      setErrorMsg(null);
      setTankCode("");
      setTankName("");
      setModal(null);
      queryClient.invalidateQueries({ queryKey: ["fuel"] });
    },
    onError: (e) => setErrorMsg(e instanceof Error ? e.message : "Failed"),
  });

  const recordPurchase = useMutation({
    mutationFn: () =>
      apiFetch("/api/v1/fuel/purchases", {
        method: "POST",
        body: JSON.stringify({
          purchaseMode: pMode,
          tankId:
            pMode === "BULK_TANK"
              ? pTankId || fuel?.tanks[0]?.id
              : undefined,
          supplierName: pSupplier,
          purchaseDate: new Date().toISOString().slice(0, 10),
          quantityLitres: pQty,
          ratePerLitre: pRate,
          invoiceNumber: pInv || undefined,
          idempotencyKey: `fp-${Date.now()}`,
        }),
      }),
    onSuccess: () => {
      setErrorMsg(null);
      setPSupplier("");
      setPQty("");
      setPInv("");
      setModal(null);
      queryClient.invalidateQueries({ queryKey: ["fuel"] });
    },
    onError: (e) => setErrorMsg(e instanceof Error ? e.message : "Failed"),
  });

  const issueFuel = useMutation({
    mutationFn: () =>
      apiFetch("/api/v1/fuel/issues", {
        method: "POST",
        body: JSON.stringify({
          tankId: iTankId || fuel?.tanks[0]?.id,
          targetType: iTargetType,
          vehicleId:
            iTargetType === "VEHICLE"
              ? iVehicleId || fleet?.vehicles[0]?.id
              : undefined,
          machineryId:
            iTargetType === "MACHINERY"
              ? iMachineryId || fleet?.machinery[0]?.id
              : undefined,
          quantityLitres: iQty,
          odometerReading:
            iTargetType === "VEHICLE" && iMeter ? iMeter : undefined,
          hourMeterReading:
            iTargetType === "MACHINERY" && iMeter ? iMeter : undefined,
          operatorOrDriver: iDriver || undefined,
          idempotencyKey: `fi-${Date.now()}`,
        }),
      }),
    onSuccess: () => {
      setErrorMsg(null);
      setIQty("");
      setIMeter("");
      setIDriver("");
      setModal(null);
      queryClient.invalidateQueries({ queryKey: ["fuel"] });
    },
    onError: (e) => setErrorMsg(e instanceof Error ? e.message : "Failed"),
  });

  const reconcileTank = useMutation({
    mutationFn: () =>
      apiFetch("/api/v1/fuel/reconcile", {
        method: "POST",
        body: JSON.stringify({
          tankId: rTankId || fuel?.tanks[0]?.id,
          reconcileDate: new Date().toISOString().slice(0, 10),
          physicalLitres: rPhysical,
          reason: rReason,
        }),
      }),
    onSuccess: () => {
      setErrorMsg(null);
      setRPhysical("");
      setRReason("");
      setModal(null);
      queryClient.invalidateQueries({ queryKey: ["fuel"] });
    },
    onError: (e) => setErrorMsg(e instanceof Error ? e.message : "Failed"),
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-50 text-amber-700">
            <Fuel className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-base font-bold text-slate-900">
              Diesel &amp; Fuel Management
            </h1>
            <p className="text-xs text-slate-500">
              Storage tanks, bulk/pump fuel purchases, atomic fuel issues, physical
              reconciliation, and efficiency analytics.
            </p>
          </div>
        </div>

        {canCreate && (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setModal(modal === "tank" ? null : "tank")}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              + Add Tank
            </button>
            <button
              type="button"
              onClick={() => setModal(modal === "purchase" ? null : "purchase")}
              className="rounded-xl border border-teal-200 bg-teal-50 px-3 py-2 text-xs font-semibold text-teal-800 hover:bg-teal-100"
            >
              + Purchase Fuel
            </button>
            <button
              type="button"
              onClick={() => setModal(modal === "issue" ? null : "issue")}
              className="inline-flex items-center gap-1 rounded-xl bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-600"
            >
              <Plus className="h-3.5 w-3.5" />
              Issue Diesel
            </button>
            <button
              type="button"
              onClick={() => setModal(modal === "reconcile" ? null : "reconcile")}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Reconcile
            </button>
          </div>
        )}
      </div>

      {/* KPI Strip */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <p className="text-xs font-medium text-slate-500">Available Diesel Stock</p>
          <p className="mt-1 text-xl font-bold text-slate-900">
            {isLoading ? "—" : `${Number(fuel?.summary.availableStock ?? 0).toLocaleString("en-IN")} L`}
          </p>
          <p className="text-[11px] text-slate-500">
            {fuel?.summary.lowTanksCount ?? 0} tank(s) below threshold
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <p className="text-xs font-medium text-slate-500">Purchased Today</p>
          <p className="mt-1 text-xl font-bold text-slate-900">
            {Number(fuel?.summary.purchasedToday ?? 0).toLocaleString("en-IN")} L
          </p>
          <p className="text-[11px] text-slate-500">
            Today spend: ₹{Number(fuel?.summary.dailySpend ?? 0).toLocaleString("en-IN")}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <p className="text-xs font-medium text-slate-500">Issued Today</p>
          <p className="mt-1 text-xl font-bold text-amber-700">
            {Number(fuel?.summary.issuedToday ?? 0).toLocaleString("en-IN")} L
          </p>
          <p className="text-[11px] text-slate-500">
            Abnormal flags: {fuel?.summary.abnormalIssuesCount ?? 0}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <p className="text-xs font-medium text-slate-500">Monthly Fuel Spend</p>
          <p className="mt-1 text-xl font-bold text-slate-900">
            ₹{Number(fuel?.summary.monthlySpend ?? 0).toLocaleString("en-IN")}
          </p>
          <p className="text-[11px] text-slate-500">
            Actual consumed logged: {Number(fuel?.summary.actualConsumedTotal ?? 0)} L
          </p>
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700">
          {errorMsg}
        </div>
      )}

      {/* Action Forms */}
      {modal === "tank" && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createTank.mutate();
          }}
          className="grid gap-3 rounded-2xl border border-teal-200 bg-white p-4 sm:grid-cols-5"
        >
          <input
            type="text"
            required
            placeholder="Tank Code (e.g. TANK-02)"
            value={tankCode}
            onChange={(e) => setTankCode(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
          />
          <input
            type="text"
            required
            placeholder="Tank Name"
            value={tankName}
            onChange={(e) => setTankName(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
          />
          <input
            type="number"
            required
            placeholder="Capacity (L)"
            value={tankCap}
            onChange={(e) => setTankCap(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
          />
          <input
            type="number"
            required
            placeholder="Opening Balance (L)"
            value={tankOpen}
            onChange={(e) => setTankOpen(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
          />
          <button
            type="submit"
            className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white"
          >
            Save Tank
          </button>
        </form>
      )}

      {modal === "purchase" && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            recordPurchase.mutate();
          }}
          className="grid gap-3 rounded-2xl border border-teal-200 bg-white p-4 sm:grid-cols-3 lg:grid-cols-6"
        >
          <select
            value={pMode}
            onChange={(e) => setPMode(e.target.value as typeof pMode)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
          >
            <option value="BULK_TANK">Bulk into Storage Tank</option>
            <option value="DIRECT_PUMP">Direct Petrol Pump</option>
            <option value="DIRECT_VEHICLE">Direct to Vehicle</option>
            <option value="DIRECT_MACHINERY">Direct to Machinery</option>
          </select>
          {pMode === "BULK_TANK" && (
            <select
              value={pTankId || fuel?.tanks[0]?.id || ""}
              onChange={(e) => setPTankId(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
            >
              {(fuel?.tanks ?? []).map((t) => (
                <option key={t.id} value={t.id}>
                  {t.code} — {t.name}
                </option>
              ))}
            </select>
          )}
          <input
            type="text"
            required
            placeholder="Supplier / Pump Name"
            value={pSupplier}
            onChange={(e) => setPSupplier(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
          />
          <input
            type="number"
            step="0.01"
            required
            placeholder="Quantity (Litres)"
            value={pQty}
            onChange={(e) => setPQty(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
          />
          <input
            type="number"
            step="0.01"
            required
            placeholder="Rate / Litre (₹)"
            value={pRate}
            onChange={(e) => setPRate(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
          />
          <button
            type="submit"
            className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white"
          >
            Record Purchase
          </button>
        </form>
      )}

      {modal === "issue" && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            issueFuel.mutate();
          }}
          className="grid gap-3 rounded-2xl border border-teal-200 bg-white p-4 sm:grid-cols-3 lg:grid-cols-6"
        >
          <select
            value={iTankId || fuel?.tanks[0]?.id || ""}
            onChange={(e) => setITankId(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
          >
            {(fuel?.tanks ?? []).map((t) => (
              <option key={t.id} value={t.id}>
                {t.code} ({Number(t.currentBalance)} L)
              </option>
            ))}
          </select>
          <select
            value={iTargetType}
            onChange={(e) =>
              setITargetType(e.target.value as "VEHICLE" | "MACHINERY")
            }
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
          >
            <option value="VEHICLE">Vehicle (Truck/Tipper)</option>
            <option value="MACHINERY">Machinery (Excavator/DG)</option>
          </select>
          {iTargetType === "VEHICLE" ? (
            <select
              value={iVehicleId || fleet?.vehicles[0]?.id || ""}
              onChange={(e) => setIVehicleId(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
            >
              {(fleet?.vehicles ?? []).map((v) => (
                <option key={v.id} value={v.id}>
                  {v.registrationNo} — {v.model}
                </option>
              ))}
            </select>
          ) : (
            <select
              value={iMachineryId || fleet?.machinery[0]?.id || ""}
              onChange={(e) => setIMachineryId(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
            >
              {(fleet?.machinery ?? []).map((m) => (
                <option key={m.id} value={m.id}>
                  {m.code} — {m.name}
                </option>
              ))}
            </select>
          )}
          <input
            type="number"
            step="0.01"
            required
            placeholder="Issued Litres *"
            value={iQty}
            onChange={(e) => setIQty(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
          />
          <input
            type="number"
            step="0.01"
            placeholder={
              iTargetType === "VEHICLE" ? "Odometer Reading" : "Hour Meter"
            }
            value={iMeter}
            onChange={(e) => setIMeter(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
          />
          <button
            type="submit"
            className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white"
          >
            Issue Diesel
          </button>
        </form>
      )}

      {modal === "reconcile" && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            reconcileTank.mutate();
          }}
          className="grid gap-3 rounded-2xl border border-amber-200 bg-white p-4 sm:grid-cols-4"
        >
          <select
            value={rTankId || fuel?.tanks[0]?.id || ""}
            onChange={(e) => setRTankId(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
          >
            {(fuel?.tanks ?? []).map((t) => (
              <option key={t.id} value={t.id}>
                {t.code} (Book: {Number(t.currentBalance)} L)
              </option>
            ))}
          </select>
          <input
            type="number"
            step="0.01"
            required
            placeholder="Physical Dip Measurement (L)"
            value={rPhysical}
            onChange={(e) => setRPhysical(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
          />
          <input
            type="text"
            required
            placeholder="Reconciliation Reason *"
            value={rReason}
            onChange={(e) => setRReason(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
          />
          <button
            type="submit"
            className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white"
          >
            Post Reconciliation
          </button>
        </form>
      )}

      {/* Storage Tanks */}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {(fuel?.tanks ?? []).map((t) => {
          const pct = Math.min(
            100,
            Math.round(
              (Number(t.currentBalance) / Math.max(1, Number(t.capacityLitres))) *
                100
            )
          );
          const low = Number(t.currentBalance) <= Number(t.minStockThreshold);
          return (
            <div
              key={t.id}
              className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs space-y-2"
            >
              <div className="flex items-center justify-between">
                <div>
                  <span className="font-mono text-[11px] text-slate-500">
                    {t.code} · {t.fuelType}
                  </span>
                  <h2 className="text-sm font-bold text-slate-900">{t.name}</h2>
                </div>
                {low && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-bold text-rose-700">
                    <AlertTriangle className="h-3 w-3" /> LOW
                  </span>
                )}
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                <div
                  className={`h-full ${low ? "bg-rose-500" : "bg-teal-600"}`}
                  style={{ width: `${pct}%` }}
                />
              </div>
              <div className="flex justify-between text-xs font-mono">
                <span className="font-bold text-slate-900">
                  {Number(t.currentBalance).toLocaleString("en-IN")} L
                </span>
                <span className="text-slate-500">
                  Cap: {Number(t.capacityLitres).toLocaleString("en-IN")} L
                </span>
              </div>
            </div>
          );
        })}
      </div>

      {/* Efficiency & Consumption */}
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <h2 className="mb-3 text-sm font-bold text-slate-900">
            Vehicle Mileage &amp; Cost Efficiency
          </h2>
          {(fuel?.vehicleEfficiency ?? []).length === 0 ? (
            <p className="text-xs text-slate-500">No vehicle fuel data yet.</p>
          ) : (
            <div className="divide-y divide-slate-100 text-xs">
              {fuel?.vehicleEfficiency.map((v) => (
                <div
                  key={v.vehicleNumber}
                  className="flex items-center justify-between py-2.5"
                >
                  <div>
                    <p className="font-mono font-semibold text-slate-900">
                      {v.vehicleNumber}
                    </p>
                    <p className="text-slate-500">
                      {v.tripCount} trips · {v.distanceKm} km · {v.issuedLitres} L issued
                    </p>
                  </div>
                  <div className="text-right font-mono">
                    <p className="font-semibold text-slate-900">
                      {v.mileageKmPerL !== null ? `${v.mileageKmPerL} km/L` : "—"}
                      {v.isEstimatedMileage ? " (Est)" : ""}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {v.costPerTrip !== null ? `₹${v.costPerTrip}/trip` : ""}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <h2 className="mb-3 text-sm font-bold text-slate-900">
            Recent Fuel Issues ({fuel?.issues.length ?? 0})
          </h2>
          <div className="divide-y divide-slate-100 text-xs">
            {(fuel?.issues ?? []).slice(0, 10).map((iss) => (
              <div
                key={iss.id}
                className="flex items-center justify-between py-2.5"
              >
                <div>
                  <p className="font-semibold text-slate-900">
                    {iss.issueNumber} ·{" "}
                    {iss.vehicle?.registrationNo ?? iss.machinery?.code ?? iss.targetType}
                  </p>
                  <p className="text-slate-500">
                    From {iss.tank.code} · {iss.issuedAt.slice(0, 10)}
                  </p>
                </div>
                <div className="text-right font-mono">
                  <p className="font-semibold text-slate-900">
                    {Number(iss.quantityLitres)} L
                  </p>
                  {iss.abnormalFlag && (
                    <span className="text-[10px] font-bold text-rose-600">
                      ABNORMAL
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}

export default function CrusherFuelPage() {
  return (
    <CrusherShell title="Fuel Management">
      {(user) => (
        <FuelContent
          canCreate={hasCrusherPermission(user.permissions, "fuel", "create")}
        />
      )}
    </CrusherShell>
  );
}
