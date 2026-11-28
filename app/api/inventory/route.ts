import { NextRequest, NextResponse } from "next/server";
import { getDb, queryAll, runSql } from "../../../lib/db";

interface InventoryProductRow {
  id: number;
  sku: string;
  name: string;
  category: string;
  unit: string;
  cost_price: number;
  selling_price: number;
  stock_qty: number;
  reorder_level: number;
}

export async function GET() {
  try {
    const db = await getDb();
    const products = queryAll<InventoryProductRow>(
      db,
      `SELECT id, sku, name, category, unit, cost_price, selling_price, stock_qty, reorder_level
       FROM products
       ORDER BY name ASC, id DESC`
    );
    return NextResponse.json({ products });
  } catch (error) {
    console.error("GET /api/inventory error:", error);
    return NextResponse.json(
      { error: "Failed to load inventory." },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const productId = Number(body.product_id);
    const mode = String(body.mode || "add"); // "add" | "remove" | "set"
    const qty = parseInt(String(body.qty ?? "0"), 10);

    if (!productId || Number.isNaN(qty) || qty < 0) {
      return NextResponse.json(
        { error: "Please select a valid product and quantity." },
        { status: 400 }
      );
    }

    const db = await getDb();
    const existing = queryAll<InventoryProductRow>(
      db,
      "SELECT id, stock_qty FROM products WHERE id = ?",
      [productId]
    );

    if (existing.length === 0) {
      return NextResponse.json({ error: "Product not found." }, { status: 404 });
    }

    const currentQty = Number(existing[0].stock_qty) || 0;
    let nextQty = currentQty;

    if (mode === "add") {
      nextQty = currentQty + qty;
    } else if (mode === "remove") {
      if (qty > currentQty) {
        return NextResponse.json(
          { error: `Cannot remove ${qty}. Only ${currentQty} in stock.` },
          { status: 400 }
        );
      }
      nextQty = currentQty - qty;
    } else if (mode === "set") {
      nextQty = qty;
    } else {
      return NextResponse.json(
        { error: "Invalid adjustment mode." },
        { status: 400 }
      );
    }

    runSql(db, "UPDATE products SET stock_qty = ? WHERE id = ?", [
      nextQty,
      productId,
    ]);

    return NextResponse.json({ success: true, stock_qty: nextQty });
  } catch (error) {
    console.error("POST /api/inventory error:", error);
    return NextResponse.json(
      { error: "Failed to adjust stock." },
      { status: 500 }
    );
  }
}