import type { QueryClient } from "@tanstack/react-query";

export type CrusherQueryGroup =
  | "dashboard"
  | "sales"
  | "payments"
  | "ledger"
  | "inventory"
  | "sourcing"
  | "production"
  | "fuel"
  | "fleet"
  | "expenses"
  | "hr"
  | "compliance"
  | "master"
  | "parties"
  | "pastRecords";

const GROUP_QUERY_KEYS: Record<CrusherQueryGroup, readonly string[][]> = {
  dashboard: [
    ["crusher-executive-dash"],
    ["crusher-profitability"],
    ["crusher-report"],
    ["crusher-audit-logs"],
  ],
  sales: [
    ["crusher-sales-register"],
    ["crusher-invoices"],
    ["crusher-orders"],
    ["crusher-pricing"],
  ],
  payments: [["crusher-payments"]],
  ledger: [
    ["crusher-customer-ledger"],
    ["crusher-customer-statement"],
    ["crusher-customer-gst-statement"],
    ["crusher-customer-history-search"],
    ["crusher-customer-full-history"],
  ],
  inventory: [
    ["crusher-inv"],
    ["crusher-production-inventory"],
    ["crusher-stock-reservations"],
    ["crusher-stock-adjustments"],
    ["crusher-civil-transfers"],
    ["inventory"],
  ],
  sourcing: [["sourcing"]],
  production: [["crusher-production"]],
  fuel: [["fuel"]],
  fleet: [["crusher-fleet"], ["crusher-fleet-vehicles"], ["crusher-gps"]],
  expenses: [["crusher-expenses"]],
  hr: [["crusher-hr"]],
  compliance: [["crusher-compliance"]],
  master: [["crusher-master"], ["crusher-materials-list"], ["crusher-plants"]],
  parties: [["parties"], ["parties-customers"]],
  pastRecords: [
    ["crusher-past-records-history"],
    ["crusher-past-record-docs"],
  ],
};

/**
 * Invalidate all React Query caches belonging to connected ERP domains so changes in
 * one screen (e.g. Sales Slip, Payment, Purchase, Production, Past Records, Expenses)
 * immediately propagate across Dashboard, Ledgers, Inventory, Reports, and Profitability.
 */
export function invalidateCrusherGroups(
  queryClient: QueryClient,
  groups: readonly CrusherQueryGroup[]
): void {
  const seen = new Set<string>();
  for (const group of groups) {
    const keys = GROUP_QUERY_KEYS[group];
    for (const queryKey of keys) {
      const tag = queryKey.join("|");
      if (seen.has(tag)) continue;
      seen.add(tag);
      queryClient.invalidateQueries({ queryKey: [...queryKey] });
    }
  }
}
