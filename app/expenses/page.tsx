"use client";

import React, { useEffect, useState, useTransition } from "react";
import { useAppSettings } from "@/lib/useAppSettings";

interface Expense {
  id: number;
  expense_no: string;
  title: string;
  category: string;
  expense_date: string;
  amount: number;
  payment_method: string;
  notes: string | null;
  created_at: string | null;
}

const CATEGORIES = [
  "Rent & Utilities",
  "Logistics & Transport",
  "Salaries & Wages",
  "Office & Supplies",
  "Maintenance",
  "Marketing",
  "Other",
];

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

export default function ExpensesPage() {
  const { formatMoney } = useAppSettings();

  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("All");
  const [currentMonthPrefix, setCurrentMonthPrefix] = useState("");
  const [loading, setLoading] = useState(true);
  const [isPending, startTransition] = useTransition();
  const [message, setMessage] = useState<string | null>(null);

  // Modal & Form State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);
  const [expenseNo, setExpenseNo] = useState("");
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("Rent & Utilities");
  const [expenseDate, setExpenseDate] = useState("");
  const [amount, setAmount] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("Cash");
  const [notes, setNotes] = useState("");

  async function fetchExpenses() {
    setLoading(true);
    try {
      const res = await fetch("/api/expenses", { cache: "no-store" });
      const data = await parseJsonSafe(res);
      if (res.ok) {
        setExpenses(data.expenses || []);
      }
    } catch (err) {
      console.error("Failed to fetch expenses:", err);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const today = new Date().toISOString().slice(0, 10);
    setExpenseDate(today);
    setCurrentMonthPrefix(today.slice(0, 7));
    fetchExpenses();
  }, []);

  function resetForm() {
    const today = new Date().toISOString().slice(0, 10);
    setEditingExpense(null);
    setExpenseNo("");
    setTitle("");
    setCategory("Rent & Utilities");
    setExpenseDate(today);
    setAmount("");
    setPaymentMethod("Cash");
    setNotes("");
  }

  function openCreateModal() {
    setMessage(null);
    resetForm();
    const nextNum = expenses.length + 1;
    setExpenseNo(`EXP-${String(nextNum).padStart(4, "0")}`);
    setIsModalOpen(true);
  }

  function openEditModal(exp: Expense) {
    setMessage(null);
    setEditingExpense(exp);
    setExpenseNo(exp.expense_no);
    setTitle(exp.title);
    setCategory(exp.category || "Other");
    setExpenseDate(exp.expense_date);
    setAmount(String(exp.amount ?? 0));
    setPaymentMethod(exp.payment_method || "Cash");
    setNotes(exp.notes || "");
    setIsModalOpen(true);
  }

  function closeModal() {
    setIsModalOpen(false);
    resetForm();
  }

  async function handleSaveExpense(e: React.FormEvent) {
    e.preventDefault();
    setMessage(null);

    startTransition(async () => {
      try {
        const isEditing = Boolean(editingExpense);
        const res = await fetch("/api/expenses", {
          method: isEditing ? "PUT" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...(isEditing ? { id: editingExpense!.id } : {}),
            expense_no: expenseNo.trim().toUpperCase(),
            title: title.trim(),
            category,
            expense_date: expenseDate,
            amount: parseFloat(amount) || 0,
            payment_method: paymentMethod,
            notes: notes.trim(),
          }),
        });

        const data = await parseJsonSafe(res);
        if (!res.ok) {
          setMessage(data.error || "Could not save expense.");
          return;
        }

        closeModal();
        setMessage(isEditing ? "Expense updated." : "Expense recorded.");
        await fetchExpenses();
      } catch (err) {
        console.error("Error saving expense:", err);
        setMessage(
          err instanceof Error ? err.message : "Error while saving expense."
        );
      }
    });
  }

  async function handleDeleteExpense(id: number) {
    setMessage(null);
    startTransition(async () => {
      try {
        const res = await fetch(`/api/expenses?id=${id}`, {
          method: "DELETE",
        });
        const data = await parseJsonSafe(res);
        if (!res.ok) {
          setMessage(data.error || "Failed to delete expense.");
          return;
        }
        setMessage("Expense deleted.");
        await fetchExpenses();
      } catch (err) {
        console.error("Error deleting expense:", err);
      }
    });
  }

  const totalExpenses = expenses.reduce(
    (sum, item) => sum + (Number(item.amount) || 0),
    0
  );

  const thisMonthExpenses = currentMonthPrefix
    ? expenses
        .filter((item) => item.expense_date.startsWith(currentMonthPrefix))
        .reduce((sum, item) => sum + (Number(item.amount) || 0), 0)
    : 0;

  const filteredExpenses = expenses.filter((item) => {
    if (categoryFilter !== "All" && item.category !== categoryFilter) {
      return false;
    }
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      item.expense_no.toLowerCase().includes(q) ||
      item.title.toLowerCase().includes(q) ||
      item.category.toLowerCase().includes(q) ||
      (item.notes || "").toLowerCase().includes(q)
    );
  });

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      {/* Header */}
      <div>
        <h2 className="text-2xl font-bold text-slate-900">Expenses</h2>
        <p className="text-sm text-slate-500">
          Track operating costs, warehouse bills, transport, and overheads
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
            Total Expenses
          </p>
          <p className="mt-2 text-2xl font-bold text-rose-600">
            {formatMoney(totalExpenses)}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
          <p className="text-xs font-medium uppercase text-slate-400">
            This Month
          </p>
          <p className="mt-2 text-2xl font-bold text-slate-900">
            {formatMoney(thisMonthExpenses)}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
          <p className="text-xs font-medium uppercase text-slate-400">
            Expense Entries
          </p>
          <p className="mt-2 text-2xl font-bold text-slate-900">
            {expenses.length}
          </p>
        </div>
      </div>

      {/* Create Button + All Expenses Table */}
      <div className="space-y-4">
        <div>
          <button
            type="button"
            onClick={openCreateModal}
            className="rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 transition cursor-pointer"
          >
            Record New Expense
          </button>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs space-y-4">
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
            <h3 className="text-base font-semibold text-slate-900">
              All Expenses ({filteredExpenses.length})
            </h3>

            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search title, #, notes..."
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm focus:border-emerald-500 focus:outline-none"
              />

              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm bg-white focus:border-emerald-500 focus:outline-none"
              >
                <option value="All">All Categories</option>
                {CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {loading ? (
            <p className="text-sm text-slate-500 py-10 text-center">
              Loading expenses...
            </p>
          ) : filteredExpenses.length === 0 ? (
            <p className="text-sm text-slate-500 py-10 text-center">
              No expenses recorded yet. Click “Record New Expense” above to add one.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs uppercase text-slate-400">
                    <th className="pb-3 font-medium">Expense #</th>
                    <th className="pb-3 font-medium">Date</th>
                    <th className="pb-3 font-medium">Title</th>
                    <th className="pb-3 font-medium">Category</th>
                    <th className="pb-3 font-medium">Method</th>
                    <th className="pb-3 font-medium">Amount</th>
                    <th className="pb-3 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredExpenses.map((item) => (
                    <tr key={item.id} className="hover:bg-slate-50">
                      <td className="py-3 font-semibold text-slate-800">
                        {item.expense_no}
                      </td>
                      <td className="py-3 text-slate-600">{item.expense_date}</td>
                      <td className="py-3">
                        <div className="font-medium text-slate-900">
                          {item.title}
                        </div>
                        {item.notes && (
                          <div className="text-xs text-slate-400">
                            {item.notes}
                          </div>
                        )}
                      </td>
                      <td className="py-3">
                        <span className="inline-flex rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">
                          {item.category}
                        </span>
                      </td>
                      <td className="py-3 text-slate-600">
                        {item.payment_method}
                      </td>
                      <td className="py-3 font-semibold text-rose-600">
                        {formatMoney(item.amount)}
                      </td>
                      <td className="py-3 text-right space-x-3">
                        <button
                          type="button"
                          disabled={isPending}
                          onClick={() => openEditModal(item)}
                          className="text-xs font-medium text-blue-600 hover:underline disabled:opacity-50 cursor-pointer"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          disabled={isPending}
                          onClick={() => handleDeleteExpense(item.id)}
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

      {/* Create / Edit Expense Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-xl rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 mb-5">
              <h3 className="text-lg font-semibold text-slate-900">
                {editingExpense
                  ? `Edit Expense (${editingExpense.expense_no})`
                  : "Record New Expense"}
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
              onSubmit={handleSaveExpense}
              className="grid grid-cols-1 sm:grid-cols-2 gap-4"
            >
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Expense # *
                </label>
                <input
                  required
                  value={expenseNo}
                  onChange={(e) => setExpenseNo(e.target.value)}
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
                  value={expenseDate}
                  onChange={(e) => setExpenseDate(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Expense Title *
                </label>
                <input
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Warehouse Monthly Rent or Delivery Van Fuel"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Category
                </label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white focus:border-emerald-500 focus:outline-none"
                >
                  {CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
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
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white focus:border-emerald-500 focus:outline-none"
                >
                  <option value="Cash">Cash</option>
                  <option value="Bank Transfer">Bank Transfer</option>
                  <option value="Cheque">Cheque</option>
                  <option value="Card">Card</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Notes
                </label>
                <input
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Optional receipt or note"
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
                    : editingExpense
                    ? "Update Expense"
                    : "Save Expense"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}