import { NextRequest, NextResponse } from "next/server";
import { getDb, queryAll, runSql } from "../../../lib/db";

interface SupplierRow {
  id: number;
  name: string;
  phone: string | null;
  email: string | null;
  address: string | null;
  opening_balance: number;
  created_at: string | null;
}

export async function GET() {
  try {
    const db = await getDb();
    const suppliers = queryAll<SupplierRow>(
      db,
      `SELECT id, name, phone, email, address, opening_balance, created_at
       FROM suppliers
       ORDER BY id DESC`
    );
    return NextResponse.json({ suppliers });
  } catch (error) {
    console.error("GET /api/suppliers error:", error);
    return NextResponse.json(
      { error: "Failed to load suppliers." },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const name = String(body.name || "").trim();
    const phone = String(body.phone || "").trim();
    const email = String(body.email || "").trim();
    const address = String(body.address || "").trim();
    const opening_balance = Number(body.opening_balance) || 0;

    if (!name) {
      return NextResponse.json(
        { error: "Supplier Name is required." },
        { status: 400 }
      );
    }

    const db = await getDb();
    runSql(
      db,
      `INSERT INTO suppliers (name, phone, email, address, opening_balance)
       VALUES (?, ?, ?, ?, ?)`,
      [
        name,
        phone || null,
        email || null,
        address || null,
        opening_balance,
      ]
    );

    return NextResponse.json({ success: true }, { status: 201 });
  } catch (error) {
    console.error("POST /api/suppliers error:", error);
    return NextResponse.json(
      { error: "Failed to create supplier." },
      { status: 500 }
    );
  }
}

export async function PUT(req: NextRequest) {
  try {
    const body = await req.json();
    const id = Number(body.id);
    const name = String(body.name || "").trim();
    const phone = String(body.phone || "").trim();
    const email = String(body.email || "").trim();
    const address = String(body.address || "").trim();
    const opening_balance = Number(body.opening_balance) || 0;

    if (!id) {
      return NextResponse.json(
        { error: "Invalid supplier ID." },
        { status: 400 }
      );
    }

    if (!name) {
      return NextResponse.json(
        { error: "Supplier Name is required." },
        { status: 400 }
      );
    }

    const db = await getDb();
    runSql(
      db,
      `UPDATE suppliers
       SET name = ?, phone = ?, email = ?, address = ?, opening_balance = ?
       WHERE id = ?`,
      [name, phone || null, email || null, address || null, opening_balance, id]
    );

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("PUT /api/suppliers error:", error);
    return NextResponse.json(
      { error: "Failed to update supplier." },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const id = Number(req.nextUrl.searchParams.get("id"));
    if (!id) {
      return NextResponse.json(
        { error: "Invalid supplier ID." },
        { status: 400 }
      );
    }

    const db = await getDb();
    runSql(db, "DELETE FROM suppliers WHERE id = ?", [id]);

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("DELETE /api/suppliers error:", error);
    return NextResponse.json(
      {
        error:
          "Cannot delete supplier because they may be linked to existing purchases or payments.",
      },
      { status: 400 }
    );
  }
}