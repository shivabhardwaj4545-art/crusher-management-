"use client";

import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Printer, Receipt, FileText, X } from "lucide-react";

export type SlipPaperFormat = "80mm" | "standard";

const STORAGE_KEY = "crusher-slip-paper-format";

export function useSlipPaperFormat(): [
  SlipPaperFormat,
  (fmt: SlipPaperFormat) => void
] {
  const [format, setFormat] = useState<SlipPaperFormat>("80mm");

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved === "standard" || saved === "80mm") {
        setFormat(saved);
      }
    } catch {
      // Ignore storage errors in restricted browser contexts
    }
  }, []);

  const updateFormat = (next: SlipPaperFormat) => {
    setFormat(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Ignore storage errors
    }
  };

  return [format, updateFormat];
}

export function CrusherSlipPrintShell({
  title,
  format,
  onFormatChange,
  onClose,
  onPrint = () => window.print(),
  children,
}: {
  title: string;
  format: SlipPaperFormat;
  onFormatChange: (fmt: SlipPaperFormat) => void;
  onClose: () => void;
  onPrint?: () => void;
  children: React.ReactNode;
}) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
    document.body.classList.add("crusher-slip-open");
    return () => {
      document.body.classList.remove("crusher-slip-open");
    };
  }, []);

  const content = (
    <div className="crusher-slip-print-root fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-950/60 p-4 sm:items-center">
      {format === "80mm" && (
        <style>{`@media print { @page { size: 80mm auto; margin: 2mm; } }`}</style>
      )}
      <div
        className={`crusher-slip-card w-full rounded-2xl bg-white p-4 shadow-2xl space-y-3 my-auto ${
          format === "80mm" ? "max-w-[360px]" : "max-w-lg sm:p-5"
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3 print:hidden">
          <div>
            <h3 className="text-sm font-bold text-slate-800">{title}</h3>
            <div className="mt-1.5 inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-[11px] font-semibold">
              <button
                type="button"
                onClick={() => onFormatChange("80mm")}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 transition ${
                  format === "80mm"
                    ? "bg-[#091D2E] text-[#F58E26] shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <Receipt className="h-3 w-3" />
                80mm Thermal
              </button>
              <button
                type="button"
                onClick={() => onFormatChange("standard")}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 transition ${
                  format === "standard"
                    ? "bg-[#0F7097] text-white shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <FileText className="h-3 w-3" />
                Standard
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onPrint}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#091D2E] px-3 py-1.5 text-xs font-bold text-[#F58E26] hover:bg-[#0F7097] hover:text-white"
            >
              <Printer className="h-3.5 w-3.5" />
              Print {format === "80mm" ? "80mm" : "Slip"}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close slip preview"
              className="rounded-lg border border-slate-300 p-1.5 text-slate-600 hover:bg-slate-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex justify-center print:block">{children}</div>
      </div>
    </div>
  );

  if (!mounted) return null;
  return createPortal(content, document.body);
}
