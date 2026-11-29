"use client";

import React, { useEffect, useMemo, useState, useTransition } from "react";
import { useAppSettings } from "@/lib/useAppSettings";

type AllocationType =
  | "invoice"
  | "credit_note"
  | "purchase_order"
  | "on_account";

interface PaymentVoucher {
  id: number | string;
  voucher_no: string;
  payment_type: "receipt" | "payment";
  party_type: "customer" | "supplier";
  party_id: number | null;
  party_name: string;
  allocation_type?: AllocationType;
  reference_id: number | string | null;
  reference_invoice_no: string | null;
  payment_date: string;
  amount: number;
  method: string;
  notes: string | null;
  is_local_doc?: boolean;
}

interface PartyOption {
  id: number;
  name: string;
}

interface OpenSaleOption {
  id: number;
  invoice_no: string;
  customer_id: number | null;
  customer_name: string;
  total_amount: number;
  paid_amount: number;
  is_local_invoice?: boolean;
}

interface OpenPurchaseOption {
  id: number;
  invoice_no: string;
  supplier_id: number;
  supplier_name: string;
  total_amount: number;
  paid_amount: number;
}

interface WorkflowRefDoc {
  id: string | number;
  doc_type:
    | "quotation"
    | "order"
    | "delivery_note"
    | "invoice"
    | "sales_return"
    | "credit_note";
  doc_no: string;
  doc_date?: string;
  customer_id: number | null;
  customer_name: string;
  total_amount: number;
  paid_amount?: number;
  invoice_no?: string | null;
  status?: string;
}

interface CustomerCreditBreakdown {
  advance: number;
  creditNote: number;
  total: number;
  creditNotesOnFile: number;
  returnsOnFile: number;
}

const WORKFLOW_DOCS_STORAGE_KEY = "sales_workflow_docs_v1";
const PAYMENT_VOUCHERS_STORAGE_KEY = "payment_vouchers_workflow_v1";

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

function readLocalWorkflowDocs(): WorkflowRefDoc[] {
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

function writeLocalWorkflowDocs(docs: WorkflowRefDoc[]) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(WORKFLOW_DOCS_STORAGE_KEY, JSON.stringify(docs));
  } catch (err) {
    console.error("Failed to persist workflow docs:", err);
  }
}

function readLocalVouchers(): PaymentVoucher[] {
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

function writeLocalVouchers(vouchers: PaymentVoucher[]) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      PAYMENT_VOUCHERS_STORAGE_KEY,
      JSON.stringify(vouchers)
    );
  } catch (err) {
    console.error("Failed to persist payment vouchers:", err);
  }
}

function isOnAccountVoucher(v: PaymentVoucher): boolean {
  if (v.payment_type !== "receipt") return false;
  if (v.allocation_type === "on_account") return true;
  const ref = String(v.reference_invoice_no || "").trim().toLowerCase();
  return !ref || ref === "on account";
}

function isCreditNoteVoucher(v: PaymentVoucher): boolean {
  if (v.payment_type !== "receipt") return false;
  if (v.allocation_type === "credit_note") return true;
  const methodText = String(v.method || "").toLowerCase();
  const notesText = String(v.notes || "").toLowerCase();
  return methodText.includes("credit note") || notesText.startsWith("credit note");
}

function normalizePartyName(name: string | null | undefined): string {
  return String(name || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

async function fetchCustomersFallback(): Promise<PartyOption[]> {
  try {
    const res = await fetch("/api/customers", { cache: "no-store" });
    if (!res.ok) return [];
    const data = await parseJsonSafe(res);
    const list = Array.isArray(data.customers)
      ? data.customers
      : Array.isArray(data)
      ? data
      : [];
    return list
      .filter((c: any) => c && c.name)
      .map((c: any, idx: number) => ({
        id: Number(c.id) || idx + 1,
        name: String(c.name),
      }));
  } catch {
    return [];
  }
}

export default function PaymentsPage() {
  const { formatMoney } = useAppSettings();

  const [payments, setPayments] = useState<PaymentVoucher[]>([]);
  const [customers, setCustomers] = useState<PartyOption[]>([]);
  const [suppliers, setSuppliers] = useState<PartyOption[]>([]);
  const [openSales, setOpenSales] = useState<OpenSaleOption[]>([]);
  const [openPurchases, setOpenPurchases] = useState<OpenPurchaseOption[]>([]);
  const [workflowOrders, setWorkflowOrders] = useState<WorkflowRefDoc[]>([]);
  const [creditNotes, setCreditNotes] = useState<WorkflowRefDoc[]>([]);
  const [salesReturns, setSalesReturns] = useState<WorkflowRefDoc[]>([]);

  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<
    "all" | "receipt" | "payment" | "on_account"
  >("all");
  const [loading, setLoading] = useState(true);
  const [isPending, startTransition] = useTransition();
  const [message, setMessage] = useState<string | null>(null);

  // Modal & Form State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [paymentType, setPaymentType] = useState<"receipt" | "payment">(
    "receipt"
  );
  const [allocationType, setAllocationType] =
    useState<AllocationType>("invoice");
  const [voucherNo, setVoucherNo] = useState("");
  const [partyId, setPartyId] = useState("");
  const [manualPartyName, setManualPartyName] = useState("");
  const [referenceId, setReferenceId] = useState("");
  const [paymentDate, setPaymentDate] = useState("");
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState("Cash");
  const [notes, setNotes] = useState("");

  async function fetchData() {
    setLoading(true);
    try {
      const localDocs = readLocalWorkflowDocs();
      setWorkflowOrders(localDocs.filter((d) => d.doc_type === "order"));
      setCreditNotes(localDocs.filter((d) => d.doc_type === "credit_note"));
      setSalesReturns(localDocs.filter((d) => d.doc_type === "sales_return"));

      const localVouchers = readLocalVouchers();
      const res = await fetch("/api/payments", { cache: "no-store" });
      let data: any = null;
      try {
        data = await parseJsonSafe(res);
      } catch {
        data = null;
      }

      let resolvedCustomers: PartyOption[] =
        res.ok && data && Array.isArray(data.customers) ? data.customers : [];
      if (resolvedCustomers.length === 0) {
        resolvedCustomers = await fetchCustomersFallback();
      }
      setCustomers(resolvedCustomers);

      const customerIdByNormName = new Map<string, number>();
      const customerNameById = new Map<number, string>();
      for (const c of resolvedCustomers) {
        customerIdByNormName.set(normalizePartyName(c.name), Number(c.id));
        customerNameById.set(Number(c.id), c.name);
      }

      const apiOpenSales: OpenSaleOption[] = (
        res.ok && data && Array.isArray(data.openSales) ? data.openSales : []
      ).map((s: any) => {
        const normName = normalizePartyName(s.customer_name);
        const matchedCustId =
          s.customer_id && Number(s.customer_id) > 0
            ? Number(s.customer_id)
            : customerIdByNormName.get(normName) ?? null;
        return {
          ...s,
          customer_id: matchedCustId,
          customer_name:
            matchedCustId && customerNameById.has(matchedCustId)
              ? customerNameById.get(matchedCustId)!
              : s.customer_name || "Walk-in Customer",
          total_amount: Number(s.total_amount) || 0,
          paid_amount: Number(s.paid_amount) || 0,
        };
      });

      const apiOpenNos = new Set(
        apiOpenSales.map((s) => String(s.invoice_no).trim().toUpperCase())
      );

      const extraLocalOpenSales: OpenSaleOption[] = localDocs
        .filter((d) => {
          if (d.doc_type !== "invoice") return false;
          const docKey = String(d.doc_no || "")
            .trim()
            .toUpperCase();
          const total = Number(d.total_amount) || 0;
          const paid = Number(d.paid_amount) || 0;
          return (
            total - paid > 0.001 &&
            docKey.length > 0 &&
            !apiOpenNos.has(docKey)
          );
        })
        .map((d, idx) => {
          const normName = normalizePartyName(d.customer_name);
          const matchedCustId =
            d.customer_id && Number(d.customer_id) > 0
              ? Number(d.customer_id)
              : customerIdByNormName.get(normName) ?? null;
          const docKey = String(d.doc_no).trim().toUpperCase();
          return {
            id: -(idx + 1),
            invoice_no: docKey,
            customer_id: matchedCustId,
            customer_name:
              matchedCustId && customerNameById.has(matchedCustId)
                ? customerNameById.get(matchedCustId)!
                : d.customer_name || "Walk-in Customer",
            total_amount: Number(d.total_amount) || 0,
            paid_amount: Number(d.paid_amount) || 0,
            is_local_invoice: true,
          };
        });

      setOpenSales([...extraLocalOpenSales, ...apiOpenSales]);

      if (res.ok && data) {
        setSuppliers(data.suppliers || []);
        setOpenPurchases(data.openPurchases || []);

        const apiPayments: PaymentVoucher[] = data.payments || [];
        const apiVoucherNos = new Set(
          apiPayments.map((v) => String(v.voucher_no).toUpperCase())
        );
        const mergedLocal = localVouchers.filter(
          (v) => !apiVoucherNos.has(String(v.voucher_no).toUpperCase())
        );
        setPayments([...mergedLocal, ...apiPayments]);
      } else {
        setPayments(localVouchers);
      }
    } catch (err) {
      console.error("Failed to fetch payments:", err);
      const localDocs = readLocalWorkflowDocs();
      setWorkflowOrders(localDocs.filter((d) => d.doc_type === "order"));
      setCreditNotes(localDocs.filter((d) => d.doc_type === "credit_note"));
      setSalesReturns(localDocs.filter((d) => d.doc_type === "sales_return"));
      const fallbackCustomers = await fetchCustomersFallback();
      setCustomers(fallbackCustomers);
      setPayments(readLocalVouchers());
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    setPaymentDate(new Date().toISOString().slice(0, 10));
    fetchData();
  }, []);

  const creditBreakdownByCustomer = useMemo(() => {
    const byKey = new Map<string, CustomerCreditBreakdown>();

    function getOrCreate(key: string): CustomerCreditBreakdown {
      if (!byKey.has(key)) {
        byKey.set(key, {
          advance: 0,
          creditNote: 0,
          total: 0,
          creditNotesOnFile: 0,
          returnsOnFile: 0,
        });
      }
      return byKey.get(key)!;
    }

    function keysForParty(
      custId: number | null | undefined,
      custName: string | null | undefined
    ): string[] {
      const keys: string[] = [];
      if (custId && Number(custId) > 0) {
        keys.push(`id:${Number(custId)}`);
      }
      const norm = normalizePartyName(custName);
      if (norm) {
        keys.push(`name:${norm}`);
        const matched = customers.find((c) => normalizePartyName(c.name) === norm);
        if (matched && !keys.includes(`id:${Number(matched.id)}`)) {
          keys.push(`id:${Number(matched.id)}`);
        }
      }
      if (custId && Number(custId) > 0) {
        const matched = customers.find((c) => Number(c.id) === Number(custId));
        if (matched) {
          const mNorm = `name:${normalizePartyName(matched.name)}`;
          if (!keys.includes(mNorm)) keys.push(mNorm);
        }
      }
      return keys;
    }

    const onFileCnByKey = new Map<string, number>();
    let totalCreditNotesIssued = 0;
    for (const cn of creditNotes) {
      const amt = Number(cn.total_amount) || 0;
      if (amt <= 0) continue;
      totalCreditNotesIssued += amt;
      for (const k of keysForParty(cn.customer_id, cn.customer_name)) {
        onFileCnByKey.set(k, (onFileCnByKey.get(k) || 0) + amt);
      }
    }

    const onFileSrByKey = new Map<string, number>();
    for (const sr of salesReturns) {
      const amt = Number(sr.total_amount) || 0;
      if (amt <= 0) continue;
      for (const k of keysForParty(sr.customer_id, sr.customer_name)) {
        onFileSrByKey.set(k, (onFileSrByKey.get(k) || 0) + amt);
      }
    }

    const advanceByKey = new Map<string, number>();
    const creditUsedByKey = new Map<string, number>();
    let totalCreditUsedGlobal = 0;

    for (const v of payments) {
      if (v.payment_type !== "receipt") continue;
      const amt = Number(v.amount) || 0;
      if (amt <= 0) continue;

      if (isCreditNoteVoucher(v)) {
        totalCreditUsedGlobal += amt;
        for (const k of keysForParty(v.party_id, v.party_name)) {
          creditUsedByKey.set(k, (creditUsedByKey.get(k) || 0) + amt);
        }
      } else if (isOnAccountVoucher(v)) {
        for (const k of keysForParty(v.party_id, v.party_name)) {
          advanceByKey.set(k, (advanceByKey.get(k) || 0) + amt);
        }
      }
    }

    const allKeys = new Set<string>([
      ...advanceByKey.keys(),
      ...onFileCnByKey.keys(),
      ...onFileSrByKey.keys(),
      ...creditUsedByKey.keys(),
    ]);

    for (const k of allKeys) {
      const entry = getOrCreate(k);
      const issuedCn = onFileCnByKey.get(k) || 0;
      const usedCn = creditUsedByKey.get(k) || 0;
      entry.creditNote = Math.max(0, issuedCn - usedCn);
      entry.advance = advanceByKey.get(k) || 0;
      entry.total = entry.creditNote + entry.advance;
      entry.creditNotesOnFile = issuedCn;
      entry.returnsOnFile = onFileSrByKey.get(k) || 0;
    }

    const unusedCreditNotesGlobal = Math.max(
      0,
      totalCreditNotesIssued - totalCreditUsedGlobal
    );

    byKey.set("__global_unused_credit__", {
      advance: 0,
      creditNote: unusedCreditNotesGlobal,
      total: unusedCreditNotesGlobal,
      creditNotesOnFile: totalCreditNotesIssued,
      returnsOnFile: 0,
    });

    return byKey;
  }, [payments, creditNotes, salesReturns, customers]);

  function getCustomerCreditBreakdown(
    selectedPartyId: string,
    fallbackName?: string
  ): CustomerCreditBreakdown {
    const empty: CustomerCreditBreakdown = {
      advance: 0,
      creditNote: 0,
      total: 0,
      creditNotesOnFile: 0,
      returnsOnFile: 0,
    };

    if (selectedPartyId) {
      const byId = creditBreakdownByCustomer.get(`id:${selectedPartyId}`);
      if (
        byId &&
        (byId.total > 0 || byId.creditNotesOnFile > 0 || byId.returnsOnFile > 0)
      ) {
        return byId;
      }
      const chosen = customers.find((c) => String(c.id) === selectedPartyId);
      if (chosen) {
        const byName = creditBreakdownByCustomer.get(
          `name:${normalizePartyName(chosen.name)}`
        );
        if (
          byName &&
          (byName.total > 0 ||
            byName.creditNotesOnFile > 0 ||
            byName.returnsOnFile > 0)
        ) {
          return byName;
        }
      }
      return byId || empty;
    }

    const cleanName = normalizePartyName(fallbackName || manualPartyName);
    if (!cleanName) return empty;
    return creditBreakdownByCustomer.get(`name:${cleanName}`) || empty;
  }

  const totalOnAccountAdvance = useMemo(() => {
    const voucherAdvance = payments
      .filter(isOnAccountVoucher)
      .reduce((sum, v) => sum + (Number(v.amount) || 0), 0);
    const unusedCredit =
      creditBreakdownByCustomer.get("__global_unused_credit__")?.creditNote || 0;
    return voucherAdvance + unusedCredit;
  }, [payments, creditBreakdownByCustomer]);

  function openVoucherModal(type: "receipt" | "payment") {
    setMessage(null);
    setPaymentType(type);
    setAllocationType("invoice");
    const count =
      payments.filter((p) => p.payment_type === type).length + 1;
    setVoucherNo(
      type === "receipt"
        ? `RCP-${String(count).padStart(4, "0")}`
        : `PAY-${String(count).padStart(4, "0")}`
    );

    if (type === "receipt") {
      setPartyId("");
    } else {
      setPartyId(suppliers.length > 0 ? String(suppliers[0].id) : "");
    }

    setManualPartyName("");
    setReferenceId("");
    setPaymentDate(new Date().toISOString().slice(0, 10));
    setAmount("");
    setMethod("Cash");
    setNotes("");
    setIsModalOpen(true);
  }

  function handlePartyChange(newPartyId: string) {
    setPartyId(newPartyId);
    setReferenceId("");
    if (newPartyId) {
      setManualPartyName("");
    }
  }

  function handleAllocationTypeChange(newAlloc: AllocationType) {
    setAllocationType(newAlloc);
    setReferenceId("");
    if (newAlloc === "credit_note") {
      setMethod("Credit Note");
    } else if (method === "Credit Note") {
      setMethod("Cash");
    }
  }

  function handleReferenceChange(newRefId: string) {
    setReferenceId(newRefId);
    if (!newRefId) return;

    if (paymentType === "receipt") {
      if (allocationType === "invoice" || allocationType === "credit_note") {
        const sale = openSales.find((s) => String(s.id) === newRefId);
        if (sale) {
          if (sale.customer_id) {
            setPartyId(String(sale.customer_id));
            setManualPartyName("");
          } else {
            setPartyId("");
            setManualPartyName(sale.customer_name);
          }
          const due = Math.max(
            0,
            Number(sale.total_amount) - Number(sale.paid_amount)
          );
          const custCredit = getCustomerCreditBreakdown(
            sale.customer_id ? String(sale.customer_id) : "",
            sale.customer_name
          );
          if (allocationType === "credit_note") {
            const suggestedCn = Math.min(due, custCredit.creditNote);
            setAmount(suggestedCn > 0 ? suggestedCn.toFixed(2) : "");
          } else {
            setAmount(due.toFixed(2));
          }
        }
      } else if (allocationType === "purchase_order") {
        const order = workflowOrders.find((o) => String(o.id) === newRefId);
        if (order) {
          if (order.customer_id) {
            setPartyId(String(order.customer_id));
            setManualPartyName("");
          } else {
            setPartyId("");
            setManualPartyName(order.customer_name);
          }
          setAmount(Number(order.total_amount || 0).toFixed(2));
        }
      }
    } else {
      const pur = openPurchases.find((p) => String(p.id) === newRefId);
      if (pur) {
        setPartyId(String(pur.supplier_id));
        setManualPartyName("");
        const due = Math.max(
          0,
          Number(pur.total_amount) - Number(pur.paid_amount)
        );
        setAmount(due.toFixed(2));
      }
    }
  }

  async function handleSaveVoucher(e: React.FormEvent) {
    e.preventDefault();
    setMessage(null);

    const parsedAmount = parseFloat(amount) || 0;
    const chosenParty =
      paymentType === "receipt"
        ? customers.find((c) => String(c.id) === partyId)
        : suppliers.find((s) => String(s.id) === partyId);

    const isInvoiceLikeAlloc =
      allocationType === "invoice" || allocationType === "credit_note";

    const selectedSale =
      paymentType === "receipt" && isInvoiceLikeAlloc && referenceId
        ? openSales.find((s) => String(s.id) === referenceId) || null
        : null;

    const selectedOrder =
      paymentType === "receipt" &&
      allocationType === "purchase_order" &&
      referenceId
        ? workflowOrders.find((o) => String(o.id) === referenceId) || null
        : null;

    if (selectedSale) {
      const due =
        Number(selectedSale.total_amount) - Number(selectedSale.paid_amount);
      if (parsedAmount > due + 0.001) {
        setMessage(
          `Amount exceeds invoice balance due (${formatMoney(due)}).`
        );
        return;
      }
    }

    if (paymentType === "receipt" && allocationType === "credit_note") {
      const availCn = getCustomerCreditBreakdown(
        partyId || (selectedSale?.customer_id ? String(selectedSale.customer_id) : ""),
        selectedSale?.customer_name || manualPartyName
      ).creditNote;
      if (parsedAmount > availCn + 0.001) {
        setMessage(
          `Credit note amount exceeds available credit (${formatMoney(availCn)}).`
        );
        return;
      }
    }

    const resolvedPartyName = chosenParty
      ? chosenParty.name
      : selectedSale?.customer_name ||
        selectedOrder?.customer_name ||
        manualPartyName.trim() ||
        (paymentType === "receipt"
          ? "Walk-in / Custom Customer"
          : "Other / Custom Supplier");

    let refLabel = "On Account";
    let refLabelForApi = "";
    if (paymentType === "receipt") {
      if (isInvoiceLikeAlloc && selectedSale) {
        refLabel = selectedSale.invoice_no;
        refLabelForApi = selectedSale.invoice_no;
      } else if (allocationType === "purchase_order" && selectedOrder) {
        refLabel = `PO ${selectedOrder.doc_no}`;
        refLabelForApi = selectedOrder.doc_no;
      }
    } else if (allocationType === "invoice" && referenceId) {
      const pur = openPurchases.find((p) => String(p.id) === referenceId);
      refLabel = pur ? pur.invoice_no : "Purchase Bill";
      refLabelForApi = pur ? pur.invoice_no : "";
    }

    const normalizedVoucherNo = voucherNo.trim().toUpperCase();
    const isLocalInvoice = Boolean(selectedSale?.is_local_invoice);
    const isCreditAlloc =
      paymentType === "receipt" && allocationType === "credit_note";
    const isLocalOrPoAllocation =
      isLocalInvoice ||
      isCreditAlloc ||
      allocationType === "purchase_order" ||
      allocationType === "on_account";

    const numericRefId =
      allocationType === "invoice" &&
      !isLocalInvoice &&
      referenceId &&
      /^\d+$/.test(referenceId) &&
      Number(referenceId) > 0
        ? Number(referenceId)
        : null;

    startTransition(async () => {
      try {
        let savedToApi = false;
        let apiErrorText = "";

        if (!isCreditAlloc) {
          try {
            const res = await fetch("/api/payments", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                voucher_no: normalizedVoucherNo,
                payment_type: paymentType,
                party_id: partyId
                  ? Number(partyId)
                  : selectedSale?.customer_id ?? selectedOrder?.customer_id ?? null,
                party_name: partyId ? "" : resolvedPartyName,
                allocation_type: allocationType,
                reference_id: numericRefId,
                reference_label: refLabelForApi,
                payment_date: paymentDate,
                amount: parsedAmount,
                method,
                notes: notes.trim(),
              }),
            });

            const data = await parseJsonSafe(res);
            if (!res.ok) {
              apiErrorText =
                data.details || data.error || "Failed to record transaction.";
            } else {
              savedToApi = true;
            }
          } catch (apiErr) {
            apiErrorText =
              apiErr instanceof Error
                ? apiErr.message
                : "Failed to record transaction.";
          }
        }

        if (!savedToApi && !isLocalOrPoAllocation && paymentType === "payment") {
          setMessage(apiErrorText || "Failed to record transaction.");
          return;
        }

        if (
          paymentType === "receipt" &&
          isInvoiceLikeAlloc &&
          selectedSale
        ) {
          const localDocs = readLocalWorkflowDocs();
          const updatedDocs = localDocs.map((d) => {
            if (
              d.doc_type === "invoice" &&
              String(d.doc_no).trim().toUpperCase() ===
                String(selectedSale.invoice_no).trim().toUpperCase()
            ) {
              const docTotal = Number(d.total_amount) || 0;
              const nextPaid = Math.min(
                docTotal,
                (Number(d.paid_amount) || 0) + parsedAmount
              );
              const nextStatus =
                nextPaid >= docTotal - 0.001 && docTotal > 0
                  ? "Paid"
                  : nextPaid > 0
                  ? "Partial"
                  : "Unpaid";
              return {
                ...d,
                paid_amount: nextPaid,
                status: nextStatus,
              };
            }
            return d;
          });
          writeLocalWorkflowDocs(updatedDocs);
        }

        const effectiveMethod = isCreditAlloc ? "Credit Note" : method;
        const effectiveNotes =
          isCreditAlloc && !notes.trim().toLowerCase().startsWith("credit note")
            ? ["Credit Note Adjustment", notes.trim()].filter(Boolean).join(" — ")
            : notes.trim() || null;

        const localVoucher: PaymentVoucher = {
          id: `vch-${Date.now()}`,
          voucher_no: normalizedVoucherNo,
          payment_type: paymentType,
          party_type: paymentType === "receipt" ? "customer" : "supplier",
          party_id: partyId
            ? Number(partyId)
            : selectedSale?.customer_id ?? selectedOrder?.customer_id ?? null,
          party_name: resolvedPartyName,
          allocation_type: allocationType,
          reference_id: selectedSale
            ? selectedSale.invoice_no
            : selectedOrder
            ? selectedOrder.doc_no
            : referenceId || null,
          reference_invoice_no: refLabel,
          payment_date: paymentDate,
          amount: parsedAmount,
          method: effectiveMethod,
          notes: effectiveNotes,
          is_local_doc: !savedToApi || isLocalOrPoAllocation,
        };

        writeLocalVouchers([localVoucher, ...readLocalVouchers()]);

        setIsModalOpen(false);
        setMessage(
          paymentType === "receipt"
            ? isCreditAlloc
              ? `Credit note adjustment ${normalizedVoucherNo} (${formatMoney(parsedAmount)}) applied${
                  selectedSale ? ` to invoice ${selectedSale.invoice_no}` : ""
                }.`
              : `Customer receipt ${normalizedVoucherNo} recorded${
                  selectedSale
                    ? ` against invoice ${selectedSale.invoice_no}`
                    : selectedOrder
                    ? ` against PO ${selectedOrder.doc_no}`
                    : " as On Account advance"
                }.`
            : `Supplier payment ${normalizedVoucherNo} recorded.`
        );
        await fetchData();
      } catch (err) {
        console.error("Error saving voucher:", err);
        setMessage(
          err instanceof Error ? err.message : "Failed to record transaction."
        );
      }
    });
  }

  async function handleDeleteVoucher(voucher: PaymentVoucher) {
    setMessage(null);
    startTransition(async () => {
      try {
        const numericId =
          typeof voucher.id === "number"
            ? voucher.id
            : /^\d+$/.test(String(voucher.id))
            ? Number(voucher.id)
            : null;

        if (!voucher.is_local_doc && numericId && numericId > 0) {
          const res = await fetch(`/api/payments?id=${numericId}`, {
            method: "DELETE",
          });
          const data = await parseJsonSafe(res);
          if (!res.ok) {
            setMessage(data.error || "Failed to delete voucher.");
            return;
          }
        }

        const remaining = readLocalVouchers().filter(
          (v) => String(v.id) !== String(voucher.id)
        );
        writeLocalVouchers(remaining);
        setPayments((prev) =>
          prev.filter((v) => String(v.id) !== String(voucher.id))
        );

        setMessage("Voucher deleted and balance updated.");
        await fetchData();
      } catch (err) {
        console.error("Error deleting voucher:", err);
      }
    });
  }

  const totalReceipts = payments
    .filter((p) => p.payment_type === "receipt" && !isCreditNoteVoucher(p))
    .reduce((sum, p) => sum + (Number(p.amount) || 0), 0);

  const totalSupplierPayments = payments
    .filter((p) => p.payment_type === "payment")
    .reduce((sum, p) => sum + (Number(p.amount) || 0), 0);

  const netCashFlow = totalReceipts - totalSupplierPayments;

  const filteredPayments = payments.filter((p) => {
    if (typeFilter === "on_account" && !isOnAccountVoucher(p)) return false;
    if (
      typeFilter !== "all" &&
      typeFilter !== "on_account" &&
      p.payment_type !== typeFilter
    ) {
      return false;
    }
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      p.voucher_no.toLowerCase().includes(q) ||
      p.party_name.toLowerCase().includes(q) ||
      (p.reference_invoice_no || "").toLowerCase().includes(q) ||
      p.method.toLowerCase().includes(q)
    );
  });

  const chosenCustomer = partyId
    ? customers.find((c) => String(c.id) === partyId) || null
    : null;
  const chosenCustomerNormName = chosenCustomer
    ? normalizePartyName(chosenCustomer.name)
    : "";

  const activeCustomerCredit = getCustomerCreditBreakdown(
    partyId,
    chosenCustomerNormName
  );

  const customerMatchedOpenSales = partyId
    ? openSales.filter((s) => {
        const idMatch =
          s.customer_id && String(s.customer_id) === String(partyId);
        const nameMatch =
          chosenCustomerNormName &&
          normalizePartyName(s.customer_name) === chosenCustomerNormName;
        return Boolean(idMatch || nameMatch);
      })
    : openSales;

  const selectableOpenSales =
    partyId && customerMatchedOpenSales.length > 0
      ? customerMatchedOpenSales
      : openSales;

  const filteredOrders = partyId
    ? workflowOrders.filter((o) => {
        const idMatch =
          o.customer_id && String(o.customer_id) === String(partyId);
        const nameMatch =
          chosenCustomerNormName &&
          normalizePartyName(o.customer_name) === chosenCustomerNormName;
        return Boolean(idMatch || nameMatch);
      })
    : workflowOrders;

  const filteredOpenPurchases = partyId
    ? openPurchases.filter((p) => String(p.supplier_id) === String(partyId))
    : openPurchases;

  const activeSelectedSale =
    (allocationType === "invoice" || allocationType === "credit_note") &&
    referenceId
      ? openSales.find((s) => String(s.id) === referenceId) || null
      : null;

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      <div>
        <h2 className="text-2xl font-bold text-slate-900">
          Payments & Receipts
        </h2>
        <p className="text-sm text-slate-500">
          Record customer receipts, apply Credit Notes manually against open Sales Invoices, or track On Account advances and supplier payments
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

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
          <p className="text-xs font-medium uppercase text-slate-400">
            Receipts (Money In)
          </p>
          <p className="mt-2 text-2xl font-bold text-emerald-600">
            {formatMoney(totalReceipts)}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
          <p className="text-xs font-medium uppercase text-slate-400">
            Available Credit / Advance
          </p>
          <p className="mt-2 text-2xl font-bold text-sky-600">
            {formatMoney(totalOnAccountAdvance)}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
          <p className="text-xs font-medium uppercase text-slate-400">
            Payments (Money Out)
          </p>
          <p className="mt-2 text-2xl font-bold text-rose-600">
            {formatMoney(totalSupplierPayments)}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
          <p className="text-xs font-medium uppercase text-slate-400">
            Net Voucher Cashflow
          </p>
          <p className="mt-2 text-2xl font-bold text-slate-900">
            {formatMoney(netCashFlow)}
          </p>
        </div>
      </div>

      <div className="space-y-4">
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={() => openVoucherModal("receipt")}
            className="rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 transition cursor-pointer"
          >
            + Receive Customer Payment
          </button>

          <button
            type="button"
            onClick={() => openVoucherModal("payment")}
            className="rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 transition cursor-pointer"
          >
            + Pay Supplier
          </button>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs space-y-4">
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
            <h3 className="text-base font-semibold text-slate-900">
              All Vouchers ({filteredPayments.length})
            </h3>

            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search voucher, party, reference..."
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm focus:border-emerald-500 focus:outline-none"
              />

              <button
                type="button"
                onClick={() => setTypeFilter("all")}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                  typeFilter === "all"
                    ? "bg-slate-900 text-white"
                    : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                }`}
              >
                All
              </button>
              <button
                type="button"
                onClick={() => setTypeFilter("receipt")}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                  typeFilter === "receipt"
                    ? "bg-emerald-600 text-white"
                    : "bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                }`}
              >
                Receipts In
              </button>
              <button
                type="button"
                onClick={() => setTypeFilter("on_account")}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                  typeFilter === "on_account"
                    ? "bg-sky-600 text-white"
                    : "bg-sky-50 text-sky-700 hover:bg-sky-100"
                }`}
              >
                On Account
              </button>
              <button
                type="button"
                onClick={() => setTypeFilter("payment")}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                  typeFilter === "payment"
                    ? "bg-rose-600 text-white"
                    : "bg-rose-50 text-rose-700 hover:bg-rose-100"
                }`}
              >
                Payments Out
              </button>
            </div>
          </div>

          {loading ? (
            <p className="text-sm text-slate-500 py-10 text-center">
              Loading payments & receipts...
            </p>
          ) : filteredPayments.length === 0 ? (
            <p className="text-sm text-slate-500 py-10 text-center">
              No payment or receipt vouchers recorded yet.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs uppercase text-slate-400">
                    <th className="pb-3 font-medium">Voucher #</th>
                    <th className="pb-3 font-medium">Date</th>
                    <th className="pb-3 font-medium">Type</th>
                    <th className="pb-3 font-medium">Party</th>
                    <th className="pb-3 font-medium">Linked Reference</th>
                    <th className="pb-3 font-medium">Method</th>
                    <th className="pb-3 font-medium">Amount</th>
                    <th className="pb-3 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredPayments.map((v) => {
                    const isReceipt = v.payment_type === "receipt";
                    const isCreditVoucher = isCreditNoteVoucher(v);
                    const isAdvance = !isCreditVoucher && isOnAccountVoucher(v);

                    return (
                      <tr key={String(v.id)} className="hover:bg-slate-50">
                        <td className="py-3 font-semibold text-slate-800">
                          {v.voucher_no}
                        </td>
                        <td className="py-3 text-slate-600">{v.payment_date}</td>
                        <td className="py-3">
                          <span
                            className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                              isCreditVoucher
                                ? "bg-purple-50 text-purple-700"
                                : isAdvance
                                ? "bg-sky-50 text-sky-700"
                                : isReceipt
                                ? "bg-emerald-50 text-emerald-700"
                                : "bg-rose-50 text-rose-700"
                            }`}
                          >
                            {isCreditVoucher
                              ? "Credit Note Applied"
                              : isAdvance
                              ? "Advance (On Account)"
                              : isReceipt
                              ? "Receipt (In)"
                              : "Payment (Out)"}
                          </span>
                        </td>
                        <td className="py-3 font-medium text-slate-900">
                          {v.party_name}
                        </td>
                        <td className="py-3 text-slate-600">
                          {v.reference_invoice_no || "On Account"}
                        </td>
                        <td className="py-3 text-slate-600">{v.method}</td>
                        <td
                          className={`py-3 font-semibold ${
                            isCreditVoucher
                              ? "text-purple-700"
                              : isReceipt
                              ? "text-emerald-700"
                              : "text-rose-700"
                          }`}
                        >
                          {isReceipt ? "+" : "-"}
                          {formatMoney(v.amount)}
                        </td>
                        <td className="py-3 text-right">
                          <button
                            type="button"
                            disabled={isPending}
                            onClick={() => handleDeleteVoucher(v)}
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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-xl rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 mb-5">
              <h3 className="text-lg font-semibold text-slate-900">
                {paymentType === "receipt"
                  ? "Receive Customer Payment"
                  : "Record Supplier Payment"}
              </h3>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="text-sm font-medium text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form
              onSubmit={handleSaveVoucher}
              className="grid grid-cols-1 sm:grid-cols-2 gap-4"
            >
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Voucher # *
                </label>
                <input
                  required
                  value={voucherNo}
                  onChange={(e) => setVoucherNo(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Date *
                </label>
                <input
                  type="date"
                  required
                  value={paymentDate}
                  onChange={(e) => setPaymentDate(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  {paymentType === "receipt" ? "Customer" : "Supplier"}
                </label>
                <select
                  value={partyId}
                  onChange={(e) => handlePartyChange(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white focus:border-emerald-500 focus:outline-none"
                >
                  <option value="">
                    {paymentType === "receipt"
                      ? "Walk-in / Custom Customer"
                      : "Other / Custom Supplier"}
                  </option>
                  {(paymentType === "receipt" ? customers : suppliers).map(
                    (party) => (
                      <option key={party.id} value={party.id}>
                        {party.name}
                      </option>
                    )
                  )}
                </select>
                {paymentType === "receipt" &&
                  (activeCustomerCredit.creditNote > 0 ||
                    activeCustomerCredit.advance > 0) && (
                    <p className="mt-1.5 text-xs font-medium text-purple-700">
                      Remaining Credit Note Balance:{" "}
                      <strong>
                        {formatMoney(activeCustomerCredit.creditNote)}
                      </strong>
                      {activeCustomerCredit.advance > 0 && (
                        <span className="text-sky-700">
                          {" "}
                          • On-Account Advance:{" "}
                          <strong>
                            {formatMoney(activeCustomerCredit.advance)}
                          </strong>
                        </span>
                      )}
                    </p>
                  )}
              </div>

              {!partyId && (
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Party Name (Optional)
                  </label>
                  <input
                    value={manualPartyName}
                    onChange={(e) => setManualPartyName(e.target.value)}
                    placeholder={
                      paymentType === "receipt"
                        ? "e.g. Walk-in Customer"
                        : "e.g. Supplier Name"
                    }
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                  />
                </div>
              )}

              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Receive Payment From / Allocation
                </label>
                <select
                  value={allocationType}
                  onChange={(e) =>
                    handleAllocationTypeChange(e.target.value as AllocationType)
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white focus:border-emerald-500 focus:outline-none"
                >
                  {paymentType === "receipt" ? (
                    <>
                      <option value="invoice">Sales Invoice (Open / Due)</option>
                      <option value="credit_note">
                        Apply Credit Note to Invoice
                      </option>
                      <option value="purchase_order">
                        Purchase Order (PO Payment / Advance)
                      </option>
                      <option value="on_account">
                        On Account (Direct / Advance)
                      </option>
                    </>
                  ) : (
                    <>
                      <option value="invoice">
                        Purchase Bill (Open / Due)
                      </option>
                      <option value="on_account">
                        On Account (Direct / Advance)
                      </option>
                    </>
                  )}
                </select>
              </div>

              {(allocationType === "invoice" ||
                allocationType === "credit_note") && (
                <div className="sm:col-span-2 space-y-1.5">
                  <label className="block text-xs font-medium text-slate-600">
                    {paymentType === "receipt"
                      ? "Select Sales Invoice #"
                      : "Select Purchase Bill #"}
                  </label>
                  <select
                    value={referenceId}
                    onChange={(e) => handleReferenceChange(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white focus:border-emerald-500 focus:outline-none"
                  >
                    <option value="">No Specific Document (On Account)</option>
                    {paymentType === "receipt"
                      ? selectableOpenSales.map((s) => {
                          const due = Math.max(
                            0,
                            Number(s.total_amount) - Number(s.paid_amount)
                          );
                          return (
                            <option key={String(s.id)} value={String(s.id)}>
                              {s.invoice_no} — {s.customer_name} (Due:{" "}
                              {formatMoney(due)})
                            </option>
                          );
                        })
                      : filteredOpenPurchases.map((p) => {
                          const due = Math.max(
                            0,
                            Number(p.total_amount) - Number(p.paid_amount)
                          );
                          return (
                            <option key={p.id} value={p.id}>
                              {p.invoice_no} — {p.supplier_name} (Due:{" "}
                              {formatMoney(due)})
                            </option>
                          );
                        })}
                  </select>
                  {paymentType === "receipt" &&
                    partyId &&
                    customerMatchedOpenSales.length === 0 &&
                    openSales.length > 0 && (
                      <p className="text-[11px] text-amber-700">
                        No due invoices matched {chosenCustomer?.name}; showing
                        all open invoices so you can select one or switch
                        Customer.
                      </p>
                    )}
                </div>
              )}

              {paymentType === "receipt" &&
                allocationType === "purchase_order" && (
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      Select Purchase Order #
                    </label>
                    <select
                      value={referenceId}
                      onChange={(e) => handleReferenceChange(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white focus:border-emerald-500 focus:outline-none"
                    >
                      <option value="">Select Purchase Order #</option>
                      {filteredOrders.map((o) => (
                        <option key={String(o.id)} value={String(o.id)}>
                          {o.doc_no} — {o.customer_name} (Total:{" "}
                          {formatMoney(o.total_amount)})
                        </option>
                      ))}
                    </select>
                  </div>
                )}

              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label className="block text-xs font-medium text-slate-600">
                    Amount *
                  </label>
                  {paymentType === "receipt" &&
                    activeSelectedSale &&
                    activeCustomerCredit.creditNote > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          const due = Math.max(
                            0,
                            Number(activeSelectedSale.total_amount) -
                              Number(activeSelectedSale.paid_amount)
                          );
                          setAmount(
                            Math.min(
                              due,
                              activeCustomerCredit.creditNote
                            ).toFixed(2)
                          );
                        }}
                        className="text-[11px] font-semibold text-purple-700 hover:underline cursor-pointer"
                      >
                        Fill from Credit Note
                      </button>
                    )}
                </div>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder="0.00"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Payment Method
                </label>
                <select
                  value={method}
                  disabled={allocationType === "credit_note"}
                  onChange={(e) => setMethod(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white disabled:bg-slate-100 focus:border-emerald-500 focus:outline-none"
                >
                  <option value="Cash">Cash</option>
                  <option value="Bank Transfer">Bank Transfer</option>
                  <option value="Cheque">Cheque</option>
                  <option value="Card">Card</option>
                  <option value="Credit Note">Credit Note</option>
                </select>
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Notes
                </label>
                <input
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Credit note #, reference number, or note"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <div className="sm:col-span-2 flex justify-end gap-3 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isPending}
                  className="rounded-lg bg-emerald-600 px-5 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60 transition cursor-pointer"
                >
                  {isPending ? "Saving..." : "Save Voucher"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}