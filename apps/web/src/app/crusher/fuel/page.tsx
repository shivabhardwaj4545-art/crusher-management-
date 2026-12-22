"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  Droplets,
  Fuel,
  Gauge,
  Plus,
  Printer,
  RefreshCw,
  Search,
  Ticket,
  Truck,
  Wrench,
  X,
} from "lucide-react";
import { CrusherLogo } from "@/components/CrusherLogo";
import {
  CrusherShell,
  hasCrusherPermission,
} from "@/components/crusher/CrusherShell";
import { apiFetch } from "@/lib/api";

interface FuelTankItem {
  id: string;
  code: string;
  name: string;
  location: string | null;
  fuelType: string;
  capacityLitres: string;
  currentBalance: string;
  minStockThreshold: string;
}

interface FuelIssueItem {
  id: string;
  issueNumber: string;
  targetType: "VEHICLE" | "MACHINERY" | string;
  issuedAt: string;
  quantityLitres: string;
  estimatedCost: string;
  abnormalFlag: boolean;
  operatorOrDriver: string | null;
  odometerReading: string | null;
  hourMeterReading: string | null;
  remarks: string | null;
  tank: { code: string; name: string; fuelType?: string };
  vehicle: {
    id?: string;
    registrationNo: string;
    model?: string;
    vehicleCategory?: string;
    currentOdometer?: string;
  } | null;
  machinery: { id?: string; code: string; name: string; category?: string } | null;
  trip?: { tripNumber: string; distanceTravelled: string | null } | null;
}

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
  tanks: FuelTankItem[];
  purchases: Array<{
    id: string;
    purchaseNumber: string;
    purchaseMode: string;
    fuelType?: string;
    supplierName: string;
    purchaseDate: string;
    quantityLitres: string;
    ratePerLitre: string;
    totalCost: string;
    invoiceNumber?: string | null;
    tank?: { code: string; name: string; fuelType?: string } | null;
  }>;
  issues: FuelIssueItem[];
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
  vehicles: Array<{
    id: string;
    registrationNo: string;
    vehicleCategory: string;
    model: string;
    currentOdometer: string;
    assignedDriver?: { fullName: string } | null;
  }>;
  machinery: Array<{ id: string; code: string; name: string; category: string }>;
}

interface TicketComputedMetrics {
  lastOdometer: number | null;
  currentOdometer: number | null;
  distanceKm: number | null;
  avgKmPerL: number | null;
}

function formatFuelTypeLabel(fuelType?: string | null): string {
  const ft = String(fuelType || "HSD_DIESEL").toUpperCase();
  if (ft.includes("PETROL")) return "Petrol";
  return "Diesel";
}

function isPetrol(fuelType?: string | null): boolean {
  return String(fuelType || "").toUpperCase().includes("PETROL");
}

function getLocalDateTimeValue(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(
    date.getDate()
  )}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function FuelContent({
  canCreate,
  issuerName,
}: {
  canCreate: boolean;
  issuerName: string;
}) {
  const queryClient = useQueryClient();
  const [modal, setModal] = useState<
    null | "ticket" | "purchase" | "tank" | "reconcile"
  >(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Printable Fuel Issue Ticket state
  const [activeTicket, setActiveTicket] = useState<{
    issue: FuelIssueItem;
    metrics?: TicketComputedMetrics;
    tankBalanceBefore?: string;
    tankBalanceAfter?: string;
  } | null>(null);

  // Add Tank form
  const [tankCode, setTankCode] = useState("");
  const [tankName, setTankName] = useState("");
  const [tankFuelType, setTankFuelType] = useState<"HSD_DIESEL" | "PETROL">(
    "HSD_DIESEL"
  );
  const [tankCap, setTankCap] = useState("10000");
  const [tankOpen, setTankOpen] = useState("0");

  // Refill / Purchase form
  const [pMode, setPMode] = useState<
    "BULK_TANK" | "DIRECT_PUMP" | "DIRECT_VEHICLE" | "DIRECT_MACHINERY"
  >("BULK_TANK");
  const [pTankId, setPTankId] = useState("");
  const [pFuelType, setPFuelType] = useState<"HSD_DIESEL" | "PETROL">(
    "HSD_DIESEL"
  );
  const [pSupplier, setPSupplier] = useState("");
  const [pQty, setPQty] = useState("");
  const [pRate, setPRate] = useState("91.50");
  const [pInv, setPInv] = useState("");

  // Simple Fuel Ticket form
  const [iTankId, setITankId] = useState("");
  const [iTargetType, setITargetType] = useState<"VEHICLE" | "MACHINERY">(
    "VEHICLE"
  );
  const [iVehicleId, setIVehicleId] = useState("");
  const [iMachineryId, setIMachineryId] = useState("");
  const [iQty, setIQty] = useState("");
  const [iMeter, setIMeter] = useState("");
  const [iLastOdoOverride, setILastOdoOverride] = useState<string | null>(null);
  const [iDriver, setIDriver] = useState("");
  const [iIssuedAt, setIIssuedAt] = useState(() => getLocalDateTimeValue());
  const [iRemarks, setIRemarks] = useState("");
  const [shouldPrintAfterSave, setShouldPrintAfterSave] = useState(false);

  // Update physical tank stock (reconcile)
  const [rTankId, setRTankId] = useState("");
  const [rPhysical, setRPhysical] = useState("");
  const [rReason, setRReason] = useState("Dipstick / tank balance update");

  // Vehicle-wise Fuel Log filters
  const [filterVehicleReg, setFilterVehicleReg] = useState("");
  const [filterFuelType, setFilterFuelType] = useState<
    "ALL" | "DIESEL" | "PETROL"
  >("ALL");
  const [searchQuery, setSearchQuery] = useState("");

  const { data: fuel, isLoading } = useQuery<FuelDashboardData>({
    queryKey: ["fuel", "dashboard"],
    queryFn: () => apiFetch<FuelDashboardData>("/api/v1/fuel/dashboard"),
  });

  const { data: fleet } = useQuery<FleetListData>({
    queryKey: ["crusher-fleet", "overview"],
    queryFn: () => apiFetch<FleetListData>("/api/v1/crusher-fleet/overview"),
    retry: false,
  });

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const action = params.get("action");
    if (action === "ticket") setModal("ticket");
    else if (action === "refill") setModal("purchase");
    else if (action === "tank") setModal("tank");
  }, []);

  const selectedIssueTank = useMemo(() => {
    const id = iTankId || fuel?.tanks[0]?.id;
    return fuel?.tanks.find((t) => t.id === id) ?? null;
  }, [iTankId, fuel?.tanks]);

  const selectedPurchaseTank = useMemo(() => {
    const id = pTankId || fuel?.tanks[0]?.id;
    return fuel?.tanks.find((t) => t.id === id) ?? null;
  }, [pTankId, fuel?.tanks]);

  const selectedVehicle = useMemo(() => {
    const id = iVehicleId || fleet?.vehicles[0]?.id;
    return fleet?.vehicles.find((v) => v.id === id) ?? null;
  }, [iVehicleId, fleet?.vehicles]);

  const selectedMachinery = useMemo(() => {
    const id = iMachineryId || fleet?.machinery[0]?.id;
    return fleet?.machinery.find((m) => m.id === id) ?? null;
  }, [iMachineryId, fleet?.machinery]);

  // Compute Last Odometer, Distance & Average km/L chronologically for every vehicle ticket
  const ticketMetricsById = useMemo(() => {
    const map = new Map<string, TicketComputedMetrics>();
    const byVehicle = new Map<string, FuelIssueItem[]>();

    for (const iss of fuel?.issues ?? []) {
      const reg = iss.vehicle?.registrationNo;
      if (!reg) continue;
      const list = byVehicle.get(reg) ?? [];
      list.push(iss);
      byVehicle.set(reg, list);
    }

    for (const list of byVehicle.values()) {
      const sorted = [...list].sort(
        (a, b) =>
          new Date(a.issuedAt).getTime() - new Date(b.issuedAt).getTime()
      );
      let prevOdo: number | null = null;
      for (const iss of sorted) {
        const curOdo =
          iss.odometerReading !== null && iss.odometerReading !== ""
            ? Number(iss.odometerReading)
            : null;
        const dist =
          curOdo !== null && prevOdo !== null && curOdo >= prevOdo
            ? Number((curOdo - prevOdo).toFixed(2))
            : null;
        const qty = Number(iss.quantityLitres || 0);
        const avg =
          dist !== null && qty > 0 ? Number((dist / qty).toFixed(2)) : null;

        map.set(iss.id, {
          lastOdometer: prevOdo,
          currentOdometer: curOdo,
          distanceKm: dist,
          avgKmPerL: avg,
        });

        if (curOdo !== null) {
          prevOdo = curOdo;
        }
      }
    }
    return map;
  }, [fuel?.issues]);

  // Auto-detect Last Odometer & last driver for currently selected vehicle
  const autoLastOdoForVehicle = useMemo(() => {
    if (!selectedVehicle) return 0;
    const issuesForVehicle = (fuel?.issues ?? []).filter(
      (i) =>
        (i.vehicle?.id && i.vehicle.id === selectedVehicle.id) ||
        i.vehicle?.registrationNo === selectedVehicle.registrationNo
    );
    const withOdo = issuesForVehicle.find(
      (i) => i.odometerReading !== null && Number(i.odometerReading) > 0
    );
    if (withOdo) return Number(withOdo.odometerReading);
    return Number(selectedVehicle.currentOdometer || 0);
  }, [selectedVehicle, fuel?.issues]);

  const effectiveLastOdo =
    iLastOdoOverride !== null
      ? Number(iLastOdoOverride || 0)
      : autoLastOdoForVehicle;

  // Auto-fill driver name when switching vehicle or opening ticket form
  useEffect(() => {
    if (!selectedVehicle) return;
    const lastTicketDriver = (fuel?.issues ?? []).find(
      (i) =>
        ((i.vehicle?.id && i.vehicle.id === selectedVehicle.id) ||
          i.vehicle?.registrationNo === selectedVehicle.registrationNo) &&
        Boolean(i.operatorOrDriver)
    )?.operatorOrDriver;
    setIDriver(
      selectedVehicle.assignedDriver?.fullName || lastTicketDriver || ""
    );
    setILastOdoOverride(null);
  }, [selectedVehicle?.id]);

  // Live odometer average calculation for the ticket form
  const issueQtyNum = Number(iQty || 0);
  const currentOdoNum = iMeter.trim() !== "" ? Number(iMeter) : null;
  const odoBelowLast =
    iTargetType === "VEHICLE" &&
    currentOdoNum !== null &&
    currentOdoNum < effectiveLastOdo;
  const liveDistanceKm =
    iTargetType === "VEHICLE" &&
    currentOdoNum !== null &&
    currentOdoNum >= effectiveLastOdo
      ? Number((currentOdoNum - effectiveLastOdo).toFixed(2))
      : null;
  const liveAverageKmPerL =
    liveDistanceKm !== null && issueQtyNum > 0
      ? Number((liveDistanceKm / issueQtyNum).toFixed(2))
      : null;

  const tankAvailNum = Number(selectedIssueTank?.currentBalance ?? 0);
  const tankAfterNum =
    tankAvailNum - (Number.isFinite(issueQtyNum) ? issueQtyNum : 0);
  const insufficientForTicket =
    Boolean(selectedIssueTank) && issueQtyNum > 0 && issueQtyNum > tankAvailNum;

  const dieselStock = useMemo(
    () =>
      (fuel?.tanks ?? [])
        .filter((t) => !isPetrol(t.fuelType))
        .reduce((s, t) => s + Number(t.currentBalance), 0),
    [fuel?.tanks]
  );
  const petrolStock = useMemo(
    () =>
      (fuel?.tanks ?? [])
        .filter((t) => isPetrol(t.fuelType))
        .reduce((s, t) => s + Number(t.currentBalance), 0),
    [fuel?.tanks]
  );

  const todayStr = new Date().toISOString().slice(0, 10);
  const todayTicketsCount = useMemo(
    () =>
      (fuel?.issues ?? []).filter((i) => i.issuedAt.slice(0, 10) === todayStr)
        .length,
    [fuel?.issues, todayStr]
  );

  const filteredIssues = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return (fuel?.issues ?? []).filter((iss) => {
      if (filterVehicleReg) {
        if ((iss.vehicle?.registrationNo ?? "") !== filterVehicleReg)
          return false;
      }
      if (filterFuelType === "DIESEL" && isPetrol(iss.tank.fuelType))
        return false;
      if (filterFuelType === "PETROL" && !isPetrol(iss.tank.fuelType))
        return false;
      if (q) {
        const hay = [
          iss.issueNumber,
          iss.vehicle?.registrationNo ?? "",
          iss.vehicle?.model ?? "",
          iss.vehicle?.vehicleCategory ?? "",
          iss.machinery?.code ?? "",
          iss.machinery?.name ?? "",
          iss.operatorOrDriver ?? "",
          iss.tank.code,
          iss.tank.name,
          iss.remarks ?? "",
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [fuel?.issues, filterVehicleReg, filterFuelType, searchQuery]);

  const filteredTotals = useMemo(() => {
    return filteredIssues.reduce(
      (acc, iss) => ({
        count: acc.count + 1,
        litres: acc.litres + Number(iss.quantityLitres),
        cost: acc.cost + Number(iss.estimatedCost),
      }),
      { count: 0, litres: 0, cost: 0 }
    );
  }, [filteredIssues]);

  const createTank = useMutation({
    mutationFn: () =>
      apiFetch("/api/v1/fuel/tanks", {
        method: "POST",
        body: JSON.stringify({
          code: tankCode,
          name: tankName,
          fuelType: tankFuelType,
          capacityLitres: tankCap,
          openingBalance: tankOpen,
        }),
      }),
    onSuccess: () => {
      setErrorMsg(null);
      setSuccessMsg(
        `${formatFuelTypeLabel(tankFuelType)} tank ${tankCode.toUpperCase()} added successfully.`
      );
      setTankCode("");
      setTankName("");
      setTankOpen("0");
      setModal(null);
      queryClient.invalidateQueries({ queryKey: ["fuel"] });
      queryClient.invalidateQueries({ queryKey: ["crusher-dashboard"] });
    },
    onError: (e) => {
      setSuccessMsg(null);
      setErrorMsg(e instanceof Error ? e.message : "Failed to create tank");
    },
  });

  const recordPurchase = useMutation({
    mutationFn: () => {
      const targetTank = pMode === "BULK_TANK" ? selectedPurchaseTank : null;
      return apiFetch("/api/v1/fuel/purchases", {
        method: "POST",
        body: JSON.stringify({
          purchaseMode: pMode,
          tankId: targetTank?.id,
          fuelType: targetTank ? targetTank.fuelType : pFuelType,
          supplierName: pSupplier,
          purchaseDate: new Date().toISOString().slice(0, 10),
          quantityLitres: pQty,
          ratePerLitre: pRate,
          invoiceNumber: pInv || undefined,
          idempotencyKey: `fp-${Date.now()}`,
        }),
      });
    },
    onSuccess: () => {
      setErrorMsg(null);
      setSuccessMsg(`Added ${pQty} L to tank / fuel stock.`);
      setPSupplier("");
      setPQty("");
      setPInv("");
      setModal(null);
      queryClient.invalidateQueries({ queryKey: ["fuel"] });
      queryClient.invalidateQueries({ queryKey: ["crusher-dashboard"] });
    },
    onError: (e) => {
      setSuccessMsg(null);
      setErrorMsg(e instanceof Error ? e.message : "Failed to record refill");
    },
  });

  const issueFuel = useMutation({
    mutationFn: async () => {
      const tankIdToUse = selectedIssueTank?.id;
      if (!tankIdToUse) throw new Error("Please add or select a fuel tank first.");
      if (iTargetType === "VEHICLE" && !selectedVehicle?.id) {
        throw new Error("Please add or select a vehicle first.");
      }
      if (iTargetType === "MACHINERY" && !selectedMachinery?.id) {
        throw new Error("Please add or select machinery first.");
      }
      if (odoBelowLast) {
        throw new Error(
          `Current odometer (${currentOdoNum} km) cannot be less than Last odometer (${effectiveLastOdo} km).`
        );
      }

      const balBefore = Number(selectedIssueTank?.currentBalance ?? 0);
      const qtyVal = Number(iQty || 0);
      const parsedDate = iIssuedAt ? new Date(iIssuedAt) : new Date();
      const issuedAtIso = Number.isNaN(parsedDate.getTime())
        ? new Date().toISOString()
        : parsedDate.toISOString();

      const snapshotMetrics: TicketComputedMetrics | undefined =
        iTargetType === "VEHICLE"
          ? {
              lastOdometer: effectiveLastOdo,
              currentOdometer: currentOdoNum,
              distanceKm: liveDistanceKm,
              avgKmPerL: liveAverageKmPerL,
            }
          : undefined;

      const created = await apiFetch<FuelIssueItem>("/api/v1/fuel/issues", {
        method: "POST",
        body: JSON.stringify({
          tankId: tankIdToUse,
          targetType: iTargetType,
          vehicleId: iTargetType === "VEHICLE" ? selectedVehicle?.id : undefined,
          machineryId:
            iTargetType === "MACHINERY" ? selectedMachinery?.id : undefined,
          quantityLitres: iQty,
          odometerReading:
            iTargetType === "VEHICLE" && iMeter.trim() !== ""
              ? iMeter.trim()
              : undefined,
          hourMeterReading:
            iTargetType === "MACHINERY" && iMeter.trim() !== ""
              ? iMeter.trim()
              : undefined,
          operatorOrDriver:
            iDriver.trim() ||
            selectedVehicle?.assignedDriver?.fullName ||
            undefined,
          issuedAt: issuedAtIso,
          remarks: iRemarks.trim() || undefined,
          idempotencyKey: `fi-${Date.now()}`,
        }),
      });

      const hydratedIssue: FuelIssueItem = {
        ...created,
        tank: created.tank ?? {
          code: selectedIssueTank?.code ?? "",
          name: selectedIssueTank?.name ?? "",
          fuelType: selectedIssueTank?.fuelType ?? "HSD_DIESEL",
        },
        vehicle:
          created.vehicle ??
          (iTargetType === "VEHICLE" && selectedVehicle
            ? {
                id: selectedVehicle.id,
                registrationNo: selectedVehicle.registrationNo,
                model: selectedVehicle.model,
                vehicleCategory: selectedVehicle.vehicleCategory,
              }
            : null),
        machinery:
          created.machinery ??
          (iTargetType === "MACHINERY" && selectedMachinery
            ? {
                id: selectedMachinery.id,
                code: selectedMachinery.code,
                name: selectedMachinery.name,
                category: selectedMachinery.category,
              }
            : null),
      };

      return {
        issue: hydratedIssue,
        metrics: snapshotMetrics,
        tankBalanceBefore: balBefore.toFixed(2),
        tankBalanceAfter: Math.max(0, balBefore - qtyVal).toFixed(2),
      };
    },
    onSuccess: (payload) => {
      setErrorMsg(null);
      const avgNote =
        payload.metrics?.avgKmPerL !== null &&
        payload.metrics?.avgKmPerL !== undefined
          ? ` (Avg: ${payload.metrics.avgKmPerL.toFixed(2)} km/L)`
          : "";
      setSuccessMsg(
        `Fuel Ticket ${payload.issue.issueNumber} saved${avgNote} — ${Number(
          payload.issue.quantityLitres
        )} L deducted from ${payload.issue.tank.code}.`
      );
      setActiveTicket(payload);
      setIQty("");
      setIMeter("");
      setIRemarks("");
      setILastOdoOverride(null);
      setIIssuedAt(getLocalDateTimeValue());
      setModal(null);
      queryClient.invalidateQueries({ queryKey: ["fuel"] });
      queryClient.invalidateQueries({ queryKey: ["crusher-dashboard"] });
      queryClient.invalidateQueries({ queryKey: ["crusher-fleet"] });
      if (shouldPrintAfterSave) {
        setShouldPrintAfterSave(false);
        setTimeout(() => window.print(), 250);
      }
    },
    onError: (e) => {
      setSuccessMsg(null);
      setShouldPrintAfterSave(false);
      setErrorMsg(
        e instanceof Error ? e.message : "Failed to generate fuel ticket"
      );
    },
  });

  const reconcileTank = useMutation({
    mutationFn: () =>
      apiFetch("/api/v1/fuel/reconcile", {
        method: "POST",
        body: JSON.stringify({
          tankId: rTankId || fuel?.tanks[0]?.id,
          reconcileDate: new Date().toISOString().slice(0, 10),
          physicalLitres: rPhysical,
          reason: rReason || "Tank stock update",
        }),
      }),
    onSuccess: () => {
      setErrorMsg(null);
      setSuccessMsg(`Tank stock updated to ${rPhysical} L.`);
      setRPhysical("");
      setRReason("Dipstick / tank balance update");
      setModal(null);
      queryClient.invalidateQueries({ queryKey: ["fuel"] });
      queryClient.invalidateQueries({ queryKey: ["crusher-dashboard"] });
    },
    onError: (e) => {
      setSuccessMsg(null);
      setErrorMsg(e instanceof Error ? e.message : "Failed to update tank stock");
    },
  });

  return (
    <div className="space-y-5">
      {/* Main Screen Content (hidden while printing an open ticket) */}
      <div className={`space-y-5 ${activeTicket ? "print:hidden" : ""}`}>
        {/* Header + Action Buttons */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs print:hidden">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#091D2E] text-[#F58E26]">
              <Fuel className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-bold text-slate-900">
                Diesel &amp; Petrol Tanks · Fuel Tickets
              </h1>
              <p className="text-xs text-slate-500">
                Update Diesel/Petrol tanks, enter vehicle fuel quantity &amp;
                current odometer to auto-calculate mileage average, and print
                tickets.
              </p>
            </div>
          </div>

          {canCreate && (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  setIIssuedAt(getLocalDateTimeValue());
                  setModal(modal === "ticket" ? null : "ticket");
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#F58E26] px-4 py-2 text-xs font-bold text-white shadow-xs hover:bg-[#e07d1b]"
              >
                <Ticket className="h-4 w-4" />
                + Generate Fuel Ticket
              </button>
              <button
                type="button"
                onClick={() =>
                  setModal(modal === "purchase" ? null : "purchase")
                }
                className="inline-flex items-center gap-1 rounded-xl bg-[#0F7097] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#094B66]"
              >
                <Droplets className="h-3.5 w-3.5" />
                + Refill Tank
              </button>
              <button
                type="button"
                onClick={() =>
                  setModal(modal === "reconcile" ? null : "reconcile")
                }
                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Update Stock
              </button>
              <button
                type="button"
                onClick={() => setModal(modal === "tank" ? null : "tank")}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Diesel / Petrol Tank
              </button>
            </div>
          )}
        </div>

        {/* KPI Strip */}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-2xl border border-[#0F7097]/30 bg-[#091D2E] p-4 text-white shadow-xs">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Diesel Tank Stock
            </p>
            <p className="mt-1 text-2xl font-extrabold text-[#F58E26] tabular-nums">
              {isLoading ? "—" : `${dieselStock.toLocaleString("en-IN")} L`}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-400">
              {(fuel?.tanks ?? []).filter((t) => !isPetrol(t.fuelType)).length}{" "}
              Diesel tank(s)
            </p>
          </div>
          <div className="rounded-2xl border border-[#0F7097]/30 bg-[#091D2E] p-4 text-white shadow-xs">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Petrol Tank Stock
            </p>
            <p className="mt-1 text-2xl font-extrabold text-sky-300 tabular-nums">
              {isLoading ? "—" : `${petrolStock.toLocaleString("en-IN")} L`}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-400">
              {(fuel?.tanks ?? []).filter((t) => isPetrol(t.fuelType)).length}{" "}
              Petrol tank(s)
            </p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
            <p className="text-xs font-medium text-slate-500">
              Issued Today (Tickets)
            </p>
            <p className="mt-1 text-2xl font-bold text-[#B8590B] tabular-nums">
              {Number(fuel?.summary.issuedToday ?? 0).toLocaleString("en-IN")} L
            </p>
            <p className="text-[11px] text-slate-500">
              {todayTicketsCount} ticket(s) today
            </p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
            <p className="text-xs font-medium text-slate-500">
              Monthly Fuel Spend
            </p>
            <p className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">
              ₹{Number(fuel?.summary.monthlySpend ?? 0).toLocaleString("en-IN")}
            </p>
            <p className="text-[11px] text-slate-500">
              Refilled today:{" "}
              {Number(fuel?.summary.purchasedToday ?? 0).toLocaleString(
                "en-IN"
              )}{" "}
              L
            </p>
          </div>
        </div>

        {errorMsg && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700">
            {errorMsg}
          </div>
        )}
        {successMsg && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-800">
            <span>{successMsg}</span>
            {activeTicket && (
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-3 py-1 text-[11px] font-bold text-white hover:bg-emerald-800"
              >
                <Printer className="h-3.5 w-3.5" />
                Print Ticket ({activeTicket.issue.issueNumber})
              </button>
            )}
          </div>
        )}

        {/* Action Form 1: Add Diesel / Petrol Tank */}
        {modal === "tank" && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              createTank.mutate();
            }}
            className="space-y-3 rounded-2xl border-2 border-[#0F7097]/30 bg-white p-4 shadow-xs"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900">
                Add New Diesel / Petrol Storage Tank
              </h2>
              <button
                type="button"
                onClick={() => setModal(null)}
                className="text-slate-400 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                  Fuel Type *
                </label>
                <select
                  value={tankFuelType}
                  onChange={(e) =>
                    setTankFuelType(e.target.value as "HSD_DIESEL" | "PETROL")
                  }
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold"
                >
                  <option value="HSD_DIESEL">Diesel (HSD)</option>
                  <option value="PETROL">Petrol</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                  Tank Code *
                </label>
                <input
                  type="text"
                  required
                  placeholder={
                    tankFuelType === "PETROL"
                      ? "e.g. PETROL-01"
                      : "e.g. DIESEL-02"
                  }
                  value={tankCode}
                  onChange={(e) => setTankCode(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                  Tank Name *
                </label>
                <input
                  type="text"
                  required
                  placeholder={
                    tankFuelType === "PETROL"
                      ? "Petrol Drum / Tank"
                      : "Main Diesel Tank"
                  }
                  value={tankName}
                  onChange={(e) => setTankName(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                  Capacity (Litres) *
                </label>
                <input
                  type="number"
                  required
                  value={tankCap}
                  onChange={(e) => setTankCap(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                  Opening Stock (L) *
                </label>
                <input
                  type="number"
                  required
                  value={tankOpen}
                  onChange={(e) => setTankOpen(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div className="flex items-end">
                <button
                  type="submit"
                  disabled={createTank.isPending}
                  className="w-full rounded-lg bg-[#0F7097] px-4 py-2 text-xs font-bold text-white hover:bg-[#094B66]"
                >
                  {createTank.isPending ? "Saving..." : "Save Tank"}
                </button>
              </div>
            </div>
          </form>
        )}

        {/* Action Form 2: Refill / Purchase into Diesel or Petrol Tank */}
        {modal === "purchase" && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              recordPurchase.mutate();
            }}
            className="space-y-3 rounded-2xl border-2 border-[#0F7097]/30 bg-white p-4 shadow-xs"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900">
                Refill Diesel / Petrol Tank (Add Purchased Fuel)
              </h2>
              <button
                type="button"
                onClick={() => setModal(null)}
                className="text-slate-400 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                  Purchase Mode
                </label>
                <select
                  value={pMode}
                  onChange={(e) => setPMode(e.target.value as typeof pMode)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                >
                  <option value="BULK_TANK">Add to Storage Tank</option>
                  <option value="DIRECT_PUMP">Direct Petrol Pump</option>
                  <option value="DIRECT_VEHICLE">Direct to Vehicle</option>
                  <option value="DIRECT_MACHINERY">Direct to Machinery</option>
                </select>
              </div>
              {pMode === "BULK_TANK" ? (
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                    Select Tank (Diesel / Petrol)
                  </label>
                  <select
                    value={pTankId || fuel?.tanks[0]?.id || ""}
                    onChange={(e) => setPTankId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold"
                  >
                    {(fuel?.tanks ?? []).map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.code} ({formatFuelTypeLabel(t.fuelType)}) —{" "}
                        {Number(t.currentBalance)} L
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                    Fuel Type
                  </label>
                  <select
                    value={pFuelType}
                    onChange={(e) =>
                      setPFuelType(e.target.value as "HSD_DIESEL" | "PETROL")
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold"
                  >
                    <option value="HSD_DIESEL">Diesel</option>
                    <option value="PETROL">Petrol</option>
                  </select>
                </div>
              )}
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                  Supplier / Pump Name *
                </label>
                <input
                  type="text"
                  required
                  placeholder="IOCL / HPCL / Pump"
                  value={pSupplier}
                  onChange={(e) => setPSupplier(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                  Added Litres *
                </label>
                <input
                  type="number"
                  step="0.01"
                  required
                  placeholder="e.g. 2000"
                  value={pQty}
                  onChange={(e) => setPQty(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                  Rate / Litre (₹) *
                </label>
                <input
                  type="number"
                  step="0.01"
                  required
                  value={pRate}
                  onChange={(e) => setPRate(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div className="flex items-end">
                <button
                  type="submit"
                  disabled={recordPurchase.isPending}
                  className="w-full rounded-lg bg-[#0F7097] px-4 py-2 text-xs font-bold text-white hover:bg-[#094B66]"
                >
                  {recordPurchase.isPending
                    ? "Updating..."
                    : "Update Tank Stock"}
                </button>
              </div>
            </div>
          </form>
        )}

        {/* Action Form 3: Update Physical Stock / Dip Balance */}
        {modal === "reconcile" && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              reconcileTank.mutate();
            }}
            className="space-y-3 rounded-2xl border-2 border-amber-300 bg-white p-4 shadow-xs"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900">
                Direct Tank Stock Update (Dip / Current Litres)
              </h2>
              <button
                type="button"
                onClick={() => setModal(null)}
                className="text-slate-400 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid gap-3 sm:grid-cols-4">
              <select
                value={rTankId || fuel?.tanks[0]?.id || ""}
                onChange={(e) => setRTankId(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold"
              >
                {(fuel?.tanks ?? []).map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.code} ({formatFuelTypeLabel(t.fuelType)} · Book:{" "}
                    {Number(t.currentBalance)} L)
                  </option>
                ))}
              </select>
              <input
                type="number"
                step="0.01"
                required
                placeholder="Actual Current Stock in Tank (L) *"
                value={rPhysical}
                onChange={(e) => setRPhysical(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
              <input
                type="text"
                required
                placeholder="Reason (e.g. Morning dip reading)"
                value={rReason}
                onChange={(e) => setRReason(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
              <button
                type="submit"
                disabled={reconcileTank.isPending}
                className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800"
              >
                {reconcileTank.isPending ? "Saving..." : "Set Tank Stock"}
              </button>
            </div>
          </form>
        )}

        {/* Action Form 4: Simple Vehicle Fuel Ticket with Auto Last Odo & Average km/L */}
        {modal === "ticket" && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              issueFuel.mutate();
            }}
            className="space-y-4 rounded-2xl border-2 border-[#F58E26] bg-[#FFFDF9] p-5 shadow-sm"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-200 pb-3">
              <div className="flex items-center gap-2">
                <Ticket className="h-5 w-5 text-[#F58E26]" />
                <div>
                  <h2 className="text-sm font-bold text-slate-900">
                    New Fuel Ticket (Auto Last Odo &amp; Mileage Average)
                  </h2>
                  <p className="text-[11px] text-slate-500">
                    Pick vehicle, enter fuel quantity &amp; current odometer —
                    tank deducts automatically and calculates average (km/L).
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-[11px] font-semibold">
                  <button
                    type="button"
                    onClick={() => setITargetType("VEHICLE")}
                    className={`rounded-md px-2.5 py-1 ${
                      iTargetType === "VEHICLE"
                        ? "bg-[#091D2E] text-white"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    Vehicle
                  </button>
                  <button
                    type="button"
                    onClick={() => setITargetType("MACHINERY")}
                    className={`rounded-md px-2.5 py-1 ${
                      iTargetType === "MACHINERY"
                        ? "bg-[#091D2E] text-white"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    Machinery
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setModal(null)}
                  className="text-slate-400 hover:text-slate-700"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Row 1: Tank, Which Vehicle, Vehicle Number, Driver Name, Date & Time */}
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                  Tank (Diesel / Petrol) *
                </label>
                <select
                  value={selectedIssueTank?.id || ""}
                  onChange={(e) => setITankId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold"
                >
                  {(fuel?.tanks ?? []).map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.code} ({formatFuelTypeLabel(t.fuelType)}) —{" "}
                      {Number(t.currentBalance).toLocaleString("en-IN")} L left
                    </option>
                  ))}
                </select>
              </div>

              {iTargetType === "VEHICLE" ? (
                <div>
                  <div className="mb-1 flex items-center justify-between">
                    <label className="text-[11px] font-semibold text-slate-700">
                      Which Vehicle &amp; Vehicle No. *
                    </label>
                    <Link
                      href="/crusher/vehicles"
                      className="text-[10px] font-semibold text-[#0F7097] hover:underline"
                    >
                      + Vehicles
                    </Link>
                  </div>
                  <select
                    value={selectedVehicle?.id || ""}
                    onChange={(e) => setIVehicleId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold"
                  >
                    {(fleet?.vehicles ?? []).length === 0 ? (
                      <option value="">No vehicles added yet</option>
                    ) : (
                      (fleet?.vehicles ?? []).map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.vehicleCategory} · {v.model} — {v.registrationNo}
                        </option>
                      ))
                    )}
                  </select>
                </div>
              ) : (
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                    Which Machinery *
                  </label>
                  <select
                    value={selectedMachinery?.id || ""}
                    onChange={(e) => setIMachineryId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold"
                  >
                    {(fleet?.machinery ?? []).length === 0 ? (
                      <option value="">No machinery added yet</option>
                    ) : (
                      (fleet?.machinery ?? []).map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.code} — {m.name}
                        </option>
                      ))
                    )}
                  </select>
                </div>
              )}

              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                  Driver Name
                </label>
                <input
                  type="text"
                  placeholder="Driver / operator name"
                  value={iDriver}
                  onChange={(e) => setIDriver(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                  Date &amp; Time *
                </label>
                <input
                  type="datetime-local"
                  required
                  value={iIssuedAt}
                  onChange={(e) => setIIssuedAt(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-mono"
                />
              </div>
            </div>

            {/* Auto-Selected Vehicle Details Strip */}
            {iTargetType === "VEHICLE" && selectedVehicle && (
              <div className="flex flex-wrap items-center gap-x-6 gap-y-1 rounded-xl border border-[#0F7097]/25 bg-sky-50/70 px-3.5 py-2 text-xs">
                <span>
                  Vehicle:{" "}
                  <strong className="text-slate-900">
                    {selectedVehicle.vehicleCategory} ({selectedVehicle.model})
                  </strong>
                </span>
                <span>
                  Vehicle Number:{" "}
                  <strong className="font-mono text-[#094B66]">
                    {selectedVehicle.registrationNo}
                  </strong>
                </span>
                <span>
                  Last Odo:{" "}
                  <strong className="font-mono text-slate-900">
                    {autoLastOdoForVehicle.toLocaleString("en-IN")} km
                  </strong>
                </span>
              </div>
            )}

            {/* Row 2: Fuel Quantity, Last Odo (auto), Current Odo, Calculated Average */}
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                  {formatFuelTypeLabel(selectedIssueTank?.fuelType)} Quantity
                  (Litres) *
                </label>
                <input
                  type="number"
                  step="0.01"
                  required
                  placeholder="e.g. 40"
                  value={iQty}
                  onChange={(e) => setIQty(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-bold text-[#B8590B]"
                />
              </div>

              {iTargetType === "VEHICLE" ? (
                <>
                  <div>
                    <div className="mb-1 flex items-center justify-between">
                      <label className="text-[11px] font-semibold text-slate-700">
                        Last Odometer (Auto)
                      </label>
                      {iLastOdoOverride === null ? (
                        <button
                          type="button"
                          onClick={() =>
                            setILastOdoOverride(String(autoLastOdoForVehicle))
                          }
                          className="text-[10px] font-semibold text-[#0F7097] hover:underline"
                        >
                          Edit
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setILastOdoOverride(null)}
                          className="text-[10px] font-semibold text-slate-500 hover:underline"
                        >
                          Auto ({autoLastOdoForVehicle})
                        </button>
                      )}
                    </div>
                    <input
                      type="number"
                      step="0.01"
                      readOnly={iLastOdoOverride === null}
                      value={
                        iLastOdoOverride !== null
                          ? iLastOdoOverride
                          : String(autoLastOdoForVehicle)
                      }
                      onChange={(e) => setILastOdoOverride(e.target.value)}
                      className={`w-full rounded-lg border px-3 py-2 font-mono text-sm font-bold ${
                        iLastOdoOverride === null
                          ? "border-slate-200 bg-slate-100 text-slate-700"
                          : "border-[#0F7097] bg-white text-slate-900"
                      }`}
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                      Current Odometer Reading (km) *
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      required
                      placeholder={`Above ${effectiveLastOdo}`}
                      value={iMeter}
                      onChange={(e) => setIMeter(e.target.value)}
                      className={`w-full rounded-lg border bg-white px-3 py-2 font-mono text-sm font-bold ${
                        odoBelowLast
                          ? "border-rose-500 text-rose-700"
                          : "border-slate-300 text-slate-900"
                      }`}
                    />
                  </div>

                  <div
                    className={`rounded-xl border px-3.5 py-2 ${
                      odoBelowLast
                        ? "border-rose-300 bg-rose-50"
                        : liveAverageKmPerL !== null
                          ? "border-emerald-300 bg-emerald-50"
                          : "border-slate-200 bg-white"
                    }`}
                  >
                    <div className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                      <Gauge className="h-3.5 w-3.5 text-[#0F7097]" />
                      <span>Calculated Average</span>
                    </div>
                    {odoBelowLast ? (
                      <p className="mt-0.5 text-xs font-bold text-rose-700">
                        Current odo &lt; Last odo ({effectiveLastOdo} km)
                      </p>
                    ) : liveAverageKmPerL !== null ? (
                      <div className="mt-0.5 flex items-baseline justify-between gap-2">
                        <span className="font-mono text-lg font-extrabold text-emerald-700">
                          {liveAverageKmPerL.toFixed(2)} km/L
                        </span>
                        <span className="font-mono text-[11px] text-slate-600">
                          +{liveDistanceKm?.toLocaleString("en-IN")} km
                        </span>
                      </div>
                    ) : (
                      <p className="mt-1 text-[11px] text-slate-500">
                        Enter qty &amp; current odo
                      </p>
                    )}
                  </div>
                </>
              ) : (
                <>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                      Hour Meter Reading
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      placeholder="Current hours"
                      value={iMeter}
                      onChange={(e) => setIMeter(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                      Remarks / Site Note
                    </label>
                    <input
                      type="text"
                      placeholder="Optional note"
                      value={iRemarks}
                      onChange={(e) => setIRemarks(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                    />
                  </div>
                </>
              )}
            </div>

            {/* Footer: Tank Deduction Preview + Optional Note + Save/Print */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs">
              <div className="flex flex-wrap items-center gap-4">
                <span>
                  Tank Stock:{" "}
                  <strong className="font-mono">
                    {tankAvailNum.toLocaleString("en-IN")} L
                  </strong>
                </span>
                <span>
                  Deduct:{" "}
                  <strong className="font-mono text-[#B8590B]">
                    -{Number(iQty || 0).toLocaleString("en-IN")} L
                  </strong>
                </span>
                <span
                  className={
                    insufficientForTicket
                      ? "font-bold text-rose-600"
                      : "text-emerald-700"
                  }
                >
                  Balance After:{" "}
                  <strong className="font-mono">
                    {insufficientForTicket
                      ? `Insufficient (${tankAfterNum.toFixed(2)} L)`
                      : `${Math.max(0, tankAfterNum).toLocaleString("en-IN")} L`}
                  </strong>
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {iTargetType === "VEHICLE" && (
                  <input
                    type="text"
                    placeholder="Remarks (optional)"
                    value={iRemarks}
                    onChange={(e) => setIRemarks(e.target.value)}
                    className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                  />
                )}
                <button
                  type="submit"
                  disabled={
                    issueFuel.isPending || insufficientForTicket || odoBelowLast
                  }
                  onClick={() => setShouldPrintAfterSave(false)}
                  className="rounded-lg border border-[#0F7097] bg-white px-3.5 py-2 text-xs font-bold text-[#0F7097] hover:bg-[#0F7097]/10 disabled:opacity-50"
                >
                  {issueFuel.isPending && !shouldPrintAfterSave
                    ? "Saving..."
                    : "Save Fuel Ticket"}
                </button>
                <button
                  type="submit"
                  disabled={
                    issueFuel.isPending || insufficientForTicket || odoBelowLast
                  }
                  onClick={() => setShouldPrintAfterSave(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#F58E26] px-4 py-2 text-xs font-bold text-white shadow-xs hover:bg-[#e07d1b] disabled:opacity-50"
                >
                  <Printer className="h-3.5 w-3.5" />
                  {issueFuel.isPending && shouldPrintAfterSave
                    ? "Generating..."
                    : "Save & Print Ticket"}
                </button>
              </div>
            </div>
          </form>
        )}

        {/* Storage Tanks Grid (Diesel & Petrol) */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900">
              Storage Tanks ({fuel?.tanks.length ?? 0})
            </h2>
            <span className="text-xs text-slate-500">
              Click any tank action to refill or issue a vehicle fuel ticket
            </span>
          </div>
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {(fuel?.tanks ?? []).map((t) => {
              const pct = Math.min(
                100,
                Math.round(
                  (Number(t.currentBalance) /
                    Math.max(1, Number(t.capacityLitres))) *
                    100
                )
              );
              const low =
                Number(t.currentBalance) <= Number(t.minStockThreshold);
              const petrol = isPetrol(t.fuelType);
              return (
                <div
                  key={t.id}
                  className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono text-[11px] font-semibold text-slate-500">
                          {t.code}
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                            petrol
                              ? "bg-sky-100 text-sky-800"
                              : "bg-amber-100 text-amber-800"
                          }`}
                        >
                          {formatFuelTypeLabel(t.fuelType)}
                        </span>
                      </div>
                      <h3 className="mt-0.5 text-sm font-bold text-slate-900">
                        {t.name}
                      </h3>
                    </div>
                    {low && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-bold text-rose-700">
                        <AlertTriangle className="h-3 w-3" /> LOW
                      </span>
                    )}
                  </div>

                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                    <div
                      className={`h-full transition-all ${
                        low
                          ? "bg-rose-500"
                          : petrol
                            ? "bg-[#0F7097]"
                            : "bg-[#F58E26]"
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>

                  <div className="flex justify-between font-mono text-xs">
                    <span className="font-bold text-slate-900">
                      {Number(t.currentBalance).toLocaleString("en-IN")} L
                    </span>
                    <span className="text-slate-500">
                      Cap: {Number(t.capacityLitres).toLocaleString("en-IN")} L (
                      {pct}%)
                    </span>
                  </div>

                  {canCreate && (
                    <div className="flex flex-wrap gap-1.5 border-t border-slate-100 pt-2.5">
                      <button
                        type="button"
                        onClick={() => {
                          setITankId(t.id);
                          setIIssuedAt(getLocalDateTimeValue());
                          setModal("ticket");
                        }}
                        className="flex-1 rounded-lg bg-[#091D2E] px-2.5 py-1.5 text-[11px] font-bold text-[#F58E26] hover:bg-[#0F7097] hover:text-white"
                      >
                        Issue Ticket
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setPMode("BULK_TANK");
                          setPTankId(t.id);
                          setModal("purchase");
                        }}
                        className="rounded-lg border border-[#0F7097]/30 bg-sky-50 px-2.5 py-1.5 text-[11px] font-semibold text-[#094B66] hover:bg-sky-100"
                      >
                        + Refill
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setRTankId(t.id);
                          setRPhysical(String(Number(t.currentBalance)));
                          setModal("reconcile");
                        }}
                        className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-50"
                      >
                        Edit Stock
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Vehicle-wise Fuel Log & Tickets Table */}
        <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Vehicle Fuel Tickets &amp; Average Log ({filteredTotals.count})
              </h2>
              <p className="text-xs text-slate-500">
                Shows Vehicle, Vehicle Number, Driver, Date &amp; Time, Last &amp;
                Current Odometer, and Calculated Average (km/L).
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  placeholder="Search ticket # / vehicle / driver..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white py-1.5 pl-8 pr-3 text-xs"
                />
              </div>
              <select
                value={filterVehicleReg}
                onChange={(e) => setFilterVehicleReg(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium"
              >
                <option value="">All Vehicles / Machinery</option>
                {(fleet?.vehicles ?? []).map((v) => (
                  <option key={v.id} value={v.registrationNo}>
                    {v.registrationNo} ({v.model})
                  </option>
                ))}
              </select>
              <select
                value={filterFuelType}
                onChange={(e) =>
                  setFilterFuelType(
                    e.target.value as "ALL" | "DIESEL" | "PETROL"
                  )
                }
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium"
              >
                <option value="ALL">Diesel &amp; Petrol</option>
                <option value="DIESEL">Diesel Only</option>
                <option value="PETROL">Petrol Only</option>
              </select>
            </div>
          </div>

          {filterVehicleReg && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#0F7097]/30 bg-sky-50 px-4 py-2.5 text-xs">
              <div className="flex items-center gap-2 font-bold text-[#094B66]">
                <Truck className="h-4 w-4" />
                <span>Vehicle Summary: {filterVehicleReg}</span>
              </div>
              <div className="flex flex-wrap gap-4 font-mono">
                <span>
                  Tickets: <strong>{filteredTotals.count}</strong>
                </span>
                <span>
                  Total Fuel Used:{" "}
                  <strong className="text-[#B8590B]">
                    {filteredTotals.litres.toLocaleString("en-IN", {
                      maximumFractionDigits: 2,
                    })}{" "}
                    L
                  </strong>
                </span>
                <span>
                  Est. Cost:{" "}
                  <strong>
                    ₹
                    {filteredTotals.cost.toLocaleString("en-IN", {
                      maximumFractionDigits: 2,
                    })}
                  </strong>
                </span>
              </div>
            </div>
          )}

          {filteredIssues.length === 0 ? (
            <p className="py-4 text-center text-xs text-slate-500">
              No fuel tickets match this filter yet.
            </p>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase text-slate-600">
                  <tr>
                    <th className="px-3 py-2">Ticket #</th>
                    <th className="px-3 py-2">Date &amp; Time</th>
                    <th className="px-3 py-2">Vehicle &amp; No.</th>
                    <th className="px-3 py-2">Driver</th>
                    <th className="px-3 py-2">Fuel &amp; Tank</th>
                    <th className="px-3 py-2 text-right">Qty (L)</th>
                    <th className="px-3 py-2 text-right">Last → Current Odo</th>
                    <th className="px-3 py-2 text-right">Calculated Avg</th>
                    <th className="px-3 py-2 text-right">Slip</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredIssues.map((iss) => {
                    const m = ticketMetricsById.get(iss.id);
                    return (
                      <tr key={iss.id} className="hover:bg-slate-50/70">
                        <td className="px-3 py-2 font-mono font-bold text-[#094B66]">
                          {iss.issueNumber}
                        </td>
                        <td className="px-3 py-2 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                          {new Date(iss.issuedAt).toLocaleString("en-IN", {
                            day: "2-digit",
                            month: "short",
                            year: "numeric",
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </td>
                        <td className="px-3 py-2">
                          <div className="inline-flex items-center gap-1.5 font-mono font-bold text-slate-900">
                            {iss.targetType === "VEHICLE" ? (
                              <Truck className="h-3.5 w-3.5 text-[#0F7097]" />
                            ) : (
                              <Wrench className="h-3.5 w-3.5 text-[#F58E26]" />
                            )}
                            <span>
                              {iss.vehicle?.registrationNo ??
                                iss.machinery?.code ??
                                iss.targetType}
                            </span>
                          </div>
                          {(iss.vehicle?.vehicleCategory || iss.vehicle?.model) && (
                            <div className="text-[11px] text-slate-500">
                              {[iss.vehicle?.vehicleCategory, iss.vehicle?.model]
                                .filter(Boolean)
                                .join(" · ")}
                            </div>
                          )}
                          {iss.machinery?.name && (
                            <div className="text-[11px] text-slate-500">
                              {iss.machinery.name}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2 text-slate-700">
                          {iss.operatorOrDriver || "—"}
                        </td>
                        <td className="px-3 py-2">
                          <span
                            className={`mr-1.5 rounded px-1.5 py-0.5 text-[10px] font-bold ${
                              isPetrol(iss.tank.fuelType)
                                ? "bg-sky-100 text-sky-800"
                                : "bg-amber-100 text-amber-800"
                            }`}
                          >
                            {formatFuelTypeLabel(iss.tank.fuelType)}
                          </span>
                          <span className="font-mono text-slate-600">
                            {iss.tank.code}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-right font-mono font-bold text-[#B8590B]">
                          {Number(iss.quantityLitres).toLocaleString("en-IN")} L
                        </td>
                        <td className="px-3 py-2 text-right font-mono text-[11px] text-slate-700 whitespace-nowrap">
                          {iss.targetType === "VEHICLE" ? (
                            m?.currentOdometer !== null &&
                            m?.currentOdometer !== undefined ? (
                              <span>
                                {m.lastOdometer !== null
                                  ? `${m.lastOdometer.toLocaleString("en-IN")} → `
                                  : ""}
                                <strong>
                                  {m.currentOdometer.toLocaleString("en-IN")} km
                                </strong>
                                {m.distanceKm !== null && (
                                  <span className="block text-[10px] text-slate-400">
                                    +{m.distanceKm.toLocaleString("en-IN")} km
                                  </span>
                                )}
                              </span>
                            ) : (
                              "—"
                            )
                          ) : iss.hourMeterReading ? (
                            `${iss.hourMeterReading} hrs`
                          ) : (
                            "—"
                          )}
                        </td>
                        <td className="px-3 py-2 text-right font-mono">
                          {m?.avgKmPerL !== null && m?.avgKmPerL !== undefined ? (
                            <span className="rounded-md bg-emerald-50 px-2 py-0.5 font-bold text-emerald-700">
                              {m.avgKmPerL.toFixed(2)} km/L
                            </span>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right">
                          <button
                            type="button"
                            onClick={() =>
                              setActiveTicket({
                                issue: iss,
                                metrics: ticketMetricsById.get(iss.id),
                              })
                            }
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:border-[#0F7097] hover:text-[#0F7097]"
                          >
                            <Printer className="h-3 w-3" />
                            Slip
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Efficiency + Tank Refills */}
        <div className="grid gap-6 lg:grid-cols-2">
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
            <h2 className="mb-3 text-sm font-bold text-slate-900">
              Vehicle-wise Fuel Totals &amp; Mileage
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
                      <button
                        type="button"
                        onClick={() => setFilterVehicleReg(v.vehicleNumber)}
                        className="font-mono font-bold text-[#094B66] hover:underline"
                      >
                        {v.vehicleNumber}
                      </button>
                      <p className="text-slate-500">
                        {v.tripCount} trips · {v.distanceKm} km ·{" "}
                        <strong>{v.issuedLitres} L</strong> used
                      </p>
                    </div>
                    <div className="text-right font-mono">
                      <p className="font-semibold text-slate-900">
                        {v.mileageKmPerL !== null
                          ? `${v.mileageKmPerL} km/L`
                          : "—"}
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
              Recent Tank Refills / Fuel Purchases ({fuel?.purchases.length ?? 0})
            </h2>
            {(fuel?.purchases ?? []).length === 0 ? (
              <p className="text-xs text-slate-500">
                No tank refills recorded yet.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 text-xs">
                {(fuel?.purchases ?? []).slice(0, 10).map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between py-2.5"
                  >
                    <div>
                      <p className="font-semibold text-slate-900">
                        {p.purchaseNumber} · {p.supplierName}
                      </p>
                      <p className="text-slate-500">
                        {formatFuelTypeLabel(p.tank?.fuelType ?? p.fuelType)}
                        {p.tank ? ` → ${p.tank.code}` : ` (${p.purchaseMode})`}{" "}
                        · {p.purchaseDate.slice(0, 10)}
                      </p>
                    </div>
                    <div className="text-right font-mono">
                      <p className="font-bold text-emerald-700">
                        +{Number(p.quantityLitres).toLocaleString("en-IN")} L
                      </p>
                      <p className="text-[11px] text-slate-500">
                        ₹{Number(p.totalCost).toLocaleString("en-IN")}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>

      {/* Printable Fuel Issue Ticket Modal / Print Slip */}
      {activeTicket && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 print:static print:inset-auto print:bg-white print:p-0">
          <div className="w-full max-w-lg rounded-2xl border-2 border-[#091D2E] bg-white p-6 shadow-xl print:max-w-none print:rounded-none print:border print:shadow-none">
            <div className="flex items-center justify-between border-b border-slate-200 pb-4">
              <div className="flex items-center gap-3">
                <CrusherLogo className="h-10 w-10" />
                <div>
                  <h2 className="text-base font-extrabold text-[#091D2E]">
                    JB Electronics · Fuel Issue Ticket
                  </h2>
                  <p className="text-xs text-slate-500">
                    Jadumoni Stone Crusher — Diesel &amp; Petrol Issue Voucher
                  </p>
                </div>
              </div>
              <div className="text-right font-mono">
                <div className="text-[10px] font-bold uppercase text-slate-400">
                  Ticket No.
                </div>
                <div className="text-sm font-extrabold text-[#B8590B]">
                  {activeTicket.issue.issueNumber}
                </div>
              </div>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-3 text-xs">
              <div className="rounded-lg bg-slate-50 p-2.5">
                <div className="text-[10px] font-semibold uppercase text-slate-500">
                  Date &amp; Time
                </div>
                <div className="mt-0.5 font-mono font-bold text-slate-900">
                  {new Date(activeTicket.issue.issuedAt).toLocaleString("en-IN")}
                </div>
              </div>
              <div className="rounded-lg bg-slate-50 p-2.5">
                <div className="text-[10px] font-semibold uppercase text-slate-500">
                  Fuel &amp; Tank
                </div>
                <div className="mt-0.5 font-bold text-slate-900">
                  {formatFuelTypeLabel(activeTicket.issue.tank.fuelType)} ·{" "}
                  {activeTicket.issue.tank.code} ({activeTicket.issue.tank.name}
                  )
                </div>
              </div>
              <div className="rounded-lg bg-slate-50 p-2.5">
                <div className="text-[10px] font-semibold uppercase text-slate-500">
                  {activeTicket.issue.targetType === "VEHICLE"
                    ? "Vehicle & Vehicle No."
                    : "Machinery"}
                </div>
                <div className="mt-0.5 font-mono font-bold text-[#094B66]">
                  {activeTicket.issue.vehicle?.registrationNo ??
                    activeTicket.issue.machinery?.code ??
                    activeTicket.issue.targetType}
                </div>
                {(activeTicket.issue.vehicle?.vehicleCategory ||
                  activeTicket.issue.vehicle?.model ||
                  activeTicket.issue.machinery?.name) && (
                  <div className="text-[11px] text-slate-600">
                    {activeTicket.issue.vehicle
                      ? [
                          activeTicket.issue.vehicle.vehicleCategory,
                          activeTicket.issue.vehicle.model,
                        ]
                          .filter(Boolean)
                          .join(" · ")
                      : activeTicket.issue.machinery?.name}
                  </div>
                )}
              </div>
              <div className="rounded-lg bg-slate-50 p-2.5">
                <div className="text-[10px] font-semibold uppercase text-slate-500">
                  Driver Name
                </div>
                <div className="mt-0.5 font-bold text-slate-900">
                  {activeTicket.issue.operatorOrDriver || "—"}
                </div>
              </div>

              <div className="rounded-lg border border-[#F58E26]/40 bg-[#FFF8F1] p-3">
                <div className="text-[10px] font-semibold uppercase text-[#B8590B]">
                  {formatFuelTypeLabel(activeTicket.issue.tank.fuelType)} Issued
                </div>
                <div className="mt-0.5 font-mono text-xl font-extrabold text-[#B8590B]">
                  {Number(activeTicket.issue.quantityLitres).toLocaleString(
                    "en-IN"
                  )}{" "}
                  L
                </div>
              </div>

              <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-3">
                <div className="text-[10px] font-semibold uppercase text-emerald-800">
                  Calculated Average
                </div>
                <div className="mt-0.5 font-mono text-xl font-extrabold text-emerald-700">
                  {activeTicket.metrics?.avgKmPerL !== null &&
                  activeTicket.metrics?.avgKmPerL !== undefined
                    ? `${activeTicket.metrics.avgKmPerL.toFixed(2)} km/L`
                    : "—"}
                </div>
                {activeTicket.metrics?.distanceKm !== null &&
                  activeTicket.metrics?.distanceKm !== undefined && (
                    <div className="font-mono text-[11px] text-emerald-700">
                      Distance: +{activeTicket.metrics.distanceKm} km
                    </div>
                  )}
              </div>

              {activeTicket.issue.targetType === "VEHICLE" && (
                <>
                  <div className="rounded-lg bg-slate-50 p-2.5">
                    <div className="text-[10px] font-semibold uppercase text-slate-500">
                      Last Odometer
                    </div>
                    <div className="mt-0.5 font-mono font-bold text-slate-800">
                      {activeTicket.metrics?.lastOdometer !== null &&
                      activeTicket.metrics?.lastOdometer !== undefined
                        ? `${activeTicket.metrics.lastOdometer.toLocaleString(
                            "en-IN"
                          )} km`
                        : "—"}
                    </div>
                  </div>
                  <div className="rounded-lg bg-slate-50 p-2.5">
                    <div className="text-[10px] font-semibold uppercase text-slate-500">
                      Current Odometer
                    </div>
                    <div className="mt-0.5 font-mono font-bold text-slate-900">
                      {activeTicket.issue.odometerReading
                        ? `${Number(
                            activeTicket.issue.odometerReading
                          ).toLocaleString("en-IN")} km`
                        : "—"}
                    </div>
                  </div>
                </>
              )}
            </div>

            {activeTicket.tankBalanceBefore !== undefined &&
              activeTicket.tankBalanceAfter !== undefined && (
                <div className="mt-3 flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-xs">
                  <span>
                    Tank Before:{" "}
                    <strong className="font-mono">
                      {activeTicket.tankBalanceBefore} L
                    </strong>
                  </span>
                  <span>
                    Tank After:{" "}
                    <strong className="font-mono text-emerald-700">
                      {activeTicket.tankBalanceAfter} L
                    </strong>
                  </span>
                </div>
              )}

            {activeTicket.issue.remarks && (
              <div className="mt-3 text-xs text-slate-600">
                <strong>Remarks:</strong> {activeTicket.issue.remarks}
              </div>
            )}

            <div className="mt-8 grid grid-cols-2 gap-6 border-t border-dashed border-slate-300 pt-4 text-center text-[11px] text-slate-600">
              <div>
                <div className="h-6" />
                <div className="border-t border-slate-400 pt-1 font-semibold">
                  Driver / Receiver Sign
                </div>
              </div>
              <div>
                <div className="h-6" />
                <div className="border-t border-slate-400 pt-1 font-semibold">
                  Issued By ({issuerName})
                </div>
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2 print:hidden">
              <button
                type="button"
                onClick={() => setActiveTicket(null)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#091D2E] px-4 py-2 text-xs font-bold text-[#F58E26] hover:bg-[#0F7097] hover:text-white"
              >
                <Printer className="h-3.5 w-3.5" />
                Print Fuel Ticket
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function CrusherFuelPage() {
  return (
    <CrusherShell title="Fuel Tanks & Vehicle Tickets">
      {(user) => (
        <FuelContent
          canCreate={hasCrusherPermission(user.permissions, "fuel", "create")}
          issuerName={
            !user.fullName || user.fullName === "aiKODX Owner"
              ? "JB Electronics"
              : user.fullName
          }
        />
      )}
    </CrusherShell>
  );
}
