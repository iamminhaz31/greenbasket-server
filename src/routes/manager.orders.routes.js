import { Router } from "express";
import { getDb } from "../config/db.js";
import { ORDER_STATUS, ROLES } from "../config/constants.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { ensureStore } from "../services/stores.js";
import { updateOrderStatus } from "../services/managerOrders.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { buildPagination, escapeRegex, parsePagination } from "../utils/helpers.js";

const router = Router();

// Only store managers use these routes, and only for their own store
router.use(requireAuth, requireRole(ROLES.MANAGER));

// Orders of my store (status filter, search, pagination)
router.get(
  "/",
  asyncHandler(async (req, res) => {
    const store = await ensureStore(req.user);
    const storeId = String(store._id);
    const db = await getDb();
    const { page, limit, skip } = parsePagination(req.query, 10, 30);

    const filter = { storeId };

    const status = String(req.query.status ?? "");
    if (Object.values(ORDER_STATUS).includes(status)) filter.status = status;

    // Search by order number, customer name or phone number
    const search = String(req.query.search ?? "").trim().slice(0, 60);
    if (search) {
      const regex = new RegExp(escapeRegex(search), "i");
      filter.$or = [
        { orderNumber: regex },
        { customerName: regex },
        { "delivery.name": regex },
        { "delivery.phone": regex },
      ];
    }

    const orders = db.collection("orders");
    const [items, total, grouped] = await Promise.all([
      orders.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).toArray(),
      orders.countDocuments(filter),
      // Number of orders in every status, for the tabs
      orders
        .aggregate([{ $match: { storeId } }, { $group: { _id: "$status", count: { $sum: 1 } } }])
        .toArray(),
    ]);

    const counts = { all: 0 };
    for (const group of grouped) {
      counts[group._id] = group.count;
      counts.all += group.count;
    }

    res.json({
      orders: items,
      pagination: buildPagination(total, page, limit),
      counts,
      store: { _id: store._id, name: store.name },
    });
  })
);

// Move an order of my store to a new status
router.patch(
  "/:id/status",
  asyncHandler(async (req, res) => {
    const store = await ensureStore(req.user);

    const order = await updateOrderStatus({
      orderId: req.params.id,
      storeId: String(store._id),
      status: String(req.body?.status ?? ""),
    });

    res.json({ message: "Order status updated successfully", order });
  })
);

export default router;