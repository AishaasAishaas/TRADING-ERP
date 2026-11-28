import { NextRequest, NextResponse } from "next/server";
import { getDb, queryAll, runSql, SqlJsDatabase } from "../../../lib/db";

interface CategoryRow {
  id: number;
  name: string;
}

function ensureCategoriesTable(db: SqlJsDatabase) {
  runSql(
    db,
    `CREATE TABLE IF NOT EXISTS categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT UNIQUE NOT NULL,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`
  );
  runSql(db, "INSERT OR IGNORE INTO categories (name) VALUES ('General')");
  runSql(
    db,
    "INSERT OR IGNORE INTO categories (name) SELECT DISTINCT TRIM(category) FROM products WHERE category IS NOT NULL AND TRIM(category) != ''"
  );
}

export async function GET() {
  try {
    const db = await getDb();
    ensureCategoriesTable(db);
    const categories = queryAll<CategoryRow>(
      db,
      "SELECT id, name FROM categories ORDER BY name COLLATE NOCASE ASC"
    );
    return NextResponse.json({ categories });
  } catch (error) {
    console.error("GET /api/categories error:", error);
    const detail = error instanceof Error ? error.message : String(error);
    return NextResponse.json(
      { error: `Failed to load categories: ${detail}` },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const name = String(body.name || "").trim();

    if (!name) {
      return NextResponse.json(
        { error: "Category name is required." },
        { status: 400 }
      );
    }

    const db = await getDb();
    ensureCategoriesTable(db);

    const existing = queryAll<{ id: number }>(
      db,
      "SELECT id FROM categories WHERE LOWER(name) = LOWER(?)",
      [name]
    );

    if (existing.length > 0) {
      return NextResponse.json(
        { error: `Category "${name}" already exists.` },
        { status: 409 }
      );
    }

    runSql(db, "INSERT INTO categories (name) VALUES (?)", [name]);
    return NextResponse.json({ success: true }, { status: 201 });
  } catch (error) {
    console.error("POST /api/categories error:", error);
    const detail = error instanceof Error ? error.message : String(error);
    return NextResponse.json(
      { error: `Failed to create category: ${detail}` },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const id = Number(req.nextUrl.searchParams.get("id"));
    if (!id) {
      return NextResponse.json({ error: "Invalid category ID." }, { status: 400 });
    }

    const db = await getDb();
    ensureCategoriesTable(db);

    const rows = queryAll<CategoryRow>(
      db,
      "SELECT id, name FROM categories WHERE id = ?",
      [id]
    );

    if (rows.length === 0) {
      return NextResponse.json({ error: "Category not found." }, { status: 404 });
    }

    if (rows[0].name.toLowerCase() === "general") {
      return NextResponse.json(
        { error: 'The default "General" category cannot be deleted.' },
        { status: 400 }
      );
    }

    runSql(db, "DELETE FROM categories WHERE id = ?", [id]);
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("DELETE /api/categories error:", error);
    const detail = error instanceof Error ? error.message : String(error);
    return NextResponse.json(
      { error: `Failed to delete category: ${detail}` },
      { status: 500 }
    );
  }
}