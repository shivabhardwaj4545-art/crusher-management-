"use client";

import React from "react";
import { useQuery } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { CrusherShell } from "@/components/crusher/CrusherShell";
import { apiFetch } from "@/lib/api";

interface AuditLogRow {
  id: string;
  action: string;
  resource: string;
  resourceId: string;
  metadata: Record<string, unknown> | null;
  createdAt: string;
  actor: { email: string; fullName: string } | null;
}

function AuditInner() {
  const q = useQuery({
    queryKey: ["crusher-audit-logs"],
    queryFn: () => apiFetch<AuditLogRow[]>("/api/v1/crusher/hub/audit-logs"),
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Immutable Security & Operations Audit Log
          </h1>
          <p className="text-sm text-slate-500">
            Read-only history of sensitive financial, rate approval, inventory, dispatch, invoice, and compliance operations.
          </p>
        </div>
        <button
          onClick={() => q.refetch()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700"
        >
          <RefreshCw className="h-4 w-4" />
          Refresh
        </button>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 font-semibold uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">Timestamp</th>
              <th className="px-4 py-3">Actor</th>
              <th className="px-4 py-3">Action</th>
              <th className="px-4 py-3">Resource</th>
              <th className="px-4 py-3">Details</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {(q.data ?? []).map((log) => (
              <tr key={log.id} className="hover:bg-slate-50">
                <td className="px-4 py-2.5 text-slate-500 whitespace-nowrap">
                  {new Date(log.createdAt).toLocaleString()}
                </td>
                <td className="px-4 py-2.5 font-medium text-slate-900">
                  {log.actor?.fullName || log.actor?.email || "System"}
                </td>
                <td className="px-4 py-2.5 font-mono text-amber-800">{log.action}</td>
                <td className="px-4 py-2.5 text-slate-700">
                  {log.resource} ({log.resourceId.slice(0, 8)}…)
                </td>
                <td className="px-4 py-2.5 font-mono text-slate-600 max-w-md truncate">
                  {log.metadata ? JSON.stringify(log.metadata) : "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default function CrusherAuditLogsPage() {
  return (
    <CrusherShell title="Audit Logs">
      {() => <AuditInner />}
    </CrusherShell>
  );
}
