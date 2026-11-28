"use client";

import React, { useEffect, useState, useTransition } from "react";

interface AppSettings {
  id: number;
  company_name: string;
  phone: string | null;
  email: string | null;
  address: string | null;
  currency: string;
  invoice_prefix: string;
  purchase_prefix: string;
}

interface TableStats {
  products: number;
  suppliers: number;
  customers: number;
  purchases: number;
  sales: number;
  payments: number;
  expenses: number;
}

interface DbFileInfo {
  exists: boolean;
  path: string;
  sizeBytes: number;
  lastModified: string | null;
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

function formatBytes(bytes: number) {
  if (!bytes || bytes <= 0) return "0 KB";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export default function SettingsPage() {
  const [companyName, setCompanyName] = useState("TradeFlow Trading");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [address, setAddress] = useState("");
  const [currency, setCurrency] = useState("AED");
  const [invoicePrefix, setInvoicePrefix] = useState("INV-");
  const [purchasePrefix, setPurchasePrefix] = useState("PUR-");

  const [stats, setStats] = useState<TableStats>({
    products: 0,
    suppliers: 0,
    customers: 0,
    purchases: 0,
    sales: 0,
    payments: 0,
    expenses: 0,
  });

  const [dbFile, setDbFile] = useState<DbFileInfo>({
    exists: false,
    path: "tradeflow.db",
    sizeBytes: 0,
    lastModified: null,
  });

  const [resetConfirmText, setResetConfirmText] = useState("");
  const [loading, setLoading] = useState(true);
  const [isPending, startTransition] = useTransition();
  const [message, setMessage] = useState<string | null>(null);
  const [justSaved, setJustSaved] = useState(false);

  async function fetchSettings(silent = false) {
    if (!silent) setLoading(true);
    try {
      const res = await fetch("/api/settings", { cache: "no-store" });
      const data = await parseJsonSafe(res);
      if (res.ok) {
        const s: AppSettings | undefined = data.settings;
        if (s) {
          setCompanyName(s.company_name || "TradeFlow Trading");
          setPhone(s.phone || "");
          setEmail(s.email || "");
          setAddress(s.address || "");
          setCurrency(s.currency || "AED");
          setInvoicePrefix(s.invoice_prefix || "INV-");
          setPurchasePrefix(s.purchase_prefix || "PUR-");
        }
        if (data.stats) setStats(data.stats);
        if (data.dbFile) setDbFile(data.dbFile);
      }
    } catch (err) {
      console.error("Failed to load settings:", err);
    } finally {
      if (!silent) setLoading(false);
    }
  }

  useEffect(() => {
    fetchSettings(false);
  }, []);

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    setMessage(null);
    setJustSaved(false);

    startTransition(async () => {
      try {
        const res = await fetch("/api/settings", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            company_name: companyName.trim(),
            phone: phone.trim(),
            email: email.trim(),
            address: address.trim(),
            currency: currency.trim().toUpperCase(),
            invoice_prefix: invoicePrefix.trim().toUpperCase(),
            purchase_prefix: purchasePrefix.trim().toUpperCase(),
          }),
        });

        const data = await parseJsonSafe(res);
        if (!res.ok) {
          setMessage(data.error || "Failed to save settings.");
          return;
        }

        await fetchSettings(true);
        setJustSaved(true);
        setMessage("Settings saved — currency and prefixes updated.");
      } catch (err) {
        console.error("Error saving settings:", err);
        setMessage(
          err instanceof Error ? err.message : "Error while saving settings."
        );
      }
    });
  }

  function handleDownloadBackup() {
    window.location.href = "/api/settings?download=1";
  }

  async function handleResetDatabase(e: React.FormEvent) {
    e.preventDefault();
    if (resetConfirmText !== "RESET") {
      setMessage('Type "RESET" in the box to confirm clearing all data.');
      return;
    }

    setMessage(null);
    setJustSaved(false);
    startTransition(async () => {
      try {
        const res = await fetch("/api/settings?confirm=RESET_ALL_DATA", {
          method: "DELETE",
        });
        const data = await parseJsonSafe(res);
        if (!res.ok) {
          setMessage(data.error || "Failed to reset database.");
          return;
        }

        setResetConfirmText("");
        await fetchSettings(true);
        setMessage(
          "All operational records have been cleared. Company settings were kept."
        );
      } catch (err) {
        console.error("Error resetting database:", err);
        setMessage(
          err instanceof Error ? err.message : "Error while resetting database."
        );
      }
    });
  }

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      {/* Header */}
      <div>
        <h2 className="text-2xl font-bold text-slate-900">
          Backup & Settings
        </h2>
        <p className="text-sm text-slate-500">
          Configure business profile details, download SQLite database backups, and manage local storage
        </p>
      </div>

      {/* Status Banner */}
      {message && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-sm font-medium text-emerald-900 shadow-2xs flex items-center justify-between transition-opacity duration-200">
          <span>{message}</span>
          <button
            type="button"
            onClick={() => {
              setMessage(null);
              setJustSaved(false);
            }}
            className="text-xs text-emerald-700 hover:text-emerald-950 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Business & Document Settings Form */}
      <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
        <h3 className="text-base font-semibold text-slate-900 mb-4">
          Business Profile & Document Prefixes
        </h3>

        {loading ? (
          <p className="text-sm text-slate-500 py-6 text-center">
            Loading settings...
          </p>
        ) : (
          <form
            onSubmit={handleSaveSettings}
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4"
          >
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Company / Trading Name *
              </label>
              <input
                required
                value={companyName}
                onChange={(e) => {
                  setCompanyName(e.target.value);
                  setJustSaved(false);
                }}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Currency Code
              </label>
              <input
                value={currency}
                onChange={(e) => {
                  setCurrency(e.target.value);
                  setJustSaved(false);
                }}
                placeholder="AED"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Phone
              </label>
              <input
                value={phone}
                onChange={(e) => {
                  setPhone(e.target.value);
                  setJustSaved(false);
                }}
                placeholder="+971 6 000 0000"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Email
              </label>
              <input
                type="email"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  setJustSaved(false);
                }}
                placeholder="info@company.com"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Address
              </label>
              <input
                value={address}
                onChange={(e) => {
                  setAddress(e.target.value);
                  setJustSaved(false);
                }}
                placeholder="Sharjah, UAE"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Sales Invoice Prefix
              </label>
              <input
                value={invoicePrefix}
                onChange={(e) => {
                  setInvoicePrefix(e.target.value);
                  setJustSaved(false);
                }}
                placeholder="INV-"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Purchase Bill Prefix
              </label>
              <input
                value={purchasePrefix}
                onChange={(e) => {
                  setPurchasePrefix(e.target.value);
                  setJustSaved(false);
                }}
                placeholder="PUR-"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2 lg:col-span-3 flex items-center justify-end gap-3 pt-3 border-t border-slate-100">
              {justSaved && (
                <span className="text-xs font-semibold text-emerald-700">
                  Saved ✓
                </span>
              )}
              <button
                type="submit"
                disabled={isPending}
                className="rounded-lg bg-emerald-600 px-5 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60 transition cursor-pointer"
              >
                {isPending ? "Saving..." : "Save Settings"}
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Database Backup & Record Counts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs space-y-4">
          <h3 className="text-base font-semibold text-slate-900">
            Local SQLite Database Backup
          </h3>
          <p className="text-sm text-slate-500">
            Export a full copy of your offline <code className="text-slate-800 font-semibold">tradeflow.db</code> file so you can archive it or move it safely.
          </p>

          <div className="rounded-lg bg-slate-50 border border-slate-200 p-4 space-y-2 text-xs">
            <div className="flex justify-between gap-4">
              <span className="text-slate-500">Database File:</span>
              <span className="font-mono text-slate-800 break-all text-right">
                {dbFile.path}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">File Size:</span>
              <span className="font-semibold text-slate-900">
                {formatBytes(dbFile.sizeBytes)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Last Updated:</span>
              <span className="font-medium text-slate-700">
                {dbFile.lastModified
                  ? new Date(dbFile.lastModified).toLocaleString()
                  : "In-memory / New"}
              </span>
            </div>
          </div>

          <div className="pt-1">
            <button
              type="button"
              onClick={handleDownloadBackup}
              className="rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 transition cursor-pointer"
            >
              Download Database Backup (.db)
            </button>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs space-y-4">
          <h3 className="text-base font-semibold text-slate-900">
            Stored Records Overview
          </h3>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-sm">
            <div className="rounded-lg border border-slate-100 bg-slate-50 p-3">
              <p className="text-xs text-slate-400">Products</p>
              <p className="mt-1 text-lg font-bold text-slate-900">
                {stats.products}
              </p>
            </div>
            <div className="rounded-lg border border-slate-100 bg-slate-50 p-3">
              <p className="text-xs text-slate-400">Suppliers</p>
              <p className="mt-1 text-lg font-bold text-slate-900">
                {stats.suppliers}
              </p>
            </div>
            <div className="rounded-lg border border-slate-100 bg-slate-50 p-3">
              <p className="text-xs text-slate-400">Customers</p>
              <p className="mt-1 text-lg font-bold text-slate-900">
                {stats.customers}
              </p>
            </div>
            <div className="rounded-lg border border-slate-100 bg-slate-50 p-3">
              <p className="text-xs text-slate-400">Purchases</p>
              <p className="mt-1 text-lg font-bold text-slate-900">
                {stats.purchases}
              </p>
            </div>
            <div className="rounded-lg border border-slate-100 bg-slate-50 p-3">
              <p className="text-xs text-slate-400">Sales Invoices</p>
              <p className="mt-1 text-lg font-bold text-slate-900">
                {stats.sales}
              </p>
            </div>
            <div className="rounded-lg border border-slate-100 bg-slate-50 p-3">
              <p className="text-xs text-slate-400">Expenses</p>
              <p className="mt-1 text-lg font-bold text-slate-900">
                {stats.expenses}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Danger Zone: Clear Test / Operational Data */}
      <div className="rounded-xl border border-rose-200 bg-white p-6 shadow-xs space-y-3">
        <h3 className="text-base font-semibold text-rose-700">
          Danger Zone — Clear Operational Records
        </h3>
        <p className="text-xs text-slate-500">
          Download a backup first if you want to keep your data. Clearing records removes products, stock, suppliers, customers, purchases, sales, vouchers, and expenses while keeping your business profile settings.
        </p>

        <form
          onSubmit={handleResetDatabase}
          className="flex flex-col sm:flex-row sm:items-center gap-3 pt-1"
        >
          <input
            value={resetConfirmText}
            onChange={(e) => setResetConfirmText(e.target.value)}
            placeholder='Type "RESET" to confirm'
            className="rounded-lg border border-rose-300 px-3 py-2 text-sm focus:border-rose-500 focus:outline-none sm:w-56"
          />
          <button
            type="submit"
            disabled={isPending || resetConfirmText !== "RESET"}
            className="rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-40 transition cursor-pointer"
          >
            {isPending ? "Clearing..." : "Clear All Records"}
          </button>
        </form>
      </div>
    </div>
  );
}