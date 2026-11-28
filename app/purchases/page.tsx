"use client";

import React, { useEffect, useState, useTransition } from "react";
import { useAppSettings } from "@/lib/useAppSettings";

interface Purchase {
  id: number;
  invoice_no: string;
  supplier_id: number;
  supplier_name: string;
  purchase_date: string;
  total_amount: number;
  paid_amount: number;
  status: string;
  notes: string | null;
  item_count: number;
}

interface SupplierOption {
  id: number;
  name: string;
}

interface ProductOption {
  id: number;
  sku: string;
  name: string;
  unit: string;
  cost_price: number;
  stock_qty: number;
}

interface LineItemForm {
  product_id: string;
  qty: string;
  unit_cost: string;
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

export default function PurchasesPage() {
  const { settings, formatMoney } = useAppSettings();

  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierOption[]>([]);
  const [products, setProducts] = useState<ProductOption[]>([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [isPending, startTransition] = useTransition();
  const [message, setMessage] = useState<string | null>(null);

  // Modal & Form State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [invoiceNo, setInvoiceNo] = useState("");
  const [supplierId, setSupplierId] = useState("");
  const [purchaseDate, setPurchaseDate] = useState("");
  const [paidAmount, setPaidAmount] = useState("0");
  const [notes, setNotes] = useState("");
  const [items, setItems] = useState<LineItemForm[]>([
    { product_id: "", qty: "1", unit_cost: "0" },
  ]);

  async function fetchData() {
    setLoading(true);
    try {
      const res = await fetch("/api/purchases", { cache: "no-store" });
      const data = await parseJsonSafe(res);
      if (res.ok) {
        setPurchases(data.purchases || []);
        setSuppliers(data.suppliers || []);
        setProducts(data.products || []);
      }
    } catch (err) {
      console.error("Failed to fetch purchases:", err);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    fetchData();
  }, []);

  function openCreateModal() {
    setMessage(null);
    const nextNum = purchases.length + 1;
    const prefix = settings.purchase_prefix || "PUR-";
    setInvoiceNo(`${prefix}${String(nextNum).padStart(4, "0")}`);
    setSupplierId(suppliers.length > 0 ? String(suppliers[0].id) : "");
    setPurchaseDate(new Date().toISOString().slice(0, 10));
    setPaidAmount("0");
    setNotes("");

    const defaultProd = products[0];
    setItems([
      {
        product_id: defaultProd ? String(defaultProd.id) : "",
        qty: "1",
        unit_cost: defaultProd ? String(defaultProd.cost_price || 0) : "0",
      },
    ]);
    setIsModalOpen(true);
  }

  function handleProductChange(index: number, newProductId: string) {
    const selected = products.find((p) => String(p.id) === newProductId);
    setItems((prev) =>
      prev.map((row, i) =>
        i === index
          ? {
              ...row,
              product_id: newProductId,
              unit_cost: selected
                ? String(selected.cost_price || 0)
                : row.unit_cost,
            }
          : row
      )
    );
  }

  function updateItemField(
    index: number,
    field: "qty" | "unit_cost",
    value: string
  ) {
    setItems((prev) =>
      prev.map((row, i) => (i === index ? { ...row, [field]: value } : row))
    );
  }

  function addItemRow() {
    const defaultProd = products[0];
    setItems((prev) => [
      ...prev,
      {
        product_id: defaultProd ? String(defaultProd.id) : "",
        qty: "1",
        unit_cost: defaultProd ? String(defaultProd.cost_price || 0) : "0",
      },
    ]);
  }

  function removeItemRow(index: number) {
    if (items.length <= 1) return;
    setItems((prev) => prev.filter((_, i) => i !== index));
  }

  const draftTotal = items.reduce((sum, row) => {
    const qty = parseInt(row.qty, 10) || 0;
    const cost = parseFloat(row.unit_cost) || 0;
    return sum + qty * cost;
  }, 0);

  async function handleSavePurchase(e: React.FormEvent) {
    e.preventDefault();
    setMessage(null);

    startTransition(async () => {
      try {
        const res = await fetch("/api/purchases", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            invoice_no: invoiceNo.trim().toUpperCase(),
            supplier_id: Number(supplierId),
            purchase_date: purchaseDate,
            paid_amount: parseFloat(paidAmount) || 0,
            notes: notes.trim(),
            items: items.map((row) => ({
              product_id: Number(row.product_id),
              qty: parseInt(row.qty, 10) || 0,
              unit_cost: parseFloat(row.unit_cost) || 0,
            })),
          }),
        });

        const data = await parseJsonSafe(res);
        if (!res.ok) {
          setMessage(data.error || "Failed to save purchase.");
          return;
        }

        setIsModalOpen(false);
        setMessage("Purchase recorded and stock quantities updated.");
        await fetchData();
      } catch (err) {
        console.error("Error saving purchase:", err);
        setMessage(
          err instanceof Error ? err.message : "Error while saving purchase."
        );
      }
    });
  }

  async function handleDeletePurchase(id: number) {
    setMessage(null);
    startTransition(async () => {
      try {
        const res = await fetch(`/api/purchases?id=${id}`, {
          method: "DELETE",
        });
        const data = await parseJsonSafe(res);
        if (!res.ok) {
          setMessage(data.error || "Failed to delete purchase.");
          return;
        }
        setMessage("Purchase deleted and stock quantities reversed.");
        await fetchData();
      } catch (err) {
        console.error("Error deleting purchase:", err);
      }
    });
  }

  const totalPurchasesAmount = purchases.reduce(
    (sum, p) => sum + (Number(p.total_amount) || 0),
    0
  );
  const totalPaidAmount = purchases.reduce(
    (sum, p) => sum + (Number(p.paid_amount) || 0),
    0
  );
  const totalDueAmount = totalPurchasesAmount - totalPaidAmount;

  const filteredPurchases = purchases.filter((p) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      p.invoice_no.toLowerCase().includes(q) ||
      p.supplier_name.toLowerCase().includes(q) ||
      p.status.toLowerCase().includes(q)
    );
  });

  const paidNowNum = parseFloat(paidAmount) || 0;
  const balanceDueNum = Math.max(0, draftTotal - paidNowNum);

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      {/* Header */}
      <div>
        <h2 className="text-2xl font-bold text-slate-900">
          Purchases (Stock In)
        </h2>
        <p className="text-sm text-slate-500">
          Record supplier purchase bills to increase inventory stock and update item costs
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
            Total Purchases
          </p>
          <p className="mt-2 text-2xl font-bold text-slate-900">
            {formatMoney(totalPurchasesAmount)}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
          <p className="text-xs font-medium uppercase text-slate-400">
            Amount Paid
          </p>
          <p className="mt-2 text-2xl font-bold text-emerald-600">
            {formatMoney(totalPaidAmount)}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
          <p className="text-xs font-medium uppercase text-slate-400">
            Payable Balance
          </p>
          <p className="mt-2 text-2xl font-bold text-rose-600">
            {formatMoney(totalDueAmount)}
          </p>
        </div>
      </div>

      {/* Create Purchase Button + All Purchases Table */}
      <div className="space-y-4">
        <div>
          <button
            type="button"
            onClick={openCreateModal}
            disabled={suppliers.length === 0 || products.length === 0}
            className="rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 transition cursor-pointer"
          >
            Record New Purchase
          </button>
          {(suppliers.length === 0 || products.length === 0) && !loading && (
            <p className="mt-1.5 text-xs text-amber-700">
              Add at least one Supplier and one Product before recording a purchase.
            </p>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <h3 className="text-base font-semibold text-slate-900">
              All Purchases ({filteredPurchases.length})
            </h3>

            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search invoice, supplier, status..."
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm focus:border-emerald-500 focus:outline-none"
            />
          </div>

          {loading ? (
            <p className="text-sm text-slate-500 py-10 text-center">
              Loading purchases...
            </p>
          ) : filteredPurchases.length === 0 ? (
            <p className="text-sm text-slate-500 py-10 text-center">
              No purchase records yet. Click “Record New Purchase” above to add stock in.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs uppercase text-slate-400">
                    <th className="pb-3 font-medium">Invoice #</th>
                    <th className="pb-3 font-medium">Date</th>
                    <th className="pb-3 font-medium">Supplier</th>
                    <th className="pb-3 font-medium">Items</th>
                    <th className="pb-3 font-medium">Total</th>
                    <th className="pb-3 font-medium">Paid</th>
                    <th className="pb-3 font-medium">Balance</th>
                    <th className="pb-3 font-medium">Status</th>
                    <th className="pb-3 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredPurchases.map((p) => {
                    const balance = Number(p.total_amount) - Number(p.paid_amount);
                    return (
                      <tr key={p.id} className="hover:bg-slate-50">
                        <td className="py-3 font-semibold text-slate-800">
                          {p.invoice_no}
                        </td>
                        <td className="py-3 text-slate-600">{p.purchase_date}</td>
                        <td className="py-3 font-medium text-slate-900">
                          {p.supplier_name}
                        </td>
                        <td className="py-3 text-slate-600">{p.item_count}</td>
                        <td className="py-3 font-semibold text-slate-900">
                          {formatMoney(p.total_amount)}
                        </td>
                        <td className="py-3 text-emerald-700">
                          {formatMoney(p.paid_amount)}
                        </td>
                        <td className="py-3 font-medium text-rose-600">
                          {formatMoney(balance)}
                        </td>
                        <td className="py-3">
                          <span
                            className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                              p.status === "Paid"
                                ? "bg-emerald-50 text-emerald-700"
                                : p.status === "Partial"
                                ? "bg-amber-50 text-amber-700"
                                : "bg-rose-50 text-rose-700"
                            }`}
                          >
                            {p.status}
                          </span>
                        </td>
                        <td className="py-3 text-right">
                          <button
                            type="button"
                            disabled={isPending}
                            onClick={() => handleDeletePurchase(p.id)}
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

      {/* Record New Purchase Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 overflow-y-auto">
          <div className="w-full max-w-3xl rounded-xl border border-slate-200 bg-white p-6 shadow-xl my-8">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 mb-5">
              <h3 className="text-lg font-semibold text-slate-900">
                Record New Purchase (Stock In)
              </h3>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="text-sm font-medium text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSavePurchase} className="space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Purchase Invoice # *
                  </label>
                  <input
                    required
                    value={invoiceNo}
                    onChange={(e) => setInvoiceNo(e.target.value)}
                    placeholder={`${settings.purchase_prefix || "PUR-"}0001`}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Supplier *
                  </label>
                  <select
                    required
                    value={supplierId}
                    onChange={(e) => setSupplierId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white focus:border-emerald-500 focus:outline-none"
                  >
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Purchase Date *
                  </label>
                  <input
                    type="date"
                    required
                    value={purchaseDate}
                    onChange={(e) => setPurchaseDate(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                  />
                </div>
              </div>

              {/* Line Items */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold uppercase text-slate-500">
                    Purchased Items (Quantity × Unit Cost)
                  </label>
                  <button
                    type="button"
                    onClick={addItemRow}
                    className="text-xs font-semibold text-emerald-700 hover:underline cursor-pointer"
                  >
                    + Add Item Row
                  </button>
                </div>

                {/* Column Headers for Desktop */}
                <div className="hidden sm:grid grid-cols-12 gap-2 px-2.5 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                  <div className="col-span-5">Product</div>
                  <div className="col-span-2">Quantity</div>
                  <div className="col-span-2">Unit Cost</div>
                  <div className="col-span-2 text-right">Line Total</div>
                  <div className="col-span-1" />
                </div>

                <div className="space-y-2">
                  {items.map((row, idx) => {
                    const lineTotal =
                      (parseInt(row.qty, 10) || 0) *
                      (parseFloat(row.unit_cost) || 0);

                    return (
                      <div
                        key={idx}
                        className="grid grid-cols-12 gap-2 items-center rounded-lg border border-slate-200 p-2.5 bg-slate-50/60"
                      >
                        <div className="col-span-12 sm:col-span-5">
                          <label className="block sm:hidden text-[11px] font-medium text-slate-500 mb-1">
                            Product
                          </label>
                          <select
                            required
                            value={row.product_id}
                            onChange={(e) =>
                              handleProductChange(idx, e.target.value)
                            }
                            className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm bg-white focus:border-emerald-500 focus:outline-none"
                          >
                            {products.map((prod) => (
                              <option key={prod.id} value={prod.id}>
                                {prod.sku} — {prod.name}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="col-span-4 sm:col-span-2">
                          <label className="block sm:hidden text-[11px] font-medium text-slate-500 mb-1">
                            Quantity
                          </label>
                          <input
                            type="number"
                            min="1"
                            required
                            aria-label="Quantity"
                            value={row.qty}
                            onChange={(e) =>
                              updateItemField(idx, "qty", e.target.value)
                            }
                            placeholder="Qty"
                            className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm bg-white focus:border-emerald-500 focus:outline-none"
                          />
                        </div>

                        <div className="col-span-4 sm:col-span-2">
                          <label className="block sm:hidden text-[11px] font-medium text-slate-500 mb-1">
                            Unit Cost
                          </label>
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            required
                            aria-label="Unit Cost"
                            value={row.unit_cost}
                            onChange={(e) =>
                              updateItemField(idx, "unit_cost", e.target.value)
                            }
                            placeholder="Unit Cost"
                            className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm bg-white focus:border-emerald-500 focus:outline-none"
                          />
                        </div>

                        <div className="col-span-3 sm:col-span-2 text-right text-sm font-semibold text-slate-800">
                          {formatMoney(lineTotal)}
                        </div>

                        <div className="col-span-1 text-right">
                          {items.length > 1 && (
                            <button
                              type="button"
                              onClick={() => removeItemRow(idx)}
                              className="text-xs font-semibold text-rose-600 hover:underline cursor-pointer"
                            >
                              ✕
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Payment & Notes */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 border-t border-slate-100">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Paid Now
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={paidAmount}
                    onChange={(e) => setPaidAmount(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Notes
                  </label>
                  <input
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Optional supplier bill note"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                  />
                </div>

                <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 flex flex-col justify-center space-y-1">
                  <div className="flex justify-between text-xs text-slate-500">
                    <span>Grand Total:</span>
                    <span className="font-bold text-slate-900 text-sm">
                      {formatMoney(draftTotal)}
                    </span>
                  </div>
                  <div className="flex justify-between text-xs text-slate-500">
                    <span>Paid Now:</span>
                    <span className="font-semibold text-emerald-700">
                      -{formatMoney(paidNowNum)}
                    </span>
                  </div>
                  <div className="flex justify-between text-xs text-slate-500 pt-1 border-t border-slate-200">
                    <span>Balance Due:</span>
                    <span className="font-semibold text-rose-600">
                      {formatMoney(balanceDueNum)}
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex justify-end gap-3 pt-3 border-t border-slate-100">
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
                  {isPending ? "Saving..." : "Save Purchase & Add Stock"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}