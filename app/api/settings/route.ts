import fs from "node:fs";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";
import { getDb, queryAll, saveDb } from "@/lib/db";

interface SettingsRow {
  id: number;
  company_name: string;
  phone: string | null;
  email: string | null;
  address: string | null;
  currency: string;
  invoice_prefix: string;
  purchase_prefix: string;
}

const DEFAULT_SETTINGS: Omit<SettingsRow, "id"> = {
  company_name: "TradeFlow Trading",
  phone: "",
  email: "",
  address: "",
  currency: "AED",
  invoice_prefix: "INV-",
  purchase_prefix: "PUR-",
};

function ensureSettingsTable(db: Awaited<ReturnType<typeof getDb>>) {
  db.run(`
    CREATE TABLE IF NOT EXISTS app_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      company_name TEXT NOT NULL DEFAULT 'TradeFlow Trading',
      phone TEXT,
      email TEXT,
      address TEXT,
      currency TEXT NOT NULL DEFAULT 'AED',
      invoice_prefix TEXT NOT NULL DEFAULT 'INV-',
      purchase_prefix TEXT NOT NULL DEFAULT 'PUR-',
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    )
  `);

  const existing = queryAll<SettingsRow>(
    db,
    "SELECT * FROM app_settings WHERE id = 1"
  );
  if (existing.length === 0) {
    db.run(
      `INSERT INTO app_settings (id, company_name, phone, email, address, currency, invoice_prefix, purchase_prefix)
       VALUES (1, ?, ?, ?, ?, ?, ?, ?)`,
      [
        DEFAULT_SETTINGS.company_name,
        DEFAULT_SETTINGS.phone,
        DEFAULT_SETTINGS.email,
        DEFAULT_SETTINGS.address,
        DEFAULT_SETTINGS.currency,
        DEFAULT_SETTINGS.invoice_prefix,
        DEFAULT_SETTINGS.purchase_prefix,
      ]
    );
  }
}

function getDbFileStats() {
  const candidates = [
    path.join(process.cwd(), "tradeflow.db"),
    path.join(process.cwd(), "data", "tradeflow.db"),
  ];
  for (const filePath of candidates) {
    if (fs.existsSync(filePath)) {
      const stats = fs.statSync(filePath);
      return {
        exists: true,
        path: filePath,
        sizeBytes: stats.size,
        lastModified: stats.mtime.toISOString(),
      };
    }
  }
  return {
    exists: false,
    path: candidates[0],
    sizeBytes: 0,
    lastModified: null,
  };
}

export async function GET(req: NextRequest) {
  try {
    const isDownload = req.nextUrl.searchParams.get("download") === "1";
    const db = await getDb();
    ensureSettingsTable(db);
    saveDb(db);

    if (isDownload) {
      const binary = db.export();
      const buffer = Buffer.from(binary);
      const stamp = new Date().toISOString().slice(0, 10);
      return new NextResponse(buffer, {
        status: 200,
        headers: {
          "Content-Type": "application/octet-stream",
          "Content-Disposition": `attachment; filename="tradeflow-backup-${stamp}.db"`,
          "Content-Length": String(buffer.byteLength),
        },
      });
    }

    const settingsRows = queryAll<SettingsRow>(
      db,
      "SELECT * FROM app_settings WHERE id = 1"
    );
    const settings = settingsRows[0] || { id: 1, ...DEFAULT_SETTINGS };

    const countOf = (sql: string) => {
      try {
        const rows = queryAll<{ cnt: number }>(db, sql);
        return Number(rows[0]?.cnt) || 0;
      } catch {
        return 0;
      }
    };

    const stats = {
      products: countOf("SELECT COUNT(*) AS cnt FROM products"),
      suppliers: countOf("SELECT COUNT(*) AS cnt FROM suppliers"),
      customers: countOf("SELECT COUNT(*) AS cnt FROM customers"),
      purchases: countOf("SELECT COUNT(*) AS cnt FROM purchases"),
      sales: countOf("SELECT COUNT(*) AS cnt FROM sales"),
      payments: countOf("SELECT COUNT(*) AS cnt FROM payments"),
      expenses: countOf("SELECT COUNT(*) AS cnt FROM expenses"),
    };

    const dbFile = getDbFileStats();

    return NextResponse.json({ settings, stats, dbFile });
  } catch (error) {
    console.error("GET /api/settings error:", error);
    return NextResponse.json(
      { error: "Failed to load backup & settings." },
      { status: 500 }
    );
  }
}

export async function PUT(req: NextRequest) {
  try {
    const body = await req.json();
    const company_name =
      String(body.company_name || "").trim() || DEFAULT_SETTINGS.company_name;
    const phone = String(body.phone || "").trim();
    const email = String(body.email || "").trim();
    const address = String(body.address || "").trim();
    const currency = String(body.currency || "AED").trim().toUpperCase() || "AED";
    const invoice_prefix =
      String(body.invoice_prefix || "INV-").trim().toUpperCase() || "INV-";
    const purchase_prefix =
      String(body.purchase_prefix || "PUR-").trim().toUpperCase() || "PUR-";

    const db = await getDb();
    ensureSettingsTable(db);

    db.run(
      `UPDATE app_settings
       SET company_name = ?, phone = ?, email = ?, address = ?,
           currency = ?, invoice_prefix = ?, purchase_prefix = ?,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = 1`,
      [
        company_name,
        phone || null,
        email || null,
        address || null,
        currency,
        invoice_prefix,
        purchase_prefix,
      ]
    );

    saveDb(db);

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("PUT /api/settings error:", error);
    return NextResponse.json(
      { error: "Failed to save settings." },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const confirm = req.nextUrl.searchParams.get("confirm");
    if (confirm !== "RESET_ALL_DATA") {
      return NextResponse.json(
        { error: "Confirmation flag missing." },
        { status: 400 }
      );
    }

    const db = await getDb();
    ensureSettingsTable(db);

    const tablesToClear = [
      "sale_items",
      "sales",
      "purchase_items",
      "purchases",
      "payments",
      "expenses",
      "products",
      "customers",
      "suppliers",
    ];

    for (const table of tablesToClear) {
      try {
        db.run(`DELETE FROM ${table}`);
      } catch {
        // Ignore if a table hasn't been created yet
      }
    }

    saveDb(db);

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("DELETE /api/settings error:", error);
    return NextResponse.json(
      { error: "Failed to clear database records." },
      { status: 500 }
    );
  }
}