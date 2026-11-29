"use client";

import React, { useEffect, useMemo, useState, useTransition } from "react";
import { useAppSettings } from "@/lib/useAppSettings";

interface Customer {
  id: number;
  name: string;
  phone: string | null;
  email: string | null;
  tax_number: string | null;
  license_number: string | null;
  address: string | null;
  opening_balance: number;
}

interface WorkflowDocItem {
  doc_type: string;
  doc_no: string;
  doc_date?: string;
  customer_id: number | null;
  customer_name: string;
  total_amount: number;
  paid_amount?: number;
  invoice_no?: string | null;
  status?: string;
}

interface ReceiptVoucherItem {
  payment_type?: string;
  allocation_type?: string;
  party_id?: number | null;
  party_name?: string;
  reference_invoice_no?: string | null;
  voucher_no?: string;
  payment_date?: string;
  amount?: number;
  method?: string;
  notes?: string | null;
}

interface CustomerAccountSummary {
  dueBalance: number;
  availableCredit: number;
  creditNotesTotal: number;
  returnsTotal: number;
  advancesTotal: number;
}

const WORKFLOW_DOCS_STORAGE_KEY = "sales_workflow_docs_v1";
const PAYMENT_VOUCHERS_STORAGE_KEY = "payment_vouchers_workflow_v1";

function normalizePartyName(name: string | null | undefined): string {
  return String(name || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

function isOnAccountReceipt(v: ReceiptVoucherItem): boolean {
  if (v.payment_type !== "receipt") return false;
  if (v.allocation_type === "on_account") return true;
  const ref = String(v.reference_invoice_no || "")
    .trim()
    .toLowerCase();
  return !ref || ref === "on account";
}

function isCreditNoteVoucher(v: ReceiptVoucherItem): boolean {
  if (v.payment_type !== "receipt") return false;
  if (v.allocation_type === "credit_note") return true;
  const methodText = String(v.method || "").toLowerCase();
  const notesText = String(v.notes || "").toLowerCase();
  return methodText.includes("credit note") || notesText.startsWith("credit note");
}

function readLocalWorkflowDocs(): WorkflowDocItem[] {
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

function readLocalVouchers(): ReceiptVoucherItem[] {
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

export default function CustomersPage() {
  const { formatMoney } = useAppSettings();

  const [customers, setCustomers] = useState<Customer[]>([]);
  const [workflowDocs, setWorkflowDocs] = useState<WorkflowDocItem[]>([]);
  const [vouchers, setVouchers] = useState<ReceiptVoucherItem[]>([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [isPending, startTransition] = useTransition();
  const [message, setMessage] = useState<string | null>(null);

  // Modal state
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [selectedAccountCustomer, setSelectedAccountCustomer] =
    useState<Customer | null>(null);

  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [taxNumber, setTaxNumber] = useState("");
  const [licenseNumber, setLicenseNumber] = useState("");
  const [address, setAddress] = useState("");
  const [openingBalance, setOpeningBalance] = useState("0");

  async function fetchCustomers() {
    setLoading(true);
    try {
      const localDocs = readLocalWorkflowDocs();
      const localVouchers = readLocalVouchers();
      setVouchers(localVouchers);

      const [custRes, salesRes] = await Promise.all([
        fetch("/api/customers", { cache: "no-store" }),
        fetch("/api/sales", { cache: "no-store" }).catch(() => null),
      ]);

      const mergedDocs = [...localDocs];
      if (salesRes && salesRes.ok) {
        const salesData = await salesRes.json();
        const apiSales: WorkflowDocItem[] = (salesData.sales || []).map(
          (s: any) => ({
            doc_type: "invoice",
            doc_no: String(s.invoice_no || "").trim().toUpperCase(),
            doc_date: s.sale_date,
            customer_id: s.customer_id ?? null,
            customer_name: s.customer_name || "Walk-in Customer",
            total_amount: Number(s.total_amount) || 0,
            paid_amount: Number(s.paid_amount) || 0,
            status: s.status || "Unpaid",
          })
        );
        const existingInvNos = new Set(
          mergedDocs
            .filter((d) => d.doc_type === "invoice")
            .map((d) => String(d.doc_no || "").trim().toUpperCase())
        );
        for (const inv of apiSales) {
          if (inv.doc_no && !existingInvNos.has(inv.doc_no)) {
            mergedDocs.push(inv);
          }
        }
      }
      setWorkflowDocs(mergedDocs);

      if (custRes.ok) {
        const data = await custRes.json();
        setCustomers(Array.isArray(data) ? data : data.customers || []);
      }
    } catch (err) {
      console.error("Failed to fetch customers:", err);
      setWorkflowDocs(readLocalWorkflowDocs());
      setVouchers(readLocalVouchers());
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    fetchCustomers();
  }, []);

  const accountSummaryByCustomerId = useMemo(() => {
    const map = new Map<number, CustomerAccountSummary>();

    const customerIdByNormName = new Map<string, number>();
    for (const c of customers) {
      const cid = Number(c.id);
      map.set(cid, {
        dueBalance: 0,
        availableCredit: 0,
        creditNotesTotal: 0,
        returnsTotal: 0,
        advancesTotal: 0,
      });
      const norm = normalizePartyName(c.name);
      if (norm) customerIdByNormName.set(norm, cid);
    }

    function resolveCustId(
      custId: number | null | undefined,
      custName: string | null | undefined
    ): number | null {
      const norm = normalizePartyName(custName);
      if (norm && customerIdByNormName.has(norm)) {
        return customerIdByNormName.get(norm)!;
      }
      if (custId && map.has(Number(custId))) {
        return Number(custId);
      }
      return null;
    }

    const cnIssuedByCustId = new Map<number, number>();
    const cnUsedByCustId = new Map<number, number>();
    const advanceByCustId = new Map<number, number>();

    for (const d of workflowDocs) {
      const cid = resolveCustId(d.customer_id, d.customer_name);
      if (cid === null) continue;
      const amt = Number(d.total_amount) || 0;
      if (d.doc_type === "credit_note") {
        map.get(cid)!.creditNotesTotal += amt;
        cnIssuedByCustId.set(cid, (cnIssuedByCustId.get(cid) || 0) + amt);
      } else if (d.doc_type === "sales_return") {
        map.get(cid)!.returnsTotal += amt;
      } else if (d.doc_type === "invoice") {
        const due = Math.max(0, amt - (Number(d.paid_amount) || 0));
        map.get(cid)!.dueBalance += due;
      }
    }

    for (const v of vouchers) {
      if (v.payment_type !== "receipt") continue;
      const cid = resolveCustId(v.party_id, v.party_name);
      if (cid === null) continue;
      const amt = Number(v.amount) || 0;
      if (amt <= 0) continue;

      if (isCreditNoteVoucher(v)) {
        cnUsedByCustId.set(cid, (cnUsedByCustId.get(cid) || 0) + amt);
      } else if (isOnAccountReceipt(v)) {
        map.get(cid)!.advancesTotal += amt;
        advanceByCustId.set(cid, (advanceByCustId.get(cid) || 0) + amt);
      }
    }

    for (const [cid, entry] of map.entries()) {
      const issued = cnIssuedByCustId.get(cid) || 0;
      const used = cnUsedByCustId.get(cid) || 0;
      const remainingCn = Math.max(0, issued - used);
      const adv = advanceByCustId.get(cid) || 0;
      entry.availableCredit = remainingCn + adv;
    }

    return map;
  }, [customers, workflowDocs, vouchers]);

  function openCreateModal() {
    setEditingCustomer(null);
    setName("");
    setPhone("");
    setEmail("");
    setTaxNumber("");
    setLicenseNumber("");
    setAddress("");
    setOpeningBalance("0");
    setIsModalOpen(true);
  }

  function openEditModal(customer: Customer) {
    setEditingCustomer(customer);
    setName(customer.name);
    setPhone(customer.phone || "");
    setEmail(customer.email || "");
    setTaxNumber(customer.tax_number || "");
    setLicenseNumber(customer.license_number || "");
    setAddress(customer.address || "");
    setOpeningBalance(String(customer.opening_balance ?? 0));
    setIsModalOpen(true);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setMessage(null);

    startTransition(async () => {
      try {
        const payload = {
          ...(editingCustomer ? { id: editingCustomer.id } : {}),
          name: name.trim(),
          phone: phone.trim(),
          email: email.trim(),
          tax_number: taxNumber.trim(),
          license_number: licenseNumber.trim(),
          address: address.trim(),
          opening_balance: parseFloat(openingBalance) || 0,
        };

        const res = await fetch("/api/customers", {
          method: editingCustomer ? "PUT" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });

        const data = await res.json();
        if (!res.ok) {
          setMessage(data.error || "Failed to save customer.");
          return;
        }

        setIsModalOpen(false);
        setMessage(
          editingCustomer
            ? `Customer "${payload.name}" updated.`
            : `Customer "${payload.name}" added.`
        );
        await fetchCustomers();
      } catch (err) {
        console.error("Failed to save customer:", err);
        setMessage("Failed to save customer.");
      }
    });
  }

  async function handleDelete(customer: Customer) {
    setMessage(null);
    startTransition(async () => {
      try {
        const res = await fetch(`/api/customers?id=${customer.id}`, {
          method: "DELETE",
        });
        const data = await res.json();
        if (!res.ok) {
          setMessage(data.error || "Failed to delete customer.");
          return;
        }
        setMessage(`Customer "${customer.name}" deleted.`);
        await fetchCustomers();
      } catch (err) {
        console.error("Failed to delete customer:", err);
        setMessage("Failed to delete customer.");
      }
    });
  }

  const totalOpeningBalance = customers.reduce(
    (sum, c) => sum + (Number(c.opening_balance) || 0),
    0
  );

  const totalAvailableCustomerCredit = useMemo(() => {
    let sum = 0;
    for (const summary of accountSummaryByCustomerId.values()) {
      sum += summary.availableCredit;
    }
    return sum;
  }, [accountSummaryByCustomerId]);

  const filteredCustomers = customers.filter((c) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      c.name.toLowerCase().includes(q) ||
      (c.phone || "").toLowerCase().includes(q) ||
      (c.email || "").toLowerCase().includes(q) ||
      (c.tax_number || "").toLowerCase().includes(q) ||
      (c.license_number || "").toLowerCase().includes(q) ||
      (c.address || "").toLowerCase().includes(q)
    );
  });

  const selectedSummary = selectedAccountCustomer
    ? accountSummaryByCustomerId.get(Number(selectedAccountCustomer.id)) || {
        dueBalance: 0,
        availableCredit: 0,
        creditNotesTotal: 0,
        returnsTotal: 0,
        advancesTotal: 0,
      }
    : null;

  const selectedCustomerDocs = selectedAccountCustomer
    ? workflowDocs.filter(
        (d) =>
          Number(d.customer_id) === Number(selectedAccountCustomer.id) ||
          normalizePartyName(d.customer_name) ===
            normalizePartyName(selectedAccountCustomer.name)
      )
    : [];

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      <div>
        <h2 className="text-2xl font-bold text-slate-900">Customers</h2>
        <p className="text-sm text-slate-500">
          Manage buyer contacts, tax & license details, addresses, opening receivable balances, and available customer credits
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
            Active Customers
          </p>
          <p className="mt-2 text-2xl font-bold text-slate-900">
            {customers.length}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
          <p className="text-xs font-medium uppercase text-slate-400">
            Total Opening Balance
          </p>
          <p className="mt-2 text-2xl font-bold text-slate-900">
            {formatMoney(totalOpeningBalance)}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
          <p className="text-xs font-medium uppercase text-slate-400">
            Available Customer Credit / Advance
          </p>
          <p className="mt-2 text-2xl font-bold text-sky-600">
            {formatMoney(totalAvailableCustomerCredit)}
          </p>
        </div>
      </div>

      <div className="space-y-4">
        <div>
          <button
            type="button"
            onClick={openCreateModal}
            className="rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 transition cursor-pointer"
          >
            Create New Customer
          </button>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <h3 className="text-base font-semibold text-slate-900">
              All Customers ({filteredCustomers.length})
            </h3>

            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, phone, tax #, license #..."
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm focus:border-emerald-500 focus:outline-none"
            />
          </div>

          {loading ? (
            <p className="text-sm text-slate-500 py-10 text-center">
              Loading customers...
            </p>
          ) : filteredCustomers.length === 0 ? (
            <p className="text-sm text-slate-500 py-10 text-center">
              No customers found. Click “Create New Customer” above to add one.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs uppercase text-slate-400">
                    <th className="pb-3 font-medium">Customer Name</th>
                    <th className="pb-3 font-medium">Phone</th>
                    <th className="pb-3 font-medium">Tax Number</th>
                    <th className="pb-3 font-medium">License Number</th>
                    <th className="pb-3 font-medium">Address</th>
                    <th className="pb-3 font-medium">Opening Balance</th>
                    <th className="pb-3 font-medium">Credit / Advance</th>
                    <th className="pb-3 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredCustomers.map((c) => {
                    const summary = accountSummaryByCustomerId.get(
                      Number(c.id)
                    ) || {
                      dueBalance: 0,
                      availableCredit: 0,
                      creditNotesTotal: 0,
                      returnsTotal: 0,
                      advancesTotal: 0,
                    };

                    return (
                      <tr key={c.id} className="hover:bg-slate-50">
                        <td className="py-3">
                          <div className="font-medium text-slate-900">
                            {c.name}
                          </div>
                          {c.email && (
                            <div className="text-xs text-slate-500">
                              {c.email}
                            </div>
                          )}
                          {(summary.creditNotesTotal > 0 ||
                            summary.returnsTotal > 0) && (
                            <div className="text-[11px] font-medium text-purple-700 mt-0.5">
                              CN: {formatMoney(summary.creditNotesTotal)} • SR:{" "}
                              {formatMoney(summary.returnsTotal)}
                            </div>
                          )}
                        </td>
                        <td className="py-3 text-slate-600">
                          {c.phone || "—"}
                        </td>
                        <td className="py-3 text-slate-600">
                          {c.tax_number || "—"}
                        </td>
                        <td className="py-3 text-slate-600">
                          {c.license_number || "—"}
                        </td>
                        <td className="py-3 text-slate-600">
                          {c.address || "—"}
                        </td>
                        <td className="py-3 font-semibold text-slate-900">
                          {formatMoney(c.opening_balance)}
                        </td>
                        <td className="py-3">
                          <span
                            className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                              summary.availableCredit > 0
                                ? "bg-sky-50 text-sky-700"
                                : "bg-slate-100 text-slate-600"
                            }`}
                          >
                            {formatMoney(summary.availableCredit)}
                          </span>
                        </td>
                        <td className="py-3 text-right space-x-3 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => setSelectedAccountCustomer(c)}
                            className="text-xs font-medium text-emerald-700 hover:underline cursor-pointer"
                          >
                            Account
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditModal(c)}
                            className="text-xs font-medium text-blue-600 hover:underline cursor-pointer"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            disabled={isPending}
                            onClick={() => handleDelete(c)}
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

      {/* Customer Account Summary Modal */}
      {selectedAccountCustomer && selectedSummary && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-2xl rounded-xl border border-slate-200 bg-white p-6 shadow-xl space-y-5">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-lg font-semibold text-slate-900">
                  {selectedAccountCustomer.name} — Customer Account
                </h3>
                <p className="text-xs text-slate-500">
                  Opening balance, open dues, sales returns, and credit notes
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedAccountCustomer(null)}
                className="text-sm font-medium text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <p className="text-[11px] uppercase text-slate-400">
                  Opening Balance
                </p>
                <p className="mt-1 text-base font-bold text-slate-900">
                  {formatMoney(selectedAccountCustomer.opening_balance)}
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <p className="text-[11px] uppercase text-slate-400">
                  Open Invoice Due
                </p>
                <p className="mt-1 text-base font-bold text-rose-600">
                  {formatMoney(selectedSummary.dueBalance)}
                </p>
              </div>
              <div className="rounded-lg border border-sky-200 bg-sky-50/60 p-3">
                <p className="text-[11px] uppercase text-sky-600">
                  Available Credit
                </p>
                <p className="mt-1 text-base font-bold text-sky-700">
                  {formatMoney(selectedSummary.availableCredit)}
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <p className="text-[11px] uppercase text-slate-400">
                  Credit Notes / Returns
                </p>
                <p className="mt-1 text-sm font-bold text-slate-800">
                  CN: {formatMoney(selectedSummary.creditNotesTotal)} • SR:{" "}
                  {formatMoney(selectedSummary.returnsTotal)}
                </p>
              </div>
            </div>

            <div className="max-h-60 overflow-y-auto border border-slate-200 rounded-lg divide-y divide-slate-100">
              {selectedCustomerDocs.length === 0 ? (
                <p className="p-4 text-xs text-slate-500 text-center">
                  No sales documents recorded for this customer yet.
                </p>
              ) : (
                selectedCustomerDocs.map((doc) => (
                  <div
                    key={String(doc.doc_no)}
                    className="px-4 py-2.5 flex items-center justify-between text-xs"
                  >
                    <div>
                      <span className="font-semibold text-slate-800">
                        {doc.doc_no}
                      </span>{" "}
                      <span className="text-slate-500">
                        ({doc.doc_type.replace("_", " ")} •{" "}
                        {doc.doc_date || ""})
                      </span>
                    </div>
                    <div className="font-semibold text-slate-900">
                      {formatMoney(doc.total_amount)}
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setSelectedAccountCustomer(null)}
                className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Create / Edit Customer Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-xl rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 mb-5">
              <h3 className="text-lg font-semibold text-slate-900">
                {editingCustomer ? "Edit Customer" : "Create New Customer"}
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
              onSubmit={handleSubmit}
              className="grid grid-cols-1 sm:grid-cols-2 gap-4"
            >
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Customer Name *
                </label>
                <input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Al Noor Trading LLC"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Phone
                </label>
                <input
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="e.g. +971 50 123 4567"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Email
                </label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="buyer@company.com"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Tax Number (TRN)
                </label>
                <input
                  value={taxNumber}
                  onChange={(e) => setTaxNumber(e.target.value)}
                  placeholder="15-digit TRN"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Trade License Number
                </label>
                <input
                  value={licenseNumber}
                  onChange={(e) => setLicenseNumber(e.target.value)}
                  placeholder="Trade license #"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Opening Balance
                </label>
                <input
                  type="number"
                  step="0.01"
                  value={openingBalance}
                  onChange={(e) => setOpeningBalance(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Address
                </label>
                <input
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="City, Emirate, Area"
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
                  {isPending
                    ? "Saving..."
                    : editingCustomer
                    ? "Update Customer"
                    : "Save Customer"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}