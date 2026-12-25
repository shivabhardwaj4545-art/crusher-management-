"use client";

import React, { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Check, MessageCircle, X } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { blobToBase64, buildBalanceReminderPdfBlob } from "@/lib/pdfExport";

interface RemindApiResponse {
  sent: boolean;
  mode: "CLOUD_API" | "WEBHOOK" | "WA_ME_FALLBACK";
  phone: string;
  missingPhone: boolean;
  totalOutstandingRs: string;
  formattedMessage: string;
  waMeUrl: string;
}

/**
 * 1-click customer balance reminder button.
 * Generates a branded Balance Reminder PDF and sends it via WhatsApp Cloud API / Webhook
 * if configured, or downloads the PDF and opens pre-filled WhatsApp Web (`wa.me`) in 1 click.
 */
export function BalanceReminderButton({
  customerId,
  customerName,
  customerCode,
  phone,
  outstandingBalance,
  openingBalance,
  totalInvoiced,
  totalPaid,
  creditNotes,
  firm,
  label = "Remind",
  compact = true,
  className = "",
}: {
  customerId: string;
  customerName: string;
  customerCode?: string | null;
  phone?: string | null;
  outstandingBalance: number | string;
  openingBalance?: number | string;
  totalInvoiced?: number | string;
  totalPaid?: number | string;
  creditNotes?: number | string;
  firm?: { firmName?: string; address?: string; contactPhones?: string } | null;
  label?: string;
  compact?: boolean;
  className?: string;
}) {
  const qc = useQueryClient();
  const [sending, setSending] = useState(false);
  const [askPhone, setAskPhone] = useState(false);
  const [phoneInput, setPhoneInput] = useState(phone ?? "");
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const sendNow = async (overridePhone?: string) => {
    const cleanPhone = (overridePhone ?? phone ?? "").trim();
    const digits = cleanPhone.replace(/\D+/g, "");
    if (digits.length < 10) {
      setPhoneInput(cleanPhone);
      setAskPhone(true);
      setErrorMsg(null);
      return;
    }

    setSending(true);
    setErrorMsg(null);
    setStatusNote(null);

    try {
      const firmName = firm?.firmName?.trim() || "JADUMONI STONE CRUSHER";
      const firmAddress = firm?.address?.trim() || "DIPA, DIST.- LOWER SIANG (A.P.)";
      const firmPhones = firm?.contactPhones?.trim() || "Mob.- 7002435921, 8822885116";
      const safeName = customerName.replace(/[^A-Za-z0-9_-]+/g, "_").slice(0, 28);
      const fileName = `Balance_Reminder_${safeName || "Customer"}.pdf`;

      const pdfBlob = buildBalanceReminderPdfBlob({
        firmName,
        firmAddress,
        firmPhones,
        customerCode,
        customerName,
        customerPhone: cleanPhone,
        openingBalanceRs:
          openingBalance !== undefined ? Number(openingBalance) : undefined,
        totalBilledRs: totalInvoiced !== undefined ? Number(totalInvoiced) : undefined,
        totalPaidRs: totalPaid !== undefined ? Number(totalPaid) : undefined,
        creditNotesRs: creditNotes !== undefined ? Number(creditNotes) : undefined,
        outstandingBalanceRs: Number(outstandingBalance || 0),
      });
      const pdfBase64 = await blobToBase64(pdfBlob);

      const res = await apiFetch<RemindApiResponse>(
        `/api/v1/crusher/finance/customer-ledger/${customerId}/remind`,
        {
          method: "POST",
          body: JSON.stringify({
            phone: cleanPhone,
            pdfBase64,
            fileName,
          }),
        }
      );

      setAskPhone(false);
      qc.invalidateQueries({ queryKey: ["crusher-customer-ledger"] });
      qc.invalidateQueries({ queryKey: ["parties-customers"] });

      if (res.mode === "WA_ME_FALLBACK") {
        if (typeof window !== "undefined") {
          window.open(res.waMeUrl, "_blank", "noopener,noreferrer");
        }
        setStatusNote("Opened!");
      } else {
        setStatusNote("Sent!");
      }
      setTimeout(() => setStatusNote(null), 3500);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Failed to send reminder"
      );
    } finally {
      setSending(false);
    }
  };

  if (askPhone) {
    return (
      <span className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-1.5 py-0.5 text-[11px]">
        <input
          type="tel"
          value={phoneInput}
          onChange={(e) => setPhoneInput(e.target.value)}
          placeholder="10-digit WhatsApp"
          autoFocus
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void sendNow(phoneInput);
            } else if (e.key === "Escape") {
              setAskPhone(false);
            }
          }}
          className="w-28 rounded border border-emerald-300 bg-white px-1.5 py-0.5 text-[11px] focus:outline-none"
        />
        <button
          type="button"
          disabled={sending}
          onClick={() => void sendNow(phoneInput)}
          className="rounded bg-emerald-600 px-2 py-0.5 text-[11px] font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
        >
          {sending ? "..." : "Send"}
        </button>
        <button
          type="button"
          onClick={() => setAskPhone(false)}
          className="p-0.5 text-slate-400 hover:text-slate-600"
          title="Cancel"
        >
          <X className="h-3 w-3" />
        </button>
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1">
      <button
        type="button"
        disabled={sending}
        onClick={() => void sendNow()}
        title={
          phone
            ? `Send 1-click WhatsApp Balance Reminder to ${phone}`
            : "Enter WhatsApp number & send balance reminder"
        }
        className={
          className ||
          (compact
            ? "inline-flex items-center gap-1 rounded border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
            : "inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50")
        }
      >
        {statusNote ? (
          <Check className="h-3.5 w-3.5" />
        ) : (
          <MessageCircle className="h-3.5 w-3.5" />
        )}
        {sending ? "Sending..." : statusNote || label}
      </button>
      {errorMsg && (
        <span className="text-[10px] font-medium text-rose-700">{errorMsg}</span>
      )}
    </span>
  );
}
