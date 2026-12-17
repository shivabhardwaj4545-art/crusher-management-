"use client";

import React, { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Search, Users } from "lucide-react";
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
  "STONE_SUPPLIER",
  "SAND_SUPPLIER",
  "FUEL_PUMP",
  "PARTS_VENDOR",
  "TRANSPORTER",
  "GENERAL",
];

export function CrusherPartiesView({
  type,
  canManage,
}: {
  type: "customer" | "supplier";
  canManage: boolean;
}) {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [showAdd, setShowAdd] = useState(false);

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
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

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
    mutationFn: () =>
      apiFetch("/api/v1/parties", {
        method: "POST",
        body: JSON.stringify({
          code,
          name,
          businessName: businessName || undefined,
          partyCategory,
          isCustomer: type === "customer",
          isSupplier: type === "supplier",
          phone: phone || undefined,
          email: email || undefined,
          billingAddress: billingAddress || undefined,
          gstin: gstin || undefined,
          pan: pan || undefined,
          creditLimit: creditLimit.trim() || "0",
          paymentTermsDays:
            paymentTermsDays.trim() === "" ? 15 : Number(paymentTermsDays),
          openingBalance: openingBalance.trim() || "0",
          salespersonName: salespersonName || undefined,
        }),
      }),
    onSuccess: () => {
      setErrorMsg(null);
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
      setShowAdd(false);
      queryClient.invalidateQueries({ queryKey: ["parties", type] });
      queryClient.invalidateQueries({ queryKey: ["crusher-master"] });
    },
    onError: (err) => {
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

  const categories =
    type === "customer" ? CUSTOMER_CATEGORIES : SUPPLIER_CATEGORIES;
  const label = type === "customer" ? "Customer" : "Supplier";

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-50 text-teal-700">
            <Users className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-base font-bold text-slate-900">
              {label} Directory ({parties.length})
            </h1>
            <p className="text-xs text-slate-500">
              {type === "customer"
                ? "Manage contractors, builders, dealers, credit limits, and billing profiles."
                : "Manage raw stone, sand gravel, fuel, and spare-parts suppliers."}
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
          {canManage && (
            <button
              type="button"
              onClick={() => setShowAdd((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-600"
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

      {showAdd && canManage && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createParty.mutate();
          }}
          className="rounded-2xl border border-teal-200 bg-white p-5 shadow-xs space-y-4"
        >
          <div className="flex items-center justify-between">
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
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 items-end">
            <input
              type="text"
              required
              placeholder={`${label} Code (e.g. ${type === "customer" ? "CUST-003" : "SUP-003"})`}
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
              {categories.map((c) => (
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
                {type === "supplier" ? "Supplier Credit Limit (₹)" : "Credit Limit (₹)"}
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
            {type === "customer" && (
              <input
                type="text"
                placeholder="Assigned Salesperson"
                value={salespersonName}
                onChange={(e) => setSalespersonName(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            )}
            <input
              type="text"
              placeholder="Billing Address"
              value={billingAddress}
              onChange={(e) => setBillingAddress(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs sm:col-span-2 lg:col-span-4"
            />
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={createParty.isPending}
              className="rounded-xl bg-teal-700 px-5 py-2 text-xs font-semibold text-white hover:bg-teal-600 disabled:opacity-50"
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
                  <th className="px-4 py-3">Code &amp; Name</th>
                  <th className="px-4 py-3">Category</th>
                  <th className="px-4 py-3">Contact &amp; GSTIN</th>
                  <th className="px-4 py-3 text-right">Credit Limit</th>
                  <th className="px-4 py-3 text-right">Terms</th>
                  <th className="px-4 py-3 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50/60">
                    <td className="px-4 py-3">
                      <p className="font-semibold text-slate-900">
                        {p.code} — {p.name}
                      </p>
                      {p.businessName && (
                        <p className="text-[11px] text-slate-500">{p.businessName}</p>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium text-slate-700">
                        {p.partyCategory}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      <p>{p.phone || "No phone"}</p>
                      <p className="font-mono text-[11px] text-slate-400">
                        {p.gstin || "No GSTIN"}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-semibold text-slate-900">
                      ₹{Number(p.creditLimit).toLocaleString("en-IN")}
                    </td>
                    <td className="px-4 py-3 text-right text-slate-600">
                      {p.paymentTermsDays} days
                    </td>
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
