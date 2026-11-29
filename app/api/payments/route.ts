// src/app/api/payments/route.ts
import { NextRequest, NextResponse } from "next/server";
import { getDb, queryAll, runSql, saveDb } from "@/lib/db";

interface PaymentRow {
  id: number;
  voucher_no: string;
  payment_type: "receipt" | "payment";
  party_type: "customer" | "supplier";
  party_id: number | null;
  party_name: string;
  reference_id: number | null;
  reference_invoice_no: string | null;
  payment_date: string;
  amount: number;
  method: string;
  notes: string | null;
}

function formatReferenceTag(
  allocationType: string,
  referenceLabel: string
): string | null {
  const cleanLabel = referenceLabel.trim();
  if (allocationType === "purchase_order") {
    return cleanLabel ? `PO ${cleanLabel}` : "Purchase Order";
  }
  if (allocationType === "on_account") {
    return "On Account";
  }
  return null;
}

export async function GET() {
  try {
    const db = await getDb();

    db.run(`
      CREATE TABLE IF NOT EXISTS payments (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        voucher_no TEXT UNIQUE NOT NULL,
        payment_type TEXT NOT NULL,
        party_type TEXT NOT NULL,
        party_id INTEGER,
        party_name TEXT NOT NULL,
        reference_id INTEGER,
        payment_date TEXT NOT NULL,
        amount REAL NOT NULL DEFAULT 0,
        method TEXT NOT NULL DEFAULT 'Cash',
        notes TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      )
    `);

    const payments = queryAll<PaymentRow>(
      db,
      `SELECT
         pay.id,
         pay.voucher_no,
         pay.payment_type,
         pay.party_type,
         pay.party_id,
         pay.party_name,
         pay.reference_id,
         CASE
           WHEN pay.party_type = 'customer' AND pay.reference_id IS NOT NULL
             THEN (SELECT invoice_no FROM sales WHERE id = pay.reference_id)
           WHEN pay.party_type = 'supplier' AND pay.reference_id IS NOT NULL
             THEN (SELECT invoice_no FROM purchases WHERE id = pay.reference_id)
           ELSE NULL
         END AS reference_invoice_no,
         pay.payment_date,
         pay.amount,
         pay.method,
         pay.notes
       FROM payments pay
       ORDER BY pay.id DESC`
    );

    const customers = queryAll<{ id: number; name: string }>(
      db,
      "SELECT id, name FROM customers ORDER BY name ASC"
    );

    const suppliers = queryAll<{ id: number; name: string }>(
      db,
      "SELECT id, name FROM suppliers ORDER BY name ASC"
    );

    const openSales = queryAll<{
      id: number;
      invoice_no: string;
      customer_id: number | null;
      customer_name: string;
      total_amount: number;
      paid_amount: number;
      status: string;
    }>(
      db,
      `SELECT
         s.id,
         s.invoice_no,
         s.customer_id,
         COALESCE(c.name, s.customer_name, 'Walk-in Customer') AS customer_name,
         s.total_amount,
         s.paid_amount,
         s.status
       FROM sales s
       LEFT JOIN customers c ON c.id = s.customer_id
       WHERE s.total_amount > s.paid_amount
       ORDER BY s.id DESC`
    );

    const openPurchases = queryAll<{
      id: number;
      invoice_no: string;
      supplier_id: number;
      supplier_name: string;
      total_amount: number;
      paid_amount: number;
      status: string;
    }>(
      db,
      `SELECT
         p.id,
         p.invoice_no,
         p.supplier_id,
         COALESCE(sup.name, 'Unknown Supplier') AS supplier_name,
         p.total_amount,
         p.paid_amount,
         p.status
       FROM purchases p
       LEFT JOIN suppliers sup ON sup.id = p.supplier_id
       WHERE p.total_amount > p.paid_amount
       ORDER BY p.id DESC`
    );

    return NextResponse.json({
      payments,
      customers,
      suppliers,
      openSales,
      openPurchases,
    });
  } catch (error) {
    console.error("GET /api/payments error:", error);
    return NextResponse.json(
      { error: "Failed to load payments and receipts." },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const voucher_no = String(body.voucher_no || "").trim().toUpperCase();
    const payment_type = body.payment_type === "payment" ? "payment" : "receipt";
    const party_type = payment_type === "receipt" ? "customer" : "supplier";
    const party_id = body.party_id ? Number(body.party_id) : null;
    const manual_party_name = String(body.party_name || "").trim();
    const reference_id = body.reference_id ? Number(body.reference_id) : null;
    const allocation_type = String(body.allocation_type || "invoice").trim();
    const reference_label = String(body.reference_label || "").trim();
    const payment_date = String(body.payment_date || "").trim();
    const amount = Number(body.amount) || 0;
    const credit_applied = Math.max(0, Number(body.credit_applied) || 0);
    const method = String(body.method || "Cash").trim();
    const rawNotes = String(body.notes || "").trim();

    if (!voucher_no || !payment_date || amount <= 0) {
      return NextResponse.json(
        {
          error:
            "Voucher No, Date, and an Amount greater than 0 are required.",
        },
        { status: 400 }
      );
    }

    const db = await getDb();

    const dup = queryAll<{ id: number }>(
      db,
      "SELECT id FROM payments WHERE voucher_no = ?",
      [voucher_no]
    );
    if (dup.length > 0) {
      return NextResponse.json(
        { error: `Voucher "${voucher_no}" already exists.` },
        { status: 409 }
      );
    }

    let resolvedPartyName = manual_party_name;
    let resolvedPartyId = party_id;

    if (reference_id) {
      if (payment_type === "receipt") {
        const saleRows = queryAll<{
          id: number;
          customer_id: number | null;
          customer_name: string;
          total_amount: number;
          paid_amount: number;
        }>(
          db,
          "SELECT id, customer_id, customer_name, total_amount, paid_amount FROM sales WHERE id = ?",
          [reference_id]
        );
        if (saleRows.length === 0) {
          return NextResponse.json(
            { error: "Linked sales invoice not found." },
            { status: 404 }
          );
        }
        const sale = saleRows[0];
        const effectivePaidBefore = Number(sale.paid_amount) + credit_applied;
        const due = Math.max(0, Number(sale.total_amount) - effectivePaidBefore);
        if (amount > due + 0.001) {
          return NextResponse.json(
            {
              error: `Receipt amount exceeds invoice balance due (${due.toFixed(2)}).`,
            },
            { status: 400 }
          );
        }

        const newPaid = Math.min(
          Number(sale.total_amount),
          effectivePaidBefore + amount
        );
        const newStatus =
          newPaid >= Number(sale.total_amount) - 0.001 ? "Paid" : "Partial";

        db.run(
          "UPDATE sales SET paid_amount = ?, status = ? WHERE id = ?",
          [newPaid, newStatus, sale.id]
        );

        if (!resolvedPartyId && sale.customer_id) {
          resolvedPartyId = sale.customer_id;
        }
        if (!resolvedPartyName) {
          resolvedPartyName = sale.customer_name || "Walk-in Customer";
        }
      } else {
        const purRows = queryAll<{
          id: number;
          supplier_id: number;
          total_amount: number;
          paid_amount: number;
        }>(
          db,
          "SELECT id, supplier_id, total_amount, paid_amount FROM purchases WHERE id = ?",
          [reference_id]
        );
        if (purRows.length === 0) {
          return NextResponse.json(
            { error: "Linked purchase bill not found." },
            { status: 404 }
          );
        }
        const purchase = purRows[0];
        const due = Number(purchase.total_amount) - Number(purchase.paid_amount);
        if (amount > due + 0.001) {
          return NextResponse.json(
            {
              error: `Payment amount exceeds purchase balance due (${due.toFixed(2)}).`,
            },
            { status: 400 }
          );
        }

        const newPaid = Number(purchase.paid_amount) + amount;
        const newStatus =
          newPaid >= Number(purchase.total_amount) - 0.001 ? "Paid" : "Partial";

        db.run(
          "UPDATE purchases SET paid_amount = ?, status = ? WHERE id = ?",
          [newPaid, newStatus, purchase.id]
        );

        if (!resolvedPartyId) {
          resolvedPartyId = purchase.supplier_id;
        }
      }
    }

    if (resolvedPartyId && !resolvedPartyName) {
      const table = party_type === "customer" ? "customers" : "suppliers";
      const partyRows = queryAll<{ name: string }>(
        db,
        `SELECT name FROM ${table} WHERE id = ?`,
        [resolvedPartyId]
      );
      if (partyRows.length > 0) {
        resolvedPartyName = partyRows[0].name;
      }
    }

    if (!resolvedPartyName) {
      resolvedPartyName =
        party_type === "customer" ? "Walk-in Customer" : "General Supplier";
    }

    const refTag = formatReferenceTag(allocation_type, reference_label);
    const combinedNotes =
      refTag && !rawNotes.includes(refTag)
        ? [refTag, rawNotes].filter(Boolean).join(" — ")
        : rawNotes || null;

    db.run(
      `INSERT INTO payments (
         voucher_no, payment_type, party_type, party_id, party_name,
         reference_id, payment_date, amount, method, notes
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        voucher_no,
        payment_type,
        party_type,
        resolvedPartyId,
        resolvedPartyName,
        reference_id,
        payment_date,
        amount,
        method,
        combinedNotes,
      ]
    );

    saveDb(db);

    return NextResponse.json({ success: true }, { status: 201 });
  } catch (error) {
    console.error("POST /api/payments error:", error);
    return NextResponse.json(
      { error: "Failed to record transaction." },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const id = Number(req.nextUrl.searchParams.get("id"));
    if (!id || id <= 0) {
      return NextResponse.json(
        { error: "Invalid voucher ID." },
        { status: 400 }
      );
    }

    const db = await getDb();
    const rows = queryAll<PaymentRow>(
      db,
      "SELECT * FROM payments WHERE id = ?",
      [id]
    );

    if (rows.length > 0) {
      const pay = rows[0];
      if (pay.reference_id) {
        if (pay.payment_type === "receipt") {
          const saleRows = queryAll<{
            id: number;
            total_amount: number;
            paid_amount: number;
          }>(
            db,
            "SELECT id, total_amount, paid_amount FROM sales WHERE id = ?",
            [pay.reference_id]
          );
          if (saleRows.length > 0) {
            const s = saleRows[0];
            const revertedPaid = Math.max(
              0,
              Number(s.paid_amount) - Number(pay.amount)
            );
            const revertedStatus =
              revertedPaid <= 0
                ? "Unpaid"
                : revertedPaid >= Number(s.total_amount)
                ? "Paid"
                : "Partial";
            db.run(
              "UPDATE sales SET paid_amount = ?, status = ? WHERE id = ?",
              [revertedPaid, revertedStatus, s.id]
            );
          }
        } else if (pay.payment_type === "payment") {
          const purRows = queryAll<{
            id: number;
            total_amount: number;
            paid_amount: number;
          }>(
            db,
            "SELECT id, total_amount, paid_amount FROM purchases WHERE id = ?",
            [pay.reference_id]
          );
          if (purRows.length > 0) {
            const p = purRows[0];
            const revertedPaid = Math.max(
              0,
              Number(p.paid_amount) - Number(pay.amount)
            );
            const revertedStatus =
              revertedPaid <= 0
                ? "Unpaid"
                : revertedPaid >= Number(p.total_amount)
                ? "Paid"
                : "Partial";
            db.run(
              "UPDATE purchases SET paid_amount = ?, status = ? WHERE id = ?",
              [revertedPaid, revertedStatus, p.id]
            );
          }
        }
      }
    }

    runSql(db, "DELETE FROM payments WHERE id = ?", [id]);
    saveDb(db);

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("DELETE /api/payments error:", error);
    return NextResponse.json(
      { error: "Failed to delete voucher." },
      { status: 500 }
    );
  }
}