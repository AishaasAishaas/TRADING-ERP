"use client";

import React, { useEffect, useRef, useState, useTransition } from "react";
import { useAppSettings } from "@/lib/useAppSettings";

type WorkflowStage =
  | "quotation"
  | "order"
  | "delivery_note"
  | "invoice"
  | "sales_return"
  | "credit_note";
type ActiveTab = "all" | WorkflowStage;

interface SaleLineItemForm {
  product_id: string;
  qty: string;
  unit_price: string;
}

interface SalesDocItem {
  product_id: number;
  sku: string;
  name: string;
  unit: string;
  qty: number;
  unit_price: number;
  line_total: number;
}

interface SalesWorkflowDoc {
  id: string | number;
  doc_type: WorkflowStage;
  doc_no: string;
  doc_date: string;
  customer_id: number | null;
  customer_name: string;
  total_amount: number;
  paid_amount: number;
  status: string;
  notes: string | null;
  item_count: number;
  items: SalesDocItem[];
  quotation_id?: string | number | null;
  quotation_no?: string | null;
  order_id?: string | number | null;
  order_no?: string | null;
  delivery_note_id?: string | number | null;
  delivery_note_no?: string | null;
  invoice_id?: string | number | null;
  invoice_no?: string | null;
  return_no?: string | null;
  credit_note_no?: string | null;
  stock_deducted?: boolean;
  stock_restored?: boolean;
  is_api_invoice?: boolean;
  advance_applied?: number;
  credit_applied?: number;
}

interface CustomerOption {
  id: number;
  name: string;
}

interface ProductOption {
  id: number;
  sku: string;
  name: string;
  category?: string;
  unit: string;
  cost_price: number;
  selling_price: number;
  stock_qty: number;
  image_url?: string | null;
}

interface LocalReceiptVoucher {
  payment_type?: string;
  allocation_type?: string;
  party_id?: number | null;
  party_name?: string;
  reference_invoice_no?: string | null;
  amount?: number;
}

const WORKFLOW_DOCS_STORAGE_KEY = "sales_workflow_docs_v1";
const PAYMENT_VOUCHERS_STORAGE_KEY = "payment_vouchers_workflow_v1";

const STAGE_META: Record<
  WorkflowStage,
  {
    label: string;
    shortLabel: string;
    prefixDefault: string;
    badgeClass: string;
  }
> = {
  quotation: {
    label: "Sales Quotation",
    shortLabel: "Sales Quotation",
    prefixDefault: "QTN-",
    badgeClass: "bg-sky-50 text-sky-700 border border-sky-200",
  },
  order: {
    label: "Purchase Order",
    shortLabel: "Purchase Order",
    prefixDefault: "PO-",
    badgeClass: "bg-indigo-50 text-indigo-700 border border-indigo-200",
  },
  delivery_note: {
    label: "Delivery Note",
    shortLabel: "Delivery Note",
    prefixDefault: "DN-",
    badgeClass: "bg-amber-50 text-amber-700 border border-amber-200",
  },
  invoice: {
    label: "Sales Invoice",
    shortLabel: "Sales Invoice",
    prefixDefault: "INV-",
    badgeClass: "bg-emerald-50 text-emerald-700 border border-emerald-200",
  },
  sales_return: {
    label: "Sales Return",
    shortLabel: "Sales Return",
    prefixDefault: "SR-",
    badgeClass: "bg-orange-50 text-orange-700 border border-orange-200",
  },
  credit_note: {
    label: "Credit Note",
    shortLabel: "Credit Note",
    prefixDefault: "CN-",
    badgeClass: "bg-purple-50 text-purple-700 border border-purple-200",
  },
};

function isQuotationPostedToPo(doc: SalesWorkflowDoc): boolean {
  return (
    doc.doc_type === "quotation" &&
    (Boolean(doc.order_no) ||
      doc.status === "Posted to PO" ||
      doc.status === "Converted")
  );
}

function isOnAccountReceipt(v: LocalReceiptVoucher): boolean {
  if (v.payment_type !== "receipt") return false;
  if (v.allocation_type === "on_account") return true;
  const ref = String(v.reference_invoice_no || "")
    .trim()
    .toLowerCase();
  return !ref || ref === "on account";
}

function getCustomerLedgerKey(
  customerId: number | null | undefined,
  customerName: string | null | undefined
): string {
  if (customerId && Number(customerId) > 0) {
    return `id:${Number(customerId)}`;
  }
  const cleanName = String(customerName || "")
    .trim()
    .toLowerCase();
  if (
    !cleanName ||
    cleanName === "walk-in customer" ||
    cleanName === "walk-in / custom customer"
  ) {
    return "";
  }
  return `name:${cleanName}`;
}

async function parseJsonSafe(res: Response) {
  const raw = await res.text();
  try {
    return JSON.parse(raw);
  } catch {
    throw new Error(
      `Invalid response from server (${res.status}). Check terminal logs.`
    );
  }
}

function readLocalWorkflowDocs(): SalesWorkflowDoc[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(WORKFLOW_DOCS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocalWorkflowDocs(docs: SalesWorkflowDoc[]) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(WORKFLOW_DOCS_STORAGE_KEY, JSON.stringify(docs));
  } catch (err) {
    console.error("Failed to persist workflow docs:", err);
  }
}

function readLocalReceiptVouchers(): LocalReceiptVoucher[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(PAYMENT_VOUCHERS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function formatProductLabel(prod: ProductOption) {
  return `${prod.sku} — ${prod.name} (Stock: ${prod.stock_qty} ${prod.unit})`;
}

interface SearchableProductSelectProps {
  products: ProductOption[];
  value: string;
  onChange: (newProductId: string) => void;
  inputRef?: (el: HTMLInputElement | null) => void;
}

function SearchableProductSelect({
  products,
  value,
  onChange,
  inputRef,
}: SearchableProductSelectProps) {
  const selectedProduct = products.find((p) => String(p.id) === value) || null;
  const [query, setQuery] = useState<string>(
    selectedProduct ? formatProductLabel(selectedProduct) : ""
  );
  const [isOpen, setIsOpen] = useState<boolean>(false);
  const [highlightedIndex, setHighlightedIndex] = useState<number>(0);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isOpen) {
      setQuery(selectedProduct ? formatProductLabel(selectedProduct) : "");
    }
  }, [selectedProduct, isOpen]);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setIsOpen(false);
        setQuery(selectedProduct ? formatProductLabel(selectedProduct) : "");
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [selectedProduct]);

  const trimmed = query.trim().toLowerCase();
  const isShowingSelectedText =
    selectedProduct !== null &&
    query.trim() === formatProductLabel(selectedProduct);

  const matchingProducts =
    !trimmed || isShowingSelectedText
      ? products
      : products.filter((p) => {
          const skuMatch = (p.sku || "").toLowerCase().includes(trimmed);
          const nameMatch = (p.name || "").toLowerCase().includes(trimmed);
          const catMatch = (p.category || "").toLowerCase().includes(trimmed);
          return skuMatch || nameMatch || catMatch;
        });

  const visibleOptions = matchingProducts.slice(0, 60);

  function selectProduct(prod: ProductOption) {
    onChange(String(prod.id));
    setQuery(formatProductLabel(prod));
    setIsOpen(false);
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (!isOpen && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      e.preventDefault();
      setIsOpen(true);
      setHighlightedIndex(0);
      return;
    }

    if (!isOpen) return;

    if (e.key === "ArrowDown") {
      e.preventDefault();
      setHighlightedIndex((prev) =>
        visibleOptions.length > 0 ? (prev + 1) % visibleOptions.length : 0
      );
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHighlightedIndex((prev) =>
        visibleOptions.length > 0
          ? (prev - 1 + visibleOptions.length) % visibleOptions.length
          : 0
      );
    } else if (e.key === "Enter") {
      if (visibleOptions[highlightedIndex]) {
        e.preventDefault();
        selectProduct(visibleOptions[highlightedIndex]);
      }
    } else if (e.key === "Escape") {
      e.preventDefault();
      setIsOpen(false);
      setQuery(selectedProduct ? formatProductLabel(selectedProduct) : "");
    }
  }

  return (
    <div ref={containerRef} className="relative flex items-center gap-3">
      {selectedProduct?.image_url ? (
        <img
          src={selectedProduct.image_url}
          alt={selectedProduct.name}
          className="h-11 w-11 rounded-lg border border-slate-200 object-cover bg-white shrink-0"
        />
      ) : (
        <div className="flex h-11 w-11 items-center justify-center rounded-lg border border-dashed border-slate-300 bg-white text-[10px] font-medium text-slate-400 shrink-0">
          No Img
        </div>
      )}

      <div className="relative flex-1">
        <input
          ref={inputRef}
          type="text"
          value={query}
          onFocus={() => {
            setIsOpen(true);
            setHighlightedIndex(0);
            if (selectedProduct) {
              setQuery("");
            }
          }}
          onChange={(e) => {
            setQuery(e.target.value);
            setIsOpen(true);
            setHighlightedIndex(0);
          }}
          onKeyDown={handleKeyDown}
          placeholder="Type SKU, product name, or category to search..."
          className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm bg-white text-slate-900 placeholder:text-slate-400 focus:border-emerald-500 focus:outline-none"
        />

        <input
          type="text"
          required
          tabIndex={-1}
          value={value}
          onChange={() => {}}
          aria-hidden="true"
          className="sr-only"
        />

        {isOpen && (
          <div className="absolute left-0 right-0 top-full z-40 mt-1 max-h-64 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl divide-y divide-slate-100">
            {visibleOptions.length === 0 ? (
              <div className="px-3.5 py-3 text-xs text-slate-500">
                No products match “{query}”.
              </div>
            ) : (
              visibleOptions.map((prod, idx) => {
                const isHighlighted = idx === highlightedIndex;
                const isCurrent = String(prod.id) === value;
                return (
                  <button
                    key={prod.id}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      selectProduct(prod);
                    }}
                    onMouseEnter={() => setHighlightedIndex(idx)}
                    className={`w-full flex items-center justify-between gap-3 px-3 py-2 text-left text-sm transition cursor-pointer ${
                      isHighlighted
                        ? "bg-emerald-50 text-slate-900"
                        : isCurrent
                        ? "bg-slate-50 text-slate-900"
                        : "bg-white text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      {prod.image_url ? (
                        <img
                          src={prod.image_url}
                          alt={prod.name}
                          className="h-8 w-8 rounded border border-slate-200 object-cover bg-white shrink-0"
                        />
                      ) : (
                        <div className="flex h-8 w-8 items-center justify-center rounded border border-dashed border-slate-200 bg-slate-50 text-[9px] text-slate-400 shrink-0">
                          Img
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="truncate font-semibold text-slate-900">
                          <span className="text-emerald-700 mr-1.5">
                            {prod.sku}
                          </span>
                          {prod.name}
                        </div>
                        <div className="text-[11px] text-slate-400 truncate">
                          {prod.category || "General"} • Stock: {prod.stock_qty}{" "}
                          {prod.unit}
                        </div>
                      </div>
                    </div>

                    <div className="text-xs font-semibold text-slate-600 shrink-0">
                      {Number(prod.selling_price || 0).toFixed(2)}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export default function SalesPage() {
  const { settings, formatMoney } = useAppSettings();

  const [docs, setDocs] = useState<SalesWorkflowDoc[]>([]);
  const [customers, setCustomers] = useState<CustomerOption[]>([]);
  const [products, setProducts] = useState<ProductOption[]>([]);
  const [activeTab, setActiveTab] = useState<ActiveTab>("all");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [isPending, startTransition] = useTransition();
  const [message, setMessage] = useState<string | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);

  // Create / Convert Document Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [docStage, setDocStage] = useState<WorkflowStage>("invoice");
  const [sourceDoc, setSourceDoc] = useState<SalesWorkflowDoc | null>(null);
  const [linkedInvoiceNo, setLinkedInvoiceNo] = useState("");
  const [restoreStockOnReturn, setRestoreStockOnReturn] = useState(true);
  const [docNo, setDocNo] = useState("");
  const [customerId, setCustomerId] = useState("");
  const [walkInName, setWalkInName] = useState("");
  const [docDate, setDocDate] = useState("");
  const [notes, setNotes] = useState("");
  const [items, setItems] = useState<SaleLineItemForm[]>([
    { product_id: "", qty: "1", unit_price: "0" },
  ]);

  const itemSearchRefs = useRef<(HTMLInputElement | null)[]>([]);
  const pendingFocusRowIndex = useRef<number | null>(null);

  useEffect(() => {
    if (pendingFocusRowIndex.current !== null) {
      const targetIdx = pendingFocusRowIndex.current;
      pendingFocusRowIndex.current = null;
      requestAnimationFrame(() => {
        itemSearchRefs.current[targetIdx]?.focus();
      });
    }
  }, [items.length]);

  function formatMinusMoney(amount: number) {
    const val = Math.abs(Number(amount) || 0);
    if (val === 0) return formatMoney(0);
    return `-${formatMoney(val)}`;
  }

  function nextDocNumber(stage: WorkflowStage, currentDocs: SalesWorkflowDoc[]) {
    const countForStage = currentDocs.filter((d) => d.doc_type === stage).length;
    const prefix =
      stage === "invoice"
        ? settings.invoice_prefix || "INV-"
        : STAGE_META[stage].prefixDefault;
    return `${prefix}${String(countForStage + 1).padStart(4, "0")}`;
  }

  function shouldValidateStockForStage(
    stage: WorkflowStage,
    _convertingFrom?: SalesWorkflowDoc | null
  ) {
    if (
      stage === "quotation" ||
      stage === "order" ||
      stage === "sales_return" ||
      stage === "credit_note"
    ) {
      return false;
    }
    return true;
  }

  function isRowOverStock(row: SaleLineItemForm) {
    const prod = products.find((p) => String(p.id) === row.product_id);
    if (!prod) return { overStock: false, prod: null, qty: 0 };
    const qty = parseInt(row.qty, 10) || 0;
    return {
      overStock:
        shouldValidateStockForStage(docStage, sourceDoc) &&
        qty > Number(prod.stock_qty),
      prod,
      qty,
    };
  }

  function reconcileInvoicesWithReceiptsAndCredits(
    rawDocs: SalesWorkflowDoc[],
    customerList: CustomerOption[] = customers
  ): SalesWorkflowDoc[] {
    const customerNameById = new Map<number, string>();
    const customerIdByName = new Map<string, number>();
    for (const c of customerList) {
      customerNameById.set(Number(c.id), c.name);
      customerIdByName.set(c.name.trim().toLowerCase(), Number(c.id));
    }

    function normalizeCustomerKey(
      custId: number | null | undefined,
      custName: string | null | undefined
    ): string {
      if (custId && Number(custId) > 0) {
        return `id:${Number(custId)}`;
      }
      const cleanName = String(custName || "")
        .trim()
        .toLowerCase();
      if (!cleanName) return "";
      const matchedId = customerIdByName.get(cleanName);
      if (matchedId) {
        return `id:${matchedId}`;
      }
      return getCustomerLedgerKey(null, custName);
    }

    const receiptVouchers = readLocalReceiptVouchers().filter(
      (v) => v && v.payment_type === "receipt"
    );

    const receiptSumByInvoice = new Map<string, number>();
    const receiptSumByOrder = new Map<string, number>();
    const advancePoolByCustomer = new Map<string, number>();

    for (const v of receiptVouchers) {
      const amt = Number(v.amount) || 0;
      if (amt <= 0) continue;

      if (isOnAccountReceipt(v)) {
        const custKey = normalizeCustomerKey(v.party_id, v.party_name);
        if (custKey) {
          advancePoolByCustomer.set(
            custKey,
            (advancePoolByCustomer.get(custKey) || 0) + amt
          );
        }
        continue;
      }

      const rawRef = String(v.reference_invoice_no || "")
        .trim()
        .toUpperCase();
      if (!rawRef) continue;

      if (rawRef.startsWith("PO ")) {
        const poKey = rawRef.replace(/^PO\s+/, "").trim();
        receiptSumByOrder.set(
          poKey,
          (receiptSumByOrder.get(poKey) || 0) + amt
        );
      } else {
        receiptSumByInvoice.set(
          rawRef,
          (receiptSumByInvoice.get(rawRef) || 0) + amt
        );
        receiptSumByOrder.set(
          rawRef,
          (receiptSumByOrder.get(rawRef) || 0) + amt
        );
      }
    }

    const creditByInvoice = new Map<string, number>();
    const unlinkedCreditByCustomer = new Map<string, number>();

    for (const doc of rawDocs) {
      if (doc.doc_type !== "credit_note") continue;
      const cnAmt = Number(doc.total_amount) || 0;
      if (cnAmt <= 0) continue;

      const targetInv = String(doc.invoice_no || "")
        .trim()
        .toUpperCase();
      if (targetInv) {
        creditByInvoice.set(
          targetInv,
          (creditByInvoice.get(targetInv) || 0) + cnAmt
        );
      } else {
        const custKey = normalizeCustomerKey(doc.customer_id, doc.customer_name);
        if (custKey) {
          unlinkedCreditByCustomer.set(
            custKey,
            (unlinkedCreditByCustomer.get(custKey) || 0) + cnAmt
          );
        }
      }
    }

    const afterDirectDocs = rawDocs.map((doc) => {
      if (doc.doc_type !== "invoice") return doc;
      const invKey = String(doc.doc_no || "").trim().toUpperCase();
      const poKey = String(doc.order_no || "").trim().toUpperCase();

      const invoiceVoucherPaid = receiptSumByInvoice.get(invKey) || 0;
      const poVoucherPaid = poKey ? receiptSumByOrder.get(poKey) || 0 : 0;
      const currentPaid = Number(doc.paid_amount) || 0;
      const totalAmt = Number(doc.total_amount) || 0;

      const directPaid = Math.min(
        totalAmt,
        Math.max(currentPaid, invoiceVoucherPaid + poVoucherPaid)
      );

      return {
        ...doc,
        paid_amount: directPaid,
        advance_applied: 0,
        credit_applied: 0,
      };
    });

    const invoiceIndices = afterDirectDocs
      .map((doc, idx) => ({ doc, idx }))
      .filter(({ doc }) => doc.doc_type === "invoice")
      .sort((a, b) => {
        const dateCmp = String(a.doc.doc_date || "").localeCompare(
          String(b.doc.doc_date || "")
        );
        if (dateCmp !== 0) return dateCmp;
        return String(a.doc.doc_no || "").localeCompare(
          String(b.doc.doc_no || "")
        );
      });

    const reconciled = [...afterDirectDocs];

    for (const { idx } of invoiceIndices) {
      const doc = reconciled[idx];
      const totalAmt = Number(doc.total_amount) || 0;
      const alreadyPaid = Number(doc.paid_amount) || 0;
      const invKey = String(doc.doc_no || "").trim().toUpperCase();

      const resolvedName =
        doc.customer_id && customerNameById.has(Number(doc.customer_id))
          ? customerNameById.get(Number(doc.customer_id))
          : doc.customer_name;
      const custKey = normalizeCustomerKey(doc.customer_id, resolvedName);

      const directCredit = creditByInvoice.get(invKey) || 0;
      const spilloverCredit = custKey
        ? unlinkedCreditByCustomer.get(custKey) || 0
        : 0;

      const availableCredit = directCredit + spilloverCredit;
      let appliedFromCredit = 0;

      const remainingAfterCash = Math.max(0, totalAmt - alreadyPaid);
      if (remainingAfterCash > 0.001 && availableCredit > 0.001) {
        appliedFromCredit = Math.min(remainingAfterCash, availableCredit);

        const usedFromDirect = Math.min(appliedFromCredit, directCredit);
        if (usedFromDirect > 0) {
          creditByInvoice.set(
            invKey,
            Math.max(0, directCredit - usedFromDirect)
          );
        }

        const usedFromSpillover = Math.max(0, appliedFromCredit - usedFromDirect);
        if (usedFromSpillover > 0 && custKey) {
          unlinkedCreditByCustomer.set(
            custKey,
            Math.max(0, spilloverCredit - usedFromSpillover)
          );
        }
      }

      const remainingDirectCredit = creditByInvoice.get(invKey) || 0;
      if (remainingDirectCredit > 0.001 && custKey) {
        unlinkedCreditByCustomer.set(
          custKey,
          (unlinkedCreditByCustomer.get(custKey) || 0) + remainingDirectCredit
        );
        creditByInvoice.set(invKey, 0);
      }

      const remainingAfterCredit = Math.max(
        0,
        totalAmt - alreadyPaid - appliedFromCredit
      );
      let appliedFromAdvance = 0;

      if (remainingAfterCredit > 0.001 && custKey) {
        const availableAdvance = advancePoolByCustomer.get(custKey) || 0;
        if (availableAdvance > 0.001) {
          appliedFromAdvance = Math.min(remainingAfterCredit, availableAdvance);
          advancePoolByCustomer.set(
            custKey,
            Math.max(0, availableAdvance - appliedFromAdvance)
          );
        }
      }

      const effectiveSettled = Math.min(
        totalAmt,
        alreadyPaid + appliedFromCredit + appliedFromAdvance
      );

      const effectiveStatus =
        effectiveSettled >= totalAmt - 0.001 && totalAmt > 0
          ? "Paid"
          : effectiveSettled > 0
          ? "Partial"
          : doc.status === "Paid" || doc.status === "Partial"
          ? "Unpaid"
          : doc.status;

      reconciled[idx] = {
        ...doc,
        paid_amount: effectiveSettled,
        advance_applied: appliedFromAdvance,
        credit_applied: appliedFromCredit,
        status: effectiveStatus,
      };
    }

    return reconciled;
  }

  async function fetchData() {
    setLoading(true);
    try {
      const localDocs = readLocalWorkflowDocs();
      const res = await fetch("/api/sales", { cache: "no-store" });
      const data = await parseJsonSafe(res);
      if (res.ok) {
        const fetchedCustomers: CustomerOption[] = data.customers || [];
        setCustomers(fetchedCustomers);
        setProducts(data.products || []);

        const apiSales: SalesWorkflowDoc[] = (data.sales || []).map(
          (s: any) => ({
            id: s.id,
            doc_type: "invoice" as WorkflowStage,
            doc_no: s.invoice_no,
            doc_date: s.sale_date,
            customer_id: s.customer_id ?? null,
            customer_name: s.customer_name,
            total_amount: Number(s.total_amount) || 0,
            paid_amount: Number(s.paid_amount) || 0,
            status: s.status || "Unpaid",
            notes: s.notes ?? null,
            item_count: Number(s.item_count) || 0,
            items: Array.isArray(s.items) ? s.items : [],
            invoice_id: s.id,
            invoice_no: s.invoice_no,
            stock_deducted: true,
            is_api_invoice: true,
          })
        );

        const apiInvoiceNos = new Set(
          apiSales.map((inv) => inv.doc_no.toUpperCase())
        );
        const nonApiOrPendingLocal = localDocs.filter((ld) => {
          if (ld.doc_type !== "invoice") return true;
          return !apiInvoiceNos.has(ld.doc_no.toUpperCase());
        });

        const enrichedApiInvoices = apiSales.map((inv) => {
          const matchedLocal = localDocs.find(
            (ld) =>
              ld.doc_type === "invoice" &&
              ld.doc_no.toUpperCase() === inv.doc_no.toUpperCase()
          );
          return matchedLocal
            ? {
                ...inv,
                quotation_id: matchedLocal.quotation_id ?? inv.quotation_id,
                quotation_no: matchedLocal.quotation_no ?? inv.quotation_no,
                order_id: matchedLocal.order_id ?? inv.order_id,
                order_no: matchedLocal.order_no ?? inv.order_no,
                delivery_note_id:
                  matchedLocal.delivery_note_id ?? inv.delivery_note_id,
                delivery_note_no:
                  matchedLocal.delivery_note_no ?? inv.delivery_note_no,
              }
            : inv;
        });

        setDocs(
          reconcileInvoicesWithReceiptsAndCredits(
            [...nonApiOrPendingLocal, ...enrichedApiInvoices],
            fetchedCustomers
          )
        );
      } else {
        setDocs(reconcileInvoicesWithReceiptsAndCredits(localDocs));
      }
    } catch (err) {
      console.error("Failed to fetch sales:", err);
      setDocs(
        reconcileInvoicesWithReceiptsAndCredits(readLocalWorkflowDocs())
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    setDocDate(new Date().toISOString().slice(0, 10));
    fetchData();
  }, []);

  const availableInvoicesForLink = docs.filter((d) => d.doc_type === "invoice");

  function openCreateModal(
    stage: WorkflowStage = "invoice",
    fromDoc: SalesWorkflowDoc | null = null
  ) {
    setMessage(null);
    setModalError(null);
    setDocStage(stage);
    setSourceDoc(fromDoc);
    setDocNo(nextDocNumber(stage, docs));
    setRestoreStockOnReturn(true);

    if (fromDoc) {
      setCustomerId(fromDoc.customer_id ? String(fromDoc.customer_id) : "");
      setWalkInName(fromDoc.customer_id ? "" : fromDoc.customer_name);
      setDocDate(new Date().toISOString().slice(0, 10));
      const refNote = `From ${STAGE_META[fromDoc.doc_type].shortLabel} ${fromDoc.doc_no}`;
      setNotes(fromDoc.notes ? `${fromDoc.notes} (${refNote})` : refNote);

      if (fromDoc.doc_type === "invoice") {
        setLinkedInvoiceNo(fromDoc.doc_no);
      } else if (fromDoc.doc_type === "sales_return") {
        setLinkedInvoiceNo(fromDoc.invoice_no || "");
      } else {
        setLinkedInvoiceNo("");
      }

      if (fromDoc.items && fromDoc.items.length > 0) {
        setItems(
          fromDoc.items.map((it) => ({
            product_id: String(it.product_id),
            qty: String(it.qty),
            unit_price: String(it.unit_price),
          }))
        );
      } else {
        setItems([{ product_id: "", qty: "1", unit_price: "0" }]);
      }
    } else {
      setCustomerId(customers.length > 0 ? String(customers[0].id) : "");
      setWalkInName("");
      setLinkedInvoiceNo("");
      setDocDate(new Date().toISOString().slice(0, 10));
      setNotes("");
      setItems([{ product_id: "", qty: "1", unit_price: "0" }]);
    }

    setIsModalOpen(true);
  }

  function handleProductChange(index: number, newProductId: string) {
    setModalError(null);
    const selected = products.find((p) => String(p.id) === newProductId);
    setItems((prev) =>
      prev.map((row, i) =>
        i === index
          ? {
              ...row,
              product_id: newProductId,
              unit_price: selected
                ? String(selected.selling_price || 0)
                : "0",
            }
          : row
      )
    );
  }

  function updateItemField(
    index: number,
    field: "qty" | "unit_price",
    value: string
  ) {
    setModalError(null);
    setItems((prev) =>
      prev.map((row, i) => (i === index ? { ...row, [field]: value } : row))
    );
  }

  function addItemRow(focusNewRow = false) {
    setItems((prev) => {
      if (focusNewRow) {
        pendingFocusRowIndex.current = prev.length;
      }
      return [...prev, { product_id: "", qty: "1", unit_price: "0" }];
    });
  }

  function handleRowEnterKey(
    e: React.KeyboardEvent<HTMLInputElement>,
    index: number
  ) {
    if (e.key === "Enter") {
      e.preventDefault();
      const currentRow = items[index];
      const { overStock, prod, qty } = isRowOverStock(currentRow);
      if (overStock && prod) {
        setModalError(
          `Row #${index + 1}: Quantity (${qty}) exceeds available stock for ${prod.sku} (${prod.stock_qty} ${prod.unit}).`
        );
        return;
      }
      setModalError(null);
      if (index === items.length - 1) {
        addItemRow(true);
      } else {
        itemSearchRefs.current[index + 1]?.focus();
      }
    }
  }

  function removeItemRow(index: number) {
    if (items.length <= 1) return;
    setModalError(null);
    setItems((prev) => prev.filter((_, i) => i !== index));
  }

  const draftTotal = items.reduce((sum, row) => {
    const qty = parseInt(row.qty, 10) || 0;
    const price = parseFloat(row.unit_price) || 0;
    return sum + qty * price;
  }, 0);

  async function handleSaveDocument(e: React.FormEvent) {
    e.preventDefault();
    setMessage(null);
    setModalError(null);

    if (shouldValidateStockForStage(docStage, sourceDoc)) {
      for (let i = 0; i < items.length; i += 1) {
        const { overStock, prod, qty } = isRowOverStock(items[i]);
        if (overStock && prod) {
          setModalError(
            `Row #${i + 1}: Quantity (${qty}) exceeds available stock for ${prod.sku} (${prod.stock_qty} ${prod.unit}).`
          );
          return;
        }
      }
    }

    const cleanItems: SalesDocItem[] = items
      .map((row) => {
        const prod = products.find((p) => String(p.id) === row.product_id);
        const qty = parseInt(row.qty, 10) || 0;
        const unit_price = parseFloat(row.unit_price) || 0;
        return {
          product_id: Number(row.product_id),
          sku: prod?.sku || "",
          name: prod?.name || "Item",
          unit: prod?.unit || "pcs",
          qty,
          unit_price,
          line_total: qty * unit_price,
        };
      })
      .filter((it) => it.product_id > 0 && it.qty > 0);

    if (cleanItems.length === 0) {
      setModalError(
        "Please select at least one item with quantity greater than 0."
      );
      return;
    }

    const totalAmount = cleanItems.reduce((sum, it) => sum + it.line_total, 0);
    const chosenCustomer =
      customers.find((c) => String(c.id) === customerId) || null;
    const resolvedCustomerName = chosenCustomer
      ? chosenCustomer.name
      : walkInName.trim() || "Walk-in Customer";

    const normalizedDocNo = docNo.trim().toUpperCase();
    const resolvedInvoiceRef =
      docStage === "sales_return" || docStage === "credit_note"
        ? linkedInvoiceNo.trim().toUpperCase() ||
          (sourceDoc?.doc_type === "invoice"
            ? sourceDoc.doc_no
            : sourceDoc?.invoice_no || null)
        : null;

    const initialPaid =
      docStage === "invoice" && sourceDoc?.paid_amount
        ? Number(sourceDoc.paid_amount)
        : 0;

    startTransition(async () => {
      try {
        let computedStatus = "Draft";
        if (docStage === "quotation") {
          computedStatus = sourceDoc ? "Converted" : "Quoted";
        } else if (docStage === "order") {
          computedStatus = "Confirmed";
        } else if (docStage === "delivery_note") {
          computedStatus = "Delivered";
        } else if (docStage === "sales_return") {
          computedStatus = restoreStockOnReturn ? "Returned (Stock In)" : "Returned";
        } else if (docStage === "credit_note") {
          computedStatus = "Credited";
        } else if (docStage === "invoice") {
          if (initialPaid >= totalAmount && totalAmount > 0) {
            computedStatus = "Paid";
          } else if (initialPaid > 0) {
            computedStatus = "Partial";
          } else {
            computedStatus = "Unpaid";
          }
        }

        const chainFields = {
          quotation_id:
            docStage === "quotation"
              ? normalizedDocNo
              : sourceDoc?.quotation_id ??
                (sourceDoc?.doc_type === "quotation" ? sourceDoc.id : null),
          quotation_no:
            docStage === "quotation"
              ? normalizedDocNo
              : sourceDoc?.quotation_no ??
                (sourceDoc?.doc_type === "quotation" ? sourceDoc.doc_no : null),
          order_id:
            docStage === "order"
              ? normalizedDocNo
              : sourceDoc?.order_id ??
                (sourceDoc?.doc_type === "order" ? sourceDoc.id : null),
          order_no:
            docStage === "order"
              ? normalizedDocNo
              : sourceDoc?.order_no ??
                (sourceDoc?.doc_type === "order" ? sourceDoc.doc_no : null),
          delivery_note_id:
            docStage === "delivery_note"
              ? normalizedDocNo
              : sourceDoc?.delivery_note_id ??
                (sourceDoc?.doc_type === "delivery_note"
                  ? sourceDoc.id
                  : null),
          delivery_note_no:
            docStage === "delivery_note"
              ? normalizedDocNo
              : sourceDoc?.delivery_note_no ??
                (sourceDoc?.doc_type === "delivery_note"
                  ? sourceDoc.doc_no
                  : null),
          invoice_id:
            docStage === "invoice" ? normalizedDocNo : resolvedInvoiceRef,
          invoice_no:
            docStage === "invoice" ? normalizedDocNo : resolvedInvoiceRef,
          return_no:
            docStage === "sales_return"
              ? normalizedDocNo
              : sourceDoc?.doc_type === "sales_return"
              ? sourceDoc.doc_no
              : sourceDoc?.return_no ?? null,
          credit_note_no:
            docStage === "credit_note"
              ? normalizedDocNo
              : sourceDoc?.credit_note_no ?? null,
        };

        const deductStockNow =
          docStage === "delivery_note" || docStage === "invoice";

        const restoreStockNow =
          docStage === "sales_return" && restoreStockOnReturn;

        let savedViaApi = false;
        if (docStage === "invoice") {
          const res = await fetch("/api/sales", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              doc_type: "invoice",
              invoice_no: normalizedDocNo,
              customer_id: customerId ? Number(customerId) : null,
              customer_name: walkInName.trim(),
              sale_date: docDate,
              paid_amount: initialPaid,
              notes: notes.trim(),
              skip_stock_deduction: false,
              quotation_no: chainFields.quotation_no,
              order_no: chainFields.order_no,
              delivery_note_no: chainFields.delivery_note_no,
              items: cleanItems.map((it) => ({
                product_id: it.product_id,
                qty: it.qty,
                unit_price: it.unit_price,
              })),
            }),
          });

          const data = await parseJsonSafe(res);
          if (!res.ok) {
            setModalError(data.error || "Failed to save sales invoice.");
            return;
          }
          savedViaApi = true;
        }

        const localDocs = readLocalWorkflowDocs();
        const newDoc: SalesWorkflowDoc = {
          id: `${docStage}-${Date.now()}`,
          doc_type: docStage,
          doc_no: normalizedDocNo,
          doc_date: docDate,
          customer_id: customerId ? Number(customerId) : null,
          customer_name: resolvedCustomerName,
          total_amount: totalAmount,
          paid_amount: docStage === "invoice" ? initialPaid : 0,
          status: computedStatus,
          notes: notes.trim() || null,
          item_count: cleanItems.length,
          items: cleanItems,
          ...chainFields,
          stock_deducted:
            Boolean(sourceDoc?.stock_deducted) || deductStockNow,
          stock_restored: restoreStockNow,
          is_api_invoice: savedViaApi,
        };

        const updatedLocalDocs = localDocs.map((d) => {
          if (!sourceDoc || String(d.id) !== String(sourceDoc.id)) return d;
          if (docStage === "sales_return" || docStage === "credit_note") {
            return {
              ...d,
              return_no: chainFields.return_no ?? d.return_no,
              credit_note_no: chainFields.credit_note_no ?? d.credit_note_no,
            };
          }
          return {
            ...d,
            status:
              docStage === "order"
                ? "Posted to PO"
                : docStage === "delivery_note"
                ? "Delivered"
                : docStage === "invoice"
                ? "Invoiced"
                : d.status,
            order_no: chainFields.order_no ?? d.order_no,
            delivery_note_no: chainFields.delivery_note_no ?? d.delivery_note_no,
            invoice_no: chainFields.invoice_no ?? d.invoice_no,
          };
        });

        const docsToPersist =
          docStage === "invoice" && savedViaApi
            ? [
                ...updatedLocalDocs.filter((d) => d.doc_type !== "invoice"),
                newDoc,
              ]
            : [newDoc, ...updatedLocalDocs];

        writeLocalWorkflowDocs(docsToPersist);

        if (deductStockNow && !savedViaApi) {
          setProducts((prev) =>
            prev.map((prod) => {
              const matched = cleanItems.find(
                (it) => it.product_id === prod.id
              );
              if (!matched) return prod;
              return {
                ...prod,
                stock_qty: Math.max(0, Number(prod.stock_qty) - matched.qty),
              };
            })
          );
        }

        if (restoreStockNow) {
          setProducts((prev) =>
            prev.map((prod) => {
              const matched = cleanItems.find(
                (it) => it.product_id === prod.id
              );
              if (!matched) return prod;
              return {
                ...prod,
                stock_qty: Number(prod.stock_qty) + matched.qty,
              };
            })
          );
        }

        setIsModalOpen(false);
        setSourceDoc(null);
        setActiveTab(docStage);

        if (docStage === "quotation") {
          setMessage(
            `Sales Quotation ${normalizedDocNo} saved. Post it as a Purchase Order when accepted.`
          );
        } else if (docStage === "order") {
          setMessage(
            `Purchase Order ${normalizedDocNo} saved${
              sourceDoc ? ` from ${sourceDoc.doc_no}` : ""
            }. Create a Delivery Note or record payment in Payments & Receipts.`
          );
        } else if (docStage === "delivery_note") {
          setMessage(
            `Delivery Note ${normalizedDocNo} created and stock deducted. Convert to Sales Invoice when ready.`
          );
        } else if (docStage === "sales_return") {
          setMessage(
            `Sales Return ${normalizedDocNo} recorded${
              restoreStockOnReturn ? " and returned stock restored" : ""
            }. Issue a Credit Note if you need to reduce customer balance.`
          );
        } else if (docStage === "credit_note") {
          setMessage(
            `Credit Note ${normalizedDocNo} issued. Invoice balance and customer credit are updated automatically.`
          );
        } else {
          setMessage(
            `Sales Invoice ${normalizedDocNo} created. Any available customer On-Account advance is applied automatically.`
          );
        }

        await fetchData();
      } catch (err) {
        console.error("Error saving sales document:", err);
        setModalError(
          err instanceof Error ? err.message : "Error while saving document."
        );
      }
    });
  }

  async function handleDeleteDoc(targetDoc: SalesWorkflowDoc) {
    setMessage(null);
    startTransition(async () => {
      try {
        const numericId =
          typeof targetDoc.id === "number"
            ? targetDoc.id
            : /^\d+$/.test(String(targetDoc.id))
            ? Number(targetDoc.id)
            : null;

        if (targetDoc.doc_type === "invoice" && numericId && numericId > 0) {
          const res = await fetch(`/api/sales?id=${numericId}`, {
            method: "DELETE",
          });
          const data = await parseJsonSafe(res);
          if (!res.ok) {
            setMessage(data.error || "Failed to delete sales invoice.");
            return;
          }
        }

        const remainingLocal = readLocalWorkflowDocs().filter(
          (d) => String(d.id) !== String(targetDoc.id)
        );
        writeLocalWorkflowDocs(remainingLocal);
        setDocs((prev) =>
          prev.filter((d) => String(d.id) !== String(targetDoc.id))
        );

        setMessage(
          `${STAGE_META[targetDoc.doc_type].shortLabel} ${targetDoc.doc_no} deleted.`
        );
        await fetchData();
      } catch (err) {
        console.error("Error deleting document:", err);
        setMessage(
          err instanceof Error ? err.message : "Failed to delete document."
        );
      }
    });
  }

  const activeQuotations = docs.filter(
    (d) => d.doc_type === "quotation" && !isQuotationPostedToPo(d)
  );
  const invoicesOnly = docs.filter((d) => d.doc_type === "invoice");

  const totalSalesAmount = invoicesOnly.reduce(
    (sum, s) => sum + (Number(s.total_amount) || 0),
    0
  );
  const totalReceivedAmount = invoicesOnly.reduce(
    (sum, s) => sum + (Number(s.paid_amount) || 0),
    0
  );
  const totalReceivableAmount = totalSalesAmount - totalReceivedAmount;

  const filteredDocs = docs.filter((d) => {
    if (activeTab === "quotation") {
      if (d.doc_type !== "quotation" || isQuotationPostedToPo(d)) return false;
    } else if (activeTab !== "all" && d.doc_type !== activeTab) {
      return false;
    }
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      d.doc_no.toLowerCase().includes(q) ||
      d.customer_name.toLowerCase().includes(q) ||
      d.status.toLowerCase().includes(q) ||
      (d.quotation_no || "").toLowerCase().includes(q) ||
      (d.order_no || "").toLowerCase().includes(q) ||
      (d.delivery_note_no || "").toLowerCase().includes(q) ||
      (d.invoice_no || "").toLowerCase().includes(q) ||
      (d.return_no || "").toLowerCase().includes(q) ||
      (d.credit_note_no || "").toLowerCase().includes(q)
    );
  });

  const stageCounts: Record<ActiveTab, number> = {
    all: docs.length,
    quotation: activeQuotations.length,
    order: docs.filter((d) => d.doc_type === "order").length,
    delivery_note: docs.filter((d) => d.doc_type === "delivery_note").length,
    invoice: docs.filter((d) => d.doc_type === "invoice").length,
    sales_return: docs.filter((d) => d.doc_type === "sales_return").length,
    credit_note: docs.filter((d) => d.doc_type === "credit_note").length,
  };

  const primaryActionBtnClass =
    "rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 transition cursor-pointer";

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      <div>
        <h2 className="text-2xl font-bold text-slate-900">Sales & Invoices</h2>
        <p className="text-sm text-slate-500">
          Start with Sales Quotation → Purchase Order → Delivery Note → Sales Invoice, or create a direct Sales Invoice (On-Account advances apply automatically)
        </p>
      </div>

      {message && (
        <div className="rounded-lg border border-slate-200 bg-white px-4 py-3 text-sm font-medium text-slate-800 shadow-2xs flex items-center justify-between">
          <span>{message}</span>
          <button
            type="button"
            onClick={() => setMessage(null)}
            className="text-xs text-slate-400 hover:text-slate-700 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
          <p className="text-xs font-medium uppercase text-slate-400">
            Total Sales
          </p>
          <p className="mt-2 text-2xl font-bold text-slate-900">
            {formatMoney(totalSalesAmount)}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
          <p className="text-xs font-medium uppercase text-slate-400">
            Amount Received
          </p>
          <p className="mt-2 text-2xl font-bold text-emerald-600">
            {formatMinusMoney(totalReceivedAmount)}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
          <p className="text-xs font-medium uppercase text-slate-400">
            Receivable Balance
          </p>
          <p className="mt-2 text-2xl font-bold text-rose-600">
            {formatMoney(totalReceivableAmount)}
          </p>
        </div>
      </div>

      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => openCreateModal("quotation", null)}
            disabled={products.length === 0}
            className={primaryActionBtnClass}
          >
            Sales Quotation
          </button>

          <button
            type="button"
            onClick={() => openCreateModal("order", null)}
            disabled={products.length === 0}
            className={primaryActionBtnClass}
          >
            Purchase Order
          </button>

          <button
            type="button"
            onClick={() => openCreateModal("delivery_note", null)}
            disabled={products.length === 0}
            className={primaryActionBtnClass}
          >
            Delivery Note
          </button>

          <button
            type="button"
            onClick={() => openCreateModal("invoice", null)}
            disabled={products.length === 0}
            className={primaryActionBtnClass}
          >
            Create Sales Invoice
          </button>

          <button
            type="button"
            onClick={() => openCreateModal("sales_return", null)}
            disabled={products.length === 0}
            className={primaryActionBtnClass}
          >
            + Sales Return
          </button>

          <button
            type="button"
            onClick={() => openCreateModal("credit_note", null)}
            disabled={products.length === 0}
            className={primaryActionBtnClass}
          >
            + Credit Note
          </button>

          {products.length === 0 && !loading && (
            <p className="mt-1.5 text-xs text-amber-700 w-full">
              Add at least one product before creating a sales document.
            </p>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  ["all", "All Documents"],
                  ["quotation", "Sales Quotations"],
                  ["order", "Purchase Orders"],
                  ["delivery_note", "Delivery Notes"],
                  ["invoice", "Sales Invoices"],
                  ["sales_return", "Sales Returns"],
                  ["credit_note", "Credit Notes"],
                ] as [ActiveTab, string][]
              ).map(([tabKey, tabLabel]) => {
                const active = activeTab === tabKey;
                return (
                  <button
                    key={tabKey}
                    type="button"
                    onClick={() => setActiveTab(tabKey)}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
                      active
                        ? "bg-slate-900 text-white"
                        : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                    }`}
                  >
                    {tabLabel} ({stageCounts[tabKey]})
                  </button>
                );
              })}
            </div>

            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search doc #, customer, linked ref, status..."
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm focus:border-emerald-500 focus:outline-none"
            />
          </div>

          {loading ? (
            <p className="text-sm text-slate-500 py-10 text-center">
              Loading sales documents...
            </p>
          ) : filteredDocs.length === 0 ? (
            <p className="text-sm text-slate-500 py-10 text-center">
              No sales documents yet. Start with a Sales Quotation, Purchase Order, Delivery Note, or Create Sales Invoice above.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs uppercase text-slate-400">
                    <th className="pb-3 font-medium">Stage</th>
                    <th className="pb-3 font-medium">Doc #</th>
                    <th className="pb-3 font-medium">Date</th>
                    <th className="pb-3 font-medium">Customer</th>
                    <th className="pb-3 font-medium">Linked Chain</th>
                    <th className="pb-3 font-medium">Total</th>
                    <th className="pb-3 font-medium">Paid</th>
                    <th className="pb-3 font-medium">Balance</th>
                    <th className="pb-3 font-medium">Status</th>
                    <th className="pb-3 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredDocs.map((d) => {
                    const isInvoice = d.doc_type === "invoice";
                    const balance = isInvoice
                      ? Number(d.total_amount) - Number(d.paid_amount)
                      : 0;
                    const meta = STAGE_META[d.doc_type];

                    const chainBadges = [
                      d.quotation_no && d.doc_type !== "quotation"
                        ? `QTN: ${d.quotation_no}`
                        : null,
                      d.order_no && d.doc_type !== "order"
                        ? `PO: ${d.order_no}`
                        : null,
                      d.delivery_note_no && d.doc_type !== "delivery_note"
                        ? `DN: ${d.delivery_note_no}`
                        : null,
                      d.invoice_no && d.doc_type !== "invoice"
                        ? `INV: ${d.invoice_no}`
                        : null,
                      d.return_no && d.doc_type !== "sales_return"
                        ? `SR: ${d.return_no}`
                        : null,
                      d.credit_note_no && d.doc_type !== "credit_note"
                        ? `CN: ${d.credit_note_no}`
                        : null,
                    ].filter(Boolean) as string[];

                    const showPostToPo =
                      d.doc_type === "quotation" && !isQuotationPostedToPo(d);

                    return (
                      <tr key={String(d.id)} className="hover:bg-slate-50">
                        <td className="py-3">
                          <span
                            className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${meta.badgeClass}`}
                          >
                            {meta.shortLabel}
                          </span>
                        </td>
                        <td className="py-3 font-semibold text-slate-800">
                          {d.doc_no}
                        </td>
                        <td className="py-3 text-slate-600">{d.doc_date}</td>
                        <td className="py-3 font-medium text-slate-900">
                          {d.customer_name}
                        </td>
                        <td className="py-3 text-xs text-slate-500">
                          {chainBadges.length > 0 ? (
                            <span className="inline-flex flex-wrap gap-1">
                              {chainBadges.map((b) => (
                                <span
                                  key={b}
                                  className="rounded bg-slate-100 px-1.5 py-0.5 font-medium text-slate-600"
                                >
                                  {b}
                                </span>
                              ))}
                            </span>
                          ) : (
                            <span className="text-slate-400">Direct</span>
                          )}
                        </td>
                        <td className="py-3 font-semibold text-slate-900">
                          {formatMoney(d.total_amount)}
                        </td>
                        <td className="py-3 text-emerald-700 font-medium">
                          {isInvoice ? (
                            <div>
                              <div>{formatMinusMoney(d.paid_amount)}</div>
                              {(d.advance_applied || 0) > 0 && (
                                <div className="text-[11px] font-normal text-sky-600">
                                  Incl. {formatMoney(d.advance_applied || 0)}{" "}
                                  advance
                                </div>
                              )}
                              {(d.credit_applied || 0) > 0 && (
                                <div className="text-[11px] font-normal text-purple-600">
                                  Incl. {formatMoney(d.credit_applied || 0)}{" "}
                                  credit note
                                </div>
                              )}
                            </div>
                          ) : (
                            "—"
                          )}
                        </td>
                        <td className="py-3 font-medium text-rose-600">
                          {isInvoice ? formatMoney(balance) : "—"}
                        </td>
                        <td className="py-3">
                          <span
                            className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                              d.status === "Paid" ||
                              d.status === "Delivered" ||
                              d.status.startsWith("Returned") ||
                              d.status === "Credited"
                                ? "bg-emerald-50 text-emerald-700"
                                : d.status === "Partial" ||
                                  d.status === "Confirmed" ||
                                  d.status === "Posted to PO" ||
                                  d.status === "Invoiced"
                                ? "bg-amber-50 text-amber-700"
                                : d.status === "Quoted" ||
                                  d.status === "Converted"
                                ? "bg-sky-50 text-sky-700"
                                : "bg-rose-50 text-rose-700"
                            }`}
                          >
                            {d.status}
                          </span>
                        </td>
                        <td className="py-3 text-right space-x-2.5 whitespace-nowrap">
                          {showPostToPo && (
                            <button
                              type="button"
                              onClick={() => openCreateModal("order", d)}
                              className="text-xs font-semibold text-indigo-600 hover:underline cursor-pointer"
                            >
                              Post as Purchase Order
                            </button>
                          )}
                          {(d.doc_type === "quotation" ||
                            d.doc_type === "order") && (
                            <button
                              type="button"
                              onClick={() =>
                                openCreateModal("delivery_note", d)
                              }
                              className="text-xs font-semibold text-amber-700 hover:underline cursor-pointer"
                            >
                              Delivery Note
                            </button>
                          )}
                          {d.doc_type === "delivery_note" && (
                            <button
                              type="button"
                              onClick={() => openCreateModal("invoice", d)}
                              className="text-xs font-semibold text-emerald-700 hover:underline cursor-pointer"
                            >
                              Convert to Sales Invoice
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={isPending}
                            onClick={() => handleDeleteDoc(d)}
                            className="text-xs font-medium text-rose-600 hover:underline disabled:opacity-50 cursor-pointer"
                          >
                            Delete
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 sm:p-6 overflow-y-auto">
          <div className="w-full max-w-6xl min-h-[85vh] rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 shadow-2xl my-4 max-h-[94vh] overflow-y-auto flex flex-col justify-between">
            <form
              onSubmit={handleSaveDocument}
              className="flex flex-col justify-between min-h-[78vh] space-y-7"
            >
              <div className="space-y-7">
                <div className="flex items-center justify-between border-b border-slate-100 pb-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-2.5">
                      <h3 className="text-xl font-bold text-slate-900">
                        {sourceDoc
                          ? `${
                              docStage === "sales_return" ||
                              docStage === "credit_note"
                                ? "Create"
                                : "Convert"
                            } ${STAGE_META[sourceDoc.doc_type].shortLabel} (${sourceDoc.doc_no}) → ${STAGE_META[docStage].label}`
                          : docStage === "invoice"
                          ? "Create Sales Invoice"
                          : `Create ${STAGE_META[docStage].label}`}
                      </h3>

                      {!sourceDoc && (
                        <div className="inline-flex flex-wrap rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs">
                          {(
                            [
                              ["quotation", "Sales Quotation"],
                              ["order", "Purchase Order"],
                              ["delivery_note", "Delivery Note"],
                              ["invoice", "Sales Invoice"],
                              ["sales_return", "Sales Return"],
                              ["credit_note", "Credit Note"],
                            ] as [WorkflowStage, string][]
                          ).map(([st, lbl]) => (
                            <button
                              key={st}
                              type="button"
                              onClick={() => {
                                setDocStage(st);
                                setDocNo(nextDocNumber(st, docs));
                                setModalError(null);
                              }}
                              className={`rounded-md px-2.5 py-1 font-semibold transition cursor-pointer ${
                                docStage === st
                                  ? "bg-white text-slate-900 shadow-2xs"
                                  : "text-slate-500 hover:text-slate-800"
                              }`}
                            >
                              {lbl}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                    <p className="text-xs text-slate-500 mt-1">
                      Search and select items, set quantity and selling price, and
                      press <strong className="text-slate-700">Enter</strong> on a
                      row to jump straight to the next item
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setIsModalOpen(false);
                      setSourceDoc(null);
                    }}
                    className="text-base font-medium text-slate-400 hover:text-slate-700 cursor-pointer px-2 py-1"
                  >
                    ✕
                  </button>
                </div>

                {modalError && (
                  <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-semibold text-rose-700">
                    {modalError}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                      {STAGE_META[docStage].shortLabel} # *
                    </label>
                    <input
                      required
                      value={docNo}
                      onChange={(e) => setDocNo(e.target.value)}
                      placeholder={`${STAGE_META[docStage].prefixDefault}0001`}
                      className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:border-emerald-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                      Customer
                    </label>
                    <select
                      value={customerId}
                      onChange={(e) => setCustomerId(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm bg-white focus:border-emerald-500 focus:outline-none"
                    >
                      <option value="">Walk-in / Custom Name</option>
                      {customers.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                      Date *
                    </label>
                    <input
                      type="date"
                      required
                      value={docDate}
                      onChange={(e) => setDocDate(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:border-emerald-500 focus:outline-none"
                    />
                  </div>
                </div>

                {(docStage === "sales_return" || docStage === "credit_note") && (
                  <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                        Linked Sales Invoice (Optional)
                      </label>
                      <select
                        value={linkedInvoiceNo}
                        onChange={(e) => setLinkedInvoiceNo(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm bg-white focus:border-emerald-500 focus:outline-none"
                      >
                        <option value="">No Specific Invoice (Customer Credit)</option>
                        {availableInvoicesForLink.map((inv) => (
                          <option key={String(inv.id)} value={inv.doc_no}>
                            {inv.doc_no} — {inv.customer_name} (Total:{" "}
                            {formatMoney(inv.total_amount)})
                          </option>
                        ))}
                      </select>
                    </div>

                    {docStage === "sales_return" && (
                      <label className="flex items-center gap-2.5 text-xs font-semibold text-slate-700 pt-4 sm:pt-5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={restoreStockOnReturn}
                          onChange={(e) =>
                            setRestoreStockOnReturn(e.target.checked)
                          }
                          className="h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                        />
                        <span>Restore returned quantities to Inventory Stock</span>
                      </label>
                    )}
                  </div>
                )}

                {!customerId && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                      Customer Name (Optional)
                    </label>
                    <input
                      value={walkInName}
                      onChange={(e) => setWalkInName(e.target.value)}
                      placeholder="Walk-in Customer"
                      className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:border-emerald-500 focus:outline-none"
                    />
                  </div>
                )}

                <div className="space-y-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-bold uppercase tracking-wide text-slate-500">
                      Document Items
                    </label>
                    <span className="text-xs text-slate-400">
                      Tip: Press Enter in Quantity or Selling Price to add next item
                    </span>
                  </div>

                  <div className="space-y-3.5">
                    {items.map((row, idx) => {
                      const { overStock, prod } = isRowOverStock(row);
                      const lineTotal =
                        (parseInt(row.qty, 10) || 0) *
                        (parseFloat(row.unit_price) || 0);

                      return (
                        <div
                          key={idx}
                          className={`rounded-xl border p-4 space-y-2 ${
                            overStock
                              ? "border-rose-300 bg-rose-50/40"
                              : "border-slate-200 bg-slate-50/70"
                          }`}
                        >
                          <div className="grid grid-cols-12 gap-3.5 items-end">
                            <div className="col-span-12 lg:col-span-5">
                              <label className="block text-[11px] font-semibold uppercase text-slate-500 mb-1.5">
                                Item / Product #{idx + 1}
                              </label>
                              <SearchableProductSelect
                                products={products}
                                value={row.product_id}
                                onChange={(newId) =>
                                  handleProductChange(idx, newId)
                                }
                                inputRef={(el) => {
                                  itemSearchRefs.current[idx] = el;
                                }}
                              />
                            </div>

                            <div className="col-span-6 sm:col-span-3 lg:col-span-2">
                              <label className="block text-[11px] font-semibold uppercase text-slate-500 mb-1.5">
                                Quantity
                              </label>
                              <input
                                type="number"
                                min="1"
                                required
                                value={row.qty}
                                onChange={(e) =>
                                  updateItemField(idx, "qty", e.target.value)
                                }
                                onKeyDown={(e) => handleRowEnterKey(e, idx)}
                                placeholder="Qty"
                                className={`w-full rounded-lg border px-3 py-2.5 text-sm bg-white focus:outline-none ${
                                  overStock
                                    ? "border-rose-400 text-rose-700 focus:border-rose-500"
                                    : "border-slate-300 focus:border-emerald-500"
                                }`}
                              />
                            </div>

                            <div className="col-span-6 sm:col-span-3 lg:col-span-2">
                              <label className="block text-[11px] font-semibold uppercase text-slate-500 mb-1.5">
                                Selling Price
                              </label>
                              <input
                                type="number"
                                step="0.01"
                                min="0"
                                required
                                value={row.unit_price}
                                onChange={(e) =>
                                  updateItemField(
                                    idx,
                                    "unit_price",
                                    e.target.value
                                  )
                                }
                                onKeyDown={(e) => handleRowEnterKey(e, idx)}
                                placeholder="Selling Price"
                                className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm bg-white focus:border-emerald-500 focus:outline-none"
                              />
                            </div>

                            <div className="col-span-10 sm:col-span-5 lg:col-span-2 text-right">
                              <span className="block text-[11px] font-semibold uppercase text-slate-400 mb-1.5">
                                Line Total
                              </span>
                              <span className="text-sm font-bold text-slate-900">
                                {formatMoney(lineTotal)}
                              </span>
                            </div>

                            <div className="col-span-2 sm:col-span-1 lg:col-span-1 text-right pb-1.5">
                              {items.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() => removeItemRow(idx)}
                                  title="Remove item"
                                  className="text-xs font-semibold text-rose-600 hover:underline cursor-pointer"
                                >
                                  ✕
                                </button>
                              )}
                            </div>
                          </div>

                          {overStock && prod && (
                            <p className="text-xs font-medium text-rose-600">
                              Quantity exceeds available stock ({prod.stock_qty}{" "}
                              {prod.unit}). Reduce quantity before continuing.
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  <div className="pt-1">
                    <button
                      type="button"
                      onClick={() => addItemRow(true)}
                      className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 rounded-lg border border-dashed border-emerald-400 bg-emerald-50/70 px-4 py-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-100/80 transition cursor-pointer"
                    >
                      <span>+ Add Another Item Row</span>
                    </button>
                  </div>
                </div>
              </div>

              <div className="space-y-6 pt-5 border-t border-slate-100">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                      Notes
                    </label>
                    <input
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Optional note"
                      className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:border-emerald-500 focus:outline-none"
                    />
                  </div>

                  <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 flex flex-col justify-center space-y-2">
                    <div className="flex justify-between text-xs text-slate-600">
                      <span>Grand Total:</span>
                      <span className="font-bold text-slate-900 text-sm">
                        {formatMoney(draftTotal)}
                      </span>
                    </div>
                    <div className="flex justify-between text-xs text-slate-500 pt-1.5 border-t border-slate-200">
                      <span>Payment Recording:</span>
                      <span>
                        Record in <strong>Payments & Receipts</strong>
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex justify-end gap-3 pt-4 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => {
                      setIsModalOpen(false);
                      setSourceDoc(null);
                    }}
                    className="rounded-lg border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 transition cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isPending}
                    className="rounded-lg bg-emerald-600 px-6 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60 transition cursor-pointer"
                  >
                    {isPending
                      ? "Saving..."
                      : docStage === "invoice"
                      ? "Save Invoice & Deduct Stock"
                      : docStage === "delivery_note"
                      ? "Save Delivery Note & Deduct Stock"
                      : docStage === "sales_return"
                      ? restoreStockOnReturn
                        ? "Save Return & Restore Stock"
                        : "Save Sales Return"
                      : `Save ${STAGE_META[docStage].label}`}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}