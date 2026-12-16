"use client";

import React from "react";
import { useQuery } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { CrusherShell } from "@/components/crusher/CrusherShell";
import { apiFetch } from "@/lib/api";

interface ProfitabilityResponse {
  summary: {
    note: string;
    acquisitionSpendRs: string;
    productionRawConsumedRs: string;
    productionConversionRs: string;
    tripDirectChargesRs: string;
    fuelPurchasedRs: string;
    fuelConsumedEstRs: string;
    generalOverheadsRs: string;
    closingInventoryValuationRs: string;
    invoicedNetRevenueRs: string;
    unbilledDispatchRevenueRs: string;
    estimatedOperatingCostRs: string;
    estimatedOperatingMarginRs: string;
  };
  productMargins: Array<{
    code: string;
    name: string;
    soldQty: number;
    revenueRs: number;
    estCostRs: number;
    estMarginRs: number;
  }>;
  customerRevenue: Array<{
    code: string;
    name: string;
    dispatches: number;
    revenueRs: number;
  }>;
}

function ProfitabilityInner() {
  const q = useQuery({
    queryKey: ["crusher-profitability"],
    queryFn: () =>
      apiFetch<ProfitabilityResponse>("/api/v1/crusher/finance/profitability"),
  });

  const s = q.data?.summary;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Cost Analysis & Operational Profitability
          </h1>
          <p className="text-sm text-slate-500">
            {s?.note ||
              "Consolidated acquisition, conversion, logistics & overhead analysis without double-counting fuel or unsold stock."}
          </p>
        </div>
        <button
          onClick={() => q.refetch()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
        >
          <RefreshCw className="h-4 w-4" />
          Refresh
        </button>
      </div>

      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Invoiced Net Revenue</p>
          <p className="mt-1 text-2xl font-bold text-slate-900">
            ₹{Number(s?.invoicedNetRevenueRs ?? 0).toLocaleString("en-IN")}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            + Unbilled Dispatches: ₹
            {Number(s?.unbilledDispatchRevenueRs ?? 0).toLocaleString("en-IN")}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Est. Operating Cost</p>
          <p className="mt-1 text-2xl font-bold text-slate-900">
            ₹{Number(s?.estimatedOperatingCostRs ?? 0).toLocaleString("en-IN")}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Est. Operating Margin</p>
          <p
            className={`mt-1 text-2xl font-bold ${
              Number(s?.estimatedOperatingMarginRs ?? 0) >= 0
                ? "text-emerald-700"
                : "text-red-700"
            }`}
          >
            ₹{Number(s?.estimatedOperatingMarginRs ?? 0).toLocaleString("en-IN")}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Closing Inventory Value</p>
          <p className="mt-1 text-2xl font-bold text-amber-700">
            ₹{Number(s?.closingInventoryValuationRs ?? 0).toLocaleString("en-IN")}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            Unsold stock excluded from COGS
          </p>
        </div>
      </div>

      {/* Cost Buckets Breakdown */}
      <div className="grid grid-cols-2 gap-4 md:grid-cols-6">
        {[
          { label: "Sourcing Spend", value: s?.acquisitionSpendRs },
          { label: "Raw Consumed (COGS)", value: s?.productionRawConsumedRs },
          { label: "Crusher Conversion", value: s?.productionConversionRs },
          { label: "Trip Direct Charges", value: s?.tripDirectChargesRs },
          { label: "Fuel Issued (Est.)", value: s?.fuelConsumedEstRs },
          { label: "General Overheads", value: s?.generalOverheadsRs },
        ].map((b) => (
          <div key={b.label} className="rounded-xl border border-slate-200 bg-slate-50 p-3">
            <div className="text-xs text-slate-500">{b.label}</div>
            <div className="mt-1 text-base font-bold font-mono text-slate-900">
              ₹{Number(b.value ?? 0).toLocaleString("en-IN")}
            </div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
          <div className="border-b border-slate-200 px-4 py-3">
            <h2 className="text-sm font-semibold text-slate-800">
              Product-wise Dispatched Revenue & Est. Gross Margin
            </h2>
          </div>
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-500">
              <tr>
                <th className="px-4 py-2.5">Product</th>
                <th className="px-4 py-2.5 text-right">Sold Qty</th>
                <th className="px-4 py-2.5 text-right">Revenue</th>
                <th className="px-4 py-2.5 text-right">Est. Prod Cost</th>
                <th className="px-4 py-2.5 text-right">Est. Margin</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(q.data?.productMargins ?? []).length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-center text-slate-400">
                    No dispatched sales recorded yet.
                  </td>
                </tr>
              ) : (
                q.data!.productMargins.map((p) => (
                  <tr key={p.code}>
                    <td className="px-4 py-2.5 font-medium">{p.name}</td>
                    <td className="px-4 py-2.5 text-right font-mono">{p.soldQty}</td>
                    <td className="px-4 py-2.5 text-right font-mono">
                      ₹{p.revenueRs.toLocaleString("en-IN")}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono text-slate-500">
                      ₹{p.estCostRs.toLocaleString("en-IN")}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono font-semibold text-emerald-700">
                      ₹{p.estMarginRs.toLocaleString("en-IN")}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
          <div className="border-b border-slate-200 px-4 py-3">
            <h2 className="text-sm font-semibold text-slate-800">
              Customer-wise Revenue Contribution
            </h2>
          </div>
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-500">
              <tr>
                <th className="px-4 py-2.5">Customer</th>
                <th className="px-4 py-2.5 text-right">Dispatches</th>
                <th className="px-4 py-2.5 text-right">Dispatch Revenue</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(q.data?.customerRevenue ?? []).length === 0 ? (
                <tr>
                  <td colSpan={3} className="px-4 py-6 text-center text-slate-400">
                    No customer dispatches recorded yet.
                  </td>
                </tr>
              ) : (
                q.data!.customerRevenue.map((c) => (
                  <tr key={c.code}>
                    <td className="px-4 py-2.5 font-medium">{c.name}</td>
                    <td className="px-4 py-2.5 text-right font-mono">{c.dispatches}</td>
                    <td className="px-4 py-2.5 text-right font-mono font-semibold">
                      ₹{c.revenueRs.toLocaleString("en-IN")}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export default function CrusherProfitabilityPage() {
  return (
    <CrusherShell title="Cost Analysis & Operational Profitability">
      {() => <ProfitabilityInner />}
    </CrusherShell>
  );
}
