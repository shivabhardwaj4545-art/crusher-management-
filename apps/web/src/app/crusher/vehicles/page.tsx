"use client";

import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { ArrowLeft, Fuel, Navigation, Pencil, Plus, Trash2, Truck, Users, X } from "lucide-react";
import {
  CrusherShell,
  hasCrusherPermission,
  isCrusherOwner,
} from "@/components/crusher/CrusherShell";
import { apiFetch } from "@/lib/api";

interface FleetOverview {
  summary: {
    activeVehicles: number;
    totalDrivers: number;
    tripsToday: number;
    uniqueVehiclesOperatedToday: number;
    totalTrips: number;
    totalDistanceKm: string;
  };
  vehicles: Array<{
    id: string;
    registrationNo: string;
    vehicleCategory: string;
    make: string | null;
    model: string;
    ownershipType: string;
    loadCapacity: string | null;
    capacityUnitCode: string | null;
    currentOdometer: string;
    operationalStatus: string;
    assignedDriver: { id: string; fullName: string; phone: string | null } | null;
    _count: { trips: number; documents: number; maintenanceRecords: number };
  }>;
  drivers: Array<{
    id: string;
    code: string;
    fullName: string;
    phone: string | null;
    licenseNumber: string | null;
    salaryType: string;
  }>;
  trips: Array<{
    id: string;
    tripNumber: string;
    vehicleNumber: string;
    vehicleOwnership: string;
    driverName: string | null;
    tripPurpose: string;
    sourceLocation: string | null;
    destinationLocation: string | null;
    quantityCarried: string | null;
    unitCode: string | null;
    distanceTravelled: string | null;
    status: string;
    createdAt: string;
    material: { code: string; name: string } | null;
  }>;
}

interface VehicleProfileData {
  vehicle: {
    id: string;
    registrationNo: string;
    vehicleCategory: string;
    model: string;
    ownershipType: string;
    currentOdometer: string;
    gpsDeviceRef: string | null;
    assignedDriver: { fullName: string; phone: string | null } | null;
  };
  analytics: {
    totalTrips: number;
    totalDistanceKm: string;
    totalMaterialTransported: string;
    totalFuelIssuedLitres: string;
    totalMaintenanceCost: string;
    avgMileageKmPerL: string | null;
  };
  trips: Array<{
    id: string;
    tripNumber: string;
    tripPurpose: string;
    sourceLocation: string | null;
    destinationLocation: string | null;
    distanceTravelled: string | null;
    status: string;
    createdAt: string;
  }>;
  fuelIssues: Array<{
    id: string;
    issueNumber: string;
    quantityLitres: string;
    issuedAt: string;
  }>;
  documents: Array<{
    id: string;
    docType: string;
    documentNumber: string;
    expiryDate: string | null;
    fileName?: string | null;
    hasFile?: boolean;
    computedStatus: string;
  }>;
  maintenance: Array<{
    id: string;
    maintenanceType: string;
    reportedIssue: string;
    serviceDate: string;
    totalCost: string;
  }>;
}

function VehiclesTripsContent({
  canFleet,
  canTrips,
  isOwner,
}: {
  canFleet: boolean;
  canTrips: boolean;
  isOwner: boolean;
}) {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<"vehicles" | "trips" | "drivers">("vehicles");
  const [selectedVehicleId, setSelectedVehicleId] = useState<string | null>(null);
  const [showAddVehicle, setShowAddVehicle] = useState(false);
  const [showAddTrip, setShowAddTrip] = useState(false);
  const [showAddDriver, setShowAddDriver] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [editItem, setEditItem] = useState<
    | null
    | {
        kind: "vehicle";
        id: string;
        registrationNo: string;
        model: string;
        vehicleCategory: string;
        ownershipType: string;
        currentOdometer: string;
      }
    | {
        kind: "driver";
        id: string;
        fullName: string;
        phone: string;
        licenseNumber: string;
        salaryType: string;
      }
    | {
        kind: "trip";
        id: string;
        vehicleNumber: string;
        sourceLocation: string;
        destinationLocation: string;
        quantityCarried: string;
        status: string;
      }
  >(null);

  // Add Vehicle form
  const [regNo, setRegNo] = useState("");
  const [model, setModel] = useState("");
  const [vCat, setVCat] = useState("TIPPER");
  const [ownership, setOwnership] = useState("COMPANY");
  const [capacity, setCapacity] = useState("25");

  // Add Driver form
  const [dCode, setDCode] = useState("");
  const [dName, setDName] = useState("");
  const [dPhone, setDPhone] = useState("");
  const [dLic, setDLic] = useState("");

  // Add Trip form
  const [tVehicleId, setTVehicleId] = useState("");
  const [tDriverId, setTDriverId] = useState("");
  const [tPurpose, setTPurpose] = useState("CUSTOMER_DELIVERY");
  const [tFrom, setTFrom] = useState("Primary Crusher Plant");
  const [tTo, setTTo] = useState("");
  const [tQty, setTQty] = useState("");
  const [tStartOdo, setTStartOdo] = useState("");
  const [tEndOdo, setTEndOdo] = useState("");

  const { data: overview } = useQuery<FleetOverview>({
    queryKey: ["crusher-fleet", "overview"],
    queryFn: () => apiFetch<FleetOverview>("/api/v1/crusher-fleet/overview"),
  });

  const { data: profile } = useQuery<VehicleProfileData>({
    queryKey: ["crusher-fleet", "profile", selectedVehicleId],
    queryFn: () =>
      apiFetch<VehicleProfileData>(
        `/api/v1/crusher-fleet/vehicles/${selectedVehicleId}/profile`
      ),
    enabled: Boolean(selectedVehicleId),
  });

  const createVehicle = useMutation({
    mutationFn: () =>
      apiFetch("/api/v1/crusher-fleet/vehicles", {
        method: "POST",
        body: JSON.stringify({
          registrationNo: regNo,
          model,
          vehicleCategory: vCat,
          ownershipType: ownership,
          loadCapacity: capacity,
          capacityUnitCode: "CM",
        }),
      }),
    onSuccess: () => {
      setErrorMsg(null);
      setRegNo("");
      setModel("");
      setShowAddVehicle(false);
      queryClient.invalidateQueries({ queryKey: ["crusher-fleet"] });
    },
    onError: (e) => setErrorMsg(e instanceof Error ? e.message : "Failed"),
  });

  const createDriver = useMutation({
    mutationFn: () =>
      apiFetch("/api/v1/crusher-fleet/drivers", {
        method: "POST",
        body: JSON.stringify({
          code: dCode,
          fullName: dName,
          phone: dPhone || undefined,
          licenseNumber: dLic || undefined,
        }),
      }),
    onSuccess: () => {
      setErrorMsg(null);
      setDCode("");
      setDName("");
      setDPhone("");
      setDLic("");
      setShowAddDriver(false);
      queryClient.invalidateQueries({ queryKey: ["crusher-fleet"] });
    },
    onError: (e) => setErrorMsg(e instanceof Error ? e.message : "Failed"),
  });

  const createTrip = useMutation({
    mutationFn: () =>
      apiFetch("/api/v1/crusher-fleet/trips", {
        method: "POST",
        body: JSON.stringify({
          vehicleId: tVehicleId || overview?.vehicles[0]?.id,
          driverId: tDriverId || overview?.drivers[0]?.id || undefined,
          tripPurpose: tPurpose,
          sourceLocation: tFrom,
          destinationLocation: tTo,
          quantityCarried: tQty || undefined,
          unitCode: "CM",
          startOdometer: tStartOdo || undefined,
          endOdometer: tEndOdo || undefined,
          status: tEndOdo ? "COMPLETED" : "IN_TRANSIT",
        }),
      }),
    onSuccess: () => {
      setErrorMsg(null);
      setTTo("");
      setTQty("");
      setTStartOdo("");
      setTEndOdo("");
      setShowAddTrip(false);
      queryClient.invalidateQueries({ queryKey: ["crusher-fleet"] });
    },
    onError: (e) => setErrorMsg(e instanceof Error ? e.message : "Failed"),
  });

  const transitionTrip = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      apiFetch(`/api/v1/crusher-fleet/trips/${id}/transition`, {
        method: "POST",
        body: JSON.stringify({ status }),
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["crusher-fleet"] }),
  });

  if (selectedVehicleId && profile) {
    return (
      <div className="space-y-5">
        <button
          type="button"
          onClick={() => setSelectedVehicleId(null)}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Vehicles
        </button>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <span className="font-mono text-xs text-slate-500">
                {profile.vehicle.vehicleCategory} · {profile.vehicle.ownershipType}
              </span>
              <h1 className="text-lg font-bold text-slate-900">
                {profile.vehicle.registrationNo} — {profile.vehicle.model}
              </h1>
              <p className="text-xs text-slate-500">
                Driver: {profile.vehicle.assignedDriver?.fullName || "Unassigned"} ·
                Odometer: {Number(profile.vehicle.currentOdometer)} km · GPS:{" "}
                {profile.vehicle.gpsDeviceRef || "Not configured"}
              </p>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {[
              { label: "Total Trips", val: profile.analytics.totalTrips },
              { label: "Distance (km)", val: profile.analytics.totalDistanceKm },
              { label: "Material Carried", val: profile.analytics.totalMaterialTransported },
              { label: "Fuel Issued (L)", val: profile.analytics.totalFuelIssuedLitres },
              {
                label: "Avg Mileage",
                val: profile.analytics.avgMileageKmPerL
                  ? `${profile.analytics.avgMileageKmPerL} km/L`
                  : "—",
              },
              {
                label: "Repairs (₹)",
                val: `₹${Number(profile.analytics.totalMaintenanceCost).toLocaleString("en-IN")}`,
              },
            ].map((k) => (
              <div key={k.label} className="rounded-xl bg-slate-50 p-3 text-xs">
                <p className="text-slate-500">{k.label}</p>
                <p className="mt-1 font-mono font-bold text-slate-900">{k.val}</p>
              </div>
            ))}
          </div>
        </div>

        <div className="grid gap-6 lg:grid-cols-2">
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
            <h2 className="mb-3 text-sm font-bold text-slate-900">
              Trip History ({profile.trips.length})
            </h2>
            <div className="divide-y divide-slate-100 text-xs">
              {profile.trips.map((t) => (
                <div key={t.id} className="flex justify-between py-2">
                  <div>
                    <p className="font-mono font-semibold">{t.tripNumber}</p>
                    <p className="text-slate-500">
                      {t.sourceLocation || "—"} → {t.destinationLocation || "—"}
                    </p>
                  </div>
                  <div className="text-right font-mono">
                    <p>{t.distanceTravelled ? `${t.distanceTravelled} km` : "—"}</p>
                    <p className="text-slate-500">{t.status}</p>
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-slate-900">
                Documents ({profile.documents.length}) &amp; Maintenance (
                {profile.maintenance.length})
              </h2>
              <Link
                href={`/crusher/vehicle-documents?vehicleId=${profile.vehicle.id}`}
                className="rounded-lg bg-[#0F7097] px-2.5 py-1 text-[11px] font-bold text-white hover:bg-[#094B66]"
              >
                + Upload / Manage Docs
              </Link>
            </div>
            <div className="divide-y divide-slate-100 text-xs">
              {profile.documents.map((d) => (
                <div key={d.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <div>
                    <span className="font-semibold">
                      {d.docType} · {d.documentNumber}
                    </span>
                    {d.hasFile && d.fileName && (
                      <span className="ml-2 text-[11px] font-medium text-emerald-700">
                        ({d.fileName})
                      </span>
                    )}
                  </div>
                  <span className="font-mono text-slate-600">
                    {d.expiryDate?.slice(0, 10) ?? "No expiry"} ({d.computedStatus})
                  </span>
                </div>
              ))}
              {profile.maintenance.map((m) => (
                <div key={m.id} className="flex justify-between py-2">
                  <span>
                    {m.maintenanceType}: {m.reportedIssue}
                  </span>
                  <span className="font-mono font-semibold">
                    ₹{Number(m.totalCost).toLocaleString("en-IN")}
                  </span>
                </div>
              ))}
            </div>
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-2">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="inline-flex items-center gap-2 text-sm font-bold text-slate-900">
                <Fuel className="h-4 w-4 text-[#F58E26]" />
                Fuel Tickets &amp; Consumption History ({profile.fuelIssues.length})
              </h2>
              <Link
                href="/crusher/fuel?action=ticket"
                className="rounded-lg bg-[#F58E26] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#e07d1b]"
              >
                + Generate Fuel Ticket
              </Link>
            </div>
            {profile.fuelIssues.length === 0 ? (
              <p className="text-xs text-slate-500">
                No fuel tickets issued for this vehicle yet.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 text-xs">
                {profile.fuelIssues.map((fi) => (
                  <div key={fi.id} className="flex items-center justify-between py-2">
                    <div>
                      <span className="font-mono font-bold text-[#094B66]">
                        {fi.issueNumber}
                      </span>
                      <span className="ml-2 text-slate-500">
                        {fi.issuedAt.slice(0, 10)}
                      </span>
                    </div>
                    <span className="font-mono font-bold text-[#B8590B]">
                      {Number(fi.quantityLitres).toLocaleString("en-IN")} L
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-50 text-teal-700">
            <Navigation className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-base font-bold text-slate-900">
              Vehicle Master, Drivers &amp; Trip Management
            </h1>
            <p className="text-xs text-slate-500">
              Company/rented/external vehicles, individual profiles, and trip
              analytics distinguishing unique trucks from total trip counts.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <Link
            href="/crusher/vehicle-documents"
            className="rounded-xl border border-[#0F7097]/35 bg-sky-50 px-3 py-2 text-xs font-bold text-[#094B66] hover:bg-sky-100"
          >
            All Vehicle-wise Docs
          </Link>
          {canFleet && (
            <>
              <button
                type="button"
                onClick={() => setShowAddDriver((v) => !v)}
                className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                + Add Driver
              </button>
              <button
                type="button"
                onClick={() => setShowAddVehicle((v) => !v)}
                className="rounded-xl border border-teal-200 bg-teal-50 px-3 py-2 text-xs font-semibold text-teal-800 hover:bg-teal-100"
              >
                + Add Vehicle
              </button>
            </>
          )}
          {canTrips && (
            <button
              type="button"
              onClick={() => setShowAddTrip((v) => !v)}
              className="inline-flex items-center gap-1 rounded-xl bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-600"
            >
              <Plus className="h-3.5 w-3.5" />
              New Trip
            </button>
          )}
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <p className="text-xs font-medium text-slate-500">Active Vehicles</p>
          <p className="mt-1 text-xl font-bold text-slate-900">
            {overview?.summary.activeVehicles ?? 0}
          </p>
          <p className="text-[11px] text-slate-500">
            {overview?.summary.totalDrivers ?? 0} active drivers
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <p className="text-xs font-medium text-slate-500">Trips Today</p>
          <p className="mt-1 text-xl font-bold text-slate-900">
            {overview?.summary.tripsToday ?? 0}
          </p>
          <p className="text-[11px] text-teal-700 font-semibold">
            {overview?.summary.uniqueVehiclesOperatedToday ?? 0} unique trucks today
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <p className="text-xs font-medium text-slate-500">Total Trips Logged</p>
          <p className="mt-1 text-xl font-bold text-slate-900">
            {overview?.summary.totalTrips ?? 0}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <p className="text-xs font-medium text-slate-500">Total Distance</p>
          <p className="mt-1 text-xl font-bold text-slate-900">
            {Number(overview?.summary.totalDistanceKm ?? 0).toLocaleString("en-IN")} km
          </p>
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700">
          {errorMsg}
        </div>
      )}

      {showAddVehicle && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createVehicle.mutate();
          }}
          className="grid gap-3 rounded-2xl border border-teal-200 bg-white p-4 sm:grid-cols-3 lg:grid-cols-6"
        >
          <input
            type="text"
            required
            placeholder="Reg No (e.g. KA01AA1234)"
            value={regNo}
            onChange={(e) => setRegNo(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
          />
          <input
            type="text"
            required
            placeholder="Model"
            value={model}
            onChange={(e) => setModel(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
          />
          <select
            value={vCat}
            onChange={(e) => setVCat(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
          >
            <option value="TIPPER">Tipper</option>
            <option value="DUMPER">Dumper</option>
            <option value="TRUCK">Truck</option>
            <option value="TRACTOR">Tractor</option>
            <option value="TANKER">Diesel Tanker</option>
          </select>
          <select
            value={ownership}
            onChange={(e) => setOwnership(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
          >
            <option value="COMPANY">Company Owned</option>
            <option value="RENTED">Rented</option>
            <option value="SUPPLIER">Supplier Vehicle</option>
            <option value="CUSTOMER">Customer Vehicle</option>
            <option value="THIRD_PARTY">Third Party</option>
          </select>
          <input
            type="number"
            placeholder="Capacity (CM)"
            value={capacity}
            onChange={(e) => setCapacity(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
          />
          <button
            type="submit"
            className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white"
          >
            Save Vehicle
          </button>
        </form>
      )}

      {showAddDriver && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createDriver.mutate();
          }}
          className="grid gap-3 rounded-2xl border border-teal-200 bg-white p-4 sm:grid-cols-5"
        >
          <input
            type="text"
            required
            placeholder="Driver Code (e.g. DRV-03)"
            value={dCode}
            onChange={(e) => setDCode(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
          />
          <input
            type="text"
            required
            placeholder="Full Name *"
            value={dName}
            onChange={(e) => setDName(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
          />
          <input
            type="text"
            placeholder="Phone"
            value={dPhone}
            onChange={(e) => setDPhone(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
          />
          <input
            type="text"
            placeholder="Driving Licence #"
            value={dLic}
            onChange={(e) => setDLic(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
          />
          <button
            type="submit"
            className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white"
          >
            Save Driver
          </button>
        </form>
      )}

      {showAddTrip && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createTrip.mutate();
          }}
          className="grid gap-3 rounded-2xl border border-teal-200 bg-white p-4 sm:grid-cols-4"
        >
          <select
            value={tVehicleId || overview?.vehicles[0]?.id || ""}
            onChange={(e) => setTVehicleId(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
          >
            {(overview?.vehicles ?? []).map((v) => (
              <option key={v.id} value={v.id}>
                {v.registrationNo} ({v.ownershipType})
              </option>
            ))}
          </select>
          <select
            value={tDriverId || overview?.drivers[0]?.id || ""}
            onChange={(e) => setTDriverId(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
          >
            <option value="">Select Driver...</option>
            {(overview?.drivers ?? []).map((d) => (
              <option key={d.id} value={d.id}>
                {d.fullName}
              </option>
            ))}
          </select>
          <select
            value={tPurpose}
            onChange={(e) => setTPurpose(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
          >
            <option value="CUSTOMER_DELIVERY">Customer Delivery</option>
            <option value="SELF_PICKUP">Supplier Self Pickup</option>
            <option value="OWN_SOURCE">Own Source Transport</option>
            <option value="INTERNAL_TRANSFER">Internal Dept Transfer</option>
          </select>
          <input
            type="text"
            placeholder="From Location"
            value={tFrom}
            onChange={(e) => setTFrom(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
          />
          <input
            type="text"
            required
            placeholder="Destination *"
            value={tTo}
            onChange={(e) => setTTo(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
          />
          <input
            type="number"
            step="0.01"
            placeholder="Material Qty (CM / TRIP)"
            value={tQty}
            onChange={(e) => setTQty(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
          />
          <input
            type="number"
            placeholder="Start Odometer"
            value={tStartOdo}
            onChange={(e) => setTStartOdo(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
          />
          <input
            type="number"
            placeholder="End Odometer (Optional)"
            value={tEndOdo}
            onChange={(e) => setTEndOdo(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
          />
          <button
            type="submit"
            className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white sm:col-span-4"
          >
            Create Trip
          </button>
        </form>
      )}

      {/* Sub Tabs */}
      <div className="flex gap-2">
        {[
          { id: "vehicles", label: `Vehicles (${overview?.vehicles.length ?? 0})`, icon: Truck },
          { id: "trips", label: `Trips (${overview?.trips.length ?? 0})`, icon: Navigation },
          { id: "drivers", label: `Drivers (${overview?.drivers.length ?? 0})`, icon: Users },
        ].map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as typeof tab)}
              className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold ${
                tab === t.id
                  ? "bg-slate-900 text-white"
                  : "border border-slate-200 bg-white text-slate-600"
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {tab === "vehicles" && (
        <div className="grid gap-4 md:grid-cols-2">
          {(overview?.vehicles ?? []).map((v) => (
            <div
              key={v.id}
              className="rounded-2xl border border-slate-200 bg-white p-5 text-left shadow-xs hover:border-teal-400"
            >
              <div className="flex items-start justify-between">
                <button
                  type="button"
                  onClick={() => setSelectedVehicleId(v.id)}
                  className="text-left"
                >
                  <span className="font-mono text-[11px] font-semibold text-slate-500">
                    {v.vehicleCategory} · {v.ownershipType}
                  </span>
                  <h2 className="text-sm font-bold text-slate-900">
                    {v.registrationNo} — {v.model}
                  </h2>
                  <p className="mt-1 text-xs text-slate-500">
                    Driver: {v.assignedDriver?.fullName || "Unassigned"} · Odo:{" "}
                    {Number(v.currentOdometer)} km
                  </p>
                </button>
                <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                  {v.operationalStatus}
                </span>
              </div>
              <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-2 text-xs text-slate-600">
                <span>
                  {v._count.trips} trips · {v._count.documents} docs
                </span>
                <div className="flex items-center gap-2">
                  {isOwner && (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          setEditItem({
                            kind: "vehicle",
                            id: v.id,
                            registrationNo: v.registrationNo,
                            model: v.model,
                            vehicleCategory: v.vehicleCategory,
                            ownershipType: v.ownershipType,
                            currentOdometer: String(Number(v.currentOdometer)),
                          })
                        }
                        className="rounded border border-slate-200 p-1 text-slate-700 hover:bg-slate-100"
                      >
                        <Pencil className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          if (
                            window.confirm(
                              `Delete or retire vehicle ${v.registrationNo}?`
                            )
                          ) {
                            try {
                              await apiFetch(
                                `/api/v1/crusher-fleet/vehicles/${v.id}`,
                                { method: "DELETE" }
                              );
                              queryClient.invalidateQueries({
                                queryKey: ["crusher-fleet"],
                              });
                            } catch (e) {
                              setErrorMsg(
                                e instanceof Error ? e.message : "Delete failed"
                              );
                            }
                          }
                        }}
                        className="rounded border border-rose-200 bg-rose-50 p-1 text-rose-700 hover:bg-rose-100"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => setSelectedVehicleId(v.id)}
                    className="font-semibold text-teal-700 hover:underline"
                  >
                    View Profile →
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === "trips" && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="divide-y divide-slate-100 text-xs">
            {(overview?.trips ?? []).map((t) => (
              <div
                key={t.id}
                className="flex flex-wrap items-center justify-between gap-3 py-3"
              >
                <div>
                  <p className="font-mono font-semibold text-slate-900">
                    {t.tripNumber} · {t.vehicleNumber} ({t.tripPurpose})
                  </p>
                  <p className="text-slate-600">
                    {t.sourceLocation || "—"} → {t.destinationLocation || "—"} ·{" "}
                    {t.quantityCarried ? `${Number(t.quantityCarried)} ${t.unitCode ?? ""}` : ""}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-slate-600">
                    {t.distanceTravelled ? `${t.distanceTravelled} km` : ""}
                  </span>
                  {t.status !== "COMPLETED" && t.status !== "CANCELLED" && canTrips ? (
                    <button
                      type="button"
                      onClick={() =>
                        transitionTrip.mutate({ id: t.id, status: "COMPLETED" })
                      }
                      className="rounded-lg bg-teal-700 px-2.5 py-1 font-semibold text-white"
                    >
                      Mark Completed
                    </button>
                  ) : (
                    <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-semibold text-slate-700">
                      {t.status}
                    </span>
                  )}
                  {isOwner && (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          setEditItem({
                            kind: "trip",
                            id: t.id,
                            vehicleNumber: t.vehicleNumber,
                            sourceLocation: t.sourceLocation || "",
                            destinationLocation: t.destinationLocation || "",
                            quantityCarried: t.quantityCarried
                              ? String(Number(t.quantityCarried))
                              : "",
                            status: t.status,
                          })
                        }
                        className="rounded border border-slate-200 p-1 text-slate-700 hover:bg-slate-100"
                      >
                        <Pencil className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          if (window.confirm(`Delete trip ${t.tripNumber}?`)) {
                            try {
                              await apiFetch(
                                `/api/v1/crusher-fleet/trips/${t.id}`,
                                { method: "DELETE" }
                              );
                              queryClient.invalidateQueries({
                                queryKey: ["crusher-fleet"],
                              });
                            } catch (e) {
                              setErrorMsg(
                                e instanceof Error ? e.message : "Delete failed"
                              );
                            }
                          }
                        }}
                        className="rounded border border-rose-200 bg-rose-50 p-1 text-rose-700 hover:bg-rose-100"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === "drivers" && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="divide-y divide-slate-100 text-xs">
            {(overview?.drivers ?? []).map((d) => (
              <div key={d.id} className="flex items-center justify-between py-3">
                <div>
                  <p className="font-semibold text-slate-900">
                    {d.code} — {d.fullName}
                  </p>
                  <p className="text-slate-500">
                    Phone: {d.phone || "N/A"} · Licence: {d.licenseNumber || "N/A"}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-semibold text-slate-700">
                    {d.salaryType}
                  </span>
                  {isOwner && (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          setEditItem({
                            kind: "driver",
                            id: d.id,
                            fullName: d.fullName,
                            phone: d.phone || "",
                            licenseNumber: d.licenseNumber || "",
                            salaryType: d.salaryType,
                          })
                        }
                        className="rounded border border-slate-200 p-1 text-slate-700 hover:bg-slate-100"
                      >
                        <Pencil className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          if (
                            window.confirm(`Delete or deactivate driver ${d.fullName}?`)
                          ) {
                            try {
                              await apiFetch(
                                `/api/v1/crusher-fleet/drivers/${d.id}`,
                                { method: "DELETE" }
                              );
                              queryClient.invalidateQueries({
                                queryKey: ["crusher-fleet"],
                              });
                            } catch (e) {
                              setErrorMsg(
                                e instanceof Error ? e.message : "Delete failed"
                              );
                            }
                          }
                        }}
                        className="rounded border border-rose-200 bg-rose-50 p-1 text-rose-700 hover:bg-rose-100"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {editItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl space-y-3 text-xs">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <h3 className="text-base font-bold text-slate-900">
                Edit {editItem.kind} (Owner)
              </h3>
              <button type="button" onClick={() => setEditItem(null)}>
                <X className="h-5 w-5 text-slate-400" />
              </button>
            </div>
            {editItem.kind === "vehicle" && (
              <div className="space-y-3">
                <div>
                  <label className="mb-1 block font-semibold">Vehicle Number</label>
                  <input
                    type="text"
                    value={editItem.registrationNo}
                    onChange={(e) =>
                      setEditItem({
                        ...editItem,
                        registrationNo: e.target.value.toUpperCase(),
                      })
                    }
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 uppercase"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block font-semibold">Model</label>
                    <input
                      type="text"
                      value={editItem.model}
                      onChange={(e) =>
                        setEditItem({ ...editItem, model: e.target.value })
                      }
                      className="w-full rounded-lg border border-slate-300 px-3 py-2"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-semibold">Odometer (km)</label>
                    <input
                      type="number"
                      value={editItem.currentOdometer}
                      onChange={(e) =>
                        setEditItem({
                          ...editItem,
                          currentOdometer: e.target.value,
                        })
                      }
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono"
                    />
                  </div>
                </div>
              </div>
            )}
            {editItem.kind === "trip" && (
              <div className="space-y-3">
                <div>
                  <label className="mb-1 block font-semibold">Vehicle No.</label>
                  <input
                    type="text"
                    value={editItem.vehicleNumber}
                    onChange={(e) =>
                      setEditItem({
                        ...editItem,
                        vehicleNumber: e.target.value.toUpperCase(),
                      })
                    }
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 uppercase"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block font-semibold">From</label>
                    <input
                      type="text"
                      value={editItem.sourceLocation}
                      onChange={(e) =>
                        setEditItem({ ...editItem, sourceLocation: e.target.value })
                      }
                      className="w-full rounded-lg border border-slate-300 px-3 py-2"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-semibold">To</label>
                    <input
                      type="text"
                      value={editItem.destinationLocation}
                      onChange={(e) =>
                        setEditItem({
                          ...editItem,
                          destinationLocation: e.target.value,
                        })
                      }
                      className="w-full rounded-lg border border-slate-300 px-3 py-2"
                    />
                  </div>
                </div>
              </div>
            )}
            {editItem.kind === "driver" && (
              <div className="space-y-3">
                <div>
                  <label className="mb-1 block font-semibold">Full Name</label>
                  <input
                    type="text"
                    value={editItem.fullName}
                    onChange={(e) =>
                      setEditItem({ ...editItem, fullName: e.target.value })
                    }
                    className="w-full rounded-lg border border-slate-300 px-3 py-2"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block font-semibold">Phone</label>
                    <input
                      type="text"
                      value={editItem.phone}
                      onChange={(e) =>
                        setEditItem({ ...editItem, phone: e.target.value })
                      }
                      className="w-full rounded-lg border border-slate-300 px-3 py-2"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-semibold">Licence #</label>
                    <input
                      type="text"
                      value={editItem.licenseNumber}
                      onChange={(e) =>
                        setEditItem({
                          ...editItem,
                          licenseNumber: e.target.value,
                        })
                      }
                      className="w-full rounded-lg border border-slate-300 px-3 py-2"
                    />
                  </div>
                </div>
              </div>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditItem(null)}
                className="rounded-lg border border-slate-300 px-4 py-2"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  try {
                    const url =
                      editItem.kind === "vehicle"
                        ? `/api/v1/crusher-fleet/vehicles/${editItem.id}`
                        : editItem.kind === "trip"
                          ? `/api/v1/crusher-fleet/trips/${editItem.id}`
                          : `/api/v1/crusher-fleet/drivers/${editItem.id}`;
                    const payload =
                      editItem.kind === "vehicle"
                        ? {
                            registrationNo: editItem.registrationNo,
                            model: editItem.model,
                            currentOdometer: editItem.currentOdometer,
                          }
                        : editItem.kind === "trip"
                          ? {
                              vehicleNumber: editItem.vehicleNumber,
                              sourceLocation: editItem.sourceLocation,
                              destinationLocation: editItem.destinationLocation,
                            }
                          : {
                              fullName: editItem.fullName,
                              phone: editItem.phone,
                              licenseNumber: editItem.licenseNumber,
                            };
                    await apiFetch(url, {
                      method: "PATCH",
                      body: JSON.stringify(payload),
                    });
                    setEditItem(null);
                    queryClient.invalidateQueries({ queryKey: ["crusher-fleet"] });
                  } catch (e) {
                    setErrorMsg(e instanceof Error ? e.message : "Update failed");
                  }
                }}
                className="rounded-lg bg-[#09435B] px-5 py-2 font-bold text-[#F58E26] hover:bg-[#0F7097] hover:text-white"
              >
                Save Changes
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function CrusherVehiclesPage() {
  return (
    <CrusherShell title="Vehicles & Trips">
      {(user) => (
        <VehiclesTripsContent
          canFleet={hasCrusherPermission(user.permissions, "fleet", "manage")}
          canTrips={hasCrusherPermission(user.permissions, "trips", "create")}
          isOwner={isCrusherOwner(user)}
        />
      )}
    </CrusherShell>
  );
}
