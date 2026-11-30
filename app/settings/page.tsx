"use client";

import React, { useEffect, useState, useTransition } from "react";

export type TaxMode = "with_tax" | "without_tax" | "optional";

export interface AppSettings {
  id: number;
  company_name: string;
  phone: string | null;
  email: string | null;
  address: string | null;
  currency: string;
  invoice_prefix: string;
  purchase_prefix: string;
  logo_url?: string | null;
  tax_mode?: TaxMode;
  tax_label?: string;
  default_tax_rate?: number;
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

interface ExtraTaxSettings {
  tax_mode: TaxMode;
  tax_label: string;
  default_tax_rate: number;
}

const LOGO_STORAGE_KEY = "tradeflow_company_logo_v1";
const EXTRA_SETTINGS_STORAGE_KEY = "tradeflow_extra_settings_v1";

function readStoredLogo(): string {
  if (typeof window === "undefined") return "";
  try {
    return window.localStorage.getItem(LOGO_STORAGE_KEY) || "";
  } catch {
    return "";
  }
}

function writeStoredLogo(dataUrl: string) {
  if (typeof window === "undefined") return;
  try {
    if (dataUrl) {
      window.localStorage.setItem(LOGO_STORAGE_KEY, dataUrl);
    } else {
      window.localStorage.removeItem(LOGO_STORAGE_KEY);
    }
  } catch (err) {
    console.error("Failed to persist company logo:", err);
  }
}

function readStoredExtraSettings(): ExtraTaxSettings {
  if (typeof window === "undefined") {
    return { tax_mode: "optional", tax_label: "VAT", default_tax_rate: 5 };
  }
  try {
    const raw = window.localStorage.getItem(EXTRA_SETTINGS_STORAGE_KEY);
    if (!raw) {
      return { tax_mode: "optional", tax_label: "VAT", default_tax_rate: 5 };
    }
    const parsed = JSON.parse(raw);
    const mode: TaxMode =
      parsed.tax_mode === "with_tax" ||
      parsed.tax_mode === "without_tax" ||
      parsed.tax_mode === "optional"
        ? parsed.tax_mode
        : "optional";
    const label =
      typeof parsed.tax_label === "string" && parsed.tax_label.trim()
        ? parsed.tax_label.trim()
        : "VAT";
    const rate =
      typeof parsed.default_tax_rate === "number" &&
      !Number.isNaN(parsed.default_tax_rate)
        ? parsed.default_tax_rate
        : parseFloat(parsed.default_tax_rate) || 5;
    return { tax_mode: mode, tax_label: label, default_tax_rate: rate };
  } catch {
    return { tax_mode: "optional", tax_label: "VAT", default_tax_rate: 5 };
  }
}

function writeStoredExtraSettings(extra: ExtraTaxSettings) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      EXTRA_SETTINGS_STORAGE_KEY,
      JSON.stringify(extra)
    );
  } catch (err) {
    console.error("Failed to persist tax settings:", err);
  }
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
  const [logoUrl, setLogoUrl] = useState("");
  const [taxMode, setTaxMode] = useState<TaxMode>("optional");
  const [taxLabel, setTaxLabel] = useState("VAT");
  const [defaultTaxRate, setDefaultTaxRate] = useState("5");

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

  const [loading, setLoading] = useState(true);
  const [isPending, startTransition] = useTransition();
  const [message, setMessage] = useState<string | null>(null);
  const [justSaved, setJustSaved] = useState(false);

  async function fetchSettings(silent = false) {
    if (!silent) setLoading(true);
    try {
      const localLogo = readStoredLogo();
      const localExtra = readStoredExtraSettings();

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

          const resolvedLogo = s.logo_url || localLogo || "";
          setLogoUrl(resolvedLogo);
          if (resolvedLogo) writeStoredLogo(resolvedLogo);

          const resolvedMode: TaxMode =
            s.tax_mode === "with_tax" ||
            s.tax_mode === "without_tax" ||
            s.tax_mode === "optional"
              ? s.tax_mode
              : localExtra.tax_mode;
          const resolvedLabel =
            typeof s.tax_label === "string" && s.tax_label.trim()
              ? s.tax_label.trim()
              : localExtra.tax_label;
          const resolvedRate =
            typeof s.default_tax_rate === "number" &&
            !Number.isNaN(s.default_tax_rate)
              ? s.default_tax_rate
              : localExtra.default_tax_rate;

          setTaxMode(resolvedMode);
          setTaxLabel(resolvedLabel);
          setDefaultTaxRate(String(resolvedRate));
        } else {
          setLogoUrl(localLogo);
          setTaxMode(localExtra.tax_mode);
          setTaxLabel(localExtra.tax_label);
          setDefaultTaxRate(String(localExtra.default_tax_rate));
        }
        if (data.stats) setStats(data.stats);
        if (data.dbFile) setDbFile(data.dbFile);
      } else {
        setLogoUrl(localLogo);
        setTaxMode(localExtra.tax_mode);
        setTaxLabel(localExtra.tax_label);
        setDefaultTaxRate(String(localExtra.default_tax_rate));
      }
    } catch (err) {
      console.error("Failed to load settings:", err);
      const localLogo = readStoredLogo();
      const localExtra = readStoredExtraSettings();
      setLogoUrl(localLogo);
      setTaxMode(localExtra.tax_mode);
      setTaxLabel(localExtra.tax_label);
      setDefaultTaxRate(String(localExtra.default_tax_rate));
    } finally {
      if (!silent) setLoading(false);
    }
  }

  useEffect(() => {
    fetchSettings(false);
  }, []);

  function handleLogoFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith("image/")) {
      setMessage("Please select a valid image file (PNG, JPG, WEBP, or SVG).");
      return;
    }

    if (file.size > 2 * 1024 * 1024) {
      setMessage("Logo image must be 2 MB or smaller.");
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      setLogoUrl(result);
      writeStoredLogo(result);
      setJustSaved(false);
      setMessage("Company logo loaded — click Save Settings to confirm.");
    };
    reader.readAsDataURL(file);
  }

  function handleRemoveLogo() {
    setLogoUrl("");
    writeStoredLogo("");
    setJustSaved(false);
    setMessage("Company logo removed — click Save Settings to confirm.");
  }

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    setMessage(null);
    setJustSaved(false);

    const cleanTaxLabel = taxLabel.trim() || "VAT";
    const parsedTaxRate = Math.max(0, parseFloat(defaultTaxRate) || 0);

    writeStoredLogo(logoUrl);
    writeStoredExtraSettings({
      tax_mode: taxMode,
      tax_label: cleanTaxLabel,
      default_tax_rate: parsedTaxRate,
    });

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
            logo_url: logoUrl || null,
            tax_mode: taxMode,
            tax_label: cleanTaxLabel,
            default_tax_rate: parsedTaxRate,
          }),
        });

        const data = await parseJsonSafe(res);
        if (!res.ok) {
          setMessage(data.error || "Failed to save settings.");
          return;
        }

        await fetchSettings(true);
        setJustSaved(true);
        setMessage(
          "Settings saved — logo, currency, tax details, and prefixes updated."
        );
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

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      {/* Header */}
      <div>
        <h2 className="text-2xl font-bold text-slate-900">
          Backup & Settings
        </h2>
        <p className="text-sm text-slate-500">
          Configure business profile details, company logo, tax preferences, download SQLite database backups, and manage local storage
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
          Business Profile, Logo & Document Prefixes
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
            {/* Company Logo Upload (Left-aligned button next to logo box) */}
            <div className="sm:col-span-2 lg:col-span-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
              <div className="flex flex-wrap items-center gap-4">
                {logoUrl ? (
                  <img
                    src={logoUrl}
                    alt={`${companyName} logo`}
                    className="h-16 w-16 rounded-xl border border-slate-200 bg-white object-contain p-1.5 shrink-0"
                  />
                ) : (
                  <div className="flex h-16 w-16 items-center justify-center rounded-xl border border-dashed border-slate-300 bg-white text-[11px] font-medium text-slate-400 shrink-0">
                    No Logo
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2.5">
                  <label className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 transition cursor-pointer">
                    Upload Logo
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleLogoFileChange}
                      className="sr-only"
                    />
                  </label>

                  {logoUrl && (
                    <button
                      type="button"
                      onClick={handleRemoveLogo}
                      className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100 transition cursor-pointer"
                    >
                      Remove
                    </button>
                  )}
                </div>
              </div>

              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-700">
                  Company Logo (Invoices, Quotations & Purchase Orders)
                </p>
                <p className="text-xs text-slate-500 mt-0.5">
                  Upload PNG, JPG, or WEBP up to 2 MB. Appears on your printed/viewed sales documents.
                </p>
              </div>
            </div>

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

            {/* Invoice Tax Mode, Tax Name & Tax Percentage (Type Only) */}
            <div className="sm:col-span-2 lg:col-span-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-4">
              <div>
                <h4 className="text-xs font-bold uppercase tracking-wide text-slate-700">
                  Tax Type, Percentage & Invoice Behavior
                </h4>
                <p className="text-xs text-slate-500 mt-0.5">
                  Type your tax name (such as VAT or Sales Tax) and tax percentage, then choose how invoices handle tax.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Tax Name / Label
                  </label>
                  <input
                    value={taxLabel}
                    onChange={(e) => {
                      setTaxLabel(e.target.value);
                      setJustSaved(false);
                    }}
                    placeholder="e.g. VAT or Sales Tax"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Tax Percentage (%)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={defaultTaxRate}
                    onChange={(e) => {
                      setDefaultTaxRate(e.target.value);
                      setJustSaved(false);
                    }}
                    placeholder="5"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1">
                {(
                  [
                    {
                      value: "with_tax" as TaxMode,
                      title: "Invoices With Tax",
                      desc: `Apply ${taxLabel.trim() || "VAT"} (${
                        parseFloat(defaultTaxRate) || 0
                      }%) on invoices by default.`,
                    },
                    {
                      value: "without_tax" as TaxMode,
                      title: "Invoices Without Tax",
                      desc: "Keep invoices tax-free (0%) by default.",
                    },
                    {
                      value: "optional" as TaxMode,
                      title: "Optional While Making Invoice",
                      desc: `Let users toggle ${
                        taxLabel.trim() || "VAT"
                      } and rate when creating an invoice.`,
                    },
                  ] as const
                ).map((opt) => {
                  const selected = taxMode === opt.value;
                  return (
                    <label
                      key={opt.value}
                      className={`flex items-start gap-2.5 rounded-lg border p-3 text-xs transition cursor-pointer ${
                        selected
                          ? "border-emerald-500 bg-emerald-50/60 text-slate-900"
                          : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                      }`}
                    >
                      <input
                        type="radio"
                        name="tax_mode"
                        value={opt.value}
                        checked={selected}
                        onChange={() => {
                          setTaxMode(opt.value);
                          setJustSaved(false);
                        }}
                        className="mt-0.5 h-4 w-4 text-emerald-600 focus:ring-emerald-500"
                      />
                      <div>
                        <div className="font-semibold text-slate-900">
                          {opt.title}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          {opt.desc}
                        </div>
                      </div>
                    </label>
                  );
                })}
              </div>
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
    </div>
  );
}