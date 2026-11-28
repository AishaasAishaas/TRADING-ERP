"use client";

import { useEffect, useState } from "react";

export interface BusinessSettings {
  company_name: string;
  phone: string;
  email: string;
  address: string;
  currency: string;
  invoice_prefix: string;
  purchase_prefix: string;
}

const DEFAULT_BUSINESS_SETTINGS: BusinessSettings = {
  company_name: "",
  phone: "",
  email: "",
  address: "",
  currency: "AED",
  invoice_prefix: "INV-",
  purchase_prefix: "PUR-",
};

export function useAppSettings() {
  const [settings, setSettings] = useState<BusinessSettings>(
    DEFAULT_BUSINESS_SETTINGS
  );
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    fetch("/api/settings", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data?.settings) {
          setSettings({
            company_name: data.settings.company_name || "",
            phone: data.settings.phone || "",
            email: data.settings.email || "",
            address: data.settings.address || "",
            currency: data.settings.currency || "AED",
            invoice_prefix: data.settings.invoice_prefix || "INV-",
            purchase_prefix: data.settings.purchase_prefix || "PUR-",
          });
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  function formatMoney(amount: number | string | null | undefined): string {
    const num = Number(amount);
    const safe = Number.isFinite(num) ? num : 0;
    return `${settings.currency} ${safe.toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;
  }

  return { settings, loading, formatMoney };
}