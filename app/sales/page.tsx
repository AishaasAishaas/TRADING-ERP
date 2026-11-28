"use client";

import React, { useEffect, useRef, useState, useTransition } from "react";
import { useAppSettings } from "@/lib/useAppSettings";

interface Sale {
  id: number;
  invoice_no: string;
  customer_id: number | null;
  customer_name: string;
  sale_date: string;
  total_amount: number;
  paid_amount: number;
  status: string;
  notes: string | null;
  item_count: number;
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

interface SaleLineItemForm {
  product_id: string;
  qty: string;
  unit_price: string;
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
    selectedProduct !== null && query.trim() === formatProductLabel(selectedProduct);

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
      {/* Product Image Thumbnail */}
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

      {/* Searchable Input */}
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

        {/* Hidden native required helper if nothing is selected */}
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
                          <span className="text-emerald-700 mr-1.5">{prod.sku}</span>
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

  const [sales, setSales] = useState<Sale[]>([]);
  const [customers, setCustomers] = useState<CustomerOption[]>([]);
  const [products, setProducts] = useState<ProductOption[]>([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [isPending, startTransition] = useTransition();
  const [message, setMessage] = useState<string | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);

  // Modal & Form State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [invoiceNo, setInvoiceNo] = useState("");
  const [customerId, setCustomerId] = useState("");
  const [walkInName, setWalkInName] = useState("");
  const [saleDate, setSaleDate] = useState("");
  const [paidAmount, setPaidAmount] = useState("0");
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

  function isRowOverStock(row: SaleLineItemForm) {
    const prod = products.find((p) => String(p.id) === row.product_id);
    if (!prod) return { overStock: false, prod: null, qty: 0 };
    const qty = parseInt(row.qty, 10) || 0;
    return {
      overStock: qty > Number(prod.stock_qty),
      prod,
      qty,
    };
  }

  async function fetchData() {
    setLoading(true);
    try {
      const res = await fetch("/api/sales", { cache: "no-store" });
      const data = await parseJsonSafe(res);
      if (res.ok) {
        setSales(data.sales || []);
        setCustomers(data.customers || []);
        setProducts(data.products || []);
      }
    } catch (err) {
      console.error("Failed to fetch sales:", err);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    setSaleDate(new Date().toISOString().slice(0, 10));
    fetchData();
  }, []);

  function openCreateModal() {
    setMessage(null);
    setModalError(null);
    const nextNum = sales.length + 1;
    const prefix = settings.invoice_prefix || "INV-";
    setInvoiceNo(`${prefix}${String(nextNum).padStart(4, "0")}`);
    setCustomerId(customers.length > 0 ? String(customers[0].id) : "");
    setWalkInName("");
    setSaleDate(new Date().toISOString().slice(0, 10));
    setPaidAmount("0");
    setNotes("");

    setItems([{ product_id: "", qty: "1", unit_price: "0" }]);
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

  const parsedPaidNow = parseFloat(paidAmount) || 0;
  const draftBalanceDue = Math.max(0, draftTotal - parsedPaidNow);

  async function handleSaveSale(e: React.FormEvent) {
    e.preventDefault();
    setMessage(null);
    setModalError(null);

    for (let i = 0; i < items.length; i += 1) {
      const { overStock, prod, qty } = isRowOverStock(items[i]);
      if (overStock && prod) {
        setModalError(
          `Row #${i + 1}: Quantity (${qty}) exceeds available stock for ${prod.sku} (${prod.stock_qty} ${prod.unit}).`
        );
        return;
      }
    }

    startTransition(async () => {
      try {
        const res = await fetch("/api/sales", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            invoice_no: invoiceNo.trim().toUpperCase(),
            customer_id: customerId ? Number(customerId) : null,
            customer_name: walkInName.trim(),
            sale_date: saleDate,
            paid_amount: parsedPaidNow,
            notes: notes.trim(),
            items: items.map((row) => ({
              product_id: Number(row.product_id),
              qty: parseInt(row.qty, 10) || 0,
              unit_price: parseFloat(row.unit_price) || 0,
            })),
          }),
        });

        const data = await parseJsonSafe(res);
        if (!res.ok) {
          setModalError(data.error || "Failed to save sales invoice.");
          return;
        }

        setIsModalOpen(false);
        setMessage("Sales invoice created and stock deducted.");
        await fetchData();
      } catch (err) {
        console.error("Error saving sale:", err);
        setModalError(
          err instanceof Error ? err.message : "Error while saving sales invoice."
        );
      }
    });
  }

  async function handleDeleteSale(id: number) {
    setMessage(null);
    startTransition(async () => {
      try {
        const res = await fetch(`/api/sales?id=${id}`, {
          method: "DELETE",
        });
        const data = await parseJsonSafe(res);
        if (!res.ok) {
          setMessage(data.error || "Failed to delete sales invoice.");
          return;
        }
        setMessage("Sales invoice deleted and stock restored.");
        await fetchData();
      } catch (err) {
        console.error("Error deleting sale:", err);
      }
    });
  }

  const totalSalesAmount = sales.reduce(
    (sum, s) => sum + (Number(s.total_amount) || 0),
    0
  );
  const totalReceivedAmount = sales.reduce(
    (sum, s) => sum + (Number(s.paid_amount) || 0),
    0
  );
  const totalReceivableAmount = totalSalesAmount - totalReceivedAmount;

  const filteredSales = sales.filter((s) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      s.invoice_no.toLowerCase().includes(q) ||
      s.customer_name.toLowerCase().includes(q) ||
      s.status.toLowerCase().includes(q)
    );
  });

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      {/* Header */}
      <div>
        <h2 className="text-2xl font-bold text-slate-900">Sales & Invoices</h2>
        <p className="text-sm text-slate-500">
          Create customer sales invoices, track receivables, and deduct sold stock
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

      {/* Create Sales Invoice Button + All Invoices Table */}
      <div className="space-y-4">
        <div>
          <button
            type="button"
            onClick={openCreateModal}
            disabled={products.length === 0}
            className="rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 transition cursor-pointer"
          >
            Create Sales Invoice
          </button>
          {products.length === 0 && !loading && (
            <p className="mt-1.5 text-xs text-amber-700">
              Add at least one product before creating a sales invoice.
            </p>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <h3 className="text-base font-semibold text-slate-900">
              All Sales Invoices ({filteredSales.length})
            </h3>

            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search invoice, customer, status..."
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm focus:border-emerald-500 focus:outline-none"
            />
          </div>

          {loading ? (
            <p className="text-sm text-slate-500 py-10 text-center">
              Loading sales invoices...
            </p>
          ) : filteredSales.length === 0 ? (
            <p className="text-sm text-slate-500 py-10 text-center">
              No sales invoices yet. Click “Create Sales Invoice” above to create one.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs uppercase text-slate-400">
                    <th className="pb-3 font-medium">Invoice #</th>
                    <th className="pb-3 font-medium">Date</th>
                    <th className="pb-3 font-medium">Customer</th>
                    <th className="pb-3 font-medium">Items</th>
                    <th className="pb-3 font-medium">Total</th>
                    <th className="pb-3 font-medium">Paid</th>
                    <th className="pb-3 font-medium">Balance</th>
                    <th className="pb-3 font-medium">Status</th>
                    <th className="pb-3 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredSales.map((s) => {
                    const balance = Number(s.total_amount) - Number(s.paid_amount);
                    return (
                      <tr key={s.id} className="hover:bg-slate-50">
                        <td className="py-3 font-semibold text-slate-800">
                          {s.invoice_no}
                        </td>
                        <td className="py-3 text-slate-600">{s.sale_date}</td>
                        <td className="py-3 font-medium text-slate-900">
                          {s.customer_name}
                        </td>
                        <td className="py-3 text-slate-600">{s.item_count}</td>
                        <td className="py-3 font-semibold text-slate-900">
                          {formatMoney(s.total_amount)}
                        </td>
                        <td className="py-3 text-emerald-700 font-medium">
                          {formatMinusMoney(s.paid_amount)}
                        </td>
                        <td className="py-3 font-medium text-rose-600">
                          {formatMoney(balance)}
                        </td>
                        <td className="py-3">
                          <span
                            className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                              s.status === "Paid"
                                ? "bg-emerald-50 text-emerald-700"
                                : s.status === "Partial"
                                ? "bg-amber-50 text-amber-700"
                                : "bg-rose-50 text-rose-700"
                            }`}
                          >
                            {s.status}
                          </span>
                        </td>
                        <td className="py-3 text-right">
                          <button
                            type="button"
                            disabled={isPending}
                            onClick={() => handleDeleteSale(s.id)}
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

      {/* Create Sales Invoice Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 sm:p-6 overflow-y-auto">
          <div className="w-full max-w-6xl min-h-[85vh] rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 shadow-2xl my-4 max-h-[94vh] overflow-y-auto flex flex-col justify-between">
            <form
              onSubmit={handleSaveSale}
              className="flex flex-col justify-between min-h-[78vh] space-y-7"
            >
              <div className="space-y-7">
                <div className="flex items-center justify-between border-b border-slate-100 pb-4">
                  <div>
                    <h3 className="text-xl font-bold text-slate-900">
                      Create Sales Invoice
                    </h3>
                    <p className="text-xs text-slate-500 mt-1">
                      Search and select items, set quantity and selling price, and
                      press <strong className="text-slate-700">Enter</strong> on a
                      row to jump straight to the next item
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsModalOpen(false)}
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

                {/* Top Invoice Meta Fields */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                      Invoice # *
                    </label>
                    <input
                      required
                      value={invoiceNo}
                      onChange={(e) => setInvoiceNo(e.target.value)}
                      placeholder={`${settings.invoice_prefix || "INV-"}0001`}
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
                      Sale Date *
                    </label>
                    <input
                      type="date"
                      required
                      value={saleDate}
                      onChange={(e) => setSaleDate(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:border-emerald-500 focus:outline-none"
                    />
                  </div>
                </div>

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

                {/* Line Items Section */}
                <div className="space-y-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-bold uppercase tracking-wide text-slate-500">
                      Invoice Items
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

                  {/* Direct Add Row Button right underneath the items */}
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

              {/* Bottom Payment, Notes & Totals */}
              <div className="space-y-6 pt-5 border-t border-slate-100">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                      Paid / Received Now
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={paidAmount}
                      onChange={(e) => setPaidAmount(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:border-emerald-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                      Notes
                    </label>
                    <input
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Optional invoice note"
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
                    <div className="flex justify-between text-xs text-slate-600">
                      <span>Paid Amount:</span>
                      <span className="font-semibold text-emerald-700">
                        {formatMinusMoney(parsedPaidNow)}
                      </span>
                    </div>
                    <div className="flex justify-between text-xs text-slate-600 pt-1.5 border-t border-slate-200">
                      <span>Balance Due:</span>
                      <span className="font-bold text-rose-600">
                        {formatMoney(draftBalanceDue)}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex justify-end gap-3 pt-4 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setIsModalOpen(false)}
                    className="rounded-lg border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 transition cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isPending}
                    className="rounded-lg bg-emerald-600 px-6 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60 transition cursor-pointer"
                  >
                    {isPending ? "Saving..." : "Save Invoice & Deduct Stock"}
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