import { BadRequestException } from "@nestjs/common";
import { Prisma } from "@prisma/client";

export type PastImportType =
  | "CUSTOMER_BALANCES"
  | "CUSTOMER_RECEIPTS"
  | "PAST_SALES"
  | "SUPPLIER_BALANCES"
  | "PAST_PURCHASES";

export type OpeningBalanceMode = "SET" | "ADD" | "SKIP_EXISTING";

export interface ParsedSpreadsheetRow {
  rowNumber: number;
  raw: Record<string, string>;
}

/**
 * Normalize a spreadsheet column header into a lowercase underscore key
 * so common variations ("Opening Balance (Rs.)", "opening_balance") match reliably.
 */
export function normalizeHeaderKey(header: string): string {
  return header
    .replace(/^\uFEFF/, "")
    .trim()
    .toLowerCase()
    .replace(/[%₹]/g, " pct ")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

function splitDelimitedLine(line: string, delimiter: string): string[] {
  const cells: string[] = [];
  let cur = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }
    if (ch === delimiter && !inQuotes) {
      cells.push(cur.trim());
      cur = "";
      continue;
    }
    cur += ch;
  }
  cells.push(cur.trim());
  return cells;
}

/**
 * Parse comma-separated (CSV) or tab-separated (Excel/Sheets paste) text
 * into normalized header-keyed rows.
 */
export function parseSpreadsheetText(rawText: string): {
  headers: string[];
  rows: ParsedSpreadsheetRow[];
} {
  const cleaned = (rawText || "").replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const lines = cleaned.split("\n").filter((l) => l.trim().length > 0);
  if (lines.length < 2) {
    throw new BadRequestException(
      "Provide a header row plus at least one data row (CSV file or pasted Excel rows)."
    );
  }

  const headerLine = lines[0];
  const tabCount = (headerLine.match(/\t/g) || []).length;
  const commaCount = (headerLine.match(/,/g) || []).length;
  const delimiter = tabCount > commaCount ? "\t" : ",";

  const rawHeaders = splitDelimitedLine(headerLine, delimiter);
  const headers = rawHeaders.map(normalizeHeaderKey);
  if (headers.every((h) => !h)) {
    throw new BadRequestException("Spreadsheet header row is empty.");
  }

  const rows: ParsedSpreadsheetRow[] = [];
  for (let i = 1; i < lines.length; i += 1) {
    const cells = splitDelimitedLine(lines[i], delimiter);
    if (cells.every((c) => !c)) continue;
    const record: Record<string, string> = {};
    for (let c = 0; c < headers.length; c += 1) {
      const key = headers[c];
      if (!key) continue;
      record[key] = (cells[c] ?? "").trim();
    }
    rows.push({ rowNumber: i + 1, raw: record });
  }

  if (rows.length === 0) {
    throw new BadRequestException("No non-empty data rows found below the header row.");
  }
  if (rows.length > 2000) {
    throw new BadRequestException("Maximum 2,000 rows per upload batch. Split larger files into parts.");
  }

  return { headers, rows };
}

export function pickField(raw: Record<string, string>, aliases: string[]): string {
  for (const alias of aliases) {
    const val = raw[alias];
    if (val !== undefined && val !== "") return val.trim();
  }
  return "";
}

/**
 * Parse YYYY-MM-DD, DD/MM/YYYY, DD-MM-YYYY, or YYYY/MM/DD into a UTC Date.
 */
export function parsePastDate(raw: string): Date {
  const s = (raw || "").trim();
  if (!s) {
    throw new BadRequestException("Date is required");
  }

  let year: number;
  let month: number;
  let day: number;

  const isoMatch = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(s);
  const dmyMatch = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/.exec(s);

  if (isoMatch) {
    year = Number(isoMatch[1]);
    month = Number(isoMatch[2]);
    day = Number(isoMatch[3]);
  } else if (dmyMatch) {
    day = Number(dmyMatch[1]);
    month = Number(dmyMatch[2]);
    year = Number(dmyMatch[3]);
  } else {
    throw new BadRequestException(
      `Invalid date "${s}". Use YYYY-MM-DD or DD/MM/YYYY.`
    );
  }

  if (year < 1990 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    throw new BadRequestException(`Date out of valid range: "${s}".`);
  }

  const dt = new Date(Date.UTC(year, month - 1, day));
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== month - 1 ||
    dt.getUTCDate() !== day
  ) {
    throw new BadRequestException(`Invalid calendar date: "${s}".`);
  }
  return dt;
}

/**
 * Clean currency/number text (handles Rs, ₹, commas) into Decimal.
 */
export function parseMoney(raw: string, defaultValue = "0"): Prisma.Decimal {
  const cleaned = (raw || "")
    .replace(/₹/g, "")
    .replace(/rs\.?/gi, "")
    .replace(/,/g, "")
    .trim();

  if (!cleaned) {
    return new Prisma.Decimal(defaultValue);
  }
  if (!/^-?\d+(\.\d+)?$/.test(cleaned)) {
    throw new BadRequestException(`Invalid numeric amount "${raw}".`);
  }
  return new Prisma.Decimal(cleaned).toDecimalPlaces(2);
}

export function normalizePaymentMethod(
  raw: string
): "CASH" | "UPI" | "BANK_TRANSFER" | "CHEQUE" {
  const v = (raw || "").trim().toUpperCase().replace(/[^A-Z]/g, "");
  if (!v || v === "CASH") return "CASH";
  if (v === "UPI" || v === "GPAY" || v === "PHONEPE" || v === "PAYTM") return "UPI";
  if (v === "CHEQUE" || v === "CHQ") return "CHEQUE";
  if (
    v === "BANK" ||
    v === "BANKTRANSFER" ||
    v === "NEFT" ||
    v === "RTGS" ||
    v === "IMPS" ||
    v === "ONLINE"
  ) {
    return "BANK_TRANSFER";
  }
  throw new BadRequestException(
    `Unsupported payment mode "${raw}". Use CASH, UPI, BANK_TRANSFER, or CHEQUE.`
  );
}

export function generatePartyCode(prefix: "CUST" | "SUP", name: string, seq: number): string {
  const clean = name
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "")
    .slice(0, 5)
    .padEnd(3, "X");
  return `${prefix}-${clean}-${String(seq).padStart(3, "0")}-${Math.floor(10 + Math.random() * 89)}`;
}

export async function resolveOrCreatePartyInTx(
  tx: Prisma.TransactionClient,
  organizationId: string,
  params: {
    kind: "CUSTOMER" | "SUPPLIER";
    code?: string;
    name: string;
    phone?: string;
    gstin?: string;
    address?: string;
    seqHint: number;
  }
) {
  const cleanName = params.name.trim();
  const cleanCode = params.code?.trim().toUpperCase() || "";

  let existing = cleanCode
    ? await tx.businessParty.findFirst({
        where: { organizationId, code: cleanCode },
      })
    : null;

  if (!existing) {
    existing = await tx.businessParty.findFirst({
      where: {
        organizationId,
        name: { equals: cleanName, mode: "insensitive" },
      },
    });
  }

  if (existing) {
    const patch: Record<string, unknown> = {};
    if (params.kind === "CUSTOMER" && !existing.isCustomer) patch.isCustomer = true;
    if (params.kind === "SUPPLIER" && !existing.isSupplier) patch.isSupplier = true;
    if (!existing.isActive) patch.isActive = true;
    if (params.phone && !existing.phone) patch.phone = params.phone;
    if (params.gstin && !existing.gstin) patch.gstin = params.gstin.toUpperCase();
    if (params.address && !existing.billingAddress) patch.billingAddress = params.address;

    if (Object.keys(patch).length > 0) {
      return tx.businessParty.update({
        where: { id: existing.id },
        data: { ...patch, version: { increment: 1 } },
      });
    }
    return existing;
  }

  const code =
    cleanCode ||
    generatePartyCode(params.kind === "CUSTOMER" ? "CUST" : "SUP", cleanName, params.seqHint);

  return tx.businessParty.create({
    data: {
      organizationId,
      code,
      name: cleanName,
      businessName: cleanName,
      partyCategory: "GENERAL",
      isCustomer: params.kind === "CUSTOMER",
      isSupplier: params.kind === "SUPPLIER",
      phone: params.phone || null,
      gstin: params.gstin ? params.gstin.toUpperCase() : null,
      billingAddress: params.address || null,
      isActive: true,
    },
  });
}

export async function resolveOrCreateTaxConfigInTx(
  tx: Prisma.TransactionClient,
  organizationId: string,
  ratePct: Prisma.Decimal
) {
  const existingAll = await tx.taxConfig.findMany({
    where: { organizationId, isActive: true },
  });
  const matched = existingAll.find((t) =>
    new Prisma.Decimal(t.ratePercent).eq(ratePct)
  );
  if (matched) return matched;

  const rounded = ratePct.toDecimalPlaces(2).toString().replace(".", "_");
  const code = ratePct.eq(0) ? "GST_0" : `GST_${rounded}`;
  return tx.taxConfig.upsert({
    where: { organizationId_code: { organizationId, code } },
    update: { isActive: true, ratePercent: ratePct },
    create: {
      organizationId,
      code,
      name: ratePct.eq(0) ? "GST 0% / Exempt" : `GST ${ratePct.toFixed(0)}%`,
      ratePercent: ratePct,
      isActive: true,
    },
  });
}

export type NormalizedPastRow =
  | {
      kind: "CUSTOMER_BALANCES";
      rowNumber: number;
      code: string;
      name: string;
      phone: string;
      gstin: string;
      address: string;
      defaultTaxPercent: Prisma.Decimal | null;
      openingBalance: Prisma.Decimal;
    }
  | {
      kind: "CUSTOMER_RECEIPTS";
      rowNumber: number;
      paymentDate: Date;
      dateStr: string;
      customerCode: string;
      customerName: string;
      phone: string;
      amount: Prisma.Decimal;
      paymentMethod: "CASH" | "UPI" | "BANK_TRANSFER" | "CHEQUE";
      paymentNumber: string;
      transactionRef: string;
      remarks: string;
    }
  | {
      kind: "PAST_SALES";
      rowNumber: number;
      invoiceDate: Date;
      dateStr: string;
      invoiceNumber: string;
      customerCode: string;
      customerName: string;
      phone: string;
      gstin: string;
      itemDescription: string;
      quantity: Prisma.Decimal;
      unitCode: string;
      unitRate: Prisma.Decimal;
      subtotal: Prisma.Decimal;
      taxPercent: Prisma.Decimal;
      taxAmount: Prisma.Decimal;
      totalAmount: Prisma.Decimal;
      paidAmount: Prisma.Decimal;
      paymentMethod: "CASH" | "UPI" | "BANK_TRANSFER" | "CHEQUE";
      vehicleNumber: string;
    }
  | {
      kind: "SUPPLIER_BALANCES";
      rowNumber: number;
      code: string;
      name: string;
      phone: string;
      gstin: string;
      address: string;
      openingBalance: Prisma.Decimal;
    }
  | {
      kind: "PAST_PURCHASES";
      rowNumber: number;
      invoiceDate: Date;
      dateStr: string;
      invoiceNumber: string;
      supplierCode: string;
      supplierName: string;
      phone: string;
      gstin: string;
      subtotal: Prisma.Decimal;
      taxAmount: Prisma.Decimal;
      otherCharges: Prisma.Decimal;
      totalAmount: Prisma.Decimal;
      paidAmount: Prisma.Decimal;
      paymentMethod: "CASH" | "UPI" | "BANK_TRANSFER" | "CHEQUE";
      notes: string;
    };

export interface ValidatedPastRowResult {
  rowNumber: number;
  ok: boolean;
  error?: string;
  data?: NormalizedPastRow;
  summary: string;
}

function normalizePartyRow(
  importType: "CUSTOMER_BALANCES" | "SUPPLIER_BALANCES",
  rowNumber: number,
  raw: Record<string, string>
): Extract<NormalizedPastRow, { kind: "CUSTOMER_BALANCES" | "SUPPLIER_BALANCES" }> {
  const name = pickField(raw, [
    "customer_name",
    "supplier_name",
    "party_name",
    "name",
    "customer",
    "supplier",
  ]);
  if (!name) {
    throw new BadRequestException(
      importType === "CUSTOMER_BALANCES"
        ? "Customer Name is required"
        : "Supplier Name is required"
    );
  }
  const code = pickField(raw, ["code", "customer_code", "supplier_code", "party_code"]);
  const phone = pickField(raw, ["phone", "mobile", "contact", "phone_no", "mobile_no"]);
  const gstin = pickField(raw, ["gstin", "gst_no", "gstin_no"]);
  const address = pickField(raw, ["address", "billing_address", "location", "city"]);
  const balRaw = pickField(raw, [
    "opening_balance_rs",
    "opening_balance_due_rs",
    "opening_balance",
    "credit_balance",
    "balance_due",
    "balance",
    "due",
    "amount",
  ]);
  const openingBalance = parseMoney(balRaw, "0");

  if (importType === "CUSTOMER_BALANCES") {
    const gstRaw = pickField(raw, [
      "default_gst_pct",
      "default_gst",
      "gst_pct",
      "gst",
      "tax_pct",
    ]);
    const defaultTaxPercent = gstRaw ? parseMoney(gstRaw, "0") : null;
    if (defaultTaxPercent && (defaultTaxPercent.lt(0) || defaultTaxPercent.gt(28))) {
      throw new BadRequestException("Default GST % must be between 0 and 28.");
    }
    return {
      kind: "CUSTOMER_BALANCES",
      rowNumber,
      code,
      name,
      phone,
      gstin,
      address,
      defaultTaxPercent,
      openingBalance,
    };
  }

  return {
    kind: "SUPPLIER_BALANCES",
    rowNumber,
    code,
    name,
    phone,
    gstin,
    address,
    openingBalance,
  };
}

function normalizeReceiptRow(
  rowNumber: number,
  raw: Record<string, string>
): Extract<NormalizedPastRow, { kind: "CUSTOMER_RECEIPTS" }> {
  const dateRaw = pickField(raw, ["date", "payment_date", "receipt_date"]);
  const paymentDate = parsePastDate(dateRaw);
  const customerName = pickField(raw, ["customer_name", "customer", "party_name", "name"]);
  if (!customerName) throw new BadRequestException("Customer Name is required");
  const customerCode = pickField(raw, ["customer_code", "code"]);
  const phone = pickField(raw, ["phone", "mobile"]);
  const amountRaw = pickField(raw, ["amount_rs", "amount_received", "amount", "paid", "cash_paid"]);
  const amount = parseMoney(amountRaw, "0");
  if (amount.lte(0)) throw new BadRequestException("Receipt amount must be greater than 0");
  const paymentMethod = normalizePaymentMethod(
    pickField(raw, ["payment_mode", "payment_method", "mode", "method"])
  );
  const paymentNumber = pickField(raw, ["receipt_no", "payment_no", "payment_number", "ref_no"]);
  const transactionRef = pickField(raw, ["transaction_ref", "utr", "reference", "ref"]);
  const remarks = pickField(raw, ["remarks", "reference_remarks", "notes", "note"]);

  return {
    kind: "CUSTOMER_RECEIPTS",
    rowNumber,
    paymentDate,
    dateStr: paymentDate.toISOString().slice(0, 10),
    customerCode,
    customerName,
    phone,
    amount,
    paymentMethod,
    paymentNumber,
    transactionRef,
    remarks,
  };
}

function normalizePastSaleRow(
  rowNumber: number,
  raw: Record<string, string>
): Extract<NormalizedPastRow, { kind: "PAST_SALES" }> {
  const dateRaw = pickField(raw, ["date", "bill_date", "invoice_date", "sale_date", "dispatch_date"]);
  const invoiceDate = parsePastDate(dateRaw);
  const customerName = pickField(raw, ["customer_name", "customer", "party_name", "name"]);
  if (!customerName) throw new BadRequestException("Customer Name is required");
  const customerCode = pickField(raw, ["customer_code", "code"]);
  const phone = pickField(raw, ["phone", "mobile"]);
  const gstin = pickField(raw, ["gstin", "gst_no"]);
  const invoiceNumber = pickField(raw, [
    "bill_slip_no",
    "bill_no",
    "slip_no",
    "invoice_no",
    "invoice_number",
    "challan_no",
  ]);
  const itemDescription =
    pickField(raw, ["material_item", "material", "item", "description", "product"]) ||
    "Crushed Material (Past Record)";
  const quantity = parseMoney(pickField(raw, ["quantity", "qty"]), "1");
  if (quantity.lte(0)) throw new BadRequestException("Quantity must be greater than 0");
  const rawUnit = (pickField(raw, ["unit", "unit_code"]) || "CM").trim().toUpperCase();
  const unitCode = rawUnit === "TRIP" || rawUnit === "TRIPS" ? "TRIP" : "CM";
  const unitRateRaw = pickField(raw, ["rate_rs", "rate", "unit_rate", "price"]);
  const subtotalRaw = pickField(raw, ["subtotal_taxable_rs", "subtotal", "taxable_rs", "taxable_amount", "taxable"]);
  const taxPctRaw = pickField(raw, ["gst_pct", "gst", "tax_pct", "tax_percent"]);
  const taxAmtRaw = pickField(raw, ["gst_amount_rs", "gst_amount", "tax_amount", "gst_rs"]);
  const totalRaw = pickField(raw, ["total_amount_rs", "total_amount", "total", "bill_amount", "amount"]);
  const paidRaw = pickField(raw, ["paid_amount_rs", "paid_amount", "paid", "cash_paid"]);
  const vehicleNumber = pickField(raw, ["vehicle_no", "vehicle_number", "vehicle", "lorry_no"]);
  const paymentMethod = normalizePaymentMethod(
    pickField(raw, ["payment_mode", "payment_method", "mode"])
  );

  const taxPercent = parseMoney(taxPctRaw, "0");
  if (taxPercent.lt(0) || taxPercent.gt(28)) {
    throw new BadRequestException("GST % must be between 0 and 28.");
  }

  let unitRate = unitRateRaw ? parseMoney(unitRateRaw, "0") : new Prisma.Decimal(0);
  let subtotal = subtotalRaw ? parseMoney(subtotalRaw, "0") : new Prisma.Decimal(0);

  if (!subtotalRaw && unitRateRaw) {
    subtotal = quantity.mul(unitRate).toDecimalPlaces(2);
  }
  if (!unitRateRaw && subtotal.gt(0)) {
    unitRate = subtotal.div(quantity).toDecimalPlaces(2);
  }

  let taxAmount = taxAmtRaw
    ? parseMoney(taxAmtRaw, "0")
    : subtotal.mul(taxPercent).div(100).toDecimalPlaces(2);
  let totalAmount = totalRaw
    ? parseMoney(totalRaw, "0")
    : subtotal.plus(taxAmount).toDecimalPlaces(2);

  if (!subtotalRaw && !unitRateRaw && totalRaw && totalAmount.gt(0)) {
    if (taxAmtRaw) {
      subtotal = totalAmount.minus(taxAmount).toDecimalPlaces(2);
    } else if (taxPercent.gt(0)) {
      const divisor = new Prisma.Decimal(1).plus(taxPercent.div(100));
      subtotal = totalAmount.div(divisor).toDecimalPlaces(2);
      taxAmount = totalAmount.minus(subtotal).toDecimalPlaces(2);
    } else {
      subtotal = totalAmount;
    }
    unitRate = subtotal.div(quantity).toDecimalPlaces(2);
  }

  if (totalAmount.lte(0)) {
    throw new BadRequestException("Total Amount (or Quantity * Rate) must be greater than 0");
  }

  const paidAmount = parseMoney(paidRaw, "0");
  if (paidAmount.lt(0) || paidAmount.gt(totalAmount)) {
    throw new BadRequestException("Paid Amount must be between 0 and Total Amount");
  }

  return {
    kind: "PAST_SALES",
    rowNumber,
    invoiceDate,
    dateStr: invoiceDate.toISOString().slice(0, 10),
    invoiceNumber,
    customerCode,
    customerName,
    phone,
    gstin,
    itemDescription: itemDescription.slice(0, 200),
    quantity,
    unitCode,
    unitRate,
    subtotal,
    taxPercent,
    taxAmount,
    totalAmount,
    paidAmount,
    paymentMethod,
    vehicleNumber: vehicleNumber.slice(0, 255),
  };
}

function normalizePastPurchaseRow(
  rowNumber: number,
  raw: Record<string, string>
): Extract<NormalizedPastRow, { kind: "PAST_PURCHASES" }> {
  const dateRaw = pickField(raw, ["date", "bill_date", "invoice_date", "purchase_date"]);
  const invoiceDate = parsePastDate(dateRaw);
  const supplierName = pickField(raw, ["supplier_name", "supplier", "party_name", "name"]);
  if (!supplierName) throw new BadRequestException("Supplier Name is required");
  const supplierCode = pickField(raw, ["supplier_code", "code"]);
  const phone = pickField(raw, ["phone", "mobile"]);
  const gstin = pickField(raw, ["gstin", "gst_no"]);
  const invoiceNumber = pickField(raw, [
    "bill_invoice_no",
    "bill_no",
    "invoice_no",
    "invoice_number",
    "ref_no",
  ]);
  const subtotalRaw = pickField(raw, ["subtotal_rs", "subtotal", "taxable_rs", "taxable"]);
  const taxRaw = pickField(raw, ["gst_amount_rs", "gst_amount", "tax_amount", "gst_rs"]);
  const otherRaw = pickField(raw, ["other_charges_rs", "other_charges", "freight"]);
  const totalRaw = pickField(raw, ["total_amount_rs", "total_amount", "total", "amount"]);
  const paidRaw = pickField(raw, ["paid_amount_rs", "paid_amount", "paid"]);
  const paymentMethod = normalizePaymentMethod(
    pickField(raw, ["payment_mode", "payment_method", "mode"])
  );
  const notesRaw = pickField(raw, ["material_description", "material", "description", "notes"]);

  const taxAmount = parseMoney(taxRaw, "0");
  const otherCharges = parseMoney(otherRaw, "0");
  let subtotal = subtotalRaw ? parseMoney(subtotalRaw, "0") : new Prisma.Decimal(0);
  let totalAmount = totalRaw ? parseMoney(totalRaw, "0") : subtotal.plus(taxAmount).plus(otherCharges);

  if (!subtotalRaw && totalRaw) {
    subtotal = totalAmount.minus(taxAmount).minus(otherCharges).toDecimalPlaces(2);
    if (subtotal.lt(0)) subtotal = totalAmount;
  }
  if (totalAmount.lte(0)) {
    throw new BadRequestException("Purchase Total Amount must be greater than 0");
  }

  const paidAmount = parseMoney(paidRaw, "0");
  if (paidAmount.lt(0) || paidAmount.gt(totalAmount)) {
    throw new BadRequestException("Paid Amount must be between 0 and Total Amount");
  }

  return {
    kind: "PAST_PURCHASES",
    rowNumber,
    invoiceDate,
    dateStr: invoiceDate.toISOString().slice(0, 10),
    invoiceNumber,
    supplierCode,
    supplierName,
    phone,
    gstin,
    subtotal,
    taxAmount,
    otherCharges,
    totalAmount,
    paidAmount,
    paymentMethod,
    notes: notesRaw.slice(0, 255),
  };
}

export function validateAndNormalizePastImport(
  importType: PastImportType,
  rawText: string
): { headers: string[]; rows: ValidatedPastRowResult[] } {
  const { headers, rows } = parseSpreadsheetText(rawText);

  const results: ValidatedPastRowResult[] = rows.map(({ rowNumber, raw }) => {
    try {
      let data: NormalizedPastRow;
      let summary = "";

      if (importType === "CUSTOMER_BALANCES" || importType === "SUPPLIER_BALANCES") {
        data = normalizePartyRow(importType, rowNumber, raw);
        summary = `${data.name} — Opening: Rs.${data.openingBalance.toFixed(2)}`;
      } else if (importType === "CUSTOMER_RECEIPTS") {
        data = normalizeReceiptRow(rowNumber, raw);
        summary = `${data.dateStr} • ${data.customerName} — Rs.${data.amount.toFixed(2)} (${data.paymentMethod})`;
      } else if (importType === "PAST_SALES") {
        data = normalizePastSaleRow(rowNumber, raw);
        const due = data.totalAmount.minus(data.paidAmount);
        summary = `${data.dateStr} • ${data.customerName} — Bill Rs.${data.totalAmount.toFixed(2)} (Paid Rs.${data.paidAmount.toFixed(2)}, Due Rs.${due.toFixed(2)})`;
      } else {
        data = normalizePastPurchaseRow(rowNumber, raw);
        const due = data.totalAmount.minus(data.paidAmount);
        summary = `${data.dateStr} • ${data.supplierName} — Bill Rs.${data.totalAmount.toFixed(2)} (Paid Rs.${data.paidAmount.toFixed(2)}, Due Rs.${due.toFixed(2)})`;
      }

      return { rowNumber, ok: true, data, summary };
    } catch (err) {
      return {
        rowNumber,
        ok: false,
        error: err instanceof Error ? err.message : "Invalid row",
        summary: `Row ${rowNumber}`,
      };
    }
  });

  return { headers, rows: results };
}
