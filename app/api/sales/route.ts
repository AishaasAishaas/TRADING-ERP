import { NextRequest, NextResponse } from "next/server";
import { getDb, queryAll, runSql, saveDb } from "@/lib/db";

interface SaleRow {
  id: number;
  invoice_no: string;
  customer_id: number | null;
  customer_name: string;
  sale_date: string;
  total_amount: number;
  paid_amount: number;
  status: string;
  notes: string | null;
  item_count: number;
}

interface SaleItemInput {
  product_id: number;
  qty: number;
  unit_price: number;
}

interface ProductStockRow {
  id: number;
  sku: string;
  name: string;
  unit: string;
  cost_price: number;
  selling_price: number;
  stock_qty: number;
  image_url?: string | null;
}

function buildCombinedNotes(body: Record<string, unknown>): string | null {
  const baseNotes = String(body.notes || "").trim();
  const refs: string[] = [];
  if (body.quotation_no) refs.push(`QTN: ${String(body.quotation_no).trim()}`);
  if (body.order_no) refs.push(`PO: ${String(body.order_no).trim()}`); if (body.delivery_note_no) refs.push(`DN: ${String(body.delivery_note_no).trim()}`);
  if (body.invoice_no && String(body.doc_type || "") !== "invoice") {
    refs.push(`INV: ${String(body.invoice_no).trim()}`); }  const refPrefix = refs.length > 0 ? `[${refs.join(" | ")}]` : "";
  const combined = [refPrefix, baseNotes].filter(Boolean).join(" ").trim();
  return combined || null;
}

export async function GET() {
  try {
    const db = await getDb();

    const sales = queryAll<SaleRow>(
      db,
      `SELECT
         s.id,
         s.invoice_no,
         s.customer_id,
         COALESCE(c.name, s.customer_name, 'Walk-in Customer') AS customer_name,
         s.sale_date,
         s.total_amount,
         s.paid_amount,
         s.status,
         s.notes,
         (SELECT COUNT(*) FROM sale_items si WHERE si.sale_id = s.id) AS item_count
       FROM sales s
       LEFT JOIN customers c ON c.id = s.customer_id
       ORDER BY s.id DESC`
    );

    const customers = queryAll<{ id: number; name: string }>(
      db,
      "SELECT id, name FROM customers ORDER BY name ASC"
    );

    const products = queryAll<ProductStockRow>(
      db,
      `SELECT id, sku, name, unit, cost_price, selling_price, stock_qty, image_url
       FROM products
       ORDER BY name ASC`
    );

    return NextResponse.json({ sales, customers, products });
  } catch (error) {
    console.error("GET /api/sales error:", error);
    return NextResponse.json(
      { error: "Failed to load sales data." },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const invoice_no = String(body.invoice_no || "").trim().toUpperCase();
    const customer_id = body.customer_id ? Number(body.customer_id) : null;
    const manual_customer_name = String(body.customer_name || "").trim();
    const sale_date = String(body.sale_date || "").trim();
    const paid_amount = Math.max(0, Number(body.paid_amount) || 0);
    // Always deduct stock on Sales Invoice creation, even when linked to a Delivery Note.
    const deductStockOnInvoice = true;
    const notes = buildCombinedNotes(body);
    const rawItems: SaleItemInput[] = Array.isArray(body.items)
      ? body.items
      : [];

    if (!invoice_no || !sale_date) {
      return NextResponse.json(
        { error: "Invoice No and Sale Date are required." },
        { status: 400 }
      );
    }

    const validItems = rawItems
      .map((item) => ({
        product_id: Number(item.product_id),
        qty: parseInt(String(item.qty), 10) || 0,
        unit_price: Math.max(0, Number(item.unit_price) || 0),
      }))
      .filter((item) => item.product_id > 0 && item.qty > 0);

    if (validItems.length === 0) {
      return NextResponse.json(
        { error: "Add at least one product with quantity greater than 0." },
        { status: 400 }
      );
    }

    const db = await getDb();

    const duplicate = queryAll<{ id: number }>(
      db,
      "SELECT id FROM sales WHERE invoice_no = ?",
      [invoice_no]
    );
    if (duplicate.length > 0) {
      return NextResponse.json(
        { error: `Sales Invoice "${invoice_no}" already exists.` },
        { status: 409 }
      );
    }

    let resolvedCustomerName = manual_customer_name;
    if (customer_id) {
      const custRows = queryAll<{ name: string }>(
        db,
        "SELECT name FROM customers WHERE id = ?",
        [customer_id]
      );
      if (custRows.length > 0) {
        resolvedCustomerName = custRows[0].name;
      }
    }
    if (!resolvedCustomerName) {
      resolvedCustomerName = "Walk-in Customer";
    }

    const productMap = new Map<number, ProductStockRow>();
    for (const item of validItems) {
      const prodRows = queryAll<ProductStockRow>(
        db,
        "SELECT id, sku, name, unit, cost_price, selling_price, stock_qty FROM products WHERE id = ?",
        [item.product_id]
      );
      if (prodRows.length === 0) {
        return NextResponse.json(
          { error: `Product ID ${item.product_id} not found.` },
          { status: 404 }
        );
      }
      const prod = prodRows[0];
      if (deductStockOnInvoice && Number(prod.stock_qty) < item.qty) {
        return NextResponse.json(
          {
            error: `Insufficient stock for ${prod.sku} (${prod.name}). Available: ${prod.stock_qty}${prod.unit}.`,
          },
          { status: 400 }
        );
      }
      productMap.set(item.product_id, prod);
    }

    const total_amount = validItems.reduce(
      (sum, item) => sum + item.qty * item.unit_price,
      0
    );

    if (paid_amount > total_amount + 0.001) {
      return NextResponse.json(
        { error: "Paid amount cannot exceed total invoice amount." },
        { status: 400 }
      );
    }

    let status = "Unpaid";
    if (paid_amount >= total_amount - 0.001 && total_amount > 0) {
      status = "Paid";
    } else if (paid_amount > 0) {
      status = "Partial";
    }

    db.run(
      `INSERT INTO sales (invoice_no, customer_id, customer_name, sale_date, total_amount, paid_amount, status, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        invoice_no,
        customer_id,
        resolvedCustomerName,
        sale_date,
        total_amount,
        paid_amount,
        status,
        notes,
      ]
    );

    const inserted = queryAll<{ id: number }>(
      db,
      "SELECT last_insert_rowid() AS id"
    );
    const saleId = Number(inserted[0]?.id);

    for (const item of validItems) {
      const prod = productMap.get(item.product_id)!;
      const lineTotal = item.qty * item.unit_price;
      const itemCost = Number(prod.cost_price) || 0;

      db.run(
        `INSERT INTO sale_items (sale_id, product_id, qty, unit_price, cost_price, line_total)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [saleId, item.product_id, item.qty, item.unit_price, itemCost, lineTotal]
      );

      if (deductStockOnInvoice) {
        db.run(
          `UPDATE products
           SET stock_qty = stock_qty - ?
           WHERE id = ?`,
          [item.qty, item.product_id]
        );
      }
    }

    saveDb(db);

    return NextResponse.json({ success: true, id: saleId }, { status: 201 });
  } catch (error) {
    console.error("POST /api/sales error:", error);
    return NextResponse.json(
      { error: "Failed to create sales invoice." },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const body = await req.json();
    const id = Number(body.id);
    const addPayment = Math.max(0, Number(body.add_payment) || 0);
    const creditAdjustment = Math.max(0, Number(body.credit_applied) || 0);

    if (!id || id <= 0) {
      return NextResponse.json(
        { error: "Invalid sales invoice ID." },
        { status: 400 }
      );
    }

    const db = await getDb();
    const rows = queryAll<{
      id: number;
      total_amount: number;
      paid_amount: number;
    }>(
      db,
      "SELECT id, total_amount, paid_amount FROM sales WHERE id = ?",
      [id]
    );

    if (rows.length === 0) {
      return NextResponse.json(
        { error: "Sales invoice not found." },
        { status: 404 }
      );
    }

    const current = rows[0];
    const totalAmount = Number(current.total_amount) || 0;
    const currentPaid = Number(current.paid_amount) || 0;
    const newPaid = Math.min(
      totalAmount,
      currentPaid + addPayment + creditAdjustment
    );

    let status = "Unpaid";
    if (newPaid >= totalAmount - 0.001 && totalAmount > 0) {
      status = "Paid";
    } else if (newPaid > 0) {
      status = "Partial";
    }

    db.run(
      `UPDATE sales
       SET paid_amount = ?, status = ?
       WHERE id = ?`,
      [newPaid, status, id]
    );
    saveDb(db);

    return NextResponse.json({
      success: true,
      id,
      paid_amount: newPaid,
      status,
    });
  } catch (error) {
    console.error("PATCH /api/sales error:", error);
    return NextResponse.json(
      { error: "Failed to update sales invoice payment." },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const id = Number(req.nextUrl.searchParams.get("id"));
    if (!id || id <= 0) {
      return NextResponse.json(
        { error: "Invalid sales invoice ID." },
        { status: 400 }
      );
    }

    const db = await getDb();

    const items = queryAll<{ product_id: number; qty: number }>(
      db,
      "SELECT product_id, qty FROM sale_items WHERE sale_id = ?",
      [id]
    );

    for (const item of items) {
      db.run(
        `UPDATE products
         SET stock_qty = stock_qty + ?
         WHERE id = ?`,
        [item.qty, item.product_id]
      );
    }

    db.run("DELETE FROM sale_items WHERE sale_id = ?", [id]);
    runSql(db, "DELETE FROM sales WHERE id = ?", [id]);
    saveDb(db);

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("DELETE /api/sales error:", error);
    return NextResponse.json(
      { error: "Failed to delete sales invoice." },
      { status: 500 }
    );
  }
}