"use client";

import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Download, Printer, RefreshCw } from "lucide-react";
import { CrusherShell } from "@/components/crusher/CrusherShell";
import { MonthlyRecordDownloadCard } from "@/components/crusher/MonthlyRecordDownloadCard";
import { apiFetch } from "@/lib/api";

const REPORT_SUITES = [
  { id: "PURCHASES", label: "Purchase & Sourcing Register" },
  { id: "PRODUCTION", label: "Crusher Production & Yield" },
  { id: "VEHICLES", label: "Vehicle Trips & Distance" },
  { id: "FUEL", label: "Fuel Issue & Efficiency" },
  { id: "SALES", label: "Sales Dispatch & Challans" },
  { id: "FINANCIAL", label: "Expenses & Cost Buckets" },
  { id: "EMPLOYEES", label: "Payroll & Salary Register" },
  { id: "COMPLIANCE", label: "Compliance & Licence Validity" },
] as const;

interface ReportPayload {
  suite: string;
  columns: string[];
  rows: Array<Array<string | number>>;
}

function ReportsInner() {
  const [suite, setSuite] = useState<string>("SALES");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");

  const repQ = useQuery({
    queryKey: ["crusher-report", suite, dateFrom, dateTo],
    queryFn: () => {
      const p = new URLSearchParams();
      if (dateFrom) p.set("dateFrom", dateFrom);
      if (dateTo) p.set("dateTo", dateTo);
      const qs = p.toString();
      return apiFetch<ReportPayload>(
        `/api/v1/crusher/hub/reports/${suite}${qs ? `?${qs}` : ""}`
      );
    },
  });

  const downloadCsv = () => {
    const p = new URLSearchParams();
    if (dateFrom) p.set("dateFrom", dateFrom);
    if (dateTo) p.set("dateTo", dateTo);
    const qs = p.toString();
    window.open(
      `/api/v1/crusher/hub/reports/${suite}/export${qs ? `?${qs}` : ""}`,
      "_blank"
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Centralized Crusher Reports & Exports
          </h1>
          <p className="text-sm text-slate-500">
            Live backend reports across all 8 operational & financial suites with CSV/Excel download and Print-to-PDF support.
          </p>
        </div>
        <div className="flex flex-wrap gap-2 print:hidden">
          <button
            onClick={downloadCsv}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 text-sm font-medium text-white hover:bg-emerald-800"
          >
            <Download className="h-4 w-4" />
            Export CSV / Excel
          </button>
          <button
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            <Printer className="h-4 w-4" />
            Print / PDF
          </button>
          <button
            onClick={() => repQ.refetch()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700"
          >
            <RefreshCw className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* 1-Click Monthly Sales, Purchases & Credit Download */}
      <div className="print:hidden">
        <MonthlyRecordDownloadCard compact />
      </div>

      {/* Suite Selector + Date Range */}
      <div className="flex flex-wrap items-center gap-3 print:hidden">
        <div className="flex flex-wrap gap-1.5">
          {REPORT_SUITES.map((s) => (
            <button
              key={s.id}
              onClick={() => setSuite(s.id)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                suite === s.id
                  ? "bg-amber-600 text-white"
                  : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2 ml-auto">
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs"
          />
          <input
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs"
          />
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 font-semibold uppercase text-slate-500">
            <tr>
              {(repQ.data?.columns ?? []).map((col) => (
                <th key={col} className="px-4 py-3 whitespace-nowrap">
                  {col}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {(repQ.data?.rows ?? []).length === 0 ? (
              <tr>
                <td
                  colSpan={Math.max(1, repQ.data?.columns?.length ?? 1)}
                  className="px-4 py-8 text-center text-slate-400"
                >
                  No records match this report filter.
                </td>
              </tr>
            ) : (
              repQ.data!.rows.map((row, idx) => (
                <tr key={idx} className="hover:bg-slate-50">
                  {row.map((cell, ci) => (
                    <td key={ci} className="px-4 py-2.5 text-slate-800">
                      {cell}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default function CrusherReportsPage() {
  return (
    <CrusherShell title="Reports & Analytics">
      {() => <ReportsInner />}
    </CrusherShell>
  );
}
