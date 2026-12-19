import { Router } from "express";
import { ObjectId } from "mongodb";
import { getDb } from "../config/db.js";
import { CATEGORIES } from "../config/constants.js";
import { getInactiveStoreIds } from "../services/stores.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import {
  buildPagination,
  buildSearchClause,
  numberParam,
  parsePagination,
} from "../utils/helpers.js";

const router = Router();

// Customers never need to see the manager id
const PUBLIC_PROJECTION = { managerId: 0 };

const SORTS = {
  newest: { createdAt: -1 },
  "price-asc": { finalPrice: 1, createdAt: -1 },
  "price-desc": { finalPrice: -1, createdAt: -1 },
  name: { name: 1 },
  discount: { discountPercent: -1, createdAt: -1 },
};

async function buildPublicFilter(query) {
  const filter = {};

  // Hide products of deactivated stores, and optionally filter by one store
  const inactiveStoreIds = await getInactiveStoreIds();
  const storeCondition = {};
  if (inactiveStoreIds.length > 0) storeCondition.$nin = inactiveStoreIds;
  if (query.store) storeCondition.$eq = String(query.store);
  if (Object.keys(storeCondition).length > 0) filter.storeId = storeCondition;

  const category = String(query.category ?? "");
  if (CATEGORIES.includes(category)) filter.category = category;

  const searchClause = buildSearchClause(query.search);
  if (searchClause) Object.assign(filter, searchClause);

  const minPrice = numberParam(query.minPrice);
  const maxPrice = numberParam(query.maxPrice);
  const price = {};
  if (minPrice !== undefined) price.$gte = minPrice;
  if (maxPrice !== undefined) price.$lte = maxPrice;
  if (Object.keys(price).length > 0) filter.finalPrice = price;

  if (query.inStock === "true") filter.stock = { $gt: 0 };
  if (query.onSale === "true") filter.discountPrice = { $type: "number" };

  return filter;
}

function clampLimit(value, fallback = 8, max = 24) {
  const number = Number.parseInt(String(value ?? fallback), 10);
  return Math.min(max, Math.max(1, number || fallback));
}

// Shop page: search, category, price, stock, sale, store, sort and pagination
router.get(
  "/",
  asyncHandler(async (req, res) => {
    const db = await getDb();
    const { page, limit, skip } = parsePagination(req.query, 12, 48);
    const filter = await buildPublicFilter(req.query);

    const sortKey = String(req.query.sort ?? "newest");
    const sort = Object.hasOwn(SORTS, sortKey) ? SORTS[sortKey] : SORTS.newest;

    const products = db.collection("products");
    const [items, total] = await Promise.all([
      products
        .find(filter, { projection: PUBLIC_PROJECTION })
        .sort(sort)
        .skip(skip)
        .limit(limit)
        .toArray(),
      products.countDocuments(filter),
    ]);

    res.json({ products: items, pagination: buildPagination(total, page, limit) });
  })
);

// Home page: newest products that are in stock
router.get(
  "/featured",
  asyncHandler(async (req, res) => {
    const db = await getDb();
    const filter = await buildPublicFilter({});
    filter.stock = { $gt: 0 };

    const products = await db
      .collection("products")
      .find(filter, { projection: PUBLIC_PROJECTION })
      .sort({ createdAt: -1 })
      .limit(clampLimit(req.query.limit))
      .toArray();

    res.json({ products });
  })
);

// Home page: products with an active discount
router.get(
  "/offers",
  asyncHandler(async (req, res) => {
    const db = await getDb();
    const filter = await buildPublicFilter({});
    filter.stock = { $gt: 0 };
    filter.discountPrice = { $type: "number" };

    const products = await db
      .collection("products")
      .find(filter, { projection: PUBLIC_PROJECTION })
      .sort({ discountPercent: -1, createdAt: -1 })
      .limit(clampLimit(req.query.limit))
      .toArray();

    res.json({ products });
  })
);

// Product details with store information
router.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    if (!ObjectId.isValid(id)) {
      return res.status(404).json({ message: "Product not found" });
    }

    const db = await getDb();
    const product = await db
      .collection("products")
      .findOne({ _id: new ObjectId(id) }, { projection: PUBLIC_PROJECTION });

    if (!product) {
      return res.status(404).json({ message: "Product not found" });
    }

    const store = ObjectId.isValid(product.storeId)
      ? await db
          .collection("stores")
          .findOne({ _id: new ObjectId(product.storeId) }, { projection: { managerId: 0 } })
      : null;

    if (!store || store.isActive === false) {
      return res.status(404).json({ message: "Product not found" });
    }

    res.json({ product, store });
  })
);

export default router;