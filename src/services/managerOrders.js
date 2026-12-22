import { ObjectId } from "mongodb";
import { getDb } from "../config/db.js";
import { ORDER_STATUS, PAYMENT_METHODS } from "../config/constants.js";
import { statusesBefore } from "../config/orderFlow.js";
import { HttpError } from "../utils/HttpError.js";
import { markRefundIfNeeded, releaseStock } from "./orders.js";

const OBJECT_ID = /^[a-f\d]{24}$/i;

// A store manager moves an order of his own store to the next status
export async function updateOrderStatus({ orderId, storeId, status }) {
  if (!OBJECT_ID.test(orderId)) throw new HttpError(404, "Order not found");

  const allowedFrom = statusesBefore(status);
  if (allowedFrom.length === 0) throw new HttpError(400, "Choose a valid status");

  const db = await getDb();
  const filter = { _id: new ObjectId(orderId), storeId };

  const existing = await db.collection("orders").findOne(filter);
  if (!existing) throw new HttpError(404, "Order not found");

  if (!allowedFrom.includes(existing.status)) {
    throw new HttpError(409, "This order cannot be moved to that status from its current status");
  }

  const now = new Date();
  const changes = { status, updatedAt: now };

  if (status === ORDER_STATUS.CANCELLED) changes.cancelledAt = now;

  if (status === ORDER_STATUS.DELIVERED) {
    changes.deliveredAt = now;
    // The customer pays cash to the delivery person, so the order is now paid
    if (existing.paymentMethod === PAYMENT_METHODS.COD && existing.paymentStatus === "unpaid") {
      changes.paymentStatus = "paid";
      changes.transactionId = `COD-${existing.orderNumber}`;
      changes.paidAt = now;
    }
  }

  // The status filter makes this safe even if two people click at the same time
  const updated = await db.collection("orders").findOneAndUpdate(
    { ...filter, status: { $in: allowedFrom } },
    {
      $set: changes,
      $push: { statusHistory: { status, at: now } },
    },
    { returnDocument: "after" }
  );

  if (!updated) {
    throw new HttpError(409, "This order was just updated by someone else. Please refresh.");
  }

  // A cancelled order gives its stock back, and a paid online order needs a refund
  if (status === ORDER_STATUS.CANCELLED) {
    await releaseStock(db, updated.items);
    await markRefundIfNeeded(db, updated);
  }

  return updated;
}