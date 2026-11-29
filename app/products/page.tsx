"use client";

import React, { useEffect, useMemo, useState, useTransition } from "react";
import * as XLSX from "xlsx";

interface ProductVariant {
  id?: string;
  label: string;
  attributes: Record<string, string>;
  sku: string;
  barcode: string | null;
  stock_qty: number;
  reorder_level: number;
}

interface VariationGroup {
  id: string;
  name: string;
  values: string[];
  draftValue: string;
}

interface Product {
  id: number;
  sku: string;
  barcode?: string | null;
  name: string;
  category: string;
  unit: string;
  is_variable?: boolean;
  variants?: ProductVariant[];
  cost_price: number;
  selling_price: number;
  stock_qty: number;
  reorder_level: number;
  image_url?: string | null;
}

interface CategoryItem {
  id: number;
  name: string;
}

interface ParsedExcelProduct {
  sku: string;
  barcode: string | null;
  name: string;
  category: string;
  unit: string;
  is_variable: boolean;
  variation_groups: { name: string; values: string[] }[];
  variants: ProductVariant[];
  cost_price: number;
  selling_price: number;
  stock_qty: number;
  reorder_level: number;
  image_url: string | null;
}

async function parseJsonSafe(res: Response) {
  const raw = await res.text();
  try {
    return JSON.parse(raw);
  } catch {
    throw new Error(
      `Invalid response from server (${res.status}). Check terminal logs.`
    );
  }
}

function compressImageToThumbnail(
  file: File,
  maxSize = 160,
  quality = 0.75
): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(maxSize / img.width, maxSize / img.height, 1);
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));

        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;

        const ctx = canvas.getContext("2d");
        if (!ctx) {
          reject(new Error("Could not initialize image canvas."));
          return;
        }

        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);

        resolve(canvas.toDataURL("image/jpeg", quality));
      };
      img.onerror = () => reject(new Error("Invalid image file."));
      img.src = String(reader.result);
    };
    reader.onerror = () => reject(new Error("Failed to read image file."));
    reader.readAsDataURL(file);
  });
}

function getCellValue(row: Record<string, unknown>, keys: string[]): string {
  const lowerMap = new Map<string, unknown>();
  for (const [k, v] of Object.entries(row)) {
    lowerMap.set(k.trim().toLowerCase(), v);
  }
  for (const key of keys) {
    const val = lowerMap.get(key.toLowerCase());
    if (val !== undefined && val !== null && String(val).trim() !== "") {
      return String(val).trim();
    }
  }
  return "";
}

function buildCombinationsFromGroups(
  groups: { name: string; values: string[] }[],
  baseSku: string,
  defaultReorder: number,
  existingVariants: ProductVariant[] = []
): ProductVariant[] {
  const validGroups = groups
    .map((g) => ({
      name: g.name.trim(),
      values: g.values.map((v) => v.trim()).filter(Boolean),
    }))
    .filter((g) => g.name && g.values.length > 0);

  if (validGroups.length === 0) return [];

  let combos: { label: string; attributes: Record<string, string> }[] = [
    { label: "", attributes: {} },
  ];

  for (const grp of validGroups) {
    const next: { label: string; attributes: Record<string, string> }[] = [];
    for (const c of combos) {
      for (const val of grp.values) {
        next.push({
          label: c.label ? `${c.label} / ${val}` : val,
          attributes: { ...c.attributes, [grp.name]: val },
        });
      }
    }
    combos = next;
  }

  const cleanBaseSku = (baseSku || "VAR").trim().toUpperCase();

  return combos.map((combo, idx) => {
    const matched = existingVariants.find(
      (ev) => ev.label.toLowerCase() === combo.label.toLowerCase()
    );
    return {
      id: matched?.id || `${cleanBaseSku}-${idx + 1}-${combo.label}`,
      label: combo.label,
      attributes: combo.attributes,
      sku: matched?.sku || `${cleanBaseSku}-V${idx + 1}`,
      barcode: matched?.barcode ?? null,
      stock_qty: matched?.stock_qty ?? 0,
      reorder_level: matched?.reorder_level ?? defaultReorder,
    };
  });
}

function parseVariationOptionsCell(
  rawOptions: string
): { name: string; values: string[] }[] {
  if (!rawOptions) return [];
  // Format supported: "Color: Red, Blue | Size: S, M, L" or "Color=Red,Blue;GB=128GB,256GB"
  const groupChunks = rawOptions
    .split(/[;|]/)
    .map((s) => s.trim())
    .filter(Boolean);

  const parsed: { name: string; values: string[] }[] = [];
  for (const chunk of groupChunks) {
    const sepIndex =
      chunk.indexOf(":") !== -1 ? chunk.indexOf(":") : chunk.indexOf("=");
    if (sepIndex !== -1) {
      const grpName = chunk.slice(0, sepIndex).trim();
      const vals = chunk
        .slice(sepIndex + 1)
        .split(",")
        .map((v) => v.trim())
        .filter(Boolean);
      if (grpName && vals.length > 0) {
        parsed.push({ name: grpName, values: Array.from(new Set(vals)) });
      }
    }
  }
  return parsed;
}

function parseVariantsCell(
  rawVariants: string,
  baseSku: string,
  defaultReorder: number
): ProductVariant[] {
  if (!rawVariants) return [];
  const parts = rawVariants
    .split(/[;|]/)
    .map((s) => s.trim())
    .filter(Boolean);

  return parts.map((part, idx) => {
    const cleanBase = baseSku || "VAR";
    return {
      id: `${cleanBase}-V${idx + 1}`,
      label: part,
      attributes: { Variant: part },
      sku: `${cleanBase}-V${idx + 1}`,
      barcode: null,
      stock_qty: 0,
      reorder_level: defaultReorder,
    };
  });
}

function parseExcelRows(rows: Record<string, unknown>[]): {
  validItems: ParsedExcelProduct[];
  invalidRowCount: number;
} {
  const validItems: ParsedExcelProduct[] = [];
  let invalidRowCount = 0;

  for (const row of rows) {
    const sku = getCellValue(row, [
      "sku",
      "sku / code",
      "code",
      "item code",
      "product code",
    ]).toUpperCase();
    const rawBarcode = getCellValue(row, [
      "barcode",
      "barcode number",
      "ean",
      "upc",
      "ean/upc",
    ]);
    const barcode = rawBarcode ? rawBarcode : null;
    const name = getCellValue(row, [
      "name",
      "product name",
      "item name",
      "title",
    ]);

    if (!sku || !name) {
      const hasAnyValue = Object.values(row).some(
        (v) => v !== undefined && v !== null && String(v).trim() !== ""
      );
      if (hasAnyValue) {
        invalidRowCount += 1;
      }
      continue;
    }

    const category = getCellValue(row, ["category", "group"]) || "General";
    const unit = getCellValue(row, ["unit", "uom"]) || "pcs";
    const cost_price =
      parseFloat(
        getCellValue(row, [
          "cost_price",
          "cost price",
          "cost",
          "purchase price",
        ]) || "0"
      ) || 0;
    const selling_price =
      parseFloat(
        getCellValue(row, [
          "selling_price",
          "selling price",
          "sale price",
          "price",
          "unit price",
        ]) || "0"
      ) || 0;
    const reorder_level =
      parseInt(
        getCellValue(row, [
          "reorder_level",
          "reorder level",
          "min alert",
          "min_alert",
          "alert",
        ]) || "5",
        10
      ) || 5;

    const rawType = getCellValue(row, [
      "product type",
      "type",
      "is_variable",
      "variable",
    ]).toLowerCase();
    const rawVariationOptions = getCellValue(row, [
      "variation options",
      "variation_options",
      "options",
      "attributes",
    ]);
    const rawVariants = getCellValue(row, [
      "variants",
      "variations",
      "variation",
    ]);

    const parsedGroups = parseVariationOptionsCell(rawVariationOptions);
    const groupCombos = buildCombinationsFromGroups(
      parsedGroups,
      sku,
      reorder_level
    );
    const explicitVariants = parseVariantsCell(rawVariants, sku, reorder_level);
    const finalVariants =
      explicitVariants.length > 0 ? explicitVariants : groupCombos;

    const is_variable =
      rawType === "variable" ||
      rawType === "true" ||
      rawType === "yes" ||
      parsedGroups.length > 0 ||
      finalVariants.length > 0;

    const rawImg = getCellValue(row, [
      "image_url",
      "image url",
      "image",
      "thumbnail",
    ]);
    const image_url =
      rawImg &&
      (rawImg.startsWith("data:image/") ||
        rawImg.startsWith("/") ||
        rawImg.startsWith("https://") ||
        rawImg.startsWith("http://"))
        ? rawImg
        : null;

    validItems.push({
      sku,
      barcode,
      name,
      category,
      unit,
      is_variable,
      variation_groups: parsedGroups,
      variants: finalVariants,
      cost_price,
      selling_price,
      stock_qty: 0,
      reorder_level,
      image_url,
    });
  }

  return { validItems, invalidRowCount };
}

export default function ProductsPage() {
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<CategoryItem[]>([]);
  const [isModalOpen, setIsModalOpen] = useState<boolean>(false);
  const [isCategoryModalOpen, setIsCategoryModalOpen] = useState<boolean>(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [isPending, startTransition] = useTransition();
  const [importingExcel, setImportingExcel] = useState<boolean>(false);

  // Category creation state
  const [newCategoryName, setNewCategoryName] = useState("");
  const [categoryError, setCategoryError] = useState<string | null>(null);
  const [isAddingInlineCategory, setIsAddingInlineCategory] = useState(false);
  const [inlineCategoryName, setInlineCategoryName] = useState("");

  // Search & Filter state
  const [searchQuery, setSearchQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("ALL");
  const [unitFilter, setUnitFilter] = useState("ALL");
  const [stockFilter, setStockFilter] = useState<
    "ALL" | "LOW" | "OUT" | "IN_STOCK"
  >("ALL");

  // Form state (no stock quantity input; stock enters via Purchases)
  const [sku, setSku] = useState("");
  const [barcode, setBarcode] = useState("");
  const [name, setName] = useState("");
  const [category, setCategory] = useState("General");
  const [unit, setUnit] = useState("pcs");
  const [costPrice, setCostPrice] = useState("0");
  const [sellingPrice, setSellingPrice] = useState("0");
  const [reorderLevel, setReorderLevel] = useState("5");
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [imageError, setImageError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  // Variable product state
  const [isVariable, setIsVariable] = useState<boolean>(false);
  const [variationGroups, setVariationGroups] = useState<VariationGroup[]>([
    { id: "grp-1", name: "", values: [], draftValue: "" },
  ]);
  const [variants, setVariants] = useState<ProductVariant[]>([]);

  async function fetchCategories() {
    try {
      const res = await fetch("/api/categories", { cache: "no-store" });
      const data = await parseJsonSafe(res);
      if (res.ok) {
        setCategories(data.categories || []);
      }
    } catch (err) {
      console.error("Failed to fetch categories:", err);
    }
  }

  async function fetchProducts() {
    setLoading(true);
    try {
      const res = await fetch("/api/products", { cache: "no-store" });
      const data = await parseJsonSafe(res);
      if (res.ok) {
        setProducts(data.products || []);
      }
    } catch (err) {
      console.error("Failed to fetch products:", err);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    fetchProducts();
    fetchCategories();
  }, []);

  const availableCategories = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of categories) {
      if (c.name) map.set(c.name.toLowerCase(), c.name);
    }
    for (const p of products) {
      if (p.category && !map.has(p.category.toLowerCase())) {
        map.set(p.category.toLowerCase(), p.category);
      }
    }
    if (!map.has("general")) {
      map.set("general", "General");
    }
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b));
  }, [categories, products]);

  const availableUnits = useMemo(() => {
    const set = new Set<string>();
    for (const p of products) {
      if (p.unit) set.add(p.unit);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return products.filter((p) => {
      if (q) {
        const matchesSku = p.sku.toLowerCase().includes(q);
        const matchesBarcode = (p.barcode || "").toLowerCase().includes(q);
        const matchesName = p.name.toLowerCase().includes(q);
        const matchesCat = (p.category || "").toLowerCase().includes(q);
        const matchesVariant = (p.variants || []).some(
          (v) =>
            v.label.toLowerCase().includes(q) ||
            v.sku.toLowerCase().includes(q) ||
            (v.barcode || "").toLowerCase().includes(q)
        );
        if (
          !matchesSku &&
          !matchesBarcode &&
          !matchesName &&
          !matchesCat &&
          !matchesVariant
        ) {
          return false;
        }
      }

      if (
        categoryFilter !== "ALL" &&
        (p.category || "General") !== categoryFilter
      ) {
        return false;
      }

      if (unitFilter !== "ALL" && (p.unit || "pcs") !== unitFilter) {
        return false;
      }

      if (stockFilter === "LOW" && p.stock_qty > p.reorder_level) {
        return false;
      }
      if (stockFilter === "OUT" && p.stock_qty > 0) {
        return false;
      }
      if (stockFilter === "IN_STOCK" && p.stock_qty <= p.reorder_level) {
        return false;
      }

      return true;
    });
  }, [products, searchQuery, categoryFilter, unitFilter, stockFilter]);

  const hasActiveFilters =
    searchQuery.trim() !== "" ||
    categoryFilter !== "ALL" ||
    unitFilter !== "ALL" ||
    stockFilter !== "ALL";

  function clearFilters() {
    setSearchQuery("");
    setCategoryFilter("ALL");
    setUnitFilter("ALL");
    setStockFilter("ALL");
  }

  function resetForm() {
    setEditingProduct(null);
    setSku("");
    setBarcode("");
    setName("");
    setCategory("General");
    setUnit("pcs");
    setCostPrice("0");
    setSellingPrice("0");
    setReorderLevel("5");
    setImageUrl(null);
    setImageError(null);
    setIsAddingInlineCategory(false);
    setInlineCategoryName("");
    setIsVariable(false);
    setVariationGroups([{ id: "grp-1", name: "", values: [], draftValue: "" }]);
    setVariants([]);
  }

  function openCreateModal() {
    setMessage(null);
    resetForm();
    setIsModalOpen(true);
  }

  function openEditModal(product: Product) {
    setMessage(null);
    setEditingProduct(product);
    setSku(product.sku);
    setBarcode(product.barcode || "");
    setName(product.name);
    setCategory(product.category || "General");
    setUnit(product.unit || "pcs");
    setCostPrice(String(product.cost_price ?? 0));
    setSellingPrice(String(product.selling_price ?? 0));
    setReorderLevel(String(product.reorder_level ?? 5));
    setImageUrl(product.image_url || null);
    setImageError(null);
    setIsAddingInlineCategory(false);
    setInlineCategoryName("");

    const existingVars = Array.isArray(product.variants)
      ? product.variants
      : [];
    const prodIsVariable = Boolean(
      product.is_variable || existingVars.length > 0
    );
    setIsVariable(prodIsVariable);
    setVariants(existingVars);

    const groupMap = new Map<string, Set<string>>();
    for (const v of existingVars) {
      if (v.attributes) {
        for (const [k, val] of Object.entries(v.attributes)) {
          if (!groupMap.has(k)) groupMap.set(k, new Set());
          if (val) groupMap.get(k)!.add(val);
        }
      }
    }
    if (groupMap.size > 0) {
      setVariationGroups(
        Array.from(groupMap.entries()).map(([gName, valSet], i) => ({
          id: `grp-${i + 1}`,
          name: gName,
          values: Array.from(valSet),
          draftValue: "",
        }))
      );
    } else {
      setVariationGroups([{ id: "grp-1", name: "", values: [], draftValue: "" }]);
    }

    setIsModalOpen(true);
  }

  function closeModal() {
    setIsModalOpen(false);
    resetForm();
  }

  function handleAddVariationGroup() {
    setVariationGroups((prev) => [
      ...prev,
      {
        id: `grp-${Date.now()}-${prev.length + 1}`,
        name: "",
        values: [],
        draftValue: "",
      },
    ]);
  }

  function handleRemoveVariationGroup(groupId: string) {
    setVariationGroups((prev) => {
      const next = prev.filter((g) => g.id !== groupId);
      const minAlert = parseInt(reorderLevel, 10) || 5;
      setVariants((currVars) =>
        buildCombinationsFromGroups(next, sku, minAlert, currVars)
      );
      return next;
    });
  }

  function handleGroupNameChange(groupId: string, nextName: string) {
    setVariationGroups((prev) =>
      prev.map((g) => (g.id === groupId ? { ...g, name: nextName } : g))
    );
  }

  function handleGroupDraftChange(groupId: string, draft: string) {
    setVariationGroups((prev) =>
      prev.map((g) => (g.id === groupId ? { ...g, draftValue: draft } : g))
    );
  }

  function handleAddGroupValue(groupId: string) {
    setVariationGroups((prev) => {
      const nextGroups = prev.map((g) => {
        if (g.id !== groupId) return g;
        const tokens = g.draftValue
          .split(",")
          .map((t) => t.trim())
          .filter(Boolean);
        if (tokens.length === 0) return g;
        const merged = Array.from(new Set([...g.values, ...tokens]));
        return { ...g, values: merged, draftValue: "" };
      });

      const minAlert = parseInt(reorderLevel, 10) || 5;
      setVariants((currVars) =>
        buildCombinationsFromGroups(nextGroups, sku, minAlert, currVars)
      );
      return nextGroups;
    });
  }

  function handleRemoveGroupValue(groupId: string, valToRemove: string) {
    setVariationGroups((prev) => {
      const nextGroups = prev.map((g) => {
        if (g.id !== groupId) return g;
        return { ...g, values: g.values.filter((v) => v !== valToRemove) };
      });

      const minAlert = parseInt(reorderLevel, 10) || 5;
      setVariants((currVars) =>
        buildCombinationsFromGroups(nextGroups, sku, minAlert, currVars)
      );
      return nextGroups;
    });
  }

  function handleRegenerateVariants() {
    const minAlert = parseInt(reorderLevel, 10) || 5;
    const generated = buildCombinationsFromGroups(
      variationGroups,
      sku,
      minAlert,
      variants
    );
    setVariants(generated);
  }

  function handleVariantFieldChange(
    index: number,
    field: "label" | "sku" | "barcode" | "reorder_level",
    value: string
  ) {
    setVariants((prev) =>
      prev.map((v, i) => {
        if (i !== index) return v;
        if (field === "reorder_level") {
          return { ...v, reorder_level: parseInt(value, 10) || 0 };
        }
        if (field === "barcode") {
          return { ...v, barcode: value.trim() ? value.trim() : null };
        }
        if (field === "sku") {
          return { ...v, sku: value.toUpperCase() };
        }
        return { ...v, label: value };
      })
    );
  }

  function handleRemoveVariantRow(index: number) {
    setVariants((prev) => prev.filter((_, i) => i !== index));
  }

  async function createCategoryByName(rawName: string): Promise<string | null> {
    const trimmed = rawName.trim();
    if (!trimmed) return null;

    const existingMatch = availableCategories.find(
      (c) => c.toLowerCase() === trimmed.toLowerCase()
    );
    if (existingMatch) {
      return existingMatch;
    }

    const res = await fetch("/api/categories", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: trimmed }),
    });
    const data = await parseJsonSafe(res);
    if (!res.ok) {
      throw new Error(data.error || "Could not create category.");
    }
    await fetchCategories();
    return trimmed;
  }

  async function handleCreateCategoryModalSubmit(e: React.FormEvent) {
    e.preventDefault();
    setCategoryError(null);
    const trimmed = newCategoryName.trim();
    if (!trimmed) {
      setCategoryError("Please enter a category name.");
      return;
    }

    try {
      const res = await fetch("/api/categories", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: trimmed }),
      });
      const data = await parseJsonSafe(res);
      if (!res.ok) {
        setCategoryError(data.error || "Could not create category.");
        return;
      }
      setNewCategoryName("");
      await fetchCategories();
      setMessage(`Category "${trimmed}" created.`);
    } catch (err) {
      setCategoryError(
        err instanceof Error ? err.message : "Error creating category."
      );
    }
  }

  async function handleDeleteCategory(cat: CategoryItem) {
    setCategoryError(null);
    try {
      const res = await fetch(`/api/categories?id=${cat.id}`, {
        method: "DELETE",
      });
      const data = await parseJsonSafe(res);
      if (!res.ok) {
        setCategoryError(data.error || "Failed to delete category.");
        return;
      }
      if (categoryFilter === cat.name) {
        setCategoryFilter("ALL");
      }
      await fetchCategories();
    } catch (err) {
      setCategoryError(
        err instanceof Error ? err.message : "Error deleting category."
      );
    }
  }

  async function handleSaveInlineCategory() {
    const trimmed = inlineCategoryName.trim();
    if (!trimmed) return;
    try {
      const savedName = await createCategoryByName(trimmed);
      if (savedName) {
        setCategory(savedName);
      }
      setInlineCategoryName("");
      setIsAddingInlineCategory(false);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Could not add category.");
    }
  }

  function handleDownloadTemplate() {
    const sampleRows = [
      {
        SKU: "SKU-201",
        Barcode: "6291234567890",
        "Product Name": "Heavy Duty Carton Box 18x12",
        Category: "Packaging",
        Unit: "pcs",
        "Cost Price": 12,
        "Selling Price": 18,
        "Product Type": "standard",
        "Variation Options": "",
        Variants: "",
        "Min Alert": 10,
        "Image URL": "",
      },
      {
        SKU: "SKU-202",
        Barcode: "",
        "Product Name": "Smart Storage Drive",
        Category: "Electronics",
        Unit: "pcs",
        "Cost Price": 85,
        "Selling Price": 120,
        "Product Type": "variable",
        "Variation Options": "Color: Black, Silver | GB: 128GB, 256GB",
        Variants: "",
        "Min Alert": 5,
        "Image URL": "",
      },
    ];

    const worksheet = XLSX.utils.json_to_sheet(sampleRows);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "Products");
    XLSX.writeFile(workbook, "products-import-template.xlsx");
  }

  async function handleExcelUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setMessage(null);
    setImportingExcel(true);

    try {
      const buffer = await file.arrayBuffer();
      const workbook = XLSX.read(buffer, { type: "array" });
      const firstSheetName = workbook.SheetNames[0];
      if (!firstSheetName) {
        setMessage("The Excel file has no sheets.");
        return;
      }

      const sheet = workbook.Sheets[firstSheetName];
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
        defval: "",
      });

      if (rows.length === 0) {
        setMessage("No rows found in the Excel sheet.");
        return;
      }

      const { validItems, invalidRowCount } = parseExcelRows(rows);
      if (validItems.length === 0) {
        setMessage(
          "No valid products found. Make sure your sheet has 'SKU' and 'Product Name' columns."
        );
        return;
      }

      let addedCount = 0;
      let skippedDuplicates = 0;
      let failedCount = 0;
      const seenSkus = new Set(
        products.map((p) => p.sku.trim().toUpperCase())
      );
      const categoriesToEnsure = new Set<string>();

      for (const item of validItems) {
        if (seenSkus.has(item.sku)) {
          skippedDuplicates += 1;
          continue;
        }

        try {
          const res = await fetch("/api/products", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ...item, stock_qty: 0 }),
          });
          if (res.ok) {
            seenSkus.add(item.sku);
            addedCount += 1;
            if (item.category) categoriesToEnsure.add(item.category);
          } else if (res.status === 409) {
            skippedDuplicates += 1;
          } else {
            failedCount += 1;
          }
        } catch {
          failedCount += 1;
        }
      }

      for (const catName of categoriesToEnsure) {
        await createCategoryByName(catName).catch(() => null);
      }

      await Promise.all([fetchProducts(), fetchCategories()]);

      const summaryParts = [
        `Imported ${addedCount} product(s) with 0 stock (add stock through Purchases)`,
      ];
      if (skippedDuplicates > 0)
        summaryParts.push(`${skippedDuplicates} duplicate SKU(s) skipped`);
      if (invalidRowCount > 0)
        summaryParts.push(`${invalidRowCount} incomplete row(s) skipped`);
      if (failedCount > 0) summaryParts.push(`${failedCount} row(s) failed`);
      setMessage(summaryParts.join(" • ") + ".");
    } catch (err) {
      console.error("Excel import error:", err);
      setMessage(
        err instanceof Error ? err.message : "Could not read Excel file."
      );
    } finally {
      setImportingExcel(false);
    }
  }

  async function handleImageChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    setImageError(null);
    if (!file.type.startsWith("image/")) {
      setImageError("Please choose a valid image file (JPG, PNG, WebP).");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setImageError("Image must be under 5 MB before compression.");
      return;
    }

    try {
      const thumbnail = await compressImageToThumbnail(file, 160, 0.75);
      setImageUrl(thumbnail);
    } catch (err) {
      setImageError(
        err instanceof Error ? err.message : "Could not process image."
      );
    }
  }

  async function handleSaveProduct(e: React.FormEvent) {
    e.preventDefault();
    setMessage(null);

    startTransition(async () => {
      try {
        const chosenCategory = category.trim() || "General";
        await createCategoryByName(chosenCategory).catch(() => null);

        const cleanVariationGroups = isVariable
          ? variationGroups
              .map((g) => ({
                name: g.name.trim(),
                values: g.values.map((v) => v.trim()).filter(Boolean),
              }))
              .filter((g) => g.name.length > 0 && g.values.length > 0)
          : [];

        const cleanVariants = isVariable
          ? variants
              .map((v, idx) => ({
                ...v,
                label: v.label.trim(),
                sku:
                  (v.sku || "").trim().toUpperCase() ||
                  `${sku.trim().toUpperCase()}-V${idx + 1}`,
                barcode: v.barcode?.trim() ? v.barcode.trim() : null,
                stock_qty: editingProduct ? v.stock_qty : 0,
                reorder_level: Number.isFinite(Number(v.reorder_level))
                  ? Number(v.reorder_level)
                  : parseInt(reorderLevel, 10) || 5,
              }))
              .filter((v) => v.label.length > 0)
          : [];

        const isEditing = Boolean(editingProduct);
        const res = await fetch("/api/products", {
          method: isEditing ? "PUT" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...(isEditing ? { id: editingProduct!.id } : {}),
            sku: sku.trim().toUpperCase(),
            barcode: barcode.trim() || null,
            name: name.trim(),
            category: chosenCategory,
            unit,
            is_variable: isVariable,
            variation_groups: cleanVariationGroups,
            variants: cleanVariants,
            cost_price: parseFloat(costPrice) || 0,
            selling_price: parseFloat(sellingPrice) || 0,
            stock_qty: isEditing ? editingProduct!.stock_qty : 0,
            reorder_level: parseInt(reorderLevel, 10) || 5,
            image_url: imageUrl,
          }),
        });

        const data = await parseJsonSafe(res);
        if (!res.ok) {
          setMessage(data.error || "Could not save product.");
          return;
        }

        closeModal();
        setMessage(
          isEditing
            ? "Product updated (stock remains managed via Purchases)."
            : "Product added with 0 stock. Record a Purchase to add stock."
        );
        await Promise.all([fetchProducts(), fetchCategories()]);
      } catch (err) {
        console.error("Error saving product:", err);
        setMessage(
          err instanceof Error ? err.message : "Error while saving product."
        );
      }
    });
  }

  async function handleDeleteProduct(id: number) {
    setMessage(null);
    startTransition(async () => {
      try {
        const res = await fetch(`/api/products?id=${id}`, {
          method: "DELETE",
        });
        const data = await parseJsonSafe(res);
        if (!res.ok) {
          setMessage(data.error || "Failed to delete product.");
          return;
        }
        setMessage("Product deleted.");
        await fetchProducts();
      } catch (err) {
        console.error("Error deleting product:", err);
      }
    });
  }

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      {/* Header */}
      <div>
        <h2 className="text-2xl font-bold text-slate-900">Products</h2>
        <p className="text-sm text-slate-500">
          Manage trading items, units, and reorder thresholds — stock is added through Purchases
        </p>
      </div>

      {/* Status Message */}
      {message && (
        <div className="rounded-lg border border-slate-200 bg-white px-4 py-3 text-sm font-medium text-slate-800 shadow-2xs flex items-center justify-between">
          <span>{message}</span>
          <button
            type="button"
            onClick={() => setMessage(null)}
            className="text-xs text-slate-400 hover:text-slate-700 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Action Buttons + "All Product" List Below */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={openCreateModal}
            className="rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 transition cursor-pointer"
          >
            Create New Product
          </button>

          <button
            type="button"
            onClick={() => {
              setCategoryError(null);
              setNewCategoryName("");
              setIsCategoryModalOpen(true);
            }}
            className="rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 transition cursor-pointer"
          >
            Manage Categories
          </button>

          <label className="rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 transition cursor-pointer">
            <span>
              {importingExcel ? "Importing Excel..." : "Upload from Excel"}
            </span>
            <input
              type="file"
              accept=".xlsx,.xls,.csv"
              disabled={importingExcel || isPending}
              onChange={handleExcelUpload}
              className="hidden"
            />
          </label>

          <button
            type="button"
            onClick={handleDownloadTemplate}
            className="rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 transition cursor-pointer"
          >
            Download Template
          </button>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
          {/* Card Header + Search & Filter Bar */}
          <div className="flex flex-col gap-3 mb-5">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900">
                All Product ({filteredProducts.length}
                {hasActiveFilters ? ` of ${products.length}` : ""})
              </h3>

              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={clearFilters}
                  className="text-xs font-semibold text-emerald-700 hover:underline cursor-pointer"
                >
                  Clear Filters
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search SKU, barcode, product, variant..."
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-800 placeholder:text-slate-400 focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <div>
                <select
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 focus:border-emerald-500 focus:outline-none"
                >
                  <option value="ALL">All Categories</option>
                  {availableCategories.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <select
                  value={unitFilter}
                  onChange={(e) => setUnitFilter(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 focus:border-emerald-500 focus:outline-none"
                >
                  <option value="ALL">All Units</option>
                  {availableUnits.map((u) => (
                    <option key={u} value={u}>
                      Unit: {u}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <select
                  value={stockFilter}
                  onChange={(e) =>
                    setStockFilter(
                      e.target.value as "ALL" | "LOW" | "OUT" | "IN_STOCK"
                    )
                  }
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 focus:border-emerald-500 focus:outline-none"
                >
                  <option value="ALL">All Stock Status</option>
                  <option value="IN_STOCK">Healthy Stock (&gt; Min Alert)</option>
                  <option value="LOW">Low Stock (&le; Min Alert)</option>
                  <option value="OUT">Out of Stock (0)</option>
                </select>
              </div>
            </div>
          </div>

          {loading ? (
            <p className="text-sm text-slate-500 py-10 text-center">
              Loading products...
            </p>
          ) : products.length === 0 ? (
            <p className="text-sm text-slate-500 py-10 text-center">
              No products in your catalog yet. Click &ldquo;Create New Product&rdquo; or &ldquo;Upload from Excel&rdquo; above to add items.
            </p>
          ) : filteredProducts.length === 0 ? (
            <div className="py-10 text-center space-y-2">
              <p className="text-sm text-slate-500">
                No products match your current search or filters.
              </p>
              <button
                type="button"
                onClick={clearFilters}
                className="text-xs font-semibold text-emerald-600 hover:underline cursor-pointer"
              >
                Reset search &amp; filters
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs uppercase text-slate-400">
                    <th className="pb-3 font-medium">Image</th>
                    <th className="pb-3 font-medium">SKU</th>
                    <th className="pb-3 font-medium">Product Name</th>
                    <th className="pb-3 font-medium">Category</th>
                    <th className="pb-3 font-medium">Unit</th>
                    <th className="pb-3 font-medium">In Stock</th>
                    <th className="pb-3 font-medium">Min Alert</th>
                    <th className="pb-3 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredProducts.map((p) => {
                    const isLow = p.stock_qty <= p.reorder_level;
                    const pVariants = p.variants || [];
                    return (
                      <tr key={p.id} className="hover:bg-slate-50">
                        <td className="py-2.5">
                          {p.image_url ? (
                            <img
                              src={p.image_url}
                              alt={p.name}
                              className="h-9 w-9 rounded-md border border-slate-200 object-cover bg-white"
                            />
                          ) : (
                            <div className="flex h-9 w-9 items-center justify-center rounded-md border border-dashed border-slate-200 bg-slate-50 text-[10px] font-medium text-slate-400">
                              No Img
                            </div>
                          )}
                        </td>
                        <td className="py-3 font-semibold text-slate-800">
                          {p.sku}
                        </td>
                        <td className="py-3 font-medium text-slate-900">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span>{p.name}</span>
                            {(p.is_variable || pVariants.length > 0) && (
                              <span className="inline-flex rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700">
                                Variable ({pVariants.length})
                              </span>
                            )}
                          </div>
                          {p.barcode && (
                            <div className="text-[11px] font-normal text-slate-400">
                              Barcode: {p.barcode}
                            </div>
                          )}
                          {pVariants.length > 0 && (
                            <div className="text-[11px] font-normal text-slate-500 mt-0.5">
                              {pVariants.map((v) => v.label).join(", ")}
                            </div>
                          )}
                        </td>
                        <td className="py-3 text-slate-500">{p.category}</td>
                        <td className="py-3 text-slate-600">{p.unit}</td>
                        <td className="py-3">
                          <span
                            className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                              isLow
                                ? "bg-rose-50 text-rose-700"
                                : "bg-slate-100 text-slate-800"
                            }`}
                          >
                            {p.stock_qty} {p.unit}
                          </span>
                        </td>
                        <td className="py-3 text-slate-600">
                          {p.reorder_level}
                        </td>
                        <td className="py-3 text-right space-x-3">
                          <button
                            type="button"
                            disabled={isPending}
                            onClick={() => openEditModal(p)}
                            className="text-xs font-medium text-blue-600 hover:underline disabled:opacity-50 cursor-pointer"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            disabled={isPending}
                            onClick={() => handleDeleteProduct(p.id)}
                            className="text-xs font-medium text-rose-600 hover:underline disabled:opacity-50 cursor-pointer"
                          >
                            Delete
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Manage Categories Popup Modal */}
      {isCategoryModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-lg font-semibold text-slate-900">
                Product Categories
              </h3>
              <button
                type="button"
                onClick={() => setIsCategoryModalOpen(false)}
                className="text-sm font-medium text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form
              onSubmit={handleCreateCategoryModalSubmit}
              className="flex gap-2"
            >
              <input
                type="text"
                value={newCategoryName}
                onChange={(e) => setNewCategoryName(e.target.value)}
                placeholder="New category name (e.g. Electronics)"
                className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
              />
              <button
                type="submit"
                className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 transition cursor-pointer"
              >
                Add
              </button>
            </form>

            {categoryError && (
              <p className="text-xs font-medium text-rose-600">
                {categoryError}
              </p>
            )}

            <div className="max-h-64 overflow-y-auto divide-y divide-slate-100 rounded-lg border border-slate-200">
              {categories.length === 0 ? (
                <p className="p-4 text-xs text-slate-500 text-center">
                  No categories yet.
                </p>
              ) : (
                categories.map((cat) => {
                  const usedCount = products.filter(
                    (p) =>
                      (p.category || "General").toLowerCase() ===
                      cat.name.toLowerCase()
                  ).length;
                  return (
                    <div
                      key={cat.id}
                      className="flex items-center justify-between px-3.5 py-2.5 text-sm"
                    >
                      <div>
                        <span className="font-medium text-slate-800">
                          {cat.name}
                        </span>
                        <span className="ml-2 text-xs text-slate-400">
                          ({usedCount} {usedCount === 1 ? "item" : "items"})
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDeleteCategory(cat)}
                        className="text-xs font-medium text-rose-600 hover:underline cursor-pointer"
                      >
                        Delete
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* Create / Edit Product Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 overflow-y-auto">
          <div className="w-full max-w-2xl rounded-xl border border-slate-200 bg-white p-6 shadow-xl my-8 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 mb-5">
              <h3 className="text-lg font-semibold text-slate-900">
                {editingProduct
                  ? `Edit Product (${editingProduct.sku})`
                  : "Create New Product"}
              </h3>
              <button
                type="button"
                onClick={closeModal}
                className="text-sm font-medium text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form
              onSubmit={handleSaveProduct}
              className="grid grid-cols-1 sm:grid-cols-2 gap-4"
            >
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  SKU / Code *
                </label>
                <input
                  required
                  value={sku}
                  onChange={(e) => setSku(e.target.value)}
                  placeholder="SKU-101"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-medium text-slate-600">
                    Category
                  </label>
                  <button
                    type="button"
                    onClick={() => setIsAddingInlineCategory((prev) => !prev)}
                    className="text-[11px] font-semibold text-emerald-700 hover:underline cursor-pointer"
                  >
                    {isAddingInlineCategory ? "Cancel" : "+ New Category"}
                  </button>
                </div>

                {isAddingInlineCategory ? (
                  <div className="flex gap-1.5">
                    <input
                      value={inlineCategoryName}
                      onChange={(e) => setInlineCategoryName(e.target.value)}
                      placeholder="Category name"
                      className="flex-1 rounded-lg border border-slate-300 px-2.5 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={handleSaveInlineCategory}
                      className="rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700 cursor-pointer"
                    >
                      Save
                    </button>
                  </div>
                ) : (
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                  >
                    {availableCategories.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Product Name *
                </label>
                <input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Thermal Labels Roll"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Barcode{" "}
                  <span className="text-slate-400 font-normal">(Optional)</span>
                </label>
                <input
                  type="text"
                  value={barcode}
                  onChange={(e) => setBarcode(e.target.value)}
                  placeholder="e.g. 6291234567890"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Unit
                </label>
                <select
                  value={unit}
                  onChange={(e) => setUnit(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                >
                  <option value="pcs">Pieces (pcs)</option>
                  <option value="box">Box</option>
                  <option value="carton">Carton</option>
                  <option value="roll">Roll</option>
                  <option value="kg">Kilogram (kg)</option>
                  <option value="ltr">Liter (ltr)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Min Alert
                </label>
                <input
                  type="number"
                  min="0"
                  value={reorderLevel}
                  onChange={(e) => setReorderLevel(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Cost Price
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={costPrice}
                  onChange={(e) => setCostPrice(e.target.value)}
                  placeholder="0.00"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Selling Price
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={sellingPrice}
                  onChange={(e) => setSellingPrice(e.target.value)}
                  placeholder="0.00"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                />
              </div>

              {/* Variable Product Option */}
              <div className="sm:col-span-2 rounded-lg border border-slate-200 bg-slate-50/70 p-4 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold text-slate-800">
                      Product Type
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Choose Variable Product to add custom options like Color, Size, GB, or anything else.
                    </p>
                  </div>

                  <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={isVariable}
                      onChange={(e) => setIsVariable(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                    />
                    <span className="text-xs font-semibold text-slate-800">
                      Variable Product
                    </span>
                  </label>
                </div>

                {isVariable && (
                  <div className="space-y-4 pt-3 border-t border-slate-200">
                    {/* Custom Variation Attributes */}
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-slate-700">
                          Variation Options (e.g. Color, Size, GB)
                        </span>
                        <button
                          type="button"
                          onClick={handleAddVariationGroup}
                          className="rounded-md border border-emerald-600 bg-white px-2.5 py-1 text-xs font-semibold text-emerald-700 hover:bg-emerald-50 cursor-pointer"
                        >
                          + Add Option Group
                        </button>
                      </div>

                      {variationGroups.map((grp) => (
                        <div
                          key={grp.id}
                          className="rounded-lg border border-slate-200 bg-white p-3 space-y-2.5"
                        >
                          <div className="flex items-center gap-2">
                            <input
                              type="text"
                              value={grp.name}
                              onChange={(e) =>
                                handleGroupNameChange(grp.id, e.target.value)
                              }
                              placeholder="Option name (e.g. Color, Size, GB)"
                              className="w-40 sm:w-48 rounded-md border border-slate-300 px-2.5 py-1.5 text-xs font-medium text-slate-800 placeholder:font-normal placeholder:text-slate-400 focus:border-emerald-500 focus:outline-none"
                            />
                            <input
                              type="text"
                              value={grp.draftValue}
                              onChange={(e) =>
                                handleGroupDraftChange(grp.id, e.target.value)
                              }
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  e.preventDefault();
                                  handleAddGroupValue(grp.id);
                                }
                              }}
                              placeholder="Values (e.g. Red, Blue or 128GB, 256GB)"
                              className="flex-1 rounded-md border border-slate-300 px-2.5 py-1.5 text-xs text-slate-800 placeholder:text-slate-400 focus:border-emerald-500 focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={() => handleAddGroupValue(grp.id)}
                              className="rounded-md bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
                            >
                              Add
                            </button>
                            {variationGroups.length > 1 && (
                              <button
                                type="button"
                                onClick={() => handleRemoveVariationGroup(grp.id)}
                                className="text-xs font-medium text-rose-600 hover:underline px-1 cursor-pointer"
                              >
                                Remove
                              </button>
                            )}
                          </div>

                          {grp.values.length > 0 && (
                            <div className="flex flex-wrap gap-1.5">
                              {grp.values.map((val) => (
                                <span
                                  key={val}
                                  className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-xs font-medium text-emerald-800"
                                >
                                  {val}
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleRemoveGroupValue(grp.id, val)
                                    }
                                    className="text-emerald-700 hover:text-rose-600 font-bold cursor-pointer"
                                  >
                                    ×
                                  </button>
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>

                    {/* Generated Variations List */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-slate-700">
                          Variations ({variants.length})
                        </span>
                        <button
                          type="button"
                          onClick={handleRegenerateVariants}
                          className="text-xs font-semibold text-emerald-700 hover:underline cursor-pointer"
                        >
                          Generate Combinations
                        </button>
                      </div>

                      {variants.length === 0 ? (
                        <p className="rounded-lg border border-dashed border-slate-300 bg-white p-3 text-xs text-slate-400 text-center">
                          Add option values above (such as Red, Blue or 128GB, 256GB) to build variations.
                        </p>
                      ) : (
                        <div className="max-h-52 overflow-y-auto rounded-lg border border-slate-200 bg-white divide-y divide-slate-100">
                          {variants.map((v, idx) => (
                            <div
                              key={v.id || `${v.label}-${idx}`}
                              className="grid grid-cols-1 sm:grid-cols-12 gap-2 p-2.5 items-center text-xs"
                            >
                              <div className="sm:col-span-4">
                                <input
                                  type="text"
                                  value={v.label}
                                  onChange={(e) =>
                                    handleVariantFieldChange(
                                      idx,
                                      "label",
                                      e.target.value
                                    )
                                  }
                                  placeholder="Variation name"
                                  className="w-full rounded border border-slate-300 px-2 py-1 text-xs font-medium text-slate-800 focus:border-emerald-500 focus:outline-none"
                                />
                              </div>
                              <div className="sm:col-span-3">
                                <input
                                  type="text"
                                  value={v.sku}
                                  onChange={(e) =>
                                    handleVariantFieldChange(
                                      idx,
                                      "sku",
                                      e.target.value
                                    )
                                  }
                                  placeholder="Variant SKU"
                                  className="w-full rounded border border-slate-300 px-2 py-1 text-xs focus:border-emerald-500 focus:outline-none"
                                />
                              </div>
                              <div className="sm:col-span-3">
                                <input
                                  type="text"
                                  value={v.barcode || ""}
                                  onChange={(e) =>
                                    handleVariantFieldChange(
                                      idx,
                                      "barcode",
                                      e.target.value
                                    )
                                  }
                                  placeholder="Barcode (opt)"
                                  className="w-full rounded border border-slate-300 px-2 py-1 text-xs focus:border-emerald-500 focus:outline-none"
                                />
                              </div>
                              <div className="sm:col-span-2 flex items-center justify-end gap-1.5">
                                <input
                                  type="number"
                                  min="0"
                                  value={v.reorder_level}
                                  onChange={(e) =>
                                    handleVariantFieldChange(
                                      idx,
                                      "reorder_level",
                                      e.target.value
                                    )
                                  }
                                  title="Min Alert"
                                  className="w-14 rounded border border-slate-300 px-1.5 py-1 text-xs focus:border-emerald-500 focus:outline-none"
                                />
                                <button
                                  type="button"
                                  onClick={() => handleRemoveVariantRow(idx)}
                                  className="text-rose-600 hover:underline font-medium cursor-pointer"
                                >
                                  ×
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Product Thumbnail Upload */}
              <div className="sm:col-span-2 rounded-lg border border-slate-200 bg-slate-50/50 p-3.5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-medium text-slate-700">
                    Product Thumbnail{" "}
                    <span className="text-slate-400 font-normal">
                      (Optional, auto-compressed)
                    </span>
                  </label>
                  {imageUrl && (
                    <button
                      type="button"
                      onClick={() => {
                        setImageUrl(null);
                        setImageError(null);
                      }}
                      className="text-xs font-medium text-rose-600 hover:underline cursor-pointer"
                    >
                      Remove Image
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-4">
                  {imageUrl ? (
                    <img
                      src={imageUrl}
                      alt="Product preview"
                      className="h-14 w-14 rounded-lg border border-slate-200 object-cover bg-white shrink-0"
                    />
                  ) : (
                    <div className="flex h-14 w-14 items-center justify-center rounded-lg border border-dashed border-slate-300 bg-white text-[11px] text-slate-400 shrink-0">
                      No Img
                    </div>
                  )}

                  <div className="flex-1">
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleImageChange}
                      className="block w-full text-xs text-slate-600 file:mr-3 file:rounded-lg file:border file:border-slate-300 file:bg-white file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-slate-700 hover:file:bg-slate-50 cursor-pointer"
                    />
                    {imageError && (
                      <p className="mt-1 text-xs text-rose-600">{imageError}</p>
                    )}
                  </div>
                </div>
              </div>

              <div className="sm:col-span-2 rounded-lg bg-slate-50 border border-slate-200 px-3.5 py-2.5 text-xs text-slate-600">
                {editingProduct ? (
                  <span>
                    Current Stock:{" "}
                    <strong className="text-slate-900">
                      {editingProduct.stock_qty} {editingProduct.unit}
                    </strong>{" "}
                    — Stock quantities are added or adjusted through{" "}
                    <strong>Purchases (Stock In)</strong>.
                  </span>
                ) : (
                  <span>
                    Initial Stock will start at{" "}
                    <strong className="text-slate-900">0</strong>. Add stock
                    quantities through <strong>Purchases (Stock In)</strong>.
                  </span>
                )}
              </div>

              <div className="sm:col-span-2 flex justify-end gap-3 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={closeModal}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isPending}
                  className="rounded-lg bg-emerald-600 px-5 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60 transition cursor-pointer"
                >
                  {isPending
                    ? "Saving..."
                    : editingProduct
                    ? "Update Product"
                    : "Save Product"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}