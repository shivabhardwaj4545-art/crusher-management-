"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Download,
  ExternalLink,
  FileCheck2,
  Paperclip,
  Plus,
  RefreshCw,
  Truck,
  Upload,
} from "lucide-react";
import {
  CrusherShell,
  hasCrusherPermission,
} from "@/components/crusher/CrusherShell";
import { API_BASE_URL, apiFetch, refreshSessionOnce } from "@/lib/api";

interface VehicleDocRow {
  id: string;
  docType: string;
  documentNumber: string;
  issuingAuthority: string | null;
  expiryDate: string | null;
  renewalCost: string;
  fileName: string | null;
  fileMimeType: string | null;
  fileSizeBytes: number | null;
  hasFile: boolean;
  computedStatus: string;
  vehicle: { id: string; registrationNo: string; model: string };
}

interface FleetOverview {
  vehicles: Array<{
    id: string;
    registrationNo: string;
    vehicleCategory?: string;
    model: string;
  }>;
  documents: VehicleDocRow[];
}

interface SelectedFileState {
  fileName: string;
  fileMimeType: string;
  fileSizeBytes: number;
  fileDataBase64: string;
}

const MAX_FILE_BYTES = 5 * 1024 * 1024;
const ALLOWED_MIMES = new Set([
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
]);

function readFileAsUploadPayload(file: File): Promise<SelectedFileState> {
  return new Promise((resolve, reject) => {
    if (!ALLOWED_MIMES.has(file.type)) {
      reject(new Error("Please upload a PDF, JPG, PNG, or WEBP file."));
      return;
    }
    if (file.size <= 0 || file.size > MAX_FILE_BYTES) {
      reject(new Error("File must be smaller than 5 MB."));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      const idx = result.indexOf(",");
      if (idx < 0) {
        reject(new Error("Failed to read file contents."));
        return;
      }
      resolve({
        fileName: file.name,
        fileMimeType: file.type,
        fileSizeBytes: file.size,
        fileDataBase64: result.slice(idx + 1),
      });
    };
    reader.onerror = () => reject(new Error("Failed to read selected file."));
    reader.readAsDataURL(file);
  });
}

function formatFileSize(bytes: number | null | undefined): string {
  if (!bytes || bytes <= 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

async function openOrDownloadVehicleDocFile(
  docId: string,
  fileName: string,
  download: boolean
) {
  const url = `${API_BASE_URL}/api/v1/crusher-fleet/documents/${docId}/file${
    download ? "?download=1" : ""
  }`;
  let res = await fetch(url, { credentials: "include" });
  if (res.status === 401 && (await refreshSessionOnce())) {
    res = await fetch(url, { credentials: "include" });
  }
  if (!res.ok) {
    throw new Error(`Could not load document file (${res.status})`);
  }
  const blob = await res.blob();
  const objUrl = URL.createObjectURL(blob);
  if (download) {
    const a = document.createElement("a");
    a.href = objUrl;
    a.download = fileName || "vehicle-document";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(objUrl), 5000);
  } else {
    window.open(objUrl, "_blank", "noopener,noreferrer");
    setTimeout(() => URL.revokeObjectURL(objUrl), 60_000);
  }
}

function VehicleDocumentsContent({ canManage }: { canManage: boolean }) {
  const queryClient = useQueryClient();
  const [viewMode, setViewMode] = useState<"grouped" | "list">("grouped");
  const [showAdd, setShowAdd] = useState(false);
  const [filterVehicleId, setFilterVehicleId] = useState("");
  const [vehicleId, setVehicleId] = useState("");
  const [docType, setDocType] = useState("INSURANCE");
  const [docNo, setDocNo] = useState("");
  const [authority, setAuthority] = useState("");
  const [expiryDate, setExpiryDate] = useState("");
  const [selectedFile, setSelectedFile] = useState<SelectedFileState | null>(
    null
  );

  const [renewDocId, setRenewDocId] = useState<string | null>(null);
  const [renewNo, setRenewNo] = useState("");
  const [renewExpiry, setRenewExpiry] = useState("");
  const [renewCost, setRenewCost] = useState("0");
  const [renewFile, setRenewFile] = useState<SelectedFileState | null>(null);

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const vid = params.get("vehicleId");
    if (vid) {
      setVehicleId(vid);
      setFilterVehicleId(vid);
      setShowAdd(true);
    }
  }, []);

  const { data } = useQuery<FleetOverview>({
    queryKey: ["crusher-fleet", "overview"],
    queryFn: () => apiFetch<FleetOverview>("/api/v1/crusher-fleet/overview"),
  });

  const filteredDocs = useMemo(() => {
    const list = data?.documents ?? [];
    if (!filterVehicleId) return list;
    return list.filter((d) => d.vehicle.id === filterVehicleId);
  }, [data?.documents, filterVehicleId]);

  const vehicleGroups = useMemo(() => {
    const vehicles = (data?.vehicles ?? []).filter(
      (v) => !filterVehicleId || v.id === filterVehicleId
    );
    const docsByVeh = new Map<string, VehicleDocRow[]>();
    for (const d of filteredDocs) {
      const list = docsByVeh.get(d.vehicle.id) ?? [];
      list.push(d);
      docsByVeh.set(d.vehicle.id, list);
    }
    return vehicles.map((v) => ({
      vehicle: v,
      docs: docsByVeh.get(v.id) ?? [],
    }));
  }, [data?.vehicles, filteredDocs, filterVehicleId]);

  const addDoc = useMutation({
    mutationFn: () => {
      const targetVehId = vehicleId || data?.vehicles[0]?.id;
      if (!targetVehId) throw new Error("Please add/select a vehicle first.");
      return apiFetch("/api/v1/crusher-fleet/documents", {
        method: "POST",
        body: JSON.stringify({
          vehicleId: targetVehId,
          docType,
          documentNumber: docNo,
          issuingAuthority: authority || undefined,
          expiryDate: expiryDate || undefined,
          ...(selectedFile
            ? {
                fileName: selectedFile.fileName,
                fileMimeType: selectedFile.fileMimeType,
                fileDataBase64: selectedFile.fileDataBase64,
              }
            : {}),
        }),
      });
    },
    onSuccess: () => {
      setErrorMsg(null);
      setSuccessMsg(
        selectedFile
          ? `Document & file "${selectedFile.fileName}" uploaded and saved.`
          : "Vehicle document saved."
      );
      setDocNo("");
      setAuthority("");
      setExpiryDate("");
      setSelectedFile(null);
      setShowAdd(false);
      queryClient.invalidateQueries({ queryKey: ["crusher-fleet"] });
    },
    onError: (e) => {
      setSuccessMsg(null);
      setErrorMsg(e instanceof Error ? e.message : "Failed to save document");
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
          ...(renewFile
            ? {
                fileName: renewFile.fileName,
                fileMimeType: renewFile.fileMimeType,
                fileDataBase64: renewFile.fileDataBase64,
              }
            : {}),
        }),
      });
    },
    onSuccess: () => {
      setErrorMsg(null);
      setSuccessMsg("Document renewed successfully.");
      setRenewDocId(null);
      setRenewNo("");
      setRenewExpiry("");
      setRenewCost("0");
      setRenewFile(null);
      queryClient.invalidateQueries({ queryKey: ["crusher-fleet"] });
    },
    onError: (e) => {
      setSuccessMsg(null);
      setErrorMsg(e instanceof Error ? e.message : "Failed to renew document");
    },
  });

  const attachFileMut = useMutation({
    mutationFn: async ({ docId, file }: { docId: string; file: File }) => {
      const payload = await readFileAsUploadPayload(file);
      return apiFetch(`/api/v1/crusher-fleet/documents/${docId}/file`, {
        method: "POST",
        body: JSON.stringify({
          fileName: payload.fileName,
          fileMimeType: payload.fileMimeType,
          fileDataBase64: payload.fileDataBase64,
        }),
      });
    },
    onSuccess: (_res, vars) => {
      setErrorMsg(null);
      setSuccessMsg(`Uploaded "${vars.file.name}" cleanly.`);
      queryClient.invalidateQueries({ queryKey: ["crusher-fleet"] });
    },
    onError: (e) => {
      setSuccessMsg(null);
      setErrorMsg(e instanceof Error ? e.message : "File upload failed");
    },
  });

  const renderDocRow = (d: VehicleDocRow, showVehicleBadge: boolean) => (
    <div key={d.id} className="space-y-2 py-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="font-bold text-slate-900">
            {showVehicleBadge && (
              <>
                <span className="font-mono text-[#094B66]">
                  {d.vehicle.registrationNo}
                </span>{" "}
                ·{" "}
              </>
            )}
            {d.docType} ({d.documentNumber})
          </p>
          <p className="text-slate-500">
            Expiry: {d.expiryDate ? d.expiryDate.slice(0, 10) : "No expiry"}
            {d.issuingAuthority ? ` · ${d.issuingAuthority}` : ""}
            {d.hasFile && d.fileName ? (
              <span className="ml-2 inline-flex items-center gap-1 font-medium text-emerald-700">
                <Paperclip className="h-3 w-3" />
                {d.fileName} ({formatFileSize(d.fileSizeBytes)})
              </span>
            ) : (
              <span className="ml-2 text-slate-400">No file attached</span>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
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

          {d.hasFile && (
            <>
              <button
                type="button"
                onClick={() =>
                  openOrDownloadVehicleDocFile(
                    d.id,
                    d.fileName || "document",
                    false
                  ).catch((err) =>
                    setErrorMsg(err instanceof Error ? err.message : "Open failed")
                  )
                }
                className="inline-flex items-center gap-1 rounded-lg border border-[#0F7097]/40 bg-sky-50 px-2.5 py-1 font-semibold text-[#094B66] hover:bg-sky-100"
              >
                <ExternalLink className="h-3 w-3" />
                View
              </button>
              <button
                type="button"
                onClick={() =>
                  openOrDownloadVehicleDocFile(
                    d.id,
                    d.fileName || "document",
                    true
                  ).catch((err) =>
                    setErrorMsg(
                      err instanceof Error ? err.message : "Download failed"
                    )
                  )
                }
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-50"
              >
                <Download className="h-3 w-3" />
                Download
              </button>
            </>
          )}

          {canManage && (
            <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-50">
              <Upload className="h-3 w-3 text-[#F58E26]" />
              <span>{d.hasFile ? "Replace File" : "Attach File"}</span>
              <input
                type="file"
                accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp"
                className="sr-only"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) attachFileMut.mutate({ docId: d.id, file });
                  e.target.value = "";
                }}
              />
            </label>
          )}

          {canManage && (
            <button
              type="button"
              onClick={() => {
                setRenewDocId(renewDocId === d.id ? null : d.id);
                setRenewNo(d.documentNumber);
                setRenewFile(null);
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
          className="grid gap-2 rounded-xl bg-slate-50 p-3 sm:grid-cols-5"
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
          <label className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-dashed border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-700">
            <Upload className="h-3.5 w-3.5 text-[#F58E26]" />
            <span className="truncate">
              {renewFile ? renewFile.fileName : "Upload scan (opt)"}
            </span>
            <input
              type="file"
              accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp"
              className="sr-only"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (!f) {
                  setRenewFile(null);
                  return;
                }
                try {
                  setRenewFile(await readFileAsUploadPayload(f));
                } catch (err) {
                  setErrorMsg(
                    err instanceof Error ? err.message : "Invalid file"
                  );
                }
              }}
            />
          </label>
          <button
            type="submit"
            disabled={renewDoc.isPending}
            className="rounded-lg bg-teal-700 px-3 py-1.5 font-semibold text-white disabled:opacity-50"
          >
            {renewDoc.isPending ? "Saving..." : "Confirm Renewal"}
          </button>
        </form>
      )}
    </div>
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#091D2E] text-[#F58E26]">
            <FileCheck2 className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-base font-bold text-slate-900">
              Vehicle-wise Documents &amp; Scans ({filteredDocs.length})
            </h1>
            <p className="text-xs text-slate-500">
              See all RC, Insurance, Fitness, PUC, Road Tax &amp; Permit PDFs or
              photos organized by vehicle.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-0.5 text-xs font-semibold">
            <button
              type="button"
              onClick={() => setViewMode("grouped")}
              className={`rounded-lg px-3 py-1.5 ${
                viewMode === "grouped"
                  ? "bg-[#091D2E] text-white"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Vehicle-wise
            </button>
            <button
              type="button"
              onClick={() => setViewMode("list")}
              className={`rounded-lg px-3 py-1.5 ${
                viewMode === "list"
                  ? "bg-[#091D2E] text-white"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              All Docs List
            </button>
          </div>

          <select
            value={filterVehicleId}
            onChange={(e) => setFilterVehicleId(e.target.value)}
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium"
          >
            <option value="">All Vehicles ({data?.vehicles.length ?? 0})</option>
            {(data?.vehicles ?? []).map((v) => (
              <option key={v.id} value={v.id}>
                {v.registrationNo} ({v.model})
              </option>
            ))}
          </select>

          {canManage && (
            <button
              type="button"
              onClick={() => setShowAdd((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#F58E26] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#e07d1b]"
            >
              <Plus className="h-3.5 w-3.5" />
              Upload / Add Document
            </button>
          )}
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700">
          {errorMsg}
        </div>
      )}
      {successMsg && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-800">
          {successMsg}
        </div>
      )}

      {showAdd && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            addDoc.mutate();
          }}
          className="space-y-3 rounded-2xl border-2 border-[#0F7097]/30 bg-white p-5 shadow-xs"
        >
          <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
            <h2 className="text-sm font-bold text-slate-900">
              Upload New Vehicle Document
            </h2>
            <span className="text-[11px] text-slate-500">
              PDF, JPG, PNG or WEBP (max 5 MB)
            </span>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                Vehicle *
              </label>
              <select
                value={vehicleId || data?.vehicles[0]?.id || ""}
                onChange={(e) => setVehicleId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold"
              >
                {(data?.vehicles ?? []).map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.registrationNo} ({v.model})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                Document Type *
              </label>
              <select
                value={docType}
                onChange={(e) => setDocType(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold"
              >
                <option value="INSURANCE">Insurance Policy</option>
                <option value="FITNESS">Fitness Certificate</option>
                <option value="PUC">Pollution (PUC)</option>
                <option value="ROAD_TAX">Road Tax</option>
                <option value="RC">Registration (RC)</option>
                <option value="PERMIT">Vehicle Permit</option>
                <option value="OTHER">Other Document</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                Policy / Document # *
              </label>
              <input
                type="text"
                required
                placeholder="e.g. INS-998811"
                value={docNo}
                onChange={(e) => setDocNo(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                Issuing Authority
              </label>
              <input
                type="text"
                placeholder="e.g. New India / DTO"
                value={authority}
                onChange={(e) => setAuthority(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                Expiry Date
              </label>
              <input
                type="date"
                value={expiryDate}
                onChange={(e) => setExpiryDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-3">
            <label className="flex cursor-pointer items-center gap-2.5 text-xs font-semibold text-[#094B66]">
              <Upload className="h-4 w-4 text-[#F58E26]" />
              <span>
                {selectedFile
                  ? `Selected: ${selectedFile.fileName} (${formatFileSize(
                      selectedFile.fileSizeBytes
                    )})`
                  : "Choose Document File (PDF / Image Photo)..."}
              </span>
              <input
                type="file"
                accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp"
                className="sr-only"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (!file) {
                    setSelectedFile(null);
                    return;
                  }
                  try {
                    const parsed = await readFileAsUploadPayload(file);
                    setErrorMsg(null);
                    setSelectedFile(parsed);
                  } catch (err) {
                    setSelectedFile(null);
                    setErrorMsg(
                      err instanceof Error ? err.message : "Invalid file"
                    );
                  }
                }}
              />
            </label>

            <div className="flex items-center gap-2">
              {selectedFile && (
                <button
                  type="button"
                  onClick={() => setSelectedFile(null)}
                  className="text-[11px] font-semibold text-rose-600 hover:underline"
                >
                  Clear file
                </button>
              )}
              <button
                type="submit"
                disabled={addDoc.isPending}
                className="rounded-lg bg-[#F58E26] px-5 py-2 text-xs font-bold text-white hover:bg-[#e07d1b] disabled:opacity-50"
              >
                {addDoc.isPending ? "Uploading..." : "Save & Upload Document"}
              </button>
            </div>
          </div>
        </form>
      )}

      {viewMode === "grouped" ? (
        <div className="space-y-4">
          {vehicleGroups.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center text-xs text-slate-500 shadow-xs">
              No vehicles found yet. Add a vehicle under Vehicles &amp; Trips first.
            </div>
          ) : (
            vehicleGroups.map(({ vehicle, docs }) => {
              const expiredCount = docs.filter(
                (d) => d.computedStatus === "EXPIRED"
              ).length;
              const expiringCount = docs.filter(
                (d) => d.computedStatus === "EXPIRING_SOON"
              ).length;
              return (
                <div
                  key={vehicle.id}
                  className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50 px-5 py-3">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#091D2E] text-[#F58E26]">
                        <Truck className="h-4 w-4" />
                      </div>
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-sm font-extrabold text-[#094B66]">
                            {vehicle.registrationNo}
                          </span>
                          <span className="text-xs font-semibold text-slate-600">
                            {[vehicle.vehicleCategory, vehicle.model]
                              .filter(Boolean)
                              .join(" · ")}
                          </span>
                          <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-bold text-slate-700">
                            {docs.length} doc(s)
                          </span>
                          {expiredCount > 0 && (
                            <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-700">
                              {expiredCount} Expired
                            </span>
                          )}
                          {expiringCount > 0 && (
                            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                              {expiringCount} Expiring Soon
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {canManage && (
                      <button
                        type="button"
                        onClick={() => {
                          setVehicleId(vehicle.id);
                          setShowAdd(true);
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#0F7097]/35 bg-white px-3 py-1.5 text-[11px] font-bold text-[#094B66] hover:bg-sky-50"
                      >
                        <Plus className="h-3 w-3" />
                        Upload Doc for {vehicle.registrationNo}
                      </button>
                    )}
                  </div>

                  <div className="px-5">
                    {docs.length === 0 ? (
                      <p className="py-4 text-xs text-slate-400">
                        No documents uploaded for {vehicle.registrationNo} yet.
                      </p>
                    ) : (
                      <div className="divide-y divide-slate-100 text-xs">
                        {docs.map((d) => renderDocRow(d, false))}
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      ) : (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          {filteredDocs.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-500">
              No vehicle documents uploaded yet.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 text-xs">
              {filteredDocs.map((d) => renderDocRow(d, true))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default function CrusherVehicleDocumentsPage() {
  return (
    <CrusherShell title="Vehicle-wise Documents">
      {(user) => (
        <VehicleDocumentsContent
          canManage={hasCrusherPermission(user.permissions, "fleet", "manage")}
        />
      )}
    </CrusherShell>
  );
}
