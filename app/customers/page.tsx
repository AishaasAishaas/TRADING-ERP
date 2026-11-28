"use client";

import React, { useEffect, useState, useTransition } from "react";

interface Customer {
  id: number;
  name: string;
  phone: string | null;
  email: string | null;
  address: string | null;
  tax_number?: string | null;
  license_number?: string | null;
  opening_balance: number;
  created_at: string | null;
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

export default function CustomersPage() {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [search, setSearch] = useState("");
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [loading, setLoading] = useState(true);
  const [isPending, startTransition] = useTransition();
  const [message, setMessage] = useState<string | null>(null);

  // Form state
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [address, setAddress] = useState("");
  const [taxNumber, setTaxNumber] = useState("");
  const [licenseNumber, setLicenseNumber] = useState("");
  const [openingBalance, setOpeningBalance] = useState("0");

  async function fetchCustomers() {
    setLoading(true);
    try {
      const res = await fetch("/api/customers", { cache: "no-store" });
      const data = await parseJsonSafe(res);
      if (res.ok) {
        setCustomers(data.customers || []);
      }
    } catch (err) {
      console.error("Failed to fetch customers:", err);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    fetchCustomers();
  }, []);

  function resetForm() {
    setEditingCustomer(null);
    setName("");
    setPhone("");
    setEmail("");
    setAddress("");
    setTaxNumber("");
    setLicenseNumber("");
    setOpeningBalance("0");
  }

  function openCreateModal() {
    setMessage(null);
    resetForm();
    setIsModalOpen(true);
  }

  function openEditModal(customer: Customer) {
    setMessage(null);
    setEditingCustomer(customer);
    setName(customer.name);
    setPhone(customer.phone || "");
    setEmail(customer.email || "");
    setAddress(customer.address || "");
    setTaxNumber(customer.tax_number || "");
    setLicenseNumber(customer.license_number || "");
    setOpeningBalance(String(customer.opening_balance ?? 0));
    setIsModalOpen(true);
  }

  function closeModal() {
    setIsModalOpen(false);
    resetForm();
  }

  async function handleSaveCustomer(e: React.FormEvent) {
    e.preventDefault();
    setMessage(null);

    startTransition(async () => {
      try {
        const isEditing = Boolean(editingCustomer);
        const res = await fetch("/api/customers", {
          method: isEditing ? "PUT" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...(isEditing ? { id: editingCustomer!.id } : {}),
            name: name.trim(),
            phone: phone.trim(),
            email: email.trim(),
            address: address.trim(),
            tax_number: taxNumber.trim() || null,
            license_number: licenseNumber.trim() || null,
            opening_balance: parseFloat(openingBalance) || 0,
          }),
        });

        const data = await parseJsonSafe(res);
        if (!res.ok) {
          setMessage(data.error || "Could not save customer.");
          return;
        }

        closeModal();
        setMessage(isEditing ? "Customer updated." : "Customer added.");
        await fetchCustomers();
      } catch (err) {
        console.error("Error saving customer:", err);
        setMessage(
          err instanceof Error ? err.message : "Error while saving customer."
        );
      }
    });
  }

  async function handleDeleteCustomer(id: number) {
    setMessage(null);
    startTransition(async () => {
      try {
        const res = await fetch(`/api/customers?id=${id}`, {
          method: "DELETE",
        });
        const data = await parseJsonSafe(res);
        if (!res.ok) {
          setMessage(data.error || "Failed to delete customer.");
          return;
        }
        setMessage("Customer deleted.");
        await fetchCustomers();
      } catch (err) {
        console.error("Error deleting customer:", err);
      }
    });
  }

  const totalOpeningBalance = customers.reduce(
    (sum, c) => sum + (Number(c.opening_balance) || 0),
    0
  );

  const filteredCustomers = customers.filter((c) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      c.name.toLowerCase().includes(q) ||
      (c.phone || "").toLowerCase().includes(q) ||
      (c.email || "").toLowerCase().includes(q) ||
      (c.address || "").toLowerCase().includes(q) ||
      (c.tax_number || "").toLowerCase().includes(q) ||
      (c.license_number || "").toLowerCase().includes(q)
    );
  });

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      {/* Header */}
      <div>
        <h2 className="text-2xl font-bold text-slate-900">Customers</h2>
        <p className="text-sm text-slate-500">
          Manage buyer contacts, tax & license details, addresses, and opening receivable balances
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

      {/* Summary Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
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
            {totalOpeningBalance.toFixed(2)}
          </p>
        </div>
      </div>

      {/* Create Button + All Customers Table */}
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
              placeholder="Search name, phone, tax #, license #, address..."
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
                    <th className="pb-3 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredCustomers.map((c) => (
                    <tr key={c.id} className="hover:bg-slate-50">
                      <td className="py-3 font-semibold text-slate-900">
                        <div>{c.name}</div>
                        {c.email && (
                          <div className="text-xs font-normal text-slate-500">
                            {c.email}
                          </div>
                        )}
                      </td>
                      <td className="py-3 text-slate-600">{c.phone || "—"}</td>
                      <td className="py-3 text-slate-600">{c.tax_number || "—"}</td>
                      <td className="py-3 text-slate-600">
                        {c.license_number || "—"}
                      </td>
                      <td className="py-3 text-slate-600">{c.address || "—"}</td>
                      <td className="py-3 font-semibold text-slate-800">
                        {(Number(c.opening_balance) || 0).toFixed(2)}
                      </td>
                      <td className="py-3 text-right space-x-3 whitespace-nowrap">
                        <button
                          type="button"
                          disabled={isPending}
                          onClick={() => openEditModal(c)}
                          className="text-xs font-medium text-blue-600 hover:underline disabled:opacity-50 cursor-pointer"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          disabled={isPending}
                          onClick={() => handleDeleteCustomer(c.id)}
                          className="text-xs font-medium text-rose-600 hover:underline disabled:opacity-50 cursor-pointer"
                        >
                          Delete
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Create / Edit Customer Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-xl rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 mb-5">
              <h3 className="text-lg font-semibold text-slate-900">
                {editingCustomer
                  ? `Edit Customer (${editingCustomer.name})`
                  : "Create New Customer"}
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
              onSubmit={handleSaveCustomer}
              className="grid grid-cols-1 sm:grid-cols-2 gap-4"
            >
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Customer Name *
                </label>
                <input
                  name="name"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Al Noor General Trading"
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
                  placeholder="e.g. +971 50 987 6543"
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
                  placeholder="e.g. accounts@customer.com"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Tax Number (TRN)
                </label>
                <input
                  name="tax_number"
                  value={taxNumber}
                  onChange={(e) => setTaxNumber(e.target.value)}
                  placeholder="e.g. 100123456700003"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  License Number
                </label>
                <input
                  name="license_number"
                  value={licenseNumber}
                  onChange={(e) => setLicenseNumber(e.target.value)}
                  placeholder="e.g. CN-1234567"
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
                  placeholder="0.00"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Address
                </label>
                <input
                  name="address"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="e.g. Industrial Area 6, Sharjah"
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