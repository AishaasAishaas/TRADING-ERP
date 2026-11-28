import { NextRequest, NextResponse } from "next/server";
import { getDb, queryAll, runSql, saveDb } from "@/lib/db";

interface ExpenseRow {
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

export async function GET() {
  try {
    const db = await getDb();

    db.run(`
      CREATE TABLE IF NOT EXISTS expenses (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        expense_no TEXT UNIQUE NOT NULL,
        title TEXT NOT NULL,
        category TEXT NOT NULL DEFAULT 'Other',
        expense_date TEXT NOT NULL,
        amount REAL NOT NULL DEFAULT 0,
        payment_method TEXT NOT NULL DEFAULT 'Cash',
        notes TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      )
    `);

    const expenses = queryAll<ExpenseRow>(
      db,
      `SELECT id, expense_no, title, category, expense_date, amount, payment_method, notes, created_at
       FROM expenses
       ORDER BY expense_date DESC, id DESC`
    );

    return NextResponse.json({ expenses });
  } catch (error) {
    console.error("GET /api/expenses error:", error);
    return NextResponse.json(
      { error: "Failed to load expenses." },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const expense_no = String(body.expense_no || "").trim().toUpperCase();
    const title = String(body.title || "").trim();
    const category = String(body.category || "Other").trim();
    const expense_date = String(body.expense_date || "").trim();
    const amount = Number(body.amount) || 0;
    const payment_method = String(body.payment_method || "Cash").trim();
    const notes = String(body.notes || "").trim();

    if (!expense_no || !title || !expense_date || amount <= 0) {
      return NextResponse.json(
        {
          error:
            "Expense No, Title, Date, and an Amount greater than 0 are required.",
        },
        { status: 400 }
      );
    }

    const db = await getDb();

    db.run(`
      CREATE TABLE IF NOT EXISTS expenses (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        expense_no TEXT UNIQUE NOT NULL,
        title TEXT NOT NULL,
        category TEXT NOT NULL DEFAULT 'Other',
        expense_date TEXT NOT NULL,
        amount REAL NOT NULL DEFAULT 0,
        payment_method TEXT NOT NULL DEFAULT 'Cash',
        notes TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      )
    `);

    const dup = queryAll<{ id: number }>(
      db,
      "SELECT id FROM expenses WHERE expense_no = ?",
      [expense_no]
    );
    if (dup.length > 0) {
      return NextResponse.json(
        { error: `Expense No "${expense_no}" already exists.` },
        { status: 409 }
      );
    }

    db.run(
      `INSERT INTO expenses (expense_no, title, category, expense_date, amount, payment_method, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        expense_no,
        title,
        category,
        expense_date,
        amount,
        payment_method,
        notes || null,
      ]
    );

    saveDb(db);

    return NextResponse.json({ success: true }, { status: 201 });
  } catch (error) {
    console.error("POST /api/expenses error:", error);
    return NextResponse.json(
      { error: "Failed to create expense." },
      { status: 500 }
    );
  }
}

export async function PUT(req: NextRequest) {
  try {
    const body = await req.json();
    const id = Number(body.id);
    const expense_no = String(body.expense_no || "").trim().toUpperCase();
    const title = String(body.title || "").trim();
    const category = String(body.category || "Other").trim();
    const expense_date = String(body.expense_date || "").trim();
    const amount = Number(body.amount) || 0;
    const payment_method = String(body.payment_method || "Cash").trim();
    const notes = String(body.notes || "").trim();

    if (!id || !expense_no || !title || !expense_date || amount <= 0) {
      return NextResponse.json(
        {
          error:
            "Valid ID, Expense No, Title, Date, and Amount greater than 0 are required.",
        },
        { status: 400 }
      );
    }

    const db = await getDb();

    const dup = queryAll<{ id: number }>(
      db,
      "SELECT id FROM expenses WHERE expense_no = ? AND id != ?",
      [expense_no, id]
    );
    if (dup.length > 0) {
      return NextResponse.json(
        { error: `Another expense already uses No "${expense_no}".` },
        { status: 409 }
      );
    }

    runSql(
      db,
      `UPDATE expenses
       SET expense_no = ?, title = ?, category = ?, expense_date = ?, amount = ?, payment_method = ?, notes = ?
       WHERE id = ?`,
      [
        expense_no,
        title,
        category,
        expense_date,
        amount,
        payment_method,
        notes || null,
        id,
      ]
    );

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("PUT /api/expenses error:", error);
    return NextResponse.json(
      { error: "Failed to update expense." },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const id = Number(req.nextUrl.searchParams.get("id"));
    if (!id) {
      return NextResponse.json(
        { error: "Invalid expense ID." },
        { status: 400 }
      );
    }

    const db = await getDb();
    runSql(db, "DELETE FROM expenses WHERE id = ?", [id]);

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("DELETE /api/expenses error:", error);
    return NextResponse.json(
      { error: "Failed to delete expense." },
      { status: 500 }
    );
  }
}