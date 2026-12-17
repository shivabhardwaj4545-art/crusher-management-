"use client";

import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BookOpen, Plus, Receipt, RotateCcw } from "lucide-react";
import {
  CrusherShell,
  hasCrusherPermission,
} from "@/components/crusher/CrusherShell";
import { apiFetch } from "@/lib/api";

interface PurchaseInvoiceRow {
  id: string;
  invoiceNumber: string;
  invoiceDate: string;
  totalAmount: string;
  paidAmount: string;
  creditedAmount: string;
  status: string;
  supplier: { id: string; code: string; name: string };
}

interface SupplierPaymentRow {
  id: string;
  paymentNumber: string;
  paymentDate: string;
  amount: string;
  allocatedAmount: string;
  method: string;
  isAdvance: boolean;
  supplier: { id: string; code: string; name: string };
}

interface OverviewData {
  invoices: PurchaseInvoiceRow[];
  payments: SupplierPaymentRow[];
}

interface SupplierRow {
  id: string;
  code: string;
  name: string;
}

interface SupplierLedgerResponse {
  supplier: { id: string; code: string; name: string };
  summary: {
    openingBalance: string;
    totalInvoiced: string;
    totalReturns: string;
    totalPaid: string;
    unallocatedAdvance: string;
    netOutstanding: string;
  };
  invoices: PurchaseInvoiceRow[];
  payments: SupplierPaymentRow[];
  returns: Array<{
    id: string;
    returnNumber: string;
    returnDate: string;
    creditNoteAmount: string;
    reason: string;
  }>;
}

function PurchasePaymentsContent({
  canFinance,
  canSourcing,
}: {
  canFinance: boolean;
  canSourcing: boolean;
}) {
  const queryClient = useQueryClient();
  const [selectedSupplierId, setSelectedSupplierId] = useState("");
  const [showAddInv, setShowAddInv] = useState(false);
  const [showAddPay, setShowAddPay] = useState(false);
  const [showAddReturn, setShowAddReturn] = useState(false);

  // Invoice form
  const [invSupplierId, setInvSupplierId] = useState("");
  const [invNo, setInvNo] = useState("");
  const [invDate, setInvDate] = useState(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [invSubtotal, setInvSubtotal] = useState("");
  const [invTax, setInvTax] = useState("0");

  // Payment form
  const [paySupplierId, setPaySupplierId] = useState("");
  const [payDate, setPayDate] = useState(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [payAmount, setPayAmount] = useState("");
  const [payMethod, setPayMethod] = useState<
    "BANK_TRANSFER" | "UPI" | "CASH" | "CHEQUE"
  >("BANK_TRANSFER");
  const [payInvoiceId, setPayInvoiceId] = useState("");
  const [payRef, setPayRef] = useState("");

  // Return form
  const [retSupplierId, setRetSupplierId] = useState("");
  const [retInvoiceId, setRetInvoiceId] = useState("");
  const [retAmount, setRetAmount] = useState("");
  const [retReason, setRetReason] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const { data: overview } = useQuery<OverviewData>({
    queryKey: ["sourcing", "overview"],
    queryFn: () => apiFetch<OverviewData>("/api/v1/sourcing/overview"),
  });

  const { data: suppliers = [] } = useQuery<SupplierRow[]>({
    queryKey: ["parties", "supplier"],
    queryFn: () => apiFetch<SupplierRow[]>("/api/v1/parties?type=supplier"),
  });

  const activeSupplierId = selectedSupplierId || suppliers[0]?.id || "";
  const { data: ledger } = useQuery<SupplierLedgerResponse>({
    queryKey: ["sourcing", "ledger", activeSupplierId],
    queryFn: () =>
      apiFetch<SupplierLedgerResponse>(
        `/api/v1/sourcing/suppliers/${activeSupplierId}/ledger`
      ),
    enabled: Boolean(activeSupplierId),
  });

  const createInvoice = useMutation({
    mutationFn: () =>
      apiFetch("/api/v1/sourcing/invoices", {
        method: "POST",
        body: JSON.stringify({
          supplierId: invSupplierId || suppliers[0]?.id,
          invoiceNumber: invNo,
          invoiceDate: invDate,
          subtotal: invSubtotal,
          taxAmount: invTax,
        }),
      }),
    onSuccess: () => {
      setErrorMsg(null);
      setInvNo("");
      setInvSubtotal("");
      setShowAddInv(false);
      queryClient.invalidateQueries({ queryKey: ["sourcing"] });
      queryClient.invalidateQueries({ queryKey: ["crusher-executive-dash"] });
    },
    onError: (err) =>
      setErrorMsg(err instanceof Error ? err.message : "Failed to save invoice"),
  });

  const recordPayment = useMutation({
    mutationFn: () =>
      apiFetch("/api/v1/sourcing/payments", {
        method: "POST",
        body: JSON.stringify({
          supplierId: paySupplierId || suppliers[0]?.id,
          paymentDate: payDate,
          amount: payAmount,
          method: payMethod,
          referenceNo: payRef || undefined,
          allocations: payInvoiceId
            ? [{ invoiceId: payInvoiceId, amount: payAmount }]
            : [],
        }),
      }),
    onSuccess: () => {
      setErrorMsg(null);
      setPayAmount("");
      setPayRef("");
      setPayInvoiceId("");
      setShowAddPay(false);
      queryClient.invalidateQueries({ queryKey: ["sourcing"] });
      queryClient.invalidateQueries({ queryKey: ["crusher-executive-dash"] });
    },
    onError: (err) =>
      setErrorMsg(err instanceof Error ? err.message : "Failed to record payment"),
  });

  const createReturn = useMutation({
    mutationFn: () =>
      apiFetch("/api/v1/sourcing/returns", {
        method: "POST",
        body: JSON.stringify({
          supplierId: retSupplierId || suppliers[0]?.id,
          purchaseInvoiceId: retInvoiceId || undefined,
          returnDate: new Date().toISOString().slice(0, 10),
          creditNoteAmount: retAmount,
          reason: retReason,
        }),
      }),
    onSuccess: () => {
      setErrorMsg(null);
      setRetAmount("");
      setRetReason("");
      setShowAddReturn(false);
      queryClient.invalidateQueries({ queryKey: ["sourcing"] });
      queryClient.invalidateQueries({ queryKey: ["crusher-executive-dash"] });
    },
    onError: (err) =>
      setErrorMsg(err instanceof Error ? err.message : "Failed to post return"),
  });

  const invoices = overview?.invoices ?? [];
  const paySupplier = paySupplierId || suppliers[0]?.id;
  const openSupplierInvoices = invoices.filter(
    (i) => i.supplier.id === paySupplier && i.status !== "PAID"
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-50 text-teal-700">
            <Receipt className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-base font-bold text-slate-900">
              Supplier Invoices, Payments &amp; Ledger
            </h1>
            <p className="text-xs text-slate-500">
              Prevent duplicate supplier invoices, allocate advances &amp; partial
              payments, post credit notes, and review supplier statements.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {canFinance && (
            <>
              <button
                type="button"
                onClick={() => setShowAddInv((v) => !v)}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Plus className="h-3.5 w-3.5" />
                Supplier Invoice
              </button>
              <button
                type="button"
                onClick={() => setShowAddPay((v) => !v)}
                className="inline-flex items-center gap-1 rounded-xl bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-600"
              >
                <Plus className="h-3.5 w-3.5" />
                Record Payment
              </button>
            </>
          )}
          {canSourcing && (
            <button
              type="button"
              onClick={() => setShowAddReturn((v) => !v)}
              className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Purchase Return / Credit Note
            </button>
          )}
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700">
          {errorMsg}
        </div>
      )}

      {showAddInv && canFinance && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createInvoice.mutate();
          }}
          className="grid gap-3 rounded-2xl border border-teal-200 bg-white p-4 sm:grid-cols-5"
        >
          <select
            value={invSupplierId || suppliers[0]?.id || ""}
            onChange={(e) => setInvSupplierId(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
          >
            {suppliers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.code} — {s.name}
              </option>
            ))}
          </select>
          <input
            type="text"
            required
            placeholder="Supplier Invoice # *"
            value={invNo}
            onChange={(e) => setInvNo(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
          />
          <input
            type="date"
            required
            value={invDate}
            onChange={(e) => setInvDate(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
          />
          <input
            type="number"
            step="0.01"
            required
            placeholder="Subtotal (₹)"
            value={invSubtotal}
            onChange={(e) => setInvSubtotal(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
          />
          <button
            type="submit"
            className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white"
          >
            Save Invoice
          </button>
        </form>
      )}

      {showAddPay && canFinance && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            recordPayment.mutate();
          }}
          className="grid gap-3 rounded-2xl border border-teal-200 bg-white p-4 sm:grid-cols-3 lg:grid-cols-6"
        >
          <select
            value={paySupplierId || suppliers[0]?.id || ""}
            onChange={(e) => {
              setPaySupplierId(e.target.value);
              setPayInvoiceId("");
            }}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
          >
            {suppliers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.code} — {s.name}
              </option>
            ))}
          </select>
          <select
            value={payInvoiceId}
            onChange={(e) => setPayInvoiceId(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
          >
            <option value="">Advance / Unallocated</option>
            {openSupplierInvoices.map((inv) => {
              const due =
                Number(inv.totalAmount) -
                Number(inv.paidAmount) -
                Number(inv.creditedAmount);
              return (
                <option key={inv.id} value={inv.id}>
                  {inv.invoiceNumber} (Due ₹{due.toLocaleString("en-IN")})
                </option>
              );
            })}
          </select>
          <input
            type="number"
            step="0.01"
            required
            placeholder="Amount (₹)"
            value={payAmount}
            onChange={(e) => setPayAmount(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
          />
          <select
            value={payMethod}
            onChange={(e) =>
              setPayMethod(
                e.target.value as "BANK_TRANSFER" | "UPI" | "CASH" | "CHEQUE"
              )
            }
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
          >
            <option value="BANK_TRANSFER">Bank Transfer</option>
            <option value="UPI">UPI</option>
            <option value="CASH">Cash</option>
            <option value="CHEQUE">Cheque</option>
          </select>
          <input
            type="text"
            placeholder="UTR / Cheque / Ref #"
            value={payRef}
            onChange={(e) => setPayRef(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
          />
          <button
            type="submit"
            className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white"
          >
            Post Payment
          </button>
        </form>
      )}

      {showAddReturn && canSourcing && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createReturn.mutate();
          }}
          className="grid gap-3 rounded-2xl border border-rose-200 bg-white p-4 sm:grid-cols-5"
        >
          <select
            value={retSupplierId || suppliers[0]?.id || ""}
            onChange={(e) => setRetSupplierId(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
          >
            {suppliers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.code} — {s.name}
              </option>
            ))}
          </select>
          <select
            value={retInvoiceId}
            onChange={(e) => setRetInvoiceId(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
          >
            <option value="">General Credit Note</option>
            {invoices
              .filter((i) => i.supplier.id === (retSupplierId || suppliers[0]?.id))
              .map((i) => (
                <option key={i.id} value={i.id}>
                  {i.invoiceNumber}
                </option>
              ))}
          </select>
          <input
            type="number"
            step="0.01"
            required
            placeholder="Credit Amount (₹)"
            value={retAmount}
            onChange={(e) => setRetAmount(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
          />
          <input
            type="text"
            required
            placeholder="Return / Credit Reason"
            value={retReason}
            onChange={(e) => setRetReason(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
          />
          <button
            type="submit"
            className="rounded-lg bg-rose-600 px-4 py-2 text-xs font-semibold text-white"
          >
            Post Credit Note
          </button>
        </form>
      )}

      {/* Supplier Ledger Statement */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <BookOpen className="h-4 w-4 text-teal-700" />
            <h2 className="text-sm font-bold text-slate-900">
              Supplier Ledger &amp; Statement
            </h2>
          </div>
          <select
            value={activeSupplierId}
            onChange={(e) => setSelectedSupplierId(e.target.value)}
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold"
          >
            {suppliers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.code} — {s.name}
              </option>
            ))}
          </select>
        </div>

        {ledger && (
          <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {[
              { label: "Opening", val: ledger.summary.openingBalance },
              { label: "Invoiced", val: ledger.summary.totalInvoiced },
              { label: "Returns/CN", val: ledger.summary.totalReturns },
              { label: "Paid", val: ledger.summary.totalPaid },
              { label: "Advance Balance", val: ledger.summary.unallocatedAdvance },
              { label: "Net Payable", val: ledger.summary.netOutstanding },
            ].map((item) => (
              <div
                key={item.label}
                className="rounded-xl border border-slate-100 bg-slate-50 p-3 text-xs"
              >
                <p className="text-[11px] text-slate-500">{item.label}</p>
                <p className="mt-1 font-mono text-sm font-bold text-slate-900">
                  ₹{Number(item.val).toLocaleString("en-IN")}
                </p>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Invoices & Payments Tables */}
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <h2 className="mb-3 text-sm font-bold text-slate-900">
            Supplier Invoices ({invoices.length})
          </h2>
          {invoices.length === 0 ? (
            <p className="text-xs text-slate-500">No supplier invoices recorded.</p>
          ) : (
            <div className="divide-y divide-slate-100 text-xs">
              {invoices.map((inv) => {
                const due =
                  Number(inv.totalAmount) -
                  Number(inv.paidAmount) -
                  Number(inv.creditedAmount);
                return (
                  <div
                    key={inv.id}
                    className="flex items-center justify-between py-2.5"
                  >
                    <div>
                      <p className="font-mono font-semibold text-slate-900">
                        {inv.invoiceNumber} · {inv.supplier.name}
                      </p>
                      <p className="text-slate-500">
                        Date: {inv.invoiceDate.slice(0, 10)} · Status: {inv.status}
                      </p>
                    </div>
                    <div className="text-right font-mono">
                      <p className="font-semibold text-slate-900">
                        ₹{Number(inv.totalAmount).toLocaleString("en-IN")}
                      </p>
                      <p className="text-[11px] text-rose-600">
                        Due: ₹{Math.max(0, due).toLocaleString("en-IN")}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <h2 className="mb-3 text-sm font-bold text-slate-900">
            Supplier Payments ({overview?.payments.length ?? 0})
          </h2>
          {(overview?.payments ?? []).length === 0 ? (
            <p className="text-xs text-slate-500">No supplier payments recorded.</p>
          ) : (
            <div className="divide-y divide-slate-100 text-xs">
              {overview?.payments.map((p) => (
                <div
                  key={p.id}
                  className="flex items-center justify-between py-2.5"
                >
                  <div>
                    <p className="font-mono font-semibold text-slate-900">
                      {p.paymentNumber} · {p.supplier.name}
                    </p>
                    <p className="text-slate-500">
                      {p.paymentDate.slice(0, 10)} · {p.method}
                      {p.isAdvance ? " · Advance" : ""}
                    </p>
                  </div>
                  <p className="font-mono font-semibold text-emerald-700">
                    ₹{Number(p.amount).toLocaleString("en-IN")}
                  </p>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

export default function CrusherPurchasePaymentsPage() {
  return (
    <CrusherShell title="Purchase Payments & Ledger">
      {(user) => (
        <PurchasePaymentsContent
          canFinance={hasCrusherPermission(user.permissions, "finance", "create")}
          canSourcing={hasCrusherPermission(user.permissions, "sourcing", "create")}
        />
      )}
    </CrusherShell>
  );
}
