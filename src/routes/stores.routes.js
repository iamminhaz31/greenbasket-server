import { Router } from "express";
import { getDb } from "../config/db.js";
import { ROLES } from "../config/constants.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { ensureStore } from "../services/stores.js";
import { asyncHandler } from "../utils/asyncHandler.js";

const router = Router();

// Public: all active stores with the number of products in stock
router.get(
  "/",
  asyncHandler(async (req, res) => {
    const db = await getDb();

    const [stores, counts] = await Promise.all([
      db
        .collection("stores")
        .find({ isActive: { $ne: false } }, { projection: { managerId: 0 } })
        .sort({ name: 1 })
        .toArray(),
      db
        .collection("products")
        .aggregate([
          { $match: { stock: { $gt: 0 } } },
          { $group: { _id: "$storeId", productCount: { $sum: 1 } } },
        ])
        .toArray(),
    ]);

    const countMap = new Map(counts.map((item) => [item._id, item.productCount]));

    res.json({
      stores: stores.map((store) => ({
        ...store,
        productCount: countMap.get(String(store._id)) || 0,
      })),
    });
  })
);

// Manager: own store
router.get(
  "/me",
  requireAuth,
  requireRole(ROLES.MANAGER),
  asyncHandler(async (req, res) => {
    const store = await ensureStore(req.user);
    res.json({ store });
  })
);

function validateStore(body) {
  const errors = {};
  const name = typeof body.name === "string" ? body.name.trim() : "";
  const description = typeof body.description === "string" ? body.description.trim() : "";
  const address = typeof body.address === "string" ? body.address.trim() : "";
  const phone = typeof body.phone === "string" ? body.phone.trim() : "";

  if (name.length < 2 || name.length > 60) {
    errors.name = "Store name must be 2-60 characters";
  }
  if (description.length > 300) {
    errors.description = "Description can be at most 300 characters";
  }
  if (address.length > 200) {
    errors.address = "Address can be at most 200 characters";
  }
  if (phone && !/^[0-9+\-\s]{7,20}$/.test(phone)) {
    errors.phone = "Enter a valid phone number";
  }

  return { errors, data: { name, description, address, phone } };
}

// Manager: update own store
router.put(
  "/me",
  requireAuth,
  requireRole(ROLES.MANAGER),
  asyncHandler(async (req, res) => {
    const { errors, data } = validateStore(req.body ?? {});
    if (Object.keys(errors).length > 0) {
      return res.status(400).json({ message: "Please fix the highlighted fields", errors });
    }

    const store = await ensureStore(req.user);
    const db = await getDb();

    const updated = await db
      .collection("stores")
      .findOneAndUpdate(
        { _id: store._id },
        { $set: { ...data, updatedAt: new Date() } },
        { returnDocument: "after" }
      );

    // Keep the store name on every product in sync
    await db
      .collection("products")
      .updateMany({ storeId: String(store._id) }, { $set: { storeName: data.name } });

    res.json({ message: "Store updated successfully", store: updated });
  })
);

export default router;