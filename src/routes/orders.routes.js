import { Router } from "express";
import { getDb } from "../config/db.js";
import {
  DELIVERY_CHARGE,
  FREE_DELIVERY_ABOVE,
  ORDER_STATUS,
  PAYMENT_METHODS,
  ROLES,
} from "../config/constants.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { parseCartItems, validateDelivery } from "../validators/order.js";
import {
  cancelOrderForCustomer,
  createOrders,
  priceCart,
  publicOrder,
} from "../services/orders.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { buildPagination, parsePagination } from "../utils/helpers.js";

const router = Router();

// Only customers place and manage their own orders here
router.use(requireAuth, requireRole(ROLES.CUSTOMER));

// Shows the verified prices of the cart before the order is placed
router.post(
  "/quote",
  asyncHandler(async (req, res) => {
    const cartItems = parseCartItems(req.body?.items);
    const { groups, summary, issues } = await priceCart(cartItems);

    res.json({
      groups: groups.map((group) => {
        const { managerId, ...publicGroup } = group;
        return publicGroup;
      }),
      summary,
      issues,
      delivery: { charge: DELIVERY_CHARGE, freeAbove: FREE_DELIVERY_ABOVE },
    });
  })
);

// Places the order (one order for every store in the cart)
router.post(
  "/",
  asyncHandler(async (req, res) => {
    const cartItems = parseCartItems(req.body?.items);

    const { errors, data: delivery } = validateDelivery(req.body?.delivery);
    if (Object.keys(errors).length > 0) {
      return res.status(400).json({ message: "Please fix the highlighted fields", errors });
    }

    if (req.body?.paymentMethod !== PAYMENT_METHODS.COD) {
      return res.status(400).json({
        message: "Please choose Cash on Delivery. Online payment is not available yet.",
      });
    }

    const orders = await createOrders({
      user: req.user,
      cartItems,
      delivery,
      paymentMethod: PAYMENT_METHODS.COD,
    });

    res.status(201).json({
      message: "Order placed successfully",
      orders: orders.map(publicOrder),
    });
  })
);

// My orders (filter by status, with pagination)
router.get(
  "/my",
  asyncHandler(async (req, res) => {
    const db = await getDb();
    const { page, limit, skip } = parsePagination(req.query, 10, 30);

    const filter = { customerId: req.user.id };
    const status = String(req.query.status ?? "");
    if (Object.values(ORDER_STATUS).includes(status)) filter.status = status;

    const orders = db.collection("orders");
    const [items, total] = await Promise.all([
      orders
        .find(filter, { projection: { managerId: 0 } })
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .toArray(),
      orders.countDocuments(filter),
    ]);

    res.json({ orders: items, pagination: buildPagination(total, page, limit) });
  })
);

// Cancel my order
router.patch(
  "/:id/cancel",
  asyncHandler(async (req, res) => {
    const order = await cancelOrderForCustomer(req.params.id, req.user.id);
    res.json({ message: "Order cancelled successfully", order: publicOrder(order) });
  })
);

export default router;