import { NextRequest, NextResponse } from "next/server";
import { getDb, queryAll, runSql } from "../../../lib/db";

interface ProductRow {
  id: number;
  sku: string;
  name: string;
  category: string;
  unit: string;
  cost_price: number;
  selling_price: number;
  stock_qty: number;
  reorder_level: number;
  image_url?: string | null;
}

function normalizeImageUrl(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  // Allow compact data URLs or safe relative/http(s) paths
  if (
    trimmed.startsWith("data:image/") ||
    trimmed.startsWith("/") ||
    trimmed.startsWith("https://") ||
    trimmed.startsWith("http://")
  ) {
    return trimmed;
  }
  return null;
}

export async function GET() {
  try {
    const db = await getDb();
    const products = queryAll<ProductRow>(
      db,
      "SELECT * FROM products ORDER BY id DESC"
    );
    return NextResponse.json({ products });
  } catch (error) {
    console.error("GET /api/products error:", error);
    return NextResponse.json(
      { error: "Failed to load products" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const sku = String(body.sku || "").trim().toUpperCase();
    const name = String(body.name || "").trim();
    const category = String(body.category || "General").trim();
    const unit = String(body.unit || "pcs").trim();
    const cost_price = Number(body.cost_price) || 0;
    const selling_price = Number(body.selling_price) || 0;
    const stock_qty = parseInt(String(body.stock_qty ?? 0), 10) || 0;
    const reorder_level = parseInt(String(body.reorder_level ?? 5), 10) || 5;
    const image_url = normalizeImageUrl(body.image_url);

    if (!sku || !name) {
      return NextResponse.json(
        { error: "SKU and Product Name are required." },
        { status: 400 }
      );
    }

    const db = await getDb();
    const existing = queryAll<{ id: number }>(
      db,
      "SELECT id FROM products WHERE sku = ?",
      [sku]
    );

    if (existing.length > 0) {
      return NextResponse.json(
        { error: `A product with SKU "${sku}" already exists.` },
        { status: 409 }
      );
    }

    runSql(
      db,
      `INSERT INTO products (sku, name, category, unit, cost_price, selling_price, stock_qty, reorder_level, image_url)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [sku, name, category, unit, cost_price, selling_price, stock_qty, reorder_level, image_url]
    );

    return NextResponse.json({ success: true }, { status: 201 });
  } catch (error) {
    console.error("POST /api/products error:", error);
    return NextResponse.json(
      { error: "Failed to create product" },
      { status: 500 }
    );
  }
}

export async function PUT(req: NextRequest) {
  try {
    const body = await req.json();
    const id = Number(body.id);
    const sku = String(body.sku || "").trim().toUpperCase();
    const name = String(body.name || "").trim();
    const category = String(body.category || "General").trim();
    const unit = String(body.unit || "pcs").trim();
    const stock_qty = parseInt(String(body.stock_qty ?? 0), 10) || 0;
    const reorder_level = parseInt(String(body.reorder_level ?? 5), 10) || 5;

    if (!id) {
      return NextResponse.json({ error: "Invalid product ID." }, { status: 400 });
    }

    if (!sku || !name) {
      return NextResponse.json(
        { error: "SKU and Product Name are required." },
        { status: 400 }
      );
    }

    const db = await getDb();
    const currentRows = queryAll<ProductRow>(
      db,
      "SELECT id, image_url FROM products WHERE id = ?",
      [id]
    );

    if (currentRows.length === 0) {
      return NextResponse.json({ error: "Product not found." }, { status: 404 });
    }

    const duplicate = queryAll<{ id: number }>(
      db,
      "SELECT id FROM products WHERE sku = ? AND id != ?",
      [sku, id]
    );

    if (duplicate.length > 0) {
      return NextResponse.json(
        { error: `Another product already uses SKU "${sku}".` },
        { status: 409 }
      );
    }

    const image_url =
      "image_url" in body
        ? normalizeImageUrl(body.image_url)
        : normalizeImageUrl(currentRows[0].image_url);

    runSql(
      db,
      `UPDATE products
       SET sku = ?, name = ?, category = ?, unit = ?, stock_qty = ?, reorder_level = ?, image_url = ?
       WHERE id = ?`,
      [sku, name, category, unit, stock_qty, reorder_level, image_url, id]
    );

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("PUT /api/products error:", error);
    return NextResponse.json(
      { error: "Failed to update product" },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const id = Number(req.nextUrl.searchParams.get("id"));
    if (!id) {
      return NextResponse.json({ error: "Invalid product ID" }, { status: 400 });
    }

    const db = await getDb();
    runSql(db, "DELETE FROM products WHERE id = ?", [id]);

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("DELETE /api/products error:", error);
    return NextResponse.json(
      { error: "Failed to delete product (it may be linked to existing transactions)." },
      { status: 400 }
    );
  }
}