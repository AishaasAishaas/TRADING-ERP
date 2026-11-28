import { NextRequest, NextResponse } from "next/server";
import { getDb, queryAll } from "@/lib/db";

interface ExpenseCategoryRow {
  category: string;
  total: number;
  count: number;
}

interface LedgerRow {
  id: string;
  doc_no: string;
  doc_type: "Sale" | "Purchase" | "Expense";
  date: string;
  party_or_title: string;
  total_amount: number;
  paid_or_status: string;
}

export async function GET(req: NextRequest) {
  try {
    const fromDate = String(req.nextUrl.searchParams.get("from") || "").trim();
    const toDate = String(req.nextUrl.searchParams.get("to") || "").trim();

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

    const salesWhere: string[] = [];
    const salesParams: string[] = [];
    if (fromDate) {
      salesWhere.push("s.sale_date >= ?");
      salesParams.push(fromDate);
    }
    if (toDate) {
      salesWhere.push("s.sale_date <= ?");
      salesParams.push(toDate);
    }
    const salesClause =
      salesWhere.length > 0 ? `WHERE ${salesWhere.join(" AND ")}` : "";

    const salesSummary = queryAll<{
      total_sales: number;
      total_received: number;
      invoice_count: number;
    }>(
      db,
      `SELECT
         COALESCE(SUM(s.total_amount), 0) AS total_sales,
         COALESCE(SUM(s.paid_amount), 0) AS total_received,
         COUNT(*) AS invoice_count
       FROM sales s
       ${salesClause}`,
      salesParams
    )[0] || { total_sales: 0, total_received: 0, invoice_count: 0 };

    const cogsRow = queryAll<{ total_cogs: number }>(
      db,
      `SELECT
         COALESCE(SUM(si.qty * COALESCE(si.cost_price, p.cost_price, 0)), 0) AS total_cogs
       FROM sale_items si
       INNER JOIN sales s ON s.id = si.sale_id
       LEFT JOIN products p ON p.id = si.product_id
       ${salesClause}`,
      salesParams
    )[0] || { total_cogs: 0 };

    const purWhere: string[] = [];
    const purParams: string[] = [];
    if (fromDate) {
      purWhere.push("p.purchase_date >= ?");
      purParams.push(fromDate);
    }
    if (toDate) {
      purWhere.push("p.purchase_date <= ?");
      purParams.push(toDate);
    }
    const purClause =
      purWhere.length > 0 ? `WHERE ${purWhere.join(" AND ")}` : "";

    const purchasesSummary = queryAll<{
      total_purchases: number;
      total_paid: number;
      bill_count: number;
    }>(
      db,
      `SELECT
         COALESCE(SUM(p.total_amount), 0) AS total_purchases,
         COALESCE(SUM(p.paid_amount), 0) AS total_paid,
         COUNT(*) AS bill_count
       FROM purchases p
       ${purClause}`,
      purParams
    )[0] || { total_purchases: 0, total_paid: 0, bill_count: 0 };

    const expWhere: string[] = [];
    const expParams: string[] = [];
    if (fromDate) {
      expWhere.push("expense_date >= ?");
      expParams.push(fromDate);
    }
    if (toDate) {
      expWhere.push("expense_date <= ?");
      expParams.push(toDate);
    }
    const expClause =
      expWhere.length > 0 ? `WHERE ${expWhere.join(" AND ")}` : "";

    const expensesSummary = queryAll<{
      total_expenses: number;
      expense_count: number;
    }>(
      db,
      `SELECT
         COALESCE(SUM(amount), 0) AS total_expenses,
         COUNT(*) AS expense_count
       FROM expenses
       ${expClause}`,
      expParams
    )[0] || { total_expenses: 0, expense_count: 0 };

    const expenseByCategory = queryAll<ExpenseCategoryRow>(
      db,
      `SELECT
         category,
         COALESCE(SUM(amount), 0) AS total,
         COUNT(*) AS count
       FROM expenses
       ${expClause}
       GROUP BY category
       ORDER BY total DESC`,
      expParams
    );

    const stockValuationRow = queryAll<{ stock_value: number }>(
      db,
      `SELECT
         COALESCE(SUM(stock_qty * cost_price), 0) AS stock_value
       FROM products`
    )[0] || { stock_value: 0 };

    const saleRows = queryAll<{
      id: number;
      invoice_no: string;
      sale_date: string;
      party_name: string;
      total_amount: number;
      status: string;
    }>(
      db,
      `SELECT
         s.id,
         s.invoice_no,
         s.sale_date,
         COALESCE(c.name, s.customer_name, 'Walk-in Customer') AS party_name,
         s.total_amount,
         s.status
       FROM sales s
       LEFT JOIN customers c ON c.id = s.customer_id
       ${salesClause}
       ORDER BY s.sale_date DESC, s.id DESC
       LIMIT 25`,
      salesParams
    );

    const purchaseRows = queryAll<{
      id: number;
      invoice_no: string;
      purchase_date: string;
      party_name: string;
      total_amount: number;
      status: string;
    }>(
      db,
      `SELECT
         p.id,
         p.invoice_no,
         p.purchase_date,
         COALESCE(sup.name, 'Unknown Supplier') AS party_name,
         p.total_amount,
         p.status
       FROM purchases p
       LEFT JOIN suppliers sup ON sup.id = p.supplier_id
       ${purClause}
       ORDER BY p.purchase_date DESC, p.id DESC
       LIMIT 25`,
      purParams
    );

    const expenseRows = queryAll<{
      id: number;
      expense_no: string;
      expense_date: string;
      title: string;
      category: string;
      amount: number;
    }>(
      db,
      `SELECT id, expense_no, expense_date, title, category, amount
       FROM expenses
       ${expClause}
       ORDER BY expense_date DESC, id DESC
       LIMIT 25`,
      expParams
    );

    const ledger: LedgerRow[] = [
      ...saleRows.map((r) => ({
        id: `sale-${r.id}`,
        doc_no: r.invoice_no,
        doc_type: "Sale" as const,
        date: r.sale_date,
        party_or_title: r.party_name,
        total_amount: Number(r.total_amount) || 0,
        paid_or_status: r.status,
      })),
      ...purchaseRows.map((r) => ({
        id: `pur-${r.id}`,
        doc_no: r.invoice_no,
        doc_type: "Purchase" as const,
        date: r.purchase_date,
        party_or_title: r.party_name,
        total_amount: Number(r.total_amount) || 0,
        paid_or_status: r.status,
      })),
      ...expenseRows.map((r) => ({
        id: `exp-${r.id}`,
        doc_no: r.expense_no,
        doc_type: "Expense" as const,
        date: r.expense_date,
        party_or_title: `${r.title} (${r.category})`,
        total_amount: Number(r.amount) || 0,
        paid_or_status: "Recorded",
      })),
    ]
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 30);

    const grossSales = Number(salesSummary.total_sales) || 0;
    const totalReceived = Number(salesSummary.total_received) || 0;
    const receivablesDue = Math.max(0, grossSales - totalReceived);

    const totalPurchases = Number(purchasesSummary.total_purchases) || 0;
    const totalPaid = Number(purchasesSummary.total_paid) || 0;
    const payablesDue = Math.max(0, totalPurchases - totalPaid);

    const cogs = Number(cogsRow.total_cogs) || 0;
    const grossProfit = grossSales - cogs;
    const totalExpenses = Number(expensesSummary.total_expenses) || 0;
    const netProfit = grossProfit - totalExpenses;

    return NextResponse.json({
      summary: {
        grossSales,
        totalReceived,
        receivablesDue,
        invoiceCount: Number(salesSummary.invoice_count) || 0,
        totalPurchases,
        totalPaid,
        payablesDue,
        billCount: Number(purchasesSummary.bill_count) || 0,
        cogs,
        grossProfit,
        totalExpenses,
        expenseCount: Number(expensesSummary.expense_count) || 0,
        netProfit,
        stockValuation: Number(stockValuationRow.stock_value) || 0,
      },
      expenseByCategory,
      ledger,
    });
  } catch (error) {
    console.error("GET /api/reports error:", error);
    return NextResponse.json(
      { error: "Failed to generate financial report." },
      { status: 500 }
    );
  }
}