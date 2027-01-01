"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  CheckCircle2,
  History,
  Mountain,
  PackageCheck,
  Pencil,
  Plus,
  Search,
  ShoppingCart,
  Trash2,
  Truck,
  Users,
  X,
} from "lucide-react";
import {
  CrusherShell,
  hasCrusherPermission,
  isCrusherOwner,
} from "@/components/crusher/CrusherShell";
import { CustomerAutocompleteInput } from "@/components/crusher/CustomerAutocompleteInput";
import { MaterialAutocompleteInput } from "@/components/crusher/MaterialAutocompleteInput";
import { apiFetch } from "@/lib/api";
import { invalidateCrusherGroups } from "@/lib/crusher-invalidate";

interface ProcurementBucket {
  count: number;
  totalQty: string;
  byUnit: Record<string, string>;
  totalCost: string;
}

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
    breakdown?: {
      ownSource: ProcurementBucket;
      partyTotal: ProcurementBucket;
      supplierDropped: ProcurementBucket;
      selfDropped: ProcurementBucket;
    };
  };
  records: Array<{
    id: string;
    referenceNo: string;
    sourcingMode: string;
    procurementType: string;
    status: string;
    isNonStockExpense: boolean;
    purchaseDate: string;
    vehicleNumber?: string | null;
    totalAcquisitionCost: string;
    materialValue: string;
    supplier: { id: string; code: string; name: string } | null;
    source: { id: string; code: string; name: string } | null;
    warehouse: { id: string; code: string; name: string } | null;
    trip?: { vehicleNumber?: string | null } | null;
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

interface MaterialOption {
  id: string;
  code: string;
  name: string;
  classification: string;
  canPurchase: boolean;
  defaultPurchaseRate: string;
  tripPurchaseRate: string;
  unit: { code: string };
}

interface WarehouseOption {
  id: string;
  code: string;
  name: string;
  warehouseType?: string;
}

function shipmentLabel(mode: string): string {
  if (mode === "SUPPLIER_DELIVERY") return "Supplier Dropped";
  if (mode === "SELF_PICKUP") return "Self Dropped";
  if (mode === "OWN_SOURCE") return "Own Source";
  return mode;
}

function formatBucketQty(bucket?: ProcurementBucket): string {
  if (!bucket || !bucket.byUnit) return "0 CM";
  const entries = Object.entries(bucket.byUnit).filter(([, v]) => Number(v) > 0);
  if (entries.length === 0) return "0 CM";
  return entries
    .map(([unit, val]) => `${Number(val).toLocaleString("en-IN")} ${unit}`)
    .join(" · ");
}

function PurchasesContent({
  canCreate,
  isOwner,
}: {
  canCreate: boolean;
  isOwner: boolean;
}) {
  const queryClient = useQueryClient();
  const [view, setView] = useState<"form" | "past">(canCreate ? "form" : "past");
  const [shipmentFilter, setShipmentFilter] = useState("ALL");
  const [search, setSearch] = useState("");
  const [editingRecord, setEditingRecord] = useState<null | {
    id: string;
    purchaseDate: string;
    sourcingMode: "OWN_SOURCE" | "SELF_PICKUP" | "SUPPLIER_DELIVERY";
    supplierName: string;
    vehicleNumber: string;
    materialName: string;
    unitCode: string;
    quantity: string;
    unitRate: string;
    remarks: string;
  }>(null);

  const [supplierId, setSupplierId] = useState("");
  const [supplierName, setSupplierName] = useState("");
  const [purchaseDate, setPurchaseDate] = useState(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [materialId, setMaterialId] = useState("");
  const [materialName, setMaterialName] = useState("");
  const [unitCode, setUnitCode] = useState("CM");
  const [quantity, setQuantity] = useState("");
  const [rate, setRate] = useState<string | null>(null);
  const [totalAmount, setTotalAmount] = useState("");
  const [shipmentMode, setShipmentMode] = useState<
    "SUPPLIER_DELIVERY" | "SELF_PICKUP"
  >("SUPPLIER_DELIVERY");
  const [vehicleNumber, setVehicleNumber] = useState("");
  const [paymentType, setPaymentType] = useState<"CREDIT" | "FULL" | "PARTIAL">("CREDIT");
  const [paymentMethod, setPaymentMethod] = useState<
    "CASH" | "UPI" | "BANK_TRANSFER" | "CHEQUE"
  >("CASH");
  const [paidAmount, setPaidAmount] = useState("");
  const [paymentRef, setPaymentRef] = useState("");

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const { data: overview, isLoading } = useQuery<SourcingOverviewResponse>({
    queryKey: ["sourcing", "overview"],
    queryFn: () => apiFetch<SourcingOverviewResponse>("/api/v1/sourcing/overview"),
  });

  const { data: suppliers = [] } = useQuery<SupplierOption[]>({
    queryKey: ["parties", "supplier"],
    queryFn: () => apiFetch<SupplierOption[]>("/api/v1/parties?type=supplier"),
  });

  const { data: materials = [] } = useQuery<MaterialOption[]>({
    queryKey: ["crusher-master", "materials"],
    queryFn: () => apiFetch<MaterialOption[]>("/api/v1/crusher-master/materials"),
  });

  const { data: warehouses = [] } = useQuery<WarehouseOption[]>({
    queryKey: ["warehouses"],
    queryFn: () => apiFetch<WarehouseOption[]>("/api/v1/inventory/warehouses"),
  });

  const { data: fleet } = useQuery<{
    vehicles: Array<{ id: string; registrationNo: string; model: string; ownershipType: string }>;
  }>({
    queryKey: ["crusher-fleet-vehicles"],
    queryFn: () => apiFetch("/api/v1/crusher-fleet/overview"),
  });

  const vehicleSuggestions = useMemo(() => {
    const set = new Set<string>();
    for (const v of fleet?.vehicles ?? []) {
      if (v.registrationNo) set.add(v.registrationNo.toUpperCase());
    }
    for (const r of overview?.records ?? []) {
      const reg = r.vehicleNumber || r.trip?.vehicleNumber;
      if (reg) set.add(reg.toUpperCase());
    }
    return Array.from(set);
  }, [fleet?.vehicles, overview?.records]);

  const purchasableMaterials = useMemo(() => {
    const rawMats = materials.filter(
      (m) => m.classification === "RAW_MATERIAL"
    );
    if (rawMats.length > 0) return rawMats;
    const filtered = materials.filter((m) => m.canPurchase);
    return filtered.length > 0 ? filtered : materials;
  }, [materials]);

  const rawWarehouse = useMemo(
    () => warehouses.find((w) => w.warehouseType === "RAW_YARD") ?? warehouses[0],
    [warehouses]
  );

  const selectedMaterial = useMemo(
    () =>
      (materialId
        ? purchasableMaterials.find((m) => m.id === materialId)
        : undefined) ??
      (materialName.trim()
        ? purchasableMaterials.find(
            (m) => m.name.toLowerCase() === materialName.trim().toLowerCase()
          )
        : undefined),
    [purchasableMaterials, materialId, materialName]
  );

  const activeUnitCode = unitCode || selectedMaterial?.unit.code || "CM";
  const getBuyRateForUnit = (
    mat: { defaultPurchaseRate?: string; tripPurchaseRate?: string } | undefined,
    uCode: string
  ): string => {
    if (!mat) return "";
    return uCode.toUpperCase() === "TRIP"
      ? mat.tripPurchaseRate ?? "0"
      : mat.defaultPurchaseRate ?? "0";
  };
  const activeRate =
    rate !== null ? rate : getBuyRateForUnit(selectedMaterial, activeUnitCode);

  const computedTotal = useMemo(() => {
    if (totalAmount !== "") return totalAmount;
    const q = Number(quantity);
    const r = Number(activeRate);
    if (!Number.isFinite(q) || !Number.isFinite(r) || q <= 0 || r <= 0) {
      return "";
    }
    return (q * r).toFixed(2);
  }, [totalAmount, quantity, activeRate]);

  const handleQtyChange = (val: string) => {
    setQuantity(val);
    const q = Number(val);
    const r = Number(activeRate);
    if (val === "" || !Number.isFinite(q) || q <= 0) {
      setTotalAmount("");
    } else if (Number.isFinite(r) && r > 0) {
      setTotalAmount((q * r).toFixed(2));
    }
  };

  const handleRateChange = (val: string) => {
    setRate(val);
    const q = Number(quantity);
    const r = Number(val);
    if (val === "" || !Number.isFinite(r) || !Number.isFinite(q) || q <= 0) {
      setTotalAmount("");
    } else {
      setTotalAmount((q * r).toFixed(2));
    }
  };

  const handleTotalChange = (val: string) => {
    setTotalAmount(val);
    const t = Number(val);
    const q = Number(quantity);
    if (val !== "" && Number.isFinite(t) && Number.isFinite(q) && q > 0) {
      setRate((t / q).toFixed(2));
    }
  };

  const pastRecords = useMemo(() => {
    const list = overview?.records ?? [];
    const q = search.trim().toLowerCase();
    return list.filter((r) => {
      if (shipmentFilter === "PARTY_ALL") {
        if (r.sourcingMode !== "SUPPLIER_DELIVERY" && r.sourcingMode !== "SELF_PICKUP") {
          return false;
        }
      } else if (shipmentFilter !== "ALL" && r.sourcingMode !== shipmentFilter) {
        return false;
      }
      if (!q) return true;
      const supName = (r.supplier?.name ?? r.source?.name ?? "").toLowerCase();
      const matNames = r.items
        .map((i) => (i.material?.name ?? i.itemDescription ?? "").toLowerCase())
        .join(" ");
      return (
        supName.includes(q) ||
        matNames.includes(q) ||
        r.referenceNo.toLowerCase().includes(q)
      );
    });
  }, [overview?.records, shipmentFilter, search]);

  const createPurchase = useMutation({
    mutationFn: () => {
      if (!supplierId && !supplierName.trim()) {
        throw new Error("Please select or type a supplier name.");
      }
      const cleanMatName = (selectedMaterial?.name ?? materialName).trim();
      if (!selectedMaterial && !cleanMatName) {
        throw new Error("Please enter a material name.");
      }
      if (!rawWarehouse) {
        throw new Error("No receiving warehouse configured.");
      }
      const q = Number(quantity);
      const r = Number(activeRate);
      if (!Number.isFinite(q) || q <= 0) {
        throw new Error("Please enter a valid quantity greater than 0.");
      }
      if (!Number.isFinite(r) || r < 0) {
        throw new Error("Please enter a valid rate.");
      }
      if (paymentType === "PARTIAL" && !(Number(paidAmount) > 0)) {
        throw new Error("Please enter a positive Paid Amount for part payment.");
      }

      const cleanVeh = vehicleNumber.trim().toUpperCase();
      const matchedVehicle = (fleet?.vehicles ?? []).find(
        (v) => v.registrationNo.toUpperCase() === cleanVeh
      );

      return apiFetch("/api/v1/sourcing/records", {
        method: "POST",
        body: JSON.stringify({
          sourcingMode: shipmentMode,
          procurementType: "RAW_STONE",
          supplierId: supplierId || undefined,
          supplierName: supplierName.trim() || undefined,
          warehouseId: rawWarehouse.id,
          purchaseDate,
          ...(cleanVeh ? { vehicleNumber: cleanVeh } : {}),
          ...(matchedVehicle ? { vehicleId: matchedVehicle.id } : {}),
          ...(shipmentMode === "SUPPLIER_DELIVERY"
            ? { vehicleOwnership: "SUPPLIER" }
            : matchedVehicle?.ownershipType
              ? { vehicleOwnership: matchedVehicle.ownershipType }
              : { vehicleOwnership: "COMPANY" }),
          transportIncluded: shipmentMode === "SUPPLIER_DELIVERY",
          receiveImmediately: true,
          paymentType,
          ...(paymentType !== "CREDIT" ? { paymentMethod } : {}),
          ...(paymentType === "PARTIAL" ? { paidAmount: String(paidAmount) } : {}),
          ...(paymentType !== "CREDIT" && paymentMethod !== "CASH" && paymentRef.trim()
            ? { paymentRef: paymentRef.trim() }
            : {}),
          idempotencyKey: `src-${Date.now()}`,
          items: [
            {
              ...(selectedMaterial
                ? { materialId: selectedMaterial.id }
                : { materialName: cleanMatName }),
              itemDescription: cleanMatName,
              unitCode: activeUnitCode,
              orderedQty: String(q),
              receivedQty: String(q),
              unitRate: String(r),
              isStockTracked: true,
            },
          ],
        }),
      });
    },
    onSuccess: () => {
      setErrorMsg(null);
      setSuccessMsg(
        "Purchase recorded — Raw Inventory, Material Rates, Purchase Payments & Supplier Ledger updated."
      );
      setSupplierId("");
      setSupplierName("");
      setMaterialId("");
      setMaterialName("");
      setUnitCode("CM");
      setQuantity("");
      setRate(null);
      setTotalAmount("");
      setPaymentType("CREDIT");
      setPaymentMethod("CASH");
      setPaidAmount("");
      setPaymentRef("");
      invalidateCrusherGroups(queryClient, [
        "sourcing",
        "parties",
        "inventory",
        "master",
        "dashboard",
      ]);
    },
    onError: (err) => {
      setSuccessMsg(null);
      setErrorMsg(err instanceof Error ? err.message : "Failed to save purchase");
    },
  });

  const updateRecordMut = useMutation({
    mutationFn: () => {
      if (!editingRecord) throw new Error("No record selected");
      return apiFetch(`/api/v1/sourcing/records/${editingRecord.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          purchaseDate: editingRecord.purchaseDate,
          sourcingMode: editingRecord.sourcingMode,
          supplierName: editingRecord.supplierName.trim() || undefined,
          vehicleNumber: editingRecord.vehicleNumber.trim().toUpperCase(),
          materialName: editingRecord.materialName.trim() || undefined,
          unitCode: editingRecord.unitCode,
          quantity: editingRecord.quantity,
          unitRate: editingRecord.unitRate,
          remarks: editingRecord.remarks,
        }),
      });
    },
    onSuccess: () => {
      setEditingRecord(null);
      setErrorMsg(null);
      setSuccessMsg("Purchase / sourcing record updated by Owner.");
      invalidateCrusherGroups(queryClient, [
        "sourcing",
        "parties",
        "inventory",
        "master",
        "dashboard",
      ]);
    },
    onError: (err) => {
      setErrorMsg(
        err instanceof Error ? err.message : "Failed to update purchase record"
      );
    },
  });

  const deleteRecordMut = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/api/v1/sourcing/records/${id}`, {
        method: "DELETE",
      }),
    onSuccess: () => {
      setErrorMsg(null);
      setSuccessMsg("Purchase record deleted & stock adjusted.");
      invalidateCrusherGroups(queryClient, [
        "sourcing",
        "parties",
        "inventory",
        "master",
        "dashboard",
      ]);
    },
    onError: (err) => {
      setErrorMsg(
        err instanceof Error ? err.message : "Failed to delete purchase record"
      );
    },
  });

  const receiveExisting = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/api/v1/sourcing/records/${id}/receive`, {
        method: "POST",
        body: JSON.stringify({
          warehouseId: rawWarehouse?.id,
        }),
      }),
    onSuccess: () => {
      invalidateCrusherGroups(queryClient, ["sourcing", "inventory", "dashboard"]);
    },
  });

  const records = overview?.records ?? [];
  const breakdown = overview?.summary?.breakdown;

  const openFilteredPast = (modeFilter: string) => {
    setShipmentFilter(modeFilter);
    setView("past");
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-50 text-teal-700">
            <ShoppingCart className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-base font-bold text-slate-900">
              Purchase &amp; Sourcing
            </h1>
            <p className="text-xs text-slate-500">
              Record raw material purchases and track own source vs party (supplier-dropped / self-dropped) shipments.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/crusher/sources"
            className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            Own Source Master →
          </Link>
          <Link
            href="/crusher/purchase-payments"
            className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            Invoices &amp; Supplier Ledger →
          </Link>
          <button
            type="button"
            onClick={() => setView("past")}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
              view === "past"
                ? "bg-slate-900 text-white"
                : "border border-slate-300 bg-white text-slate-800 hover:bg-slate-50"
            }`}
          >
            <History className="h-4 w-4" />
            Past Purchases ({records.length})
          </button>
          {canCreate && view === "past" && (
            <button
              type="button"
              onClick={() => setView("form")}
              className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-600"
            >
              <Plus className="h-4 w-4" />
              New Purchase
            </button>
          )}
        </div>
      </div>

      {/* Own Source vs Party (Supplier Dropped / Self Dropped) Breakdown */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <button
          type="button"
          onClick={() => openFilteredPast("OWN_SOURCE")}
          className="rounded-2xl border border-[#0F7097]/30 bg-white p-4 text-left shadow-xs transition hover:border-[#0F7097] hover:bg-[#0F7097]/5"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold tracking-wide text-[#0F7097] uppercase">
              Own Source Procured
            </span>
            <Mountain className="h-4 w-4 text-[#0F7097]" />
          </div>
          <p className="mt-2 font-mono text-lg font-extrabold text-slate-900">
            {formatBucketQty(breakdown?.ownSource)}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            {breakdown?.ownSource.count ?? 0} entries · Cost ₹
            {Number(breakdown?.ownSource.totalCost ?? 0).toLocaleString("en-IN")}
          </p>
        </button>

        <button
          type="button"
          onClick={() => openFilteredPast("PARTY_ALL")}
          className="rounded-2xl border border-slate-200 bg-white p-4 text-left shadow-xs transition hover:border-slate-400 hover:bg-slate-50"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold tracking-wide text-slate-600 uppercase">
              Procured From Party
            </span>
            <Users className="h-4 w-4 text-slate-600" />
          </div>
          <p className="mt-2 font-mono text-lg font-extrabold text-slate-900">
            {formatBucketQty(breakdown?.partyTotal)}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            {breakdown?.partyTotal.count ?? 0} party purchases · ₹
            {Number(breakdown?.partyTotal.totalCost ?? 0).toLocaleString("en-IN")}
          </p>
        </button>

        <button
          type="button"
          onClick={() => openFilteredPast("SUPPLIER_DELIVERY")}
          className="rounded-2xl border border-emerald-200 bg-emerald-50/40 p-4 text-left shadow-xs transition hover:border-emerald-400 hover:bg-emerald-50"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold tracking-wide text-emerald-800 uppercase">
              Supplier Dropped
            </span>
            <Truck className="h-4 w-4 text-emerald-700" />
          </div>
          <p className="mt-2 font-mono text-lg font-extrabold text-slate-900">
            {formatBucketQty(breakdown?.supplierDropped)}
          </p>
          <p className="mt-1 text-[11px] text-emerald-800/80">
            {breakdown?.supplierDropped.count ?? 0} trips/entries · ₹
            {Number(breakdown?.supplierDropped.totalCost ?? 0).toLocaleString("en-IN")}
          </p>
        </button>

        <button
          type="button"
          onClick={() => openFilteredPast("SELF_PICKUP")}
          className="rounded-2xl border border-[#F58E26]/40 bg-[#FFF8F1] p-4 text-left shadow-xs transition hover:border-[#F58E26] hover:bg-[#FFEEDF]"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold tracking-wide text-[#B8590B] uppercase">
              Self Dropped
            </span>
            <ShoppingCart className="h-4 w-4 text-[#B8590B]" />
          </div>
          <p className="mt-2 font-mono text-lg font-extrabold text-slate-900">
            {formatBucketQty(breakdown?.selfDropped)}
          </p>
          <p className="mt-1 text-[11px] text-[#B8590B]/90">
            {breakdown?.selfDropped.count ?? 0} trips/entries · ₹
            {Number(breakdown?.selfDropped.totalCost ?? 0).toLocaleString("en-IN")}
          </p>
        </button>
      </div>

      {successMsg && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-800">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            {successMsg}
          </span>
          <div className="flex items-center gap-2">
            <Link
              href="/crusher/purchase-payments"
              className="rounded-lg border border-emerald-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100"
            >
              Open Purchase Payments &amp; Ledger
            </Link>
            <button
              type="button"
              onClick={() => setView("past")}
              className="rounded-lg bg-emerald-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-600"
            >
              View Past Purchases
            </button>
          </div>
        </div>
      )}

      {/* Clean Purchase Form */}
      {view === "form" && canCreate && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createPurchase.mutate();
          }}
          className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs space-y-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <h2 className="text-sm font-bold text-slate-900">New Purchase Entry</h2>
            <span className="text-[11px] text-slate-500">
              Posts automatically to Raw Material Inventory
            </span>
          </div>

          {errorMsg && (
            <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {errorMsg}
            </p>
          )}

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div className="space-y-1.5">
              <span className="block text-xs font-semibold text-slate-700">
                Supplier Name *
              </span>
              <CustomerAutocompleteInput
                customers={suppliers}
                selectedCustomerId={supplierId}
                value={supplierName}
                onChange={({ customerId, customerName }) => {
                  setSupplierId(customerId);
                  setSupplierName(customerName);
                }}
                entityLabel="supplier"
                placeholder="Type initials or supplier name..."
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-xs focus:border-teal-600 focus:outline-none"
              />
            </div>

            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-slate-700">Date *</span>
              <input
                type="date"
                required
                value={purchaseDate}
                onChange={(e) => setPurchaseDate(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-xs"
              />
            </label>

            <div className="space-y-1.5">
              <span className="block text-xs font-semibold text-slate-700">
                Material * (Type Manually)
              </span>
              <div className="flex items-start gap-2">
                <MaterialAutocompleteInput
                  materials={purchasableMaterials}
                  selectedMaterialId={materialId}
                  value={materialName}
                  placeholder="Type e.g. Boulder, Soling, River Sand..."
                  onChange={({ materialId: nextId, materialName: nextName, material }) => {
                    setMaterialId(nextId);
                    setMaterialName(nextName);
                    if (material) {
                      const nextUnit = material.unit?.code || activeUnitCode || "CM";
                      setUnitCode(nextUnit);
                      const nextRate = getBuyRateForUnit(material, nextUnit);
                      setRate(nextRate);
                      const q = Number(quantity);
                      const r = Number(nextRate);
                      if (Number.isFinite(q) && q > 0 && Number.isFinite(r) && r > 0) {
                        setTotalAmount((q * r).toFixed(2));
                      } else {
                        setTotalAmount("");
                      }
                    }
                  }}
                />
                <select
                  value={activeUnitCode}
                  onChange={(e) => {
                    const nextUnit = e.target.value;
                    setUnitCode(nextUnit);
                    if (selectedMaterial) {
                      const nextRate = getBuyRateForUnit(selectedMaterial, nextUnit);
                      setRate(nextRate);
                      const q = Number(quantity);
                      const r = Number(nextRate);
                      if (Number.isFinite(q) && q > 0 && Number.isFinite(r) && r > 0) {
                        setTotalAmount((q * r).toFixed(2));
                      } else {
                        setTotalAmount("");
                      }
                    }
                  }}
                  className="w-24 shrink-0 rounded-xl border border-slate-300 bg-white px-2 py-2.5 text-xs font-semibold"
                  title="Unit"
                >
                  <option value="CM">CM (m³)</option>
                  <option value="TRIP">TRIP</option>
                  {activeUnitCode && !["CM", "TRIP"].includes(activeUnitCode) && (
                    <option value={activeUnitCode}>{activeUnitCode}</option>
                  )}
                </select>
              </div>
            </div>

            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-slate-700">
                Quantity ({activeUnitCode}) *
              </span>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                placeholder={`Enter quantity in ${activeUnitCode}`}
                value={quantity}
                onChange={(e) => handleQtyChange(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-xs"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-slate-700">
                Rate (₹ / {activeUnitCode}) *
              </span>
              <input
                type="number"
                step="0.01"
                min="0"
                required
                placeholder="Rate per unit (₹)"
                value={activeRate}
                onChange={(e) => handleRateChange(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-xs"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-slate-700">
                Total Amount (₹)
              </span>
              <input
                type="number"
                step="0.01"
                min="0"
                placeholder="Auto-calculated (Qty × Rate)"
                value={computedTotal}
                onChange={(e) => handleTotalChange(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2.5 text-xs font-semibold text-slate-900"
              />
            </label>

            <div className="sm:col-span-2 lg:col-span-3 space-y-1.5">
              <span className="block text-xs font-semibold text-slate-700">
                Shipment *
              </span>
              <div className="grid gap-3 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => setShipmentMode("SUPPLIER_DELIVERY")}
                  className={`flex items-center gap-2.5 rounded-xl border px-4 py-3 text-left text-xs transition ${
                    shipmentMode === "SUPPLIER_DELIVERY"
                      ? "border-teal-600 bg-teal-50 text-teal-900 ring-1 ring-teal-600"
                      : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  <Truck className="h-4 w-4 shrink-0" />
                  <div>
                    <p className="font-semibold">Supplier Dropped</p>
                    <p className="text-[11px] opacity-75">
                      Delivered by supplier to the crusher yard
                    </p>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setShipmentMode("SELF_PICKUP")}
                  className={`flex items-center gap-2.5 rounded-xl border px-4 py-3 text-left text-xs transition ${
                    shipmentMode === "SELF_PICKUP"
                      ? "border-teal-600 bg-teal-50 text-teal-900 ring-1 ring-teal-600"
                      : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  <ShoppingCart className="h-4 w-4 shrink-0" />
                  <div>
                    <p className="font-semibold">Self Dropped</p>
                    <p className="text-[11px] opacity-75">
                      Picked up &amp; dropped in own/hired vehicle
                    </p>
                  </div>
                </button>
              </div>

              {/* Vehicle Number input for both Self Dropped and Supplier Dropped */}
              <div className="pt-2">
                <label className="block text-xs font-semibold text-slate-700">
                  {shipmentMode === "SELF_PICKUP"
                    ? "Self Dropped Vehicle Number (Select own vehicle or enter)"
                    : "Supplier Dropped Vehicle Number"}
                </label>
                <div className="mt-1 flex flex-col gap-2 sm:flex-row sm:items-center">
                  <input
                    type="text"
                    list="crusher-purchase-vehicles"
                    value={vehicleNumber}
                    onChange={(e) =>
                      setVehicleNumber(e.target.value.toUpperCase())
                    }
                    placeholder={
                      shipmentMode === "SELF_PICKUP"
                        ? "Select or enter own vehicle no. (e.g. AS-22-C-2550)"
                        : "Enter supplier vehicle no. (e.g. AR-01-A-1234)"
                    }
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-xs font-semibold uppercase"
                  />
                  <datalist id="crusher-purchase-vehicles">
                    {vehicleSuggestions.map((reg) => (
                      <option key={reg} value={reg} />
                    ))}
                  </datalist>
                  {shipmentMode === "SELF_PICKUP" &&
                    (fleet?.vehicles ?? []).length > 0 && (
                      <select
                        value=""
                        onChange={(e) => {
                          if (e.target.value) setVehicleNumber(e.target.value);
                        }}
                        className="rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-xs font-medium text-slate-700 sm:w-56"
                      >
                        <option value="">Quick pick fleet vehicle...</option>
                        {(fleet?.vehicles ?? []).map((v) => (
                          <option key={v.id} value={v.registrationNo}>
                            {v.registrationNo} ({v.model})
                          </option>
                        ))}
                      </select>
                    )}
                </div>
              </div>
            </div>

            <div className="sm:col-span-2 lg:col-span-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-700">
                  Payment Status
                </span>
                <span className="text-[11px] text-slate-500">
                  Updates Purchase Payments &amp; Supplier Ledger automatically
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: "CREDIT", label: "Credit (Due)" },
                    { id: "FULL", label: "Full Paid" },
                    { id: "PARTIAL", label: "Part Payment" },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setPaymentType(opt.id)}
                    className={`rounded-lg border px-3 py-2 text-xs font-semibold transition ${
                      paymentType === opt.id
                        ? "border-teal-700 bg-teal-700 text-white"
                        : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              {paymentType !== "CREDIT" && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 pt-1">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600">
                      Paid Via *
                    </label>
                    <select
                      value={paymentMethod}
                      onChange={(e) =>
                        setPaymentMethod(
                          e.target.value as
                            | "CASH"
                            | "UPI"
                            | "BANK_TRANSFER"
                            | "CHEQUE"
                        )
                      }
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                    >
                      <option value="CASH">Cash</option>
                      <option value="UPI">UPI</option>
                      <option value="BANK_TRANSFER">Bank Transfer</option>
                      <option value="CHEQUE">Cheque</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium text-slate-600">
                      {paymentType === "FULL"
                        ? "Paid Amount (Auto)"
                        : "Paid Amount (₹) *"}
                    </label>
                    {paymentType === "FULL" ? (
                      <div className="mt-1 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-800">
                        ₹
                        {Number(computedTotal || 0).toLocaleString("en-IN")}
                      </div>
                    ) : (
                      <input
                        type="number"
                        step="any"
                        min="0"
                        value={paidAmount}
                        onChange={(e) => setPaidAmount(e.target.value)}
                        placeholder="e.g. 5000"
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold"
                      />
                    )}
                  </div>

                  {paymentMethod !== "CASH" && (
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600">
                        UTR / Ref No.
                      </label>
                      <input
                        type="text"
                        value={paymentRef}
                        onChange={(e) => setPaymentRef(e.target.value)}
                        placeholder="Optional Ref No."
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                      />
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-3 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={() => setView("past")}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <History className="h-4 w-4" />
              Past Purchases
            </button>
            <button
              type="submit"
              disabled={createPurchase.isPending}
              className="rounded-xl bg-teal-700 px-6 py-2.5 text-xs font-semibold text-white hover:bg-teal-600 disabled:opacity-50"
            >
              {createPurchase.isPending ? "Saving..." : "Save Purchase"}
            </button>
          </div>
        </form>
      )}

      {/* Dedicated Past Purchases View */}
      {view === "past" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              {canCreate && (
                <button
                  type="button"
                  onClick={() => setView("form")}
                  className="mr-2 inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  Back to Entry
                </button>
              )}
              {[
                { id: "ALL", label: "All Records" },
                { id: "OWN_SOURCE", label: "Own Source" },
                { id: "PARTY_ALL", label: "From Party (All)" },
                { id: "SUPPLIER_DELIVERY", label: "Supplier Dropped" },
                { id: "SELF_PICKUP", label: "Self Dropped" },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setShipmentFilter(t.id)}
                  className={`rounded-xl px-3 py-1.5 font-semibold ${
                    shipmentFilter === t.id
                      ? "bg-slate-900 text-white"
                      : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div className="relative">
              <Search className="pointer-events-none absolute top-2.5 left-3 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                placeholder="Search supplier or material..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="rounded-xl border border-slate-200 bg-white py-2 pr-3 pl-8 text-xs"
              />
            </div>
          </div>

          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
            {isLoading ? (
              <p className="p-6 text-xs text-slate-500">Loading past purchases...</p>
            ) : pastRecords.length === 0 ? (
              <p className="p-6 text-xs text-slate-500">No past purchases found.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
                    <tr>
                      <th className="px-4 py-3">Date</th>
                      <th className="px-4 py-3">Supplier Name</th>
                      <th className="px-4 py-3">Material</th>
                      <th className="px-4 py-3 text-right">Quantity</th>
                      <th className="px-4 py-3 text-right">Rate</th>
                      <th className="px-4 py-3 text-right">Total Amount</th>
                      <th className="px-4 py-3">Shipment &amp; Vehicle</th>
                      <th className="px-4 py-3 text-right">Status</th>
                      {isOwner && <th className="px-4 py-3 text-right">Owner Edit</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {pastRecords.map((r) => {
                      const firstItem = r.items[0];
                      const qtyVal = firstItem
                        ? Number(
                            r.status === "RECEIVED"
                              ? firstItem.receivedQty
                              : firstItem.orderedQty
                          )
                        : 0;
                      const rateVal = firstItem ? Number(firstItem.unitRate) : 0;
                      const recVeh = r.vehicleNumber || r.trip?.vehicleNumber || null;
                      return (
                        <tr key={r.id} className="hover:bg-slate-50/60">
                          <td className="px-4 py-3">
                            <p className="font-medium text-slate-900">
                              {r.purchaseDate.slice(0, 10)}
                            </p>
                            <p className="font-mono text-[10px] text-slate-400">
                              {r.referenceNo}
                            </p>
                          </td>
                          <td className="px-4 py-3 font-medium text-slate-800">
                            {r.supplier?.name ?? r.source?.name ?? "N/A"}
                          </td>
                          <td className="px-4 py-3 text-slate-800">
                            {r.items
                              .map((it) => it.material?.name ?? it.itemDescription)
                              .join(", ")}
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-slate-800">
                            {qtyVal.toLocaleString("en-IN")} {firstItem?.unitCode ?? ""}
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-slate-700">
                            ₹{rateVal.toLocaleString("en-IN")}
                          </td>
                          <td className="px-4 py-3 text-right font-mono font-semibold text-slate-900">
                            ₹{Number(r.totalAcquisitionCost).toLocaleString("en-IN")}
                          </td>
                          <td className="px-4 py-3">
                            <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                              {shipmentLabel(r.sourcingMode)}
                            </span>
                            {recVeh && (
                              <span className="ml-1.5 rounded bg-sky-50 px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#09435B]">
                                {recVeh}
                              </span>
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
                                Receive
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
                          {isOwner && (
                            <td className="px-4 py-3 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  title="Edit Purchase Record (Owner)"
                                  onClick={() =>
                                    setEditingRecord({
                                      id: r.id,
                                      purchaseDate: r.purchaseDate.slice(0, 10),
                                      sourcingMode:
                                        (r.sourcingMode as
                                          | "OWN_SOURCE"
                                          | "SELF_PICKUP"
                                          | "SUPPLIER_DELIVERY") ||
                                        "SUPPLIER_DELIVERY",
                                      supplierName: r.supplier?.name ?? "",
                                      vehicleNumber: recVeh || "",
                                      materialName:
                                        firstItem?.material?.name ??
                                        firstItem?.itemDescription ??
                                        "",
                                      unitCode: firstItem?.unitCode || "CM",
                                      quantity: String(qtyVal),
                                      unitRate: String(rateVal),
                                      remarks: "",
                                    })
                                  }
                                  className="rounded border border-slate-200 p-1 text-slate-700 hover:bg-slate-100"
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  title="Delete Purchase Record (Owner)"
                                  onClick={() => {
                                    if (
                                      window.confirm(
                                        `Delete purchase ${r.referenceNo} and reverse its stock?`
                                      )
                                    ) {
                                      deleteRecordMut.mutate(r.id);
                                    }
                                  }}
                                  className="rounded border border-rose-200 bg-rose-50 p-1 text-rose-700 hover:bg-rose-100"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Owner Edit Purchase Modal */}
      {editingRecord && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl space-y-3 text-xs">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <h3 className="text-base font-bold text-slate-900">
                Edit Purchase / Sourcing Record (Owner)
              </h3>
              <button type="button" onClick={() => setEditingRecord(null)}>
                <X className="h-5 w-5 text-slate-400" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block font-semibold text-slate-700">
                  Date
                </label>
                <input
                  type="date"
                  value={editingRecord.purchaseDate}
                  onChange={(e) =>
                    setEditingRecord({
                      ...editingRecord,
                      purchaseDate: e.target.value,
                    })
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-700">
                  Shipment Mode
                </label>
                <select
                  value={editingRecord.sourcingMode}
                  onChange={(e) =>
                    setEditingRecord({
                      ...editingRecord,
                      sourcingMode: e.target.value as typeof editingRecord.sourcingMode,
                    })
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                >
                  <option value="SUPPLIER_DELIVERY">Supplier Dropped</option>
                  <option value="SELF_PICKUP">Self Dropped</option>
                  <option value="OWN_SOURCE">Own Source</option>
                </select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block font-semibold text-slate-700">
                  Supplier Name
                </label>
                <input
                  type="text"
                  value={editingRecord.supplierName}
                  onChange={(e) =>
                    setEditingRecord({
                      ...editingRecord,
                      supplierName: e.target.value,
                    })
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-700">
                  Vehicle Number
                </label>
                <input
                  type="text"
                  value={editingRecord.vehicleNumber}
                  onChange={(e) =>
                    setEditingRecord({
                      ...editingRecord,
                      vehicleNumber: e.target.value.toUpperCase(),
                    })
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 uppercase"
                />
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="mb-1 block font-semibold text-slate-700">
                  Material
                </label>
                <input
                  type="text"
                  value={editingRecord.materialName}
                  onChange={(e) =>
                    setEditingRecord({
                      ...editingRecord,
                      materialName: e.target.value,
                    })
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-700">
                  Quantity ({editingRecord.unitCode})
                </label>
                <input
                  type="number"
                  step="any"
                  value={editingRecord.quantity}
                  onChange={(e) =>
                    setEditingRecord({
                      ...editingRecord,
                      quantity: e.target.value,
                    })
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono font-bold"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-700">
                  Rate (₹)
                </label>
                <input
                  type="number"
                  step="any"
                  value={editingRecord.unitRate}
                  onChange={(e) =>
                    setEditingRecord({
                      ...editingRecord,
                      unitRate: e.target.value,
                    })
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingRecord(null)}
                className="rounded-lg border border-slate-300 px-4 py-2 font-medium"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={updateRecordMut.isPending}
                onClick={() => updateRecordMut.mutate()}
                className="rounded-lg bg-[#09435B] px-5 py-2 font-bold text-[#F58E26] hover:bg-[#0F7097] hover:text-white"
              >
                {updateRecordMut.isPending ? "Saving..." : "Save Changes"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function CrusherPurchasesPage() {
  return (
    <CrusherShell title="Purchases & Sourcing">
      {(user) => (
        <PurchasesContent
          canCreate={hasCrusherPermission(user.permissions, "sourcing", "create")}
          isOwner={isCrusherOwner(user)}
        />
      )}
    </CrusherShell>
  );
}
