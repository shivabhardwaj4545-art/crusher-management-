"use client";

import React, { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  FileUp,
  History,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  Sparkles,
  Trash2,
  Upload,
  Users,
} from "lucide-react";
import {
  CrusherShell,
  hasCrusherPermission,
  type CrusherMeUser,
} from "@/components/crusher/CrusherShell";
import { API_BASE_URL, apiFetch, refreshSessionOnce } from "@/lib/api";

type PastImportType =
  | "CUSTOMER_BALANCES"
  | "CUSTOMER_RECEIPTS"
  | "PAST_SALES"
  | "SUPPLIER_BALANCES"
  | "PAST_PURCHASES";

type OpeningBalanceMode = "SET" | "ADD" | "SKIP_EXISTING";

interface PreviewRowItem {
  rowNumber: number;
  status: "CREATE" | "UPDATE" | "SKIP" | "ERROR";
  summary: string;
  message: string;
}

interface ImportBatchResponse {
  dryRun: boolean;
  importType: PastImportType;
  totalRows: number;
  createdCount: number;
  updatedCount: number;
  skippedCount: number;
  errorCount: number;
  items: PreviewRowItem[];
}

interface HistoryResponse {
  summary: {
    customerCount: number;
    customersWithOpening: number;
    supplierCount: number;
    invoiceCount: number;
    customerPaymentCount: number;
    purchaseInvoiceCount: number;
    pastPdfCount?: number;
  };
  history: Array<{
    id: string;
    createdAt: string;
    actorName: string;
    importType: string;
    fileName: string | null;
    openingBalanceMode: string | null;
    createdCount: number;
    updatedCount: number;
    skippedCount: number;
    errorCount: number;
  }>;
}

interface PastRecordDocItem {
  id: string;
  title: string;
  category: string;
  periodLabel: string | null;
  partyName: string | null;
  remarks: string | null;
  fileName: string;
  fileMimeType: string;
  fileSizeBytes: number;
  uploadedByName: string;
  createdAt: string;
}

const PDF_CATEGORIES = [
  { value: "CUSTOMER_LEDGER", label: "Customer Ledger / Statement" },
  { value: "SALES_REGISTER", label: "Sales / Dispatch Register" },
  { value: "PURCHASE_REGISTER", label: "Purchase / Sourcing Register" },
  { value: "GST_STATEMENT", label: "GST / Tax Statement" },
  { value: "OLD_BILLS", label: "Old Bills & Challans" },
  { value: "BANK_STATEMENT", label: "Bank / Cash Register" },
  { value: "OTHER", label: "Other Past Document" },
] as const;

function readFileAsBase64(file: File): Promise<{
  fileName: string;
  fileMimeType: string;
  fileSizeBytes: number;
  fileDataBase64: string;
}> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || "");
      const idx = result.indexOf(",");
      if (idx < 0) {
        reject(new Error("Failed to read file contents."));
        return;
      }
      resolve({
        fileName: file.name,
        fileMimeType: file.type || "application/pdf",
        fileSizeBytes: file.size,
        fileDataBase64: result.slice(idx + 1),
      });
    };
    reader.onerror = () => reject(new Error("Failed to read selected file."));
    reader.readAsDataURL(file);
  });
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

async function openOrDownloadPastDoc(
  docId: string,
  fileName: string,
  download: boolean
) {
  const url = `${API_BASE_URL}/api/v1/crusher/finance/past-records/documents/${docId}/file${
    download ? "?download=1" : ""
  }`;
  let res = await fetch(url, { credentials: "include" });
  if (res.status === 401 && (await refreshSessionOnce())) {
    res = await fetch(url, { credentials: "include" });
  }
  if (!res.ok) {
    throw new Error(`Could not load PDF/file (${res.status})`);
  }
  const blob = await res.blob();
  const objUrl = URL.createObjectURL(blob);
  if (download) {
    const a = document.createElement("a");
    a.href = objUrl;
    a.download = fileName || "past-record.pdf";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(objUrl), 5000);
  } else {
    window.open(objUrl, "_blank", "noopener,noreferrer");
    setTimeout(() => URL.revokeObjectURL(objUrl), 60_000);
  }
}

const IMPORT_CONFIGS: Record<
  PastImportType,
  {
    label: string;
    shortLabel: string;
    description: string;
    columnsNote: string;
    sampleFileName: string;
    sampleCsv: string;
    quickFields: Array<{
      key: string;
      label: string;
      placeholder: string;
      defaultValue?: string;
    }>;
  }
> = {
  CUSTOMER_BALANCES: {
    label: "1. Customer Opening Credit Balances",
    shortLabel: "Customer Balances",
    description:
      "Import all past customers along with their pending credit balance, phone number, GSTIN, and default GST %. These balances immediately appear in Customer-wise Ledger, Sales Slip red alerts, and WhatsApp Reminders.",
    columnsNote:
      "Customer Name (required), Phone, GSTIN, Default GST %, Opening Balance (Rs), Address, Code",
    sampleFileName: "template_customer_opening_balances.csv",
    sampleCsv: [
      "Customer Name,Phone,GSTIN,Default GST %,Opening Balance (Rs),Address,Code",
      "Raja Builders,9876543210,18AABCR1234F1Z5,5,25000,Lower Siang,CUST-PAST-01",
      "Nandan Infra,9876501122,,0,14500,Dipa Market,CUST-PAST-02",
    ].join("\n"),
    quickFields: [
      { key: "Customer Name", label: "Customer Name *", placeholder: "e.g. Raja Builders" },
      { key: "Phone", label: "Phone / WhatsApp", placeholder: "9876543210" },
      { key: "GSTIN", label: "GSTIN (Optional)", placeholder: "18AAB..." },
      { key: "Default GST %", label: "Default GST %", placeholder: "0 or 5", defaultValue: "0" },
      { key: "Opening Balance (Rs)", label: "Credit Balance Due (Rs) *", placeholder: "15000" },
      { key: "Address", label: "Address", placeholder: "Village / Town" },
      { key: "Code", label: "Code (Auto if blank)", placeholder: "" },
    ],
  },
  CUSTOMER_RECEIPTS: {
    label: "2. Past Customer Receipts (Cash / UPI / Bank)",
    shortLabel: "Customer Receipts",
    description:
      "Import historical Cash, UPI, Bank Transfer, or Cheque payments received from customers on past dates. Appears chronologically in Tally Statements & Customer History.",
    columnsNote:
      "Date (YYYY-MM-DD or DD/MM/YYYY), Customer Name, Phone, Amount (Rs), Payment Mode (CASH/UPI/BANK_TRANSFER/CHEQUE), Receipt No, Reference / Remarks",
    sampleFileName: "template_past_customer_receipts.csv",
    sampleCsv: [
      "Date,Customer Name,Phone,Amount (Rs),Payment Mode,Receipt No,Reference / Remarks",
      "2026-11-15,Raja Builders,9876543210,10000,CASH,RCP-OLD-101,Old register cash recovery",
      "20/11/2026,Nandan Infra,9876501122,5000,UPI,RCP-OLD-102,GPay UTR 441122",
    ].join("\n"),
    quickFields: [
      { key: "Date", label: "Receipt Date *", placeholder: "YYYY-MM-DD", defaultValue: "2026-11-15" },
      { key: "Customer Name", label: "Customer Name *", placeholder: "Raja Builders" },
      { key: "Phone", label: "Phone", placeholder: "9876543210" },
      { key: "Amount (Rs)", label: "Amount Received (Rs) *", placeholder: "10000" },
      { key: "Payment Mode", label: "Mode (CASH/UPI/BANK_TRANSFER)", placeholder: "CASH", defaultValue: "CASH" },
      { key: "Receipt No", label: "Receipt No (Auto if blank)", placeholder: "" },
      { key: "Reference / Remarks", label: "Remarks / UTR", placeholder: "Old cash book" },
    ],
  },
  PAST_SALES: {
    label: "3. Past Sales / Dispatch Bills",
    shortLabel: "Past Sales",
    description:
      "Import historical sales bills/slips with date, customer, material, quantity, GST %, and optional paid amount. Unpaid balance is tracked automatically as customer credit.",
    columnsNote:
      "Date, Bill / Slip No, Customer Name, Phone, Material, Quantity, Unit, Rate (Rs), GST %, Paid Amount (Rs), Payment Mode, Vehicle No",
    sampleFileName: "template_past_sales_bills.csv",
    sampleCsv: [
      "Date,Bill / Slip No,Customer Name,Phone,Material,Quantity,Unit,Rate (Rs),GST %,Paid Amount (Rs),Payment Mode,Vehicle No",
      "2026-11-10,OLD-SL-001,Raja Builders,9876543210,20mm Aggregate,15,MT,950,5,5000,CASH,AR-01-AB-1234",
      "18/11/2026,OLD-SL-002,Nandan Infra,9876501122,Stone Dust,10,CM,700,0,7000,UPI,AR-01-XY-7788",
    ].join("\n"),
    quickFields: [
      { key: "Date", label: "Bill Date *", placeholder: "YYYY-MM-DD", defaultValue: "2026-11-15" },
      { key: "Bill / Slip No", label: "Bill / Slip No", placeholder: "OLD-SL-001" },
      { key: "Customer Name", label: "Customer Name *", placeholder: "Raja Builders" },
      { key: "Phone", label: "Phone", placeholder: "9876543210" },
      { key: "Material", label: "Material", placeholder: "20mm Aggregate", defaultValue: "20mm Aggregate" },
      { key: "Quantity", label: "Qty *", placeholder: "10", defaultValue: "10" },
      { key: "Unit", label: "Unit (MT/CM)", placeholder: "MT", defaultValue: "MT" },
      { key: "Rate (Rs)", label: "Rate (Rs) *", placeholder: "950" },
      { key: "GST %", label: "GST %", placeholder: "5", defaultValue: "0" },
      { key: "Paid Amount (Rs)", label: "Paid (Rs)", placeholder: "0", defaultValue: "0" },
      { key: "Payment Mode", label: "Paid Mode", placeholder: "CASH", defaultValue: "CASH" },
      { key: "Vehicle No", label: "Vehicle No", placeholder: "AR-01-..." },
    ],
  },
  SUPPLIER_BALANCES: {
    label: "4. Supplier Opening Balances",
    shortLabel: "Supplier Balances",
    description:
      "Import existing suppliers/quarry vendors and their pending payable balances from your earlier accounts.",
    columnsNote: "Supplier Name (required), Phone, GSTIN, Opening Balance Due (Rs), Address, Code",
    sampleFileName: "template_supplier_opening_balances.csv",
    sampleCsv: [
      "Supplier Name,Phone,GSTIN,Opening Balance Due (Rs),Address,Code",
      "Siang Quarry Works,9876512345,,45000,Lower Siang,SUP-PAST-01",
    ].join("\n"),
    quickFields: [
      { key: "Supplier Name", label: "Supplier Name *", placeholder: "Siang Quarry Works" },
      { key: "Phone", label: "Phone", placeholder: "9876512345" },
      { key: "GSTIN", label: "GSTIN", placeholder: "" },
      { key: "Opening Balance Due (Rs)", label: "Payable Due (Rs) *", placeholder: "45000" },
      { key: "Address", label: "Address", placeholder: "Location" },
      { key: "Code", label: "Code (Auto if blank)", placeholder: "" },
    ],
  },
  PAST_PURCHASES: {
    label: "5. Past Purchase / Sourcing Bills",
    shortLabel: "Past Purchases",
    description:
      "Import historical purchase bills with date, supplier, material description, subtotal, GST, and paid amount into the Supplier Ledger & Monthly Records.",
    columnsNote:
      "Date, Bill / Invoice No, Supplier Name, Phone, Material / Description, Subtotal (Rs), GST Amount (Rs), Other Charges (Rs), Total Amount (Rs), Paid Amount (Rs), Payment Mode",
    sampleFileName: "template_past_purchases.csv",
    sampleCsv: [
      "Date,Bill / Invoice No,Supplier Name,Phone,Material / Description,Subtotal (Rs),GST Amount (Rs),Other Charges (Rs),Total Amount (Rs),Paid Amount (Rs),Payment Mode",
      "2026-11-12,PUR-OLD-01,Siang Quarry Works,9876512345,Raw Boulders (200 MT),60000,3000,0,63000,20000,BANK_TRANSFER",
    ].join("\n"),
    quickFields: [
      { key: "Date", label: "Bill Date *", placeholder: "YYYY-MM-DD", defaultValue: "2026-11-15" },
      { key: "Bill / Invoice No", label: "Bill No", placeholder: "PUR-OLD-01" },
      { key: "Supplier Name", label: "Supplier Name *", placeholder: "Siang Quarry Works" },
      { key: "Phone", label: "Phone", placeholder: "9876512345" },
      { key: "Material / Description", label: "Material / Notes", placeholder: "Raw Boulders" },
      { key: "Subtotal (Rs)", label: "Subtotal (Rs) *", placeholder: "60000" },
      { key: "GST Amount (Rs)", label: "GST (Rs)", placeholder: "0", defaultValue: "0" },
      { key: "Other Charges (Rs)", label: "Other (Rs)", placeholder: "0", defaultValue: "0" },
      { key: "Total Amount (Rs)", label: "Total (Rs) *", placeholder: "60000" },
      { key: "Paid Amount (Rs)", label: "Paid (Rs)", placeholder: "0", defaultValue: "0" },
      { key: "Payment Mode", label: "Paid Mode", placeholder: "CASH", defaultValue: "CASH" },
    ],
  },
};

function escapeCsvCell(val: string): string {
  const clean = (val ?? "").trim();
  if (clean.includes(",") || clean.includes('"') || clean.includes("\n")) {
    return `"${clean.replace(/"/g, '""')}"`;
  }
  return clean;
}

function PastRecordsContent({ user }: { user: CrusherMeUser }) {
  const qc = useQueryClient();
  const canManage = hasCrusherPermission(user.permissions, "crusher", "manage");
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const pdfInputRef = useRef<HTMLInputElement | null>(null);

  const [sectionMode, setSectionMode] = useState<"PDF_VAULT" | "DATA_IMPORT">("PDF_VAULT");
  const [importType, setImportType] = useState<PastImportType>("CUSTOMER_BALANCES");
  const [openingBalanceMode, setOpeningBalanceMode] = useState<OpeningBalanceMode>("SET");
  const [rawText, setRawText] = useState<string>("");
  const [uploadedFileName, setUploadedFileName] = useState<string>("");
  const [previewData, setPreviewData] = useState<ImportBatchResponse | null>(null);
  const [commitResult, setCommitResult] = useState<ImportBatchResponse | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [quickRow, setQuickRow] = useState<Record<string, string>>({});

  // PDF / Scan Vault states
  const [pdfTitle, setPdfTitle] = useState("");
  const [pdfCategory, setPdfCategory] = useState<string>("CUSTOMER_LEDGER");
  const [pdfPeriod, setPdfPeriod] = useState("");
  const [pdfPartyName, setPdfPartyName] = useState("");
  const [pdfRemarks, setPdfRemarks] = useState("");
  const [pdfFile, setPdfFile] = useState<{
    fileName: string;
    fileMimeType: string;
    fileSizeBytes: number;
    fileDataBase64: string;
  } | null>(null);
  const [pdfSearch, setPdfSearch] = useState("");
  const [pdfFilterCategory, setPdfFilterCategory] = useState("ALL");
  const [pdfFeedback, setPdfFeedback] = useState<{ ok: boolean; msg: string } | null>(null);

  const cfg = IMPORT_CONFIGS[importType];

  const historyQ = useQuery({
    queryKey: ["crusher-past-records-history"],
    enabled: canManage,
    queryFn: () =>
      apiFetch<HistoryResponse>("/api/v1/crusher/finance/past-records/history"),
  });

  const pdfDocsQ = useQuery({
    queryKey: ["crusher-past-record-docs", pdfSearch, pdfFilterCategory],
    enabled: canManage,
    queryFn: () => {
      const sp = new URLSearchParams();
      if (pdfSearch.trim()) sp.set("q", pdfSearch.trim());
      if (pdfFilterCategory !== "ALL") sp.set("category", pdfFilterCategory);
      const qs = sp.toString();
      return apiFetch<PastRecordDocItem[]>(
        `/api/v1/crusher/finance/past-records/documents${qs ? `?${qs}` : ""}`
      );
    },
  });

  const uploadPdfMut = useMutation({
    mutationFn: async () => {
      if (!pdfFile) throw new Error("Please select a PDF or scan image file.");
      if (!pdfTitle.trim()) throw new Error("Please enter a title for this PDF.");
      return apiFetch<PastRecordDocItem>(
        "/api/v1/crusher/finance/past-records/documents",
        {
          method: "POST",
          body: JSON.stringify({
            title: pdfTitle.trim(),
            category: pdfCategory,
            periodLabel: pdfPeriod.trim() || undefined,
            partyName: pdfPartyName.trim() || undefined,
            remarks: pdfRemarks.trim() || undefined,
            fileName: pdfFile.fileName,
            fileMimeType: pdfFile.fileMimeType,
            fileDataBase64: pdfFile.fileDataBase64,
          }),
        }
      );
    },
    onSuccess: (created) => {
      setPdfFeedback({
        ok: true,
        msg: `Saved "${created.title}" (${created.fileName}) to Past Records PDF Vault.`,
      });
      setPdfTitle("");
      setPdfPeriod("");
      setPdfPartyName("");
      setPdfRemarks("");
      setPdfFile(null);
      qc.invalidateQueries({ queryKey: ["crusher-past-record-docs"] });
      qc.invalidateQueries({ queryKey: ["crusher-past-records-history"] });
    },
    onError: (err) => {
      setPdfFeedback({
        ok: false,
        msg: err instanceof Error ? err.message : "Failed to upload PDF",
      });
    },
  });

  const deletePdfMut = useMutation({
    mutationFn: (id: string) =>
      apiFetch<{ deleted: boolean }>(
        `/api/v1/crusher/finance/past-records/documents/${id}`,
        { method: "DELETE" }
      ),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["crusher-past-record-docs"] });
      qc.invalidateQueries({ queryKey: ["crusher-past-records-history"] });
    },
  });

  const previewMut = useMutation({
    mutationFn: () =>
      apiFetch<ImportBatchResponse>("/api/v1/crusher/finance/past-records/preview", {
        method: "POST",
        body: JSON.stringify({
          importType,
          rawText,
          openingBalanceMode,
        }),
      }),
    onSuccess: (res) => {
      setErrorMsg(null);
      setCommitResult(null);
      setPreviewData(res);
    },
    onError: (err) => {
      setPreviewData(null);
      setErrorMsg(err instanceof Error ? err.message : "Failed to validate rows");
    },
  });

  const commitMut = useMutation({
    mutationFn: () =>
      apiFetch<ImportBatchResponse>("/api/v1/crusher/finance/past-records/import", {
        method: "POST",
        body: JSON.stringify({
          importType,
          rawText,
          openingBalanceMode,
          fileName: uploadedFileName || undefined,
        }),
      }),
    onSuccess: (res) => {
      setErrorMsg(null);
      setCommitResult(res);
      setPreviewData(res);
      qc.invalidateQueries({ queryKey: ["crusher-past-records-history"] });
      qc.invalidateQueries({ queryKey: ["crusher-customer-ledger"] });
      qc.invalidateQueries({ queryKey: ["crusher-hub-overview"] });
      qc.invalidateQueries({ queryKey: ["crusher-parties"] });
      qc.invalidateQueries({ queryKey: ["crusher-payments"] });
    },
    onError: (err) => {
      setErrorMsg(err instanceof Error ? err.message : "Import failed");
    },
  });

  const handleSelectTab = (nextType: PastImportType) => {
    setImportType(nextType);
    setRawText("");
    setUploadedFileName("");
    setPreviewData(null);
    setCommitResult(null);
    setErrorMsg(null);
    setQuickRow({});
  };

  const handleDownloadTemplate = () => {
    const blob = new Blob([cfg.sampleCsv + "\n"], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = cfg.sampleFileName;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleLoadSample = () => {
    setRawText(cfg.sampleCsv);
    setUploadedFileName(cfg.sampleFileName);
    setPreviewData(null);
    setCommitResult(null);
    setErrorMsg(null);
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.name.toLowerCase().endsWith(".pdf") || file.type === "application/pdf") {
      if (file.size > 8 * 1024 * 1024) {
        setErrorMsg("PDF file must be under 8 MB.");
        e.target.value = "";
        return;
      }
      const parsedPdf = await readFileAsBase64(file);
      setPdfFile(parsedPdf);
      if (!pdfTitle.trim()) {
        setPdfTitle(file.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " "));
      }
      setSectionMode("PDF_VAULT");
      setPdfFeedback({
        ok: true,
        msg: `PDF "${file.name}" ready below — confirm Title/Category and click Save PDF to Vault.`,
      });
      e.target.value = "";
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setErrorMsg("File must be under 5 MB. Split larger spreadsheets into parts.");
      return;
    }
    const text = await file.text();
    setRawText(text);
    setUploadedFileName(file.name);
    setPreviewData(null);
    setCommitResult(null);
    setErrorMsg(null);
    e.target.value = "";
  };

  const handleSelectPdfForVault = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setPdfFeedback(null);
    if (file.size > 8 * 1024 * 1024) {
      setPdfFeedback({ ok: false, msg: "Selected file must be 8 MB or smaller." });
      e.target.value = "";
      return;
    }
    try {
      const parsed = await readFileAsBase64(file);
      setPdfFile(parsed);
      if (!pdfTitle.trim()) {
        setPdfTitle(file.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " "));
      }
    } catch (err) {
      setPdfFeedback({
        ok: false,
        msg: err instanceof Error ? err.message : "Could not read file",
      });
    }
    e.target.value = "";
  };

  const handleAppendQuickRow = (e: React.FormEvent) => {
    e.preventDefault();
    const headerLine = cfg.quickFields.map((f) => escapeCsvCell(f.key)).join(",");
    const rowCells = cfg.quickFields
      .map((f) => escapeCsvCell(quickRow[f.key] ?? f.defaultValue ?? ""))
      .join(",");

    const trimmed = rawText.trim();
    const nextText = trimmed
      ? `${trimmed}\n${rowCells}`
      : `${headerLine}\n${rowCells}`;

    setRawText(nextText);
    setPreviewData(null);
    setCommitResult(null);
    setErrorMsg(null);
    setQuickRow((prev) => {
      const reset: Record<string, string> = {};
      for (const f of cfg.quickFields) {
        if (f.defaultValue !== undefined) reset[f.key] = prev[f.key] ?? f.defaultValue;
      }
      return reset;
    });
  };

  const readyToCommitCount = useMemo(() => {
    if (!previewData) return 0;
    return previewData.createdCount + previewData.updatedCount;
  }, [previewData]);

  if (!canManage) {
    return (
      <div className="rounded-2xl border border-amber-200 bg-amber-50 p-6 text-amber-900">
        <div className="flex items-center gap-2 font-bold">
          <ShieldAlert className="h-5 w-5" />
          <span>Admin / Crusher Manager Permission Required</span>
        </div>
        <p className="mt-1 text-sm">
          Bulk importing past ledger balances and historical bills requires{" "}
          <code>crusher:manage</code> permission. Please sign in as the Owner or
          Crusher Manager.
        </p>
      </div>
    );
  }

  const summary = historyQ.data?.summary;

  return (
    <div className="space-y-5">
      {/* Header Banner */}
      <div className="rounded-2xl border border-[#09435B]/20 bg-gradient-to-r from-[#09435B] via-[#0B5472] to-[#0F7097] p-5 text-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-0.5 text-[11px] font-bold text-[#FFD09B]">
              <FileUp className="h-3.5 w-3.5" />
              MIGRATE PREVIOUS REGISTERS &amp; LEDGERS
            </div>
            <h1 className="mt-2 text-xl font-extrabold tracking-tight">
              Past Records &amp; Bulk Import Center
            </h1>
            <p className="mt-1 max-w-2xl text-xs text-sky-100">
              Upload CSV files, paste rows straight from Excel / Google Sheets, or add
              records one-by-one. Everything imported here automatically updates Customer
              Ledger, Sales Slip Balance Alerts, Customer History PDFs, and Monthly Reports.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link
              href="/crusher/customer-ledger"
              className="inline-flex items-center gap-1.5 rounded-xl bg-white/15 px-3.5 py-2 text-xs font-bold text-white hover:bg-white/25"
            >
              <BookOpen className="h-4 w-4" />
              Customer Ledger
            </Link>
            <Link
              href="/crusher/customer-history"
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#F58E26] px-3.5 py-2 text-xs font-extrabold text-white shadow-xs hover:bg-[#e07d1b]"
            >
              Customer History (PDF)
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>

        {/* Live Record Counters */}
        <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-7">
          {[
            { label: "Stored PDFs / Scans", value: summary?.pastPdfCount ?? "—" },
            { label: "Total Customers", value: summary?.customerCount ?? "—" },
            { label: "With Opening Bal", value: summary?.customersWithOpening ?? "—" },
            { label: "Customer Receipts", value: summary?.customerPaymentCount ?? "—" },
            { label: "Sales Bills", value: summary?.invoiceCount ?? "—" },
            { label: "Total Suppliers", value: summary?.supplierCount ?? "—" },
            { label: "Purchase Bills", value: summary?.purchaseInvoiceCount ?? "—" },
          ].map((stat) => (
            <div
              key={stat.label}
              className="rounded-xl border border-white/15 bg-white/10 px-3 py-2"
            >
              <div className="text-[10px] font-semibold uppercase tracking-wide text-sky-100">
                {stat.label}
              </div>
              <div className="mt-0.5 text-lg font-extrabold text-white">
                {stat.value}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Top Mode Switcher: PDF Archive vs CSV/Excel Data Import */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <button
          type="button"
          onClick={() => setSectionMode("PDF_VAULT")}
          className={`flex items-center justify-between rounded-2xl border-2 p-4 text-left transition ${
            sectionMode === "PDF_VAULT"
              ? "border-[#09435B] bg-[#09435B] text-white shadow-sm"
              : "border-slate-200 bg-white text-slate-800 hover:border-[#0F7097]"
          }`}
        >
          <div className="flex items-center gap-3">
            <div
              className={`flex h-10 w-10 items-center justify-center rounded-xl ${
                sectionMode === "PDF_VAULT"
                  ? "bg-[#F58E26] text-white"
                  : "bg-[#09435B]/10 text-[#09435B]"
              }`}
            >
              <FileText className="h-5 w-5" />
            </div>
            <div>
              <div className="text-sm font-extrabold">
                Upload Past PDF Files &amp; Register Scans
              </div>
              <div
                className={`text-xs ${
                  sectionMode === "PDF_VAULT" ? "text-sky-100" : "text-slate-500"
                }`}
              >
                Upload old Tally PDFs, ledger PDFs, GST files &amp; bill scans (view &amp; download anytime)
              </div>
            </div>
          </div>
          <span
            className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
              sectionMode === "PDF_VAULT"
                ? "bg-white/20 text-white"
                : "bg-slate-100 text-slate-700"
            }`}
          >
            {pdfDocsQ.data?.length ?? summary?.pastPdfCount ?? 0} Files
          </span>
        </button>

        <button
          type="button"
          onClick={() => setSectionMode("DATA_IMPORT")}
          className={`flex items-center justify-between rounded-2xl border-2 p-4 text-left transition ${
            sectionMode === "DATA_IMPORT"
              ? "border-[#09435B] bg-[#09435B] text-white shadow-sm"
              : "border-slate-200 bg-white text-slate-800 hover:border-[#0F7097]"
          }`}
        >
          <div className="flex items-center gap-3">
            <div
              className={`flex h-10 w-10 items-center justify-center rounded-xl ${
                sectionMode === "DATA_IMPORT"
                  ? "bg-[#F58E26] text-white"
                  : "bg-sky-50 text-[#0F7097]"
              }`}
            >
              <FileSpreadsheet className="h-5 w-5" />
            </div>
            <div>
              <div className="text-sm font-extrabold">
                Import Balances &amp; Bills Into Ledger (CSV / Excel)
              </div>
              <div
                className={`text-xs ${
                  sectionMode === "DATA_IMPORT" ? "text-sky-100" : "text-slate-500"
                }`}
              >
                Import Customer Credit Balances, Cash/UPI Receipts, Sales &amp; Purchase rows
              </div>
            </div>
          </div>
          <span
            className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
              sectionMode === "DATA_IMPORT"
                ? "bg-white/20 text-white"
                : "bg-slate-100 text-slate-700"
            }`}
          >
            5 Templates
          </span>
        </button>
      </div>

      {sectionMode === "PDF_VAULT" ? (
        <div className="space-y-4">
          {/* PDF Upload Form */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <h2 className="text-base font-extrabold text-slate-900">
                  Upload Past Record PDF or Scan
                </h2>
                <p className="text-xs text-slate-600">
                  Store previous Tally ledger PDFs, past year sales/purchase registers, old
                  GST returns, or scanned notebooks (PDF, JPG, PNG, WEBP up to 8 MB).
                </p>
              </div>
              <input
                ref={pdfInputRef}
                type="file"
                accept="application/pdf,image/jpeg,image/png,image/webp,.pdf,.jpg,.jpeg,.png,.webp"
                className="hidden"
                onChange={handleSelectPdfForVault}
              />
              <button
                type="button"
                onClick={() => pdfInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#09435B] px-4 py-2 text-xs font-extrabold text-white hover:bg-[#0F7097]"
              >
                <Upload className="h-4 w-4" />
                {pdfFile ? "Change Selected File" : "Choose PDF / Scan File"}
              </button>
            </div>

            {pdfFile && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs">
                <div className="flex items-center gap-2 font-bold text-emerald-900">
                  <FileText className="h-4 w-4 text-emerald-700" />
                  <span>{pdfFile.fileName}</span>
                  <span className="rounded-full bg-white px-2 py-0.5 text-[10px] text-emerald-800">
                    {formatBytes(pdfFile.fileSizeBytes)}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setPdfFile(null)}
                  className="font-semibold text-red-600 hover:underline"
                >
                  Remove
                </button>
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <div className="lg:col-span-2">
                <label className="mb-1 block text-[11px] font-bold uppercase text-slate-600">
                  Document Title *
                </label>
                <input
                  type="text"
                  value={pdfTitle}
                  onChange={(e) => setPdfTitle(e.target.value)}
                  placeholder="e.g. JB Electronics Ledger Apr-Nov 2026"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-[#0F7097] focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-bold uppercase text-slate-600">
                  Category
                </label>
                <select
                  value={pdfCategory}
                  onChange={(e) => setPdfCategory(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#0F7097] focus:outline-none"
                >
                  {PDF_CATEGORIES.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-bold uppercase text-slate-600">
                  Period / FY (Optional)
                </label>
                <input
                  type="text"
                  value={pdfPeriod}
                  onChange={(e) => setPdfPeriod(e.target.value)}
                  placeholder="e.g. FY 2025-26 or Nov 2026"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-[#0F7097] focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-bold uppercase text-slate-600">
                  Customer / Party (Optional)
                </label>
                <input
                  type="text"
                  value={pdfPartyName}
                  onChange={(e) => setPdfPartyName(e.target.value)}
                  placeholder="e.g. Surya Electrical"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-[#0F7097] focus:outline-none"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <input
                type="text"
                value={pdfRemarks}
                onChange={(e) => setPdfRemarks(e.target.value)}
                placeholder="Optional notes / register number..."
                className="min-w-[240px] flex-1 rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-[#0F7097] focus:outline-none"
              />
              <button
                type="button"
                disabled={!pdfFile || !pdfTitle.trim() || uploadPdfMut.isPending}
                onClick={() => uploadPdfMut.mutate()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#F58E26] px-5 py-2 text-xs font-extrabold text-white shadow-xs hover:bg-[#e07d1b] disabled:opacity-50"
              >
                {uploadPdfMut.isPending ? (
                  <RefreshCw className="h-4 w-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="h-4 w-4" />
                )}
                Save PDF to Past Records
              </button>
            </div>

            {pdfFeedback && (
              <div
                className={`rounded-xl border px-4 py-2.5 text-xs font-semibold ${
                  pdfFeedback.ok
                    ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                    : "border-red-200 bg-red-50 text-red-800"
                }`}
              >
                {pdfFeedback.msg}
              </div>
            )}
          </div>

          {/* Searchable Stored PDFs List */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-sm font-extrabold text-slate-900">
                Uploaded Past PDFs &amp; Register Archive ({pdfDocsQ.data?.length ?? 0})
              </h2>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
                  <input
                    type="text"
                    value={pdfSearch}
                    onChange={(e) => setPdfSearch(e.target.value)}
                    placeholder="Search title, party, period..."
                    className="w-56 rounded-xl border border-slate-300 pl-8 pr-3 py-1.5 text-xs focus:border-[#0F7097] focus:outline-none"
                  />
                </div>
                <select
                  value={pdfFilterCategory}
                  onChange={(e) => setPdfFilterCategory(e.target.value)}
                  className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700"
                >
                  <option value="ALL">All Categories</option>
                  {PDF_CATEGORIES.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {(pdfDocsQ.data?.length ?? 0) === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-xs text-slate-500">
                No past PDFs uploaded yet. Click <strong>Choose PDF / Scan File</strong> above to upload your old registers or Tally PDFs.
              </div>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-[11px] font-bold uppercase text-slate-600">
                    <tr>
                      <th className="px-3 py-2.5">Document Title</th>
                      <th className="px-3 py-2.5">Category</th>
                      <th className="px-3 py-2.5">Period / Party</th>
                      <th className="px-3 py-2.5">File</th>
                      <th className="px-3 py-2.5">Uploaded</th>
                      <th className="px-3 py-2.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {pdfDocsQ.data?.map((doc) => (
                      <tr key={doc.id} className="hover:bg-slate-50/70">
                        <td className="px-3 py-2.5">
                          <div className="font-bold text-slate-900">{doc.title}</div>
                          {doc.remarks && (
                            <div className="text-[11px] text-slate-500">{doc.remarks}</div>
                          )}
                        </td>
                        <td className="px-3 py-2.5">
                          <span className="rounded-full bg-[#09435B]/10 px-2.5 py-0.5 text-[10px] font-bold text-[#09435B]">
                            {PDF_CATEGORIES.find((c) => c.value === doc.category)?.label ||
                              doc.category}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-slate-700">
                          {[doc.periodLabel, doc.partyName].filter(Boolean).join(" • ") ||
                            "—"}
                        </td>
                        <td className="px-3 py-2.5 font-mono text-[11px] text-slate-600">
                          {doc.fileName} ({formatBytes(doc.fileSizeBytes)})
                        </td>
                        <td className="px-3 py-2.5 text-[11px] text-slate-500">
                          {new Date(doc.createdAt).toLocaleDateString("en-IN")}
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                openOrDownloadPastDoc(doc.id, doc.fileName, false).catch(
                                  (e) =>
                                    setPdfFeedback({
                                      ok: false,
                                      msg:
                                        e instanceof Error ? e.message : "Failed to open",
                                    })
                                )
                              }
                              className="inline-flex items-center gap-1 rounded-lg border border-[#0F7097]/30 bg-sky-50 px-2.5 py-1 text-[11px] font-bold text-[#09435B] hover:bg-sky-100"
                            >
                              <ExternalLink className="h-3 w-3" />
                              View
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                openOrDownloadPastDoc(doc.id, doc.fileName, true).catch(
                                  (e) =>
                                    setPdfFeedback({
                                      ok: false,
                                      msg:
                                        e instanceof Error
                                          ? e.message
                                          : "Failed to download",
                                    })
                                )
                              }
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-100"
                            >
                              <Download className="h-3 w-3" />
                              Download
                            </button>
                            <button
                              type="button"
                              disabled={deletePdfMut.isPending}
                              onClick={() => {
                                if (confirm(`Delete "${doc.title}"?`)) {
                                  deletePdfMut.mutate(doc.id);
                                }
                              }}
                              className="inline-flex items-center rounded-lg border border-red-200 bg-red-50 p-1 text-red-700 hover:bg-red-100"
                              title="Delete document"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      ) : (
        <>
          {/* Record Type Selector Tabs */}
          <div className="flex flex-wrap gap-2">
            {(Object.keys(IMPORT_CONFIGS) as PastImportType[]).map((key) => {
              const active = importType === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => handleSelectTab(key)}
                  className={`rounded-xl border px-3.5 py-2 text-xs font-bold transition ${
                    active
                      ? "border-[#09435B] bg-[#09435B] text-white shadow-xs"
                      : "border-slate-200 bg-white text-slate-700 hover:border-[#0F7097] hover:text-[#0F7097]"
                  }`}
                >
                  {IMPORT_CONFIGS[key].label}
                </button>
              );
            })}
          </div>

      {/* Main Upload / Paste / Quick Entry Workspace */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
          <div className="max-w-2xl">
            <h2 className="text-base font-extrabold text-slate-900">{cfg.label}</h2>
            <p className="mt-1 text-xs text-slate-600">{cfg.description}</p>
            <p className="mt-1.5 text-[11px] font-semibold text-[#0F7097]">
              Supported columns: <span className="font-mono text-slate-700">{cfg.columnsNote}</span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadTemplate}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#0F7097]/30 bg-sky-50 px-3 py-2 text-xs font-bold text-[#09435B] hover:bg-sky-100"
            >
              <Download className="h-3.5 w-3.5" />
              Download CSV Template
            </button>
            <button
              type="button"
              onClick={handleLoadSample}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100"
            >
              <Sparkles className="h-3.5 w-3.5 text-[#F58E26]" />
              Fill Sample Example
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,.tsv,.txt,.pdf,text/csv,text/tab-separated-values,application/pdf"
              className="hidden"
              onChange={handleFileUpload}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#09435B] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#0F7097]"
            >
              <Upload className="h-3.5 w-3.5" />
              Upload CSV File
            </button>
          </div>
        </div>

        {/* Opening Balance Conflict Mode (only for Customer / Supplier Balances) */}
        {(importType === "CUSTOMER_BALANCES" || importType === "SUPPLIER_BALANCES") && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-xs">
            <div>
              <span className="font-bold text-amber-950">
                If Customer / Supplier already exists in ERP:
              </span>
              <span className="ml-1.5 text-amber-800">
                Choose how to apply the Opening Balance from your file.
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              {[
                { id: "SET" as const, label: "Replace Opening Balance (Recommended)" },
                { id: "ADD" as const, label: "Add to Existing Opening Balance" },
                { id: "SKIP_EXISTING" as const, label: "Skip Existing Parties" },
              ].map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    setOpeningBalanceMode(m.id);
                    setPreviewData(null);
                  }}
                  className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold transition ${
                    openingBalanceMode === m.id
                      ? "border-[#09435B] bg-[#09435B] text-white"
                      : "border-amber-300 bg-white text-amber-900 hover:bg-amber-100"
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Double-Count Warning Tip for Past Sales */}
        {importType === "PAST_SALES" && (
          <div className="rounded-xl border border-sky-200 bg-sky-50 px-4 py-2.5 text-xs text-sky-900">
            <strong>Tip:</strong> Importing past sales bills automatically adds the unpaid
            balance (Total − Paid) to the customer&apos;s ledger due. If you already put that
            exact same unpaid bill into <strong>Customer Opening Credit Balances</strong>, do not
            enter it twice.
          </div>
        )}

        {/* Quick Single-Row Builder */}
        <form
          onSubmit={handleAppendQuickRow}
          className="rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 space-y-2.5"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-800">
              Quick Add Row (type directly without Excel, then click + Add Row)
            </span>
            <span className="text-[11px] text-slate-500">
              Or paste multiple rows copied from Excel below
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-6">
            {cfg.quickFields.map((f) => (
              <div key={f.key}>
                <label className="mb-1 block text-[10px] font-bold uppercase text-slate-600">
                  {f.label}
                </label>
                <input
                  type="text"
                  value={quickRow[f.key] ?? f.defaultValue ?? ""}
                  onChange={(e) =>
                    setQuickRow((prev) => ({ ...prev, [f.key]: e.target.value }))
                  }
                  placeholder={f.placeholder}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-[#0F7097] focus:outline-none"
                />
              </div>
            ))}
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              className="inline-flex items-center gap-1 rounded-lg bg-[#0F7097] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#09435B]"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Row to Batch
            </button>
          </div>
        </form>

        {/* CSV / Excel Paste Textarea */}
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="text-xs font-bold text-slate-800">
              Spreadsheet Data (CSV or Paste directly from Excel / Google Sheets)
              {uploadedFileName && (
                <span className="ml-2 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                  Loaded: {uploadedFileName}
                </span>
              )}
            </label>
            {rawText && (
              <button
                type="button"
                onClick={() => {
                  setRawText("");
                  setUploadedFileName("");
                  setPreviewData(null);
                  setCommitResult(null);
                  setErrorMsg(null);
                }}
                className="text-xs font-semibold text-red-600 hover:underline"
              >
                Clear Data
              </button>
            )}
          </div>
          <textarea
            rows={7}
            value={rawText}
            onChange={(e) => {
              setRawText(e.target.value);
              setPreviewData(null);
              setCommitResult(null);
              setErrorMsg(null);
            }}
            placeholder={`Paste Excel rows or CSV text here...\n\nExample:\n${cfg.sampleCsv}`}
            className="w-full rounded-xl border border-slate-300 bg-white p-3 font-mono text-xs text-slate-900 focus:border-[#0F7097] focus:outline-none"
          />
        </div>

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <p className="text-xs text-slate-500">
            Step 1 checks every row without saving. Step 2 writes all valid rows into your
            live ledger.
          </p>
          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              disabled={!rawText.trim() || previewMut.isPending}
              onClick={() => previewMut.mutate()}
              className="inline-flex items-center gap-1.5 rounded-xl border-2 border-[#09435B] bg-white px-4 py-2 text-xs font-extrabold text-[#09435B] hover:bg-sky-50 disabled:opacity-50"
            >
              {previewMut.isPending ? (
                <RefreshCw className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <FileSpreadsheet className="h-3.5 w-3.5" />
              )}
              1. Preview &amp; Validate Rows
            </button>
            <button
              type="button"
              disabled={
                !rawText.trim() ||
                commitMut.isPending ||
                (previewData !== null && readyToCommitCount === 0)
              }
              onClick={() => commitMut.mutate()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#F58E26] px-5 py-2 text-xs font-extrabold text-white shadow-xs hover:bg-[#e07d1b] disabled:opacity-50"
            >
              {commitMut.isPending ? (
                <RefreshCw className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <CheckCircle2 className="h-3.5 w-3.5" />
              )}
              2. Import Into ERP Ledger
            </button>
          </div>
        </div>

        {/* Error Alert */}
        {errorMsg && (
          <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-800">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Commit Confirmation Banner */}
        {commitResult && !commitResult.dryRun && (
          <div className="rounded-xl border-2 border-emerald-300 bg-emerald-50 p-4 text-emerald-950">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-extrabold">
                <CheckCircle2 className="h-5 w-5 text-emerald-600" />
                <span>
                  Import Complete: {commitResult.createdCount} created,{" "}
                  {commitResult.updatedCount} updated, {commitResult.skippedCount} skipped
                  {commitResult.errorCount > 0
                    ? `, ${commitResult.errorCount} errors`
                    : ""}
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                <Link
                  href="/crusher/customer-ledger"
                  className="rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-800"
                >
                  View Customer Ledger →
                </Link>
                <Link
                  href="/crusher/customers"
                  className="inline-flex items-center gap-1 rounded-lg border border-emerald-400 bg-white px-3 py-1.5 text-xs font-bold text-emerald-800 hover:bg-emerald-100"
                >
                  <Users className="h-3.5 w-3.5" />
                  Customers
                </Link>
              </div>
            </div>
          </div>
        )}

        {/* Preview / Result Table */}
        {previewData && (
          <div className="space-y-2 pt-2">
            <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
              <span className="rounded-lg bg-slate-100 px-2.5 py-1 text-slate-700">
                Total: {previewData.totalRows}
              </span>
              <span className="rounded-lg bg-emerald-100 px-2.5 py-1 text-emerald-800">
                New: {previewData.createdCount}
              </span>
              <span className="rounded-lg bg-sky-100 px-2.5 py-1 text-sky-800">
                Update: {previewData.updatedCount}
              </span>
              <span className="rounded-lg bg-amber-100 px-2.5 py-1 text-amber-800">
                Skipped: {previewData.skippedCount}
              </span>
              <span className="rounded-lg bg-red-100 px-2.5 py-1 text-red-800">
                Errors: {previewData.errorCount}
              </span>
            </div>

            <div className="max-h-80 overflow-auto rounded-xl border border-slate-200">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-slate-100 text-[11px] font-bold uppercase text-slate-700">
                  <tr>
                    <th className="px-3 py-2">Row</th>
                    <th className="px-3 py-2">Status</th>
                    <th className="px-3 py-2">Parsed Summary</th>
                    <th className="px-3 py-2">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {previewData.items.map((item) => (
                    <tr key={`${item.rowNumber}-${item.message}`} className="bg-white">
                      <td className="px-3 py-2 font-mono text-slate-500">#{item.rowNumber}</td>
                      <td className="px-3 py-2">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold ${
                            item.status === "CREATE"
                              ? "bg-emerald-100 text-emerald-800"
                              : item.status === "UPDATE"
                              ? "bg-sky-100 text-sky-800"
                              : item.status === "SKIP"
                              ? "bg-amber-100 text-amber-800"
                              : "bg-red-100 text-red-800"
                          }`}
                        >
                          {item.status}
                        </span>
                      </td>
                      <td className="px-3 py-2 font-semibold text-slate-800">
                        {item.summary}
                      </td>
                      <td
                        className={`px-3 py-2 ${
                          item.status === "ERROR" ? "font-bold text-red-700" : "text-slate-600"
                        }`}
                      >
                        {item.message}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
        </>
      )}

      {/* Import Audit History */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <History className="h-4 w-4 text-[#0F7097]" />
            <h2 className="text-sm font-extrabold text-slate-900">
              Past Import History Log
            </h2>
          </div>
          <button
            type="button"
            onClick={() => historyQ.refetch()}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-50"
          >
            <RefreshCw className="h-3 w-3" />
            Refresh
          </button>
        </div>

        {(historyQ.data?.history.length ?? 0) === 0 ? (
          <p className="rounded-xl border border-dashed border-slate-200 p-4 text-center text-xs text-slate-500">
            No bulk imports recorded yet. Upload or paste your first batch above.
          </p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-[11px] font-bold uppercase text-slate-600">
                <tr>
                  <th className="px-3 py-2">Imported On</th>
                  <th className="px-3 py-2">Record Type</th>
                  <th className="px-3 py-2">Source / File</th>
                  <th className="px-3 py-2">Imported By</th>
                  <th className="px-3 py-2 text-right">Created</th>
                  <th className="px-3 py-2 text-right">Updated</th>
                  <th className="px-3 py-2 text-right">Skipped</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {historyQ.data?.history.map((h) => (
                  <tr key={h.id}>
                    <td className="px-3 py-2 font-mono text-slate-600">
                      {new Date(h.createdAt).toLocaleString("en-IN")}
                    </td>
                    <td className="px-3 py-2 font-bold text-slate-800">{h.importType}</td>
                    <td className="px-3 py-2 text-slate-600">
                      {h.fileName || "Direct Paste / Entry"}
                    </td>
                    <td className="px-3 py-2 text-slate-700">{h.actorName}</td>
                    <td className="px-3 py-2 text-right font-bold text-emerald-700">
                      {h.createdCount}
                    </td>
                    <td className="px-3 py-2 text-right font-bold text-sky-700">
                      {h.updatedCount}
                    </td>
                    <td className="px-3 py-2 text-right text-amber-700">
                      {h.skippedCount}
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

export default function CrusherPastRecordsPage() {
  return (
    <CrusherShell title="Past Records & Bulk Import">
      {(user) => <PastRecordsContent user={user} />}
    </CrusherShell>
  );
}
