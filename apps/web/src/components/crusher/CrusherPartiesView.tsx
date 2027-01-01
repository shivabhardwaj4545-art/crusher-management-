"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Pencil, Plus, Search, Trash2, Users, X } from "lucide-react";
import { apiFetch } from "@/lib/api";

export interface BusinessPartyRow {
  id: string;
  code: string;
  name: string;
  businessName: string | null;
  partyCategory: string;
  isCustomer: boolean;
  isSupplier: boolean;
  phone: string | null;
  email: string | null;
  billingAddress: string | null;
  gstin: string | null;
  pan: string | null;
  creditLimit: string;
  paymentTermsDays: number;
  openingBalance: string;
  salespersonName: string | null;
  defaultTaxPercent?: string;
  isActive: boolean;
}

const CUSTOMER_CATEGORIES = [
  "INDIVIDUAL",
  "CONTRACTOR",
  "GOVT_CONTRACTOR",
  "BUILDER",
  "DEALER",
  "CORPORATE",
  "INTERNAL_DEPT",
];

const SUPPLIER_CATEGORIES = [
  { value: "STONE_SUPPLIER", label: "Stone / Boulder Supplier" },
  { value: "SAND_SUPPLIER", label: "Sand / Gravel Supplier" },
  { value: "FUEL_PUMP", label: "Fuel / Diesel Pump" },
  { value: "PARTS_VENDOR", label: "Spares & Parts Vendor" },
  { value: "TRANSPORTER", label: "Transporter" },
  { value: "GENERAL", label: "General Supplier" },
];

function formatCategoryLabel(cat: string): string {
  const sup = SUPPLIER_CATEGORIES.find((c) => c.value === cat);
  if (sup) return sup.label;
  return cat.replace(/_/g, " ");
}

export function CrusherPartiesView({
  type,
  canManage,
  isOwner = false,
  canViewFinanceLinks = true,
}: {
  type: "customer" | "supplier";
  canManage: boolean;
  isOwner?: boolean;
  canViewFinanceLinks?: boolean;
}) {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [showAdd, setShowAdd] = useState(false);
  const [editParty, setEditParty] = useState<null | {
    id: string;
    name: string;
    phone: string;
    billingAddress: string;
    gstin: string;
    openingBalance: string;
  }>(null);

  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [businessName, setBusinessName] = useState("");
  const [partyCategory, setPartyCategory] = useState(
    type === "customer" ? "CONTRACTOR" : "STONE_SUPPLIER"
  );
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [billingAddress, setBillingAddress] = useState("");
  const [gstin, setGstin] = useState("");
  const [pan, setPan] = useState("");
  const [creditLimit, setCreditLimit] = useState("");
  const [paymentTermsDays, setPaymentTermsDays] = useState("");
  const [openingBalance, setOpeningBalance] = useState("");
  const [salespersonName, setSalespersonName] = useState("");
  const [defaultTaxPercent, setDefaultTaxPercent] = useState("0");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const {
    data: parties = [],
    isLoading,
    error: queryError,
  } = useQuery<BusinessPartyRow[]>({
    queryKey: ["parties", type],
    queryFn: () => apiFetch<BusinessPartyRow[]>(`/api/v1/parties?type=${type}`),
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return parties;
    return parties.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.code.toLowerCase().includes(q) ||
        (p.phone ?? "").toLowerCase().includes(q) ||
        (p.gstin ?? "").toLowerCase().includes(q)
    );
  }, [parties, search]);

  const createParty = useMutation({
    mutationFn: () => {
      const trimmedName = name.trim();
      const slug = trimmedName
        .toUpperCase()
        .replace(/[^A-Z0-9]+/g, "-")
        .replace(/^-|-$/g, "")
        .slice(0, 8);
      const finalCode =
        type === "supplier"
          ? code.trim() || `SUP-${slug || "VENDOR"}-${Date.now().toString().slice(-4)}`
          : code.trim();

      return apiFetch("/api/v1/parties", {
        method: "POST",
        body: JSON.stringify({
          code: finalCode,
          name: trimmedName,
          businessName: businessName.trim() || undefined,
          partyCategory,
          isCustomer: type === "customer",
          isSupplier: type === "supplier",
          phone: phone.trim() || undefined,
          email: email.trim() || undefined,
          billingAddress: billingAddress.trim() || undefined,
          gstin: gstin.trim() || undefined,
          pan: pan.trim() || undefined,
          creditLimit: creditLimit.trim() || "0",
          paymentTermsDays:
            paymentTermsDays.trim() === "" ? 15 : Number(paymentTermsDays),
          openingBalance: openingBalance.trim() || "0",
          salespersonName: salespersonName.trim() || undefined,
          ...(type === "customer" ? { defaultTaxPercent } : {}),
        }),
      });
    },
    onSuccess: () => {
      setErrorMsg(null);
      setSuccessMsg(`${label} "${name.trim()}" saved successfully.`);
      setCode("");
      setName("");
      setBusinessName("");
      setPhone("");
      setEmail("");
      setBillingAddress("");
      setGstin("");
      setPan("");
      setCreditLimit("");
      setPaymentTermsDays("");
      setOpeningBalance("");
      setSalespersonName("");
      setDefaultTaxPercent("0");
      setShowAdd(false);
      queryClient.invalidateQueries({ queryKey: ["parties", type] });
      queryClient.invalidateQueries({ queryKey: ["crusher-master"] });
      queryClient.invalidateQueries({ queryKey: ["crusher-customer-ledger"] });
    },
    onError: (err) => {
      setSuccessMsg(null);
      setErrorMsg(err instanceof Error ? err.message : "Failed to save record");
    },
  });

  const toggleActive = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) =>
      apiFetch(`/api/v1/parties/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ isActive }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["parties", type] });
    },
  });

  const updateCustomerGst = useMutation({
    mutationFn: ({ id, defaultTaxPercent }: { id: string; defaultTaxPercent: string }) =>
      apiFetch(`/api/v1/parties/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ defaultTaxPercent }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["parties", type] });
      queryClient.invalidateQueries({ queryKey: ["crusher-customer-ledger"] });
    },
  });

  const label = type === "customer" ? "Customer" : "Supplier";

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#0F7097]/10 text-[#0F7097]">
            <Users className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-base font-bold text-slate-900">
              {label} Master ({parties.length})
            </h1>
            <p className="text-xs text-slate-500">
              {type === "customer"
                ? "Manage contractors, builders, dealers, credit limits, and billing profiles."
                : "Add and manage raw stone, sand, fuel, and spares suppliers."}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute top-2.5 left-3 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              placeholder={`Search ${label.toLowerCase()}s...`}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="rounded-xl border border-slate-200 py-2 pr-3 pl-8 text-xs"
            />
          </div>
          {type === "supplier" ? (
            <Link
              href="/crusher/purchase-payments"
              className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Supplier Ledger →
            </Link>
          ) : canViewFinanceLinks ? (
            <div className="flex items-center gap-2">
              <Link
                href="/crusher/customer-ledger"
                className="rounded-xl border border-[#0F7097]/30 bg-[#0F7097]/5 px-3 py-2 text-xs font-semibold text-[#0F7097] hover:bg-[#0F7097]/10"
              >
                Customer-wise Ledger →
              </Link>
              <Link
                href="/crusher/customer-gst"
                className="rounded-xl border border-[#F58E26]/40 bg-[#FFF4E8] px-3 py-2 text-xs font-semibold text-[#B8590B] hover:bg-[#FFE8CE]"
              >
                Customer-wise GST →
              </Link>
            </div>
          ) : null}
          {canManage && (
            <button
              type="button"
              onClick={() => setShowAdd((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0F7097] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0B5675]"
            >
              <Plus className="h-4 w-4" />
              Add {label}
            </button>
          )}
        </div>
      </div>

      {queryError && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700">
          {queryError instanceof Error
            ? queryError.message
            : `Failed to load ${label.toLowerCase()}s.`}
        </div>
      )}

      {successMsg && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-800">
          <CheckCircle2 className="h-4 w-4 text-emerald-600" />
          {successMsg}
        </div>
      )}

      {showAdd && canManage && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createParty.mutate();
          }}
          className="rounded-2xl border border-teal-200 bg-white p-5 shadow-xs space-y-4"
        >
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <h2 className="text-sm font-bold text-slate-900">New {label}</h2>
            <button
              type="button"
              onClick={() => setShowAdd(false)}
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

          {type === "supplier" ? (
            /* Streamlined Supplier Form */
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-700">
                  Supplier Name *
                </span>
                <input
                  type="text"
                  required
                  placeholder="e.g. Balaji Quarry & Stone"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-700">
                  Supplier Type *
                </span>
                <select
                  value={partyCategory}
                  onChange={(e) => setPartyCategory(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                >
                  {SUPPLIER_CATEGORIES.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-700">
                  Phone Number
                </span>
                <input
                  type="text"
                  placeholder="e.g. 9876543210"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-700">
                  Location / Address
                </span>
                <input
                  type="text"
                  placeholder="e.g. Quarry Road, Sector 4"
                  value={billingAddress}
                  onChange={(e) => setBillingAddress(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-700">
                  Opening Balance (₹)
                </span>
                <input
                  type="number"
                  step="0.01"
                  placeholder="Opening payable balance (default 0)"
                  value={openingBalance}
                  onChange={(e) => setOpeningBalance(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-700">
                  GSTIN (Optional)
                </span>
                <input
                  type="text"
                  placeholder="GSTIN if registered"
                  value={gstin}
                  onChange={(e) => setGstin(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                />
              </label>
            </div>
          ) : (
            /* Customer Form */
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 items-end">
              <input
                type="text"
                required
                placeholder="Customer Code (e.g. CUST-003)"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
              <input
                type="text"
                required
                placeholder="Contact / Display Name *"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
              <input
                type="text"
                placeholder="Registered Business Name"
                value={businessName}
                onChange={(e) => setBusinessName(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
              <select
                value={partyCategory}
                onChange={(e) => setPartyCategory(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
              >
                {CUSTOMER_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <input
                type="text"
                placeholder="Phone Number"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
              <input
                type="email"
                placeholder="Email Address"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
              <input
                type="text"
                placeholder="GSTIN (Optional)"
                value={gstin}
                onChange={(e) => setGstin(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
              <input
                type="text"
                placeholder="PAN (Optional)"
                value={pan}
                onChange={(e) => setPan(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
              <label className="block space-y-1">
                <span className="text-[11px] font-medium text-slate-600">
                  Credit Limit (₹)
                </span>
                <input
                  type="number"
                  step="0.01"
                  placeholder="Credit Limit (₹) — default 0"
                  value={creditLimit}
                  onChange={(e) => setCreditLimit(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-[11px] font-medium text-slate-600">
                  Payment Terms (Days)
                </span>
                <input
                  type="number"
                  min={0}
                  placeholder="Payment Terms (Days) — default 15"
                  value={paymentTermsDays}
                  onChange={(e) => setPaymentTermsDays(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-[11px] font-medium text-slate-600">
                  Opening Balance (₹)
                </span>
                <input
                  type="number"
                  step="0.01"
                  placeholder="Opening Balance (₹) — default 0"
                  value={openingBalance}
                  onChange={(e) => setOpeningBalance(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-[11px] font-medium text-slate-600">
                  Default Customer GST %
                </span>
                <select
                  value={defaultTaxPercent}
                  onChange={(e) => setDefaultTaxPercent(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                >
                  <option value="0">0% (Bill of Supply / No GST)</option>
                  <option value="5">5% GST (Stone / Aggregates)</option>
                  <option value="12">12% GST</option>
                  <option value="18">18% GST</option>
                  <option value="28">28% GST</option>
                </select>
              </label>
              <input
                type="text"
                placeholder="Assigned Salesperson"
                value={salespersonName}
                onChange={(e) => setSalespersonName(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
              <input
                type="text"
                placeholder="Billing Address"
                value={billingAddress}
                onChange={(e) => setBillingAddress(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs sm:col-span-2 lg:col-span-3"
              />
            </div>
          )}

          <div className="flex justify-end border-t border-slate-100 pt-3">
            <button
              type="submit"
              disabled={createParty.isPending}
              className="rounded-xl bg-[#0F7097] px-5 py-2 text-xs font-semibold text-white hover:bg-[#0B5675] disabled:opacity-50"
            >
              {createParty.isPending ? "Saving..." : `Save ${label}`}
            </button>
          </div>
        </form>
      )}

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        {isLoading ? (
          <p className="p-6 text-xs text-slate-500">Loading {label.toLowerCase()}s...</p>
        ) : filtered.length === 0 ? (
          <p className="p-6 text-xs text-slate-500">No {label.toLowerCase()} records found.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
                <tr>
                  <th className="px-4 py-3">{label} Name</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3">Phone &amp; Location</th>
                  {type === "supplier" ? (
                    <th className="px-4 py-3 text-right">Opening Balance</th>
                  ) : (
                    <>
                      <th className="px-4 py-3 text-center">GST %</th>
                      <th className="px-4 py-3 text-right">Credit Limit</th>
                      <th className="px-4 py-3 text-right">Terms</th>
                      {canViewFinanceLinks && (
                        <th className="px-4 py-3 text-right">Ledger</th>
                      )}
                    </>
                  )}
                  <th className="px-4 py-3 text-right">Status</th>
                  {isOwner && <th className="px-4 py-3 text-right">Owner Edit</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50/60">
                    <td className="px-4 py-3">
                      <p className="font-semibold text-slate-900">{p.name}</p>
                      <p className="font-mono text-[10px] text-slate-400">
                        {p.code}
                        {p.gstin ? ` · GSTIN: ${p.gstin}` : ""}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium text-slate-700">
                        {formatCategoryLabel(p.partyCategory)}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      <p>{p.phone || "—"}</p>
                      <p className="text-[11px] text-slate-400">
                        {p.billingAddress || "—"}
                      </p>
                    </td>
                    {type === "supplier" ? (
                      <td className="px-4 py-3 text-right font-mono font-semibold text-slate-900">
                        ₹{Number(p.openingBalance).toLocaleString("en-IN")}
                      </td>
                    ) : (
                      <>
                        <td className="px-4 py-3 text-center">
                          {canManage ? (
                            <select
                              value={String(p.defaultTaxPercent ?? "0")}
                              onChange={(e) =>
                                updateCustomerGst.mutate({
                                  id: p.id,
                                  defaultTaxPercent: e.target.value,
                                })
                              }
                              className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-[#0F7097]"
                              title="Default GST Rate for this customer"
                            >
                              <option value="0">0%</option>
                              <option value="5">5%</option>
                              <option value="12">12%</option>
                              <option value="18">18%</option>
                              <option value="28">28%</option>
                            </select>
                          ) : (
                            <span className="rounded-full bg-[#0F7097]/10 px-2 py-0.5 text-[11px] font-semibold text-[#0F7097]">
                              {p.defaultTaxPercent ?? "0"}%
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-semibold text-slate-900">
                          ₹{Number(p.creditLimit).toLocaleString("en-IN")}
                        </td>
                        <td className="px-4 py-3 text-right text-slate-600">
                          {p.paymentTermsDays} days
                        </td>
                        {canViewFinanceLinks && (
                          <td className="px-4 py-3 text-right">
                            <Link
                              href={`/crusher/customer-ledger?customerId=${p.id}`}
                              className="inline-flex items-center gap-1 rounded-lg border border-[#F58E26]/40 bg-[#FFF4E8] px-2.5 py-1 text-[11px] font-semibold text-[#B8590B] hover:bg-[#FFE8CE]"
                            >
                              View Ledger →
                            </Link>
                          </td>
                        )}
                      </>
                    )}
                    <td className="px-4 py-3 text-right">
                      {canManage ? (
                        <button
                          type="button"
                          onClick={() =>
                            toggleActive.mutate({ id: p.id, isActive: !p.isActive })
                          }
                          className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                            p.isActive
                              ? "bg-emerald-50 text-emerald-700"
                              : "bg-rose-50 text-rose-700"
                          }`}
                        >
                          {p.isActive ? "Active" : "Inactive"}
                        </button>
                      ) : (
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                            p.isActive
                              ? "bg-emerald-50 text-emerald-700"
                              : "bg-rose-50 text-rose-700"
                          }`}
                        >
                          {p.isActive ? "Active" : "Inactive"}
                        </span>
                      )}
                    </td>
                    {isOwner && (
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() =>
                              setEditParty({
                                id: p.id,
                                name: p.name,
                                phone: p.phone || "",
                                billingAddress: p.billingAddress || "",
                                gstin: p.gstin || "",
                                openingBalance: String(Number(p.openingBalance || 0)),
                              })
                            }
                            className="rounded border border-slate-200 p-1 text-slate-700 hover:bg-slate-100"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              if (
                                window.confirm(`Delete or deactivate "${p.name}"?`)
                              ) {
                                try {
                                  await apiFetch(`/api/v1/parties/${p.id}`, {
                                    method: "DELETE",
                                  });
                                  queryClient.invalidateQueries({ queryKey: ["parties"] });
                                } catch (e) {
                                  setErrorMsg(
                                    e instanceof Error ? e.message : "Delete failed"
                                  );
                                }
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
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {editParty && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl space-y-3 text-xs">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <h3 className="text-base font-bold text-slate-900">
                Edit {label} (Owner)
              </h3>
              <button type="button" onClick={() => setEditParty(null)}>
                <X className="h-5 w-5 text-slate-400" />
              </button>
            </div>
            <div>
              <label className="mb-1 block font-semibold">Name</label>
              <input
                type="text"
                value={editParty.name}
                onChange={(e) =>
                  setEditParty({ ...editParty, name: e.target.value })
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block font-semibold">Phone</label>
                <input
                  type="text"
                  value={editParty.phone}
                  onChange={(e) =>
                    setEditParty({ ...editParty, phone: e.target.value })
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold">Opening Balance (₹)</label>
                <input
                  type="number"
                  step="0.01"
                  value={editParty.openingBalance}
                  onChange={(e) =>
                    setEditParty({
                      ...editParty,
                      openingBalance: e.target.value,
                    })
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono"
                />
              </div>
            </div>
            <div>
              <label className="mb-1 block font-semibold">Address</label>
              <input
                type="text"
                value={editParty.billingAddress}
                onChange={(e) =>
                  setEditParty({ ...editParty, billingAddress: e.target.value })
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditParty(null)}
                className="rounded-lg border border-slate-300 px-4 py-2"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  try {
                    await apiFetch(`/api/v1/parties/${editParty.id}`, {
                      method: "PATCH",
                      body: JSON.stringify({
                        name: editParty.name,
                        phone: editParty.phone,
                        billingAddress: editParty.billingAddress,
                        openingBalance: editParty.openingBalance,
                      }),
                    });
                    setEditParty(null);
                    queryClient.invalidateQueries({ queryKey: ["parties"] });
                  } catch (e) {
                    setErrorMsg(e instanceof Error ? e.message : "Update failed");
                  }
                }}
                className="rounded-lg bg-[#09435B] px-5 py-2 font-bold text-[#F58E26] hover:bg-[#0F7097] hover:text-white"
              >
                Save Changes
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
