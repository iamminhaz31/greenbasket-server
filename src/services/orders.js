import crypto from "node:crypto";
import { ObjectId } from "mongodb";
import { getDb } from "../config/db.js";
import {
  CUSTOMER_CANCELLABLE,
  DELIVERY_CHARGE,
  FREE_DELIVERY_ABOVE,
  ORDER_STATUS,
  PAYMENT_METHODS,
} from "../config/constants.js";
import { HttpError } from "../utils/HttpError.js";

const OBJECT_ID = /^[a-f\d]{24}$/i;
const round2 = (value) => Math.round(value * 100) / 100;

// Never send the manager id to customers
export function publicOrder(order) {
  const { managerId, ...rest } = order;
  return rest;
}

// Prices every cart item from the database (never from the browser) and groups items by store
export async function priceCart(cartItems) {
  const db = await getDb();

  const products = await db
    .collection("products")
    .find({ _id: { $in: cartItems.map((item) => new ObjectId(item.productId)) } })
    .toArray();
  const productMap = new Map(products.map((product) => [String(product._id), product]));

  const storeIds = [...new Set(products.map((product) => product.storeId))]
    .filter((id) => OBJECT_ID.test(String(id)))
    .map((id) => new ObjectId(id));
  const stores = storeIds.length
    ? await db.collection("stores").find({ _id: { $in: storeIds } }).toArray()
    : [];
  const storeMap = new Map(stores.map((store) => [String(store._id), store]));

  const issues = [];
  const groupMap = new Map();

  for (const item of cartItems) {
    const product = productMap.get(item.productId);
    const store = product ? storeMap.get(product.storeId) : null;

    if (!product || !store || store.isActive === false) {
      issues.push({
        productId: item.productId,
        type: "unavailable",
        message: "This product is no longer available",
      });
      continue;
    }

    if (product.stock < item.quantity) {
      issues.push({
        productId: item.productId,
        type: "stock",
        available: Math.max(0, product.stock),
        message:
          product.stock > 0 ? `Only ${product.stock} left in stock` : "This product is out of stock",
      });
      continue;
    }

    const storeId = String(store._id);
    let group = groupMap.get(storeId);
    if (!group) {
      group = { storeId, storeName: store.name, managerId: store.managerId, items: [] };
      groupMap.set(storeId, group);
    }

    group.items.push({
      productId: String(product._id),
      name: product.name,
      image: product.image,
      unit: product.unit,
      price: product.price,
      finalPrice: product.finalPrice,
      quantity: item.quantity,
      lineTotal: round2(product.finalPrice * item.quantity),
    });
  }

  const groups = [...groupMap.values()].map((group) => {
    const subtotal = round2(group.items.reduce((sum, i) => sum + i.price * i.quantity, 0));
    const itemsTotal = round2(group.items.reduce((sum, i) => sum + i.lineTotal, 0));
    const discount = round2(subtotal - itemsTotal);
    const deliveryCharge = itemsTotal >= FREE_DELIVERY_ABOVE ? 0 : DELIVERY_CHARGE;

    return {
      ...group,
      subtotal,
      discount,
      deliveryCharge,
      total: round2(itemsTotal + deliveryCharge),
    };
  });

  const summary = {
    itemCount: groups.reduce(
      (sum, group) => sum + group.items.reduce((count, i) => count + i.quantity, 0),
      0
    ),
    subtotal: round2(groups.reduce((sum, g) => sum + g.subtotal, 0)),
    discount: round2(groups.reduce((sum, g) => sum + g.discount, 0)),
    deliveryCharge: round2(groups.reduce((sum, g) => sum + g.deliveryCharge, 0)),
    total: round2(groups.reduce((sum, g) => sum + g.total, 0)),
  };

  return { groups, summary, issues };
}

// Gives stock back (used when an order fails or is cancelled)
export async function releaseStock(db, items) {
  await Promise.all(
    items.map((item) =>
      db
        .collection("products")
        .updateOne(
          { _id: new ObjectId(item.productId) },
          { $inc: { stock: item.quantity }, $set: { updatedAt: new Date() } }
        )
    )
  );
}

// Takes stock one product at a time. A product can only go down if enough stock is left.
export async function reserveStock(db, groups) {
  const reserved = [];

  for (const group of groups) {
    for (const item of group.items) {
      const result = await db.collection("products").updateOne(
        { _id: new ObjectId(item.productId), stock: { $gte: item.quantity } },
        { $inc: { stock: -item.quantity }, $set: { updatedAt: new Date() } }
      );

      if (result.modifiedCount !== 1) {
        await releaseStock(db, reserved).catch(() => {});
        return { ok: false, reserved: [] };
      }
      reserved.push({ productId: item.productId, quantity: item.quantity });
    }
  }

  return { ok: true, reserved };
}

function generateOrderNumber() {
  const date = new Date().toISOString().slice(2, 10).replace(/-/g, "");
  const code = crypto.randomBytes(3).toString("hex").toUpperCase();
  return `GB-${date}-${code}`;
}

async function insertOrder(db, order) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const document = { ...order, orderNumber: generateOrderNumber() };
    try {
      const result = await db.collection("orders").insertOne(document);
      return { ...document, _id: result.insertedId };
    } catch (error) {
      // 11000 means the random order number already exists, so try another one
      if (error?.code !== 11000) throw error;
    }
  }
  throw new Error("Could not create a unique order number");
}

// Creates one order for every store. Used by Cash on Delivery and by successful online payments.
export async function insertOrdersForGroups(
  db,
  { customer, groups, delivery, paymentMethod, payment = {} }
) {
  const now = new Date();
  const created = [];

  try {
    for (const group of groups) {
      const order = await insertOrder(db, {
        customerId: customer.id,
        customerName: customer.name,
        customerEmail: customer.email,
        storeId: group.storeId,
        storeName: group.storeName,
        managerId: group.managerId,
        items: group.items,
        subtotal: group.subtotal,
        discount: group.discount,
        deliveryCharge: group.deliveryCharge,
        total: group.total,
        delivery,
        paymentMethod,
        paymentStatus: payment.status ?? "unpaid",
        transactionId: payment.transactionId ?? null,
        paidAt: payment.paidAt ?? null,
        ...(payment.extra ?? {}),
        status: ORDER_STATUS.PENDING,
        statusHistory: [{ status: ORDER_STATUS.PENDING, at: now }],
        createdAt: now,
        updatedAt: now,
      });
      created.push(order);
    }
  } catch (error) {
    // Undo everything so no half finished order is left behind
    await db
      .collection("orders")
      .deleteMany({ _id: { $in: created.map((order) => order._id) } })
      .catch(() => {});
    throw error;
  }

  return created;
}

// Cash on Delivery: places one order for every store in the cart
export async function createOrders({ user, cartItems, delivery, paymentMethod }) {
  const db = await getDb();

  const { groups, issues } = await priceCart(cartItems);
  if (issues.length > 0) {
    throw new HttpError(409, "Some items in your cart changed. Please review your cart.", {
      issues,
    });
  }

  const reservation = await reserveStock(db, groups);
  if (!reservation.ok) {
    throw new HttpError(409, "Some items just went out of stock. Please review your cart.");
  }

  try {
    return await insertOrdersForGroups(db, {
      customer: user,
      groups,
      delivery,
      paymentMethod,
    });
  } catch (error) {
    // The stock was taken for this order, so give it back
    await releaseStock(db, reservation.reserved).catch(() => {});
    throw error;
  }
}

// When a paid online order is cancelled, the money has to be returned to the customer
export async function markRefundIfNeeded(db, order) {
  if (order.paymentMethod === PAYMENT_METHODS.ONLINE && order.paymentStatus === "paid") {
    await db
      .collection("orders")
      .updateOne({ _id: order._id }, { $set: { refundStatus: "pending", updatedAt: new Date() } });
    return true;
  }
  return false;
}

// A customer cancels an order that the store has not started delivering yet
export async function cancelOrderForCustomer(orderId, customerId) {
  if (!OBJECT_ID.test(orderId)) throw new HttpError(404, "Order not found");

  const db = await getDb();
  const now = new Date();

  const updated = await db.collection("orders").findOneAndUpdate(
    { _id: new ObjectId(orderId), customerId, status: { $in: CUSTOMER_CANCELLABLE } },
    {
      $set: { status: ORDER_STATUS.CANCELLED, cancelledAt: now, updatedAt: now },
      $push: { statusHistory: { status: ORDER_STATUS.CANCELLED, at: now } },
    },
    { returnDocument: "after" }
  );

  if (!updated) {
    const existing = await db
      .collection("orders")
      .findOne({ _id: new ObjectId(orderId), customerId }, { projection: { status: 1 } });
    if (!existing) throw new HttpError(404, "Order not found");
    throw new HttpError(409, "This order can no longer be cancelled");
  }

  await releaseStock(db, updated.items);
  const refund = await markRefundIfNeeded(db, updated);

  return refund ? { ...updated, refundStatus: "pending" } : updated;
}