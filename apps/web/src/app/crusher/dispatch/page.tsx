"use client";

import React, { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Plus, Printer, Truck } from "lucide-react";
import {
  CrusherDispatchSlipModal,
  type DispatchSlipData,
} from "@/components/crusher/CrusherDispatchSlipModal";
import {
  CrusherShell,
  hasCrusherPermission,
} from "@/components/crusher/CrusherShell";
import { apiFetch } from "@/lib/api";

interface OrderOption {
  id: string;
  orderNumber: string;
  customer: { id: string; code: string; name: string };
  deliveryLocation: string | null;
  status: string;
  items: Array<{
    id: string;
    materialId: string;
    unitCode: string;
    orderedQty: string;
    fulfilledQty: string;
    approvedRate: string | null;
    rateStatus: string;
    taxPercent: string;
    material: { id: string; code: string; name: string };
  }>;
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
  defaultSellingRate: string;
  unit: { code: string };
}
interface VehicleOption {
  id: string;
  registrationNo: string;
  ownershipType: string;
}

function DispatchContent({ canCreate }: { canCreate: boolean }) {
  const qc = useQueryClient();
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lastCreated, setLastCreated] = useState<DispatchSlipData | null>(null);
  const [showSlip, setShowSlip] = useState(false);

  const [form, setForm] = useState({
    orderId: "",
    orderItemId: "",
    customerId: "",
    dispatchDate: new Date().toISOString().slice(0, 10),
    dispatchTime: new Date().toTimeString().slice(0, 5),
    serialNo: "",
    supplyChallanNo: "",
    fromLocation: "Dipa Crusher Plant",
    vehicleId: "",
    vehicleNumber: "",
    vehicleOwnership: "COMPANY",
    driverName: "",
    measurementMethod: "CUBIC_FEET",
    grossWeight: "",
    tareWeight: "",
    warehouseId: "",
    materialId: "",
    unitCode: "MT",
    loadedQty: "",
    dispatchedQty: "",
    unitRate: "",
    destination: "",
    transportCharges: "0",
    royaltyCharges: "0",
    transitDocNo: "",
    dispatchOperatorName: "",
    remarks: "",
  });

  const ordQ = useQuery({
    queryKey: ["crusher-orders"],
    queryFn: () => apiFetch<{ orders: OrderOption[] }>("/api/v1/crusher/sales/orders"),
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
    queryFn: () => apiFetch<MaterialOption[]>("/api/v1/crusher/config/materials"),
  });
  const fleetQ = useQuery({
    queryKey: ["crusher-fleet-vehicles"],
    queryFn: () =>
      apiFetch<{ vehicles: VehicleOption[] }>("/api/v1/crusher/fleet/overview"),
  });

  const approvedOrders = useMemo(
    () =>
      (ordQ.data?.orders ?? []).filter((o) =>
        ["APPROVED", "PARTIAL_DISPATCH"].includes(o.status)
      ),
    [ordQ.data?.orders]
  );

  const selectedOrder = approvedOrders.find((o) => o.id === form.orderId);

  const dispatchMut = useMutation({
    mutationFn: () =>
      apiFetch<DispatchSlipData>(
        "/api/v1/crusher/sales/dispatches",
        {
          method: "POST",
          body: JSON.stringify({
            orderId: form.orderId || undefined,
            customerId: form.customerId,
            dispatchDate: form.dispatchDate,
            dispatchTime: form.dispatchTime || undefined,
            serialNo: form.serialNo || undefined,
            supplyChallanNo: form.supplyChallanNo || undefined,
            fromLocation: form.fromLocation || undefined,
            vehicleId: form.vehicleId || undefined,
            vehicleNumber: form.vehicleNumber,
            vehicleOwnership: form.vehicleOwnership,
            driverName: form.driverName || undefined,
            measurementMethod: form.measurementMethod,
            ...(isWeightMethod && form.grossWeight ? { grossWeight: form.grossWeight } : {}),
            ...(isWeightMethod && form.tareWeight ? { tareWeight: form.tareWeight } : {}),
            destination: form.destination || undefined,
            transportCharges: form.transportCharges || "0",
            royaltyCharges: form.royaltyCharges || "0",
            transitDocNo: form.transitDocNo || undefined,
            dispatchOperatorName: form.dispatchOperatorName || undefined,
            remarks: form.remarks || undefined,
            items: [
              {
                orderItemId: form.orderItemId || undefined,
                warehouseId: form.warehouseId,
                materialId: form.materialId,
                unitCode: form.unitCode,
                loadedQty: form.loadedQty || form.dispatchedQty,
                dispatchedQty: form.dispatchedQty,
                unitRate: form.unitRate || undefined,
              },
            ],
          }),
        }
      ),
    onSuccess: (res) => {
      setErrorMsg(null);
      setLastCreated(res);
      qc.invalidateQueries({ queryKey: ["crusher-sales-register"] });
      qc.invalidateQueries({ queryKey: ["crusher-orders"] });
      qc.invalidateQueries({ queryKey: ["crusher-inv"] });
    },
    onError: (e: Error) => setErrorMsg(e.message),
  });

  const isWeightMethod = ["DIGITAL_WEIGHBRIDGE", "MANUAL_WEIGHT"].includes(
    form.measurementMethod
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">
          Loading & Truck Dispatch Console
        </h1>
        <p className="text-sm text-slate-500">
          Authoritative gate-exit stock posting: deducts finished goods once, updates approved order fulfilment, and generates Delivery Challan. Works with or without a weighbridge.
        </p>
      </div>

      {errorMsg && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {errorMsg}
        </div>
      )}

      {lastCreated && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0" />
            <span>
              Dispatch <strong>{lastCreated.dispatchNumber}</strong> (Sl. No:{" "}
              <strong>{lastCreated.serialNo || lastCreated.dispatchNumber}</strong> · Supply Challan:{" "}
              <strong>{lastCreated.supplyChallanNo || lastCreated.challanNumber}</strong>) posted cleanly.
            </span>
          </div>
          <button
            onClick={() => setShowSlip(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-800"
          >
            <Printer className="h-3.5 w-3.5" />
            Print Dispatch / Bill Slip
          </button>
        </div>
      )}

      <div className="rounded-2xl border border-slate-200 bg-white p-6 space-y-5">
        <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
          <Truck className="h-5 w-5 text-amber-600" />
          <h2 className="text-base font-semibold text-slate-900">
            1. Order & Customer Selection
          </h2>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <div>
            <label className="block text-xs font-medium text-slate-600">
              Approved Customer Order (Recommended)
            </label>
            <select
              value={form.orderId}
              onChange={(e) => {
                const ord = approvedOrders.find((o) => o.id === e.target.value);
                const firstApprovedItem = ord?.items.find(
                  (i) =>
                    ["AUTO_APPROVED", "APPROVED"].includes(i.rateStatus) &&
                    Number(i.fulfilledQty) < Number(i.orderedQty)
                );
                setForm({
                  ...form,
                  orderId: e.target.value,
                  orderItemId: firstApprovedItem?.id || "",
                  customerId: ord?.customer.id || form.customerId,
                  materialId: firstApprovedItem?.materialId || form.materialId,
                  unitCode: firstApprovedItem?.unitCode || form.unitCode,
                  unitRate: firstApprovedItem?.approvedRate || form.unitRate,
                  destination: ord?.deliveryLocation || form.destination,
                });
              }}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="">Spot / Direct Sale (No Order)</option>
              {approvedOrders.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.orderNumber} — {o.customer.name}
                </option>
              ))}
            </select>
          </div>

          {selectedOrder ? (
            <div>
              <label className="block text-xs font-medium text-slate-600">
                Approved Order Line (Rate Locked)
              </label>
              <select
                value={form.orderItemId}
                onChange={(e) => {
                  const it = selectedOrder.items.find((i) => i.id === e.target.value);
                  setForm({
                    ...form,
                    orderItemId: e.target.value,
                    materialId: it?.materialId || "",
                    unitCode: it?.unitCode || "MT",
                    unitRate: it?.approvedRate || "",
                  });
                }}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="">Select order item...</option>
                {selectedOrder.items.map((it) => (
                  <option key={it.id} value={it.id}>
                    {it.material.name} — Rem{" "}
                    {(Number(it.orderedQty) - Number(it.fulfilledQty)).toFixed(2)}{" "}
                    {it.unitCode} @ ₹{it.approvedRate ?? "Pending"}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <div>
              <label className="block text-xs font-medium text-slate-600">Customer</label>
              <select
                value={form.customerId}
                onChange={(e) => setForm({ ...form, customerId: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="">Select customer...</option>
                {(partyQ.data ?? []).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code} — {c.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-600">Dispatch Date</label>
            <input
              type="date"
              value={form.dispatchDate}
              onChange={(e) => setForm({ ...form, dispatchDate: e.target.value })}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
        </div>

        <div className="border-b border-slate-100 pb-2 pt-2">
          <h2 className="text-base font-semibold text-slate-900">
            2. Vehicle, Driver & Measurement Method
          </h2>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
          <div>
            <label className="block text-xs font-medium text-slate-600">Fleet Vehicle</label>
            <select
              value={form.vehicleId}
              onChange={(e) => {
                const v = (fleetQ.data?.vehicles ?? []).find(
                  (x) => x.id === e.target.value
                );
                setForm({
                  ...form,
                  vehicleId: e.target.value,
                  vehicleNumber: v?.registrationNo || form.vehicleNumber,
                  vehicleOwnership: v?.ownershipType || form.vehicleOwnership,
                });
              }}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="">Customer / External Truck</option>
              {(fleetQ.data?.vehicles ?? []).map((v) => (
                <option key={v.id} value={v.id}>
                  {v.registrationNo} ({v.ownershipType})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600">
              Vehicle Reg. No.
            </label>
            <input
              type="text"
              value={form.vehicleNumber}
              onChange={(e) => setForm({ ...form, vehicleNumber: e.target.value })}
              placeholder="KA-01-HG-4411"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600">Ownership</label>
            <select
              value={form.vehicleOwnership}
              onChange={(e) => setForm({ ...form, vehicleOwnership: e.target.value })}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="COMPANY">Company Vehicle</option>
              <option value="RENTED">Rented Vehicle</option>
              <option value="CUSTOMER">Customer Self Truck</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600">
              Measurement Method
            </label>
            <select
              value={form.measurementMethod}
              onChange={(e) => setForm({ ...form, measurementMethod: e.target.value })}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="CUBIC_FEET">Cubic Feet (CFT)</option>
              <option value="CUBIC_METRE">Cubic Metre (m³)</option>
              <option value="VEHICLE_CAPACITY">Approved Truck Capacity</option>
              <option value="DIGITAL_WEIGHBRIDGE">Digital Weighbridge</option>
              <option value="MANUAL_WEIGHT">Manual Weighment</option>
              <option value="OTHER">Other Verified Method</option>
            </select>
          </div>
        </div>

        {isWeightMethod && (
          <div className="grid grid-cols-2 gap-4 rounded-xl bg-slate-50 p-3 md:grid-cols-3">
            <div>
              <label className="block text-xs font-medium text-slate-600">Gross Weight</label>
              <input
                type="number"
                step="0.01"
                value={form.grossWeight}
                onChange={(e) => setForm({ ...form, grossWeight: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600">Tare Weight</label>
              <input
                type="number"
                step="0.01"
                value={form.tareWeight}
                onChange={(e) => setForm({ ...form, tareWeight: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600">Computed Net</label>
              <div className="mt-2 font-mono text-sm font-bold text-slate-800">
                {form.grossWeight && form.tareWeight
                  ? (Number(form.grossWeight) - Number(form.tareWeight)).toFixed(2)
                  : "—"}
              </div>
            </div>
          </div>
        )}

        <div className="border-b border-slate-100 pb-2 pt-2">
          <h2 className="text-base font-semibold text-slate-900">
            3. Finished Yard Stock & Quantity
          </h2>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-5">
          <div>
            <label className="block text-xs font-medium text-slate-600">Finished Yard</label>
            <select
              value={form.warehouseId}
              onChange={(e) => setForm({ ...form, warehouseId: e.target.value })}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="">Select yard...</option>
              {(whQ.data ?? []).map((w) => (
                <option key={w.id} value={w.id}>
                  {w.code} — {w.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600">Material</label>
            <select
              disabled={Boolean(form.orderItemId)}
              value={form.materialId}
              onChange={(e) => {
                const mat = (matQ.data ?? []).find((m) => m.id === e.target.value);
                setForm({
                  ...form,
                  materialId: e.target.value,
                  unitCode: mat?.unit.code || form.unitCode,
                  unitRate: mat?.defaultSellingRate || form.unitRate,
                });
              }}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-100"
            >
              <option value="">Select material...</option>
              {(matQ.data ?? []).map((m) => (
                <option key={m.id} value={m.id}>
                  {m.code} — {m.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600">
              Dispatched Qty ({form.unitCode})
            </label>
            <input
              type="number"
              step="0.01"
              value={form.dispatchedQty}
              onChange={(e) =>
                setForm({
                  ...form,
                  dispatchedQty: e.target.value,
                  loadedQty: e.target.value,
                })
              }
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600">
              Rate ₹ {form.orderItemId ? "(Locked)" : ""}
            </label>
            <input
              type="number"
              step="0.01"
              disabled={Boolean(form.orderItemId)}
              value={form.unitRate}
              onChange={(e) => setForm({ ...form, unitRate: e.target.value })}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-100"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600">
              Transport / Royalty ₹
            </label>
            <input
              type="number"
              step="0.01"
              value={form.transportCharges}
              onChange={(e) => setForm({ ...form, transportCharges: e.target.value })}
              placeholder="Transport ₹"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
          <input
            type="text"
            placeholder="From (Plant / Quarry)"
            value={form.fromLocation}
            onChange={(e) => setForm({ ...form, fromLocation: e.target.value })}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <input
            type="text"
            placeholder="Delivery destination (A/C Site)"
            value={form.destination}
            onChange={(e) => setForm({ ...form, destination: e.target.value })}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <input
            type="text"
            placeholder="Supply Challan No. (optional auto)"
            value={form.supplyChallanNo}
            onChange={(e) => setForm({ ...form, supplyChallanNo: e.target.value })}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <input
            type="text"
            placeholder="T.P. No. (Transit Pass)"
            value={form.transitDocNo}
            onChange={(e) => setForm({ ...form, transitDocNo: e.target.value })}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <input
            type="text"
            placeholder="Sl. No. (auto e.g. 301)"
            value={form.serialNo}
            onChange={(e) => setForm({ ...form, serialNo: e.target.value })}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <input
            type="text"
            placeholder="Driver name"
            value={form.driverName}
            onChange={(e) => setForm({ ...form, driverName: e.target.value })}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <input
            type="text"
            placeholder="Issuing operator name"
            value={form.dispatchOperatorName}
            onChange={(e) =>
              setForm({ ...form, dispatchOperatorName: e.target.value })
            }
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>

        {canCreate && (
          <div className="flex justify-end pt-2">
            <button
              disabled={dispatchMut.isPending}
              onClick={() => dispatchMut.mutate()}
              className="inline-flex items-center gap-2 rounded-lg bg-amber-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-amber-700"
            >
              <Plus className="h-4 w-4" />
              {dispatchMut.isPending
                ? "Posting Dispatch & Deducting Stock..."
                : "Post Gate Dispatch & Issue Challan"}
            </button>
          </div>
        )}
      </div>

      {showSlip && lastCreated && (
        <CrusherDispatchSlipModal
          slip={lastCreated}
          onClose={() => setShowSlip(false)}
        />
      )}
    </div>
  );
}

export default function CrusherDispatchPage() {
  return (
    <CrusherShell title="Loading & Truck Dispatch">
      {(user) => (
        <DispatchContent
          canCreate={hasCrusherPermission(user.permissions, "dispatches", "create")}
        />
      )}
    </CrusherShell>
  );
}
