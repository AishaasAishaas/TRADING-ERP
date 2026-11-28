import initSqlJs from "sql.js";
import path from "path";
import fs from "fs";

type SqlJsModule = Awaited<ReturnType<typeof initSqlJs>>;
export type SqlJsDatabase = InstanceType<SqlJsModule["Database"]>;

const dbPath =
  process.env.ERP_DB_PATH || path.join(process.cwd(), "tradeflow.db");

const globalForDb = globalThis as unknown as {
  __tradeflowDb?: SqlJsDatabase;
  __tradeflowInitPromise?: Promise<SqlJsDatabase>;
};

const SCHEMA_SQL = `
  CREATE TABLE IF NOT EXISTS products (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sku TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    category TEXT DEFAULT 'General',
    unit TEXT DEFAULT 'pcs',
    cost_price REAL NOT NULL DEFAULT 0,
    selling_price REAL NOT NULL DEFAULT 0,
    stock_qty INTEGER NOT NULL DEFAULT 0,
    reorder_level INTEGER NOT NULL DEFAULT 5,
    image_url TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS categories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT UNIQUE NOT NULL,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS suppliers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    phone TEXT,
    email TEXT,
    address TEXT,
    opening_balance REAL NOT NULL DEFAULT 0,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS customers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    phone TEXT,
    email TEXT,
    address TEXT,
    tax_number TEXT,
    license_number TEXT,
    opening_balance REAL NOT NULL DEFAULT 0,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS purchases (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    invoice_no TEXT UNIQUE NOT NULL,
    supplier_id INTEGER NOT NULL,
    purchase_date TEXT NOT NULL,
    total_amount REAL NOT NULL DEFAULT 0,
    paid_amount REAL NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'Unpaid',
    notes TEXT,
    FOREIGN KEY (supplier_id) REFERENCES suppliers(id)
  );

  CREATE TABLE IF NOT EXISTS purchase_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    purchase_id INTEGER NOT NULL,
    product_id INTEGER NOT NULL,
    qty INTEGER NOT NULL,
    unit_cost REAL NOT NULL,
    line_total REAL NOT NULL,
    FOREIGN KEY (purchase_id) REFERENCES purchases(id) ON DELETE CASCADE,
    FOREIGN KEY (product_id) REFERENCES products(id)
  );

  CREATE TABLE IF NOT EXISTS sales (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    invoice_no TEXT UNIQUE NOT NULL,
    customer_id INTEGER,
    customer_name TEXT NOT NULL,
    sale_date TEXT NOT NULL,
    total_amount REAL NOT NULL DEFAULT 0,
    paid_amount REAL NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'Unpaid',
    notes TEXT,
    FOREIGN KEY (customer_id) REFERENCES customers(id)
  );

  CREATE TABLE IF NOT EXISTS sale_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sale_id INTEGER NOT NULL,
    product_id INTEGER NOT NULL,
    qty INTEGER NOT NULL,
    unit_price REAL NOT NULL,
    cost_price REAL NOT NULL DEFAULT 0,
    line_total REAL NOT NULL,
    FOREIGN KEY (sale_id) REFERENCES sales(id) ON DELETE CASCADE,
    FOREIGN KEY (product_id) REFERENCES products(id)
  );

  CREATE TABLE IF NOT EXISTS payments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    party_type TEXT NOT NULL,
    party_id INTEGER NOT NULL,
    ref_no TEXT,
    amount REAL NOT NULL,
    payment_date TEXT NOT NULL,
    method TEXT DEFAULT 'Cash',
    notes TEXT
  );

  CREATE TABLE IF NOT EXISTS expenses (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    category TEXT NOT NULL,
    description TEXT NOT NULL,
    amount REAL NOT NULL,
    expense_date TEXT NOT NULL,
    method TEXT DEFAULT 'Cash'
  );

  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
`;

function migrateSchema(database: SqlJsDatabase) {
  const productCols = queryAll<{ name: string }>(database, "PRAGMA table_info(products)");
  const hasImageUrl = productCols.some((col) => col.name === "image_url");
  if (!hasImageUrl) {
    database.run("ALTER TABLE products ADD COLUMN image_url TEXT");
  }

  const customerCols = queryAll<{ name: string }>(database, "PRAGMA table_info(customers)");
  if (!customerCols.some((col) => col.name === "tax_number")) {
    database.run("ALTER TABLE customers ADD COLUMN tax_number TEXT");
  }
  if (!customerCols.some((col) => col.name === "license_number")) {
    database.run("ALTER TABLE customers ADD COLUMN license_number TEXT");
  }

  database.run("INSERT OR IGNORE INTO categories (name) VALUES ('General')");
  database.run(
    "INSERT OR IGNORE INTO categories (name) SELECT DISTINCT TRIM(category) FROM products WHERE category IS NOT NULL AND TRIM(category) != ''"
  );
}

export function saveDb(database: SqlJsDatabase) {
  const dbDir = path.dirname(dbPath);
  if (!fs.existsSync(dbDir)) {
    fs.mkdirSync(dbDir, { recursive: true });
  }
  const data = database.export();
  fs.writeFileSync(dbPath, Buffer.from(data));
}

export async function getDb(): Promise<SqlJsDatabase> {
  if (globalForDb.__tradeflowDb) {
    return globalForDb.__tradeflowDb;
  }

  if (!globalForDb.__tradeflowInitPromise) {
    globalForDb.__tradeflowInitPromise = (async () => {
      const wasmPath = path.join(process.cwd(), "public", "sql-wasm.wasm");
      const wasmBinary = fs.readFileSync(wasmPath);

      const SQL = await initSqlJs({
        wasmBinary,
      });

      const dbDir = path.dirname(dbPath);
      if (!fs.existsSync(dbDir)) {
        fs.mkdirSync(dbDir, { recursive: true });
      }

      const database = fs.existsSync(dbPath)
        ? new SQL.Database(fs.readFileSync(dbPath))
        : new SQL.Database();

      database.run(SCHEMA_SQL);
      migrateSchema(database);
      saveDb(database);

      globalForDb.__tradeflowDb = database;
      return database;
    })();
  }

  return globalForDb.__tradeflowInitPromise;
}

export function queryAll<T = Record<string, unknown>>(
  database: SqlJsDatabase,
  sql: string,
  params: (string | number | null)[] = []
): T[] {
  const stmt = database.prepare(sql);
  stmt.bind(params);
  const rows: T[] = [];
  while (stmt.step()) {
    rows.push(stmt.getAsObject() as T);
  }
  stmt.free();
  return rows;
}

export function runSql(
  database: SqlJsDatabase,
  sql: string,
  params: (string | number | null)[] = []
) {
  database.run(sql, params);
  saveDb(database);
}