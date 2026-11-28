"use client";

import React, { useEffect, useState, useTransition } from "react";
import { useAppSettings } from "@/lib/useAppSettings";

interface PaymentVoucher {
  id: number;
  voucher_no: string;
  payment_type: "receipt" | "payment";
  party_type: "customer" | "supplier";
  party_id: number | null;
  party_name: string;
  reference_id: number | null;
  reference_invoice_no: string | null;
  payment_date: string;
  amount: number;
  method: string;
  notes: string | null;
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
}

interface OpenPurchaseOption {
  id: number;
  invoice_no: string;
  supplier_id: number;
  supplier_name: string;
  total_amount: number;
  paid_amount: number;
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

export default function PaymentsPage() {
  const { formatMoney } = useAppSettings();

  const [payments, setPayments] = useState<PaymentVoucher[]>([]);
  const [customers, setCustomers] = useState<PartyOption[]>([]);
  const [suppliers, setSuppliers] = useState<PartyOption[]>([]);
  const [openSales, setOpenSales] = useState<OpenSaleOption[]>([]);
  const [openPurchases, setOpenPurchases] = useState<OpenPurchaseOption[]>([]);

  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<"all" | "receipt" | "payment">("all");
  const [loading, setLoading] = useState(true);
  const [isPending, startTransition] = useTransition();
  const [message, setMessage] = useState<string | null>(null);

  // Modal & Form State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [paymentType, setPaymentType] = useState<"receipt" | "payment">("receipt");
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
      const res = await fetch("/api/payments", { cache: "no-store" });
      const data = await parseJsonSafe(res);
      if (res.ok) {
        setPayments(data.payments || []);
        setCustomers(data.customers || []);
        setSuppliers(data.suppliers || []);
        setOpenSales(data.openSales || []);
        setOpenPurchases(data.openPurchases || []);
      }
    } catch (err) {
      console.error("Failed to fetch payments:", err);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    setPaymentDate(new Date().toISOString().slice(0, 10));
    fetchData();
  }, []);

  function openVoucherModal(type: "receipt" | "payment") {
    setMessage(null);
    setPaymentType(type);
    const count = payments.filter((p) => p.payment_type === type).length + 1;
    setVoucherNo(
      type === "receipt"
        ? `RCP-${String(count).padStart(4, "0")}`
        : `PAY-${String(count).padStart(4, "0")}`
    );

    if (type === "receipt") {
      setPartyId(customers.length > 0 ? String(customers[0].id) : "");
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

  function handleReferenceChange(newRefId: string) {
    setReferenceId(newRefId);
    if (!newRefId) return;

    if (paymentType === "receipt") {
      const sale = openSales.find((s) => String(s.id) === newRefId);
      if (sale) {
        if (sale.customer_id) setPartyId(String(sale.customer_id));
        const due = Number(sale.total_amount) - Number(sale.paid_amount);
        setAmount(due.toFixed(2));
      }
    } else {
      const pur = openPurchases.find((p) => String(p.id) === newRefId);
      if (pur) {
        setPartyId(String(pur.supplier_id));
        const due = Number(pur.total_amount) - Number(pur.paid_amount);
        setAmount(due.toFixed(2));
      }
    }
  }

  async function handleSaveVoucher(e: React.FormEvent) {
    e.preventDefault();
    setMessage(null);

    startTransition(async () => {
      try {
        const res = await fetch("/api/payments", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            voucher_no: voucherNo.trim().toUpperCase(),
            payment_type: paymentType,
            party_id: partyId ? Number(partyId) : null,
            party_name: manualPartyName.trim(),
            reference_id: referenceId ? Number(referenceId) : null,
            payment_date: paymentDate,
            amount: parseFloat(amount) || 0,
            method,
            notes: notes.trim(),
          }),
        });

        const data = await parseJsonSafe(res);
        if (!res.ok) {
          setMessage(data.error || "Failed to save voucher.");
          return;
        }

        setIsModalOpen(false);
        setMessage(
          paymentType === "receipt"
            ? "Customer receipt recorded."
            : "Supplier payment recorded."
        );
        await fetchData();
      } catch (err) {
        console.error("Error saving voucher:", err);
        setMessage(
          err instanceof Error ? err.message : "Error while saving voucher."
        );
      }
    });
  }

  async function handleDeleteVoucher(id: number) {
    setMessage(null);
    startTransition(async () => {
      try {
        const res = await fetch(`/api/payments?id=${id}`, {
          method: "DELETE",
        });
        const data = await parseJsonSafe(res);
        if (!res.ok) {
          setMessage(data.error || "Failed to delete voucher.");
          return;
        }
        setMessage("Voucher deleted and invoice balance updated.");
        await fetchData();
      } catch (err) {
        console.error("Error deleting voucher:", err);
      }
    });
  }

  const totalReceipts = payments
    .filter((p) => p.payment_type === "receipt")
    .reduce((sum, p) => sum + (Number(p.amount) || 0), 0);

  const totalSupplierPayments = payments
    .filter((p) => p.payment_type === "payment")
    .reduce((sum, p) => sum + (Number(p.amount) || 0), 0);

  const netCashFlow = totalReceipts - totalSupplierPayments;

  const filteredPayments = payments.filter((p) => {
    if (typeFilter !== "all" && p.payment_type !== typeFilter) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      p.voucher_no.toLowerCase().includes(q) ||
      p.party_name.toLowerCase().includes(q) ||
      (p.reference_invoice_no || "").toLowerCase().includes(q) ||
      p.method.toLowerCase().includes(q)
    );
  });

  const filteredOpenSales = partyId
    ? openSales.filter(
        (s) => !s.customer_id || String(s.customer_id) === String(partyId)
      )
    : openSales;

  const filteredOpenPurchases = partyId
    ? openPurchases.filter((p) => String(p.supplier_id) === String(partyId))
    : openPurchases;

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      {/* Header */}
      <div>
        <h2 className="text-2xl font-bold text-slate-900">
          Payments & Receipts
        </h2>
        <p className="text-sm text-slate-500">
          Record customer collections and supplier payouts, and settle open invoices
        </p>
      </div>

      {/* Status Banner */}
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

      {/* Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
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

      {/* Action Buttons + Ledger Table */}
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
                placeholder="Search voucher, party, invoice..."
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
                    <th className="pb-3 font-medium">Linked Invoice</th>
                    <th className="pb-3 font-medium">Method</th>
                    <th className="pb-3 font-medium">Amount</th>
                    <th className="pb-3 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredPayments.map((v) => {
                    const isReceipt = v.payment_type === "receipt";
                    return (
                      <tr key={v.id} className="hover:bg-slate-50">
                        <td className="py-3 font-semibold text-slate-800">
                          {v.voucher_no}
                        </td>
                        <td className="py-3 text-slate-600">{v.payment_date}</td>
                        <td className="py-3">
                          <span
                            className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                              isReceipt
                                ? "bg-emerald-50 text-emerald-700"
                                : "bg-rose-50 text-rose-700"
                            }`}
                          >
                            {isReceipt ? "Receipt (In)" : "Payment (Out)"}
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
                            isReceipt ? "text-emerald-700" : "text-rose-700"
                          }`}
                        >
                          {isReceipt ? "+" : "-"}
                          {formatMoney(v.amount)}
                        </td>
                        <td className="py-3 text-right">
                          <button
                            type="button"
                            disabled={isPending}
                            onClick={() => handleDeleteVoucher(v.id)}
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

      {/* Create Receipt / Payment Modal */}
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
                  onChange={(e) => {
                    setPartyId(e.target.value);
                    setReferenceId("");
                  }}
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
                  {paymentType === "receipt"
                    ? "Apply to Open Sales Invoice (Optional)"
                    : "Apply to Open Purchase Bill (Optional)"}
                </label>
                <select
                  value={referenceId}
                  onChange={(e) => handleReferenceChange(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white focus:border-emerald-500 focus:outline-none"
                >
                  <option value="">On Account (No Specific Invoice)</option>
                  {paymentType === "receipt"
                    ? filteredOpenSales.map((s) => {
                        const due = Number(s.total_amount) - Number(s.paid_amount);
                        return (
                          <option key={s.id} value={s.id}>
                            {s.invoice_no} — {s.customer_name} (Due:{" "}
                            {formatMoney(due)})
                          </option>
                        );
                      })
                    : filteredOpenPurchases.map((p) => {
                        const due = Number(p.total_amount) - Number(p.paid_amount);
                        return (
                          <option key={p.id} value={p.id}>
                            {p.invoice_no} — {p.supplier_name} (Due:{" "}
                            {formatMoney(due)})
                          </option>
                        );
                      })}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Amount *
                </label>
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
                  onChange={(e) => setMethod(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white focus:border-emerald-500 focus:outline-none"
                >
                  <option value="Cash">Cash</option>
                  <option value="Bank Transfer">Bank Transfer</option>
                  <option value="Cheque">Cheque</option>
                  <option value="Card">Card</option>
                </select>
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Notes
                </label>
                <input
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Reference number, cheque #, or note"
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