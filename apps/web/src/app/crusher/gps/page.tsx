"use client";

import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, MapPin, Plus, Radar, RefreshCw } from "lucide-react";
import {
  CrusherShell,
  hasCrusherPermission,
} from "@/components/crusher/CrusherShell";
import { apiFetch } from "@/lib/api";

interface GpsOverviewData {
  providers: Array<{
    id: string;
    name: string;
    protocolType: string;
    endpointUrl: string | null;
    isDemoMode: boolean;
  }>;
  devices: Array<{
    id: string;
    deviceImei: string;
    connectivityStatus: string;
    lastLatitude: string | null;
    lastLongitude: string | null;
    lastSpeedKmh: string | null;
    ignitionOn: boolean | null;
    lastLocationName: string | null;
    lastPingAt: string | null;
    isDemoData: boolean;
    vehicle: { registrationNo: string; model: string } | null;
    provider: { name: string; protocolType: string; isDemoMode: boolean } | null;
  }>;
  geofences: Array<{
    id: string;
    name: string;
    zoneType: string;
    latitude: string;
    longitude: string;
    radiusMeters: number;
  }>;
}

interface VehicleOption {
  id: string;
  registrationNo: string;
  model: string;
}

function GpsContent({
  canCreate,
  canManage,
}: {
  canCreate: boolean;
  canManage: boolean;
}) {
  const qc = useQueryClient();
  const [modal, setModal] = useState<null | "provider" | "device" | "geofence">(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [provForm, setProvForm] = useState({
    name: "",
    protocolType: "WEBHOOK_JSON",
    endpointUrl: "",
    isDemoMode: false,
  });
  const [devForm, setDevForm] = useState({
    providerId: "",
    vehicleId: "",
    deviceImei: "",
    simNumber: "",
  });
  const [geoForm, setGeoForm] = useState({
    name: "",
    zoneType: "CRUSHER_PLANT",
    latitude: "27.8825",
    longitude: "94.5521",
    radiusMeters: "350",
  });

  const gpsQ = useQuery({
    queryKey: ["crusher-gps"],
    queryFn: () => apiFetch<GpsOverviewData>("/api/v1/crusher/hub/gps"),
  });
  const vehQ = useQuery({
    queryKey: ["crusher-fleet-vehicles"],
    queryFn: () =>
      apiFetch<{ vehicles: VehicleOption[] }>("/api/v1/crusher-fleet/overview"),
  });

  const provMut = useMutation({
    mutationFn: () =>
      apiFetch("/api/v1/crusher/hub/gps/providers", {
        method: "POST",
        body: JSON.stringify({
          ...provForm,
          endpointUrl: provForm.endpointUrl || undefined,
        }),
      }),
    onSuccess: () => {
      setModal(null);
      qc.invalidateQueries({ queryKey: ["crusher-gps"] });
    },
    onError: (e: Error) => setErrorMsg(e.message),
  });

  const devMut = useMutation({
    mutationFn: () =>
      apiFetch("/api/v1/crusher/hub/gps/devices", {
        method: "POST",
        body: JSON.stringify({
          providerId: devForm.providerId || undefined,
          vehicleId: devForm.vehicleId || undefined,
          deviceImei: devForm.deviceImei,
          simNumber: devForm.simNumber || undefined,
        }),
      }),
    onSuccess: () => {
      setModal(null);
      qc.invalidateQueries({ queryKey: ["crusher-gps"] });
    },
    onError: (e: Error) => setErrorMsg(e.message),
  });

  const geoMut = useMutation({
    mutationFn: () =>
      apiFetch("/api/v1/crusher/hub/gps/geofences", {
        method: "POST",
        body: JSON.stringify({
          ...geoForm,
          radiusMeters: Number(geoForm.radiusMeters || 300),
        }),
      }),
    onSuccess: () => {
      setModal(null);
      qc.invalidateQueries({ queryKey: ["crusher-gps"] });
    },
    onError: (e: Error) => setErrorMsg(e.message),
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Fleet GPS Tracking & Geofences
          </h1>
          <p className="text-sm text-slate-500">
            Provider-independent GPS hardware adapter interface. Live coordinates appear only when actual GPS pings arrive; offline/unconfigured or demonstration feeds are explicitly labelled.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canManage && (
            <button
              onClick={() => setModal("provider")}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              + GPS Provider
            </button>
          )}
          {canCreate && (
            <>
              <button
                onClick={() => setModal("geofence")}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                <MapPin className="inline h-4 w-4 mr-1" />
                Geofence
              </button>
              <button
                onClick={() => setModal("device")}
                className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-amber-700"
              >
                <Plus className="h-4 w-4" />
                Pair Device IMEI
              </button>
            </>
          )}
          <button
            onClick={() => gpsQ.refetch()}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700"
          >
            <RefreshCw className="inline h-4 w-4 mr-1" />
            Refresh
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {errorMsg}
        </div>
      )}

      <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900">
        <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
        <span>
          Hardware Integration Ready: Connect your third-party GPS vendor webhook (`POST /api/v1/crusher/hub/gps/ping`). No simulated coordinates are ever presented as live vehicle positions.
        </span>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
        <div className="border-b border-slate-200 px-4 py-3 flex items-center gap-2">
          <Radar className="h-4 w-4 text-amber-600" />
          <h2 className="text-sm font-semibold text-slate-800">
            Paired GPS Trackers & Last Known Telemetry
          </h2>
        </div>
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">Vehicle</th>
              <th className="px-4 py-3">Device IMEI / Provider</th>
              <th className="px-4 py-3">Last Coordinates / Location</th>
              <th className="px-4 py-3 text-right">Speed</th>
              <th className="px-4 py-3">Last Update</th>
              <th className="px-4 py-3">Connectivity</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {(gpsQ.data?.devices ?? []).map((d) => (
              <tr key={d.id}>
                <td className="px-4 py-3 font-semibold text-slate-900">
                  {d.vehicle?.registrationNo || "Unassigned"}
                </td>
                <td className="px-4 py-3 text-xs">
                  <div className="font-mono">{d.deviceImei}</div>
                  <div className="text-slate-500">{d.provider?.name || "No provider"}</div>
                </td>
                <td className="px-4 py-3 text-xs font-mono">
                  {d.lastLatitude && d.lastLongitude
                    ? `${d.lastLatitude}, ${d.lastLongitude} ${
                        d.isDemoData ? "[DEMO]" : ""
                      }`
                    : "No hardware telemetry received yet"}
                </td>
                <td className="px-4 py-3 text-right font-mono text-xs">
                  {d.lastSpeedKmh ? `${d.lastSpeedKmh} km/h` : "—"}
                </td>
                <td className="px-4 py-3 text-xs text-slate-500">
                  {d.lastPingAt ? new Date(d.lastPingAt).toLocaleString() : "Never synced"}
                </td>
                <td className="px-4 py-3">
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                      d.connectivityStatus === "ONLINE"
                        ? "bg-emerald-100 text-emerald-700"
                        : "bg-red-100 text-red-700"
                    }`}
                  >
                    {d.connectivityStatus}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Geofences */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
        <div className="border-b border-slate-200 px-4 py-3">
          <h2 className="text-sm font-semibold text-slate-800">
            Configured Crusher & Source Geofences
          </h2>
        </div>
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-500">
            <tr>
              <th className="px-4 py-2.5">Zone Name</th>
              <th className="px-4 py-2.5">Type</th>
              <th className="px-4 py-2.5">Center Coordinates</th>
              <th className="px-4 py-2.5 text-right">Radius</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {(gpsQ.data?.geofences ?? []).map((g) => (
              <tr key={g.id}>
                <td className="px-4 py-2.5 font-medium">{g.name}</td>
                <td className="px-4 py-2.5 text-xs">{g.zoneType}</td>
                <td className="px-4 py-2.5 font-mono text-xs">
                  {g.latitude}, {g.longitude}
                </td>
                <td className="px-4 py-2.5 text-right font-mono text-xs">
                  {g.radiusMeters} m
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {modal === "provider" && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl space-y-4">
            <h3 className="text-lg font-bold text-slate-900">Configure GPS Provider</h3>
            <div className="space-y-3">
              <input
                type="text"
                placeholder="Provider Name (e.g. Fleetx / Traccar)"
                value={provForm.name}
                onChange={(e) => setProvForm({ ...provForm, name: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <select
                value={provForm.protocolType}
                onChange={(e) =>
                  setProvForm({ ...provForm, protocolType: e.target.value })
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="WEBHOOK_JSON">Webhook JSON</option>
                <option value="REST_POLL">REST Polling API</option>
                <option value="TRACCAR">Traccar Protocol</option>
                <option value="GENERIC_NMEA">Generic NMEA</option>
              </select>
              <input
                type="text"
                placeholder="Webhook / API Endpoint URL (optional)"
                value={provForm.endpointUrl}
                onChange={(e) =>
                  setProvForm({ ...provForm, endpointUrl: e.target.value })
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setModal(null)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm"
              >
                Cancel
              </button>
              <button
                onClick={() => provMut.mutate()}
                className="rounded-lg bg-amber-600 px-4 py-2 text-sm font-medium text-white"
              >
                Save Provider
              </button>
            </div>
          </div>
        </div>
      )}

      {modal === "device" && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl space-y-4">
            <h3 className="text-lg font-bold text-slate-900">Pair GPS Tracker Device</h3>
            <div className="space-y-3">
              <select
                value={devForm.vehicleId}
                onChange={(e) => setDevForm({ ...devForm, vehicleId: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="">Select Vehicle...</option>
                {(vehQ.data?.vehicles ?? []).map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.registrationNo} — {v.model}
                  </option>
                ))}
              </select>
              <input
                type="text"
                placeholder="Device IMEI"
                value={devForm.deviceImei}
                onChange={(e) => setDevForm({ ...devForm, deviceImei: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setModal(null)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm"
              >
                Cancel
              </button>
              <button
                onClick={() => devMut.mutate()}
                className="rounded-lg bg-amber-600 px-4 py-2 text-sm font-medium text-white"
              >
                Register Tracker
              </button>
            </div>
          </div>
        </div>
      )}

      {modal === "geofence" && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl space-y-4">
            <h3 className="text-lg font-bold text-slate-900">Add Geofence Zone</h3>
            <div className="space-y-3">
              <input
                type="text"
                placeholder="Zone Name"
                value={geoForm.name}
                onChange={(e) => setGeoForm({ ...geoForm, name: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <div className="grid grid-cols-2 gap-3">
                <input
                  type="text"
                  placeholder="Latitude"
                  value={geoForm.latitude}
                  onChange={(e) => setGeoForm({ ...geoForm, latitude: e.target.value })}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <input
                  type="text"
                  placeholder="Longitude"
                  value={geoForm.longitude}
                  onChange={(e) => setGeoForm({ ...geoForm, longitude: e.target.value })}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setModal(null)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm"
              >
                Cancel
              </button>
              <button
                onClick={() => geoMut.mutate()}
                className="rounded-lg bg-amber-600 px-4 py-2 text-sm font-medium text-white"
              >
                Save Geofence
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function CrusherGpsPage() {
  return (
    <CrusherShell title="GPS Tracking">
      {(user) => (
        <GpsContent
          canCreate={hasCrusherPermission(user.permissions, "fleet", "create")}
          canManage={hasCrusherPermission(user.permissions, "fleet", "manage")}
        />
      )}
    </CrusherShell>
  );
}
