import { Router } from "express";
import { ObjectId } from "mongodb";
import { getDb } from "../config/db.js";
import { PAYMENT_METHODS, ROLES } from "../config/constants.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { HttpError } from "../utils/HttpError.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { buildPagination, escapeRegex, parsePagination } from "../utils/helpers.js";
import { userFilter } from "../utils/users.js";

const router = Router();
const OBJECT_ID = /^[a-f\d]{24}$/i;
const round2 = (value) => Math.round(value * 100) / 100;

// Only the admin can use these routes
router.use(requireAuth, requireRole(ROLES.ADMIN));

// All store managers with their store, product count and order count
router.get(
  "/managers",
  asyncHandler(async (req, res) => {
    const db = await getDb();
    const { page, limit, skip } = parsePagination(req.query, 10, 30);

    const filter = { role: ROLES.MANAGER };

    const status = String(req.query.status ?? "");
    if (status === "active") filter.isActive = { $ne: false };
    else if (status === "inactive") filter.isActive = false;

    const search = String(req.query.search ?? "").trim().slice(0, 60);
    if (search) {
      const regex = new RegExp(escapeRegex(search), "i");
      filter.$or = [{ name: regex }, { email: regex }];
    }

    const users = db.collection("user");
    const [managers, total, grouped] = await Promise.all([
      users
        .find(filter, { projection: { name: 1, email: 1, image: 1, isActive: 1, createdAt: 1 } })
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .toArray(),
      users.countDocuments(filter),
      users
        .aggregate([
          { $match: { role: ROLES.MANAGER } },
          {
            $group: {
              _id: { $cond: [{ $eq: ["$isActive", false] }, "inactive", "active"] },
              count: { $sum: 1 },
            },
          },
        ])
        .toArray(),
    ]);

    const counts = { all: 0, active: 0, inactive: 0 };
    for (const group of grouped) {
      counts[group._id] = group.count;
      counts.all += group.count;
    }

    // Store, product and order numbers of the managers on this page
    const managerIds = managers.map((manager) => String(manager._id));
    const stores = managerIds.length
      ? await db.collection("stores").find({ managerId: { $in: managerIds } }).toArray()
      : [];
    const storeByManager = new Map(stores.map((store) => [store.managerId, store]));
    const storeIds = stores.map((store) => String(store._id));

    const [productCounts, orderCounts] = storeIds.length
      ? await Promise.all([
          db
            .collection("products")
            .aggregate([
              { $match: { storeId: { $in: storeIds } } },
              { $group: { _id: "$storeId", count: { $sum: 1 } } },
            ])
            .toArray(),
          db
            .collection("orders")
            .aggregate([
              { $match: { storeId: { $in: storeIds } } },
              { $group: { _id: "$storeId", count: { $sum: 1 } } },
            ])
            .toArray(),
        ])
      : [[], []];

    const productMap = new Map(productCounts.map((item) => [item._id, item.count]));
    const orderMap = new Map(orderCounts.map((item) => [item._id, item.count]));

    res.json({
      managers: managers.map((manager) => {
        const store = storeByManager.get(String(manager._id));
        const storeId = store ? String(store._id) : null;
        return {
          _id: String(manager._id),
          name: manager.name,
          email: manager.email,
          image: manager.image || null,
          isActive: manager.isActive !== false,
          createdAt: manager.createdAt,
          store: store ? { _id: storeId, name: store.name } : null,
          productCount: storeId ? (productMap.get(storeId) ?? 0) : 0,
          orderCount: storeId ? (orderMap.get(storeId) ?? 0) : 0,
        };
      }),
      pagination: buildPagination(total, page, limit),
      counts,
    });
  })
);

// Activate or deactivate a store manager
router.patch(
  "/managers/:id/status",
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    if (!OBJECT_ID.test(id)) throw new HttpError(404, "Manager not found");

    if (typeof req.body?.isActive !== "boolean") {
      throw new HttpError(400, "Choose active or inactive");
    }
    const isActive = req.body.isActive;

    const db = await getDb();
    const manager = await db
      .collection("user")
      .findOneAndUpdate(
        { $and: [userFilter(id), { role: ROLES.MANAGER }] },
        { $set: { isActive, updatedAt: new Date() } },
        { returnDocument: "after" }
      );

    if (!manager) throw new HttpError(404, "Manager not found");

    // A deactivated manager's store (and products) is hidden from customers
    await db
      .collection("stores")
      .updateOne({ managerId: id }, { $set: { isActive, updatedAt: new Date() } });

    // A deactivated manager is logged out everywhere
    if (!isActive) {
      await db
        .collection("session")
        .deleteMany({ userId: { $in: [id, new ObjectId(id)] } })
        .catch(() => {});
    }

    res.json({
      message: isActive
        ? "Manager activated successfully"
        : "Manager deactivated successfully",
      manager: { _id: id, isActive },
    });
  })
);

// All payment transactions (filter by payment status, search, pagination)
router.get(
  "/transactions",
  asyncHandler(async (req, res) => {
    const db = await getDb();
    const { page, limit, skip } = parsePagination(req.query, 10, 30);

    const filter = {};

    const paymentStatus = String(req.query.paymentStatus ?? "");
    if (["paid", "unpaid"].includes(paymentStatus)) filter.paymentStatus = paymentStatus;

    const method = String(req.query.method ?? "");
    if (Object.values(PAYMENT_METHODS).includes(method)) filter.paymentMethod = method;

    const search = String(req.query.search ?? "").trim().slice(0, 60);
    if (search) {
      const regex = new RegExp(escapeRegex(search), "i");
      filter.$or = [
        { orderNumber: regex },
        { transactionId: regex },
        { customerName: regex },
        { customerEmail: regex },
        { storeName: regex },
      ];
    }

    const orders = db.collection("orders");
    const [items, total, grouped] = await Promise.all([
      orders
        .find(filter, { projection: { items: 0, statusHistory: 0, delivery: 0, managerId: 0 } })
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .toArray(),
      orders.countDocuments(filter),
      // Money collected and money still to be collected (cancelled orders are not counted)
      orders
        .aggregate([
          { $match: { status: { $ne: "cancelled" } } },
          {
            $group: {
              _id: "$paymentStatus",
              count: { $sum: 1 },
              amount: { $sum: "$total" },
            },
          },
        ])
        .toArray(),
    ]);

    const summary = {
      paid: { count: 0, amount: 0 },
      unpaid: { count: 0, amount: 0 },
    };
    for (const group of grouped) {
      if (group._id === "paid" || group._id === "unpaid") {
        summary[group._id] = { count: group.count, amount: round2(group.amount) };
      }
    }

    res.json({
      transactions: items,
      pagination: buildPagination(total, page, limit),
      summary,
    });
  })
);

export default router;