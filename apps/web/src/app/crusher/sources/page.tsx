"use client";

import React, { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, History, MapPin, Pencil, Plus, Trash2, X } from "lucide-react";
import {
  CrusherShell,
  hasCrusherPermission,
  isCrusherOwner,
} from "@/components/crusher/CrusherShell";
import { MaterialAutocompleteInput } from "@/components/crusher/MaterialAutocompleteInput";
import { apiFetch } from "@/lib/api";
import { invalidateCrusherGroups } from "@/lib/crusher-invalidate";

interface SourceRow {
  id: string;
  code: string;
  name: string;
  location: string | null;
  ownershipType: string;
  extractedToDate: string;
  isActive: boolean;
  materials: Array<{
    material: { id: string; code: string; name: string; unit: { code: string } };
  }>;
}

interface PlantRow {
  id: string;
  code: string;
  name: string;
}

interface MaterialRow {
  id: string;
  code: string;
  name: string;
  classification: string;
  defaultPurchaseRate?: string;
  tripPurchaseRate?: string;
  unit: { code: string };
}

interface WarehouseRow {
  id: string;
  code: string;
  name: string;
  warehouseType?: string;
}

interface OwnSourceLog {
  id: string;
  referenceNo: string;
  sourcingMode: string;
  purchaseDate: string;
  status: string;
  source: { id: string; code: string; name: string } | null;
  items: Array<{
    id: string;
    unitCode: string;
    orderedQty: string;
    receivedQty: string;
    unitRate?: string;
    material: { id: string; name: string } | null;
  }>;
}

function ownershipLabel(t: string): string {
  if (t === "OWNED") return "Company Owned";
  if (t === "LEASED") return "Leased Land";
  if (t === "GOVT_PERMIT") return "Govt Permit";
  return t;
}

function SourcesContent({
  canManage,
  canSourcing,
  isOwner,
}: {
  canManage: boolean;
  canSourcing: boolean;
  isOwner: boolean;
}) {
  const queryClient = useQueryClient();
  const [selectedSourceId, setSelectedSourceId] = useState<string>("");
  const [isNewMode, setIsNewMode] = useState(false);
  const [newName, setNewName] = useState("");
  const [materialId, setMaterialId] = useState("");
  const [materialName, setMaterialName] = useState("");
  const [unitCode, setUnitCode] = useState("CM");
  const [location, setLocation] = useState<string | null>(null);
  const [ownershipType, setOwnershipType] = useState("OWNED");
  const [quantitySourced, setQuantitySourced] = useState("");
  const [unitRate, setUnitRate] = useState("");
  const [showPastLogs, setShowPastLogs] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [editLog, setEditLog] = useState<null | {
    id: string;
    purchaseDate: string;
    materialName: string;
    unitCode: string;
    quantity: string;
    unitRate: string;
  }>(null);
  const [editSource, setEditSource] = useState<null | {
    id: string;
    name: string;
    location: string;
  }>(null);

  const { data: sources = [], isLoading } = useQuery<SourceRow[]>({
    queryKey: ["crusher-master", "sources"],
    queryFn: () => apiFetch<SourceRow[]>("/api/v1/crusher-master/sources"),
  });

  const { data: plants = [] } = useQuery<PlantRow[]>({
    queryKey: ["crusher-master", "plants"],
    queryFn: () => apiFetch<PlantRow[]>("/api/v1/crusher-master/plants"),
  });

  const { data: materials = [] } = useQuery<MaterialRow[]>({
    queryKey: ["crusher-master", "materials"],
    queryFn: () => apiFetch<MaterialRow[]>("/api/v1/crusher-master/materials"),
  });

  const { data: warehouses = [] } = useQuery<WarehouseRow[]>({
    queryKey: ["warehouses"],
    queryFn: () => apiFetch<WarehouseRow[]>("/api/v1/inventory/warehouses"),
  });

  const { data: sourcingOverview } = useQuery<{ records: OwnSourceLog[] }>({
    queryKey: ["sourcing", "overview"],
    queryFn: () => apiFetch<{ records: OwnSourceLog[] }>("/api/v1/sourcing/overview"),
  });

  const activeSources = useMemo(
    () => sources.filter((s) => s.isActive),
    [sources]
  );

  const productOptions = useMemo(
    () =>
      materials.filter(
        (m) =>
          m.classification === "RAW_MATERIAL" ||
          m.classification === "FINISHED_GOOD"
      ),
    [materials]
  );

  const effectiveSource = useMemo(() => {
    if (isNewMode) return undefined;
    if (selectedSourceId) {
      return activeSources.find((s) => s.id === selectedSourceId);
    }
    return activeSources[0];
  }, [isNewMode, selectedSourceId, activeSources]);

  const effectiveMaterial = useMemo(
    () =>
      (materialId
        ? productOptions.find((m) => m.id === materialId)
        : undefined) ??
      (materialName.trim()
        ? productOptions.find(
            (m) => m.name.toLowerCase() === materialName.trim().toLowerCase()
          )
        : undefined),
    [productOptions, materialId, materialName]
  );

  const activeUnitCode = unitCode || effectiveMaterial?.unit.code || "CM";
  const getSourceRateForUnit = (
    mat: { defaultPurchaseRate?: string; tripPurchaseRate?: string } | undefined,
    uCode: string
  ): string => {
    if (!mat) return "";
    const val =
      uCode.toUpperCase() === "TRIP"
        ? mat.tripPurchaseRate
        : mat.defaultPurchaseRate;
    return val && Number(val) > 0 ? val : "";
  };

  const displayLocation =
    location !== null ? location : effectiveSource?.location ?? "";
  const displayOwnership =
    effectiveSource && !isNewMode
      ? effectiveSource.ownershipType
      : ownershipType;

  const ownSourceLogs = useMemo(
    () =>
      (sourcingOverview?.records ?? []).filter(
        (r) => r.sourcingMode === "OWN_SOURCE"
      ),
    [sourcingOverview?.records]
  );

  const handleSelectSource = (val: string) => {
    if (val === "__NEW__") {
      setIsNewMode(true);
      setSelectedSourceId("");
      setNewName("");
      setLocation("");
      setOwnershipType("OWNED");
    } else {
      setIsNewMode(false);
      setSelectedSourceId(val);
      const found = activeSources.find((s) => s.id === val);
      setLocation(found?.location ?? "");
      if (found?.ownershipType) setOwnershipType(found.ownershipType);
      if (found?.materials?.[0]?.material.id) {
        setMaterialId(found.materials[0].material.id);
        setMaterialName(found.materials[0].material.name);
        setUnitCode(found.materials[0].material.unit.code);
      }
    }
  };

  const saveSourcing = useMutation({
    mutationFn: async () => {
      const cleanMatName = (effectiveMaterial?.name ?? materialName).trim();
      if (!effectiveMaterial && !cleanMatName) {
        throw new Error("Please enter a product sourced.");
      }

      const qty = Number(quantitySourced);
      if (!Number.isFinite(qty) || qty <= 0) {
        throw new Error("Please enter a valid quantity sourced (> 0).");
      }

      let mat = effectiveMaterial;
      if (!mat) {
        const rateNum = Number(unitRate);
        mat = await apiFetch<MaterialRow>(
          "/api/v1/crusher-master/materials/resolve",
          {
            method: "POST",
            body: JSON.stringify({
              name: cleanMatName,
              unitCode: activeUnitCode,
              classification: "RAW_MATERIAL",
              ...(Number.isFinite(rateNum) && rateNum > 0
                ? activeUnitCode === "TRIP"
                  ? { tripPurchaseRate: String(rateNum) }
                  : { defaultPurchaseRate: String(rateNum) }
                : {}),
            }),
          }
        );
      }

      const targetWh =
        mat.classification === "FINISHED_GOOD"
          ? warehouses.find((w) => w.warehouseType === "FINISHED_YARD") ??
            warehouses[0]
          : warehouses.find((w) => w.warehouseType === "RAW_YARD") ??
            warehouses[0];

      if (!targetWh) {
        throw new Error("No receiving warehouse configured.");
      }

      let targetSource = effectiveSource;

      // If in New Source mode, check if a source with the same name already exists
      if (!targetSource) {
        const trimmedName = newName.trim();
        if (!trimmedName) {
          throw new Error("Please enter a source name.");
        }
        const matchedByName = activeSources.find(
          (s) => s.name.trim().toLowerCase() === trimmedName.toLowerCase()
        );
        if (matchedByName) {
          targetSource = matchedByName;
        } else {
          if (!canManage) {
            throw new Error("You do not have permission to create a new source.");
          }
          const slug = trimmedName
            .toUpperCase()
            .replace(/[^A-Z0-9]+/g, "-")
            .replace(/^-|-$/g, "")
            .slice(0, 8);
          const created = await apiFetch<SourceRow>("/api/v1/crusher-master/sources", {
            method: "POST",
            body: JSON.stringify({
              crusherPlantId: plants[0]?.id || undefined,
              code: `SRC-${slug || "QUARRY"}-${Date.now().toString().slice(-4)}`,
              name: trimmedName,
              location: displayLocation.trim() || undefined,
              ownershipType,
              royaltyUnitCode: mat.unit.code,
              materialIds: [mat.id],
            }),
          });
          targetSource = created;
        }
      } else {
        // Ensure selected material & edited location are linked to the existing source
        const existingMatIds = (targetSource.materials ?? []).map(
          (m) => m.material.id
        );
        const needsMatLink = !existingMatIds.includes(mat.id);
        const nextLoc = displayLocation.trim();
        const needsLocUpdate =
          nextLoc !== "" && nextLoc !== (targetSource.location ?? "");

        if (canManage && (needsMatLink || needsLocUpdate)) {
          await apiFetch(`/api/v1/crusher-master/sources/${targetSource.id}`, {
            method: "PATCH",
            body: JSON.stringify({
              ...(needsLocUpdate ? { location: nextLoc } : {}),
              ...(needsMatLink
                ? { materialIds: [...existingMatIds, mat.id] }
                : {}),
            }),
          });
        }
      }

      if (!canSourcing) {
        throw new Error("You do not have permission to record sourced material.");
      }

      const parsedRate = Number(unitRate);
      const effectiveRateStr =
        Number.isFinite(parsedRate) && parsedRate > 0 ? String(parsedRate) : "0";

      // Record OWN_SOURCE entry so extractedToDate adds up & inventory updates
      await apiFetch("/api/v1/sourcing/records", {
        method: "POST",
        body: JSON.stringify({
          crusherPlantId: plants[0]?.id || undefined,
          sourcingMode: "OWN_SOURCE",
          procurementType: "RAW_STONE",
          sourceId: targetSource.id,
          warehouseId: targetWh.id,
          purchaseDate: new Date().toISOString().slice(0, 10),
          sourceLocation: displayLocation.trim() || targetSource.location || undefined,
          receiveImmediately: true,
          idempotencyKey: `own-src-${Date.now()}`,
          items: [
            {
              materialId: mat.id,
              itemDescription: mat.name,
              unitCode: activeUnitCode,
              orderedQty: String(qty),
              receivedQty: String(qty),
              unitRate: effectiveRateStr,
              isStockTracked: true,
            },
          ],
        }),
      });

      return { sourceName: targetSource.name, qty, unit: activeUnitCode, matName: mat.name };
    },
    onSuccess: (res) => {
      setErrorMsg(null);
      setSuccessMsg(
        `Added ${res.qty} ${res.unit} of ${res.matName} to "${res.sourceName}" and updated inventory.`
      );
      setQuantitySourced("");
      setUnitRate("");
      setIsNewMode(false);
      setNewName("");
      setMaterialId("");
      setMaterialName("");
      setUnitCode("CM");
      setLocation(null);
      invalidateCrusherGroups(queryClient, [
        "master",
        "sourcing",
        "inventory",
        "dashboard",
      ]);
    },
    onError: (err) => {
      setSuccessMsg(null);
      setErrorMsg(err instanceof Error ? err.message : "Failed to save sourced material");
    },
  });

  const toggleActive = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) =>
      apiFetch(`/api/v1/crusher-master/sources/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ isActive }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["crusher-master"] });
    },
  });

  const canSubmit = canManage || canSourcing;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
            <MapPin className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-base font-bold text-slate-900">
              Own Source Master ({sources.length})
            </h1>
            <p className="text-xs text-slate-500">
              Log material sourced from your quarries/leases and add quantities to existing sources.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowPastLogs((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
              showPastLogs
                ? "bg-slate-900 text-white"
                : "border border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
            }`}
          >
            <History className="h-4 w-4" />
            Past Sourced Entries ({ownSourceLogs.length})
          </button>
          {canManage && !isNewMode && (
            <button
              type="button"
              onClick={() => handleSelectSource("__NEW__")}
              className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-600"
            >
              <Plus className="h-4 w-4" />
              New Source
            </button>
          )}
        </div>
      </div>

      {successMsg && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-800">
          <CheckCircle2 className="h-4 w-4 text-emerald-600" />
          {successMsg}
        </div>
      )}

      {/* Simple 5-Field Entry Form */}
      {canSubmit && !showPastLogs && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            saveSourcing.mutate();
          }}
          className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs space-y-4"
        >
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <h2 className="text-sm font-bold text-slate-900">
              {isNewMode || activeSources.length === 0
                ? "Add New Source & Log Material"
                : "Log Material Sourced (Adds to Existing Source)"}
            </h2>
            {isNewMode && activeSources.length > 0 && (
              <button
                type="button"
                onClick={() => handleSelectSource(activeSources[0].id)}
                className="text-xs font-semibold text-teal-700 hover:underline"
              >
                Use Existing Source
              </button>
            )}
          </div>

          {errorMsg && (
            <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {errorMsg}
            </p>
          )}

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {/* 1. Source Name */}
            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-slate-700">
                Source Name *
              </span>
              {isNewMode || activeSources.length === 0 ? (
                <input
                  type="text"
                  required
                  placeholder="Enter source name (e.g. Hillock Quarry)"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-xs"
                />
              ) : (
                <select
                  value={effectiveSource?.id ?? ""}
                  onChange={(e) => handleSelectSource(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-xs"
                >
                  {activeSources.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({Number(s.extractedToDate).toLocaleString("en-IN")} sourced)
                    </option>
                  ))}
                  {canManage && (
                    <option value="__NEW__">+ Add New Source</option>
                  )}
                </select>
              )}
            </label>

            {/* 2. Product Sourced (Type Manually) */}
            <div className="space-y-1.5">
              <span className="block text-xs font-semibold text-slate-700">
                Product Sourced * (Type Manually)
              </span>
              <div className="flex items-start gap-2">
                <MaterialAutocompleteInput
                  materials={productOptions}
                  selectedMaterialId={materialId}
                  value={materialName}
                  placeholder="Type e.g. River Sand, Soling, Boulder..."
                  onChange={({ materialId: nextId, materialName: nextName, material }) => {
                    setMaterialId(nextId);
                    setMaterialName(nextName);
                    if (material) {
                      const nextUnit = material.unit?.code || activeUnitCode || "CM";
                      setUnitCode(nextUnit);
                      setUnitRate(getSourceRateForUnit(material, nextUnit));
                    }
                  }}
                />
                <select
                  value={activeUnitCode}
                  onChange={(e) => {
                    const nextUnit = e.target.value;
                    setUnitCode(nextUnit);
                    setUnitRate(getSourceRateForUnit(effectiveMaterial, nextUnit));
                  }}
                  className="w-24 shrink-0 rounded-xl border border-slate-300 bg-white px-2 py-2.5 text-xs font-semibold"
                  title="Unit"
                >
                  <option value="CM">CM (m³)</option>
                  <option value="TRIP">TRIP</option>
                  {activeUnitCode && !["CM", "TRIP"].includes(activeUnitCode) && (
                    <option value={activeUnitCode}>{activeUnitCode}</option>
                  )}
                </select>
              </div>
            </div>

            {/* 3. Location */}
            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-slate-700">
                Location
              </span>
              <input
                type="text"
                placeholder="e.g. Sector 9 Ridge / Riverbank"
                value={displayLocation}
                onChange={(e) => setLocation(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-xs"
              />
            </label>

            {/* 4. Ownership Type */}
            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-slate-700">
                Ownership Type *
              </span>
              <select
                value={displayOwnership}
                disabled={Boolean(effectiveSource) && !isNewMode}
                onChange={(e) => setOwnershipType(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-xs disabled:bg-slate-50 disabled:text-slate-600"
              >
                <option value="OWNED">Company Owned</option>
                <option value="LEASED">Leased Land</option>
                <option value="GOVT_PERMIT">Govt Permit</option>
              </select>
            </label>

            {/* 5. Quantity Sourced */}
            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-slate-700">
                Quantity Sourced ({activeUnitCode}) *
              </span>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                placeholder={`Enter quantity in ${activeUnitCode}`}
                value={quantitySourced}
                onChange={(e) => setQuantitySourced(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-xs"
              />
            </label>

            {/* 6. Rate / Extraction Cost per Selected Unit */}
            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-slate-700">
                Rate (₹ / {activeUnitCode})
              </span>
              <input
                type="number"
                step="0.01"
                min="0"
                placeholder={`Optional ₹/${activeUnitCode} rate`}
                value={unitRate}
                onChange={(e) => setUnitRate(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-xs"
              />
            </label>
          </div>

          <div className="flex items-center justify-end border-t border-slate-100 pt-4">
            <button
              type="submit"
              disabled={saveSourcing.isPending}
              className="rounded-xl bg-teal-700 px-6 py-2.5 text-xs font-semibold text-white hover:bg-teal-600 disabled:opacity-50"
            >
              {saveSourcing.isPending ? "Saving..." : "Add Sourced Material"}
            </button>
          </div>
        </form>
      )}

      {/* Past Sourced Entries Table (toggleable) */}
      {showPastLogs ? (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
          {ownSourceLogs.length === 0 ? (
            <p className="p-6 text-xs text-slate-500">
              No own-source entries recorded yet.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Date</th>
                    <th className="px-4 py-3">Source Name</th>
                    <th className="px-4 py-3">Product Sourced</th>
                    <th className="px-4 py-3 text-right">Quantity</th>
                    <th className="px-4 py-3 text-right">Status</th>
                    {isOwner && <th className="px-4 py-3 text-right">Owner Edit</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {ownSourceLogs.map((r) => {
                    const item = r.items[0];
                    const qty = item
                      ? Number(
                          r.status === "RECEIVED"
                            ? item.receivedQty
                            : item.orderedQty
                        )
                      : 0;
                    return (
                      <tr key={r.id} className="hover:bg-slate-50/60">
                        <td className="px-4 py-3">
                          <p className="font-medium text-slate-900">
                            {r.purchaseDate.slice(0, 10)}
                          </p>
                          <p className="font-mono text-[10px] text-slate-400">
                            {r.referenceNo}
                          </p>
                        </td>
                        <td className="px-4 py-3 font-semibold text-slate-800">
                          {r.source?.name ?? "—"}
                        </td>
                        <td className="px-4 py-3 text-slate-700">
                          {item?.material?.name ?? "—"}
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-semibold text-slate-900">
                          {qty.toLocaleString("en-IN")} {item?.unitCode ?? ""}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
                            {r.status}
                          </span>
                        </td>
                        {isOwner && (
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() =>
                                  setEditLog({
                                    id: r.id,
                                    purchaseDate: r.purchaseDate.slice(0, 10),
                                    materialName: item?.material?.name || "",
                                    unitCode: item?.unitCode || "CM",
                                    quantity: String(qty),
                                    unitRate: String(Number(item?.unitRate || 0)),
                                  })
                                }
                                className="rounded border border-slate-200 p-1 text-slate-700 hover:bg-slate-100"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  if (
                                    window.confirm(
                                      `Delete own-source entry ${r.referenceNo} and reverse its stock?`
                                    )
                                  ) {
                                    try {
                                      await apiFetch(`/api/v1/sourcing/records/${r.id}`, {
                                        method: "DELETE",
                                      });
                                      invalidateCrusherGroups(queryClient, [
                                        "master",
                                        "sourcing",
                                        "inventory",
                                        "dashboard",
                                      ]);
                                    } catch (e) {
                                      setErrorMsg(
                                        e instanceof Error ? e.message : "Delete failed"
                                      );
                                    }
                                  }
                                }}
                                className="rounded border border-rose-200 bg-rose-50 p-1 text-rose-700 hover:bg-rose-100"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : (
        /* Existing Sources Summary Cards */
        <div className="space-y-3">
          <h2 className="text-xs font-bold uppercase tracking-wide text-slate-500">
            Sources &amp; Cumulative Quantity Sourced
          </h2>
          {isLoading ? (
            <p className="text-xs text-slate-500">Loading sources...</p>
          ) : sources.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-6 text-xs text-slate-500">
              No sources configured yet. Use the form above to add your first source.
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {sources.map((s) => (
                <div
                  key={s.id}
                  className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="font-mono text-[11px] font-semibold text-slate-500">
                        {ownershipLabel(s.ownershipType)}
                      </span>
                      <h3 className="text-sm font-bold text-slate-900">{s.name}</h3>
                      <p className="text-xs text-slate-500">
                        {s.location || "No location specified"}
                      </p>
                    </div>

                    <div className="flex items-center gap-1.5">
                      {canManage ? (
                        <button
                          type="button"
                          onClick={() =>
                            toggleActive.mutate({ id: s.id, isActive: !s.isActive })
                          }
                          className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                            s.isActive
                              ? "bg-emerald-50 text-emerald-700"
                              : "bg-rose-50 text-rose-700"
                          }`}
                        >
                          {s.isActive ? "Active" : "Inactive"}
                        </button>
                      ) : (
                        <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-700">
                          {s.isActive ? "Active" : "Inactive"}
                        </span>
                      )}
                      {isOwner && (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              setEditSource({
                                id: s.id,
                                name: s.name,
                                location: s.location || "",
                              })
                            }
                            title="Edit Source (Owner)"
                            className="rounded border border-slate-200 p-1 text-slate-700 hover:bg-slate-100"
                          >
                            <Pencil className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              if (
                                window.confirm(`Delete or hide source "${s.name}"?`)
                              ) {
                                try {
                                  await apiFetch(
                                    `/api/v1/crusher-master/sources/${s.id}`,
                                    { method: "DELETE" }
                                  );
                                  invalidateCrusherGroups(queryClient, ["master"]);
                                } catch (e) {
                                  setErrorMsg(
                                    e instanceof Error ? e.message : "Delete failed"
                                  );
                                }
                              }
                            }}
                            title="Delete Source (Owner)"
                            className="rounded border border-rose-200 bg-rose-50 p-1 text-rose-700 hover:bg-rose-100"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center justify-between rounded-xl bg-slate-50 px-3.5 py-2.5 text-xs">
                    <span className="font-medium text-slate-600">
                      Total Material Sourced
                    </span>
                    <span className="font-mono text-sm font-bold text-emerald-700">
                      {Number(s.extractedToDate).toLocaleString("en-IN")} CM
                    </span>
                  </div>

                  {s.materials.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {s.materials.map((item) => (
                        <span
                          key={item.material.id}
                          className="rounded-lg border border-teal-200 bg-teal-50 px-2 py-0.5 text-[11px] font-medium text-teal-800"
                        >
                          {item.material.name}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {editLog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl space-y-3 text-xs">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <h3 className="text-base font-bold text-slate-900">
                Edit Own-Source Entry (Owner)
              </h3>
              <button type="button" onClick={() => setEditLog(null)}>
                <X className="h-5 w-5 text-slate-400" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block font-semibold">Date</label>
                <input
                  type="date"
                  value={editLog.purchaseDate}
                  onChange={(e) =>
                    setEditLog({ ...editLog, purchaseDate: e.target.value })
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold">
                  Quantity ({editLog.unitCode})
                </label>
                <input
                  type="number"
                  step="any"
                  value={editLog.quantity}
                  onChange={(e) =>
                    setEditLog({ ...editLog, quantity: e.target.value })
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono font-bold"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block font-semibold">Material</label>
                <input
                  type="text"
                  value={editLog.materialName}
                  onChange={(e) =>
                    setEditLog({ ...editLog, materialName: e.target.value })
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold">Rate (₹)</label>
                <input
                  type="number"
                  step="any"
                  value={editLog.unitRate}
                  onChange={(e) =>
                    setEditLog({ ...editLog, unitRate: e.target.value })
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditLog(null)}
                className="rounded-lg border border-slate-300 px-4 py-2"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  try {
                    await apiFetch(`/api/v1/sourcing/records/${editLog.id}`, {
                      method: "PATCH",
                      body: JSON.stringify({
                        purchaseDate: editLog.purchaseDate,
                        materialName: editLog.materialName,
                        unitCode: editLog.unitCode,
                        quantity: editLog.quantity,
                        unitRate: editLog.unitRate,
                      }),
                    });
                    setEditLog(null);
                    invalidateCrusherGroups(queryClient, [
                      "master",
                      "sourcing",
                      "inventory",
                      "dashboard",
                    ]);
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

      {editSource && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl space-y-3 text-xs">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <h3 className="text-base font-bold text-slate-900">
                Edit Source (Owner)
              </h3>
              <button type="button" onClick={() => setEditSource(null)}>
                <X className="h-5 w-5 text-slate-400" />
              </button>
            </div>
            <div>
              <label className="mb-1 block font-semibold">Source Name</label>
              <input
                type="text"
                value={editSource.name}
                onChange={(e) =>
                  setEditSource({ ...editSource, name: e.target.value })
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            </div>
            <div>
              <label className="mb-1 block font-semibold">Location</label>
              <input
                type="text"
                value={editSource.location}
                onChange={(e) =>
                  setEditSource({ ...editSource, location: e.target.value })
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditSource(null)}
                className="rounded-lg border border-slate-300 px-4 py-2"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  try {
                    await apiFetch(
                      `/api/v1/crusher-master/sources/${editSource.id}`,
                      {
                        method: "PATCH",
                        body: JSON.stringify({
                          name: editSource.name,
                          location: editSource.location,
                        }),
                      }
                    );
                    setEditSource(null);
                    invalidateCrusherGroups(queryClient, ["master"]);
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

export default function CrusherSourcesPage() {
  return (
    <CrusherShell title="Own Source Master">
      {(user) => (
        <SourcesContent
          canManage={hasCrusherPermission(user.permissions, "sources", "manage")}
          canSourcing={hasCrusherPermission(user.permissions, "sourcing", "create")}
          isOwner={isCrusherOwner(user)}
        />
      )}
    </CrusherShell>
  );
}
