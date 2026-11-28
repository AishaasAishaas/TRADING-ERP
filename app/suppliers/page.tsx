"use client";

import React, { useEffect, useMemo, useState, useTransition } from "react";

interface Supplier {
  id: number;
  name: string;
  phone?: string | null;
  email?: string | null;
  address?: string | null;
  opening_balance: number;
}

async function parseJsonSafe(res: Response) {
  const raw = await res.text();
  try {
    return JSON.parse(raw);
  } catch {
    throw new Error(`Invalid response from server (${res.status}). Check terminal logs.`);
  }
}

function formatMoney(amount: number) {
  const num = Number(amount) || 0;
  return num.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export default function SuppliersPage() {
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [isModalOpen, setIsModalOpen] = useState<boolean>(false);
  const [editingSupplier, setEditingSupplier] = useState<Supplier | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [isPending, startTransition] = useTransition();

  // Search & filter state
  const [searchQuery, setSearchQuery] = useState("");
  const [balanceFilter, setBalanceFilter] = useState<"ALL" | "WITH_BALANCE" | "ZERO">("ALL");

  // Form state
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [address, setAddress] = useState("");
  const [openingBalance, setOpeningBalance] = useState("0");
  const [message, setMessage] = useState<string | null>(null);

  async function fetchSuppliers() {
    setLoading(true);
    try {
      const res = await fetch("/api/suppliers", { cache: "no-store" });
      const data = await parseJsonSafe(res);
      if (res.ok) {
        setSuppliers(data.suppliers || []);
      }
    } catch (err) {
      console.error("Failed to fetch suppliers:", err);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    fetchSuppliers();
  }, []);

  const filteredSuppliers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return suppliers.filter((s) => {
      if (q) {
        const matchesName = (s.name || "").toLowerCase().includes(q);
        const matchesPhone = (s.phone || "").toLowerCase().includes(q);
        const matchesEmail = (s.email || "").toLowerCase().includes(q);
        const matchesAddress = (s.address || "").toLowerCase().includes(q);
        if (!matchesName && !matchesPhone && !matchesEmail && !matchesAddress) {
          return false;
        }
      }

      const bal = Number(s.opening_balance) || 0;
      if (balanceFilter === "WITH_BALANCE" && bal === 0) return false;
      if (balanceFilter === "ZERO" && bal !== 0) return false;

      return true;
    });
  }, [suppliers, searchQuery, balanceFilter]);

  const hasActiveFilters = searchQuery.trim() !== "" || balanceFilter !== "ALL";

  function clearFilters() {
    setSearchQuery("");
    setBalanceFilter("ALL");
  }

  function resetForm() {
    setEditingSupplier(null);
    setName("");
    setPhone("");
    setEmail("");
    setAddress("");
    setOpeningBalance("0");
  }

  function openCreateModal() {
    setMessage(null);
    resetForm();
    setIsModalOpen(true);
  }

  function openEditModal(supplier: Supplier) {
    setMessage(null);
    setEditingSupplier(supplier);
    setName(supplier.name || "");
    setPhone(supplier.phone || "");
    setEmail(supplier.email || "");
    setAddress(supplier.address || "");
    setOpeningBalance(String(supplier.opening_balance ?? 0));
    setIsModalOpen(true);
  }

  function closeModal() {
    setIsModalOpen(false);
    resetForm();
  }

  async function handleSaveSupplier(e: React.FormEvent) {
    e.preventDefault();
    setMessage(null);

    startTransition(async () => {
      try {
        const isEditing = Boolean(editingSupplier);
        const res = await fetch("/api/suppliers", {
          method: isEditing ? "PUT" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...(isEditing ? { id: editingSupplier!.id } : {}),
            name: name.trim(),
            phone: phone.trim() || null,
            email: email.trim() || null,
            address: address.trim() || null,
            opening_balance: Number(openingBalance) || 0,
          }),
        });

        const data = await parseJsonSafe(res);
        if (!res.ok) {
          setMessage(data.error || "Could not save supplier.");
          return;
        }

        closeModal();
        setMessage(isEditing ? "Supplier updated." : "Supplier added.");
        await fetchSuppliers();
      } catch (err) {
        console.error("Error saving supplier:", err);
        setMessage(err instanceof Error ? err.message : "Error while saving supplier.");
      }
    });
  }

  async function handleDeleteSupplier(id: number) {
    setMessage(null);
    startTransition(async () => {
      try {
        const res = await fetch(`/api/suppliers?id=${id}`, {
          method: "DELETE",
        });
        const data = await parseJsonSafe(res);
        if (!res.ok) {
          setMessage(data.error || "Failed to delete supplier.");
          return;
        }
        setMessage("Supplier deleted.");
        await fetchSuppliers();
      } catch (err) {
        console.error("Error deleting supplier:", err);
      }
    });
  }

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      {/* Header */}
      <div>
        <h2 className="text-2xl font-bold text-slate-900">Suppliers</h2>
        <p className="text-sm text-slate-500">
          Manage vendors, contact details, addresses, and opening balances
        </p>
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

      {/* Action Button + Suppliers Table */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={openCreateModal}
            className="rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 transition cursor-pointer"
          >
            Create New Supplier
          </button>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
          <div className="flex flex-col gap-3 mb-5">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900">
                All Suppliers ({filteredSuppliers.length}
                {hasActiveFilters ? ` of ${suppliers.length}` : ""})
              </h3>

              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={clearFilters}
                  className="text-xs font-semibold text-emerald-700 hover:underline cursor-pointer"
                >
                  Clear Filters
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <div className="lg:col-span-2">
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search supplier name, phone, email, address..."
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-800 placeholder:text-slate-400 focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <div>
                <select
                  value={balanceFilter}
                  onChange={(e) =>
                    setBalanceFilter(e.target.value as "ALL" | "WITH_BALANCE" | "ZERO")
                  }
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 focus:border-emerald-500 focus:outline-none"
                >
                  <option value="ALL">All Opening Balances</option>
                  <option value="WITH_BALANCE">Non-Zero Balance</option>
                  <option value="ZERO">Zero Balance (0.00)</option>
                </select>
              </div>
            </div>
          </div>

          {loading ? (
            <p className="text-sm text-slate-500 py-10 text-center">Loading suppliers...</p>
          ) : suppliers.length === 0 ? (
            <p className="text-sm text-slate-500 py-10 text-center">
              No suppliers added yet. Click “Create New Supplier” above to add one.
            </p>
          ) : filteredSuppliers.length === 0 ? (
            <div className="py-10 text-center space-y-2">
              <p className="text-sm text-slate-500">
                No suppliers match your search or filter.
              </p>
              <button
                type="button"
                onClick={clearFilters}
                className="text-xs font-semibold text-emerald-600 hover:underline cursor-pointer"
              >
                Reset search & filter
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs uppercase text-slate-400">
                    <th className="pb-3 font-medium">Supplier Name</th>
                    <th className="pb-3 font-medium">Phone</th>
                    <th className="pb-3 font-medium">Email</th>
                    <th className="pb-3 font-medium">Address</th>
                    <th className="pb-3 font-medium text-right">Opening Balance</th>
                    <th className="pb-3 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredSuppliers.map((s) => {
                    const bal = Number(s.opening_balance) || 0;
                    return (
                      <tr key={s.id} className="hover:bg-slate-50">
                        <td className="py-3 font-semibold text-slate-900">{s.name}</td>
                        <td className="py-3 text-slate-600">{s.phone || "—"}</td>
                        <td className="py-3 text-slate-600">{s.email || "—"}</td>
                        <td className="py-3 text-slate-500 max-w-xs truncate" title={s.address || ""}>
                          {s.address || "—"}
                        </td>
                        <td className="py-3 text-right">
                          <span
                            className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                              bal !== 0
                                ? "bg-amber-50 text-amber-800"
                                : "bg-slate-100 text-slate-700"
                            }`}
                          >
                            {formatMoney(bal)}
                          </span>
                        </td>
                        <td className="py-3 text-right space-x-3 whitespace-nowrap">
                          <button
                            type="button"
                            disabled={isPending}
                            onClick={() => openEditModal(s)}
                            className="text-xs font-medium text-blue-600 hover:underline disabled:opacity-50 cursor-pointer"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            disabled={isPending}
                            onClick={() => handleDeleteSupplier(s.id)}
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

      {/* Create / Edit Supplier Popup Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-xl rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 mb-5">
              <h3 className="text-lg font-semibold text-slate-900">
                {editingSupplier ? `Edit Supplier (${editingSupplier.name})` : "Create New Supplier"}
              </h3>
              <button
                type="button"
                onClick={closeModal}
                className="text-sm font-medium text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form
              onSubmit={handleSaveSupplier}
              className="grid grid-cols-1 sm:grid-cols-2 gap-4"
            >
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Supplier Name *
                </label>
                <input
                  name="name"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Al Noor Packaging LLC"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Phone
                </label>
                <input
                  name="phone"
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
                  name="email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="e.g. orders@supplier.com"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Opening Balance
                </label>
                <input
                  name="opening_balance"
                  type="number"
                  step="0.01"
                  value={openingBalance}
                  onChange={(e) => setOpeningBalance(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Address
                </label>
                <textarea
                  name="address"
                  rows={2}
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="Warehouse or office address"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <div className="sm:col-span-2 flex justify-end gap-3 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={closeModal}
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
                    : editingSupplier
                    ? "Update Supplier"
                    : "Save Supplier"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}