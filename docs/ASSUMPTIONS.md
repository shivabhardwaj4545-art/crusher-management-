# aiKODX ERP — Assumptions & Pending Owner Confirmations

> Living document maintained per Operating Rules & Crusher Implementation Plan (Section 14 / Section 42).

## Architecture & Configuration Principles
1. **Departments:** Three primary operational departments (`CIVIL`, `ELECTRICAL`, `CRUSHER`) plus cross-department transfers and an isolated mobile site employee portal (`/site`).
2. **No Hardcoded Business Rules:** Tax rates, units of measure, material unit conversions, rate approval thresholds, invoice timing, production cadence, and RBAC roles are stored per organization in dedicated configuration tables (`ConfigSetting`, `CrusherPlant`, `MaterialUnitConversion`, `ApprovalRule`, `Role`).
3. **No Universal Weight-to-Volume Conversion:** Volume (`m³`, `CFT`, `LOAD`) to weight (`MT`, `KG`) conversions are only performed using verified material-specific `MaterialUnitConversion` records.
4. **Statutory Compliance:** GST, e-invoice, e-way bill, and mining/royalty statutory compliance are **not claimed** until jurisdiction-specific rules are confirmed, implemented, and verified.
5. **GPS Integration:** Implemented via a provider-independent interface; live vehicle coordinates require confirmed GPS hardware/vendor credentials and are never fabricated.

## Pending Owner Confirmations (Section 42)
1. Whether material quantities are measured primarily in cubic metres (`m³`), metric tonnes (`MT`), cubic feet (`CFT`), truckloads (`LOAD`), or multiple units.
2. Whether a weighbridge exists at each crusher plant.
3. Whether the weighbridge supports digital serial/API integration.
4. Whether GPS hardware is already installed on company/rented vehicles.
5. GPS provider name and available integration APIs/webhooks.
6. Whether diesel is purchased in bulk into storage tanks, directly from petrol pumps, or both.
7. Whether production is recorded daily, shift-wise, or batch-wise.
8. Who approves customer selling rates (Owner, Crusher Manager, or multi-level).
9. Whether all customer selling rates require approval or only discounted/below-floor rates.
10. Exact timing of invoice generation (at dispatch/gate exit, after delivery, or consolidated).
11. Whether one invoice can cover multiple truck dispatches.
12. Whether the crusher supplies materials to Civil projects as internal stock transfers or inter-company sales.
13. Whether **6mm aggregate** and **6mm gitty** are separate products or the same product (kept separate and configurable by default).
14. Whether Tally or other external accounting software export/sync is required.
15. Legal entity and GST registration structure across Civil, Electrical, and Crusher operations.
16. Exact government compliance, mining permit, and royalty rules applicable per plant/source.
17. Vehicle rental calculation methods (per-trip, daily, monthly) and driver bata/trip wage rules.
18. Employee salary, overtime, and statutory payroll calculation rules.
19. Existing tax invoice and delivery challan print formats/templates — **Dispatch Slip Confirmed (Dec 2026):** Owner provided manual bill/challan book (`JADUMONI STONE CRUSHER`, `DIPA, DIST.- LOWER SIANG (A.P.)`, `Mob.- 7002435921, 8822885116`) containing fields: `Sl. No`, `Time`, `Date`, `From`, `A/C`, `Vehicle No`, `Supply Challan No.`, `T.P. No.`, `Materials`, `Quantity`, `Amount`, `Sign of Driver`, and `Sign of Issuing`. Implemented as a printable Dispatch & Bill Slip format while retaining A4 Tax Invoice templates until final tax-invoice layout confirmation.
20. Total number of crusher plants and own material sources.
21. Opening stock, fuel tank balances, and customer/supplier opening balance migration data.
22. Confirmation that the owner's term **"CM"** means **cubic metres (`m³`)**.
23. Confirmation that the owner's term **"escalator"** means **excavator**.
