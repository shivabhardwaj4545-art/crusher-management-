"use client";

import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FileCheck2, Plus, RefreshCw } from "lucide-react";
import {
  CrusherShell,
  hasCrusherPermission,
} from "@/components/crusher/CrusherShell";
import { apiFetch } from "@/lib/api";

interface FleetOverview {
  vehicles: Array<{ id: string; registrationNo: string; model: string }>;
  documents: Array<{
    id: string;
    docType: string;
    documentNumber: string;
    issuingAuthority: string | null;
    expiryDate: string | null;
    renewalCost: string;
    computedStatus: string;
    vehicle: { id: string; registrationNo: string; model: string };
  }>;
}

function VehicleDocumentsContent({ canManage }: { canManage: boolean }) {
  const queryClient = useQueryClient();
  const [showAdd, setShowAdd] = useState(false);
  const [vehicleId, setVehicleId] = useState("");
  const [docType, setDocType] = useState("INSURANCE");
  const [docNo, setDocNo] = useState("");
  const [authority, setAuthority] = useState("");
  const [expiryDate, setExpiryDate] = useState("");

  const [renewDocId, setRenewDocId] = useState<string | null>(null);
  const [renewNo, setRenewNo] = useState("");
  const [renewExpiry, setRenewExpiry] = useState("");
  const [renewCost, setRenewCost] = useState("0");

  const { data } = useQuery<FleetOverview>({
    queryKey: ["crusher-fleet", "overview"],
    queryFn: () => apiFetch<FleetOverview>("/api/v1/crusher-fleet/overview"),
  });

  const addDoc = useMutation({
    mutationFn: () =>
      apiFetch("/api/v1/crusher-fleet/documents", {
        method: "POST",
        body: JSON.stringify({
          vehicleId: vehicleId || data?.vehicles[0]?.id,
          docType,
          documentNumber: docNo,
          issuingAuthority: authority || undefined,
          expiryDate: expiryDate || undefined,
        }),
      }),
    onSuccess: () => {
      setDocNo("");
      setAuthority("");
      setShowAdd(false);
      queryClient.invalidateQueries({ queryKey: ["crusher-fleet"] });
    },
  });

  const renewDoc = useMutation({
    mutationFn: () => {
      if (!renewDocId) throw new Error("No document selected");
      return apiFetch(`/api/v1/crusher-fleet/documents/${renewDocId}/renew`, {
        method: "POST",
        body: JSON.stringify({
          documentNumber: renewNo,
          renewalDate: new Date().toISOString().slice(0, 10),
          expiryDate: renewExpiry || undefined,
          renewalCost: renewCost,
        }),
      });
    },
    onSuccess: () => {
      setRenewDocId(null);
      setRenewNo("");
      setRenewCost("0");
      queryClient.invalidateQueries({ queryKey: ["crusher-fleet"] });
    },
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-50 text-amber-700">
            <FileCheck2 className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-base font-bold text-slate-900">
              Vehicle Documents &amp; Expiry Tracking ({data?.documents.length ?? 0})
            </h1>
            <p className="text-xs text-slate-500">
              Insurance, Fitness, PUC, Road Tax, RC, and Permit validity tracking
              with renewal fee integration.
            </p>
          </div>
        </div>

        {canManage && (
          <button
            type="button"
            onClick={() => setShowAdd((v) => !v)}
            className="inline-flex items-center gap-1 rounded-xl bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-600"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Vehicle Document
          </button>
        )}
      </div>

      {showAdd && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            addDoc.mutate();
          }}
          className="grid gap-3 rounded-2xl border border-teal-200 bg-white p-4 sm:grid-cols-5"
        >
          <select
            value={vehicleId || data?.vehicles[0]?.id || ""}
            onChange={(e) => setVehicleId(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
          >
            {(data?.vehicles ?? []).map((v) => (
              <option key={v.id} value={v.id}>
                {v.registrationNo}
              </option>
            ))}
          </select>
          <select
            value={docType}
            onChange={(e) => setDocType(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
          >
            <option value="INSURANCE">Insurance Policy</option>
            <option value="FITNESS">Fitness Certificate</option>
            <option value="PUC">Pollution (PUC)</option>
            <option value="ROAD_TAX">Road Tax</option>
            <option value="RC">Registration (RC)</option>
            <option value="PERMIT">Vehicle Permit</option>
          </select>
          <input
            type="text"
            required
            placeholder="Document / Policy #"
            value={docNo}
            onChange={(e) => setDocNo(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
          />
          <input
            type="date"
            value={expiryDate}
            onChange={(e) => setExpiryDate(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
          />
          <button
            type="submit"
            className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white"
          >
            Save Document
          </button>
        </form>
      )}

      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="divide-y divide-slate-100 text-xs">
          {(data?.documents ?? []).map((d) => (
            <div key={d.id} className="py-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-semibold text-slate-900">
                    {d.vehicle.registrationNo} · {d.docType} ({d.documentNumber})
                  </p>
                  <p className="text-slate-500">
                    Expiry: {d.expiryDate ? d.expiryDate.slice(0, 10) : "No expiry"}
                    {d.issuingAuthority ? ` · ${d.issuingAuthority}` : ""}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                      d.computedStatus === "EXPIRED"
                        ? "bg-rose-50 text-rose-700"
                        : d.computedStatus === "EXPIRING_SOON"
                          ? "bg-amber-50 text-amber-800"
                          : "bg-emerald-50 text-emerald-700"
                    }`}
                  >
                    {d.computedStatus}
                  </span>
                  {canManage && (
                    <button
                      type="button"
                      onClick={() => {
                        setRenewDocId(renewDocId === d.id ? null : d.id);
                        setRenewNo(d.documentNumber);
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <RefreshCw className="h-3 w-3" />
                      Renew
                    </button>
                  )}
                </div>
              </div>

              {renewDocId === d.id && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    renewDoc.mutate();
                  }}
                  className="grid gap-2 rounded-xl bg-slate-50 p-3 sm:grid-cols-4"
                >
                  <input
                    type="text"
                    required
                    placeholder="New Document #"
                    value={renewNo}
                    onChange={(e) => setRenewNo(e.target.value)}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                  />
                  <input
                    type="date"
                    required
                    value={renewExpiry}
                    onChange={(e) => setRenewExpiry(e.target.value)}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                  />
                  <input
                    type="number"
                    step="0.01"
                    required
                    placeholder="Renewal Fee (₹)"
                    value={renewCost}
                    onChange={(e) => setRenewCost(e.target.value)}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                  />
                  <button
                    type="submit"
                    className="rounded-lg bg-teal-700 px-3 py-1.5 font-semibold text-white"
                  >
                    Confirm Renewal
                  </button>
                </form>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export default function CrusherVehicleDocumentsPage() {
  return (
    <CrusherShell title="Vehicle Documents">
      {(user) => (
        <VehicleDocumentsContent
          canManage={hasCrusherPermission(user.permissions, "fleet", "manage")}
        />
      )}
    </CrusherShell>
  );
}
