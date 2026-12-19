import { Router } from "express";
import { ObjectId } from "mongodb";
import { getDb } from "../config/db.js";
import { CATEGORIES, LOW_STOCK_LIMIT, ROLES } from "../config/constants.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { ensureStore } from "../services/stores.js";
import { validateProduct } from "../validators/product.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { buildPagination, buildSearchClause, parsePagination } from "../utils/helpers.js";

const router = Router();

router.use(requireAuth, requireRole(ROLES.MANAGER));

// List products of my store (search, category, stock status, pagination)
router.get(
  "/",
  asyncHandler(async (req, res) => {
    const store = await ensureStore(req.user);
    const db = await getDb();
    const { page, limit, skip } = parsePagination(req.query, 12, 48);

    const filter = { storeId: String(store._id) };

    const category = String(req.query.category ?? "");
    if (CATEGORIES.includes(category)) filter.category = category;

    const searchClause = buildSearchClause(req.query.search);
    if (searchClause) Object.assign(filter, searchClause);

    const status = String(req.query.status ?? "");
    if (status === "available") filter.stock = { $gt: 0 };
    else if (status === "low") filter.stock = { $gt: 0, $lte: LOW_STOCK_LIMIT };
    else if (status === "out") filter.stock = 0;

    const products = db.collection("products");
    const [items, total] = await Promise.all([
      products.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).toArray(),
      products.countDocuments(filter),
    ]);

    res.json({ products: items, pagination: buildPagination(total, page, limit), store });
  })
);

// Add a product to my store
router.post(
  "/",
  asyncHandler(async (req, res) => {
    const { errors, data } = validateProduct(req.body ?? {});
    if (!data) {
      return res.status(400).json({ message: "Please fix the highlighted fields", errors });
    }

    const store = await ensureStore(req.user);
    const db = await getDb();
    const now = new Date();

    const product = {
      ...data,
      storeId: String(store._id),
      storeName: store.name,
      managerId: req.user.id,
      createdAt: now,
      updatedAt: now,
    };

    const result = await db.collection("products").insertOne(product);

    res.status(201).json({
      message: "Product added successfully",
      product: { _id: result.insertedId, ...product },
    });
  })
);

// Update a product (only if it belongs to my store)
router.put(
  "/:id",
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    if (!ObjectId.isValid(id)) {
      return res.status(404).json({ message: "Product not found" });
    }

    const { errors, data } = validateProduct(req.body ?? {});
    if (!data) {
      return res.status(400).json({ message: "Please fix the highlighted fields", errors });
    }

    const store = await ensureStore(req.user);
    const db = await getDb();

    const updated = await db
      .collection("products")
      .findOneAndUpdate(
        { _id: new ObjectId(id), storeId: String(store._id) },
        { $set: { ...data, updatedAt: new Date() } },
        { returnDocument: "after" }
      );

    if (!updated) {
      return res.status(404).json({ message: "Product not found in your store" });
    }

    res.json({ message: "Product updated successfully", product: updated });
  })
);

// Delete a product (only if it belongs to my store)
router.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    if (!ObjectId.isValid(id)) {
      return res.status(404).json({ message: "Product not found" });
    }

    const store = await ensureStore(req.user);
    const db = await getDb();

    const result = await db
      .collection("products")
      .deleteOne({ _id: new ObjectId(id), storeId: String(store._id) });

    if (result.deletedCount === 0) {
      return res.status(404).json({ message: "Product not found in your store" });
    }

    res.json({ message: "Product deleted successfully" });
  })
);

export default router;