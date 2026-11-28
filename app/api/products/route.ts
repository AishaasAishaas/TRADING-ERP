import { NextRequest, NextResponse } from "next/server";
import { getDb, queryAll, runSql } from "../../../lib/db";

interface ProductVariant {
  id?: string;
  label: string;
  attributes?: Record<string, string>;
  sku: string;
  barcode: string | null;
  stock_qty: number;
  reorder_level: number;
}

interface VariationGroup {
  name: string;
  values: string[];
}

interface ProductRow {
  id: number;
  sku: string;
  barcode?: string | null;
  name: string;
  category: string;
  unit: string;
  is_variable?: number | boolean | null;
  variation_groups_json?: string | null;
  variants_json?: string | null;
  cost_price: number;
  selling_price: number;
  stock_qty: number;
  reorder_level: number;
  image_url?: string | null;
}

let schemaEnsured = false;

async function ensureProductColumns() {
  if (schemaEnsured) return;
  const db = await getDb();
  const columns = queryAll<{ name: string }>(db, "PRAGMA table_info(products)");
  const existing = new Set(columns.map((c) => c.name.toLowerCase()));

  if (!existing.has("barcode")) {
    runSql(db, "ALTER TABLE products ADD COLUMN barcode TEXT");
  }
  if (!existing.has("is_variable")) {
    runSql(
      db,
      "ALTER TABLE products ADD COLUMN is_variable INTEGER NOT NULL DEFAULT 0"
    );
  }
  if (!existing.has("variation_groups_json")) {
    runSql(db, "ALTER TABLE products ADD COLUMN variation_groups_json TEXT");
  }
  if (!existing.has("variants_json")) {
    runSql(db, "ALTER TABLE products ADD COLUMN variants_json TEXT");
  }

  schemaEnsured = true;
}

function normalizeImageUrl(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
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

function normalizeBarcode(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  return trimmed ? trimmed : null;
}

function normalizeVariationGroups(raw: unknown): VariationGroup[] {
  if (!Array.isArray(raw)) return [];
  const result: VariationGroup[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    const name = typeof obj.name === "string" ? obj.name.trim() : "";
    const values = Array.isArray(obj.values)
      ? Array.from(
          new Set(
            obj.values
              .map((v) => (typeof v === "string" ? v.trim() : String(v ?? "").trim()))
              .filter(Boolean)
          )
        )
      : [];
    if (name && values.length > 0) {
      result.push({ name, values });
    }
  }
  return result;
}

function normalizeVariants(
  raw: unknown,
  parentSku: string,
  defaultReorder: number,
  preserveStock: boolean
): ProductVariant[] {
  if (!Array.isArray(raw)) return [];
  const list: ProductVariant[] = [];
  raw.forEach((item, idx) => {
    if (!item || typeof item !== "object") return;
    const obj = item as Record<string, unknown>;
    const label = typeof obj.label === "string" ? obj.label.trim() : "";
    if (!label) return;

    const rawSku = typeof obj.sku === "string" ? obj.sku.trim().toUpperCase() : "";
    const vSku = rawSku || `${parentSku}-V${idx + 1}`;
    const vBarcode = normalizeBarcode(obj.barcode);
    const vStock = preserveStock
      ? parseInt(String(obj.stock_qty ?? 0), 10) || 0
      : 0;
    const vReorder =
      obj.reorder_level !== undefined && obj.reorder_level !== null
        ? parseInt(String(obj.reorder_level), 10) || 0
        : defaultReorder;

    const attributes: Record<string, string> = {};
    if (obj.attributes && typeof obj.attributes === "object") {
      for (const [k, val] of Object.entries(
        obj.attributes as Record<string, unknown>
      )) {
        if (k.trim() && val !== undefined && val !== null) {
          attributes[k.trim()] = String(val).trim();
        }
      }
    }

    list.push({
      id:
        typeof obj.id === "string" && obj.id.trim()
          ? obj.id.trim()
          : `${vSku}-${idx + 1}`,
      label,
      attributes,
      sku: vSku,
      barcode: vBarcode,
      stock_qty: vStock,
      reorder_level: vReorder,
    });
  });
  return list;
}

function serializeProduct(row: ProductRow) {
  let variation_groups: VariationGroup[] = [];
  let variants: ProductVariant[] = [];

  if (row.variation_groups_json) {
    try {
      const parsed = JSON.parse(row.variation_groups_json);
      variation_groups = normalizeVariationGroups(parsed);
    } catch {
      variation_groups = [];
    }
  }

  if (row.variants_json) {
    try {
      const parsed = JSON.parse(row.variants_json);
      variants = normalizeVariants(
        parsed,
        row.sku,
        row.reorder_level ?? 5,
        true
      );
    } catch {
      variants = [];
    }
  }

  const is_variable = Boolean(row.is_variable) || variants.length > 0;

  return {
    ...row,
    barcode: normalizeBarcode(row.barcode),
    is_variable,
    variation_groups,
    variants,
  };
}

export async function GET() {
  try {
    await ensureProductColumns();
    const db = await getDb();
    const rows = queryAll<ProductRow>(
      db,
      "SELECT * FROM products ORDER BY id DESC"
    );
    const products = rows.map(serializeProduct);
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
    await ensureProductColumns();
    const body = await req.json();
    const sku = String(body.sku || "").trim().toUpperCase();
    const barcode = normalizeBarcode(body.barcode);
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

    const variation_groups = normalizeVariationGroups(body.variation_groups);
    const variants = normalizeVariants(
      body.variants,
      sku,
      reorder_level,
      false
    );
    const is_variable = Boolean(body.is_variable) || variants.length > 0;

    runSql(
      db,
      `INSERT INTO products (
        sku, barcode, name, category, unit,
        is_variable, variation_groups_json, variants_json,
        cost_price, selling_price, stock_qty, reorder_level, image_url
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        sku,
        barcode,
        name,
        category,
        unit,
        is_variable ? 1 : 0,
        JSON.stringify(variation_groups),
        JSON.stringify(variants),
        cost_price,
        selling_price,
        stock_qty,
        reorder_level,
        image_url,
      ]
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
    await ensureProductColumns();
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
      "SELECT * FROM products WHERE id = ?",
      [id]
    );

    if (currentRows.length === 0) {
      return NextResponse.json({ error: "Product not found." }, { status: 404 });
    }

    const current = currentRows[0];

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

    const barcode =
      "barcode" in body
        ? normalizeBarcode(body.barcode)
        : normalizeBarcode(current.barcode);

    const image_url =
      "image_url" in body
        ? normalizeImageUrl(body.image_url)
        : normalizeImageUrl(current.image_url);

    const variation_groups =
      "variation_groups" in body
        ? normalizeVariationGroups(body.variation_groups)
        : normalizeVariationGroups(
            current.variation_groups_json
              ? JSON.parse(current.variation_groups_json)
              : []
          );

    const variants =
      "variants" in body
        ? normalizeVariants(body.variants, sku, reorder_level, true)
        : normalizeVariants(
            current.variants_json ? JSON.parse(current.variants_json) : [],
            sku,
            reorder_level,
            true
          );

    const is_variable =
      "is_variable" in body
        ? Boolean(body.is_variable) || variants.length > 0
        : Boolean(current.is_variable) || variants.length > 0;

    runSql(
      db,
      `UPDATE products
       SET sku = ?, barcode = ?, name = ?, category = ?, unit = ?,
           is_variable = ?, variation_groups_json = ?, variants_json = ?,
           stock_qty = ?, reorder_level = ?, image_url = ?
       WHERE id = ?`,
      [
        sku,
        barcode,
        name,
        category,
        unit,
        is_variable ? 1 : 0,
        JSON.stringify(variation_groups),
        JSON.stringify(variants),
        stock_qty,
        reorder_level,
        image_url,
        id,
      ]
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
    await ensureProductColumns();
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