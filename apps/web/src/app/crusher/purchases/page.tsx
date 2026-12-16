"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2,
  PackageCheck,
  Plus,
  ShoppingCart,
  Truck,
} from "lucide-react";
import {
  CrusherShell,
  hasCrusherPermission,
} from "@/components/crusher/CrusherShell";
import { apiFetch } from "@/lib/api";

interface SourcingOverviewResponse {
  todayDate: string;
  summary: {
    todayRecordsCount: number;
    todayPurchaseValue: string;
    todayReceivedQty: string;
    todayOwnSourceQty: string;
    totalRecords: number;
    openInvoicesCount: number;
    outstandingPayable: string;
  };
  records: Array<{
    id: string;
    referenceNo: string;
    sourcingMode: string;
    procurementType: string;
    status: string;
    isNonStockExpense: boolean;
    purchaseDate: string;
    vehicleNumber: string | null;
    driverName: string | null;
    totalAcquisitionCost: string;
    materialValue: string;
    royaltyChallanNo: string | null;
    supplier: { id: string; code: string; name: string } | null;
    source: { id: string; code: string; name: string } | null;
    warehouse: { id: string; code: string; name: string } | null;
    trip: {
      id: string;
      tripNumber: string;
      vehicleNumber: string;
      distanceTravelled: string | null;
    } | null;
    purchaseInvoice: {
      id: string;
      invoiceNumber: string;
      totalAmount: string;
      status: string;
    } | null;
    items: Array<{
      id: string;
      itemDescription: string | null;
      unitCode: string;
      orderedQty: string;
      receivedQty: string;
      unitRate: string;
      material: { id: string; code: string; name: string } | null;
    }>;
  }>;
}

interface SupplierOption {
  id: string;
  code: string;
  name: string;
}

interface SourceOption {
  id: string;
  code: string;
  name: string;
}

interface MaterialOption {
  id: string;
  code: string;
  name: string;
  classification: string;
  canPurchase: boolean;
  defaultPurchaseRate: string;
  unit: { code: string };
}

interface WarehouseOption {
  id: string;
  code: string;
  name: string;
}

const DRAFT_KEY = "aikodx_crusher_sourcing_draft_v1";

function PurchasesContent({ canCreate }: { canCreate: boolean }) {
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState("ALL");
  const [showForm, setShowForm] = useState(false);

  const [sourcingMode, setSourcingMode] = useState<
    "SUPPLIER_DELIVERY" | "SELF_PICKUP" | "OWN_SOURCE"
  >("SUPPLIER_DELIVERY");
  const [procurementType, setProcurementType] = useState<
    "SAND_GRAVEL" | "RAW_STONE" | "SOLING" | "ADDITIONAL_MATERIAL"
  >("RAW_STONE");
  const [supplierId, setSupplierId] = useState("");
  const [sourceId, setSourceId] = useState("");
  const [warehouseId, setWarehouseId] = useState("");
  const [materialId, setMaterialId] = useState("");
  const [itemDescription, setItemDescription] = useState("");
  const [unitCode, setUnitCode] = useState("MT");
  const [orderedQty, setOrderedQty] = useState("");
  const [unitRate, setUnitRate] = useState("0");
  const [purchaseDate, setPurchaseDate] = useState(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [sourceLocation, setSourceLocation] = useState("");
  const [vehicleNumber, setVehicleNumber] = useState("");
  const [vehicleOwnership, setVehicleOwnership] = useState("COMPANY");
  const [driverName, setDriverName] = useState("");
  const [startOdometer, setStartOdometer] = useState("");
  const [endOdometer, setEndOdometer] = useState("");
  const [fuelIssuedLitres, setFuelIssuedLitres] = useState("");
  const [transportIncluded, setTransportIncluded] = useState(false);
  const [transportCharges, setTransportCharges] = useState("0");
  const [loadingCharges, setLoadingCharges] = useState("0");
  const [tollCharges, setTollCharges] = useState("0");
  const [driverExpenses, setDriverExpenses] = useState("0");
  const [vehicleRentalCost, setVehicleRentalCost] = useState("0");
  const [royaltyCharges, setRoyaltyCharges] = useState("0");
  const [extractionExpenses, setExtractionExpenses] = useState("0");
  const [labourExpenses, setLabourExpenses] = useState("0");
  const [excavatorHours, setExcavatorHours] = useState("");
  const [royaltyChallanNo, setRoyaltyChallanNo] = useState("");
  const [transitDocNo, setTransitDocNo] = useState("");
  const [supplierInvoiceNo, setSupplierInvoiceNo] = useState("");
  const [isNonStockExpense, setIsNonStockExpense] = useState(false);
  const [receiveImmediately, setReceiveImmediately] = useState(true);
  const [remarks, setRemarks] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Recoverable draft for poor site connectivity
  useEffect(() => {
    const raw = localStorage.getItem(DRAFT_KEY);
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw) as {
        sourcingMode?: "SUPPLIER_DELIVERY" | "SELF_PICKUP" | "OWN_SOURCE";
        procurementType?:
          | "SAND_GRAVEL"
          | "RAW_STONE"
          | "SOLING"
          | "ADDITIONAL_MATERIAL";
        orderedQty?: string;
        vehicleNumber?: string;
        remarks?: string;
      };
      if (parsed.sourcingMode) setSourcingMode(parsed.sourcingMode);
      if (parsed.procurementType) setProcurementType(parsed.procurementType);
      if (parsed.orderedQty) setOrderedQty(parsed.orderedQty);
      if (parsed.vehicleNumber) setVehicleNumber(parsed.vehicleNumber);
      if (parsed.remarks) setRemarks(parsed.remarks);
    } catch {
      // Ignore corrupt draft
    }
  }, []);

  useEffect(() => {
    localStorage.setItem(
      DRAFT_KEY,
      JSON.stringify({
        sourcingMode,
        procurementType,
        orderedQty,
        vehicleNumber,
        remarks,
      })
    );
  }, [sourcingMode, procurementType, orderedQty, vehicleNumber, remarks]);

  const { data: overview, isLoading } = useQuery<SourcingOverviewResponse>({
    queryKey: ["sourcing", "overview"],
    queryFn: () => apiFetch<SourcingOverviewResponse>("/api/v1/sourcing/overview"),
  });

  const { data: suppliers = [] } = useQuery<SupplierOption[]>({
    queryKey: ["parties", "supplier"],
    queryFn: () => apiFetch<SupplierOption[]>("/api/v1/parties?type=supplier"),
  });

  const { data: sources = [] } = useQuery<SourceOption[]>({
    queryKey: ["crusher-master", "sources"],
    queryFn: () => apiFetch<SourceOption[]>("/api/v1/crusher-master/sources"),
  });

  const { data: materials = [] } = useQuery<MaterialOption[]>({
    queryKey: ["crusher-master", "materials"],
    queryFn: () => apiFetch<MaterialOption[]>("/api/v1/crusher-master/materials"),
  });

  const { data: warehouses = [] } = useQuery<WarehouseOption[]>({
    queryKey: ["warehouses"],
    queryFn: () => apiFetch<WarehouseOption[]>("/api/v1/inventory/warehouses"),
  });

  const filteredRecords = useMemo(() => {
    const list = overview?.records ?? [];
    if (filter === "ALL") return list;
    return list.filter(
      (r) => r.sourcingMode === filter || r.procurementType === filter
    );
  }, [overview, filter]);

  const createSourcing = useMutation({
    mutationFn: () => {
      const chosenMatId = materialId || materials[0]?.id;
      const chosenMat = materials.find((m) => m.id === chosenMatId);
      const chosenWh = warehouseId || warehouses[0]?.id;

      return apiFetch("/api/v1/sourcing/records", {
        method: "POST",
        body: JSON.stringify({
          sourcingMode,
          procurementType,
          supplierId:
            sourcingMode === "OWN_SOURCE"
              ? undefined
              : supplierId || suppliers[0]?.id,
          sourceId:
            sourcingMode === "OWN_SOURCE"
              ? sourceId || sources[0]?.id
              : undefined,
          warehouseId: isNonStockExpense ? undefined : chosenWh,
          purchaseDate,
          sourceLocation: sourceLocation || undefined,
          vehicleNumber: vehicleNumber || undefined,
          vehicleOwnership:
            sourcingMode === "SELF_PICKUP" ? vehicleOwnership : undefined,
          driverName: driverName || undefined,
          startOdometer: startOdometer || undefined,
          endOdometer: endOdometer || undefined,
          fuelIssuedLitres: fuelIssuedLitres || undefined,
          transportIncluded,
          transportCharges,
          loadingCharges,
          tollCharges,
          driverExpenses,
          vehicleRentalCost,
          royaltyCharges,
          extractionExpenses,
          labourExpenses,
          excavatorHours: excavatorHours || undefined,
          royaltyChallanNo: royaltyChallanNo || undefined,
          transitDocNo: transitDocNo || undefined,
          supplierInvoiceNo:
            sourcingMode === "OWN_SOURCE"
              ? undefined
              : supplierInvoiceNo || undefined,
          isNonStockExpense,
          receiveImmediately,
          remarks: remarks || undefined,
          idempotencyKey: `src-${Date.now()}`,
          items: [
            {
              materialId: isNonStockExpense ? undefined : chosenMatId,
              itemDescription: isNonStockExpense
                ? itemDescription || "Additional Store Item"
                : chosenMat?.name,
              unitCode: unitCode || chosenMat?.unit.code || "MT",
              orderedQty,
              receivedQty: orderedQty,
              unitRate: sourcingMode === "OWN_SOURCE" ? "0" : unitRate,
              isStockTracked: !isNonStockExpense,
            },
          ],
        }),
      });
    },
    onSuccess: () => {
      localStorage.removeItem(DRAFT_KEY);
      setErrorMsg(null);
      setSuccessMsg("Sourcing record saved and posted cleanly.");
      setOrderedQty("");
      setVehicleNumber("");
      setSupplierInvoiceNo("");
      setRemarks("");
      setShowForm(false);
      queryClient.invalidateQueries({ queryKey: ["sourcing"] });
      queryClient.invalidateQueries({ queryKey: ["inventory"] });
      queryClient.invalidateQueries({ queryKey: ["crusher-master"] });
    },
    onError: (err) => {
      setSuccessMsg(null);
      setErrorMsg(err instanceof Error ? err.message : "Failed to save sourcing");
    },
  });

  const receiveExisting = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/api/v1/sourcing/records/${id}/receive`, {
        method: "POST",
        body: JSON.stringify({
          warehouseId: warehouseId || warehouses[0]?.id,
        }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["sourcing"] });
      queryClient.invalidateQueries({ queryKey: ["inventory"] });
    },
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-50 text-teal-700">
            <ShoppingCart className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-base font-bold text-slate-900">
              Raw Material Sourcing &amp; Purchases
            </h1>
            <p className="text-xs text-slate-500">
              Supplier Delivery, Self Pickup (with linked trip), Own Source extraction,
              Raw Stone, Soling &amp; Additional Materials.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <Link
            href="/crusher/purchase-payments"
            className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            Invoices &amp; Supplier Ledger →
          </Link>
          {canCreate && (
            <button
              type="button"
              onClick={() => setShowForm((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-600"
            >
              <Plus className="h-4 w-4" />
              New Purchase / Receipt
            </button>
          )}
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <p className="text-xs font-medium text-slate-500">Today&apos;s Purchases</p>
          <p className="mt-1.5 text-xl font-bold text-slate-900">
            ₹{Number(overview?.summary.todayPurchaseValue ?? 0).toLocaleString("en-IN")}
          </p>
          <p className="text-[11px] text-slate-500">
            {overview?.summary.todayRecordsCount ?? 0} entries today
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <p className="text-xs font-medium text-slate-500">Material Received Today</p>
          <p className="mt-1.5 text-xl font-bold text-slate-900">
            {Number(overview?.summary.todayReceivedQty ?? 0).toLocaleString("en-IN")}
          </p>
          <p className="text-[11px] text-slate-500">Stock-posted receipts</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <p className="text-xs font-medium text-slate-500">Own-Source Extracted Today</p>
          <p className="mt-1.5 text-xl font-bold text-emerald-700">
            {Number(overview?.summary.todayOwnSourceQty ?? 0).toLocaleString("en-IN")}
          </p>
          <p className="text-[11px] text-slate-500">Costed without supplier invoice</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <p className="text-xs font-medium text-slate-500">Outstanding Supplier Payable</p>
          <p className="mt-1.5 text-xl font-bold text-rose-600">
            ₹{Number(overview?.summary.outstandingPayable ?? 0).toLocaleString("en-IN")}
          </p>
          <p className="text-[11px] text-slate-500">
            {overview?.summary.openInvoicesCount ?? 0} unpaid/partial invoices
          </p>
        </div>
      </div>

      {successMsg && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-800">
          <CheckCircle2 className="h-4 w-4 text-emerald-600" />
          {successMsg}
        </div>
      )}

      {/* Conditional Sourcing Form */}
      {showForm && canCreate && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createSourcing.mutate();
          }}
          className="rounded-2xl border border-teal-200 bg-white p-5 shadow-xs space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900">
              Record Purchase or Own-Source Receipt (Draft Autosaved)
            </h2>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="text-xs text-slate-500 hover:text-slate-800"
            >
              Cancel
            </button>
          </div>

          {errorMsg && (
            <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {errorMsg}
            </p>
          )}

          {/* Mode & Type Selection */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Sourcing Workflow
              </label>
              <select
                value={sourcingMode}
                onChange={(e) =>
                  setSourcingMode(
                    e.target.value as
                      | "SUPPLIER_DELIVERY"
                      | "SELF_PICKUP"
                      | "OWN_SOURCE"
                  )
                }
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold"
              >
                <option value="SUPPLIER_DELIVERY">1. Supplier Delivery</option>
                <option value="SELF_PICKUP">2. Self Pickup (Linked Trip)</option>
                <option value="OWN_SOURCE">3. Own Approved Source</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Procurement Category
              </label>
              <select
                value={procurementType}
                onChange={(e) => {
                  const val = e.target.value as typeof procurementType;
                  setProcurementType(val);
                  if (val !== "ADDITIONAL_MATERIAL") setIsNonStockExpense(false);
                }}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
              >
                <option value="SAND_GRAVEL">Sand &amp; Gravel</option>
                <option value="RAW_STONE">Raw Stone / Boulders</option>
                <option value="SOLING">Soling</option>
                <option value="ADDITIONAL_MATERIAL">Additional Material / Store</option>
              </select>
            </div>

            {sourcingMode === "OWN_SOURCE" ? (
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Own Material Source *
                </label>
                <select
                  value={sourceId || sources[0]?.id || ""}
                  onChange={(e) => setSourceId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                >
                  {sources.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.code} — {s.name}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Supplier *
                </label>
                <select
                  value={supplierId || suppliers[0]?.id || ""}
                  onChange={(e) => setSupplierId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                >
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.code} — {s.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Date
              </label>
              <input
                type="date"
                required
                value={purchaseDate}
                onChange={(e) => setPurchaseDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
          </div>

          {/* Item & Warehouse */}
          <div className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5 sm:grid-cols-2 lg:grid-cols-5">
            {procurementType === "ADDITIONAL_MATERIAL" && (
              <label className="flex items-center gap-2 text-xs font-semibold text-slate-800 sm:col-span-2 lg:col-span-5">
                <input
                  type="checkbox"
                  checked={isNonStockExpense}
                  onChange={(e) => setIsNonStockExpense(e.target.checked)}
                />
                Non-Stock Expense Item (tools, office supplies, services — posts as Expense instead of stock)
              </label>
            )}

            {isNonStockExpense ? (
              <input
                type="text"
                required
                placeholder="Item Description (e.g. Safety Helmets / Spares)"
                value={itemDescription}
                onChange={(e) => setItemDescription(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs lg:col-span-2"
              />
            ) : (
              <>
                <select
                  value={materialId || materials[0]?.id || ""}
                  onChange={(e) => {
                    const id = e.target.value;
                    setMaterialId(id);
                    const mat = materials.find((m) => m.id === id);
                    if (mat) {
                      setUnitCode(mat.unit.code);
                      if (sourcingMode !== "OWN_SOURCE") {
                        setUnitRate(mat.defaultPurchaseRate);
                      }
                    }
                  }}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                >
                  {materials.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.code} — {m.name} ({m.unit.code})
                    </option>
                  ))}
                </select>
                <select
                  value={warehouseId || warehouses[0]?.id || ""}
                  onChange={(e) => setWarehouseId(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                >
                  {warehouses.map((w) => (
                    <option key={w.id} value={w.id}>
                      Yard: {w.code} — {w.name}
                    </option>
                  ))}
                </select>
              </>
            )}

            <input
              type="number"
              step="0.01"
              required
              placeholder="Quantity *"
              value={orderedQty}
              onChange={(e) => setOrderedQty(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
            />
            <input
              type="text"
              required
              placeholder="Unit (MT / CFT / PCS)"
              value={unitCode}
              onChange={(e) => setUnitCode(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
            />
            {sourcingMode !== "OWN_SOURCE" && (
              <input
                type="number"
                step="0.01"
                required
                placeholder="Purchase Rate (₹)"
                value={unitRate}
                onChange={(e) => setUnitRate(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
              />
            )}
          </div>

          {/* Conditional Vehicle / Trip / Source Cost Fields */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <input
              type="text"
              placeholder="Vehicle Reg # (e.g. KA01AK1024)"
              value={vehicleNumber}
              onChange={(e) => setVehicleNumber(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
            <input
              type="text"
              placeholder="Driver Name"
              value={driverName}
              onChange={(e) => setDriverName(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
            <input
              type="text"
              placeholder="Source / Pickup Location"
              value={sourceLocation}
              onChange={(e) => setSourceLocation(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
            <input
              type="text"
              placeholder="Royalty Challan / Transit Doc #"
              value={royaltyChallanNo}
              onChange={(e) => setRoyaltyChallanNo(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />

            {sourcingMode === "SELF_PICKUP" && (
              <>
                <select
                  value={vehicleOwnership}
                  onChange={(e) => setVehicleOwnership(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                >
                  <option value="COMPANY">Company Vehicle</option>
                  <option value="RENTED">Rented Vehicle</option>
                </select>
                <input
                  type="number"
                  placeholder="Departure Odometer"
                  value={startOdometer}
                  onChange={(e) => setStartOdometer(e.target.value)}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
                <input
                  type="number"
                  placeholder="Arrival Odometer"
                  value={endOdometer}
                  onChange={(e) => setEndOdometer(e.target.value)}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
                <input
                  type="number"
                  step="0.01"
                  placeholder="Fuel Issued (Litres)"
                  value={fuelIssuedLitres}
                  onChange={(e) => setFuelIssuedLitres(e.target.value)}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
                <input
                  type="number"
                  step="0.01"
                  placeholder="Vehicle Rental Cost (₹)"
                  value={vehicleRentalCost}
                  onChange={(e) => setVehicleRentalCost(e.target.value)}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
                <input
                  type="number"
                  step="0.01"
                  placeholder="Driver / Toll Charges (₹)"
                  value={tollCharges}
                  onChange={(e) => setTollCharges(e.target.value)}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </>
            )}

            {sourcingMode === "OWN_SOURCE" && (
              <>
                <input
                  type="number"
                  step="0.1"
                  placeholder="Excavator Running Hours"
                  value={excavatorHours}
                  onChange={(e) => setExcavatorHours(e.target.value)}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
                <input
                  type="number"
                  step="0.01"
                  placeholder="Extraction Cost (₹)"
                  value={extractionExpenses}
                  onChange={(e) => setExtractionExpenses(e.target.value)}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
                <input
                  type="number"
                  step="0.01"
                  placeholder="Labour Cost (₹)"
                  value={labourExpenses}
                  onChange={(e) => setLabourExpenses(e.target.value)}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </>
            )}

            <input
              type="number"
              step="0.01"
              placeholder="Transport Charges (₹)"
              value={transportCharges}
              onChange={(e) => setTransportCharges(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
            <input
              type="number"
              step="0.01"
              placeholder="Loading Charges (₹)"
              value={loadingCharges}
              onChange={(e) => setLoadingCharges(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
            <input
              type="number"
              step="0.01"
              placeholder="Royalty Charges (₹)"
              value={royaltyCharges}
              onChange={(e) => setRoyaltyCharges(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />

            {sourcingMode !== "OWN_SOURCE" && (
              <input
                type="text"
                placeholder="Supplier Invoice # (Optional)"
                value={supplierInvoiceNo}
                onChange={(e) => setSupplierInvoiceNo(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3 text-xs">
            <div className="flex flex-wrap gap-4">
              {sourcingMode === "SUPPLIER_DELIVERY" && (
                <label className="inline-flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={transportIncluded}
                    onChange={(e) => setTransportIncluded(e.target.checked)}
                  />
                  Transport already included in supplier rate
                </label>
              )}
              <label className="inline-flex items-center gap-1.5 font-semibold text-teal-800">
                <input
                  type="checkbox"
                  checked={receiveImmediately}
                  onChange={(e) => setReceiveImmediately(e.target.checked)}
                />
                Receive &amp; Update Stock Immediately
              </label>
            </div>

            <button
              type="submit"
              disabled={createSourcing.isPending}
              className="rounded-xl bg-teal-700 px-5 py-2.5 text-xs font-semibold text-white hover:bg-teal-600 disabled:opacity-50"
            >
              {createSourcing.isPending ? "Posting..." : "Save Sourcing Record"}
            </button>
          </div>
        </form>
      )}

      {/* Filter Tabs */}
      <div className="flex flex-wrap gap-1.5 text-xs">
        {[
          { id: "ALL", label: "All Sourcing" },
          { id: "SUPPLIER_DELIVERY", label: "Supplier Delivery" },
          { id: "SELF_PICKUP", label: "Self Pickup" },
          { id: "OWN_SOURCE", label: "Own Source" },
          { id: "RAW_STONE", label: "Raw Stone" },
          { id: "SOLING", label: "Soling" },
          { id: "ADDITIONAL_MATERIAL", label: "Additional" },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setFilter(t.id)}
            className={`rounded-xl px-3 py-1.5 font-semibold ${
              filter === t.id
                ? "bg-slate-900 text-white"
                : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Sourcing Register Table */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        {isLoading ? (
          <p className="p-6 text-xs text-slate-500">Loading sourcing register...</p>
        ) : filteredRecords.length === 0 ? (
          <p className="p-6 text-xs text-slate-500">No sourcing records found.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
                <tr>
                  <th className="px-4 py-3">Ref &amp; Date</th>
                  <th className="px-4 py-3">Mode &amp; Source/Supplier</th>
                  <th className="px-4 py-3">Material &amp; Qty</th>
                  <th className="px-4 py-3">Vehicle / Linked Trip</th>
                  <th className="px-4 py-3 text-right">Acquisition Cost</th>
                  <th className="px-4 py-3 text-right">Status / Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredRecords.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50/60">
                    <td className="px-4 py-3">
                      <p className="font-mono font-semibold text-slate-900">
                        {r.referenceNo}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {r.purchaseDate.slice(0, 10)} · {r.procurementType}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700">
                        {r.sourcingMode}
                      </span>
                      <p className="mt-1 font-medium text-slate-800">
                        {r.supplier?.name ?? r.source?.name ?? "N/A"}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      {r.items.map((it) => (
                        <p key={it.id} className="text-slate-800">
                          <strong>{it.material?.name ?? it.itemDescription}</strong>:{" "}
                          {Number(
                            r.status === "RECEIVED" ? it.receivedQty : it.orderedQty
                          )}{" "}
                          {it.unitCode}
                        </p>
                      ))}
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      <p className="font-mono">{r.vehicleNumber || "—"}</p>
                      {r.trip && (
                        <span className="inline-flex items-center gap-1 text-[11px] text-teal-700">
                          <Truck className="h-3 w-3" />
                          {r.trip.tripNumber}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-semibold text-slate-900">
                      ₹{Number(r.totalAcquisitionCost).toLocaleString("en-IN")}
                      {r.purchaseInvoice && (
                        <p className="text-[10px] font-normal text-slate-500">
                          Inv: {r.purchaseInvoice.invoiceNumber}
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {r.status === "ORDERED" && canCreate ? (
                        <button
                          type="button"
                          onClick={() => receiveExisting.mutate(r.id)}
                          className="inline-flex items-center gap-1 rounded-lg bg-teal-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-teal-600"
                        >
                          <PackageCheck className="h-3 w-3" />
                          Receive Stock
                        </button>
                      ) : (
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                            r.status === "RECEIVED"
                              ? "bg-emerald-50 text-emerald-700"
                              : "bg-amber-50 text-amber-700"
                          }`}
                        >
                          {r.status}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

export default function CrusherPurchasesPage() {
  return (
    <CrusherShell title="Purchases & Sourcing">
      {(user) => (
        <PurchasesContent
          canCreate={hasCrusherPermission(user.permissions, "sourcing", "create")}
        />
      )}
    </CrusherShell>
  );
}
