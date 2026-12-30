"use client";

import React, { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FileText, Plus, Printer, RefreshCw, RotateCcw } from "lucide-react";
import {
  CrusherShell,
  hasCrusherPermission,
} from "@/components/crusher/CrusherShell";
import { apiFetch } from "@/lib/api";
import { invalidateCrusherGroups } from "@/lib/crusher-invalidate";

interface SalesBillingData {
  dispatches: Array<{
    id: string;
    dispatchNumber: string;
    challanNumber: string;
    dispatchDate: string;
    vehicleNumber: string;
    status: string;
    invoicedFlag: boolean;
    transportCharges: string;
    customer: { id: string; code: string; name: string };
    items: Array<{
      id: string;
      dispatchedQty: string;
      unitCode: string;
      approvedRate: string;
      totalLineAmount: string;
      material: { code: string; name: string };
    }>;
  }>;
  invoices: Array<{
    id: string;
    invoiceNumber: string;
    invoiceType: string;
    customerName: string;
    billingAddress: string | null;
    deliveryAddress: string | null;
    customerGstin: string | null;
    vehicleNumbers: string | null;
    subtotal: string;
    transportCharges: string;
    royaltyCharges: string;
    taxAmount: string;
    totalAmount: string;
    paidAmount: string;
    status: string;
    createdAt: string;
    taxConfig: { code: string; name: string; ratePercent: string };
    items: Array<{
      id: string;
      description: string;
      quantity: string;
      unitCode: string;
      unitRate: string;
      taxableAmount: string;
      taxAmount: string;
      lineTotal: string;
    }>;
  }>;
  returns: Array<{
    id: string;
    returnNumber: string;
    creditNoteNumber: string;
    returnedQty: string;
    unitCode: string;
    totalCreditAmount: string;
    reason: string;
    createdAt: string;
    customer: { name: string };
    material: { name: string };
  }>;
}

interface TaxConfigOption {
  id: string;
  code: string;
  name: string;
  ratePercent: string;
}
interface WarehouseOption {
  id: string;
  code: string;
  name: string;
}
interface PartyOption {
  id: string;
  code: string;
  name: string;
}
interface MaterialOption {
  id: string;
  code: string;
  name: string;
  unit: { code: string };
}

function InvoicesContent({
  canCreate,
  canManage,
}: {
  canCreate: boolean;
  canManage: boolean;
}) {
  const qc = useQueryClient();
  const [selectedDispatchIds, setSelectedDispatchIds] = useState<string[]>([]);
  const [showGenModal, setShowGenModal] = useState(false);
  const [showReturnModal, setShowReturnModal] = useState(false);
  const [previewInv, setPreviewInv] = useState<SalesBillingData["invoices"][number] | null>(
    null
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [invConfig, setInvConfig] = useState({
    sequenceCode: "DEFAULT",
    taxConfigId: "",
    invoiceType: "TAX_INVOICE",
    paymentTerms: "Due on receipt",
  });

  const [retForm, setRetForm] = useState({
    customerId: "",
    warehouseId: "",
    materialId: "",
    unitCode: "CM",
    returnedQty: "",
    unitRate: "",
    taxPercent: "0",
    restockInventory: true,
    reason: "",
  });

  const regQ = useQuery({
    queryKey: ["crusher-sales-register"],
    queryFn: () => apiFetch<SalesBillingData>("/api/v1/crusher/sales/register"),
  });
  const taxQ = useQuery({
    queryKey: ["tax-configs"],
    queryFn: () => apiFetch<TaxConfigOption[]>("/api/v1/finance/tax-configs"),
  });
  const whQ = useQuery({
    queryKey: ["warehouses"],
    queryFn: () => apiFetch<WarehouseOption[]>("/api/v1/inventory/warehouses"),
  });
  const partyQ = useQuery({
    queryKey: ["parties-customers"],
    queryFn: () => apiFetch<PartyOption[]>("/api/v1/parties?type=CUSTOMER"),
  });
  const matQ = useQuery({
    queryKey: ["crusher-materials-list"],
    queryFn: () => apiFetch<MaterialOption[]>("/api/v1/crusher-master/materials"),
  });

  const uninvoicedDispatches = useMemo(
    () =>
      (regQ.data?.dispatches ?? []).filter(
        (d) => !d.invoicedFlag && d.status !== "CANCELLED"
      ),
    [regQ.data?.dispatches]
  );

  const genInvoiceMut = useMutation({
    mutationFn: () =>
      apiFetch("/api/v1/crusher/sales/invoices/from-dispatches", {
        method: "POST",
        body: JSON.stringify({
          dispatchIds: selectedDispatchIds,
          sequenceCode: invConfig.sequenceCode,
          taxConfigId: invConfig.taxConfigId || taxQ.data?.[0]?.id,
          invoiceType: invConfig.invoiceType,
          paymentTerms: invConfig.paymentTerms,
        }),
      }),
    onSuccess: () => {
      setShowGenModal(false);
      setSelectedDispatchIds([]);
      setErrorMsg(null);
      invalidateCrusherGroups(qc, ["sales", "ledger", "dashboard"]);
    },
    onError: (e: Error) => setErrorMsg(e.message),
  });

  const cancelInvMut = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      apiFetch(`/api/v1/crusher/sales/invoices/${id}/cancel`, {
        method: "POST",
        body: JSON.stringify({ reason }),
      }),
    onSuccess: () => {
      setErrorMsg(null);
      invalidateCrusherGroups(qc, ["sales", "ledger", "dashboard"]);
    },
    onError: (e: Error) => setErrorMsg(e.message),
  });

  const returnMut = useMutation({
    mutationFn: () =>
      apiFetch("/api/v1/crusher/sales/returns", {
        method: "POST",
        body: JSON.stringify(retForm),
      }),
    onSuccess: () => {
      setShowReturnModal(false);
      setErrorMsg(null);
      invalidateCrusherGroups(qc, ["sales", "ledger", "inventory", "dashboard"]);
    },
    onError: (e: Error) => setErrorMsg(e.message),
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Invoices, Delivery Challans & Sales Returns
          </h1>
          <p className="text-sm text-slate-500">
            Consolidate one or more truck dispatches into sequential Tax Invoices / Bills of Supply without duplicate stock deduction, print A4 invoices, or record Sales Returns.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canCreate && (
            <>
              <button
                onClick={() => setShowReturnModal(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                <RotateCcw className="h-4 w-4" />
                Sales Return / Credit Note
              </button>
              <button
                disabled={selectedDispatchIds.length === 0}
                onClick={() => setShowGenModal(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-amber-700 disabled:opacity-40"
              >
                <Plus className="h-4 w-4" />
                Generate Invoice ({selectedDispatchIds.length} Selected)
              </button>
            </>
          )}
          <button
            onClick={() => regQ.refetch()}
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

      {/* Uninvoiced Dispatches Ready for Billing */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
        <div className="border-b border-slate-200 px-4 py-3">
          <h2 className="text-sm font-semibold text-slate-800">
            Uninvoiced Dispatches (Select Same-Customer Trips to Generate Consolidated or Individual Invoice)
          </h2>
        </div>
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-500">
            <tr>
              <th className="px-4 py-2.5 w-10">Pick</th>
              <th className="px-4 py-2.5">Dispatch / Challan #</th>
              <th className="px-4 py-2.5">Customer</th>
              <th className="px-4 py-2.5">Truck</th>
              <th className="px-4 py-2.5">Items</th>
              <th className="px-4 py-2.5 text-right">Dispatch Value</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {uninvoicedDispatches.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-6 text-center text-slate-400">
                  All active dispatches have been invoiced.
                </td>
              </tr>
            ) : (
              uninvoicedDispatches.map((d) => {
                const checked = selectedDispatchIds.includes(d.id);
                const val =
                  d.items.reduce((s, i) => s + Number(i.totalLineAmount), 0) +
                  Number(d.transportCharges);
                return (
                  <tr key={d.id} className={checked ? "bg-amber-50/50" : ""}>
                    <td className="px-4 py-2.5">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) =>
                          setSelectedDispatchIds(
                            e.target.checked
                              ? [...selectedDispatchIds, d.id]
                              : selectedDispatchIds.filter((x) => x !== d.id)
                          )
                        }
                      />
                    </td>
                    <td className="px-4 py-2.5 font-medium text-slate-900">
                      {d.dispatchNumber} <span className="text-xs text-slate-500">({d.challanNumber})</span>
                    </td>
                    <td className="px-4 py-2.5">{d.customer.name}</td>
                    <td className="px-4 py-2.5 text-xs font-mono">{d.vehicleNumber}</td>
                    <td className="px-4 py-2.5 text-xs">
                      {d.items.map((i) => (
                        <span key={i.id} className="mr-2">
                          {i.material.name} ({i.dispatchedQty} {i.unitCode})
                        </span>
                      ))}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono font-semibold">
                      ₹{val.toLocaleString("en-IN")}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Issued Invoices Table */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
        <div className="border-b border-slate-200 px-4 py-3">
          <h2 className="text-sm font-semibold text-slate-800">
            Invoice Register (Issued Invoices Are Immutable — Cancellation Requires Manager Authorization)
          </h2>
        </div>
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">Invoice # / Type</th>
              <th className="px-4 py-3">Customer / Trucks</th>
              <th className="px-4 py-3 text-right">Taxable + Freight</th>
              <th className="px-4 py-3 text-right">Tax</th>
              <th className="px-4 py-3 text-right">Total / Paid</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {(regQ.data?.invoices ?? []).map((inv) => (
              <tr key={inv.id} className="hover:bg-slate-50">
                <td className="px-4 py-3">
                  <div className="font-semibold text-slate-900">{inv.invoiceNumber}</div>
                  <div className="text-xs text-slate-500">{inv.invoiceType}</div>
                </td>
                <td className="px-4 py-3">
                  <div className="font-medium text-slate-900">{inv.customerName}</div>
                  <div className="text-xs text-slate-500">{inv.vehicleNumbers || "—"}</div>
                </td>
                <td className="px-4 py-3 text-right font-mono">
                  ₹
                  {(
                    Number(inv.subtotal) +
                    Number(inv.transportCharges) +
                    Number(inv.royaltyCharges)
                  ).toLocaleString("en-IN")}
                </td>
                <td className="px-4 py-3 text-right font-mono text-slate-600">
                  ₹{Number(inv.taxAmount).toLocaleString("en-IN")}
                </td>
                <td className="px-4 py-3 text-right font-mono font-semibold">
                  ₹{Number(inv.totalAmount).toLocaleString("en-IN")}
                  <div className="text-[11px] font-normal text-emerald-700">
                    Paid: ₹{Number(inv.paidAmount).toLocaleString("en-IN")}
                  </div>
                </td>
                <td className="px-4 py-3">
                  <span
                    className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${
                      inv.status === "PAID"
                        ? "bg-emerald-100 text-emerald-700"
                        : inv.status === "CANCELLED"
                        ? "bg-red-100 text-red-700"
                        : "bg-amber-100 text-amber-800"
                    }`}
                  >
                    {inv.status}
                  </span>
                </td>
                <td className="px-4 py-3 text-right space-x-2">
                  <button
                    onClick={() => setPreviewInv(inv)}
                    className="inline-flex items-center gap-1 rounded border border-slate-200 px-2.5 py-1 text-xs text-slate-700 hover:bg-slate-100"
                  >
                    <FileText className="h-3.5 w-3.5" />
                    A4 Print
                  </button>
                  {canManage && inv.status !== "CANCELLED" && Number(inv.paidAmount) === 0 && (
                    <button
                      onClick={() =>
                        cancelInvMut.mutate({
                          id: inv.id,
                          reason: "Manager authorized cancellation",
                        })
                      }
                      className="rounded border border-red-200 px-2 py-1 text-xs text-red-700 hover:bg-red-50"
                    >
                      Cancel
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Sales Returns & Credit Notes */}
      {(regQ.data?.returns ?? []).length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
          <div className="border-b border-slate-200 px-4 py-3">
            <h2 className="text-sm font-semibold text-slate-800">
              Sales Returns & Credit Notes
            </h2>
          </div>
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-500">
              <tr>
                <th className="px-4 py-2.5">Return / Credit Note</th>
                <th className="px-4 py-2.5">Customer / Material</th>
                <th className="px-4 py-2.5 text-right">Qty</th>
                <th className="px-4 py-2.5 text-right">Credit Amount</th>
                <th className="px-4 py-2.5">Reason</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {regQ.data!.returns.map((r) => (
                <tr key={r.id}>
                  <td className="px-4 py-2.5 font-medium">
                    {r.returnNumber} / <span className="text-xs text-slate-500">{r.creditNoteNumber}</span>
                  </td>
                  <td className="px-4 py-2.5">
                    {r.customer.name} — {r.material.name}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono">
                    {r.returnedQty} {r.unitCode}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono font-semibold text-red-700">
                    ₹{Number(r.totalCreditAmount).toLocaleString("en-IN")}
                  </td>
                  <td className="px-4 py-2.5 text-xs text-slate-600">{r.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Generate Invoice Modal */}
      {showGenModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl space-y-4">
            <h3 className="text-lg font-bold text-slate-900">
              Issue Invoice From {selectedDispatchIds.length} Dispatch(es)
            </h3>
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-600">Document Type</label>
                <select
                  value={invConfig.invoiceType}
                  onChange={(e) =>
                    setInvConfig({ ...invConfig, invoiceType: e.target.value })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="TAX_INVOICE">Tax Invoice</option>
                  <option value="BILL_OF_SUPPLY">Bill of Supply</option>
                  <option value="PROFORMA">Proforma Invoice</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600">Tax Rule</label>
                <select
                  value={invConfig.taxConfigId || taxQ.data?.[0]?.id || ""}
                  onChange={(e) =>
                    setInvConfig({ ...invConfig, taxConfigId: e.target.value })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  {(taxQ.data ?? []).map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.code} — {t.name} ({t.ratePercent}%)
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600">Payment Terms</label>
                <input
                  type="text"
                  value={invConfig.paymentTerms}
                  onChange={(e) =>
                    setInvConfig({ ...invConfig, paymentTerms: e.target.value })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setShowGenModal(false)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm"
              >
                Cancel
              </button>
              <button
                disabled={genInvoiceMut.isPending}
                onClick={() => genInvoiceMut.mutate()}
                className="rounded-lg bg-amber-600 px-4 py-2 text-sm font-medium text-white hover:bg-amber-700"
              >
                {genInvoiceMut.isPending ? "Generating..." : "Confirm & Issue"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* A4 Printable Invoice Preview Modal */}
      {previewInv && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 overflow-y-auto">
          <div className="w-full max-w-3xl rounded-2xl bg-white p-8 shadow-2xl space-y-5 my-8">
            <div className="flex items-start justify-between border-b border-slate-200 pb-4">
              <div>
                <h2 className="text-xl font-bold text-slate-900">
                  {previewInv.invoiceType.replace("_", " ")} — {previewInv.invoiceNumber}
                </h2>
                <p className="text-xs text-slate-500">
                  Date: {previewInv.createdAt.slice(0, 10)} · Vehicles:{" "}
                  {previewInv.vehicleNumbers || "—"}
                </p>
              </div>
              <div className="flex gap-2 print:hidden">
                <button
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white"
                >
                  <Printer className="h-3.5 w-3.5" />
                  Print A4
                </button>
                <button
                  onClick={() => setPreviewInv(null)}
                  className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                >
                  Close
                </button>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4 text-xs">
              <div>
                <div className="font-semibold text-slate-500 uppercase">Billed To</div>
                <div className="mt-1 font-bold text-slate-900">{previewInv.customerName}</div>
                <div className="text-slate-600">{previewInv.billingAddress || "—"}</div>
                {previewInv.customerGstin && (
                  <div className="text-slate-600">GSTIN: {previewInv.customerGstin}</div>
                )}
              </div>
              <div>
                <div className="font-semibold text-slate-500 uppercase">Delivery Site</div>
                <div className="mt-1 text-slate-700">{previewInv.deliveryAddress || "Ex-Crusher"}</div>
              </div>
            </div>
            <table className="w-full text-xs border border-slate-200">
              <thead className="bg-slate-50">
                <tr>
                  <th className="p-2 text-left">Description</th>
                  <th className="p-2 text-right">Qty</th>
                  <th className="p-2 text-right">Rate</th>
                  <th className="p-2 text-right">Taxable</th>
                  <th className="p-2 text-right">Tax</th>
                  <th className="p-2 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {previewInv.items.map((item) => (
                  <tr key={item.id}>
                    <td className="p-2">{item.description}</td>
                    <td className="p-2 text-right font-mono">
                      {item.quantity} {item.unitCode}
                    </td>
                    <td className="p-2 text-right font-mono">₹{item.unitRate}</td>
                    <td className="p-2 text-right font-mono">₹{item.taxableAmount}</td>
                    <td className="p-2 text-right font-mono">₹{item.taxAmount}</td>
                    <td className="p-2 text-right font-mono font-semibold">
                      ₹{item.lineTotal}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="flex justify-end text-sm">
              <div className="w-64 space-y-1">
                <div className="flex justify-between">
                  <span className="text-slate-500">Material Subtotal:</span>
                  <span className="font-mono">₹{previewInv.subtotal}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Transport & Royalty:</span>
                  <span className="font-mono">
                    ₹{(Number(previewInv.transportCharges) + Number(previewInv.royaltyCharges)).toFixed(2)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Tax ({previewInv.taxConfig.code}):</span>
                  <span className="font-mono">₹{previewInv.taxAmount}</span>
                </div>
                <div className="flex justify-between border-t border-slate-200 pt-1 font-bold text-base">
                  <span>Grand Total:</span>
                  <span className="font-mono">₹{previewInv.totalAmount}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Sales Return Modal */}
      {showReturnModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl space-y-4">
            <h3 className="text-lg font-bold text-slate-900">
              Record Sales Return & Credit Note
            </h3>
            <div className="space-y-3">
              <select
                value={retForm.customerId}
                onChange={(e) => setRetForm({ ...retForm, customerId: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="">Select customer...</option>
                {(partyQ.data ?? []).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code} — {c.name}
                  </option>
                ))}
              </select>
              <select
                value={retForm.warehouseId}
                onChange={(e) => setRetForm({ ...retForm, warehouseId: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="">Restock yard...</option>
                {(whQ.data ?? []).map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.code} — {w.name}
                  </option>
                ))}
              </select>
              <select
                value={retForm.materialId}
                onChange={(e) => {
                  const m = (matQ.data ?? []).find((x) => x.id === e.target.value);
                  setRetForm({
                    ...retForm,
                    materialId: e.target.value,
                    unitCode: m?.unit.code || "CM",
                  });
                }}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="">Returned material...</option>
                {(matQ.data ?? []).map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.code} — {m.name}
                  </option>
                ))}
              </select>
              <div className="grid grid-cols-2 gap-3">
                <input
                  type="number"
                  placeholder="Returned Qty"
                  value={retForm.returnedQty}
                  onChange={(e) => setRetForm({ ...retForm, returnedQty: e.target.value })}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <input
                  type="number"
                  placeholder="Rate (₹)"
                  value={retForm.unitRate}
                  onChange={(e) => setRetForm({ ...retForm, unitRate: e.target.value })}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <textarea
                rows={2}
                placeholder="Return reason..."
                value={retForm.reason}
                onChange={(e) => setRetForm({ ...retForm, reason: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setShowReturnModal(false)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm"
              >
                Cancel
              </button>
              <button
                disabled={returnMut.isPending}
                onClick={() => returnMut.mutate()}
                className="rounded-lg bg-amber-600 px-4 py-2 text-sm font-medium text-white hover:bg-amber-700"
              >
                Post Return & Credit Note
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function CrusherInvoicesPage() {
  return (
    <CrusherShell title="Invoices, Challans & Returns">
      {(user) => (
        <InvoicesContent
          canCreate={hasCrusherPermission(user.permissions, "billing", "create")}
          canManage={hasCrusherPermission(user.permissions, "billing", "manage")}
        />
      )}
    </CrusherShell>
  );
}
