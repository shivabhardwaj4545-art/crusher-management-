export interface PdfCustomerHistoryInput {
  firm: {
    firmName: string;
    address: string;
    contactPhones: string;
    gstin?: string | null;
  };
  customer: {
    code: string;
    name: string;
    businessName?: string | null;
    phone?: string | null;
    billingAddress?: string | null;
    gstin?: string | null;
    defaultTaxPercent: string;
  };
  period: {
    dateFrom?: string | null;
    dateTo?: string | null;
  };
  summary: {
    openingBalance: string;
    openingDrCr: string;
    periodDebitSales: string;
    periodTaxable: string;
    periodGst: string;
    periodCashPaid: string;
    periodBankPaid: string;
    periodReturns: string;
    closingBalance: string;
    closingDrCr: string;
  };
  entries: Array<{
    date: string;
    drCr: string;
    particulars: string;
    vchType: string;
    vchNo: string;
    debit: string;
    credit: string;
    runningBalance: string;
    runningDrCr: string;
  }>;
  dispatches: Array<{
    serialNo?: string | null;
    dispatchNumber: string;
    supplyChallanNo?: string | null;
    challanNumber: string;
    dispatchDate: string;
    vehicleNumber: string;
    transportCharges?: string | number;
    royaltyCharges?: string | number;
    status: string;
    items: Array<{
      dispatchedQty: string;
      unitCode: string;
      approvedRate: string;
      taxPercent?: string;
      totalLineAmount: string;
      material: { name: string };
    }>;
  }>;
  payments: Array<{
    paymentNumber: string;
    paymentDate: string;
    paymentMethod: string;
    transactionRef?: string | null;
    amountReceived: string;
    status: string;
  }>;
}

function pdfClean(input: string): string {
  return String(input ?? "")
    .replace(/₹/g, "Rs.")
    .replace(/[^\x20-\x7E]/g, " ")
    .replace(/\\/g, "\\\\")
    .replace(/\(/g, "\\(")
    .replace(/\)/g, "\\)");
}

function fmtAmt(v: string | number): string {
  const n = Number(v || 0);
  return `Rs. ${n.toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function truncateText(str: string, maxChars: number): string {
  if (str.length <= maxChars) return str;
  return `${str.slice(0, Math.max(0, maxChars - 3))}...`;
}

/**
 * Estimates rendered width in points for standard PDF Type1 Helvetica / Helvetica-Bold
 * before PDF literal escaping so right-alignment does not double-count backslashes or clip caps.
 */
function estimatePdfTextWidth(text: string, size: number, bold: boolean): number {
  const display = String(text ?? "")
    .replace(/₹/g, "Rs.")
    .replace(/[^\x20-\x7E]/g, " ");
  let units = 0;
  for (let i = 0; i < display.length; i++) {
    const ch = display[i];
    if (ch === " ") {
      units += 0.28;
    } else if (".,:;!'|iIljtfr".includes(ch)) {
      units += bold ? 0.33 : 0.30;
    } else if ("MWm%&@".includes(ch)) {
      units += bold ? 0.88 : 0.84;
    } else if (ch >= "A" && ch <= "Z") {
      units += bold ? 0.71 : 0.67;
    } else if (ch >= "0" && ch <= "9") {
      units += 0.56;
    } else {
      units += bold ? 0.56 : 0.51;
    }
  }
  return units * size;
}

/**
 * Generates a real, multi-page A4 binary PDF document (PDF 1.4 with standard Type1 Helvetica fonts)
 * so users can download complete Customer History directly as a `.pdf` file without external deps.
 */
export function buildCustomerHistoryPdfBlob(data: PdfCustomerHistoryInput): Blob {
  const pageWidth = 595.28;
  const pageHeight = 841.89;
  const leftMargin = 34;
  const rightEdge = pageWidth - 34;
  const bottomMargin = 42;

  const pages: string[][] = [];
  let cmds: string[] = [];
  let y = pageHeight - 40;

  const startNewPage = (continued = false) => {
    if (cmds.length > 0) pages.push(cmds);
    cmds = [];
    if (continued) {
      cmds.push("0.059 0.439 0.592 rg");
      cmds.push(`${leftMargin} ${pageHeight - 36} ${rightEdge - leftMargin} 20 re f`);
      cmds.push("BT /F2 9 Tf 1 1 1 rg");
      cmds.push(
        `1 0 0 1 ${leftMargin + 8} ${pageHeight - 29} Tm (${pdfClean(
          `${data.firm.firmName} - Customer History (${data.customer.businessName || data.customer.name})`
        )}) Tj ET`
      );
      y = pageHeight - 54;
    } else {
      y = pageHeight - 38;
    }
  };

  const ensureSpace = (needed: number) => {
    if (y - needed < bottomMargin) {
      startNewPage(true);
    }
  };

  const drawText = (
    text: string,
    x: number,
    yPos: number,
    size = 9,
    bold = false,
    rgb = "0.1 0.12 0.16"
  ) => {
    cmds.push(`BT /${bold ? "F2" : "F1"} ${size} Tf ${rgb} rg`);
    cmds.push(`1 0 0 1 ${x.toFixed(2)} ${yPos.toFixed(2)} Tm (${pdfClean(text)}) Tj ET`);
  };

  const drawRightText = (
    text: string,
    rightX: number,
    yPos: number,
    size = 9,
    bold = false,
    rgb = "0.1 0.12 0.16"
  ) => {
    const approxWidth = estimatePdfTextWidth(text, size, bold);
    drawText(text, Math.max(leftMargin, rightX - approxWidth), yPos, size, bold, rgb);
  };

  const drawLine = (x1: number, y1: number, x2: number, y2: number, lw = 0.6, rgb = "0.8 0.84 0.88") => {
    cmds.push(`${lw} w ${rgb} RG ${x1.toFixed(2)} ${y1.toFixed(2)} m ${x2.toFixed(2)} ${y2.toFixed(2)} l S`);
  };

  // Page 1 Header Banner
  startNewPage(false);
  cmds.push("0.059 0.439 0.592 rg");
  cmds.push(`${leftMargin} ${y - 46} ${rightEdge - leftMargin} 52 re f`);
  cmds.push("0.961 0.557 0.149 rg");
  cmds.push(`${leftMargin} ${y - 49} ${rightEdge - leftMargin} 3 re f`);

  drawText(data.firm.firmName.toUpperCase(), leftMargin + 12, y - 14, 14, true, "1 1 1");
  drawText(
    `${data.firm.address} | ${data.firm.contactPhones}${data.firm.gstin ? ` | GSTIN: ${data.firm.gstin}` : ""}`,
    leftMargin + 12,
    y - 30,
    8.5,
    false,
    "0.9 0.95 0.98"
  );
  drawRightText("CUSTOMER HISTORY REPORT", rightEdge - 10, y - 14, 10, true, "1 0.85 0.65");
  drawRightText(`Generated: ${new Date().toISOString().slice(0, 10)}`, rightEdge - 10, y - 30, 8, false, "0.9 0.95 0.98");
  y -= 66;

  // Customer Block
  const custTitle = data.customer.businessName || data.customer.name;
  drawText(`Customer: ${custTitle} (${data.customer.code})`, leftMargin, y, 11, true, "0.035 0.294 0.4");
  drawRightText(
    `Period: ${data.period.dateFrom || "Beginning"} to ${data.period.dateTo || "Today"}`,
    rightEdge,
    y,
    8.5,
    true,
    "0.3 0.35 0.42"
  );
  y -= 14;
  const custMeta = [
    data.customer.billingAddress ? `Addr: ${data.customer.billingAddress}` : null,
    data.customer.phone ? `Mob: ${data.customer.phone}` : null,
    data.customer.gstin ? `GSTIN: ${data.customer.gstin}` : null,
    `Default GST: ${data.customer.defaultTaxPercent}%`,
  ]
    .filter(Boolean)
    .join(" | ");
  drawText(truncateText(custMeta, 110), leftMargin, y, 8.5, false, "0.35 0.4 0.48");
  y -= 14;

  // Summary Box
  cmds.push("0.97 0.98 0.99 rg");
  cmds.push(`${leftMargin} ${y - 40} ${rightEdge - leftMargin} 40 re f`);
  cmds.push("0.6 w 0.82 0.86 0.9 RG");
  cmds.push(`${leftMargin} ${y - 40} ${rightEdge - leftMargin} 40 re S`);

  const colW = (rightEdge - leftMargin) / 5;
  const kpis = [
    { label: "OPENING BAL", val: `${fmtAmt(data.summary.openingBalance)} ${data.summary.openingDrCr}` },
    { label: "SALES (w/ GST)", val: fmtAmt(data.summary.periodDebitSales) },
    { label: "CASH PAID", val: fmtAmt(data.summary.periodCashPaid) },
    { label: "BANK / UPI PAID", val: fmtAmt(data.summary.periodBankPaid) },
    { label: "CLOSING DUE", val: `${fmtAmt(data.summary.closingBalance)} ${data.summary.closingDrCr}` },
  ];
  kpis.forEach((k, idx) => {
    const kx = leftMargin + idx * colW + 8;
    drawText(k.label, kx, y - 13, 7, true, "0.4 0.45 0.52");
    drawText(
      k.val,
      kx,
      y - 29,
      8.5,
      true,
      idx === 4 && Number(data.summary.closingBalance) > 0 ? "0.75 0.1 0.1" : "0.08 0.12 0.18"
    );
  });
  y -= 58;

  // Section 1: Chronological Ledger Statement
  ensureSpace(45);
  drawText("1. LEDGER ACCOUNT STATEMENT (CHRONOLOGICAL)", leftMargin, y, 10, true, "0.059 0.439 0.592");
  y -= 10;
  drawLine(leftMargin, y, rightEdge, y, 1, "0.059 0.439 0.592");
  y -= 13;
  drawText("Date", leftMargin + 2, y, 8, true);
  drawText("Particulars", leftMargin + 64, y, 8, true);
  drawText("Vch Type", leftMargin + 220, y, 8, true);
  drawText("Vch No.", leftMargin + 278, y, 8, true);
  drawRightText("Debit", leftMargin + 408, y, 8, true);
  drawRightText("Credit", leftMargin + 474, y, 8, true);
  drawRightText("Balance", rightEdge - 2, y, 8, true);
  y -= 5;
  drawLine(leftMargin, y, rightEdge, y, 0.7, "0.7 0.75 0.8");
  y -= 12;

  // Opening row
  drawText(data.period.dateFrom || "-", leftMargin + 2, y, 8);
  drawText(`${data.summary.openingDrCr} Opening Balance`, leftMargin + 64, y, 8, true);
  drawRightText(
    data.summary.openingDrCr === "Dr" && Number(data.summary.openingBalance) > 0
      ? fmtAmt(data.summary.openingBalance)
      : "-",
    leftMargin + 408,
    y,
    8
  );
  drawRightText(
    data.summary.openingDrCr === "Cr" && Number(data.summary.openingBalance) > 0
      ? fmtAmt(data.summary.openingBalance)
      : "-",
    leftMargin + 474,
    y,
    8
  );
  drawRightText(`${fmtAmt(data.summary.openingBalance)} ${data.summary.openingDrCr}`, rightEdge - 2, y, 8, true);
  y -= 14;

  for (const e of data.entries) {
    ensureSpace(20);
    drawText(e.date, leftMargin + 2, y, 8);
    drawText(truncateText(`${e.drCr} ${e.particulars}`, 30), leftMargin + 64, y, 8, true);
    drawText(truncateText(e.vchType, 12), leftMargin + 220, y, 8);
    drawText(truncateText(e.vchNo, 14), leftMargin + 278, y, 7.5);
    drawRightText(Number(e.debit) > 0 ? fmtAmt(e.debit) : "-", leftMargin + 408, y, 8);
    drawRightText(Number(e.credit) > 0 ? fmtAmt(e.credit) : "-", leftMargin + 474, y, 8);
    drawRightText(`${fmtAmt(e.runningBalance)} ${e.runningDrCr}`, rightEdge - 2, y, 8);
    y -= 13;
  }

  drawLine(leftMargin, y + 6, rightEdge, y + 6, 0.7, "0.6 0.65 0.7");
  drawText("Closing Balance Due", leftMargin + 64, y - 4, 8.5, true, "0.75 0.1 0.1");
  drawRightText(
    `${fmtAmt(data.summary.closingBalance)} ${data.summary.closingDrCr}`,
    rightEdge - 2,
    y - 4,
    8.5,
    true,
    "0.75 0.1 0.1"
  );
  y -= 26;

  // Section 2: Sales Slips & Material Dispatches
  ensureSpace(45);
  drawText(`2. SALES SLIPS & MATERIAL DISPATCHES (${data.dispatches.length})`, leftMargin, y, 10, true, "0.059 0.439 0.592");
  y -= 10;
  drawLine(leftMargin, y, rightEdge, y, 1, "0.059 0.439 0.592");
  y -= 13;
  drawText("Date", leftMargin + 2, y, 8, true);
  drawText("Slip / Dispatch #", leftMargin + 60, y, 8, true);
  drawText("Vehicle", leftMargin + 170, y, 8, true);
  drawText("Materials & Qty", leftMargin + 245, y, 8, true);
  drawRightText("Amount", rightEdge - 2, y, 8, true);
  y -= 5;
  drawLine(leftMargin, y, rightEdge, y, 0.7, "0.7 0.75 0.8");
  y -= 12;

  if (data.dispatches.length === 0) {
    drawText("No sales slips recorded in this period.", leftMargin + 4, y, 8, false, "0.45 0.5 0.55");
    y -= 16;
  } else {
    for (const d of data.dispatches) {
      ensureSpace(20);
      const slipLabel = d.serialNo ? `Sl.${d.serialNo} (${d.dispatchNumber})` : d.dispatchNumber;
      const matText = d.items
        .map((i) => `${i.material.name} ${Number(i.dispatchedQty)} ${i.unitCode}`)
        .join(", ");
      const slipTotal =
        d.items.reduce((s, i) => s + Number(i.totalLineAmount), 0) +
        Number(d.transportCharges || 0) +
        Number(d.royaltyCharges || 0);

      drawText(d.dispatchDate.slice(0, 10), leftMargin + 2, y, 8);
      drawText(truncateText(slipLabel, 22), leftMargin + 60, y, 8, true);
      drawText(truncateText(d.vehicleNumber, 14), leftMargin + 170, y, 8);
      drawText(truncateText(matText, 36), leftMargin + 245, y, 7.5);
      drawRightText(
        `${fmtAmt(slipTotal)}${d.status === "CANCELLED" ? " [CANC]" : ""}`,
        rightEdge - 2,
        y,
        8,
        true
      );
      y -= 13;
    }
  }
  y -= 12;

  // Section 3: Payment Receipts History
  ensureSpace(45);
  drawText(`3. PAYMENT RECEIPTS - CASH / BANK / UPI (${data.payments.length})`, leftMargin, y, 10, true, "0.059 0.439 0.592");
  y -= 10;
  drawLine(leftMargin, y, rightEdge, y, 1, "0.059 0.439 0.592");
  y -= 13;
  drawText("Date", leftMargin + 2, y, 8, true);
  drawText("Receipt #", leftMargin + 66, y, 8, true);
  drawText("Method", leftMargin + 160, y, 8, true);
  drawText("Reference", leftMargin + 245, y, 8, true);
  drawText("Status", leftMargin + 380, y, 8, true);
  drawRightText("Amount", rightEdge - 2, y, 8, true);
  y -= 5;
  drawLine(leftMargin, y, rightEdge, y, 0.7, "0.7 0.75 0.8");
  y -= 12;

  if (data.payments.length === 0) {
    drawText("No payment receipts recorded in this period.", leftMargin + 4, y, 8, false, "0.45 0.5 0.55");
    y -= 16;
  } else {
    for (const p of data.payments) {
      ensureSpace(18);
      drawText(p.paymentDate.slice(0, 10), leftMargin + 2, y, 8);
      drawText(p.paymentNumber, leftMargin + 66, y, 8, true);
      drawText(p.paymentMethod, leftMargin + 160, y, 8);
      drawText(truncateText(p.transactionRef || "-", 24), leftMargin + 245, y, 8);
      drawText(p.status, leftMargin + 380, y, 8);
      drawRightText(fmtAmt(p.amountReceived), rightEdge - 2, y, 8, true);
      y -= 13;
    }
  }

  pages.push(cmds);

  // Add page footer numbers
  const totalPages = pages.length;
  pages.forEach((pCmds, idx) => {
    const fText = `Page ${idx + 1} of ${totalPages} - ${pdfClean(data.firm.firmName)}`;
    pCmds.push("BT /F1 7.5 Tf 0.45 0.5 0.55 rg");
    pCmds.push(`1 0 0 1 ${leftMargin} 20 Tm (${fText}) Tj ET`);
  });

  return assemblePdfBlob(pages, pageWidth, pageHeight);
}

function assemblePdfBlob(pages: string[][], pageWidth: number, pageHeight: number): Blob {
  // Assemble valid PDF 1.4 byte structure
  const objects: string[] = [];
  objects.push("<< /Type /Catalog /Pages 2 0 R >>"); // 1
  const pageObjStart = 5;
  const kidsRefs = pages.map((_, i) => `${pageObjStart + i * 2} 0 R`).join(" ");
  objects.push(`<< /Type /Pages /Kids [${kidsRefs}] /Count ${pages.length} >>`); // 2
  objects.push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"); // 3
  objects.push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>"); // 4

  pages.forEach((pCmds, i) => {
    const pageObjId = pageObjStart + i * 2;
    const contentObjId = pageObjId + 1;
    const stream = pCmds.join("\n");
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentObjId} 0 R >>`
    );
    objects.push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
  });

  let pdfStr = "%PDF-1.4\n";
  const offsets: number[] = [0];
  objects.forEach((body, idx) => {
    offsets.push(pdfStr.length);
    pdfStr += `${idx + 1} 0 obj\n${body}\nendobj\n`;
  });

  const xrefOffset = pdfStr.length;
  pdfStr += `xref\n0 ${objects.length + 1}\n`;
  pdfStr += "0000000000 65535 f \n";
  for (let i = 1; i <= objects.length; i++) {
    pdfStr += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }
  pdfStr += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;

  return new Blob([pdfStr], { type: "application/pdf" });
}

export interface MonthlyRecordPdfInput {
  month: string;
  monthLabel: string;
  dateFrom: string;
  dateTo: string;
  firm: {
    firmName: string;
    address: string;
    contactPhones: string;
    gstin?: string | null;
  };
  summary: {
    salesCount: number;
    salesTaxableRs: string;
    salesGstRs: string;
    salesTotalRs: string;
    collectionsCount: number;
    cashCollectedRs: string;
    bankUpiCollectedRs: string;
    totalCollectedRs: string;
    purchasesCount: number;
    purchasesMaterialRs: string;
    purchasesTotalCostRs: string;
    supplierPaidInMonthRs: string;
    totalCustomerCreditDueRs: string;
    totalSupplierPayableDueRs: string;
  };
  salesRecords: Array<{
    date: string;
    serialNo: string;
    dispatchNumber: string;
    challanNumber: string;
    transitDocNo: string;
    customerName: string;
    vehicleNumber: string;
    driverName: string;
    materialsSummary: string;
    subtotalRs: string;
    gstRs: string;
    transportRoyaltyRs: string;
    totalAmountRs: string;
    paidAmountRs: string;
    balanceDueRs: string;
    status: string;
  }>;
  purchaseRecords: Array<{
    date: string;
    referenceNo: string;
    sourcingMode: string;
    supplierOrSource: string;
    vehicleNumber: string;
    royaltyChallanNo: string;
    materialsSummary: string;
    materialValueRs: string;
    extraChargesRs: string;
    taxRs: string;
    totalCostRs: string;
    paidAmountRs: string;
    payableDueRs: string;
    status: string;
  }>;
  customerCreditSummary: Array<{
    code: string;
    name: string;
    phone: string;
    openingDueRs: string;
    monthSalesRs: string;
    monthCashPaidRs: string;
    monthBankUpiPaidRs: string;
    monthTotalPaidRs: string;
    closingDueRs: string;
  }>;
  paymentReceipts: Array<{
    date: string;
    paymentNumber: string;
    customerName: string;
    paymentMethod: string;
    transactionRef: string;
    amountRs: string;
  }>;
  supplierCreditSummary: Array<{
    code: string;
    name: string;
    phone: string;
    monthPurchasesRs: string;
    monthPaidRs: string;
    closingPayableDueRs: string;
  }>;
}

/**
 * Generates a complete monthly Sales + Purchase + Credit Record PDF report in A4 Landscape
 * so multi-column currency tables never overlap or clip.
 */
export function buildMonthlyRecordPdfBlob(data: MonthlyRecordPdfInput): Blob {
  const pageWidth = 841.89;
  const pageHeight = 595.28;
  const leftMargin = 28;
  const rightEdge = pageWidth - 28;
  const bottomMargin = 36;

  const pages: string[][] = [];
  let cmds: string[] = [];
  let y = pageHeight - 28;

  const startNewPage = (continued = false) => {
    if (cmds.length > 0) pages.push(cmds);
    cmds = [];
    if (continued) {
      cmds.push("0.035 0.263 0.357 rg");
      cmds.push(`${leftMargin} ${pageHeight - 32} ${rightEdge - leftMargin} 20 re f`);
      cmds.push("BT /F2 8.5 Tf 1 1 1 rg");
      cmds.push(
        `1 0 0 1 ${leftMargin + 10} ${pageHeight - 25} Tm (${pdfClean(
          `${data.firm.firmName} - Monthly Record (${data.monthLabel})`
        )}) Tj ET`
      );
      y = pageHeight - 46;
    } else {
      y = pageHeight - 28;
    }
  };

  const ensureSpace = (needed: number) => {
    if (y - needed < bottomMargin) {
      startNewPage(true);
    }
  };

  const drawText = (
    text: string,
    x: number,
    yPos: number,
    size = 8.5,
    bold = false,
    rgb = "0.1 0.12 0.16"
  ) => {
    cmds.push(`BT /${bold ? "F2" : "F1"} ${size} Tf ${rgb} rg`);
    cmds.push(`1 0 0 1 ${x.toFixed(2)} ${yPos.toFixed(2)} Tm (${pdfClean(text)}) Tj ET`);
  };

  const drawRightText = (
    text: string,
    rightX: number,
    yPos: number,
    size = 8.5,
    bold = false,
    rgb = "0.1 0.12 0.16"
  ) => {
    const approxWidth = estimatePdfTextWidth(text, size, bold);
    drawText(text, Math.max(leftMargin, rightX - approxWidth), yPos, size, bold, rgb);
  };

  const drawLine = (x1: number, y1: number, x2: number, y2: number, lw = 0.6, rgb = "0.8 0.84 0.88") => {
    cmds.push(`${lw} w ${rgb} RG ${x1.toFixed(2)} ${y1.toFixed(2)} m ${x2.toFixed(2)} ${y2.toFixed(2)} l S`);
  };

  // Page 1 Header (#09435B + #F58E26 accent)
  startNewPage(false);
  cmds.push("0.035 0.263 0.357 rg");
  cmds.push(`${leftMargin} ${y - 46} ${rightEdge - leftMargin} 50 re f`);
  cmds.push("0.961 0.557 0.149 rg");
  cmds.push(`${leftMargin} ${y - 49} ${rightEdge - leftMargin} 3 re f`);

  drawText(data.firm.firmName.toUpperCase(), leftMargin + 14, y - 14, 15, true, "1 1 1");
  drawText(
    `${data.firm.address} | ${data.firm.contactPhones}${data.firm.gstin ? ` | GSTIN: ${data.firm.gstin}` : ""}`,
    leftMargin + 14,
    y - 30,
    8.5,
    false,
    "0.88 0.94 0.98"
  );
  drawRightText("MONTHLY SALES, PURCHASE & CREDIT", rightEdge - 14, y - 14, 10.5, true, "1 0.85 0.65");
  drawRightText(
    `${data.monthLabel} (${data.dateFrom} to ${data.dateTo})`,
    rightEdge - 14,
    y - 30,
    8.5,
    false,
    "0.88 0.94 0.98"
  );
  y -= 62;

  // Monthly Executive Summary Box (4 wide KPI cards across 785.89pt)
  cmds.push("0.97 0.98 0.99 rg");
  cmds.push(`${leftMargin} ${y - 44} ${rightEdge - leftMargin} 44 re f`);
  cmds.push("0.6 w 0.82 0.86 0.9 RG");
  cmds.push(`${leftMargin} ${y - 44} ${rightEdge - leftMargin} 44 re S`);

  const kpiW = (rightEdge - leftMargin) / 4;
  const kpis = [
    {
      label: `SALES (${data.summary.salesCount} SLIPS)`,
      val: fmtAmt(data.summary.salesTotalRs),
      sub: `GST: ${fmtAmt(data.summary.salesGstRs)}`,
      rgb: "0.035 0.263 0.357",
    },
    {
      label: `PURCHASES (${data.summary.purchasesCount} REC)`,
      val: fmtAmt(data.summary.purchasesTotalCostRs),
      sub: `Paid: ${fmtAmt(data.summary.supplierPaidInMonthRs)}`,
      rgb: "0.08 0.12 0.18",
    },
    {
      label: `COLLECTED (${data.summary.collectionsCount} RCP)`,
      val: fmtAmt(data.summary.totalCollectedRs),
      sub: `Cash: ${fmtAmt(data.summary.cashCollectedRs)}`,
      rgb: "0.04 0.45 0.28",
    },
    {
      label: "TOTAL CREDIT DUE",
      val: fmtAmt(data.summary.totalCustomerCreditDueRs),
      sub: `Sup Due: ${fmtAmt(data.summary.totalSupplierPayableDueRs)}`,
      rgb: Number(data.summary.totalCustomerCreditDueRs) > 0 ? "0.75 0.1 0.1" : "0.08 0.12 0.18",
    },
  ];
  kpis.forEach((k, idx) => {
    const kx = leftMargin + idx * kpiW + 12;
    drawText(k.label, kx, y - 12, 7.2, true, "0.4 0.45 0.52");
    drawText(k.val, kx, y - 26, 9.5, true, k.rgb);
    drawText(k.sub, kx, y - 37, 7, false, "0.42 0.46 0.52");
  });
  y -= 58;

  // Shared column anchors for Sales & Purchases (90pt width per currency column)
  const colDateX = leftMargin + 4;
  const colRefX = leftMargin + 70;
  const colPartyX = leftMargin + 178;
  const colMatX = leftMargin + 362;
  const colTotalRightX = rightEdge - 184;
  const colPaidRightX = rightEdge - 94;
  const colDueRightX = rightEdge - 4;

  // SECTION 1: SALES RECORD
  ensureSpace(46);
  drawText(`1. SALES RECORD (${data.salesRecords.length} DISPATCH SLIPS)`, leftMargin, y, 10, true, "0.035 0.263 0.357");
  y -= 8;
  drawLine(leftMargin, y, rightEdge, y, 1, "0.035 0.263 0.357");
  y -= 12;

  const drawSalesHeader = () => {
    drawText("Date", colDateX, y, 7.8, true);
    drawText("Slip / Challan", colRefX, y, 7.8, true);
    drawText("Customer & Vehicle", colPartyX, y, 7.8, true);
    drawText("Material & Qty", colMatX, y, 7.8, true);
    drawRightText("Total", colTotalRightX, y, 7.8, true);
    drawRightText("Paid", colPaidRightX, y, 7.8, true);
    drawRightText("Due", colDueRightX, y, 7.8, true);
    y -= 4;
    drawLine(leftMargin, y, rightEdge, y, 0.7, "0.7 0.75 0.8");
    y -= 11;
  };
  drawSalesHeader();

  if (data.salesRecords.length === 0) {
    drawText("No sales dispatches recorded for this month.", leftMargin + 4, y, 8, false, "0.45 0.5 0.55");
    y -= 16;
  } else {
    for (const s of data.salesRecords) {
      if (y - 22 < bottomMargin) {
        startNewPage(true);
        drawSalesHeader();
      }
      drawText(s.date, colDateX, y, 7.6);
      drawText(truncateText(`${s.serialNo}/${s.challanNumber}`, 20), colRefX, y, 7.6, true);
      drawText(truncateText(`${s.customerName} (${s.vehicleNumber})`, 34), colPartyX, y, 7.6);
      drawText(truncateText(s.materialsSummary, 38), colMatX, y, 7.5);
      drawRightText(fmtAmt(s.totalAmountRs), colTotalRightX, y, 7.6, true);
      drawRightText(fmtAmt(s.paidAmountRs), colPaidRightX, y, 7.6);
      drawRightText(
        fmtAmt(s.balanceDueRs),
        colDueRightX,
        y,
        7.6,
        true,
        Number(s.balanceDueRs) > 0 ? "0.75 0.1 0.1" : "0.1 0.12 0.16"
      );
      y -= 12.5;
    }
    ensureSpace(18);
    drawLine(leftMargin, y + 3, rightEdge, y + 3, 0.5, "0.78 0.82 0.86");
    y -= 6;
    drawText(`Sales Totals (Taxable ${fmtAmt(data.summary.salesTaxableRs)} + GST ${fmtAmt(data.summary.salesGstRs)})`, colDateX, y, 8, true);
    drawRightText(fmtAmt(data.summary.salesTotalRs), colTotalRightX, y, 8, true, "0.035 0.263 0.357");
    y -= 18;
  }

  // SECTION 2: PURCHASE & SOURCING RECORD
  ensureSpace(46);
  drawText(`2. PURCHASE & SOURCING RECORD (${data.purchaseRecords.length} ENTRIES)`, leftMargin, y, 10, true, "0.035 0.263 0.357");
  y -= 8;
  drawLine(leftMargin, y, rightEdge, y, 1, "0.035 0.263 0.357");
  y -= 12;

  const drawPurchaseHeader = () => {
    drawText("Date", colDateX, y, 7.8, true);
    drawText("Ref / Mode", colRefX, y, 7.8, true);
    drawText("Supplier / Source", colPartyX, y, 7.8, true);
    drawText("Material & Qty", colMatX, y, 7.8, true);
    drawRightText("Total Cost", colTotalRightX, y, 7.8, true);
    drawRightText("Paid", colPaidRightX, y, 7.8, true);
    drawRightText("Due", colDueRightX, y, 7.8, true);
    y -= 4;
    drawLine(leftMargin, y, rightEdge, y, 0.7, "0.7 0.75 0.8");
    y -= 11;
  };
  drawPurchaseHeader();

  if (data.purchaseRecords.length === 0) {
    drawText("No purchases or quarry sourcing recorded for this month.", leftMargin + 4, y, 8, false, "0.45 0.5 0.55");
    y -= 16;
  } else {
    for (const p of data.purchaseRecords) {
      if (y - 22 < bottomMargin) {
        startNewPage(true);
        drawPurchaseHeader();
      }
      drawText(p.date, colDateX, y, 7.6);
      drawText(truncateText(`${p.referenceNo}`, 20), colRefX, y, 7.6, true);
      drawText(truncateText(p.supplierOrSource, 34), colPartyX, y, 7.6);
      drawText(truncateText(p.materialsSummary, 38), colMatX, y, 7.5);
      drawRightText(fmtAmt(p.totalCostRs), colTotalRightX, y, 7.6, true);
      drawRightText(fmtAmt(p.paidAmountRs), colPaidRightX, y, 7.6);
      drawRightText(
        fmtAmt(p.payableDueRs),
        colDueRightX,
        y,
        7.6,
        true,
        Number(p.payableDueRs) > 0 ? "0.75 0.1 0.1" : "0.1 0.12 0.16"
      );
      y -= 12.5;
    }
    ensureSpace(18);
    drawLine(leftMargin, y + 3, rightEdge, y + 3, 0.5, "0.78 0.82 0.86");
    y -= 6;
    drawText(`Purchases Total (Material ${fmtAmt(data.summary.purchasesMaterialRs)})`, colDateX, y, 8, true);
    drawRightText(fmtAmt(data.summary.purchasesTotalCostRs), colTotalRightX, y, 8, true, "0.035 0.263 0.357");
    y -= 18;
  }

  // SECTION 3: CREDIT RECORD — CUSTOMER BALANCES
  ensureSpace(46);
  drawText(`3. CREDIT RECORD - CUSTOMER BALANCES (${data.customerCreditSummary.length} ACCOUNTS)`, leftMargin, y, 10, true, "0.035 0.263 0.357");
  y -= 8;
  drawLine(leftMargin, y, rightEdge, y, 1, "0.035 0.263 0.357");
  y -= 12;

  const ccOpenX = rightEdge - 400;
  const ccBillX = rightEdge - 300;
  const ccCashX = rightEdge - 200;
  const ccBankX = rightEdge - 100;
  const ccDueX = rightEdge - 4;

  const drawCreditHeader = () => {
    drawText("Customer (Code & Phone)", colDateX, y, 7.8, true);
    drawRightText("Opening Due", ccOpenX, y, 7.8, true);
    drawRightText("Month Billed", ccBillX, y, 7.8, true);
    drawRightText("Cash Paid", ccCashX, y, 7.8, true);
    drawRightText("Bank/UPI", ccBankX, y, 7.8, true);
    drawRightText("Closing Due", ccDueX, y, 7.8, true);
    y -= 4;
    drawLine(leftMargin, y, rightEdge, y, 0.7, "0.7 0.75 0.8");
    y -= 11;
  };
  drawCreditHeader();

  if (data.customerCreditSummary.length === 0) {
    drawText("No active customer credit balances or monthly customer transactions.", leftMargin + 4, y, 8, false, "0.45 0.5 0.55");
    y -= 16;
  } else {
    for (const c of data.customerCreditSummary) {
      if (y - 20 < bottomMargin) {
        startNewPage(true);
        drawCreditHeader();
      }
      const label = c.phone ? `${c.name} (${c.phone})` : `${c.name} (${c.code})`;
      drawText(truncateText(label, 52), colDateX, y, 7.6, true);
      drawRightText(fmtAmt(c.openingDueRs), ccOpenX, y, 7.6);
      drawRightText(fmtAmt(c.monthSalesRs), ccBillX, y, 7.6);
      drawRightText(fmtAmt(c.monthCashPaidRs), ccCashX, y, 7.6);
      drawRightText(fmtAmt(c.monthBankUpiPaidRs), ccBankX, y, 7.6);
      drawRightText(
        fmtAmt(c.closingDueRs),
        ccDueX,
        y,
        7.6,
        true,
        Number(c.closingDueRs) > 0 ? "0.75 0.1 0.1" : "0.04 0.45 0.28"
      );
      y -= 12.5;
    }
    ensureSpace(18);
    drawLine(leftMargin, y + 3, rightEdge, y + 3, 0.5, "0.78 0.82 0.86");
    y -= 6;
    drawText("Total Customer Pending Credit Due", colDateX, y, 8, true);
    drawRightText(fmtAmt(data.summary.totalCustomerCreditDueRs), ccDueX, y, 8.2, true, "0.75 0.1 0.1");
    y -= 18;
  }

  // SECTION 4: PAYMENT RECEIPTS & SUPPLIER CREDITS
  ensureSpace(46);
  drawText(`4. MONTHLY PAYMENT RECEIPTS (${data.paymentReceipts.length})`, leftMargin, y, 10, true, "0.035 0.263 0.357");
  y -= 8;
  drawLine(leftMargin, y, rightEdge, y, 1, "0.035 0.263 0.357");
  y -= 12;

  const drawReceiptHeader = () => {
    drawText("Date", colDateX, y, 7.8, true);
    drawText("Receipt #", colRefX, y, 7.8, true);
    drawText("Customer", colPartyX, y, 7.8, true);
    drawText("Mode & Ref", colMatX, y, 7.8, true);
    drawRightText("Amount", colDueRightX, y, 7.8, true);
    y -= 4;
    drawLine(leftMargin, y, rightEdge, y, 0.7, "0.7 0.75 0.8");
    y -= 11;
  };
  drawReceiptHeader();

  if (data.paymentReceipts.length === 0) {
    drawText("No payment receipts collected in this month.", leftMargin + 4, y, 8, false, "0.45 0.5 0.55");
    y -= 16;
  } else {
    for (const r of data.paymentReceipts) {
      if (y - 18 < bottomMargin) {
        startNewPage(true);
        drawReceiptHeader();
      }
      drawText(r.date, colDateX, y, 7.6);
      drawText(r.paymentNumber, colRefX, y, 7.6, true);
      drawText(truncateText(r.customerName, 34), colPartyX, y, 7.6);
      drawText(truncateText(`${r.paymentMethod}${r.transactionRef ? ` (${r.transactionRef})` : ""}`, 46), colMatX, y, 7.6);
      drawRightText(fmtAmt(r.amountRs), colDueRightX, y, 7.6, true);
      y -= 12.5;
    }
    y -= 8;
  }

  if (data.supplierCreditSummary.length > 0) {
    ensureSpace(44);
    drawText(`5. SUPPLIER CREDIT / PAYABLE BALANCES (${data.supplierCreditSummary.length})`, leftMargin, y, 10, true, "0.035 0.263 0.357");
    y -= 8;
    drawLine(leftMargin, y, rightEdge, y, 1, "0.035 0.263 0.357");
    y -= 12;

    const scBillX = rightEdge - 200;
    const scPaidX = rightEdge - 100;
    const scDueX = rightEdge - 4;

    drawText("Supplier", colDateX, y, 7.8, true);
    drawRightText("Month Billed", scBillX, y, 7.8, true);
    drawRightText("Month Paid", scPaidX, y, 7.8, true);
    drawRightText("Payable Due", scDueX, y, 7.8, true);
    y -= 4;
    drawLine(leftMargin, y, rightEdge, y, 0.7, "0.7 0.75 0.8");
    y -= 11;

    for (const sc of data.supplierCreditSummary) {
      ensureSpace(16);
      drawText(truncateText(`${sc.name}${sc.phone ? ` (${sc.phone})` : ""}`, 68), colDateX, y, 7.6, true);
      drawRightText(fmtAmt(sc.monthPurchasesRs), scBillX, y, 7.6);
      drawRightText(fmtAmt(sc.monthPaidRs), scPaidX, y, 7.6);
      drawRightText(
        fmtAmt(sc.closingPayableDueRs),
        scDueX,
        y,
        7.6,
        true,
        Number(sc.closingPayableDueRs) > 0 ? "0.75 0.1 0.1" : "0.1 0.12 0.16"
      );
      y -= 12.5;
    }
  }

  pages.push(cmds);
  const totalPages = pages.length;
  pages.forEach((pCmds, idx) => {
    const fText = pdfClean(`Page ${idx + 1} of ${totalPages} - ${data.firm.firmName} (${data.monthLabel})`);
    pCmds.push("BT /F1 7.5 Tf 0.45 0.5 0.55 rg");
    pCmds.push(`1 0 0 1 ${leftMargin} 18 Tm (${fText}) Tj ET`);
  });

  return assemblePdfBlob(pages, pageWidth, pageHeight);
}

function csvCell(v: unknown): string {
  const s = v === null || v === undefined ? "" : String(v);
  return s.includes(",") || s.includes('"') || s.includes("\n")
    ? `"${s.replace(/"/g, '""')}"`
    : s;
}

export function buildMonthlyRecordCsv(data: MonthlyRecordPdfInput): string {
  const lines: string[] = [
    `${csvCell(data.firm.firmName)} - Monthly Sales, Purchase & Credit Record (${data.monthLabel})`,
    `Period,${data.dateFrom} to ${data.dateTo}`,
    "",
    "SUMMARY",
    "Total Sales (INR),GST (INR),Total Collected (INR),Cash Collected (INR),Total Purchases (INR),Supplier Paid (INR),Customer Credit Due (INR),Supplier Payable Due (INR)",
    [
      data.summary.salesTotalRs,
      data.summary.salesGstRs,
      data.summary.totalCollectedRs,
      data.summary.cashCollectedRs,
      data.summary.purchasesTotalCostRs,
      data.summary.supplierPaidInMonthRs,
      data.summary.totalCustomerCreditDueRs,
      data.summary.totalSupplierPayableDueRs,
    ]
      .map(csvCell)
      .join(","),
    "",
    "1. SALES RECORD",
    "Date,Sl. No,Dispatch #,Challan #,T.P. No,Customer,Vehicle,Driver,Materials,Taxable (INR),GST (INR),Transport/Royalty (INR),Total (INR),Paid (INR),Balance Due (INR),Status",
    ...data.salesRecords.map((s) =>
      [
        s.date,
        s.serialNo,
        s.dispatchNumber,
        s.challanNumber,
        s.transitDocNo,
        s.customerName,
        s.vehicleNumber,
        s.driverName,
        s.materialsSummary,
        s.subtotalRs,
        s.gstRs,
        s.transportRoyaltyRs,
        s.totalAmountRs,
        s.paidAmountRs,
        s.balanceDueRs,
        s.status,
      ]
        .map(csvCell)
        .join(",")
    ),
    "",
    "2. PURCHASE & SOURCING RECORD",
    "Date,Reference #,Mode,Supplier / Own Source,Vehicle #,Royalty / T.P. #,Materials,Material Value (INR),Extra Charges (INR),Tax (INR),Total Cost (INR),Paid (INR),Payable Due (INR),Status",
    ...data.purchaseRecords.map((p) =>
      [
        p.date,
        p.referenceNo,
        p.sourcingMode,
        p.supplierOrSource,
        p.vehicleNumber,
        p.royaltyChallanNo,
        p.materialsSummary,
        p.materialValueRs,
        p.extraChargesRs,
        p.taxRs,
        p.totalCostRs,
        p.paidAmountRs,
        p.payableDueRs,
        p.status,
      ]
        .map(csvCell)
        .join(",")
    ),
    "",
    "3. CUSTOMER CREDIT RECORD",
    "Customer Code,Customer Name,Phone,Opening Due (INR),Month Sales (INR),Month Cash Paid (INR),Month Bank/UPI Paid (INR),Total Paid (INR),Closing Credit Due (INR)",
    ...data.customerCreditSummary.map((c) =>
      [
        c.code,
        c.name,
        c.phone,
        c.openingDueRs,
        c.monthSalesRs,
        c.monthCashPaidRs,
        c.monthBankUpiPaidRs,
        c.monthTotalPaidRs,
        c.closingDueRs,
      ]
        .map(csvCell)
        .join(",")
    ),
    "",
    "4. CUSTOMER PAYMENT RECEIPTS",
    "Date,Receipt #,Customer,Payment Method,Reference / UTR,Amount (INR)",
    ...data.paymentReceipts.map((r) =>
      [
        r.date,
        r.paymentNumber,
        r.customerName,
        r.paymentMethod,
        r.transactionRef,
        r.amountRs,
      ]
        .map(csvCell)
        .join(",")
    ),
    "",
    "5. SUPPLIER CREDIT / PAYABLE SUMMARY",
    "Supplier Code,Supplier Name,Phone,Month Purchases (INR),Month Paid (INR),Closing Payable Due (INR)",
    ...data.supplierCreditSummary.map((sc) =>
      [
        sc.code,
        sc.name,
        sc.phone,
        sc.monthPurchasesRs,
        sc.monthPaidRs,
        sc.closingPayableDueRs,
      ]
        .map(csvCell)
        .join(",")
    ),
  ];
  return lines.join("\r\n");
}

export interface DispatchSlipPdfInput {
  firmName: string;
  firmAddress: string;
  firmPhones: string;
  slipNumber: string;
  dispatchNumber: string;
  challanNumber?: string | null;
  transitDocNo?: string | null;
  dispatchDate: string;
  dispatchTime?: string | null;
  fromLocation?: string | null;
  vehicleNumber: string;
  driverName?: string | null;
  dispatchOperatorName?: string | null;
  customerName: string;
  customerPhone?: string | null;
  paymentMode?: string | null;
  paidAmountRs: number;
  thisSlipDueRs: number;
  totalCustomerBalanceDueRs: number;
  transportChargesRs?: number;
  royaltyChargesRs?: number;
  items: Array<{
    materialName: string;
    qty: number;
    unitCode: string;
    rate: number;
    taxPercent?: number;
    taxAmount?: number;
    totalLineAmount: number;
  }>;
}

/**
 * Generates an A5 Sales / Dispatch Slip PDF with an embedded Total Pending Balance Reminder
 * ready for direct WhatsApp document sharing or automatic Cloud API delivery.
 */
export function buildDispatchSlipPdfBlob(data: DispatchSlipPdfInput): Blob {
  const pageWidth = 419.53;
  const pageHeight = 595.28;
  const leftMargin = 22;
  const rightEdge = pageWidth - 22;
  const cmds: string[] = [];
  let y = pageHeight - 22;

  const drawText = (
    text: string,
    x: number,
    yPos: number,
    size = 8.5,
    bold = false,
    rgb = "0.1 0.12 0.16"
  ) => {
    cmds.push(`BT /${bold ? "F2" : "F1"} ${size} Tf ${rgb} rg`);
    cmds.push(`1 0 0 1 ${x.toFixed(2)} ${yPos.toFixed(2)} Tm (${pdfClean(text)}) Tj ET`);
  };

  const drawRightText = (
    text: string,
    rightX: number,
    yPos: number,
    size = 8.5,
    bold = false,
    rgb = "0.1 0.12 0.16"
  ) => {
    const approxWidth = estimatePdfTextWidth(text, size, bold);
    drawText(text, Math.max(leftMargin, rightX - approxWidth), yPos, size, bold, rgb);
  };

  const drawLine = (x1: number, y1: number, x2: number, y2: number, lw = 0.6, rgb = "0.8 0.84 0.88") => {
    cmds.push(`${lw} w ${rgb} RG ${x1.toFixed(2)} ${y1.toFixed(2)} m ${x2.toFixed(2)} ${y2.toFixed(2)} l S`);
  };

  // Branded Header (#09435B + #F58E26 accent)
  cmds.push("0.035 0.263 0.357 rg");
  cmds.push(`${leftMargin} ${y - 54} ${rightEdge - leftMargin} 54 re f`);
  cmds.push("0.961 0.557 0.149 rg");
  cmds.push(`${leftMargin} ${y - 57} ${rightEdge - leftMargin} 3 re f`);

  drawText(data.firmName.toUpperCase(), leftMargin + 10, y - 16, 12, true, "1 1 1");
  drawText(truncateText(data.firmAddress, 52), leftMargin + 10, y - 30, 7.5, false, "0.88 0.94 0.98");
  drawText(truncateText(data.firmPhones, 52), leftMargin + 10, y - 42, 7.5, false, "0.88 0.94 0.98");

  drawRightText("SALES SLIP", rightEdge - 10, y - 16, 10, true, "1 0.85 0.65");
  drawRightText(`Sl.No: ${data.slipNumber}`, rightEdge - 10, y - 30, 8.5, true, "1 1 1");
  drawRightText(
    `${data.dispatchDate.slice(0, 10)}${data.dispatchTime ? ` ${data.dispatchTime}` : ""}`,
    rightEdge - 10,
    y - 42,
    7.5,
    false,
    "0.88 0.94 0.98"
  );

  y -= 72;

  // Party & Dispatch Meta Card
  cmds.push("0.97 0.98 0.99 rg");
  cmds.push(`${leftMargin} ${y - 60} ${rightEdge - leftMargin} 60 re f`);
  cmds.push("0.6 w 0.82 0.86 0.9 RG");
  cmds.push(`${leftMargin} ${y - 60} ${rightEdge - leftMargin} 60 re S`);

  drawText("CUSTOMER / A/C:", leftMargin + 10, y - 13, 7, true, "0.42 0.46 0.52");
  drawText(
    truncateText(
      `${data.customerName}${data.customerPhone ? ` (${data.customerPhone})` : ""}`,
      42
    ),
    leftMargin + 10,
    y - 25,
    9.5,
    true,
    "0.05 0.08 0.14"
  );
  drawText(
    `From: ${truncateText(data.fromLocation || "Crusher Plant", 30)}`,
    leftMargin + 10,
    y - 40,
    7.8,
    false
  );
  drawText(
    `Challan: ${data.challanNumber || data.dispatchNumber} | T.P.: ${data.transitDocNo || "-"}`,
    leftMargin + 10,
    y - 52,
    7.5,
    false,
    "0.35 0.4 0.48"
  );

  drawRightText("VEHICLE NO:", rightEdge - 10, y - 13, 7, true, "0.42 0.46 0.52");
  drawRightText(data.vehicleNumber.toUpperCase(), rightEdge - 10, y - 25, 9.5, true, "0.035 0.263 0.357");
  drawRightText(`Ref: ${data.dispatchNumber}`, rightEdge - 10, y - 40, 7.5, false, "0.35 0.4 0.48");

  y -= 76;

  // Items Table
  drawText("Material", leftMargin + 4, y, 8, true, "0.035 0.263 0.357");
  drawRightText("Qty", rightEdge - 140, y, 8, true, "0.035 0.263 0.357");
  drawRightText("Rate", rightEdge - 78, y, 8, true, "0.035 0.263 0.357");
  drawRightText("Amount", rightEdge - 4, y, 8, true, "0.035 0.263 0.357");
  y -= 5;
  drawLine(leftMargin, y, rightEdge, y, 1.0, "0.035 0.263 0.357");
  y -= 13;

  let totalTax = 0;
  let itemsGross = 0;
  for (const item of data.items.slice(0, 8)) {
    const tax = Number(item.taxAmount ?? 0);
    totalTax += tax;
    itemsGross += Number(item.totalLineAmount ?? 0);
    drawText(truncateText(item.materialName, 30), leftMargin + 4, y, 8.2, true);
    drawRightText(`${item.qty} ${item.unitCode}`, rightEdge - 140, y, 8.2);
    drawRightText(fmtAmt(item.rate), rightEdge - 78, y, 8.2);
    drawRightText(fmtAmt(item.totalLineAmount), rightEdge - 4, y, 8.2, true);
    y -= 14;
  }

  const extraTransport = Number(data.transportChargesRs ?? 0);
  const extraRoyalty = Number(data.royaltyChargesRs ?? 0);
  const slipTotal = itemsGross + extraTransport + extraRoyalty;
  const subtotal = Math.max(0, itemsGross - totalTax);

  y -= 2;
  drawLine(leftMargin, y, rightEdge, y, 0.7, "0.75 0.8 0.85");
  y -= 14;

  const drawSummaryRow = (label: string, val: string, bold = false, rgb = "0.1 0.12 0.16") => {
    drawText(label, leftMargin + 140, y, bold ? 8.8 : 8, bold, rgb);
    drawRightText(val, rightEdge - 4, y, bold ? 9 : 8.2, bold, rgb);
    y -= 13;
  };

  if (totalTax > 0) {
    drawSummaryRow("Taxable Subtotal:", fmtAmt(subtotal));
    drawSummaryRow("GST:", fmtAmt(totalTax));
  }
  if (extraTransport > 0) {
    drawSummaryRow("Transport Charges:", fmtAmt(extraTransport));
  }
  if (extraRoyalty > 0) {
    drawSummaryRow("Royalty Charges:", fmtAmt(extraRoyalty));
  }

  drawSummaryRow("SLIP TOTAL:", fmtAmt(slipTotal), true, "0.035 0.263 0.357");
  drawSummaryRow(
    `Paid (${data.paymentMode || (data.paidAmountRs > 0 ? "PAID" : "CREDIT")}):`,
    fmtAmt(data.paidAmountRs),
    false,
    "0.05 0.45 0.28"
  );
  drawSummaryRow(
    "This Slip Balance Due:",
    fmtAmt(data.thisSlipDueRs),
    true,
    data.thisSlipDueRs > 0 ? "0.75 0.12 0.12" : "0.05 0.45 0.28"
  );

  y -= 8;

  // Highlighted Customer Balance Reminder Banner
  const hasDue = data.totalCustomerBalanceDueRs > 0;
  cmds.push(hasDue ? "0.996 0.945 0.945 rg" : "0.93 0.99 0.95 rg");
  cmds.push(`${leftMargin} ${y - 46} ${rightEdge - leftMargin} 46 re f`);
  cmds.push(`1.1 w ${hasDue ? "0.82 0.18 0.18" : "0.1 0.55 0.35"} RG`);
  cmds.push(`${leftMargin} ${y - 46} ${rightEdge - leftMargin} 46 re S`);

  drawText(
    hasDue ? "PAYMENT REMINDER — TOTAL PENDING BALANCE DUE" : "ACCOUNT STATUS — ALL DUES CLEARED",
    leftMargin + 10,
    y - 14,
    7.8,
    true,
    hasDue ? "0.72 0.1 0.1" : "0.05 0.45 0.25"
  );
  drawText(
    hasDue
      ? "Kindly arrange payment at your earliest convenience. Thank you!"
      : "Thank you for clearing all pending dues with us!",
    leftMargin + 10,
    y - 36,
    7.2,
    false,
    hasDue ? "0.55 0.15 0.15" : "0.12 0.45 0.3"
  );
  drawRightText(
    fmtAmt(data.totalCustomerBalanceDueRs),
    rightEdge - 10,
    y - 24,
    12,
    true,
    hasDue ? "0.75 0.08 0.08" : "0.05 0.45 0.25"
  );

  y -= 74;

  // Signatures & Footer
  if (data.driverName || data.dispatchOperatorName) {
    drawText(`Driver: ${data.driverName || "-"}`, leftMargin + 4, y, 7.5, false, "0.35 0.4 0.48");
    drawRightText(`Issued By: ${data.dispatchOperatorName || "-"}`, rightEdge - 4, y, 7.5, false, "0.35 0.4 0.48");
    y -= 16;
  }

  drawLine(leftMargin, 34, rightEdge, 34, 0.5, "0.82 0.86 0.9");
  drawText(
    `*** Computer Generated Slip - ${data.firmName} ***`,
    leftMargin,
    20,
    7,
    false,
    "0.45 0.5 0.55"
  );

  return assemblePdfBlob([cmds], pageWidth, pageHeight);
}

export async function blobToBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export function triggerPdfDownload(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export interface BalanceReminderPdfInput {
  firmName: string;
  firmAddress: string;
  firmPhones: string;
  customerCode?: string | null;
  customerName: string;
  customerPhone?: string | null;
  openingBalanceRs?: number;
  totalBilledRs?: number;
  totalPaidRs?: number;
  creditNotesRs?: number;
  outstandingBalanceRs: number;
  asOfDate?: string;
}

/**
 * Generates an A5 Payment Balance Reminder PDF card for 1-click WhatsApp reminders
 * from the Crusher Dashboard, Customer Ledger, or Dispatch Slip.
 */
export function buildBalanceReminderPdfBlob(data: BalanceReminderPdfInput): Blob {
  const pageWidth = 419.53;
  const pageHeight = 420;
  const leftMargin = 22;
  const rightEdge = pageWidth - 22;
  const cmds: string[] = [];
  let y = pageHeight - 22;

  const drawText = (
    text: string,
    x: number,
    yPos: number,
    size = 8.5,
    bold = false,
    rgb = "0.1 0.12 0.16"
  ) => {
    cmds.push(`BT /${bold ? "F2" : "F1"} ${size} Tf ${rgb} rg`);
    cmds.push(`1 0 0 1 ${x.toFixed(2)} ${yPos.toFixed(2)} Tm (${pdfClean(text)}) Tj ET`);
  };

  const drawRightText = (
    text: string,
    rightX: number,
    yPos: number,
    size = 8.5,
    bold = false,
    rgb = "0.1 0.12 0.16"
  ) => {
    const approxWidth = estimatePdfTextWidth(text, size, bold);
    drawText(text, Math.max(leftMargin, rightX - approxWidth), yPos, size, bold, rgb);
  };

  const drawLine = (x1: number, y1: number, x2: number, y2: number, lw = 0.6, rgb = "0.8 0.84 0.88") => {
    cmds.push(`${lw} w ${rgb} RG ${x1.toFixed(2)} ${y1.toFixed(2)} m ${x2.toFixed(2)} ${y2.toFixed(2)} l S`);
  };

  cmds.push("0.035 0.263 0.357 rg");
  cmds.push(`${leftMargin} ${y - 54} ${rightEdge - leftMargin} 54 re f`);
  cmds.push("0.961 0.557 0.149 rg");
  cmds.push(`${leftMargin} ${y - 57} ${rightEdge - leftMargin} 3 re f`);

  drawText(data.firmName.toUpperCase(), leftMargin + 10, y - 16, 12, true, "1 1 1");
  drawText(truncateText(data.firmAddress, 50), leftMargin + 10, y - 30, 7.5, false, "0.88 0.94 0.98");
  drawText(truncateText(data.firmPhones, 50), leftMargin + 10, y - 42, 7.5, false, "0.88 0.94 0.98");
  drawRightText("PAYMENT REMINDER", rightEdge - 10, y - 18, 9.5, true, "1 0.85 0.65");
  drawRightText(
    `Date: ${data.asOfDate || new Date().toISOString().slice(0, 10)}`,
    rightEdge - 10,
    y - 34,
    7.8,
    false,
    "1 1 1"
  );

  y -= 74;

  // Customer Details
  cmds.push("0.97 0.98 0.99 rg");
  cmds.push(`${leftMargin} ${y - 44} ${rightEdge - leftMargin} 44 re f`);
  cmds.push("0.6 w 0.82 0.86 0.9 RG");
  cmds.push(`${leftMargin} ${y - 44} ${rightEdge - leftMargin} 44 re S`);

  drawText("TO CUSTOMER:", leftMargin + 10, y - 14, 7.2, true, "0.42 0.46 0.52");
  drawText(
    truncateText(
      `${data.customerName}${data.customerCode ? ` (${data.customerCode})` : ""}`,
      42
    ),
    leftMargin + 10,
    y - 28,
    10,
    true,
    "0.05 0.08 0.14"
  );
  if (data.customerPhone) {
    drawRightText(`Mob: ${data.customerPhone}`, rightEdge - 10, y - 28, 8.2, false, "0.25 0.3 0.38");
  }

  y -= 62;

  // Summary breakdown
  const rows: Array<{ label: string; val: string; rgb?: string }> = [];
  if ((data.openingBalanceRs ?? 0) > 0) {
    rows.push({ label: "Opening Balance:", val: fmtAmt(data.openingBalanceRs ?? 0) });
  }
  if (data.totalBilledRs !== undefined) {
    rows.push({ label: "Total Sales / Billed:", val: fmtAmt(data.totalBilledRs) });
  }
  if (data.totalPaidRs !== undefined) {
    rows.push({
      label: "Total Payments Received:",
      val: fmtAmt(data.totalPaidRs),
      rgb: "0.05 0.45 0.28",
    });
  }
  if ((data.creditNotesRs ?? 0) > 0) {
    rows.push({ label: "Credit Notes / Returns:", val: fmtAmt(data.creditNotesRs ?? 0) });
  }

  for (const r of rows) {
    drawText(r.label, leftMargin + 10, y, 8.8, false, "0.25 0.3 0.38");
    drawRightText(r.val, rightEdge - 10, y, 9, true, r.rgb || "0.1 0.12 0.16");
    y -= 16;
  }

  y -= 6;
  drawLine(leftMargin, y, rightEdge, y, 0.7, "0.8 0.84 0.88");
  y -= 18;

  // Highlighted Due Balance Box
  const hasDue = data.outstandingBalanceRs > 0;
  cmds.push(hasDue ? "0.996 0.945 0.945 rg" : "0.93 0.99 0.95 rg");
  cmds.push(`${leftMargin} ${y - 54} ${rightEdge - leftMargin} 54 re f`);
  cmds.push(`1.2 w ${hasDue ? "0.82 0.18 0.18" : "0.1 0.55 0.35"} RG`);
  cmds.push(`${leftMargin} ${y - 54} ${rightEdge - leftMargin} 54 re S`);

  drawText(
    hasDue ? "TOTAL PENDING BALANCE DUE" : "ACCOUNT STATUS - NIL BALANCE",
    leftMargin + 12,
    y - 16,
    8.2,
    true,
    hasDue ? "0.72 0.1 0.1" : "0.05 0.45 0.25"
  );
  drawText(
    hasDue
      ? "Kindly arrange payment at your earliest convenience. Please share UTR/receipt."
      : "Thank you for clearing all dues!",
    leftMargin + 12,
    y - 42,
    7.2,
    false,
    hasDue ? "0.55 0.15 0.15" : "0.12 0.45 0.3"
  );
  drawRightText(
    fmtAmt(data.outstandingBalanceRs),
    rightEdge - 12,
    y - 26,
    13,
    true,
    hasDue ? "0.75 0.08 0.08" : "0.05 0.45 0.25"
  );

  drawLine(leftMargin, 34, rightEdge, 34, 0.5, "0.82 0.86 0.9");
  drawText(
    `Thank you for your business! - ${data.firmName}`,
    leftMargin,
    20,
    7.5,
    false,
    "0.45 0.5 0.55"
  );

  return assemblePdfBlob([cmds], pageWidth, pageHeight);
}

export interface DailyExpensesSettlementPdfInput {
  firmName: string;
  filterLabel: string;
  generatedAt: string;
  summary: {
    totalExpenditureRs: string;
    totalOwedToEmployeesRs: string;
    totalOwedByEmployeesRs: string;
    filteredRowsCount: number;
    filteredTotalRs: string;
  };
  spenders: Array<{
    personName: string;
    isOwner: boolean;
    entriesCount: number;
    accountPayTotal: string;
    cashPayTotal: string;
    totalSpent: string;
    cashGivenByOwner: string;
    cashReturnedToOwner: string;
    netBalance: string;
    status: "OWNER" | "TO_RECEIVE_FROM_OWNER" | "OWES_TO_OWNER" | "SETTLED";
  }>;
  settlements: Array<{
    settlementDate: string;
    personName: string;
    direction: "GIVEN_BY_OWNER" | "RETURNED_TO_OWNER";
    paymentMethod: string;
    amount: string;
    remarks: string | null;
  }>;
  expenses: Array<{
    slNo: number;
    expenseDate: string;
    description: string;
    billNo: string;
    quantity: string;
    rate: string;
    amount: string;
    paidByName: string;
    payMode: string;
    remarks: string;
  }>;
}

/**
 * Generates an A4 Landscape PDF showing who has to receive or pay money to whom
 * alongside owner advances and the full daily expense register in one document.
 */
export function buildDailyExpensesSettlementPdfBlob(
  data: DailyExpensesSettlementPdfInput
): Blob {
  const pageWidth = 841.89;
  const pageHeight = 595.28;
  const leftMargin = 28;
  const rightEdge = pageWidth - 28;
  const bottomMargin = 36;

  const pages: string[][] = [];
  let cmds: string[] = [];
  let y = pageHeight - 28;

  const startNewPage = (continued = false) => {
    if (cmds.length > 0) pages.push(cmds);
    cmds = [];
    if (continued) {
      cmds.push("0.035 0.263 0.357 rg");
      cmds.push(`${leftMargin} ${pageHeight - 32} ${rightEdge - leftMargin} 20 re f`);
      cmds.push("BT /F2 8.5 Tf 1 1 1 rg");
      cmds.push(
        `1 0 0 1 ${leftMargin + 10} ${pageHeight - 25} Tm (${pdfClean(
          `${data.firmName} - Internal Settlement (${data.filterLabel})`
        )}) Tj ET`
      );
      y = pageHeight - 46;
    } else {
      y = pageHeight - 28;
    }
  };

  const ensureSpace = (needed: number) => {
    if (y - needed < bottomMargin) {
      startNewPage(true);
    }
  };

  const drawText = (
    text: string,
    x: number,
    yPos: number,
    size = 8.5,
    bold = false,
    rgb = "0.1 0.12 0.16"
  ) => {
    cmds.push(`BT /${bold ? "F2" : "F1"} ${size} Tf ${rgb} rg`);
    cmds.push(`1 0 0 1 ${x.toFixed(2)} ${yPos.toFixed(2)} Tm (${pdfClean(text)}) Tj ET`);
  };

  const drawRightText = (
    text: string,
    rightX: number,
    yPos: number,
    size = 8.5,
    bold = false,
    rgb = "0.1 0.12 0.16"
  ) => {
    const approxWidth = estimatePdfTextWidth(text, size, bold);
    drawText(text, Math.max(leftMargin, rightX - approxWidth), yPos, size, bold, rgb);
  };

  const drawLine = (
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    lw = 0.6,
    rgb = "0.8 0.84 0.88"
  ) => {
    cmds.push(
      `${lw} w ${rgb} RG ${x1.toFixed(2)} ${y1.toFixed(2)} m ${x2.toFixed(2)} ${y2.toFixed(2)} l S`
    );
  };

  // Header Banner
  startNewPage(false);
  cmds.push("0.035 0.263 0.357 rg");
  cmds.push(`${leftMargin} ${y - 46} ${rightEdge - leftMargin} 50 re f`);
  cmds.push("0.961 0.557 0.149 rg");
  cmds.push(`${leftMargin} ${y - 49} ${rightEdge - leftMargin} 3 re f`);

  drawText(data.firmName.toUpperCase(), leftMargin + 14, y - 14, 14.5, true, "1 1 1");
  drawText(
    `Internal Settlement & Daily Expenses Ledger | Generated: ${data.generatedAt}`,
    leftMargin + 14,
    y - 30,
    8.2,
    false,
    "0.88 0.94 0.98"
  );
  drawRightText(
    "INTERNAL SETTLEMENT",
    rightEdge - 14,
    y - 14,
    11,
    true,
    "1 0.85 0.65"
  );
  drawRightText(data.filterLabel, rightEdge - 14, y - 30, 8.2, false, "0.95 0.97 1");
  y -= 62;

  // 3 Executive Summary Cards
  const boxW = (rightEdge - leftMargin - 16) / 3;
  const cards = [
    {
      title: "TOTAL EXPENDITURE (ALL)",
      val: fmtAmt(data.summary.totalExpenditureRs),
      sub: `Sheet view: ${data.summary.filteredRowsCount} row(s) = ${fmtAmt(data.summary.filteredTotalRs)}`,
      bg: "0.95 0.97 0.99",
      border: "0.035 0.263 0.357",
      valRgb: "0.035 0.263 0.357",
    },
    {
      title: "EMPLOYEES TO RECEIVE FROM OWNER",
      val: fmtAmt(data.summary.totalOwedToEmployeesRs),
      sub: "Owner has to pay back staff out-of-pocket spend",
      bg: "0.93 0.985 0.95",
      border: "0.05 0.48 0.28",
      valRgb: "0.04 0.45 0.25",
    },
    {
      title: "EMPLOYEES OWE BACK TO OWNER",
      val: fmtAmt(data.summary.totalOwedByEmployeesRs),
      sub: "Staff has to return unspent owner advance cash",
      bg: "0.995 0.95 0.94",
      border: "0.78 0.2 0.16",
      valRgb: "0.75 0.12 0.12",
    },
  ];
  cards.forEach((c, i) => {
    const bx = leftMargin + i * (boxW + 8);
    cmds.push(`${c.bg} rg`);
    cmds.push(`${bx.toFixed(2)} ${(y - 44).toFixed(2)} ${boxW.toFixed(2)} 44 re f`);
    cmds.push(`0.8 w ${c.border} RG`);
    cmds.push(`${bx.toFixed(2)} ${(y - 44).toFixed(2)} ${boxW.toFixed(2)} 44 re S`);
    drawText(c.title, bx + 10, y - 13, 7, true, "0.35 0.4 0.48");
    drawText(c.val, bx + 10, y - 27, 11.5, true, c.valRgb);
    drawText(truncateText(c.sub, 46), bx + 10, y - 39, 6.8, false, "0.38 0.44 0.5");
  });
  y -= 60;

  // SECTION 1: WHO HAS TO RECEIVE OR GIVE MONEY TO WHOM
  ensureSpace(50);
  drawText(
    `1. INTERNAL SETTLEMENT - WHO HAS TO RECEIVE / PAY (${data.spenders.length} ACCOUNTS)`,
    leftMargin,
    y,
    10,
    true,
    "0.035 0.263 0.357"
  );
  y -= 7;
  drawLine(leftMargin, y, rightEdge, y, 1, "0.035 0.263 0.357");
  y -= 12;

  const sColPerson = leftMargin + 4;
  const sColEntriesR = leftMargin + 170;
  const sColAccR = leftMargin + 252;
  const sColCashR = leftMargin + 332;
  const sColSpentR = leftMargin + 418;
  const sColAdvR = leftMargin + 506;
  const sColRetR = leftMargin + 586;
  const sColNetX = leftMargin + 602;

  const drawSpenderHeader = () => {
    drawText("Person / Account", sColPerson, y, 7.6, true);
    drawRightText("Bills", sColEntriesR, y, 7.6, true);
    drawRightText("Account Pay", sColAccR, y, 7.6, true);
    drawRightText("Cash Pay", sColCashR, y, 7.6, true);
    drawRightText("Total Spent", sColSpentR, y, 7.6, true);
    drawRightText("Owner Advance", sColAdvR, y, 7.6, true);
    drawRightText("Returned", sColRetR, y, 7.6, true);
    drawText("Payable / Receivable (Who -> Whom)", sColNetX, y, 7.6, true);
    y -= 4;
    drawLine(leftMargin, y, rightEdge, y, 0.7, "0.7 0.75 0.8");
    y -= 11;
  };
  drawSpenderHeader();

  if (data.spenders.length === 0) {
    drawText("No expense accounts recorded yet.", leftMargin + 4, y, 8, false, "0.45 0.5 0.55");
    y -= 16;
  } else {
    for (const s of data.spenders) {
      if (y - 20 < bottomMargin) {
        startNewPage(true);
        drawSpenderHeader();
      }
      let actionLabel = "Owner Direct Account";
      let actionRgb = "0.035 0.263 0.357";
      if (s.status === "TO_RECEIVE_FROM_OWNER") {
        actionLabel = `Owner pays ${s.personName}: ${fmtAmt(s.netBalance)}`;
        actionRgb = "0.04 0.45 0.25";
      } else if (s.status === "OWES_TO_OWNER") {
        actionLabel = `${s.personName} pays Owner: ${fmtAmt(s.netBalance)}`;
        actionRgb = "0.75 0.1 0.1";
      } else if (s.status === "SETTLED") {
        actionLabel = "Settled (Rs. 0.00)";
        actionRgb = "0.35 0.4 0.48";
      }

      drawText(truncateText(s.personName, 24), sColPerson, y, 7.8, true);
      drawRightText(String(s.entriesCount), sColEntriesR, y, 7.6);
      drawRightText(fmtAmt(s.accountPayTotal), sColAccR, y, 7.6);
      drawRightText(fmtAmt(s.cashPayTotal), sColCashR, y, 7.6);
      drawRightText(fmtAmt(s.totalSpent), sColSpentR, y, 7.6, true);
      drawRightText(s.isOwner ? "-" : fmtAmt(s.cashGivenByOwner), sColAdvR, y, 7.6);
      drawRightText(s.isOwner ? "-" : fmtAmt(s.cashReturnedToOwner), sColRetR, y, 7.6);
      drawText(truncateText(actionLabel, 34), sColNetX, y, 7.6, true, actionRgb);
      y -= 13;
    }
    y -= 6;
  }

  // SECTION 2: CASH ADVANCES & SETTLEMENTS REGISTER
  if (data.settlements.length > 0) {
    ensureSpace(44);
    drawText(
      `2. OWNER ADVANCES & STAFF REIMBURSEMENT HISTORY (${data.settlements.length})`,
      leftMargin,
      y,
      10,
      true,
      "0.035 0.263 0.357"
    );
    y -= 7;
    drawLine(leftMargin, y, rightEdge, y, 1, "0.035 0.263 0.357");
    y -= 12;

    const stDateX = leftMargin + 4;
    const stPersonX = leftMargin + 74;
    const stDirX = leftMargin + 215;
    const stModeX = leftMargin + 420;
    const stRemX = leftMargin + 495;
    const stAmtR = rightEdge - 4;

    const drawSettlementHeader = () => {
      drawText("Date", stDateX, y, 7.6, true);
      drawText("Staff / Employee", stPersonX, y, 7.6, true);
      drawText("Transfer Direction (Who -> Whom)", stDirX, y, 7.6, true);
      drawText("Mode", stModeX, y, 7.6, true);
      drawText("Remarks", stRemX, y, 7.6, true);
      drawRightText("Amount", stAmtR, y, 7.6, true);
      y -= 4;
      drawLine(leftMargin, y, rightEdge, y, 0.7, "0.7 0.75 0.8");
      y -= 11;
    };
    drawSettlementHeader();

    for (const st of data.settlements) {
      if (y - 20 < bottomMargin) {
        startNewPage(true);
        drawSettlementHeader();
      }
      const dirText =
        st.direction === "GIVEN_BY_OWNER"
          ? `Owner -> ${st.personName} (Advance / Reimbursement)`
          : `${st.personName} -> Owner (Cash Returned)`;
      drawText(st.settlementDate, stDateX, y, 7.5);
      drawText(truncateText(st.personName, 24), stPersonX, y, 7.5, true);
      drawText(truncateText(dirText, 38), stDirX, y, 7.5);
      drawText(truncateText(st.paymentMethod, 12), stModeX, y, 7.5);
      drawText(truncateText(st.remarks || "-", 36), stRemX, y, 7.5);
      drawRightText(fmtAmt(st.amount), stAmtR, y, 7.5, true, "0.035 0.263 0.357");
      y -= 12.5;
    }
    y -= 6;
  }

  // SECTION 3: DAILY EXPENSE SHEET
  ensureSpace(46);
  const expSecNo = data.settlements.length > 0 ? "3" : "2";
  drawText(
    `${expSecNo}. DAILY EXPENSE REGISTER (${data.expenses.length} ENTRIES)`,
    leftMargin,
    y,
    10,
    true,
    "0.035 0.263 0.357"
  );
  y -= 7;
  drawLine(leftMargin, y, rightEdge, y, 1, "0.035 0.263 0.357");
  y -= 12;

  const eSlX = leftMargin + 4;
  const eDateX = leftMargin + 30;
  const eDescX = leftMargin + 92;
  const eBillX = leftMargin + 266;
  const eQtyR = leftMargin + 382;
  const eRateR = leftMargin + 444;
  const eAmtR = leftMargin + 528;
  const ePaidByX = leftMargin + 542;
  const eModeX = leftMargin + 636;
  const eRemX = leftMargin + 706;

  const drawExpHeader = () => {
    drawText("Sl", eSlX, y, 7.6, true);
    drawText("Date", eDateX, y, 7.6, true);
    drawText("Description", eDescX, y, 7.6, true);
    drawText("Bill No", eBillX, y, 7.6, true);
    drawRightText("Qty", eQtyR, y, 7.6, true);
    drawRightText("Rate", eRateR, y, 7.6, true);
    drawRightText("Amount", eAmtR, y, 7.6, true);
    drawText("Paid By", ePaidByX, y, 7.6, true);
    drawText("Mode", eModeX, y, 7.6, true);
    drawText("Remarks", eRemX, y, 7.6, true);
    y -= 4;
    drawLine(leftMargin, y, rightEdge, y, 0.7, "0.7 0.75 0.8");
    y -= 11;
  };
  drawExpHeader();

  if (data.expenses.length === 0) {
    drawText("No daily expenses match the current filter.", leftMargin + 4, y, 8, false, "0.45 0.5 0.55");
    y -= 16;
  } else {
    for (const ex of data.expenses) {
      if (y - 20 < bottomMargin) {
        startNewPage(true);
        drawExpHeader();
      }
      drawText(String(ex.slNo), eSlX, y, 7.4);
      drawText(ex.expenseDate, eDateX, y, 7.4);
      drawText(truncateText(ex.description, 32), eDescX, y, 7.4, true);
      drawText(truncateText(ex.billNo || "-", 14), eBillX, y, 7.4);
      drawRightText(truncateText(ex.quantity || "-", 10), eQtyR, y, 7.4);
      drawRightText(ex.rate ? String(ex.rate) : "-", eRateR, y, 7.4);
      drawRightText(fmtAmt(ex.amount), eAmtR, y, 7.4, true);
      drawText(truncateText(ex.paidByName || "Owner (JB)", 17), ePaidByX, y, 7.4);
      drawText(truncateText(ex.payMode || "-", 12), eModeX, y, 7.4);
      drawText(truncateText(ex.remarks || "-", 18), eRemX, y, 7.3, false, "0.35 0.4 0.48");
      y -= 12.5;
    }
    ensureSpace(20);
    drawLine(leftMargin, y + 3, rightEdge, y + 3, 0.6, "0.78 0.82 0.86");
    y -= 7;
    drawText(`Total (${data.expenses.length} entries)`, eDescX, y, 8, true);
    drawRightText(fmtAmt(data.summary.filteredTotalRs), eAmtR, y, 8.2, true, "0.035 0.263 0.357");
  }

  // Footers on every page
  pages.push(cmds);
  for (let i = 0; i < pages.length; i++) {
    const pCmds = pages[i];
    pCmds.push(`0.5 w 0.82 0.86 0.9 RG ${leftMargin} 28 m ${rightEdge} 28 l S`);
    pCmds.push(`BT /F1 7.5 Tf 0.45 0.5 0.55 rg 1 0 0 1 ${leftMargin} 16 Tm (${pdfClean(
      `${data.firmName} | Internal Settlement Report`
    )}) Tj ET`);
    const pageTag = `Page ${i + 1} of ${pages.length}`;
    const tagW = estimatePdfTextWidth(pageTag, 7.5, false);
    pCmds.push(
      `BT /F1 7.5 Tf 0.45 0.5 0.55 rg 1 0 0 1 ${(rightEdge - tagW).toFixed(
        2
      )} 16 Tm (${pageTag}) Tj ET`
    );
  }

  return assemblePdfBlob(pages, pageWidth, pageHeight);
}
