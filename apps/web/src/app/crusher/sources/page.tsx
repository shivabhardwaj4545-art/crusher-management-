"use client";

import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Calendar, MapPin, Plus } from "lucide-react";
import {
  CrusherShell,
  hasCrusherPermission,
} from "@/components/crusher/CrusherShell";
import { apiFetch } from "@/lib/api";

interface SourceRow {
  id: string;
  code: string;
  name: string;
  location: string | null;
  address: string | null;
  ownershipType: string;
  landownerName: string | null;
  landownerContact: string | null;
  miningPermitNo: string | null;
  leaseAgreementRef: string | null;
  approvedLimitQty: string | null;
  extractedToDate: string;
  permitValidFrom: string | null;
  permitValidUntil: string | null;
  royaltyRatePerUnit: string;
  royaltyUnitCode: string | null;
  notes: string | null;
  isActive: boolean;
  crusherPlant: { id: string; code: string; name: string } | null;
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
}

function SourcesContent({ canManage }: { canManage: boolean }) {
  const queryClient = useQueryClient();
  const [showAdd, setShowAdd] = useState(false);
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [crusherPlantId, setCrusherPlantId] = useState("");
  const [location, setLocation] = useState("");
  const [address, setAddress] = useState("");
  const [ownershipType, setOwnershipType] = useState("OWNED");
  const [landownerName, setLandownerName] = useState("");
  const [landownerContact, setLandownerContact] = useState("");
  const [miningPermitNo, setMiningPermitNo] = useState("");
  const [leaseAgreementRef, setLeaseAgreementRef] = useState("");
  const [approvedLimitQty, setApprovedLimitQty] = useState("");
  const [permitValidFrom, setPermitValidFrom] = useState("");
  const [permitValidUntil, setPermitValidUntil] = useState("");
  const [royaltyRatePerUnit, setRoyaltyRatePerUnit] = useState("0");
  const [royaltyUnitCode, setRoyaltyUnitCode] = useState("MT");
  const [selectedMaterialIds, setSelectedMaterialIds] = useState<string[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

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

  const createSource = useMutation({
    mutationFn: () =>
      apiFetch("/api/v1/crusher-master/sources", {
        method: "POST",
        body: JSON.stringify({
          crusherPlantId: crusherPlantId || plants[0]?.id || undefined,
          code,
          name,
          location: location || undefined,
          address: address || undefined,
          ownershipType,
          landownerName: landownerName || undefined,
          landownerContact: landownerContact || undefined,
          miningPermitNo: miningPermitNo || undefined,
          leaseAgreementRef: leaseAgreementRef || undefined,
          approvedLimitQty: approvedLimitQty || undefined,
          permitValidFrom: permitValidFrom || undefined,
          permitValidUntil: permitValidUntil || undefined,
          royaltyRatePerUnit,
          royaltyUnitCode: royaltyUnitCode || undefined,
          materialIds: selectedMaterialIds,
        }),
      }),
    onSuccess: () => {
      setErrorMsg(null);
      setCode("");
      setName("");
      setLocation("");
      setAddress("");
      setLandownerName("");
      setLandownerContact("");
      setMiningPermitNo("");
      setLeaseAgreementRef("");
      setApprovedLimitQty("");
      setSelectedMaterialIds([]);
      setShowAdd(false);
      queryClient.invalidateQueries({ queryKey: ["crusher-master"] });
    },
    onError: (err) =>
      setErrorMsg(err instanceof Error ? err.message : "Failed to save source"),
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

  const rawMaterials = materials.filter((m) => m.classification === "RAW_MATERIAL");

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
            <MapPin className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-base font-bold text-slate-900">
              Own Material Source Master ({sources.length})
            </h1>
            <p className="text-xs text-slate-500">
              Manage company-owned quarries, leased riverbeds, mining permits,
              approved extraction limits, and royalty rates.
            </p>
          </div>
        </div>

        {canManage && (
          <button
            type="button"
            onClick={() => setShowAdd((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-600"
          >
            <Plus className="h-4 w-4" />
            Add Material Source
          </button>
        )}
      </div>

      {showAdd && canManage && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createSource.mutate();
          }}
          className="rounded-2xl border border-teal-200 bg-white p-5 shadow-xs space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900">
              Register Own / Leased Material Source
            </h2>
            <button
              type="button"
              onClick={() => setShowAdd(false)}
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
              placeholder="Source Code (e.g. SRC-003) *"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
            <input
              type="text"
              required
              placeholder="Source Name *"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
            <select
              value={ownershipType}
              onChange={(e) => setOwnershipType(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
            >
              <option value="OWNED">Company Owned</option>
              <option value="LEASED">Leased Land</option>
              <option value="GOVT_PERMIT">Govt Permit Block</option>
            </select>
            <select
              value={crusherPlantId || plants[0]?.id || ""}
              onChange={(e) => setCrusherPlantId(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
            >
              {plants.map((pl) => (
                <option key={pl.id} value={pl.id}>
                  Plant: {pl.code} — {pl.name}
                </option>
              ))}
            </select>
            <input
              type="text"
              placeholder="Geographic Location"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
            <input
              type="text"
              placeholder="Landowner Name"
              value={landownerName}
              onChange={(e) => setLandownerName(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
            <input
              type="text"
              placeholder="Landowner Contact"
              value={landownerContact}
              onChange={(e) => setLandownerContact(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
            <input
              type="text"
              placeholder="Mining Permit #"
              value={miningPermitNo}
              onChange={(e) => setMiningPermitNo(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
            <input
              type="text"
              placeholder="Lease Agreement Ref"
              value={leaseAgreementRef}
              onChange={(e) => setLeaseAgreementRef(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
            <input
              type="number"
              step="0.01"
              placeholder="Approved Limit Qty (Optional)"
              value={approvedLimitQty}
              onChange={(e) => setApprovedLimitQty(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
            <input
              type="number"
              step="0.01"
              placeholder="Royalty Rate / Unit (₹)"
              value={royaltyRatePerUnit}
              onChange={(e) => setRoyaltyRatePerUnit(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
            <input
              type="text"
              placeholder="Royalty Unit (e.g. MT)"
              value={royaltyUnitCode}
              onChange={(e) => setRoyaltyUnitCode(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
            <div>
              <label className="mb-1 block text-[11px] text-slate-500">
                Permit Valid From
              </label>
              <input
                type="date"
                value={permitValidFrom}
                onChange={(e) => setPermitValidFrom(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] text-slate-500">
                Permit Valid Until
              </label>
              <input
                type="date"
                value={permitValidUntil}
                onChange={(e) => setPermitValidUntil(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <input
              type="text"
              placeholder="Full Address"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs sm:col-span-2"
            />
          </div>

          {rawMaterials.length > 0 && (
            <div>
              <p className="mb-2 text-xs font-semibold text-slate-700">
                Available Raw Materials at this Source
              </p>
              <div className="flex flex-wrap gap-2">
                {rawMaterials.map((m) => {
                  const checked = selectedMaterialIds.includes(m.id);
                  return (
                    <label
                      key={m.id}
                      className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs ${
                        checked
                          ? "border-teal-500 bg-teal-50 text-teal-800"
                          : "border-slate-200 bg-slate-50 text-slate-700"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setSelectedMaterialIds((prev) =>
                            prev.includes(m.id)
                              ? prev.filter((x) => x !== m.id)
                              : [...prev, m.id]
                          )
                        }
                      />
                      {m.code} — {m.name}
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={createSource.isPending}
              className="rounded-xl bg-teal-700 px-5 py-2 text-xs font-semibold text-white hover:bg-teal-600 disabled:opacity-50"
            >
              {createSource.isPending ? "Saving..." : "Save Material Source"}
            </button>
          </div>
        </form>
      )}

      {isLoading ? (
        <p className="text-xs text-slate-500">Loading material sources...</p>
      ) : sources.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-6 text-xs text-slate-500">
          No own material sources configured yet.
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
                    {s.code} · {s.ownershipType}
                  </span>
                  <h2 className="text-sm font-bold text-slate-900">{s.name}</h2>
                  <p className="text-xs text-slate-500">
                    {s.location || "No location"}
                    {s.crusherPlant ? ` · Plant: ${s.crusherPlant.code}` : ""}
                  </p>
                </div>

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
              </div>

              <div className="grid grid-cols-2 gap-2 rounded-xl bg-slate-50 p-3 text-xs">
                <div>
                  <p className="text-[10px] font-semibold uppercase text-slate-400">
                    Mining Permit
                  </p>
                  <p className="font-mono font-semibold text-slate-800">
                    {s.miningPermitNo || "Not set"}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] font-semibold uppercase text-slate-400">
                    Royalty Rate
                  </p>
                  <p className="font-mono font-semibold text-slate-800">
                    ₹{Number(s.royaltyRatePerUnit).toLocaleString("en-IN")} /{" "}
                    {s.royaltyUnitCode || "unit"}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] font-semibold uppercase text-slate-400">
                    Permit Validity
                  </p>
                  <p className="inline-flex items-center gap-1 text-slate-700">
                    <Calendar className="h-3 w-3 text-slate-400" />
                    {s.permitValidUntil
                      ? s.permitValidUntil.slice(0, 10)
                      : "No expiry"}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] font-semibold uppercase text-slate-400">
                    Extraction Limit
                  </p>
                  <p className="font-mono text-slate-700">
                    {Number(s.extractedToDate)} /{" "}
                    {s.approvedLimitQty ? Number(s.approvedLimitQty) : "Unlimited"}
                  </p>
                </div>
              </div>

              {s.landownerName && (
                <p className="text-xs text-slate-600">
                  Landowner: <strong>{s.landownerName}</strong>{" "}
                  {s.landownerContact ? `(${s.landownerContact})` : ""}
                </p>
              )}

              <div className="flex flex-wrap gap-1.5">
                {s.materials.map((item) => (
                  <span
                    key={item.material.id}
                    className="rounded-lg border border-teal-200 bg-teal-50 px-2 py-0.5 text-[11px] font-medium text-teal-800"
                  >
                    {item.material.code} — {item.material.name}
                  </span>
                ))}
              </div>
            </div>
          ))}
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
        />
      )}
    </CrusherShell>
  );
}
