"use client";

import React, { useState } from "react";
import { Calendar, Download, FileSpreadsheet } from "lucide-react";
import { apiFetch } from "@/lib/api";
import {
  buildMonthlyRecordCsv,
  buildMonthlyRecordPdfBlob,
  type MonthlyRecordPdfInput,
} from "@/lib/pdfExport";

function currentMonthValue() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

export function MonthlyRecordDownloadCard({
  compact = false,
}: {
  compact?: boolean;
}) {
  const [month, setMonth] = useState(currentMonthValue);
  const [downloading, setDownloading] = useState<null | "pdf" | "csv">(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleDownload = async (kind: "pdf" | "csv") => {
    setErrorMsg(null);
    setDownloading(kind);
    try {
      const payload = await apiFetch<MonthlyRecordPdfInput>(
        `/api/v1/crusher/hub/monthly-record?month=${encodeURIComponent(month)}`
      );
      const blob =
        kind === "pdf"
          ? buildMonthlyRecordPdfBlob(payload)
          : new Blob([buildMonthlyRecordCsv(payload)], {
              type: "text/csv;charset=utf-8",
            });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `Jadumoni_Stone_Crusher_Monthly_Record_${payload.month}.${kind}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      setErrorMsg(
        e instanceof Error ? e.message : "Failed to export monthly record."
      );
    } finally {
      setDownloading(null);
    }
  };

  return (
    <div
      className={`rounded-2xl border-2 border-[#0F7097]/35 bg-white shadow-xs ${
        compact ? "p-4" : "p-4 sm:p-5"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#09435B] text-[#F58E26] shadow-xs">
            <FileSpreadsheet className="h-5 w-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-base font-extrabold text-slate-900">
                Monthly Complete Record (Sales · Purchases · Credit)
              </h3>
              <span className="rounded-full bg-[#FFF4E8] px-2.5 py-0.5 text-[11px] font-bold text-[#B8590B] border border-[#F58E26]/40">
                1-Click Monthly Backup
              </span>
            </div>
            <p className="mt-0.5 text-xs text-slate-600">
              Download a single detailed report for any month containing every Sales Slip, Purchase &amp; Sourcing entry, Customer Credit balance, Cash/UPI receipts, and Supplier payables.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <label className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700">
            <Calendar className="h-3.5 w-3.5 text-[#0F7097]" />
            <span>Month:</span>
            <input
              type="month"
              value={month}
              onChange={(e) => setMonth(e.target.value)}
              className="bg-transparent font-mono text-xs font-bold text-[#09435B] focus:outline-none"
            />
          </label>

          <button
            type="button"
            disabled={downloading !== null}
            onClick={() => handleDownload("pdf")}
            className="inline-flex items-center gap-2 rounded-xl bg-[#09435B] px-4 py-2.5 text-xs font-extrabold text-[#F58E26] shadow-xs transition hover:bg-[#0F7097] hover:text-white disabled:opacity-60"
          >
            <Download className="h-4 w-4" />
            {downloading === "pdf"
              ? "Preparing PDF..."
              : "Download Monthly Record (PDF)"}
          </button>

          <button
            type="button"
            disabled={downloading !== null}
            onClick={() => handleDownload("csv")}
            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-600/35 bg-emerald-50 px-3 py-2.5 text-xs font-bold text-emerald-800 transition hover:bg-emerald-100 disabled:opacity-60"
            title="Download all Sales, Purchases & Credit tables in Excel/CSV format"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            {downloading === "csv" ? "Exporting..." : "Excel / CSV"}
          </button>
        </div>
      </div>

      {errorMsg && (
        <p className="mt-2 text-xs font-semibold text-rose-600">{errorMsg}</p>
      )}
    </div>
  );
}
