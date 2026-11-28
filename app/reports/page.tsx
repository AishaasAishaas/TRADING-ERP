"use client";

import React, { useEffect, useState } from "react";
import { useAppSettings } from "@/lib/useAppSettings";

interface ReportSummary {
  grossSales: number;
  totalReceived: number;
  receivablesDue: number;
  invoiceCount: number;
  totalPurchases: number;
  totalPaid: number;
  payablesDue: number;
  billCount: number;
  cogs: number;
  grossProfit: number;
  totalExpenses: number;
  expenseCount: number;
  netProfit: number;
  stockValuation: number;
}

interface ExpenseCategoryItem {
  category: string;
  total: number;
  count: number;
}

interface LedgerItem {
  id: string;
  doc_no: string;
  doc_type: "Sale" | "Purchase" | "Expense";
  date: string;
  party_or_title: string;
  total_amount: number;
  paid_or_status: string;
}

const EMPTY_SUMMARY: ReportSummary = {
  grossSales: 0,
  totalReceived: 0,
  receivablesDue: 0,
  invoiceCount: 0,
  totalPurchases: 0,
  totalPaid: 0,
  payablesDue: 0,
  billCount: 0,
  cogs: 0,
  grossProfit: 0,
  totalExpenses: 0,
  expenseCount: 0,
  netProfit: 0,
  stockValuation: 0,
};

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

export default function ReportsPage() {
  const { formatMoney } = useAppSettings();

  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [summary, setSummary] = useState<ReportSummary>(EMPTY_SUMMARY);
  const [expenseByCategory, setExpenseByCategory] = useState<
    ExpenseCategoryItem[]
  >([]);
  const [ledger, setLedger] = useState<LedgerItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function fetchReport(fromVal = fromDate, toVal = toDate) {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (fromVal) params.set("from", fromVal);
      if (toVal) params.set("to", toVal);
      const qs = params.toString();
      const res = await fetch(`/api/reports${qs ? `?${qs}` : ""}`, {
        cache: "no-store",
      });
      const data = await parseJsonSafe(res);
      if (!res.ok) {
        setError(data.error || "Could not load financial report.");
        return;
      }
      setSummary(data.summary || EMPTY_SUMMARY);
      setExpenseByCategory(data.expenseByCategory || []);
      setLedger(data.ledger || []);
    } catch (err) {
      console.error("Failed to fetch financial report:", err);
      setError(
        err instanceof Error ? err.message : "Error loading financial report."
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    fetchReport("", "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function handleApplyFilter(e: React.FormEvent) {
    e.preventDefault();
    fetchReport(fromDate, toDate);
  }

  function handleResetFilter() {
    setFromDate("");
    setToDate("");
    fetchReport("", "");
  }

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      {/* Header + Filter Controls */}
      <div className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900">Finance Reports</h2>
          <p className="text-sm text-slate-500">
            Profit & loss overview, receivables/payables balances, and expense breakdown
          </p>
        </div>

        <form
          onSubmit={handleApplyFilter}
          className="flex flex-wrap items-end gap-2 print:hidden"
        >
          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">
              From Date
            </label>
            <input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm bg-white focus:border-emerald-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">
              To Date
            </label>
            <input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm bg-white focus:border-emerald-500 focus:outline-none"
            />
          </div>

          <button
            type="submit"
            className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 transition cursor-pointer"
          >
            Apply
          </button>

          {(fromDate || toDate) && (
            <button
              type="button"
              onClick={handleResetFilter}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 transition cursor-pointer"
            >
              Reset
            </button>
          )}

          <button
            type="button"
            onClick={() => window.print()}
            className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 transition cursor-pointer"
          >
            Print Report
          </button>
        </form>
      </div>

      {error && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-700">
          {error}
        </div>
      )}

      {loading ? (
        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
          Calculating financial reports...
        </div>
      ) : (
        <>
          {/* Top KPI Row */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
              <p className="text-xs font-medium uppercase text-slate-400">
                Gross Sales ({summary.invoiceCount})
              </p>
              <p className="mt-2 text-2xl font-bold text-slate-900">
                {formatMoney(summary.grossSales)}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
              <p className="text-xs font-medium uppercase text-slate-400">
                Gross Profit
              </p>
              <p
                className={`mt-2 text-2xl font-bold ${
                  summary.grossProfit >= 0
                    ? "text-emerald-600"
                    : "text-rose-600"
                }`}
              >
                {formatMoney(summary.grossProfit)}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
              <p className="text-xs font-medium uppercase text-slate-400">
                Operating Expenses ({summary.expenseCount})
              </p>
              <p className="mt-2 text-2xl font-bold text-rose-600">
                {formatMoney(summary.totalExpenses)}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
              <p className="text-xs font-medium uppercase text-slate-400">
                Net Profit / Loss
              </p>
              <p
                className={`mt-2 text-2xl font-bold ${
                  summary.netProfit >= 0 ? "text-emerald-700" : "text-rose-700"
                }`}
              >
                {formatMoney(summary.netProfit)}
              </p>
            </div>
          </div>

          {/* Profit & Loss Statement + Receivables/Payables & Stock */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* P&L Breakdown */}
            <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs space-y-4">
              <h3 className="text-base font-semibold text-slate-900">
                Profit & Loss Statement
              </h3>

              <div className="divide-y divide-slate-100 text-sm">
                <div className="py-2.5 flex justify-between">
                  <span className="text-slate-600">Gross Sales Revenue</span>
                  <span className="font-semibold text-slate-900">
                    {formatMoney(summary.grossSales)}
                  </span>
                </div>
                <div className="py-2.5 flex justify-between">
                  <span className="text-slate-600">
                    Less: Cost of Goods Sold (COGS)
                  </span>
                  <span className="font-medium text-rose-600">
                    -{formatMoney(summary.cogs)}
                  </span>
                </div>
                <div className="py-2.5 flex justify-between bg-slate-50/70 px-2 rounded-sm">
                  <span className="font-semibold text-slate-800">
                    Gross Profit
                  </span>
                  <span
                    className={`font-bold ${
                      summary.grossProfit >= 0
                        ? "text-emerald-700"
                        : "text-rose-700"
                    }`}
                  >
                    {formatMoney(summary.grossProfit)}
                  </span>
                </div>
                <div className="py-2.5 flex justify-between">
                  <span className="text-slate-600">
                    Less: Operating Expenses
                  </span>
                  <span className="font-medium text-rose-600">
                    -{formatMoney(summary.totalExpenses)}
                  </span>
                </div>
                <div className="py-3 flex justify-between border-t border-slate-200">
                  <span className="font-bold text-slate-900">
                    Net Profit / (Loss)
                  </span>
                  <span
                    className={`text-base font-bold ${
                      summary.netProfit >= 0
                        ? "text-emerald-700"
                        : "text-rose-700"
                    }`}
                  >
                    {formatMoney(summary.netProfit)}
                  </span>
                </div>
              </div>
            </div>

            {/* Cash, Receivables, Payables & Inventory Value */}
            <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs space-y-4">
              <h3 className="text-base font-semibold text-slate-900">
                Cashflow, Dues & Stock Valuation
              </h3>

              <div className="divide-y divide-slate-100 text-sm">
                <div className="py-2.5 flex justify-between">
                  <span className="text-slate-600">
                    Customer Collections Received
                  </span>
                  <span className="font-semibold text-emerald-700">
                    {formatMoney(summary.totalReceived)}
                  </span>
                </div>
                <div className="py-2.5 flex justify-between">
                  <span className="text-slate-600">
                    Customer Receivables Due
                  </span>
                  <span className="font-semibold text-amber-700">
                    {formatMoney(summary.receivablesDue)}
                  </span>
                </div>
                <div className="py-2.5 flex justify-between">
                  <span className="text-slate-600">
                    Supplier Bills ({summary.billCount}) — Paid
                  </span>
                  <span className="font-semibold text-slate-900">
                    {formatMoney(summary.totalPaid)} /{" "}
                    {formatMoney(summary.totalPurchases)}
                  </span>
                </div>
                <div className="py-2.5 flex justify-between">
                  <span className="text-slate-600">Supplier Payables Due</span>
                  <span className="font-semibold text-rose-600">
                    {formatMoney(summary.payablesDue)}
                  </span>
                </div>
                <div className="py-3 flex justify-between border-t border-slate-200">
                  <span className="font-bold text-slate-900">
                    Current Inventory Cost Value
                  </span>
                  <span className="text-base font-bold text-slate-900">
                    {formatMoney(summary.stockValuation)}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Expenses by Category */}
          <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs space-y-4">
            <h3 className="text-base font-semibold text-slate-900">
              Expenses by Category
            </h3>

            {expenseByCategory.length === 0 ? (
              <p className="text-sm text-slate-500 py-4 text-center">
                No expenses recorded for the selected period.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-xs uppercase text-slate-400">
                      <th className="pb-3 font-medium">Category</th>
                      <th className="pb-3 font-medium">Entries</th>
                      <th className="pb-3 font-medium text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {expenseByCategory.map((row) => (
                      <tr key={row.category} className="hover:bg-slate-50">
                        <td className="py-2.5 font-medium text-slate-900">
                          {row.category}
                        </td>
                        <td className="py-2.5 text-slate-600">{row.count}</td>
                        <td className="py-2.5 text-right font-semibold text-rose-600">
                          {formatMoney(row.total)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Recent Financial Activity Ledger */}
          <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs space-y-4">
            <h3 className="text-base font-semibold text-slate-900">
              Recent Financial Transactions ({ledger.length})
            </h3>

            {ledger.length === 0 ? (
              <p className="text-sm text-slate-500 py-6 text-center">
                No financial transactions found for this period.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-xs uppercase text-slate-400">
                      <th className="pb-3 font-medium">Ref #</th>
                      <th className="pb-3 font-medium">Date</th>
                      <th className="pb-3 font-medium">Type</th>
                      <th className="pb-3 font-medium">Party / Description</th>
                      <th className="pb-3 font-medium">Status</th>
                      <th className="pb-3 font-medium text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {ledger.map((row) => (
                      <tr key={row.id} className="hover:bg-slate-50">
                        <td className="py-2.5 font-semibold text-slate-800">
                          {row.doc_no}
                        </td>
                        <td className="py-2.5 text-slate-600">{row.date}</td>
                        <td className="py-2.5">
                          <span
                            className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                              row.doc_type === "Sale"
                                ? "bg-emerald-50 text-emerald-700"
                                : row.doc_type === "Purchase"
                                ? "bg-blue-50 text-blue-700"
                                : "bg-rose-50 text-rose-700"
                            }`}
                          >
                            {row.doc_type}
                          </span>
                        </td>
                        <td className="py-2.5 text-slate-900">
                          {row.party_or_title}
                        </td>
                        <td className="py-2.5 text-slate-600">
                          {row.paid_or_status}
                        </td>
                        <td
                          className={`py-2.5 text-right font-semibold ${
                            row.doc_type === "Sale"
                              ? "text-emerald-700"
                              : "text-slate-900"
                          }`}
                        >
                          {formatMoney(row.total_amount)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}