"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2,
  ClipboardList,
  ExternalLink,
  MessageCircle,
  Plus,
  Printer,
  Save,
  Trash2,
} from "lucide-react";
import { BalanceReminderButton } from "@/components/crusher/BalanceReminderButton";
import {
  CrusherDispatchSlipModal,
  executeSlipWhatsappSend,
  type DispatchSlipData,
  type WhatsappDispatchResult,
} from "@/components/crusher/CrusherDispatchSlipModal";
import {
  CrusherShell,
  canAccessCrusherRoute,
  hasCrusherPermission,
} from "@/components/crusher/CrusherShell";
import {
  CustomerAutocompleteInput,
  type CustomerOption,
} from "@/components/crusher/CustomerAutocompleteInput";
import { apiFetch } from "@/lib/api";
import { invalidateCrusherGroups } from "@/lib/crusher-invalidate";

interface WarehouseOption {
  id: string;
  code: string;
  name: string;
  warehouseType: string;
}

interface MaterialOption {
  id: string;
  code: string;
  name: string;
  classification: string;
  canSell: boolean;
  defaultSellingRate: string;
  tripSellingRate: string;
  unit: { code: string };
}

interface VehicleOption {
  id: string;
  registrationNo: string;
  ownershipType: string;
}

interface FinishedStockResponse {
  items: Array<{
    warehouseId: string;
    materialId: string;
    onHandQty: string;
    availableQty: string;
  }>;
}

interface DispatchResponse extends DispatchSlipData {
  paymentSummary?: {
    paymentNumber: string;
    paymentMethod: string;
    amountReceived: string;
    balanceRemaining: string;
  };
}

interface RegisterDispatchRow extends DispatchSlipData {
  id: string;
  status: string;
  invoicedFlag: boolean;
}

interface RegisterSummaryResponse {
  summary: {
    dispatchesToday: number;
    todaySalesValueRs: string;
    totalOutstandingRs: string;
    nextSerialNo?: string;
  };
  dispatches: RegisterDispatchRow[];
}

interface SlipLineItem {
  materialId: string;
  unitCode: string;
  rate: string;
  quantity: string;
  amount: string;
  amountManual: boolean;
}

function nowHHMM() {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

function DispatchContent({
  canCreate,
  canViewFinanceLinks = true,
}: {
  canCreate: boolean;
  canViewFinanceLinks?: boolean;
}) {
  const qc = useQueryClient();
  const [viewMode, setViewMode] = useState<"entry" | "history">("entry");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lastCreated, setLastCreated] = useState<DispatchResponse | null>(null);
  const [slipModalState, setSlipModalState] = useState<{
    slip: DispatchSlipData;
    autoPrint: boolean;
    initialWhatsapp?: (WhatsappDispatchResult & { pdfBlob?: Blob; error?: string }) | null;
  } | null>(null);
  const [autoWhatsapp, setAutoWhatsapp] = useState<boolean>(() => {
    if (typeof window === "undefined") return true;
    try {
      return window.localStorage.getItem("crusher-dispatch-auto-whatsapp") !== "false";
    } catch {
      return true;
    }
  });
  const [waNotice, setWaNotice] = useState<string | null>(null);

  const [serialNo, setSerialNo] = useState("");
  const [serialEdited, setSerialEdited] = useState(false);
  const [dispatchTime, setDispatchTime] = useState(nowHHMM);
  const [dispatchDate, setDispatchDate] = useState(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [fromLocation, setFromLocation] = useState("Dipa Crusher Plant");
  const [customerId, setCustomerId] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [gstPercent, setGstPercent] = useState("0");
  const [vehicleNumber, setVehicleNumber] = useState("");
  const [supplyChallanNo, setSupplyChallanNo] = useState("");
  const [transitDocNo, setTransitDocNo] = useState("");
  const [driverName, setDriverName] = useState("");
  const [dispatchOperatorName, setDispatchOperatorName] = useState("");
  const [paymentType, setPaymentType] = useState<"CREDIT" | "FULL" | "PARTIAL">("CREDIT");
  const [paymentMethod, setPaymentMethod] = useState<"CASH" | "UPI" | "BANK_TRANSFER" | "CHEQUE">("CASH");
  const [paidAmount, setPaidAmount] = useState("");
  const [paymentRef, setPaymentRef] = useState("");
  const [lines, setLines] = useState<SlipLineItem[]>([
    {
      materialId: "",
      unitCode: "CM",
      rate: "",
      quantity: "",
      amount: "",
      amountManual: false,
    },
  ]);

  const firmQ = useQuery({
    queryKey: ["crusher-firm-header"],
    queryFn: () =>
      apiFetch<{
        firmName: string;
        address: string;
        contactPhones: string;
      }>("/api/v1/crusher/admin/firm-header"),
  });

  const whQ = useQuery({
    queryKey: ["warehouses"],
    queryFn: () => apiFetch<WarehouseOption[]>("/api/v1/inventory/warehouses"),
  });

  const partyQ = useQuery({
    queryKey: ["parties-customers"],
    queryFn: () => apiFetch<Array<CustomerOption & { defaultTaxPercent?: string }>>("/api/v1/parties?type=CUSTOMER"),
  });

  const matQ = useQuery({
    queryKey: ["crusher-materials-list"],
    queryFn: () => apiFetch<MaterialOption[]>("/api/v1/crusher-master/materials"),
  });

  const fleetQ = useQuery({
    queryKey: ["crusher-fleet-vehicles"],
    queryFn: () =>
      apiFetch<{
        vehicles: VehicleOption[];
        drivers: Array<{ id: string; fullName: string }>;
      }>("/api/v1/crusher-fleet/overview"),
  });

  const ledgerQ = useQuery({
    queryKey: ["crusher-customer-ledger"],
    queryFn: () =>
      apiFetch<{
        ledgers: Array<{
          customerId: string;
          name: string;
          code: string;
          outstandingBalance: string;
          defaultTaxPercent?: string;
        }>;
      }>("/api/v1/crusher/finance/customer-ledger"),
  });

  const hrQ = useQuery({
    queryKey: ["crusher-hr"],
    queryFn: () =>
      apiFetch<{
        employees: Array<{ id: string; fullName: string; roleTitle: string }>;
      }>("/api/v1/crusher/admin/hr"),
  });

  const fgStockQ = useQuery({
    queryKey: ["crusher-production-inventory", "ALL"],
    queryFn: () =>
      apiFetch<FinishedStockResponse>(
        "/api/v1/crusher/production/inventory"
      ),
  });

  const regQ = useQuery({
    queryKey: ["crusher-sales-register"],
    queryFn: () =>
      apiFetch<RegisterSummaryResponse>("/api/v1/crusher/sales/register"),
  });

  const nextAutoSerial = regQ.data?.summary?.nextSerialNo || "301";

  useEffect(() => {
    if (!serialEdited && nextAutoSerial) {
      setSerialNo(nextAutoSerial);
    }
  }, [nextAutoSerial, serialEdited]);

  const finishedWarehouse = useMemo(() => {
    const list = whQ.data ?? [];
    return (
      list.find((w) => w.warehouseType === "FINISHED_YARD") ?? list[0]
    );
  }, [whQ.data]);

  const stockByMaterial = useMemo(() => {
    const map = new Map<string, number>();
    for (const row of fgStockQ.data?.items ?? []) {
      map.set(
        row.materialId,
        (map.get(row.materialId) ?? 0) + Number(row.onHandQty ?? row.availableQty ?? 0)
      );
    }
    return map;
  }, [fgStockQ.data]);

  const preferredWarehouseByMaterial = useMemo(() => {
    const byMat = new Map<string, Array<{ warehouseId: string; qty: number }>>();
    for (const row of fgStockQ.data?.items ?? []) {
      const qty = Number(row.onHandQty ?? row.availableQty ?? 0);
      if (qty <= 0) continue;
      const arr = byMat.get(row.materialId) ?? [];
      arr.push({ warehouseId: row.warehouseId, qty });
      byMat.set(row.materialId, arr);
    }
    const result = new Map<string, string>();
    for (const [matId, list] of byMat.entries()) {
      const preferred =
        (finishedWarehouse?.id
          ? list.find((item) => item.warehouseId === finishedWarehouse.id)
          : undefined) ??
        list.slice().sort((a, b) => b.qty - a.qty)[0];
      if (preferred) result.set(matId, preferred.warehouseId);
    }
    return result;
  }, [fgStockQ.data, finishedWarehouse?.id]);

  const sellableMaterials = useMemo(() => {
    const all = matQ.data ?? [];
    const fg = all.filter(
      (m) =>
        m.classification === "FINISHED_GOOD" ||
        m.canSell ||
        (stockByMaterial.get(m.id) ?? 0) > 0
    );
    return fg.length > 0 ? fg : all;
  }, [matQ.data, stockByMaterial]);

  const vehicleSuggestions = useMemo(() => {
    const set = new Set<string>();
    for (const v of fleetQ.data?.vehicles ?? []) {
      if (v.registrationNo) set.add(v.registrationNo.toUpperCase());
    }
    for (const d of regQ.data?.dispatches ?? []) {
      if (d.vehicleNumber) set.add(d.vehicleNumber.toUpperCase());
    }
    return Array.from(set);
  }, [fleetQ.data?.vehicles, regQ.data?.dispatches]);

  const driverSuggestions = useMemo(() => {
    const set = new Set<string>();
    for (const d of fleetQ.data?.drivers ?? []) {
      if (d.fullName) set.add(d.fullName);
    }
    for (const e of hrQ.data?.employees ?? []) {
      if (/driver/i.test(e.roleTitle || "")) set.add(e.fullName);
    }
    for (const r of regQ.data?.dispatches ?? []) {
      if (r.driverName) set.add(r.driverName);
    }
    return Array.from(set);
  }, [fleetQ.data?.drivers, hrQ.data?.employees, regQ.data?.dispatches]);

  const issuingSuggestions = useMemo(() => {
    const set = new Set<string>();
    for (const e of hrQ.data?.employees ?? []) {
      if (/supervisor|manager|operator|billing|accountant/i.test(e.roleTitle || "")) {
        set.add(e.fullName);
      }
    }
    for (const r of regQ.data?.dispatches ?? []) {
      if (r.dispatchOperatorName) set.add(r.dispatchOperatorName);
    }
    return Array.from(set);
  }, [hrQ.data?.employees, regQ.data?.dispatches]);

  const selectedCustomerBalance = useMemo(() => {
    if (!customerId) return null;
    const row = (ledgerQ.data?.ledgers ?? []).find(
      (l) => l.customerId === customerId
    );
    return row ? Number(row.outstandingBalance) : null;
  }, [customerId, ledgerQ.data?.ledgers]);

  const hasPendingBalance =
    selectedCustomerBalance !== null && selectedCustomerBalance > 0;

  const customersWithBalance = useMemo(() => {
    const balMap = new Map<string, number>();
    for (const l of ledgerQ.data?.ledgers ?? []) {
      balMap.set(l.customerId, Number(l.outstandingBalance));
    }
    return (partyQ.data ?? []).map((p) => ({
      ...p,
      outstandingBalance: balMap.get(p.id) ?? 0,
    }));
  }, [partyQ.data, ledgerQ.data?.ledgers]);

  const dueCustomers = useMemo(
    () =>
      (ledgerQ.data?.ledgers ?? [])
        .filter((l) => Number(l.outstandingBalance) > 0)
        .sort((a, b) => Number(b.outstandingBalance) - Number(a.outstandingBalance)),
    [ledgerQ.data?.ledgers]
  );

  const taxableSlipAmount = useMemo(
    () =>
      lines.reduce((sum, l) => {
        const val = Number(l.amount);
        return sum + (Number.isFinite(val) ? val : 0);
      }, 0),
    [lines]
  );

  const slipGstAmount = useMemo(() => {
    const rate = Number(gstPercent || 0);
    if (!Number.isFinite(rate) || rate <= 0) return 0;
    return Math.round(taxableSlipAmount * rate) / 100;
  }, [taxableSlipAmount, gstPercent]);

  const totalSlipAmount = taxableSlipAmount + slipGstAmount;

  const resetForNextSlip = () => {
    setSerialEdited(false);
    setDispatchTime(nowHHMM());
    setCustomerId("");
    setCustomerName("");
    setCustomerPhone("");
    setGstPercent("0");
    setVehicleNumber("");
    setSupplyChallanNo("");
    setTransitDocNo("");
    setDriverName("");
    setPaymentType("CREDIT");
    setPaymentMethod("CASH");
    setPaidAmount("");
    setPaymentRef("");
    setLines([
      {
        materialId: "",
        unitCode: "CM",
        rate: "",
        quantity: "",
        amount: "",
        amountManual: false,
      },
    ]);
  };

  const dispatchMut = useMutation({
    mutationFn: async (shouldPrint: boolean) => {
      const defaultWarehouseId =
        finishedWarehouse?.id ?? (whQ.data ?? [])[0]?.id;
      if (!defaultWarehouseId) {
        throw new Error(
          "No warehouse found. Please configure a warehouse first."
        );
      }
      if (!customerId && !customerName.trim()) {
        throw new Error("Please enter Customer / A/C name.");
      }
      if (!vehicleNumber.trim()) {
        throw new Error("Please enter Vehicle No.");
      }

      const validLines = lines.filter(
        (l) => l.materialId && Number(l.quantity) > 0 && Number(l.amount) > 0
      );
      if (validLines.length === 0) {
        throw new Error(
          "Please select a Material and enter positive Quantity and Amount."
        );
      }

      if (paymentType === "PARTIAL" && !(Number(paidAmount) > 0)) {
        throw new Error("Please enter a positive Paid Amount for part payment.");
      }

      const matchedVehicle = (fleetQ.data?.vehicles ?? []).find(
        (v) =>
          v.registrationNo.toUpperCase() === vehicleNumber.trim().toUpperCase()
      );

      const slip = await apiFetch<DispatchResponse>(
        "/api/v1/crusher/sales/dispatches",
        {
          method: "POST",
          body: JSON.stringify({
            customerId: customerId || undefined,
            customerName: customerName.trim() || undefined,
            customerPhone: customerPhone.trim() || undefined,
            dispatchDate,
            dispatchTime: dispatchTime || undefined,
            serialNo: serialNo.trim() || undefined,
            supplyChallanNo: supplyChallanNo.trim() || undefined,
            fromLocation: fromLocation.trim() || undefined,
            vehicleId: matchedVehicle?.id || undefined,
            vehicleNumber: vehicleNumber.trim().toUpperCase(),
            vehicleOwnership: matchedVehicle?.ownershipType || "COMPANY",
            measurementMethod: "CUBIC_FEET",
            transitDocNo: transitDocNo.trim() || undefined,
            driverName: driverName.trim() || undefined,
            dispatchOperatorName: dispatchOperatorName.trim() || undefined,
            autoCreateInvoice: true,
            paymentType,
            gstPercent,
            ...(paymentType !== "CREDIT" ? { paymentMethod } : {}),
            ...(paymentType === "PARTIAL" ? { paidAmount: String(paidAmount) } : {}),
            ...(paymentType !== "CREDIT" && paymentMethod !== "CASH" && paymentRef.trim()
              ? { paymentRef: paymentRef.trim() }
              : {}),
            items: validLines.map((l) => ({
              warehouseId:
                preferredWarehouseByMaterial.get(l.materialId) ??
                defaultWarehouseId,
              materialId: l.materialId,
              unitCode: l.unitCode || "CM",
              loadedQty: String(l.quantity),
              dispatchedQty: String(l.quantity),
              lineAmount: String(l.amount),
              taxPercent: gstPercent,
            })),
          }),
        }
      );

      return {
        slip,
        shouldPrint,
        enteredPhone: customerPhone.trim() || slip.customer.phone || "",
      };
    },
    onSuccess: async ({ slip, shouldPrint, enteredPhone }) => {
      setErrorMsg(null);
      setWaNotice(null);
      setLastCreated(slip);
      resetForNextSlip();

      invalidateCrusherGroups(qc, [
        "sales",
        "payments",
        "ledger",
        "inventory",
        "fleet",
        "parties",
        "dashboard",
      ]);

      if (shouldPrint) {
        let initialWhatsapp: (WhatsappDispatchResult & { pdfBlob?: Blob; error?: string }) | null =
          null;
        if (autoWhatsapp && slip.id) {
          try {
            const waRes = await executeSlipWhatsappSend(
              slip,
              {
                firmName: firmQ.data?.firmName ?? "JB STONE CRUSHER",
                address: firmQ.data?.address ?? "DIPA, DIST.- LOWER SIANG (A.P.)",
                contactPhones: firmQ.data?.contactPhones ?? "Mob.- 7002435921, 8822885116",
              },
              enteredPhone || undefined,
              { openWindow: true, downloadPdfInFallback: false }
            );
            initialWhatsapp = waRes;
            setWaNotice(
              waRes.sent
                ? `WhatsApp Slip & Balance Reminder sent automatically to ${waRes.phone} (Pending Balance: ₹${Number(waRes.totalOutstandingRs).toLocaleString("en-IN")}).`
                : waRes.missingPhone
                ? `Enter customer WhatsApp number inside the Slip dialog to send reminder.`
                : `WhatsApp Slip & Balance Reminder opened for ${waRes.phone} (Pending Balance: ₹${Number(waRes.totalOutstandingRs).toLocaleString("en-IN")}).`
            );
          } catch (waErr) {
            initialWhatsapp = {
              sent: false,
              mode: "WA_ME_FALLBACK",
              phone: enteredPhone,
              slipNumber: String(slip.serialNo || slip.dispatchNumber),
              customerName: slip.customer.name,
              totalOutstandingRs: slip.customerTotalBalanceRs ?? "0.00",
              formattedMessage: "",
              waMeUrl: "",
              fileName: "",
              error:
                waErr instanceof Error
                  ? waErr.message
                  : "WhatsApp reminder failed",
            };
          }
        }
        setSlipModalState({ slip, autoPrint: true, initialWhatsapp });
      }
    },
    onError: (e: Error) => setErrorMsg(e.message),
  });

  const getSellRateForUnit = (mat: MaterialOption | undefined, uCode: string): number => {
    if (!mat) return 0;
    return Number(
      uCode.toUpperCase() === "TRIP" ? mat.tripSellingRate ?? 0 : mat.defaultSellingRate ?? 0
    );
  };

  const handleMaterialChange = (idx: number, matId: string) => {
    const mat = sellableMaterials.find((m) => m.id === matId);
    setLines((prev) =>
      prev.map((l, i) => {
        if (i !== idx) return l;
        const unitCode = mat?.unit?.code || "CM";
        const stdRate = getSellRateForUnit(mat, unitCode);
        const rateStr = stdRate > 0 ? String(stdRate) : "";
        const qty = Number(l.quantity || 0);
        const nextAmt =
          stdRate > 0 && qty > 0
            ? (Math.round(qty * stdRate * 100) / 100).toString()
            : "";
        return {
          ...l,
          materialId: matId,
          unitCode,
          rate: rateStr,
          amount: nextAmt,
          amountManual: false,
        };
      })
    );
  };

  const handleUnitChange = (idx: number, nextUnit: string) => {
    setLines((prev) =>
      prev.map((l, i) => {
        if (i !== idx) return l;
        const mat = sellableMaterials.find((m) => m.id === l.materialId);
        const stdRate = getSellRateForUnit(mat, nextUnit);
        const rateStr = stdRate > 0 ? String(stdRate) : "";
        const qty = Number(l.quantity || 0);
        const nextAmt =
          stdRate > 0 && qty > 0
            ? (Math.round(qty * stdRate * 100) / 100).toString()
            : "";
        return {
          ...l,
          unitCode: nextUnit,
          rate: rateStr,
          amount: nextAmt,
          amountManual: false,
        };
      })
    );
  };

  const handleQtyChange = (idx: number, nextQty: string) => {
    setLines((prev) =>
      prev.map((l, i) => {
        if (i !== idx) return l;
        const mat = sellableMaterials.find((m) => m.id === l.materialId);
        const activeRate = Number(
          l.rate !== "" ? l.rate : getSellRateForUnit(mat, l.unitCode)
        );
        const qtyNum = Number(nextQty || 0);
        const nextAmt =
          activeRate > 0 && qtyNum > 0
            ? (Math.round(qtyNum * activeRate * 100) / 100).toString()
            : "";
        return {
          ...l,
          quantity: nextQty,
          amount: nextAmt,
          amountManual: false,
        };
      })
    );
  };

  const handleRateChange = (idx: number, nextRate: string) => {
    setLines((prev) =>
      prev.map((l, i) => {
        if (i !== idx) return l;
        const rateNum = Number(nextRate || 0);
        const qtyNum = Number(l.quantity || 0);
        const nextAmt =
          rateNum > 0 && qtyNum > 0
            ? (Math.round(qtyNum * rateNum * 100) / 100).toString()
            : "";
        return {
          ...l,
          rate: nextRate,
          amount: nextAmt,
          amountManual: false,
        };
      })
    );
  };

  const pastDispatches = regQ.data?.dispatches ?? [];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Loading &amp; Dispatch (Sales Slip)
          </h1>
          <p className="text-sm text-slate-500">
            Fill the slip details to deduct finished stock and automatically update Sales Register &amp; Customer Ledger.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canViewFinanceLinks && (
            <Link
              href="/crusher/customer-history"
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#F58E26]/50 bg-[#FFF4E8] px-3.5 py-2 text-sm font-semibold text-[#B8590B] hover:bg-[#FFE8CE]"
            >
              Customer History (PDF)
            </Link>
          )}
          <button
            type="button"
            onClick={() =>
              setViewMode((v) => (v === "entry" ? "history" : "entry"))
            }
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            <ClipboardList className="h-4 w-4 text-amber-600" />
            {viewMode === "entry"
              ? `Past Sales (${pastDispatches.length})`
              : "New Sales Slip"}
          </button>
          <Link
            href="/crusher/sales"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Sales Register
            <ExternalLink className="h-3.5 w-3.5 text-slate-400" />
          </Link>
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {errorMsg}
        </div>
      )}

      {lastCreated && viewMode === "entry" && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
          <div className="flex items-center gap-2.5">
            <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0" />
            <span>
              Slip{" "}
              <strong className="font-mono">
                Sl.No {lastCreated.serialNo || lastCreated.dispatchNumber}
              </strong>{" "}
              for <strong>{lastCreated.customer.name}</strong> saved — stock deducted,
              Sales Register &amp; Customer Ledger updated.
              {lastCreated.paymentSummary ? (
                <span className="ml-1 font-medium">
                  {" "}
                  (₹{Number(lastCreated.paymentSummary.amountReceived).toLocaleString("en-IN")} collected via{" "}
                  {lastCreated.paymentSummary.paymentMethod.replace("_", " ")} · Balance due: ₹
                  {Number(lastCreated.paymentSummary.balanceRemaining).toLocaleString("en-IN")})
                </span>
              ) : null}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                executeSlipWhatsappSend(
                  lastCreated,
                  {
                    firmName: firmQ.data?.firmName ?? "JB STONE CRUSHER",
                    address: firmQ.data?.address ?? "DIPA, DIST.- LOWER SIANG (A.P.)",
                    contactPhones: firmQ.data?.contactPhones ?? "Mob.- 7002435921, 8822885116",
                  },
                  lastCreated.customer.phone || undefined
                )
                  .then((r) =>
                    setWaNotice(
                      r.sent
                        ? `WhatsApp Slip & Balance Reminder sent to ${r.phone}.`
                        : `WhatsApp message ready (Pending Balance: ₹${Number(r.totalOutstandingRs).toLocaleString("en-IN")}).`
                    )
                  )
                  .catch((e: Error) => setErrorMsg(e.message))
              }
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
            >
              <MessageCircle className="h-3.5 w-3.5" />
              WhatsApp Reminder
            </button>
            <button
              type="button"
              onClick={() =>
                setSlipModalState({ slip: lastCreated, autoPrint: true })
              }
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
            >
              <Printer className="h-3.5 w-3.5" />
              Print Slip Again
            </button>
          </div>
        </div>
      )}

      {waNotice && viewMode === "entry" && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-2.5 text-xs font-semibold text-emerald-900">
          <MessageCircle className="h-4 w-4 text-emerald-600 shrink-0" />
          <span>{waNotice}</span>
        </div>
      )}

      {viewMode === "entry" ? (
        <div className="mx-auto max-w-3xl rounded-2xl border-2 border-indigo-900/25 bg-rose-50/50 p-6 shadow-sm space-y-5">
          {/* Paper Slip Header Replica */}
          <div className="border-b border-indigo-900/20 pb-3 text-center font-serif text-indigo-950">
            <div className="text-xl font-extrabold uppercase tracking-wide">
              {firmQ.data?.firmName ?? "JB STONE CRUSHER"}
            </div>
            <div className="text-xs font-bold uppercase tracking-wider">
              {firmQ.data?.address ?? "DIPA, DIST.- LOWER SIANG (A.P.)"}
            </div>
            <div className="text-xs font-semibold mt-0.5">
              {firmQ.data?.contactPhones ?? "Mob.- 7002435921, 8822885116"}
            </div>
          </div>

          {/* Sl.No, Time, Date */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wide text-indigo-950">
                Sl. No.
              </label>
              <input
                type="text"
                value={serialNo}
                onChange={(e) => {
                  setSerialEdited(true);
                  setSerialNo(e.target.value);
                }}
                placeholder="e.g. 301"
                className="mt-1 w-full rounded-lg border border-indigo-900/25 bg-white px-3 py-2 font-mono text-base font-bold text-red-700 focus:border-amber-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wide text-indigo-950">
                Time
              </label>
              <input
                type="time"
                value={dispatchTime}
                onChange={(e) => setDispatchTime(e.target.value)}
                className="mt-1 w-full rounded-lg border border-indigo-900/25 bg-white px-3 py-2 text-sm focus:border-amber-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wide text-indigo-950">
                Date
              </label>
              <input
                type="date"
                value={dispatchDate}
                onChange={(e) => setDispatchDate(e.target.value)}
                className="mt-1 w-full rounded-lg border border-indigo-900/25 bg-white px-3 py-2 text-sm focus:border-amber-500 focus:outline-none"
              />
            </div>
          </div>

          {/* From & A/C */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wide text-indigo-950">
                From
              </label>
              <input
                type="text"
                value={fromLocation}
                onChange={(e) => setFromLocation(e.target.value)}
                placeholder="e.g. Dipa Crusher Plant"
                className="mt-1 w-full rounded-lg border border-indigo-900/25 bg-white px-3 py-2 text-sm focus:border-amber-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wide text-indigo-950">
                A/C (Customer Name) *
              </label>
              <div className="mt-1">
                <CustomerAutocompleteInput
                  customers={customersWithBalance}
                  selectedCustomerId={customerId}
                  value={customerName}
                  onChange={({ customerId: nextId, customerName: nextName }) => {
                    setCustomerId(nextId);
                    setCustomerName(nextName);
                    if (nextId) {
                      const partyMatch = (partyQ.data ?? []).find((c) => c.id === nextId);
                      const ledgerMatch = (ledgerQ.data?.ledgers ?? []).find(
                        (l) => l.customerId === nextId
                      );
                      const nextTax =
                        partyMatch?.defaultTaxPercent ??
                        ledgerMatch?.defaultTaxPercent ??
                        "0";
                      setGstPercent(nextTax);
                      setCustomerPhone(partyMatch?.phone ?? "");
                    }
                  }}
                  placeholder="Type initials or party name..."
                  className={
                    hasPendingBalance
                      ? "w-full rounded-lg border-2 border-red-500 bg-red-50 px-3 py-2 text-sm font-bold text-red-900 focus:border-red-600 focus:outline-none"
                      : "w-full rounded-lg border border-indigo-900/25 bg-white px-3 py-2 text-sm focus:border-[#F58E26] focus:outline-none"
                  }
                />
                {hasPendingBalance && (
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border-2 border-red-500 bg-red-50 px-3 py-2 text-xs text-red-800 shadow-xs">
                    <span className="font-bold">
                      ⚠ ₹{selectedCustomerBalance!.toLocaleString("en-IN")} already in balance (Pending to be paid)
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      {customerId && (
                        <BalanceReminderButton
                          customerId={customerId}
                          customerName={customerName || "Customer"}
                          phone={customerPhone}
                          outstandingBalance={selectedCustomerBalance!}
                          firm={firmQ.data ?? null}
                          label="1-Click Remind"
                        />
                      )}
                      {canViewFinanceLinks && (
                        <Link
                          href={`/crusher/customer-ledger?customerId=${customerId}`}
                          className="font-bold text-red-900 underline hover:text-red-700"
                        >
                          View Ledger →
                        </Link>
                      )}
                    </div>
                  </div>
                )}
                {customerId && !hasPendingBalance && canViewFinanceLinks && (
                  <div className="mt-1 flex justify-end text-[11px]">
                    <Link
                      href={`/crusher/customer-ledger?customerId=${customerId}`}
                      className="font-semibold text-[#0F7097] hover:underline"
                    >
                      View Full Ledger →
                    </Link>
                  </div>
                )}
              </div>
              <div className="mt-2">
                <label className="block text-[11px] font-semibold uppercase tracking-wide text-indigo-950/80">
                  Customer WhatsApp Phone (for PDF + Balance Reminder)
                </label>
                <input
                  type="tel"
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  placeholder="e.g. 9876543210 (saved to customer automatically)"
                  className="mt-1 w-full rounded-lg border border-indigo-900/20 bg-white px-3 py-1.5 text-xs focus:border-emerald-600 focus:outline-none"
                />
              </div>
            </div>
          </div>

          {/* Vehicle No., Supply Challan No., T.P. No. */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wide text-indigo-950">
                Vehicle No. *
              </label>
              <input
                type="text"
                list="crusher-vehicle-suggestions"
                value={vehicleNumber}
                onChange={(e) => setVehicleNumber(e.target.value.toUpperCase())}
                placeholder="e.g. AR-01-A-1234"
                className="mt-1 w-full rounded-lg border border-indigo-900/25 bg-white px-3 py-2 text-sm uppercase focus:border-amber-500 focus:outline-none"
              />
              <datalist id="crusher-vehicle-suggestions">
                {vehicleSuggestions.map((reg) => (
                  <option key={reg} value={reg} />
                ))}
              </datalist>
            </div>
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wide text-indigo-950">
                Supply Challan No.
              </label>
              <input
                type="text"
                value={supplyChallanNo}
                onChange={(e) => setSupplyChallanNo(e.target.value)}
                placeholder="Optional / Auto"
                className="mt-1 w-full rounded-lg border border-indigo-900/25 bg-white px-3 py-2 text-sm focus:border-amber-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wide text-indigo-950">
                T.P. No.
              </label>
              <input
                type="text"
                value={transitDocNo}
                onChange={(e) => setTransitDocNo(e.target.value)}
                placeholder="Transit Pass No."
                className="mt-1 w-full rounded-lg border border-indigo-900/25 bg-white px-3 py-2 text-sm focus:border-amber-500 focus:outline-none"
              />
            </div>
          </div>

          {/* Materials, Quantity, Amount */}
          <div className="space-y-3 rounded-xl border border-indigo-900/15 bg-white/85 p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wide text-indigo-950">
                Materials, Quantity &amp; Amount
              </span>
              <button
                type="button"
                onClick={() =>
                  setLines((prev) => [
                    ...prev,
                    {
                      materialId: "",
                      unitCode: "CM",
                      rate: "",
                      quantity: "",
                      amount: "",
                      amountManual: false,
                    },
                  ])
                }
                className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700 hover:underline"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Material
              </button>
            </div>

            {lines.map((line, idx) => {
              const stockAvail = line.materialId
                ? stockByMaterial.get(line.materialId)
                : undefined;
              const qtyNum = Number(line.quantity || 0);
              const amtNum = Number(line.amount || 0);
              const impliedRate =
                qtyNum > 0 && amtNum > 0 ? Math.round((amtNum / qtyNum) * 100) / 100 : null;

              return (
                <div
                  key={idx}
                  className="grid grid-cols-1 gap-3 sm:grid-cols-12 sm:items-start"
                >
                  <div className="min-w-0 sm:col-span-4">
                    <label className="block whitespace-nowrap text-[11px] font-medium leading-4 text-slate-600">
                      Material *
                    </label>
                    <select
                      value={line.materialId}
                      onChange={(e) => handleMaterialChange(idx, e.target.value)}
                      className="mt-1 h-[38px] w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                    >
                      <option value="">Select aggregate / material...</option>
                      {sellableMaterials.map((m) => {
                        const rateLabels = [
                          Number(m.defaultSellingRate) > 0
                            ? `₹${m.defaultSellingRate}/CM`
                            : null,
                          Number(m.tripSellingRate ?? 0) > 0
                            ? `₹${m.tripSellingRate}/TRIP`
                            : null,
                        ].filter(Boolean);
                        return (
                          <option key={m.id} value={m.id}>
                            {m.name} ({m.unit.code})
                            {rateLabels.length > 0 ? ` — ${rateLabels.join(" · ")}` : ""}
                          </option>
                        );
                      })}
                    </select>
                    {line.materialId && stockAvail !== undefined && (
                      <p
                        className={`mt-1 text-[11px] ${
                          stockAvail <= 0 ? "text-red-600" : "text-slate-500"
                        }`}
                      >
                        In stock: {stockAvail.toLocaleString("en-IN")} {line.unitCode}
                      </p>
                    )}
                  </div>

                  <div className="min-w-0 sm:col-span-3">
                    <label className="block whitespace-nowrap text-[11px] font-medium leading-4 text-slate-600">
                      Quantity &amp; Unit *
                    </label>
                    <div className="mt-1 flex gap-1.5">
                      <input
                        type="number"
                        step="any"
                        min="0"
                        value={line.quantity}
                        onChange={(e) => handleQtyChange(idx, e.target.value)}
                        placeholder="e.g. 250"
                        className="h-[38px] w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold"
                      />
                      <select
                        value={line.unitCode === "TRIP" ? "TRIP" : "CM"}
                        onChange={(e) => handleUnitChange(idx, e.target.value)}
                        className="h-[38px] w-20 shrink-0 rounded-lg border border-slate-300 bg-white px-2 text-xs font-bold text-slate-800"
                        title="Unit"
                      >
                        <option value="CM">CM</option>
                        <option value="TRIP">TRIP</option>
                      </select>
                    </div>
                  </div>

                  <div className="min-w-0 sm:col-span-2">
                    <label className="block whitespace-nowrap text-[11px] font-medium leading-4 text-slate-600">
                      Rate (₹)
                    </label>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      value={line.rate}
                      onChange={(e) => handleRateChange(idx, e.target.value)}
                      placeholder={`₹/${line.unitCode}`}
                      className="mt-1 h-[38px] w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                    />
                    {line.materialId && !(Number(line.rate) > 0) && (
                      <p className="mt-1 text-[10px] text-amber-700">
                        Set rate here or on Dashboard
                      </p>
                    )}
                  </div>

                  <div className="min-w-0 sm:col-span-2">
                    <label className="block whitespace-nowrap text-[11px] font-medium leading-4 text-slate-600">
                      Amount (₹) *
                    </label>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      value={line.amount}
                      onChange={(e) =>
                        setLines((prev) =>
                          prev.map((row, i) =>
                            i === idx
                              ? { ...row, amount: e.target.value, amountManual: true }
                              : row
                          )
                        )
                      }
                      placeholder="Auto"
                      className="mt-1 h-[38px] w-full min-w-0 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm font-bold text-[#094B66]"
                    />
                    {impliedRate !== null ? (
                      <p className="mt-1 text-[11px] text-slate-500">
                        ₹{impliedRate}/{line.unitCode}
                      </p>
                    ) : (
                      <p className="mt-1 text-[10px] text-slate-400">
                        Auto: Qty × Rate
                      </p>
                    )}
                  </div>

                  <div className="sm:col-span-1 sm:pt-5 flex justify-end">
                    {lines.length > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          setLines((prev) => prev.filter((_, i) => i !== idx))
                        }
                        className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                        title="Remove line"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3">
              <div className="flex items-center gap-2">
                <label className="text-xs font-semibold text-slate-700">
                  Customer GST %:
                </label>
                <select
                  value={gstPercent}
                  onChange={(e) => setGstPercent(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-[#0F7097]"
                >
                  <option value="0">0% (No GST)</option>
                  <option value="5">5% GST</option>
                  <option value="12">12% GST</option>
                  <option value="18">18% GST</option>
                  <option value="28">28% GST</option>
                </select>
              </div>
              <div className="text-right text-xs text-slate-600">
                {slipGstAmount > 0 && (
                  <span className="mr-3">
                    Subtotal: ₹{taxableSlipAmount.toLocaleString("en-IN")} + GST ({gstPercent}%): ₹
                    {slipGstAmount.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                  </span>
                )}
                <span className="text-sm font-bold text-[#094B66]">
                  Total Slip: ₹
                  {totalSlipAmount.toLocaleString("en-IN", {
                    minimumFractionDigits: 2,
                  })}
                </span>
              </div>
            </div>
          </div>

          {/* Payment at Dispatch */}
          <div className="space-y-3 rounded-xl border border-indigo-900/15 bg-white/85 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wide text-indigo-950">
                Payment Mode
              </span>
              <span className="text-[11px] text-slate-500">
                Updates Payment Collection &amp; Customer Ledger automatically
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: "CREDIT", label: "Credit (Udhari)" },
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
                      ? "border-amber-600 bg-amber-600 text-white shadow-sm"
                      : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {paymentType !== "CREDIT" && (
              <div className="grid grid-cols-1 gap-3 pt-1 sm:grid-cols-3">
                <div>
                  <label className="block text-[11px] font-medium text-slate-600">
                    Received Via *
                  </label>
                  <select
                    value={paymentMethod}
                    onChange={(e) =>
                      setPaymentMethod(
                        e.target.value as "CASH" | "UPI" | "BANK_TRANSFER" | "CHEQUE"
                      )
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    <option value="CASH">Cash</option>
                    <option value="UPI">UPI</option>
                    <option value="BANK_TRANSFER">Bank Transfer</option>
                    <option value="CHEQUE">Cheque</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-slate-600">
                    {paymentType === "FULL" ? "Paid Amount (Auto)" : "Paid Amount (₹) *"}
                  </label>
                  {paymentType === "FULL" ? (
                    <div className="mt-1 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm font-bold text-emerald-800">
                      ₹{totalSlipAmount.toLocaleString("en-IN")}
                    </div>
                  ) : (
                    <>
                      <input
                        type="number"
                        step="any"
                        min="0"
                        value={paidAmount}
                        onChange={(e) => setPaidAmount(e.target.value)}
                        placeholder="e.g. 5000"
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold"
                      />
                      {totalSlipAmount > 0 && (
                        <p className="mt-1 text-[11px] text-slate-500">
                          Balance Udhari: ₹
                          {Math.max(0, totalSlipAmount - Number(paidAmount || 0)).toLocaleString(
                            "en-IN"
                          )}
                        </p>
                      )}
                    </>
                  )}
                </div>

                {paymentMethod !== "CASH" && (
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600">
                      UTR / Cheque Ref
                    </label>
                    <input
                      type="text"
                      value={paymentRef}
                      onChange={(e) => setPaymentRef(e.target.value)}
                      placeholder="Optional Ref No."
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                    />
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Sign of Driver & Sign of Issuing */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wide text-indigo-950">
                Sign of Driver
              </label>
              <input
                type="text"
                list="crusher-driver-suggestions"
                value={driverName}
                onChange={(e) => setDriverName(e.target.value)}
                placeholder="Driver name (optional)"
                className="mt-1 w-full rounded-lg border border-indigo-900/25 bg-white px-3 py-2 text-sm focus:border-amber-500 focus:outline-none"
              />
              <datalist id="crusher-driver-suggestions">
                {driverSuggestions.map((d) => (
                  <option key={d} value={d} />
                ))}
              </datalist>
            </div>
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wide text-indigo-950">
                Sign of Issuing
              </label>
              <input
                type="text"
                list="crusher-issuing-suggestions"
                value={dispatchOperatorName}
                onChange={(e) => setDispatchOperatorName(e.target.value)}
                placeholder="Issuing person name (optional)"
                className="mt-1 w-full rounded-lg border border-indigo-900/25 bg-white px-3 py-2 text-sm focus:border-amber-500 focus:outline-none"
              />
              <datalist id="crusher-issuing-suggestions">
                {issuingSuggestions.map((op) => (
                  <option key={op} value={op} />
                ))}
              </datalist>
            </div>
          </div>

          {/* Save & Print Actions */}
          {canCreate && (
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50/80 px-3 py-2 text-xs font-semibold text-emerald-900">
                <input
                  type="checkbox"
                  checked={autoWhatsapp}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setAutoWhatsapp(checked);
                    try {
                      window.localStorage.setItem(
                        "crusher-dispatch-auto-whatsapp",
                        String(checked)
                      );
                    } catch {
                      // ignore storage error
                    }
                  }}
                  className="h-4 w-4 rounded accent-emerald-600"
                />
                <MessageCircle className="h-3.5 w-3.5 text-emerald-600" />
                Send WhatsApp Message + Balance on Save &amp; Print
              </label>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  disabled={dispatchMut.isPending}
                  onClick={() => dispatchMut.mutate(false)}
                  className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  <Save className="h-4 w-4" />
                  Save Only
                </button>
                <button
                  type="button"
                  disabled={dispatchMut.isPending}
                  onClick={() => dispatchMut.mutate(true)}
                  className="inline-flex items-center gap-2 rounded-lg bg-amber-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-amber-700 disabled:opacity-50 shadow-sm"
                >
                  <Printer className="h-4 w-4" />
                  {dispatchMut.isPending ? "Saving..." : "Save & Print Slip"}
                </button>
              </div>
            </div>
          )}

          {dueCustomers.length > 0 && (
            <div className="rounded-xl border border-red-200 bg-red-50/70 p-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-bold uppercase tracking-wide text-red-800">
                  Customers With Pending Balance to be Paid ({dueCustomers.length})
                </div>
                {canViewFinanceLinks && (
                  <Link
                    href="/crusher/customer-ledger?filter=DUE"
                    className="text-[11px] font-semibold text-red-800 underline hover:text-red-900"
                  >
                    View All Due Customers →
                  </Link>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                {dueCustomers.slice(0, 12).map((c) => {
                  const isCurrent = customerId === c.customerId;
                  return (
                    <button
                      key={c.customerId}
                      type="button"
                      onClick={() => {
                        setCustomerId(c.customerId);
                        setCustomerName(c.name);
                        const partyMatch = (partyQ.data ?? []).find((p) => p.id === c.customerId);
                        setGstPercent(partyMatch?.defaultTaxPercent ?? c.defaultTaxPercent ?? "0");
                        setCustomerPhone(partyMatch?.phone ?? "");
                      }}
                      className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                        isCurrent
                          ? "border-red-700 bg-red-600 text-white shadow-xs"
                          : "border-red-300 bg-white text-red-900 hover:bg-red-100"
                      }`}
                    >
                      <span>{c.name}</span>
                      <span
                        className={`rounded-full px-1.5 py-0.5 font-mono text-[11px] font-bold ${
                          isCurrent ? "bg-white/20 text-white" : "bg-red-100 text-red-700"
                        }`}
                      >
                        ₹{Number(c.outstandingBalance).toLocaleString("en-IN")}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      ) : (
        /* Past Sales Slips Quick View */
        <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Sl. No. / Date</th>
                <th className="px-4 py-3">A/C (Customer)</th>
                <th className="px-4 py-3">Vehicle / Challan / T.P.</th>
                <th className="px-4 py-3">Materials &amp; Qty</th>
                <th className="px-4 py-3 text-right">Amount</th>
                <th className="px-4 py-3 text-right">Slip</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {pastDispatches.length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    className="px-4 py-8 text-center text-slate-400"
                  >
                    No sales slips recorded yet.
                  </td>
                </tr>
              ) : (
                pastDispatches.map((d) => {
                  const totalAmt =
                    d.items.reduce(
                      (s, i) => s + Number(i.totalLineAmount),
                      0
                    ) + Number(d.transportCharges ?? 0);
                  return (
                    <tr key={d.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3">
                        <div className="font-mono font-bold text-red-700">
                          Sl.No {d.serialNo || d.dispatchNumber}
                        </div>
                        <div className="text-xs text-slate-500">
                          {d.dispatchDate.slice(0, 10)}
                          {d.dispatchTime ? ` · ${d.dispatchTime}` : ""}
                        </div>
                      </td>
                      <td className="px-4 py-3 font-medium text-slate-900">
                        {d.customer.name}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">
                        <div className="font-semibold text-slate-800">
                          {d.vehicleNumber}
                        </div>
                        <div>
                          {d.supplyChallanNo || d.challanNumber}
                          {d.transitDocNo ? ` · TP: ${d.transitDocNo}` : ""}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-700">
                        {d.items.map((i, idx) => (
                          <div key={idx}>
                            {i.material.name}: {Number(i.dispatchedQty)}{" "}
                            {i.unitCode}
                          </div>
                        ))}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-semibold text-slate-900">
                        ₹{totalAmt.toLocaleString("en-IN")}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              setSlipModalState({ slip: d, autoPrint: false })
                            }
                            className="inline-flex items-center gap-1 rounded border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
                            title="Send Slip PDF & Balance Reminder via WhatsApp"
                          >
                            <MessageCircle className="h-3.5 w-3.5" />
                            WhatsApp
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setSlipModalState({ slip: d, autoPrint: false })
                            }
                            className="inline-flex items-center gap-1 rounded border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                          >
                            <Printer className="h-3.5 w-3.5" />
                            Print
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      )}

      {slipModalState && (
        <CrusherDispatchSlipModal
          slip={slipModalState.slip}
          autoPrint={slipModalState.autoPrint}
          initialWhatsapp={slipModalState.initialWhatsapp ?? null}
          onClose={() => setSlipModalState(null)}
        />
      )}
    </div>
  );
}

export default function CrusherDispatchPage() {
  return (
    <CrusherShell title="Loading & Dispatch">
      {(user) => (
        <DispatchContent
          canCreate={hasCrusherPermission(user.permissions, "dispatches", "create")}
          canViewFinanceLinks={canAccessCrusherRoute(user, "/crusher/customer-ledger")}
        />
      )}
    </CrusherShell>
  );
}
