"use client";

import React from "react";
import { useQuery } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { CrusherShell } from "@/components/crusher/CrusherShell";
import { apiFetch } from "@/lib/api";

interface CustomerLedgerResponse {
  totals: {
    totalOutstandingRs: string;
    totalOverdueRs: string;
    totalAdvancesRs: string;
  };
  ledgers: Array<{
    customerId: string;
    code: string;
    name: string;
    creditLimit: string;
    paymentTermsDays: number;
    openingBalance: string;
    totalInvoiced: string;
    totalPayments: string;
    totalCreditNotes: string;
    availableAdvance: string;
    outstandingBalance: string;
    overdueAmount: string;
    ageing: {
      current: string;
      days1To30: string;
      days31To60: string;
      days61To90: string;
      days90Plus: string;
    };
  }>;
}

function LedgerInner() {
  const ledgerQ = useQuery({
    queryKey: ["crusher-customer-ledger"],
    queryFn: () =>
      apiFetch<CustomerLedgerResponse>("/api/v1/crusher/finance/customer-ledger"),
  });

  const t = ledgerQ.data?.totals;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Customer Ledger & Ageing Report
          </h1>
          <p className="text-sm text-slate-500">
            Opening balances, invoiced totals, collections, credit notes, available advances, and 30/60/90+ day overdue ageing buckets.
          </p>
        </div>
        <button
          onClick={() => ledgerQ.refetch()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
        >
          <RefreshCw className="h-4 w-4" />
          Refresh
        </button>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Total Customer Outstanding</p>
          <p className="mt-1 text-2xl font-bold text-slate-900">
            ₹{Number(t?.totalOutstandingRs ?? 0).toLocaleString("en-IN")}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Overdue Receivables</p>
          <p className="mt-1 text-2xl font-bold text-red-700">
            ₹{Number(t?.totalOverdueRs ?? 0).toLocaleString("en-IN")}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Unallocated Customer Advances</p>
          <p className="mt-1 text-2xl font-bold text-amber-700">
            ₹{Number(t?.totalAdvancesRs ?? 0).toLocaleString("en-IN")}
          </p>
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">Customer</th>
              <th className="px-4 py-3 text-right">Invoiced</th>
              <th className="px-4 py-3 text-right">Collected</th>
              <th className="px-4 py-3 text-right">Advance</th>
              <th className="px-4 py-3 text-right">Net Balance</th>
              <th className="px-4 py-3 text-right">Current</th>
              <th className="px-4 py-3 text-right">1–30d</th>
              <th className="px-4 py-3 text-right">31–60d</th>
              <th className="px-4 py-3 text-right">61–90d</th>
              <th className="px-4 py-3 text-right">90+d</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {(ledgerQ.data?.ledgers ?? []).map((l) => (
              <tr key={l.customerId} className="hover:bg-slate-50">
                <td className="px-4 py-3">
                  <div className="font-semibold text-slate-900">{l.name}</div>
                  <div className="text-xs text-slate-500">
                    {l.code} · Terms: {l.paymentTermsDays}d · Limit: ₹
                    {Number(l.creditLimit).toLocaleString("en-IN")}
                  </div>
                </td>
                <td className="px-4 py-3 text-right font-mono">
                  ₹{Number(l.totalInvoiced).toLocaleString("en-IN")}
                </td>
                <td className="px-4 py-3 text-right font-mono text-emerald-700">
                  ₹{Number(l.totalPayments).toLocaleString("en-IN")}
                </td>
                <td className="px-4 py-3 text-right font-mono text-amber-700">
                  ₹{Number(l.availableAdvance).toLocaleString("en-IN")}
                </td>
                <td className="px-4 py-3 text-right font-mono font-bold">
                  ₹{Number(l.outstandingBalance).toLocaleString("en-IN")}
                </td>
                <td className="px-4 py-3 text-right font-mono text-xs">
                  ₹{Number(l.ageing.current).toLocaleString("en-IN")}
                </td>
                <td className="px-4 py-3 text-right font-mono text-xs text-amber-700">
                  ₹{Number(l.ageing.days1To30).toLocaleString("en-IN")}
                </td>
                <td className="px-4 py-3 text-right font-mono text-xs text-orange-700">
                  ₹{Number(l.ageing.days31To60).toLocaleString("en-IN")}
                </td>
                <td className="px-4 py-3 text-right font-mono text-xs text-red-600">
                  ₹{Number(l.ageing.days61To90).toLocaleString("en-IN")}
                </td>
                <td className="px-4 py-3 text-right font-mono text-xs font-bold text-red-700">
                  ₹{Number(l.ageing.days90Plus).toLocaleString("en-IN")}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default function CustomerLedgerPage() {
  return (
    <CrusherShell title="Customer Ledger & Ageing">
      {() => <LedgerInner />}
    </CrusherShell>
  );
}
