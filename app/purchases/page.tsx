"use client";

import React, { useEffect, useRef, useState, useTransition } from "react";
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
  category?: string;
  unit: string;
  cost_price: number;
  stock_qty: number;
  image_url?: string | null;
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
                      {Number(prod.cost_price || 0).toFixed(2)}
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

    setItems([{ product_id: "", qty: "1", unit_cost: "0" }]);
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

  function addItemRow(focusNewRow = false) {
    setItems((prev) => {
      if (focusNewRow) {
        pendingFocusRowIndex.current = prev.length;
      }
      return [...prev, { product_id: "", qty: "1", unit_cost: "0" }];
    });
  }

  function handleRowEnterKey(
    e: React.KeyboardEvent<HTMLInputElement>,
    index: number
  ) {
    if (e.key === "Enter") {
      e.preventDefault();
      if (index === items.length - 1) {
        addItemRow(true);
      } else {
        itemSearchRefs.current[index + 1]?.focus();
      }
    }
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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 sm:p-6 overflow-y-auto">
          <div className="w-full max-w-6xl min-h-[85vh] rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 shadow-2xl my-4 max-h-[94vh] overflow-y-auto flex flex-col justify-between">
            <form
              onSubmit={handleSavePurchase}
              className="flex flex-col justify-between min-h-[78vh] space-y-7"
            >
              <div className="space-y-7">
                <div className="flex items-center justify-between border-b border-slate-100 pb-4">
                  <div>
                    <h3 className="text-xl font-bold text-slate-900">
                      Record New Purchase (Stock In)
                    </h3>
                    <p className="text-xs text-slate-500 mt-1">
                      Search and select items, set quantity and unit cost, and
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

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                      Purchase Invoice # *
                    </label>
                    <input
                      required
                      value={invoiceNo}
                      onChange={(e) => setInvoiceNo(e.target.value)}
                      placeholder={`${settings.purchase_prefix || "PUR-"}0001`}
                      className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:border-emerald-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                      Supplier *
                    </label>
                    <select
                      required
                      value={supplierId}
                      onChange={(e) => setSupplierId(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm bg-white focus:border-emerald-500 focus:outline-none"
                    >
                      {suppliers.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                      Purchase Date *
                    </label>
                    <input
                      type="date"
                      required
                      value={purchaseDate}
                      onChange={(e) => setPurchaseDate(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:border-emerald-500 focus:outline-none"
                    />
                  </div>
                </div>

                {/* Line Items */}
                <div className="space-y-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-bold uppercase tracking-wide text-slate-500">
                      Purchased Items (Quantity × Unit Cost)
                    </label>
                    <span className="text-xs text-slate-400">
                      Tip: Press Enter in Quantity or Unit Cost to add next item
                    </span>
                  </div>

                  <div className="space-y-3.5">
                    {items.map((row, idx) => {
                      const lineTotal =
                        (parseInt(row.qty, 10) || 0) *
                        (parseFloat(row.unit_cost) || 0);

                      return (
                        <div
                          key={idx}
                          className="grid grid-cols-12 gap-3.5 items-end rounded-xl border border-slate-200 p-4 bg-slate-50/70"
                        >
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
                              aria-label="Quantity"
                              value={row.qty}
                              onChange={(e) =>
                                updateItemField(idx, "qty", e.target.value)
                              }
                              onKeyDown={(e) => handleRowEnterKey(e, idx)}
                              placeholder="Qty"
                              className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm bg-white focus:border-emerald-500 focus:outline-none"
                            />
                          </div>

                          <div className="col-span-6 sm:col-span-3 lg:col-span-2">
                            <label className="block text-[11px] font-semibold uppercase text-slate-500 mb-1.5">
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
                                updateItemField(
                                  idx,
                                  "unit_cost",
                                  e.target.value
                                )
                              }
                              onKeyDown={(e) => handleRowEnterKey(e, idx)}
                              placeholder="Unit Cost"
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

              {/* Payment & Notes */}
              <div className="space-y-6 pt-5 border-t border-slate-100">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                      Paid Now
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
                      placeholder="Optional supplier bill note"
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
                      <span>Paid Now:</span>
                      <span className="font-semibold text-emerald-700">
                        -{formatMoney(paidNowNum)}
                      </span>
                    </div>
                    <div className="flex justify-between text-xs text-slate-600 pt-1.5 border-t border-slate-200">
                      <span>Balance Due:</span>
                      <span className="font-bold text-rose-600">
                        {formatMoney(balanceDueNum)}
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
                    {isPending ? "Saving..." : "Save Purchase & Add Stock"}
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