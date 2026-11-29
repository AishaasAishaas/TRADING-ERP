// src/app/api/customers/route.ts
import { NextRequest, NextResponse } from "next/server";
import { getDb, queryAll, runSql, SqlJsDatabase } from "../../../lib/db";

interface CustomerRow {
  id: number;
  name: string;
  phone: string | null;
  email: string | null;
  address: string | null;
  tax_number: string | null;
  license_number: string | null;
  opening_balance: number;
  created_at: string | null;
}

function ensureCustomerColumns(db: SqlJsDatabase) {
  const columns = queryAll<{ name: string }>(db, "PRAGMA table_info(customers)");
  if (!columns.some((col) => col.name === "tax_number")) {
    runSql(db, "ALTER TABLE customers ADD COLUMN tax_number TEXT");
  }
  if (!columns.some((col) => col.name === "license_number")) {
    runSql(db, "ALTER TABLE customers ADD COLUMN license_number TEXT");
  }
}

export async function GET() {
  try {
    const db = await getDb();
    ensureCustomerColumns(db);

    const customers = queryAll<CustomerRow>(
      db,
      `SELECT id, name, phone, email, address, tax_number, license_number, opening_balance, created_at
       FROM customers
       ORDER BY id DESC`
    );

    return NextResponse.json({ customers });
  } catch (error) {
    console.error("GET /api/customers error:", error);
    const detail = error instanceof Error ? error.message : String(error);
    return NextResponse.json(
      { error: `Failed to load customers: ${detail}` },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const name = String(body.name || "").trim();
    const phone = body.phone ? String(body.phone).trim() : null;
    const email = body.email ? String(body.email).trim() : null;
    const address = body.address ? String(body.address).trim() : null;
    const tax_number = body.tax_number ? String(body.tax_number).trim() : null;
    const license_number = body.license_number
      ? String(body.license_number).trim()
      : null;
    const opening_balance = Number(body.opening_balance) || 0;

    if (!name) {
      return NextResponse.json(
        { error: "Customer name is required." },
        { status: 400 }
      );
    }

    const db = await getDb();
    ensureCustomerColumns(db);

    runSql(
      db,
      `INSERT INTO customers (name, phone, email, address, tax_number, license_number, opening_balance)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [name, phone, email, address, tax_number, license_number, opening_balance]
    );

    return NextResponse.json({ success: true }, { status: 201 });
  } catch (error) {
    console.error("POST /api/customers error:", error);
    const detail = error instanceof Error ? error.message : String(error);
    return NextResponse.json(
      { error: `Failed to create customer: ${detail}` },
      { status: 500 }
    );
  }
}

export async function PUT(req: NextRequest) {
  try {
    const body = await req.json();
    const id = Number(body.id);
    const name = String(body.name || "").trim();
    const phone = body.phone ? String(body.phone).trim() : null;
    const email = body.email ? String(body.email).trim() : null;
    const address = body.address ? String(body.address).trim() : null;
    const tax_number = body.tax_number ? String(body.tax_number).trim() : null;
    const license_number = body.license_number
      ? String(body.license_number).trim()
      : null;
    const opening_balance = Number(body.opening_balance) || 0;

    if (!id) {
      return NextResponse.json(
        { error: "Customer ID is required for update." },
        { status: 400 }
      );
    }

    if (!name) {
      return NextResponse.json(
        { error: "Customer name is required." },
        { status: 400 }
      );
    }

    const db = await getDb();
    ensureCustomerColumns(db);

    const existing = queryAll<{ id: number }>(
      db,
      "SELECT id FROM customers WHERE id = ?",
      [id]
    );
    if (existing.length === 0) {
      return NextResponse.json(
        { error: "Customer not found." },
        { status: 404 }
      );
    }

    runSql(
      db,
      `UPDATE customers
       SET name = ?, phone = ?, email = ?, address = ?, tax_number = ?, license_number = ?, opening_balance = ?
       WHERE id = ?`,
      [name, phone, email, address, tax_number, license_number, opening_balance, id]
    );

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("PUT /api/customers error:", error);
    const detail = error instanceof Error ? error.message : String(error);
    return NextResponse.json(
      { error: `Failed to update customer: ${detail}` },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const id = Number(req.nextUrl.searchParams.get("id"));
    if (!id) {
      return NextResponse.json(
        { error: "Invalid customer ID." },
        { status: 400 }
      );
    }

    const db = await getDb();
    ensureCustomerColumns(db);

    const existing = queryAll<{ id: number }>(
      db,
      "SELECT id FROM customers WHERE id = ?",
      [id]
    );
    if (existing.length === 0) {
      return NextResponse.json(
        { error: "Customer not found." },
        { status: 404 }
      );
    }

    runSql(db, "DELETE FROM customers WHERE id = ?", [id]);
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("DELETE /api/customers error:", error);
    const detail = error instanceof Error ? error.message : String(error);
    return NextResponse.json(
      { error: `Failed to delete customer: ${detail}` },
      { status: 500 }
    );
  }
}