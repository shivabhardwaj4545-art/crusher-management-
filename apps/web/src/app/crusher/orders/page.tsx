"use client";

import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, RefreshCw, Tag, Trash2 } from "lucide-react";
import {
  CrusherShell,
  hasCrusherPermission,
} from "@/components/crusher/CrusherShell";
import { CustomerAutocompleteInput } from "@/components/crusher/CustomerAutocompleteInput";
import { apiFetch } from "@/lib/api";

interface OrdersData {
  orders: Array<{
    id: string;
    orderNumber: string;
    orderDate: string;
    deliveryLocation: string | null;
    paymentTerms: string;
    creditCheckStatus: string;
    status: string;
    customer: { id: string; code: string; name: string; creditLimit: string };
    items: Array<{
      id: string;
      unitCode: string;
      orderedQty: string;
      fulfilledQty: string;
      standardRate: string;
      requestedRate: string;
      approvedRate: string | null;
      rateStatus: string;
      material: { id: string; code: string; name: string };
    }>;
  }>;
}

interface PricingData {
  priceLists: Array<{
    id: string;
    name: string;
    customerCategory: string;
    effectiveDate: string;
    isActive: boolean;
    items: Array<{
      id: string;
      unitCode: string;
      standardRate: string;
      minimumRate: string;
      taxPercent: string;
      material: { id: string; code: string; name: string };
    }>;
  }>;
  rules: Array<{
    id: string;
    ruleName: string;
    approvalMode: string;
    maxAutoDiscountPct: string;
    isActive: boolean;
  }>;
}

interface PartyOption {
  id: string;
  code: string;
  name: string;
  isCustomer: boolean;
}
interface MaterialOption {
  id: string;
  code: string;
  name: string;
  canSell: boolean;
  classification: string;
  defaultSellingRate: string;
  tripSellingRate: string;
  unit: { code: string };
}

function OrdersContent({
  canCreate,
  canManage,
}: {
  canCreate: boolean;
  canManage: boolean;
}) {
  const qc = useQueryClient();
  const [modal, setModal] = useState<null | "order" | "pricelist">(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [orderForm, setOrderForm] = useState({
    customerId: "",
    customerName: "",
    orderDate: new Date().toISOString().slice(0, 10),
    deliveryLocation: "",
    paymentTerms: "CREDIT",
    salesOperatorName: "",
    remarks: "",
  });
  const [orderItems, setOrderItems] = useState([
    { materialId: "", unitCode: "CM", orderedQty: "", requestedRate: "", reason: "" },
  ]);

  const [plForm, setPlForm] = useState({
    name: "",
    customerCategory: "ALL",
    effectiveDate: new Date().toISOString().slice(0, 10),
    materialId: "",
    unitCode: "CM",
    standardRate: "",
    minimumRate: "",
    taxPercent: "5",
  });

  const ordQ = useQuery({
    queryKey: ["crusher-orders"],
    queryFn: () => apiFetch<OrdersData>("/api/v1/crusher/sales/orders"),
  });
  const pricingQ = useQuery({
    queryKey: ["crusher-pricing"],
    queryFn: () => apiFetch<PricingData>("/api/v1/crusher/sales/pricing"),
  });
  const partyQ = useQuery({
    queryKey: ["parties-customers"],
    queryFn: () => apiFetch<PartyOption[]>("/api/v1/parties?type=CUSTOMER"),
  });
  const matQ = useQuery({
    queryKey: ["crusher-materials-list"],
    queryFn: () => apiFetch<MaterialOption[]>("/api/v1/crusher-master/materials"),
  });

  const sellMaterials = (matQ.data ?? []).filter(
    (m) => m.canSell || m.classification === "FINISHED_GOOD"
  );

  const createOrderMut = useMutation({
    mutationFn: () =>
      apiFetch("/api/v1/crusher/sales/orders", {
        method: "POST",
        body: JSON.stringify({
          customerId: orderForm.customerId || undefined,
          customerName: orderForm.customerName.trim() || undefined,
          orderDate: orderForm.orderDate,
          deliveryLocation: orderForm.deliveryLocation || undefined,
          paymentTerms: orderForm.paymentTerms,
          salesOperatorName: orderForm.salesOperatorName || undefined,
          remarks: orderForm.remarks || undefined,
          items: orderItems,
        }),
      }),
    onSuccess: () => {
      setModal(null);
      setErrorMsg(null);
      setOrderForm({
        customerId: "",
        customerName: "",
        orderDate: new Date().toISOString().slice(0, 10),
        deliveryLocation: "",
        paymentTerms: "CREDIT",
        salesOperatorName: "",
        remarks: "",
      });
      qc.invalidateQueries({ queryKey: ["crusher-orders"] });
      qc.invalidateQueries({ queryKey: ["parties-customers"] });
    },
    onError: (e: Error) => setErrorMsg(e.message),
  });

  const createPlMut = useMutation({
    mutationFn: () =>
      apiFetch("/api/v1/crusher/sales/price-lists", {
        method: "POST",
        body: JSON.stringify({
          name: plForm.name,
          customerCategory: plForm.customerCategory,
          effectiveDate: plForm.effectiveDate,
          items: [
            {
              materialId: plForm.materialId,
              unitCode: plForm.unitCode,
              standardRate: plForm.standardRate,
              minimumRate: plForm.minimumRate || "0",
              taxPercent: plForm.taxPercent || "0",
            },
          ],
        }),
      }),
    onSuccess: () => {
      setModal(null);
      setErrorMsg(null);
      qc.invalidateQueries({ queryKey: ["crusher-pricing"] });
    },
    onError: (e: Error) => setErrorMsg(e.message),
  });

  const orders = ordQ.data?.orders ?? [];
  const activeRule = (pricingQ.data?.rules ?? []).find((r) => r.isActive);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Customer Orders & Standard Pricing
          </h1>
          <p className="text-sm text-slate-500">
            Create multi-material customer orders against standard price lists. Discounts or custom rates trigger controlled Rate Approvals before dispatch.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canManage && (
            <button
              onClick={() => setModal("pricelist")}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              <Tag className="h-4 w-4" />
              New Price List
            </button>
          )}
          {canCreate && (
            <button
              onClick={() => setModal("order")}
              className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-amber-700"
            >
              <Plus className="h-4 w-4" />
              New Customer Order
            </button>
          )}
          <button
            onClick={() => {
              ordQ.refetch();
              pricingQ.refetch();
            }}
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

      {activeRule && (
        <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs text-slate-700">
          Active Pricing Policy: <strong>{activeRule.ruleName}</strong> · Mode:{" "}
          <span className="font-mono">{activeRule.approvalMode}</span> · Max Auto Discount:{" "}
          <span className="font-mono">{activeRule.maxAutoDiscountPct}%</span>
        </div>
      )}

      {/* Standard Price List Strip */}
      {(pricingQ.data?.priceLists ?? []).length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <h2 className="text-sm font-semibold text-slate-800 mb-3">
            Active Standard Price List
          </h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
            {pricingQ.data!.priceLists[0].items.map((item) => (
              <div
                key={item.id}
                className="rounded-lg border border-slate-100 bg-slate-50 p-3"
              >
                <div className="text-xs font-medium text-slate-600 truncate">
                  {item.material.name}
                </div>
                <div className="mt-1 text-base font-bold text-slate-900">
                  ₹{Number(item.standardRate).toLocaleString("en-IN")} / {item.unitCode}
                </div>
                <div className="text-[11px] text-slate-500">
                  Min Floor: ₹{Number(item.minimumRate).toLocaleString("en-IN")} · Tax {item.taxPercent}%
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Orders Table */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
        <div className="border-b border-slate-200 px-4 py-3">
          <h2 className="text-sm font-semibold text-slate-800">
            Customer Orders & Fulfilment Progress
          </h2>
        </div>
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">Order # / Date</th>
              <th className="px-4 py-3">Customer / Site</th>
              <th className="px-4 py-3">Materials & Approved Rates</th>
              <th className="px-4 py-3">Fulfilment</th>
              <th className="px-4 py-3">Credit / Terms</th>
              <th className="px-4 py-3">Order Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {orders.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                  No customer orders created yet.
                </td>
              </tr>
            ) : (
              orders.map((o) => (
                <tr key={o.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3">
                    <div className="font-semibold text-slate-900">{o.orderNumber}</div>
                    <div className="text-xs text-slate-500">{o.orderDate.slice(0, 10)}</div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-medium text-slate-900">{o.customer.name}</div>
                    <div className="text-xs text-slate-500">
                      {o.deliveryLocation || "Ex-Crusher Yard"}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-xs space-y-1">
                    {o.items.map((item) => (
                      <div key={item.id}>
                        <span className="font-medium">{item.material.name}</span>:{" "}
                        <span className="font-mono">
                          Req ₹{item.requestedRate}
                        </span>{" "}
                        {item.approvedRate ? (
                          <span className="text-emerald-700 font-semibold">
                            (Locked ₹{item.approvedRate}/{item.unitCode})
                          </span>
                        ) : (
                          <span className="text-amber-700 font-medium">
                            ({item.rateStatus})
                          </span>
                        )}
                      </div>
                    ))}
                  </td>
                  <td className="px-4 py-3 text-xs font-mono">
                    {o.items.map((item) => (
                      <div key={item.id}>
                        {Number(item.fulfilledQty)} / {Number(item.orderedQty)} {item.unitCode}
                      </div>
                    ))}
                  </td>
                  <td className="px-4 py-3 text-xs">
                    <div>{o.paymentTerms}</div>
                    <span
                      className={
                        o.creditCheckStatus === "EXCEEDS_LIMIT"
                          ? "text-red-600 font-medium"
                          : "text-slate-500"
                      }
                    >
                      {o.creditCheckStatus}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${
                        o.status === "APPROVED" || o.status === "FULFILLED"
                          ? "bg-emerald-100 text-emerald-700"
                          : o.status === "PENDING_RATE_APPROVAL"
                          ? "bg-amber-100 text-amber-800"
                          : "bg-blue-100 text-blue-700"
                      }`}
                    >
                      {o.status}
                    </span>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* New Customer Order Modal */}
      {modal === "order" && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 overflow-y-auto">
          <div className="w-full max-w-3xl rounded-2xl bg-white p-6 shadow-xl space-y-4 my-8">
            <h3 className="text-lg font-bold text-slate-900">Create Customer Order</h3>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
              <div>
                <label className="block text-xs font-medium text-slate-600">Customer</label>
                <div className="mt-1">
                  <CustomerAutocompleteInput
                    customers={partyQ.data ?? []}
                    selectedCustomerId={orderForm.customerId}
                    value={orderForm.customerName}
                    onChange={({ customerId, customerName }) =>
                      setOrderForm({ ...orderForm, customerId, customerName })
                    }
                    placeholder="Type initials or customer name..."
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600">Order Date</label>
                <input
                  type="date"
                  value={orderForm.orderDate}
                  onChange={(e) =>
                    setOrderForm({ ...orderForm, orderDate: e.target.value })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600">Payment Terms</label>
                <select
                  value={orderForm.paymentTerms}
                  onChange={(e) =>
                    setOrderForm({ ...orderForm, paymentTerms: e.target.value })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="CREDIT">Credit</option>
                  <option value="CASH">Cash</option>
                  <option value="UPI">UPI</option>
                  <option value="ADVANCE">Advance</option>
                </select>
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs font-medium text-slate-600">
                  Delivery Site / Location
                </label>
                <input
                  type="text"
                  value={orderForm.deliveryLocation}
                  onChange={(e) =>
                    setOrderForm({ ...orderForm, deliveryLocation: e.target.value })
                  }
                  placeholder="Project / Yard address..."
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600">
                  Sales Operator
                </label>
                <input
                  type="text"
                  value={orderForm.salesOperatorName}
                  onChange={(e) =>
                    setOrderForm({ ...orderForm, salesOperatorName: e.target.value })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase text-slate-600">
                  Order Material Lines
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setOrderItems([
                      ...orderItems,
                      {
                        materialId: "",
                        unitCode: "CM",
                        orderedQty: "",
                        requestedRate: "",
                        reason: "",
                      },
                    ])
                  }
                  className="text-xs font-medium text-amber-700 hover:underline"
                >
                  + Add Material
                </button>
              </div>
              {orderItems.map((line, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                  <select
                    value={line.materialId}
                    onChange={(e) => {
                      const mat = sellMaterials.find((m) => m.id === e.target.value);
                      const next = [...orderItems];
                      next[idx].materialId = e.target.value;
                      if (mat) {
                        const u = mat.unit.code === "TRIP" ? "TRIP" : "CM";
                        next[idx].unitCode = u;
                        next[idx].requestedRate =
                          u === "TRIP"
                            ? mat.tripSellingRate ?? mat.defaultSellingRate
                            : mat.defaultSellingRate;
                      }
                      setOrderItems(next);
                    }}
                    className="col-span-4 rounded border border-slate-300 px-2 py-1.5 text-xs"
                  >
                    <option value="">Material...</option>
                    {sellMaterials.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.code} — {m.name} (CM ₹{m.defaultSellingRate} · TRIP ₹{m.tripSellingRate ?? "0"})
                      </option>
                    ))}
                  </select>
                  <select
                    value={line.unitCode === "TRIP" ? "TRIP" : "CM"}
                    onChange={(e) => {
                      const nextUnit = e.target.value;
                      const mat = sellMaterials.find((m) => m.id === line.materialId);
                      const next = [...orderItems];
                      next[idx].unitCode = nextUnit;
                      if (mat) {
                        next[idx].requestedRate =
                          nextUnit === "TRIP"
                            ? mat.tripSellingRate ?? "0"
                            : mat.defaultSellingRate;
                      }
                      setOrderItems(next);
                    }}
                    className="col-span-1 rounded border border-slate-300 bg-white px-1.5 py-1.5 text-xs font-semibold"
                  >
                    <option value="CM">CM</option>
                    <option value="TRIP">TRIP</option>
                  </select>
                  <input
                    type="number"
                    placeholder="Qty"
                    value={line.orderedQty}
                    onChange={(e) => {
                      const next = [...orderItems];
                      next[idx].orderedQty = e.target.value;
                      setOrderItems(next);
                    }}
                    className="col-span-2 rounded border border-slate-300 px-2 py-1.5 text-xs"
                  />
                  <input
                    type="number"
                    placeholder="Req ₹ Rate"
                    value={line.requestedRate}
                    onChange={(e) => {
                      const next = [...orderItems];
                      next[idx].requestedRate = e.target.value;
                      setOrderItems(next);
                    }}
                    className="col-span-2 rounded border border-slate-300 px-2 py-1.5 text-xs"
                  />
                  <input
                    type="text"
                    placeholder="Rate discount reason..."
                    value={line.reason}
                    onChange={(e) => {
                      const next = [...orderItems];
                      next[idx].reason = e.target.value;
                      setOrderItems(next);
                    }}
                    className="col-span-2 rounded border border-slate-300 px-2 py-1.5 text-xs"
                  />
                  <div className="col-span-1 text-right">
                    {orderItems.length > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          setOrderItems(orderItems.filter((_, i) => i !== idx))
                        }
                        className="text-red-500"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <div className="flex justify-end gap-2">
              <button
                onClick={() => setModal(null)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm text-slate-700"
              >
                Cancel
              </button>
              <button
                disabled={createOrderMut.isPending}
                onClick={() => createOrderMut.mutate()}
                className="rounded-lg bg-amber-600 px-4 py-2 text-sm font-medium text-white hover:bg-amber-700"
              >
                {createOrderMut.isPending ? "Saving..." : "Submit Order"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Price List Modal */}
      {modal === "pricelist" && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl space-y-4">
            <h3 className="text-lg font-bold text-slate-900">Publish Standard Price List</h3>
            <div className="space-y-3">
              <input
                type="text"
                placeholder="Price List Name (e.g. Retail Rate Card Dec 2026)"
                value={plForm.name}
                onChange={(e) => setPlForm({ ...plForm, name: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <select
                value={plForm.materialId}
                onChange={(e) => {
                  const mat = sellMaterials.find((m) => m.id === e.target.value);
                  setPlForm({
                    ...plForm,
                    materialId: e.target.value,
                    unitCode: mat?.unit.code || "CM",
                  });
                }}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="">Select material...</option>
                {sellMaterials.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.code} — {m.name}
                  </option>
                ))}
              </select>
              <div className="grid grid-cols-2 gap-3">
                <input
                  type="number"
                  placeholder="Standard Rate (₹)"
                  value={plForm.standardRate}
                  onChange={(e) => setPlForm({ ...plForm, standardRate: e.target.value })}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <input
                  type="number"
                  placeholder="Min Floor Rate (₹)"
                  value={plForm.minimumRate}
                  onChange={(e) => setPlForm({ ...plForm, minimumRate: e.target.value })}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setModal(null)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm text-slate-700"
              >
                Cancel
              </button>
              <button
                disabled={createPlMut.isPending}
                onClick={() => createPlMut.mutate()}
                className="rounded-lg bg-amber-600 px-4 py-2 text-sm font-medium text-white hover:bg-amber-700"
              >
                Save Price List
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function CrusherOrdersPage() {
  return (
    <CrusherShell title="Customer Orders & Pricing">
      {(user) => (
        <OrdersContent
          canCreate={hasCrusherPermission(user.permissions, "orders", "create")}
          canManage={hasCrusherPermission(user.permissions, "orders", "manage")}
        />
      )}
    </CrusherShell>
  );
}
