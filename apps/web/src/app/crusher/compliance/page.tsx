"use client";

import React, { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Building2, FilePlus, RefreshCw, Save, ShieldCheck } from "lucide-react";
import {
  CrusherShell,
  hasCrusherPermission,
} from "@/components/crusher/CrusherShell";
import { apiFetch } from "@/lib/api";

interface FirmComplianceData {
  firmProfile: {
    firmName: string;
    legalEntityName: string | null;
    registrationNumber: string | null;
    address: string;
    contactPhones: string;
    email: string | null;
    ownerName: string | null;
    gstin: string | null;
    pan: string | null;
    bankName: string | null;
    bankAccountNo: string | null;
    bankIfsc: string | null;
    signatoryName: string | null;
  } | null;
  builtinCategories: Array<{
    code: string;
    name: string;
    requiresExpiry: boolean;
  }>;
  summary: {
    totalDocuments: number;
    validOrPermanent: number;
    expiringSoon: number;
    expired: number;
    underRenewal: number;
    upcomingRenewalCostRs: string;
  };
  documents: Array<{
    id: string;
    categoryCode: string;
    title: string;
    registrationNumber: string | null;
    issuingAuthority: string | null;
    associatedAssetType: string;
    associatedAssetRef: string | null;
    expiryDate: string | null;
    renewalCost: string;
    computedStatus: string;
  }>;
  royaltyTransits: Array<{
    id: string;
    challanNumber: string;
    transitDocNo: string | null;
    materialName: string;
    quantity: string;
    unitCode: string;
    royaltyAmount: string;
    issueDate: string;
  }>;
}

function ComplianceContent({
  canCreate,
  canManage,
}: {
  canCreate: boolean;
  canManage: boolean;
}) {
  const qc = useQueryClient();
  const [modal, setModal] = useState<null | "doc" | "royalty">(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [firmSavedMsg, setFirmSavedMsg] = useState(false);

  const [firmForm, setFirmForm] = useState({
    firmName: "JADUMONI STONE CRUSHER",
    address: "DIPA, DIST.- LOWER SIANG (A.P.)",
    contactPhones: "Mob.- 7002435921, 8822885116",
    gstin: "",
    pan: "",
    registrationNumber: "",
    bankName: "",
    bankAccountNo: "",
    bankIfsc: "",
    signatoryName: "Authorized Signatory",
  });

  const [docForm, setDocForm] = useState({
    categoryCode: "PCB_NOC",
    title: "",
    registrationNumber: "",
    issuingAuthority: "",
    associatedAssetType: "PLANT",
    associatedAssetRef: "",
    issueDate: "",
    expiryDate: "",
    renewalCost: "0",
    responsibleEmployee: "",
  });

  const [royForm, setRoyForm] = useState({
    challanNumber: "",
    transitDocNo: "",
    sourceName: "",
    materialName: "Raw Stone / Boulders",
    quantity: "",
    unitCode: "MT",
    royaltyAmount: "",
    issueDate: new Date().toISOString().slice(0, 10),
  });

  const compQ = useQuery({
    queryKey: ["crusher-compliance"],
    queryFn: () =>
      apiFetch<FirmComplianceData>("/api/v1/crusher/admin/compliance"),
  });

  useEffect(() => {
    if (compQ.data?.firmProfile) {
      const f = compQ.data.firmProfile;
      setFirmForm({
        firmName: f.firmName,
        address: f.address,
        contactPhones: f.contactPhones,
        gstin: f.gstin || "",
        pan: f.pan || "",
        registrationNumber: f.registrationNumber || "",
        bankName: f.bankName || "",
        bankAccountNo: f.bankAccountNo || "",
        bankIfsc: f.bankIfsc || "",
        signatoryName: f.signatoryName || "",
      });
    }
  }, [compQ.data?.firmProfile]);

  const saveFirmMut = useMutation({
    mutationFn: () =>
      apiFetch("/api/v1/crusher/admin/firm-profile", {
        method: "PUT",
        body: JSON.stringify(firmForm),
      }),
    onSuccess: () => {
      setFirmSavedMsg(true);
      setTimeout(() => setFirmSavedMsg(false), 3000);
      qc.invalidateQueries({ queryKey: ["crusher-compliance"] });
    },
    onError: (e: Error) => setErrorMsg(e.message),
  });

  const addDocMut = useMutation({
    mutationFn: () =>
      apiFetch("/api/v1/crusher/admin/compliance/documents", {
        method: "POST",
        body: JSON.stringify({
          ...docForm,
          issueDate: docForm.issueDate || undefined,
          expiryDate: docForm.expiryDate || undefined,
          renewalCost: docForm.renewalCost || undefined,
        }),
      }),
    onSuccess: () => {
      setModal(null);
      setErrorMsg(null);
      qc.invalidateQueries({ queryKey: ["crusher-compliance"] });
    },
    onError: (e: Error) => setErrorMsg(e.message),
  });

  const addRoyMut = useMutation({
    mutationFn: () =>
      apiFetch("/api/v1/crusher/admin/compliance/royalty-transits", {
        method: "POST",
        body: JSON.stringify({
          ...royForm,
          transitDocNo: royForm.transitDocNo || undefined,
          sourceName: royForm.sourceName || undefined,
          royaltyAmount: royForm.royaltyAmount || undefined,
        }),
      }),
    onSuccess: () => {
      setModal(null);
      setErrorMsg(null);
      qc.invalidateQueries({ queryKey: ["crusher-compliance"] });
    },
    onError: (e: Error) => setErrorMsg(e.message),
  });

  const s = compQ.data?.summary;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Firm Profile & Statutory Compliance
          </h1>
          <p className="text-sm text-slate-500">
            Firm details used on dispatch slips & tax invoices, plus all 13 statutory licence/permit categories and royalty transit records. Permanent registrations do not require expiry dates.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canCreate && (
            <>
              <button
                onClick={() => setModal("royalty")}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Royalty / T.P. Challan
              </button>
              <button
                onClick={() => setModal("doc")}
                className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-amber-700"
              >
                <FilePlus className="h-4 w-4" />
                Register Licence / Doc
              </button>
            </>
          )}
          <button
            onClick={() => compQ.refetch()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className="h-4 w-4" />
            Refresh
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {errorMsg}
        </div>
      )}

      {/* KPIs */}
      <div className="grid grid-cols-2 gap-4 md:grid-cols-5">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Registered Docs</p>
          <p className="mt-1 text-2xl font-bold text-slate-900">{s?.totalDocuments ?? 0}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Valid / Permanent</p>
          <p className="mt-1 text-2xl font-bold text-emerald-700">
            {s?.validOrPermanent ?? 0}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Expiring (30d)</p>
          <p className="mt-1 text-2xl font-bold text-amber-700">{s?.expiringSoon ?? 0}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Expired</p>
          <p className="mt-1 text-2xl font-bold text-red-700">{s?.expired ?? 0}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Upcoming Renewal Budget</p>
          <p className="mt-1 text-2xl font-bold text-slate-900">
            ₹{Number(s?.upcomingRenewalCostRs ?? 0).toLocaleString("en-IN")}
          </p>
        </div>
      </div>

      {/* Firm Profile Form */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <Building2 className="h-5 w-5 text-amber-600" />
            <h2 className="text-base font-semibold text-slate-900">
              Firm Profile (Printed on Dispatch Bill Slips & Invoices)
            </h2>
          </div>
          {firmSavedMsg && (
            <span className="text-xs font-medium text-emerald-700">Firm Profile Saved</span>
          )}
        </div>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <div>
            <label className="block text-xs font-medium text-slate-600">Firm Name</label>
            <input
              type="text"
              value={firmForm.firmName}
              onChange={(e) => setFirmForm({ ...firmForm, firmName: e.target.value })}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600">Plant / Office Address</label>
            <input
              type="text"
              value={firmForm.address}
              onChange={(e) => setFirmForm({ ...firmForm, address: e.target.value })}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600">Phone Numbers</label>
            <input
              type="text"
              value={firmForm.contactPhones}
              onChange={(e) =>
                setFirmForm({ ...firmForm, contactPhones: e.target.value })
              }
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <input
            type="text"
            placeholder="GSTIN (if applicable)"
            value={firmForm.gstin}
            onChange={(e) => setFirmForm({ ...firmForm, gstin: e.target.value })}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <input
            type="text"
            placeholder="PAN"
            value={firmForm.pan}
            onChange={(e) => setFirmForm({ ...firmForm, pan: e.target.value })}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <input
            type="text"
            placeholder="Authorized Signatory"
            value={firmForm.signatoryName}
            onChange={(e) =>
              setFirmForm({ ...firmForm, signatoryName: e.target.value })
            }
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>
        {canManage && (
          <div className="flex justify-end">
            <button
              disabled={saveFirmMut.isPending}
              onClick={() => saveFirmMut.mutate()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
            >
              <Save className="h-4 w-4" />
              Save Firm Profile
            </button>
          </div>
        )}
      </div>

      {/* Compliance Document Register */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
        <div className="border-b border-slate-200 px-4 py-3 flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-emerald-600" />
          <h2 className="text-sm font-semibold text-slate-800">
            Compliance Documents & Permits (13 Built-in Categories)
          </h2>
        </div>
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">Document Title / Category</th>
              <th className="px-4 py-3">Licence / Reg #</th>
              <th className="px-4 py-3">Authority / Asset</th>
              <th className="px-4 py-3">Expiry Date</th>
              <th className="px-4 py-3 text-right">Renewal Fee Est.</th>
              <th className="px-4 py-3">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {(compQ.data?.documents ?? []).map((d) => (
              <tr key={d.id} className="hover:bg-slate-50">
                <td className="px-4 py-3">
                  <div className="font-semibold text-slate-900">{d.title}</div>
                  <div className="text-xs text-slate-500">{d.categoryCode}</div>
                </td>
                <td className="px-4 py-3 font-mono text-xs">{d.registrationNumber || "—"}</td>
                <td className="px-4 py-3 text-xs text-slate-600">
                  {d.issuingAuthority || "—"} · {d.associatedAssetType}{" "}
                  {d.associatedAssetRef ? `(${d.associatedAssetRef})` : ""}
                </td>
                <td className="px-4 py-3 text-xs font-mono">
                  {d.expiryDate ? d.expiryDate.slice(0, 10) : "Permanent / No Expiry"}
                </td>
                <td className="px-4 py-3 text-right font-mono">
                  ₹{Number(d.renewalCost).toLocaleString("en-IN")}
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
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Modals */}
      {modal === "doc" && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl space-y-4">
            <h3 className="text-lg font-bold text-slate-900">Register Compliance Document</h3>
            <div className="grid grid-cols-2 gap-3">
              <select
                value={docForm.categoryCode}
                onChange={(e) => setDocForm({ ...docForm, categoryCode: e.target.value })}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                {(compQ.data?.builtinCategories ?? []).map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.name}
                  </option>
                ))}
              </select>
              <input
                type="text"
                placeholder="Document Title"
                value={docForm.title}
                onChange={(e) => setDocForm({ ...docForm, title: e.target.value })}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <input
                type="text"
                placeholder="Licence / Reg #"
                value={docForm.registrationNumber}
                onChange={(e) =>
                  setDocForm({ ...docForm, registrationNumber: e.target.value })
                }
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <input
                type="text"
                placeholder="Issuing Authority"
                value={docForm.issuingAuthority}
                onChange={(e) =>
                  setDocForm({ ...docForm, issuingAuthority: e.target.value })
                }
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <div>
                <label className="block text-[11px] text-slate-500">Issue Date</label>
                <input
                  type="date"
                  value={docForm.issueDate}
                  onChange={(e) => setDocForm({ ...docForm, issueDate: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-500">
                  Expiry Date (leave blank if permanent)
                </label>
                <input
                  type="date"
                  value={docForm.expiryDate}
                  onChange={(e) => setDocForm({ ...docForm, expiryDate: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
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
                disabled={addDocMut.isPending}
                onClick={() => addDocMut.mutate()}
                className="rounded-lg bg-amber-600 px-4 py-2 text-sm font-medium text-white hover:bg-amber-700"
              >
                Save Document
              </button>
            </div>
          </div>
        </div>
      )}

      {modal === "royalty" && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl space-y-4">
            <h3 className="text-lg font-bold text-slate-900">Record Royalty & T.P. Challan</h3>
            <div className="space-y-3">
              <input
                type="text"
                placeholder="Royalty Challan Number"
                value={royForm.challanNumber}
                onChange={(e) =>
                  setRoyForm({ ...royForm, challanNumber: e.target.value })
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <input
                type="text"
                placeholder="Transit Pass (T.P. No.)"
                value={royForm.transitDocNo}
                onChange={(e) => setRoyForm({ ...royForm, transitDocNo: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <div className="grid grid-cols-2 gap-3">
                <input
                  type="number"
                  placeholder="Quantity"
                  value={royForm.quantity}
                  onChange={(e) => setRoyForm({ ...royForm, quantity: e.target.value })}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <input
                  type="number"
                  placeholder="Royalty Amount (₹)"
                  value={royForm.royaltyAmount}
                  onChange={(e) =>
                    setRoyForm({ ...royForm, royaltyAmount: e.target.value })
                  }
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
                disabled={addRoyMut.isPending}
                onClick={() => addRoyMut.mutate()}
                className="rounded-lg bg-amber-600 px-4 py-2 text-sm font-medium text-white hover:bg-amber-700"
              >
                Save Royalty Record
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function CrusherCompliancePage() {
  return (
    <CrusherShell title="Firm Profile & Compliance">
      {(user) => (
        <ComplianceContent
          canCreate={hasCrusherPermission(user.permissions, "compliance", "create")}
          canManage={hasCrusherPermission(user.permissions, "compliance", "manage")}
        />
      )}
    </CrusherShell>
  );
}
