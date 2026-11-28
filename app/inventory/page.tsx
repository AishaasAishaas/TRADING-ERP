"use client";

import React, { useEffect, useMemo, useState, useTransition } from "react";
import { useAppSettings } from "@/lib/useAppSettings";

interface InventoryItem {
  id: number;
  sku: string;
  name: string;
  category: string;
  unit: string;
  cost_price: number;
  selling_price: number;
  stock_qty: number;
  reorder_level: number;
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

export default function InventoryPage() {
  const { formatMoney } = useAppSettings();

  const [items, setItems] = useState<InventoryItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [isPending, startTransition] = useTransition();
  const [message, setMessage] = useState<string | null>(null);

  // Filter state
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "LOW" | "OUT">(
    "ALL"
  );

  // Adjust Stock modal state
  const [isAdjustModalOpen, setIsAdjustModalOpen] = useState<boolean>(false);
  const [selectedProductId, setSelectedProductId] = useState<string>("");
  const [adjustType, setAdjustType] = useState<"ADD" | "SUBTRACT" | "SET">(
    "ADD"
  );
  const [adjustQty, setAdjustQty] = useState<string>("1");
  const [adjustReason, setAdjustReason] = useState<string>("");

  async function fetchInventory() {
    setLoading(true);
    try {
      const res = await fetch("/api/products", { cache: "no-store" });
      const data = await parseJsonSafe(res);
      if (res.ok) {
        setItems(data.products || []);
      }
    } catch (err) {
      console.error("Failed to fetch inventory:", err);
      setMessage(
        err instanceof Error ? err.message : "Could not load inventory."
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    fetchInventory();
  }, []);

  const summary = useMemo(() => {
    const totalSkus = items.length;
    const totalUnits = items.reduce(
      (sum, item) => sum + (Number(item.stock_qty) || 0),
      0
    );
    const totalInventoryValue = items.reduce(
      (sum, item) =>
        sum + (Number(item.stock_qty) || 0) * (Number(item.cost_price) || 0),
      0
    );
    const lowStockCount = items.filter(
      (item) =>
        Number(item.stock_qty) > 0 &&
        Number(item.stock_qty) <= Number(item.reorder_level)
    ).length;
    const outOfStockCount = items.filter(
      (item) => Number(item.stock_qty) <= 0
    ).length;

    return {
      totalSkus,
      totalUnits,
      totalInventoryValue,
      lowStockCount,
      outOfStockCount,
    };
  }, [items]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      const qty = Number(item.stock_qty) || 0;
      const alert = Number(item.reorder_level) || 0;

      if (q) {
        const matchesSku = (item.sku || "").toLowerCase().includes(q);
        const matchesName = (item.name || "").toLowerCase().includes(q);
        const matchesCat = (item.category || "").toLowerCase().includes(q);
        if (!matchesSku && !matchesName && !matchesCat) {
          return false;
        }
      }

      if (statusFilter === "OUT" && qty > 0) {
        return false;
      }
      if (statusFilter === "LOW" && (qty <= 0 || qty > alert)) {
        return false;
      }

      return true;
    });
  }, [items, searchQuery, statusFilter]);

  function openAdjustModal(product?: InventoryItem) {
    setMessage(null);
    const target = product || items[0];
    setSelectedProductId(target ? String(target.id) : "");
    setAdjustType("ADD");
    setAdjustQty("1");
    setAdjustReason("");
    setIsAdjustModalOpen(true);
  }

  async function handleAdjustSubmit(e: React.FormEvent) {
    e.preventDefault();
    setMessage(null);

    const target = items.find((i) => String(i.id) === selectedProductId);
    if (!target) {
      setMessage("Please select a product.");
      return;
    }

    const inputVal = parseInt(adjustQty, 10);
    if (Number.isNaN(inputVal) || inputVal < 0) {
      setMessage("Please enter a valid quantity.");
      return;
    }

    let nextStockQty = Number(target.stock_qty) || 0;
    if (adjustType === "ADD") {
      nextStockQty += inputVal;
    } else if (adjustType === "SUBTRACT") {
      nextStockQty = Math.max(0, nextStockQty - inputVal);
    } else if (adjustType === "SET") {
      nextStockQty = inputVal;
    }

    startTransition(async () => {
      try {
        const res = await fetch("/api/products", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            id: target.id,
            sku: target.sku,
            name: target.name,
            category: target.category,
            unit: target.unit,
            cost_price: target.cost_price,
            selling_price: target.selling_price,
            reorder_level: target.reorder_level,
            stock_qty: nextStockQty,
            adjustment_reason: adjustReason.trim() || undefined,
          }),
        });

        const data = await parseJsonSafe(res);
        if (!res.ok) {
          setMessage(data.error || "Could not adjust stock.");
          return;
        }

        setIsAdjustModalOpen(false);
        setMessage(
          `Updated stock for ${target.sku} to ${nextStockQty} ${target.unit}.`
        );
        await fetchInventory();
      } catch (err) {
        console.error("Failed to adjust stock:", err);
        setMessage(
          err instanceof Error ? err.message : "Error while adjusting stock."
        );
      }
    });
  }

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900">
            Inventory & Stock
          </h2>
          <p className="text-sm text-slate-500">
            Monitor live stock balances, purchase cost valuation, reorder alerts, and stock adjustments
          </p>
        </div>

        <button
          type="button"
          disabled={items.length === 0 || isPending}
          onClick={() => openAdjustModal()}
          className="rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 transition cursor-pointer self-start sm:self-auto"
        >
          Adjust Stock
        </button>
      </div>

      {/* Status Message */}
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
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
          <p className="text-xs font-medium uppercase text-slate-400">
            Total SKUs
          </p>
          <p className="mt-2 text-2xl font-bold text-slate-900">
            {summary.totalSkus}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
          <p className="text-xs font-medium uppercase text-slate-400">
            Total Units
          </p>
          <p className="mt-2 text-2xl font-bold text-slate-900">
            {summary.totalUnits}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
          <p className="text-xs font-medium uppercase text-slate-400">
            Inventory Value (Cost)
          </p>
          <p className="mt-2 text-2xl font-bold text-emerald-700">
            {formatMoney(summary.totalInventoryValue)}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
          <p className="text-xs font-medium uppercase text-slate-400">
            Low Stock
          </p>
          <p className="mt-2 text-2xl font-bold text-amber-600">
            {summary.lowStockCount}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
          <p className="text-xs font-medium uppercase text-slate-400">
            Out of Stock
          </p>
          <p className="mt-2 text-2xl font-bold text-rose-600">
            {summary.outOfStockCount}
          </p>
        </div>
      </div>

      {/* Stock Balances Card */}
      <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs space-y-4">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <h3 className="text-base font-semibold text-slate-900">
            Stock Balances ({filteredItems.length})
          </h3>

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search SKU, name, category..."
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-800 placeholder:text-slate-400 focus:border-emerald-500 focus:outline-none"
            />

            <button
              type="button"
              onClick={() => setStatusFilter("ALL")}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
                statusFilter === "ALL"
                  ? "bg-slate-900 text-white"
                  : "bg-slate-100 text-slate-700 hover:bg-slate-200"
              }`}
            >
              All
            </button>

            <button
              type="button"
              onClick={() => setStatusFilter("LOW")}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
                statusFilter === "LOW"
                  ? "bg-amber-600 text-white"
                  : "bg-amber-50 text-amber-700 hover:bg-amber-100"
              }`}
            >
              Low Stock
            </button>

            <button
              type="button"
              onClick={() => setStatusFilter("OUT")}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
                statusFilter === "OUT"
                  ? "bg-rose-600 text-white"
                  : "bg-rose-50 text-rose-700 hover:bg-rose-100"
              }`}
            >
              Out of Stock
            </button>
          </div>
        </div>

        {loading ? (
          <p className="text-sm text-slate-500 py-10 text-center">
            Loading stock balances...
          </p>
        ) : filteredItems.length === 0 ? (
          <p className="text-sm text-slate-500 py-10 text-center">
            No matching inventory items found.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs uppercase text-slate-400">
                  <th className="pb-3 font-medium">SKU</th>
                  <th className="pb-3 font-medium">Product Name</th>
                  <th className="pb-3 font-medium">Category</th>
                  <th className="pb-3 font-medium">Available Stock</th>
                  <th className="pb-3 font-medium">Purchase Cost</th>
                  <th className="pb-3 font-medium">Stock Value</th>
                  <th className="pb-3 font-medium">Min Alert</th>
                  <th className="pb-3 font-medium">Status</th>
                  <th className="pb-3 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredItems.map((item) => {
                  const qty = Number(item.stock_qty) || 0;
                  const unitCost = Number(item.cost_price) || 0;
                  const stockValue = qty * unitCost;
                  const alert = Number(item.reorder_level) || 0;

                  const statusLabel =
                    qty <= 0
                      ? "Out of Stock"
                      : qty <= alert
                      ? "Low Stock"
                      : "Healthy";

                  const statusClass =
                    qty <= 0
                      ? "bg-rose-50 text-rose-700"
                      : qty <= alert
                      ? "bg-amber-50 text-amber-700"
                      : "bg-emerald-50 text-emerald-700";

                  return (
                    <tr key={item.id} className="hover:bg-slate-50">
                      <td className="py-3 font-semibold text-slate-800">
                        {item.sku}
                      </td>
                      <td className="py-3 font-medium text-slate-900">
                        {item.name}
                      </td>
                      <td className="py-3 text-slate-500">
                        {item.category || "General"}
                      </td>
                      <td className="py-3 font-semibold text-slate-900">
                        {qty} {item.unit || "pcs"}
                      </td>
                      <td className="py-3 text-slate-600">
                        {formatMoney(unitCost)}
                      </td>
                      <td className="py-3 font-semibold text-slate-900">
                        {formatMoney(stockValue)}
                      </td>
                      <td className="py-3 text-slate-600">
                        {alert} {item.unit || "pcs"}
                      </td>
                      <td className="py-3">
                        <span
                          className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${statusClass}`}
                        >
                          {statusLabel}
                        </span>
                      </td>
                      <td className="py-3 text-right">
                        <button
                          type="button"
                          disabled={isPending}
                          onClick={() => openAdjustModal(item)}
                          className="text-xs font-medium text-emerald-700 hover:underline disabled:opacity-50 cursor-pointer"
                        >
                          Adjust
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

      {/* Adjust Stock Modal */}
      {isAdjustModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-lg font-semibold text-slate-900">
                Adjust Stock
              </h3>
              <button
                type="button"
                onClick={() => setIsAdjustModalOpen(false)}
                className="text-sm font-medium text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleAdjustSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Product *
                </label>
                <select
                  required
                  value={selectedProductId}
                  onChange={(e) => setSelectedProductId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                >
                  {items.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.sku} — {item.name} ({item.stock_qty} {item.unit})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Adjustment Mode
                  </label>
                  <select
                    value={adjustType}
                    onChange={(e) =>
                      setAdjustType(
                        e.target.value as "ADD" | "SUBTRACT" | "SET"
                      )
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                  >
                    <option value="ADD">Add Stock (+)</option>
                    <option value="SUBTRACT">Remove Stock (-)</option>
                    <option value="SET">Set Exact Stock (=)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Quantity *
                  </label>
                  <input
                    type="number"
                    min="0"
                    required
                    value={adjustQty}
                    onChange={(e) => setAdjustQty(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Reason / Note
                </label>
                <input
                  value={adjustReason}
                  onChange={(e) => setAdjustReason(e.target.value)}
                  placeholder="e.g. Stock count correction, damaged item"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <div className="flex justify-end gap-3 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsAdjustModalOpen(false)}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isPending}
                  className="rounded-lg bg-emerald-600 px-5 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60 transition cursor-pointer"
                >
                  {isPending ? "Saving..." : "Save Adjustment"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}