"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Database, Download, Factory, KeyRound, MessageCircle, Plus, RefreshCw, Shield } from "lucide-react";
import { AdminCredentialsCard } from "@/components/crusher/AdminCredentialsCard";
import {
  CrusherShell,
  type CrusherMeUser,
  hasCrusherPermission,
} from "@/components/crusher/CrusherShell";
import { API_BASE_URL, apiFetch } from "@/lib/api";

interface PlantRow {
  id: string;
  code: string;
  name: string;
  location: string | null;
  address: string | null;
  hasWeighbridge: boolean;
  weighbridgeMode: string;
  invoiceTiming: string;
  productionCadence: string;
  isActive: boolean;
}

interface RoleRow {
  id: string;
  code: string;
  name: string;
  isSystem: boolean;
  requiresMfa: boolean;
  permissions: Array<{ id: string; resource: string; action: string }>;
  _count: { assignments: number };
}

interface BackupOverview {
  schedule: string;
  retentionDays: number;
  backupDir: string;
  canTriggerSqlDump: boolean;
  files: Array<{
    fileName: string;
    sizeBytes: number;
    createdAt: string;
  }>;
}

function SettingsContent({
  user,
  canManage,
}: {
  user: CrusherMeUser;
  canManage: boolean;
}) {
  const queryClient = useQueryClient();
  const [showAddPlant, setShowAddPlant] = useState(false);
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [location, setLocation] = useState("");
  const [weighbridgeMode, setWeighbridgeMode] = useState("MANUAL");
  const [invoiceTiming, setInvoiceTiming] = useState("AT_DISPATCH");
  const [productionCadence, setProductionCadence] = useState("DAILY");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const { data: plants = [] } = useQuery<PlantRow[]>({
    queryKey: ["crusher-master", "plants"],
    queryFn: () => apiFetch<PlantRow[]>("/api/v1/crusher-master/plants"),
  });

  const { data: roles = [] } = useQuery<RoleRow[]>({
    queryKey: ["crusher-master", "roles"],
    queryFn: () => apiFetch<RoleRow[]>("/api/v1/crusher-master/roles"),
  });

  const { data: waStatus } = useQuery<{
    mode: "CLOUD_API" | "WEBHOOK" | "WA_ME_FALLBACK";
    configured: boolean;
    cloudApiConfigured: boolean;
    webhookConfigured: boolean;
  }>({
    queryKey: ["crusher-whatsapp-status"],
    queryFn: () => apiFetch("/api/v1/crusher/sales/whatsapp-status"),
  });

  const backupsQ = useQuery<BackupOverview>({
    queryKey: ["crusher-master", "backups"],
    enabled: canManage,
    queryFn: () => apiFetch<BackupOverview>("/api/v1/crusher-master/backups"),
  });

  const [backupNotice, setBackupNotice] = useState<string | null>(null);
  const [downloadingBackup, setDownloadingBackup] = useState(false);

  const runBackupNowMut = useMutation({
    mutationFn: () =>
      apiFetch<{ fileName: string; sizeBytes: number }>(
        "/api/v1/crusher-master/backups/run",
        { method: "POST" }
      ),
    onSuccess: (created) => {
      setErrorMsg(null);
      setBackupNotice(
        `SQL Backup created: ${created.fileName} (${Math.max(1, Math.round(created.sizeBytes / 1024))} KB)`
      );
      queryClient.invalidateQueries({ queryKey: ["crusher-master", "backups"] });
    },
    onError: (err) =>
      setErrorMsg(err instanceof Error ? err.message : "Failed to run backup"),
  });

  const downloadAuthenticatedFile = async (endpointPath: string, fallbackName: string) => {
    setDownloadingBackup(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`${API_BASE_URL}${endpointPath}`, {
        credentials: "include",
      });
      if (!res.ok) {
        throw new Error(`Download failed (${res.status})`);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = fallbackName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Backup download failed");
    } finally {
      setDownloadingBackup(false);
    }
  };

  const createPlant = useMutation({
    mutationFn: () =>
      apiFetch("/api/v1/crusher-master/plants", {
        method: "POST",
        body: JSON.stringify({
          code,
          name,
          location: location || undefined,
          hasWeighbridge: weighbridgeMode !== "NONE",
          weighbridgeMode,
          invoiceTiming,
          productionCadence,
        }),
      }),
    onSuccess: () => {
      setErrorMsg(null);
      setCode("");
      setName("");
      setLocation("");
      setShowAddPlant(false);
      queryClient.invalidateQueries({ queryKey: ["crusher-master"] });
    },
    onError: (err) =>
      setErrorMsg(err instanceof Error ? err.message : "Failed to create plant"),
  });

  const updatePlantConfig = useMutation({
    mutationFn: ({
      id,
      weighbridgeMode: wb,
      invoiceTiming: inv,
      productionCadence: prod,
    }: {
      id: string;
      weighbridgeMode?: string;
      invoiceTiming?: string;
      productionCadence?: string;
    }) =>
      apiFetch(`/api/v1/crusher-master/plants/${id}`, {
        method: "PATCH",
        body: JSON.stringify({
          ...(wb !== undefined ? { weighbridgeMode: wb, hasWeighbridge: wb !== "NONE" } : {}),
          ...(inv !== undefined ? { invoiceTiming: inv } : {}),
          ...(prod !== undefined ? { productionCadence: prod } : {}),
        }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["crusher-master"] });
    },
  });

  return (
    <div className="space-y-6">
      {/* Main Admin Login & Password */}
      <AdminCredentialsCard user={user} />

      {/* WhatsApp Slip PDF & Balance Reminder Status */}
      <section className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-5 shadow-xs space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <MessageCircle className="h-5 w-5 text-emerald-600" />
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                WhatsApp Slip PDF &amp; Balance Reminder
              </h2>
              <p className="text-xs text-slate-600">
                Triggered automatically when saving &amp; printing a Sales Slip or from any past slip.
              </p>
            </div>
          </div>
          <span
            className={`rounded-full px-3 py-1 text-[11px] font-bold border ${
              waStatus?.configured
                ? "bg-emerald-100 text-emerald-800 border-emerald-300"
                : "bg-white text-slate-700 border-slate-300"
            }`}
          >
            {waStatus?.mode === "CLOUD_API"
              ? "Auto-Send: Meta WhatsApp Cloud API"
              : waStatus?.mode === "WEBHOOK"
              ? "Auto-Send: Connected Webhook"
              : "Active: Instant WhatsApp Web + PDF"}
          </span>
        </div>
        {!waStatus?.configured && (
          <p className="text-[11px] text-slate-600">
            Currently running in free <strong>Instant Mode</strong>: saving &amp; printing or clicking Remind opens WhatsApp pre-filled with the formatted message &amp; total pending balance. To deliver messages silently in the background without opening WhatsApp Web, configure{" "}
            <code className="rounded bg-white px-1 py-0.5 font-mono text-[10px]">
              WHATSAPP_CLOUD_PHONE_NUMBER_ID
            </code>{" "}
            &amp;{" "}
            <code className="rounded bg-white px-1 py-0.5 font-mono text-[10px]">
              WHATSAPP_CLOUD_ACCESS_TOKEN
            </code>{" "}
            (or{" "}
            <code className="rounded bg-white px-1 py-0.5 font-mono text-[10px]">
              WHATSAPP_WEBHOOK_URL
            </code>
            ) in server env.
          </p>
        )}
      </section>

      {/* Automated Daily Database Backups */}
      {canManage && (
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-50 text-[#09435B]">
                <Database className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Automated Daily Database Backups
                </h2>
                <p className="text-xs text-slate-500">
                  Schedule: <strong>{backupsQ.data?.schedule ?? "Daily at 02:00 AM IST"}</strong> · Auto-retention:{" "}
                  <strong>{backupsQ.data?.retentionDays ?? 14} days</strong>
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={downloadingBackup}
                onClick={() =>
                  downloadAuthenticatedFile(
                    "/api/v1/crusher-master/backups/export-json",
                    `jadumoni_erp_snapshot_${new Date().toISOString().slice(0, 10)}.json`
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5" />
                Instant Snapshot (JSON)
              </button>
              {backupsQ.data?.canTriggerSqlDump && (
                <button
                  type="button"
                  disabled={runBackupNowMut.isPending}
                  onClick={() => runBackupNowMut.mutate()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#09435B] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0B5270] disabled:opacity-50"
                >
                  <Database className="h-3.5 w-3.5" />
                  {runBackupNowMut.isPending ? "Running pg_dump..." : "Run SQL Backup Now"}
                </button>
              )}
              <button
                type="button"
                onClick={() => backupsQ.refetch()}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-2.5 py-2 text-xs text-slate-600 hover:bg-slate-50"
                title="Refresh backup list"
              >
                <RefreshCw className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {backupNotice && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-800">
              {backupNotice}
            </div>
          )}

          {backupsQ.data && backupsQ.data.files.length > 0 ? (
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5">Backup File (`.sql.gz`)</th>
                    <th className="px-4 py-2.5">Created At</th>
                    <th className="px-4 py-2.5 text-right">Size</th>
                    <th className="px-4 py-2.5 text-right">Download</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {backupsQ.data.files.map((f) => (
                    <tr key={f.fileName} className="hover:bg-slate-50/60">
                      <td className="px-4 py-2.5 font-mono font-semibold text-slate-800">
                        {f.fileName}
                      </td>
                      <td className="px-4 py-2.5 text-slate-600">
                        {new Date(f.createdAt).toLocaleString("en-IN")}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-slate-600">
                        {Math.max(1, Math.round(f.sizeBytes / 1024))} KB
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <button
                          type="button"
                          disabled={downloadingBackup}
                          onClick={() =>
                            downloadAuthenticatedFile(
                              `/api/v1/crusher-master/backups/${encodeURIComponent(
                                f.fileName
                              )}/download`,
                              f.fileName
                            )
                          }
                          className="inline-flex items-center gap-1 rounded-lg border border-[#09435B]/30 bg-sky-50 px-2.5 py-1 text-[11px] font-semibold text-[#09435B] hover:bg-sky-100"
                        >
                          <Download className="h-3 w-3" />
                          Download .sql.gz
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-600">
              No SQL backup archives in <code className="font-mono">{backupsQ.data?.backupDir ?? "/backups"}</code> yet. On production deploy (<code className="font-mono">db_backup</code> container), the first daily <code className="font-mono">.sql.gz</code> archive is created automatically on startup and refreshed every night at 02:00 AM IST. You can also download an <strong>Instant Snapshot (JSON)</strong> anytime above.
            </p>
          )}
        </section>
      )}

      {/* Plants Configuration */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-50 text-teal-700">
              <Factory className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-bold text-slate-900">
                Crusher Plant Configuration ({plants.length})
              </h1>
              <p className="text-xs text-slate-500">
                Configurable weighbridge mode, invoicing trigger, and production
                recording cadence per plant.
              </p>
            </div>
          </div>
          {canManage && (
            <button
              type="button"
              onClick={() => setShowAddPlant((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-600"
            >
              <Plus className="h-4 w-4" />
              Add Crusher Plant
            </button>
          )}
        </div>

        {showAddPlant && canManage && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              createPlant.mutate();
            }}
            className="grid gap-3 rounded-xl border border-teal-200 bg-slate-50 p-4 sm:grid-cols-3"
          >
            {errorMsg && (
              <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700 sm:col-span-3">
                {errorMsg}
              </p>
            )}
            <input
              type="text"
              required
              placeholder="Plant Code (e.g. CRU-PLANT-02)"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
            />
            <input
              type="text"
              required
              placeholder="Plant Name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
            />
            <input
              type="text"
              placeholder="Location"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
            />
            <select
              value={weighbridgeMode}
              onChange={(e) => setWeighbridgeMode(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
            >
              <option value="NONE">Weighbridge: None (Volume/Capacity)</option>
              <option value="MANUAL">Weighbridge: Manual Weighment</option>
              <option value="DIGITAL">Weighbridge: Digital Integration</option>
            </select>
            <select
              value={invoiceTiming}
              onChange={(e) => setInvoiceTiming(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
            >
              <option value="AT_DISPATCH">Invoice: At Dispatch</option>
              <option value="AFTER_DELIVERY">Invoice: After Delivery</option>
              <option value="CONSOLIDATED">Invoice: Consolidated Multi-Dispatch</option>
            </select>
            <select
              value={productionCadence}
              onChange={(e) => setProductionCadence(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
            >
              <option value="DAILY">Production: Daily</option>
              <option value="SHIFT">Production: Shift-Wise</option>
              <option value="BATCH">Production: Batch-Wise</option>
            </select>
            <div className="flex justify-end sm:col-span-3">
              <button
                type="submit"
                className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white"
              >
                Save Crusher Plant
              </button>
            </div>
          </form>
        )}

        <div className="divide-y divide-slate-100">
          {plants.map((pl) => (
            <div
              key={pl.id}
              className="flex flex-wrap items-center justify-between gap-4 py-3 text-xs"
            >
              <div>
                <p className="font-bold text-slate-900">
                  {pl.code} — {pl.name}
                </p>
                <p className="text-slate-500">{pl.location || "No location"}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <select
                  disabled={!canManage}
                  value={pl.weighbridgeMode}
                  onChange={(e) =>
                    updatePlantConfig.mutate({
                      id: pl.id,
                      weighbridgeMode: e.target.value,
                    })
                  }
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                >
                  <option value="NONE">WB: None</option>
                  <option value="MANUAL">WB: Manual</option>
                  <option value="DIGITAL">WB: Digital</option>
                </select>
                <select
                  disabled={!canManage}
                  value={pl.invoiceTiming}
                  onChange={(e) =>
                    updatePlantConfig.mutate({
                      id: pl.id,
                      invoiceTiming: e.target.value,
                    })
                  }
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                >
                  <option value="AT_DISPATCH">Invoice: At Dispatch</option>
                  <option value="AFTER_DELIVERY">Invoice: After Delivery</option>
                  <option value="CONSOLIDATED">Invoice: Consolidated</option>
                </select>
                <select
                  disabled={!canManage}
                  value={pl.productionCadence}
                  onChange={(e) =>
                    updatePlantConfig.mutate({
                      id: pl.id,
                      productionCadence: e.target.value,
                    })
                  }
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                >
                  <option value="DAILY">Prod: Daily</option>
                  <option value="SHIFT">Prod: Shift</option>
                  <option value="BATCH">Prod: Batch</option>
                </select>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Role & Permission Matrix */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Shield className="h-5 w-5 text-teal-700" />
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Configured Roles &amp; Permissions Matrix ({roles.length})
              </h2>
              <p className="text-xs text-slate-500">
                Backend-enforced RBAC across Crusher, Finance, Inventory, Compliance, and
                Site Employee isolation.
              </p>
            </div>
          </div>
          <Link
            href="/crusher/access"
            className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-amber-700"
          >
            <KeyRound className="h-3.5 w-3.5" />
            Create / Manage Staff Logins
          </Link>
        </div>

        <div className="grid gap-3 md:grid-cols-2">
          {roles.map((r) => (
            <div
              key={r.id}
              className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs space-y-2"
            >
              <div className="flex items-center justify-between">
                <div>
                  <span className="font-mono font-bold text-slate-900">
                    {r.code}
                  </span>
                  <span className="ml-2 text-slate-600">{r.name}</span>
                </div>
                <span className="rounded-full bg-white border border-slate-200 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                  {r._count.assignments} assigned
                </span>
              </div>
              <div className="flex flex-wrap gap-1">
                {r.permissions.slice(0, 12).map((p) => (
                  <span
                    key={p.id}
                    className="rounded bg-white border border-slate-200 px-1.5 py-0.5 font-mono text-[10px] text-slate-700"
                  >
                    {p.resource}:{p.action}
                  </span>
                ))}
                {r.permissions.length > 12 && (
                  <span className="text-[10px] text-slate-500">
                    +{r.permissions.length - 12} more
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

export default function CrusherSettingsPage() {
  return (
    <CrusherShell title="Plant Config & Roles">
      {(user) => (
        <SettingsContent
          user={user}
          canManage={hasCrusherPermission(user.permissions, "crusher", "manage")}
        />
      )}
    </CrusherShell>
  );
}
