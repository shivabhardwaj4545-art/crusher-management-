"use client";

import React, { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Boxes, Plus, Scale, Search } from "lucide-react";
import {
  CrusherShell,
  hasCrusherPermission,
} from "@/components/crusher/CrusherShell";
import { apiFetch } from "@/lib/api";

interface UnitRow {
  id: string;
  code: string;
  name: string;
}

interface CategoryRow {
  id: string;
  code: string;
  name: string;
}

interface ConversionRow {
  id: string;
  conversionFactor: string;
  densityNote: string | null;
  fromUnit: { id: string; code: string; name: string };
  toUnit: { id: string; code: string; name: string };
}

interface MaterialRow {
  id: string;
  code: string;
  name: string;
  localName: string | null;
  classification: string;
  canPurchase: boolean;
  canSell: boolean;
  canConsumeInProd: boolean;
  canProduceInProd: boolean;
  defaultPurchaseRate: string;
  defaultSellingRate: string;
  tripPurchaseRate: string;
  tripSellingRate: string;
  reorderLevel: string;
  hsnCode: string | null;
  isActive: boolean;
  unit: UnitRow;
  category: CategoryRow | null;
  unitConversions: ConversionRow[];
}

function MaterialsContent({ canManage }: { canManage: boolean }) {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [filterClass, setFilterClass] = useState("ALL");
  const [showAddMat, setShowAddMat] = useState(false);
  const [showAddUnit, setShowAddUnit] = useState(false);
  const [convMaterialId, setConvMaterialId] = useState<string | null>(null);

  // Add Material form
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [localName, setLocalName] = useState("");
  const [classification, setClassification] = useState("RAW_MATERIAL");
  const [unitId, setUnitId] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [canPurchase, setCanPurchase] = useState(true);
  const [canSell, setCanSell] = useState(false);
  const [canConsumeInProd, setCanConsumeInProd] = useState(true);
  const [canProduceInProd, setCanProduceInProd] = useState(false);
  const [defaultPurchaseRate, setDefaultPurchaseRate] = useState("0");
  const [defaultSellingRate, setDefaultSellingRate] = useState("0");
  const [tripPurchaseRate, setTripPurchaseRate] = useState("0");
  const [tripSellingRate, setTripSellingRate] = useState("0");
  const [reorderLevel, setReorderLevel] = useState("100");
  const [hsnCode, setHsnCode] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Add Unit form
  const [unitCode, setUnitCode] = useState("");
  const [unitName, setUnitName] = useState("");

  // Add Conversion form
  const [fromUnitId, setFromUnitId] = useState("");
  const [toUnitId, setToUnitId] = useState("");
  const [convFactor, setConvFactor] = useState("");
  const [densityNote, setDensityNote] = useState("");

  const { data: materials = [], isLoading } = useQuery<MaterialRow[]>({
    queryKey: ["crusher-master", "materials"],
    queryFn: () => apiFetch<MaterialRow[]>("/api/v1/crusher-master/materials"),
  });

  const { data: rawUnits = [] } = useQuery<UnitRow[]>({
    queryKey: ["units"],
    queryFn: () => apiFetch<UnitRow[]>("/api/v1/inventory/units"),
  });

  const units = useMemo(() => {
    const primary = rawUnits.filter((u) => ["CM", "TRIP"].includes(u.code));
    return primary.length > 0 ? primary : rawUnits;
  }, [rawUnits]);

  const { data: categories = [] } = useQuery<CategoryRow[]>({
    queryKey: ["crusher-master", "categories"],
    queryFn: () => apiFetch<CategoryRow[]>("/api/v1/crusher-master/categories"),
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return materials.filter((m) => {
      if (filterClass !== "ALL" && m.classification !== filterClass) return false;
      if (!q) return true;
      return (
        m.code.toLowerCase().includes(q) ||
        m.name.toLowerCase().includes(q) ||
        (m.localName ?? "").toLowerCase().includes(q)
      );
    });
  }, [materials, filterClass, search]);

  const createMaterial = useMutation({
    mutationFn: () =>
      apiFetch("/api/v1/crusher-master/materials", {
        method: "POST",
        body: JSON.stringify({
          unitId: unitId || units[0]?.id,
          categoryId: categoryId || undefined,
          code,
          name,
          localName: localName || undefined,
          classification,
          canPurchase,
          canSell,
          canConsumeInProd,
          canProduceInProd,
          defaultPurchaseRate,
          defaultSellingRate,
          tripPurchaseRate,
          tripSellingRate,
          reorderLevel,
          hsnCode: hsnCode || undefined,
        }),
      }),
    onSuccess: () => {
      setErrorMsg(null);
      setCode("");
      setName("");
      setLocalName("");
      setHsnCode("");
      setShowAddMat(false);
      queryClient.invalidateQueries({ queryKey: ["crusher-master"] });
      queryClient.invalidateQueries({ queryKey: ["materials"] });
    },
    onError: (err) =>
      setErrorMsg(err instanceof Error ? err.message : "Failed to create material"),
  });

  const toggleActive = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) =>
      apiFetch(`/api/v1/crusher-master/materials/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ isActive }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["crusher-master"] });
    },
  });

  const createUnit = useMutation({
    mutationFn: () =>
      apiFetch("/api/v1/inventory/units", {
        method: "POST",
        body: JSON.stringify({ code: unitCode, name: unitName }),
      }),
    onSuccess: () => {
      setUnitCode("");
      setUnitName("");
      setShowAddUnit(false);
      queryClient.invalidateQueries({ queryKey: ["units"] });
      queryClient.invalidateQueries({ queryKey: ["crusher-master"] });
    },
  });

  const saveConversion = useMutation({
    mutationFn: () => {
      if (!convMaterialId) throw new Error("No material selected");
      return apiFetch(`/api/v1/crusher-master/materials/${convMaterialId}/conversions`, {
        method: "POST",
        body: JSON.stringify({
          fromUnitId: fromUnitId || units[0]?.id,
          toUnitId: toUnitId || units[1]?.id,
          conversionFactor: convFactor,
          densityNote: densityNote || undefined,
        }),
      });
    },
    onSuccess: () => {
      setConvFactor("");
      setDensityNote("");
      setConvMaterialId(null);
      queryClient.invalidateQueries({ queryKey: ["crusher-master"] });
    },
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-50 text-teal-700">
            <Boxes className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-base font-bold text-slate-900">
              Material Master &amp; Measurement Units ({materials.length})
            </h1>
            <p className="text-xs text-slate-500">
              Configure raw materials, finished products (6mm Aggregate &amp; 6mm Gitty
              kept separately), eligibility flags, and material-specific unit conversions.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canManage && (
            <>
              <button
                type="button"
                onClick={() => setShowAddUnit((v) => !v)}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Scale className="h-3.5 w-3.5" />
                Add Unit ({units.length})
              </button>
              <button
                type="button"
                onClick={() => setShowAddMat((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-600"
              >
                <Plus className="h-4 w-4" />
                Add Material
              </button>
            </>
          )}
        </div>
      </div>

      {/* Units Strip */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
        <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">
          Configured Measurement Units (No Universal Volume-to-Weight Assumption)
        </p>
        <div className="flex flex-wrap gap-2">
          {units.map((u) => (
            <span
              key={u.id}
              className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700"
            >
              <strong className="font-mono text-slate-900">{u.code}</strong> — {u.name}
            </span>
          ))}
        </div>

        {showAddUnit && canManage && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              createUnit.mutate();
            }}
            className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3"
          >
            <input
              type="text"
              required
              placeholder="Unit Code (e.g. CM or TRIP)"
              value={unitCode}
              onChange={(e) => setUnitCode(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
            />
            <input
              type="text"
              required
              placeholder="Unit Name (e.g. Cubic Meter (CM) or Trip)"
              value={unitName}
              onChange={(e) => setUnitName(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
            />
            <button
              type="submit"
              className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white"
            >
              Save Unit
            </button>
          </form>
        )}
      </div>

      {/* Add Material Form */}
      {showAddMat && canManage && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createMaterial.mutate();
          }}
          className="rounded-2xl border border-teal-200 bg-white p-5 shadow-xs space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900">
              Create Configurable Material
            </h2>
            <button
              type="button"
              onClick={() => setShowAddMat(false)}
              className="text-xs text-slate-500 hover:text-slate-800"
            >
              Cancel
            </button>
          </div>
          {errorMsg && (
            <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {errorMsg}
            </p>
          )}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <input
              type="text"
              required
              placeholder="Code (e.g. AGG-40MM) *"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
            <input
              type="text"
              required
              placeholder="Material Name *"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
            <input
              type="text"
              placeholder="Local / Alt Name"
              value={localName}
              onChange={(e) => setLocalName(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
            <select
              value={classification}
              onChange={(e) => setClassification(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
            >
              <option value="RAW_MATERIAL">Raw Material</option>
              <option value="FINISHED_GOOD">Finished Good</option>
              <option value="CONSUMABLE">Consumable / Fuel</option>
              <option value="ACCESSORY">Accessory / Spare</option>
            </select>
            <select
              value={unitId || units[0]?.id || ""}
              onChange={(e) => setUnitId(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
            >
              {units.map((u) => (
                <option key={u.id} value={u.id}>
                  Base Unit: {u.code} — {u.name}
                </option>
              ))}
            </select>
            <select
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
            >
              <option value="">Category (Optional)</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <input
              type="number"
              step="0.01"
              placeholder="CM Purchase Rate (₹/CM)"
              value={defaultPurchaseRate}
              onChange={(e) => setDefaultPurchaseRate(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
            <input
              type="number"
              step="0.01"
              placeholder="CM Selling Rate (₹/CM)"
              value={defaultSellingRate}
              onChange={(e) => setDefaultSellingRate(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
            <input
              type="number"
              step="0.01"
              placeholder="TRIP Purchase Rate (₹/TRIP)"
              value={tripPurchaseRate}
              onChange={(e) => setTripPurchaseRate(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
            <input
              type="number"
              step="0.01"
              placeholder="TRIP Selling Rate (₹/TRIP)"
              value={tripSellingRate}
              onChange={(e) => setTripSellingRate(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
            <input
              type="number"
              step="0.01"
              placeholder="Min Stock Level"
              value={reorderLevel}
              onChange={(e) => setReorderLevel(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
            <input
              type="text"
              placeholder="HSN Code (Optional)"
              value={hsnCode}
              onChange={(e) => setHsnCode(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
          </div>

          <div className="flex flex-wrap gap-4 text-xs">
            <label className="inline-flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={canPurchase}
                onChange={(e) => setCanPurchase(e.target.checked)}
              />
              Purchase Eligible
            </label>
            <label className="inline-flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={canSell}
                onChange={(e) => setCanSell(e.target.checked)}
              />
              Sales Eligible
            </label>
            <label className="inline-flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={canConsumeInProd}
                onChange={(e) => setCanConsumeInProd(e.target.checked)}
              />
              Production Input
            </label>
            <label className="inline-flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={canProduceInProd}
                onChange={(e) => setCanProduceInProd(e.target.checked)}
              />
              Production Output
            </label>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={createMaterial.isPending}
              className="rounded-xl bg-teal-700 px-5 py-2 text-xs font-semibold text-white hover:bg-teal-600 disabled:opacity-50"
            >
              {createMaterial.isPending ? "Saving..." : "Save Material"}
            </button>
          </div>
        </form>
      )}

      {/* Filter & Search Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5 text-xs">
          {[
            { id: "ALL", label: "All" },
            { id: "RAW_MATERIAL", label: "Raw Materials" },
            { id: "FINISHED_GOOD", label: "Finished Goods" },
            { id: "CONSUMABLE", label: "Fuel / Consumables" },
            { id: "ACCESSORY", label: "Accessories" },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilterClass(tab.id)}
              className={`rounded-xl px-3 py-1.5 font-semibold ${
                filterClass === tab.id
                  ? "bg-slate-900 text-white"
                  : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative">
          <Search className="pointer-events-none absolute top-2.5 left-3 h-3.5 w-3.5 text-slate-400" />
          <input
            type="text"
            placeholder="Search code, name, local name..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="rounded-xl border border-slate-200 bg-white py-2 pr-3 pl-8 text-xs"
          />
        </div>
      </div>

      {/* Materials Table */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        {isLoading ? (
          <p className="p-6 text-xs text-slate-500">Loading materials...</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
                <tr>
                  <th className="px-4 py-3">Material</th>
                  <th className="px-4 py-3">Classification &amp; Unit</th>
                  <th className="px-4 py-3">Workflow Flags</th>
                  <th className="px-4 py-3 text-right">Purchase / Sell Rate</th>
                  <th className="px-4 py-3">Unit Conversions</th>
                  <th className="px-4 py-3 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-xs text-slate-500">
                      No materials added yet. Click &quot;+ Add Material&quot; above or type any material name during Purchases, Sourcing, or Production to add it manually.
                    </td>
                  </tr>
                ) : (
                  filtered.map((m) => (
                  <tr key={m.id} className="hover:bg-slate-50/60">
                    <td className="px-4 py-3">
                      <p className="font-semibold text-slate-900">
                        {m.code} — {m.name}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {m.localName ? `Alt: ${m.localName} · ` : ""}
                        Min Stock: {Number(m.reorderLevel)} {m.unit.code}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                        {m.classification}
                      </span>
                      <p className="mt-1 font-mono text-[11px] text-slate-600">
                        Base: {m.unit.code}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1 text-[10px] font-semibold">
                        {m.canPurchase && (
                          <span className="rounded bg-blue-50 px-1.5 py-0.5 text-blue-700">
                            BUY
                          </span>
                        )}
                        {m.canConsumeInProd && (
                          <span className="rounded bg-amber-50 px-1.5 py-0.5 text-amber-700">
                            INPUT
                          </span>
                        )}
                        {m.canProduceInProd && (
                          <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-emerald-700">
                            OUTPUT
                          </span>
                        )}
                        {m.canSell && (
                          <span className="rounded bg-teal-50 px-1.5 py-0.5 text-teal-800">
                            SELL
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right font-mono">
                      <p className="text-slate-600">
                        CM: Buy ₹{Number(m.defaultPurchaseRate).toLocaleString("en-IN")} · Sell ₹{Number(m.defaultSellingRate).toLocaleString("en-IN")}
                      </p>
                      <p className="font-semibold text-slate-900">
                        TRIP: Buy ₹{Number(m.tripPurchaseRate ?? 0).toLocaleString("en-IN")} · Sell ₹{Number(m.tripSellingRate ?? 0).toLocaleString("en-IN")}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      <div className="space-y-1">
                        {m.unitConversions.map((c) => (
                          <p key={c.id} className="font-mono text-[11px] text-slate-600">
                            1 {c.fromUnit.code} = {Number(c.conversionFactor)}{" "}
                            {c.toUnit.code}
                          </p>
                        ))}
                        {canManage && (
                          <button
                            type="button"
                            onClick={() => {
                              setConvMaterialId(m.id);
                              setFromUnitId(m.unit.id);
                              setToUnitId(
                                units.find((u) => u.id !== m.unit.id)?.id ?? ""
                              );
                            }}
                            className="text-[11px] font-semibold text-teal-700 hover:underline"
                          >
                            + Add Conversion
                          </button>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right">
                      {canManage ? (
                        <button
                          type="button"
                          onClick={() =>
                            toggleActive.mutate({ id: m.id, isActive: !m.isActive })
                          }
                          className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                            m.isActive
                              ? "bg-emerald-50 text-emerald-700"
                              : "bg-rose-50 text-rose-700"
                          }`}
                        >
                          {m.isActive ? "Active" : "Inactive"}
                        </button>
                      ) : (
                        <span className="text-slate-600">
                          {m.isActive ? "Active" : "Inactive"}
                        </span>
                      )}
                    </td>
                  </tr>
                ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add Unit Conversion Modal */}
      {convMaterialId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              saveConversion.mutate();
            }}
            className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl space-y-3"
          >
            <h3 className="text-sm font-bold text-slate-900">
              Add Verified Material Unit Conversion
            </h3>
            <p className="text-xs text-slate-500">
              Only enter approved material-specific density or SI ratios.
            </p>
            <div className="grid grid-cols-2 gap-2">
              <select
                value={fromUnitId}
                onChange={(e) => setFromUnitId(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
              >
                {units.map((u) => (
                  <option key={u.id} value={u.id}>
                    From: {u.code}
                  </option>
                ))}
              </select>
              <select
                value={toUnitId}
                onChange={(e) => setToUnitId(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
              >
                {units.map((u) => (
                  <option key={u.id} value={u.id}>
                    To: {u.code}
                  </option>
                ))}
              </select>
            </div>
            <input
              type="number"
              step="0.000001"
              required
              placeholder="Factor (e.g. 1.65 means 1 FromUnit = 1.65 ToUnit)"
              value={convFactor}
              onChange={(e) => setConvFactor(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
            <input
              type="text"
              placeholder="Density / Verification Note"
              value={densityNote}
              onChange={(e) => setDensityNote(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConvMaterialId(null)}
                className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-teal-700 px-4 py-1.5 text-xs font-semibold text-white"
              >
                Save Conversion
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

export default function CrusherMaterialsPage() {
  return (
    <CrusherShell title="Material Master & Units">
      {(user) => (
        <MaterialsContent
          canManage={hasCrusherPermission(user.permissions, "materials", "manage")}
        />
      )}
    </CrusherShell>
  );
}
