"use client";

import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarClock, RefreshCw } from "lucide-react";
import {
  CrusherShell,
  hasCrusherPermission,
} from "@/components/crusher/CrusherShell";
import { apiFetch } from "@/lib/api";
import { invalidateCrusherGroups } from "@/lib/crusher-invalidate";

interface RenewalOverviewData {
  documents: Array<{
    id: string;
    categoryCode: string;
    title: string;
    registrationNumber: string | null;
    expiryDate: string | null;
    renewalCost: string;
    computedStatus: string;
  }>;
  vehicleDocs: Array<{
    id: string;
    docType: string;
    documentNumber: string;
    expiryDate: string | null;
    computedStatus: string;
    vehicle: { registrationNo: string; model: string };
  }>;
  renewals: Array<{
    id: string;
    newNumber: string;
    renewalDate: string;
    newExpiryDate: string | null;
    totalCost: string;
    document: { title: string; categoryCode: string };
  }>;
}

function RenewalsContent({ canCreate }: { canCreate: boolean }) {
  const qc = useQueryClient();
  const [renewDoc, setRenewDoc] = useState<
    RenewalOverviewData["documents"][number] | null
  >(null);
  const [form, setForm] = useState({
    newNumber: "",
    renewalDate: new Date().toISOString().slice(0, 10),
    newExpiryDate: "",
    govtFee: "0",
    serviceCharges: "0",
    receiptRef: "",
  });

  const q = useQuery({
    queryKey: ["crusher-compliance"],
    queryFn: () =>
      apiFetch<RenewalOverviewData>("/api/v1/crusher/admin/compliance"),
  });

  const renewMut = useMutation({
    mutationFn: () =>
      apiFetch(`/api/v1/crusher/admin/compliance/documents/${renewDoc?.id}/renew`, {
        method: "POST",
        body: JSON.stringify({
          ...form,
          newExpiryDate: form.newExpiryDate || undefined,
        }),
      }),
    onSuccess: () => {
      setRenewDoc(null);
      invalidateCrusherGroups(qc, ["compliance", "expenses", "dashboard"]);
    },
  });

  const docsWithExpiry = (q.data?.documents ?? []).filter((d) => d.expiryDate !== null);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Compliance & Licence Renewal Calendar
          </h1>
          <p className="text-sm text-slate-500">
            Unified renewal tracker across Mining Permits, PCB Consent, Trade/Labour Licences, and Vehicle Insurance/Fitness/PUC.
          </p>
        </div>
        <button
          onClick={() => q.refetch()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
        >
          <RefreshCw className="h-4 w-4" />
          Refresh
        </button>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
        <div className="border-b border-slate-200 px-4 py-3 flex items-center gap-2">
          <CalendarClock className="h-4 w-4 text-amber-600" />
          <h2 className="text-sm font-semibold text-slate-800">
            Firm & Plant Licences Due for Renewal
          </h2>
        </div>
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">Document</th>
              <th className="px-4 py-3">Reg #</th>
              <th className="px-4 py-3">Expiry Date</th>
              <th className="px-4 py-3">Status</th>
              {canCreate && <th className="px-4 py-3 text-right">Action</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {docsWithExpiry.map((d) => (
              <tr key={d.id}>
                <td className="px-4 py-3">
                  <div className="font-semibold text-slate-900">{d.title}</div>
                  <div className="text-xs text-slate-500">{d.categoryCode}</div>
                </td>
                <td className="px-4 py-3 font-mono text-xs">{d.registrationNumber || "—"}</td>
                <td className="px-4 py-3 font-mono text-xs">
                  {d.expiryDate?.slice(0, 10)}
                </td>
                <td className="px-4 py-3">
                  <span
                    className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${
                      d.computedStatus === "EXPIRED"
                        ? "bg-red-100 text-red-700"
                        : d.computedStatus === "EXPIRING_SOON"
                        ? "bg-amber-100 text-amber-800"
                        : "bg-emerald-100 text-emerald-700"
                    }`}
                  >
                    {d.computedStatus}
                  </span>
                </td>
                {canCreate && (
                  <td className="px-4 py-3 text-right">
                    <button
                      onClick={() => {
                        setRenewDoc(d);
                        setForm({
                          ...form,
                          newNumber: d.registrationNumber || "",
                          govtFee: d.renewalCost || "0",
                        });
                      }}
                      className="rounded bg-amber-600 px-3 py-1 text-xs font-medium text-white hover:bg-amber-700"
                    >
                      Renew Now
                    </button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Vehicle Docs Summary */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
        <div className="border-b border-slate-200 px-4 py-3">
          <h2 className="text-sm font-semibold text-slate-800">
            Fleet Vehicle Expiry Schedule (Manage Full History Under Vehicle Documents)
          </h2>
        </div>
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-500">
            <tr>
              <th className="px-4 py-2.5">Vehicle</th>
              <th className="px-4 py-2.5">Document Type</th>
              <th className="px-4 py-2.5">Number</th>
              <th className="px-4 py-2.5">Expiry</th>
              <th className="px-4 py-2.5">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {(q.data?.vehicleDocs ?? []).map((vd) => (
              <tr key={vd.id}>
                <td className="px-4 py-2.5 font-semibold">{vd.vehicle.registrationNo}</td>
                <td className="px-4 py-2.5 text-xs">{vd.docType}</td>
                <td className="px-4 py-2.5 font-mono text-xs">{vd.documentNumber}</td>
                <td className="px-4 py-2.5 font-mono text-xs">
                  {vd.expiryDate?.slice(0, 10) || "—"}
                </td>
                <td className="px-4 py-2.5">
                  <span
                    className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                      vd.computedStatus === "EXPIRED"
                        ? "bg-red-100 text-red-700"
                        : vd.computedStatus === "EXPIRING_SOON"
                        ? "bg-amber-100 text-amber-800"
                        : "bg-emerald-100 text-emerald-700"
                    }`}
                  >
                    {vd.computedStatus}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {renewDoc && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl space-y-4">
            <h3 className="text-lg font-bold text-slate-900">
              Renew Document: {renewDoc.title}
            </h3>
            <div className="space-y-3">
              <input
                type="text"
                placeholder="Renewed Licence / Permit #"
                value={form.newNumber}
                onChange={(e) => setForm({ ...form, newNumber: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] text-slate-500">Renewal Date</label>
                  <input
                    type="date"
                    value={form.renewalDate}
                    onChange={(e) => setForm({ ...form, renewalDate: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500">New Expiry Date</label>
                  <input
                    type="date"
                    value={form.newExpiryDate}
                    onChange={(e) =>
                      setForm({ ...form, newExpiryDate: e.target.value })
                    }
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <input
                  type="number"
                  placeholder="Govt Fee (₹)"
                  value={form.govtFee}
                  onChange={(e) => setForm({ ...form, govtFee: e.target.value })}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <input
                  type="number"
                  placeholder="Service Charges (₹)"
                  value={form.serviceCharges}
                  onChange={(e) => setForm({ ...form, serviceCharges: e.target.value })}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setRenewDoc(null)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm"
              >
                Cancel
              </button>
              <button
                disabled={renewMut.isPending}
                onClick={() => renewMut.mutate()}
                className="rounded-lg bg-amber-600 px-4 py-2 text-sm font-medium text-white hover:bg-amber-700"
              >
                Save Renewal & Post Expense
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function CrusherRenewalsPage() {
  return (
    <CrusherShell title="Compliance Renewal Calendar">
      {(user) => (
        <RenewalsContent
          canCreate={hasCrusherPermission(user.permissions, "compliance", "create")}
        />
      )}
    </CrusherShell>
  );
}
