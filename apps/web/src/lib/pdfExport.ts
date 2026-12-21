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
    const clean = pdfClean(text);
    const approxWidth = clean.length * size * (bold ? 0.51 : 0.47);
    drawText(clean, Math.max(leftMargin, rightX - approxWidth), yPos, size, bold, rgb);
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
