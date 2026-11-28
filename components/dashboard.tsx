"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAppSettings } from "@/lib/useAppSettings";

const navItems = [
  { name: "1. Dashboard", href: "/" },
  { name: "2. Products", href: "/products" },
  { name: "3. Inventory & Stock", href: "/inventory" },
  { name: "4. Suppliers", href: "/suppliers" },
  { name: "5. Purchases (Stock In)", href: "/purchases" },
  { name: "6. Customers", href: "/customers" },
  { name: "7. Sales & Invoices", href: "/sales" },
  { name: "8. Payments & Receipts", href: "/payments" },
  { name: "9. Expenses", href: "/expenses" },
  { name: "10. Finance Reports", href: "/reports" },
  { name: "Backup & Settings", href: "/settings" },
];

export function SidebarShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { settings } = useAppSettings();

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900">
      {/* Left Sidebar */}
      <aside className="w-64 bg-slate-900 text-white flex flex-col justify-between p-4 shrink-0">
        <div>
          <div className="mb-6 border-b border-slate-800 pb-4 px-2">
            <h1 className="text-xl font-bold tracking-tight">TradeFlow ERP</h1>
            <p className="text-xs text-slate-300 mt-1 truncate">
              {settings.company_name || "TradeFlow Trading"}
            </p>
            <p className="text-xs text-emerald-400 mt-1">
              ● Local Offline Mode ({settings.currency})
            </p>
          </div>

          <nav className="space-y-1">
            {navItems.map((item) => {
              const isActive = pathname === item.href;
              return (
                <Link
                  key={item.name}
                  href={item.href}
                  className={`block rounded-lg px-3.5 py-2.5 text-sm font-medium transition ${
                    isActive
                      ? "bg-emerald-600 text-white"
                      : "text-slate-300 hover:bg-slate-800 hover:text-white"
                  }`}
                >
                  {item.name}
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="border-t border-slate-800 pt-3 mt-4 px-2 text-xs text-slate-400">
          <p>Storage: Local SQLite</p>
          <p className="mt-0.5 text-slate-500">v1.0 • Desktop Ready</p>
        </div>
      </aside>

      {/* Main Content Area */}
      <main className="flex-1 p-8 overflow-y-auto">{children}</main>
    </div>
  );
}

interface DashboardSummary {
  grossSales: number;
  receivablesDue: number;
  invoiceCount: number;
  payablesDue: number;
  billCount: number;
  netProfit: number;
  stockValuation: number;
}

interface ProductRow {
  id: number;
  sku: string;
  name: string;
  stock_qty: number;
  reorder_level?: number;
}

interface LedgerRow {
  id: string;
  doc_no: string;
  doc_type: "Sale" | "Purchase" | "Expense";
  date: string;
  party_or_title: string;
  total_amount: number;
  paid_or_status: string;
}

export default function Dashboard() {
  const { settings, formatMoney } = useAppSettings();

  const [summary, setSummary] = useState<DashboardSummary>({
    grossSales: 0,
    receivablesDue: 0,
    invoiceCount: 0,
    payablesDue: 0,
    billCount: 0,
    netProfit: 0,
    stockValuation: 0,
  });
  const [products, setProducts] = useState<ProductRow[]>([]);
  const [ledger, setLedger] = useState<LedgerRow[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;

    async function loadDashboard() {
      setLoading(true);
      try {
        const [reportsRes, productsRes] = await Promise.all([
          fetch("/api/reports", { cache: "no-store" }),
          fetch("/api/products", { cache: "no-store" }),
        ]);

        if (!active) return;

        if (reportsRes.ok) {
          const repData = await reportsRes.json();
          if (repData.summary) {
            setSummary({
              grossSales: Number(repData.summary.grossSales) || 0,
              receivablesDue: Number(repData.summary.receivablesDue) || 0,
              invoiceCount: Number(repData.summary.invoiceCount) || 0,
              payablesDue: Number(repData.summary.payablesDue) || 0,
              billCount: Number(repData.summary.billCount) || 0,
              netProfit: Number(repData.summary.netProfit) || 0,
              stockValuation: Number(repData.summary.stockValuation) || 0,
            });
          }
          setLedger(Array.isArray(repData.ledger) ? repData.ledger.slice(0, 6) : []);
        }

        if (productsRes.ok) {
          const prodData = await productsRes.json();
          setProducts(Array.isArray(prodData.products) ? prodData.products : []);
        }
      } catch (err) {
        console.error("Failed to load dashboard data:", err);
      } finally {
        if (active) setLoading(false);
      }
    }

    loadDashboard();
    return () => {
      active = false;
    };
  }, []);

  const lowStockItems = products.filter((p) => {
    const threshold = Number(p.reorder_level ?? 10);
    return Number(p.stock_qty) <= threshold;
  });

  const kpis = [
    {
      label: "Total Inventory Value",
      value: formatMoney(summary.stockValuation),
      sub: `${products.length} active SKUs`,
      color: "text-slate-900",
    },
    {
      label: "Total Sales",
      value: formatMoney(summary.grossSales),
      sub: `${summary.invoiceCount} sales invoices`,
      color: "text-emerald-600",
    },
    {
      label: "Customer Receivables",
      value: formatMoney(summary.receivablesDue),
      sub: "Pending customer balance",
      color: "text-blue-600",
    },
    {
      label: "Supplier Payables",
      value: formatMoney(summary.payablesDue),
      sub: `${summary.billCount} purchase bills`,
      color: "text-amber-600",
    },
    {
      label: "Net Profit / Loss",
      value: formatMoney(summary.netProfit),
      sub: "After COGS & expenses",
      color: summary.netProfit >= 0 ? "text-emerald-700" : "text-rose-700",
    },
    {
      label: "Low Stock Alerts",
      value: `${lowStockItems.length} ${lowStockItems.length === 1 ? "Item" : "Items"}`,
      sub: "At or below reorder level",
      color: "text-rose-600",
    },
  ];

  return (
    <div className="max-w-7xl mx-auto space-y-8">
      {/* Header + Quick Actions */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900">
            {settings.company_name || "Trading ERP Overview"}
          </h2>
          <p className="text-sm text-slate-500">
            Complete snapshot of stock, sales, payables, receivables, and profit ({settings.currency})
          </p>
        </div>

        <div className="flex flex-wrap gap-2.5">
          <Link
            href="/sales"
            className="rounded-lg bg-emerald-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-emerald-700 transition"
          >
            + New Sale
          </Link>
          <Link
            href="/purchases"
            className="rounded-lg bg-slate-900 px-3.5 py-2 text-sm font-semibold text-white hover:bg-slate-800 transition"
          >
            + New Purchase
          </Link>
          <Link
            href="/products"
            className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100 transition"
          >
            + Add Product
          </Link>
          <Link
            href="/payments"
            className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100 transition"
          >
            + Record Payment
          </Link>
          <Link
            href="/expenses"
            className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100 transition"
          >
            + Add Expense
          </Link>
        </div>
      </div>

      {/* 6 ERP KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
        {kpis.map((kpi) => (
          <div
            key={kpi.label}
            className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs"
          >
            <p className="text-xs font-medium uppercase tracking-wider text-slate-500">
              {kpi.label}
            </p>
            <p className={`mt-2 text-2xl font-bold ${kpi.color}`}>
              {loading ? "..." : kpi.value}
            </p>
            <p className="mt-1 text-xs text-slate-400">{kpi.sub}</p>
          </div>
        ))}
      </div>

      {/* Quick Module Shortcuts */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        {[
          { label: "Products", href: "/products", desc: "SKUs & Prices" },
          { label: "Inventory", href: "/inventory", desc: "Live Stock" },
          { label: "Suppliers", href: "/suppliers", desc: "Vendor Accounts" },
          { label: "Customers", href: "/customers", desc: "Buyer Accounts" },
          { label: "Finance Reports", href: "/reports", desc: "P&L & Valuation" },
        ].map((mod) => (
          <Link
            key={mod.label}
            href={mod.href}
            className="rounded-xl border border-slate-200 bg-white p-4 hover:border-emerald-500 hover:shadow-xs transition"
          >
            <p className="text-sm font-semibold text-slate-900">{mod.label}</p>
            <p className="text-xs text-slate-500 mt-0.5">{mod.desc}</p>
          </Link>
        ))}
      </div>

      {/* Main Content Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Recent Purchases, Sales & Expenses */}
        <div className="lg:col-span-2 rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-base font-semibold text-slate-900">
              Recent ERP Activity
            </h3>
            <Link
              href="/reports"
              className="text-xs font-medium text-emerald-600 hover:underline"
            >
              View All Finance Reports →
            </Link>
          </div>

          {loading ? (
            <p className="text-sm text-slate-500 py-8 text-center">
              Loading recent activity...
            </p>
          ) : ledger.length === 0 ? (
            <p className="text-sm text-slate-500 py-8 text-center">
              No recent sales, purchases, or expenses recorded yet.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs uppercase text-slate-400">
                    <th className="pb-3 font-medium">Ref #</th>
                    <th className="pb-3 font-medium">Module</th>
                    <th className="pb-3 font-medium">Party / Description</th>
                    <th className="pb-3 font-medium">Amount</th>
                    <th className="pb-3 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {ledger.map((tx) => (
                    <tr key={tx.id} className="hover:bg-slate-50">
                      <td className="py-3 font-medium text-slate-900">
                        {tx.doc_no}
                      </td>
                      <td className="py-3 text-slate-600">{tx.doc_type}</td>
                      <td className="py-3 text-slate-700">
                        {tx.party_or_title}
                      </td>
                      <td className="py-3 font-semibold text-slate-900">
                        {formatMoney(tx.total_amount)}
                      </td>
                      <td className="py-3">
                        <span
                          className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${
                            tx.paid_or_status === "Paid" ||
                            tx.paid_or_status === "Recorded"
                              ? "bg-emerald-50 text-emerald-700"
                              : tx.paid_or_status === "Partial"
                              ? "bg-blue-50 text-blue-700"
                              : "bg-amber-50 text-amber-700"
                          }`}
                        >
                          {tx.paid_or_status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Low Stock Alert Panel */}
        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-base font-semibold text-slate-900">
              Low Stock Alerts
            </h3>
            <Link
              href="/inventory"
              className="text-xs font-medium text-rose-600 hover:underline"
            >
              Open Inventory →
            </Link>
          </div>

          {loading ? (
            <p className="text-sm text-slate-500 py-8 text-center">
              Checking stock levels...
            </p>
          ) : lowStockItems.length === 0 ? (
            <p className="text-sm text-slate-500 py-8 text-center">
              All products are above their reorder threshold.
            </p>
          ) : (
            <div className="space-y-4">
              {lowStockItems.slice(0, 5).map((item) => {
                const reorder = Number(item.reorder_level ?? 10);
                return (
                  <div
                    key={item.id}
                    className="rounded-lg border border-rose-100 bg-rose-50/50 p-3.5"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-500">
                        {item.sku}
                      </span>
                      <span className="text-xs font-bold text-rose-600">
                        {item.stock_qty} left (Min: {reorder})
                      </span>
                    </div>
                    <p className="mt-1 text-sm font-medium text-slate-900">
                      {item.name}
                    </p>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}