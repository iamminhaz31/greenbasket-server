import crypto from "node:crypto";
import { ObjectId } from "mongodb";
import { getDb } from "../config/db.js";
import { PAYMENT_METHODS } from "../config/constants.js";
import { HttpError } from "../utils/HttpError.js";
import { insertOrdersForGroups, priceCart, releaseStock, reserveStock } from "./orders.js";
import { createGatewaySession, validateGatewayPayment } from "./sslcommerz.js";

// A payment that stays unpaid for this long gives its stock back
const PENDING_MINUTES = 30;
// SSLCommerz does not accept a payment smaller than this
const MIN_ONLINE_AMOUNT = 10;

const round2 = (value) => Math.round(value * 100) / 100;

function itemsOf(groups) {
  return groups.flatMap((group) =>
    group.items.map((item) => ({ productId: item.productId, quantity: item.quantity }))
  );
}

// Moves one pending payment to "expired" and gives its stock back (only once)
async function expirePayment(db, id) {
  const payment = await db.collection("payments").findOneAndUpdate(
    { _id: id, status: "pending" },
    { $set: { status: "expired", expiredAt: new Date(), updatedAt: new Date() } },
    { returnDocument: "after" }
  );
  if (payment) await releaseStock(db, payment.reservedItems);
}

// Customers who left the payment page do not keep the stock forever
async function expireStalePayments(db) {
  const cutoff = new Date(Date.now() - PENDING_MINUTES * 60 * 1000);
  const stale = await db
    .collection("payments")
    .find({ status: "pending", createdAt: { $lt: cutoff } })
    .limit(20)
    .toArray();

  for (const payment of stale) {
    await expirePayment(db, payment._id);
  }
}

// Starts an online payment: checks prices, keeps the stock aside and opens the payment page
export async function startOnlinePayment({ user, cartItems, delivery }) {
  const db = await getDb();
  const payments = db.collection("payments");

  await expireStalePayments(db);

  // Only one open payment per customer. An older one is closed first.
  const open = await payments.find({ customerId: user.id, status: "pending" }).toArray();
  for (const payment of open) {
    await expirePayment(db, payment._id);
  }

  const { groups, summary, issues } = await priceCart(cartItems);
  if (issues.length > 0) {
    throw new HttpError(409, "Some items in your cart changed. Please review your cart.", {
      issues,
    });
  }

  const amount = round2(summary.total);
  if (amount < MIN_ONLINE_AMOUNT) {
    throw new HttpError(
      400,
      `Online payment needs a total of at least ৳${MIN_ONLINE_AMOUNT}. Please choose Cash on Delivery.`
    );
  }

  const reservation = await reserveStock(db, groups);
  if (!reservation.ok) {
    throw new HttpError(409, "Some items just went out of stock. Please review your cart.");
  }

  // SSLCommerz allows at most 30 characters here
  const tranId = `GBT-${Date.now().toString(36).toUpperCase()}-${crypto
    .randomBytes(3)
    .toString("hex")
    .toUpperCase()}`;
  const now = new Date();

  await payments.insertOne({
    tranId,
    customerId: user.id,
    customerName: user.name,
    customerEmail: user.email,
    amount,
    groups,
    delivery,
    reservedItems: reservation.reserved,
    status: "pending",
    orderIds: [],
    orderNumbers: [],
    createdAt: now,
    updatedAt: now,
  });

  try {
    const session = await createGatewaySession({
      tranId,
      amount,
      customer: user,
      delivery,
    });

    await payments.updateOne(
      { tranId },
      { $set: { sessionKey: session.sessionKey, updatedAt: new Date() } }
    );

    return { tranId, gatewayUrl: session.gatewayUrl };
  } catch (error) {
    console.error("Could not start the online payment:", error.message);
    await payments.updateOne(
      { tranId, status: "pending" },
      { $set: { status: "failed", updatedAt: new Date() } }
    );
    await releaseStock(db, reservation.reserved).catch(() => {});
    throw new HttpError(
      502,
      "Could not open the payment page. Please try again or choose Cash on Delivery."
    );
  }
}

// Called when SSLCommerz says the payment succeeded (browser redirect and IPN both use this).
// Safe to call many times: orders are created only once.
export async function finalizePayment({ tranId, valId }) {
  const db = await getDb();
  const payments = db.collection("payments");

  if (!tranId) return { state: "invalid" };

  const existing = await payments.findOne({ tranId });
  if (!existing) return { state: "invalid" };

  if (existing.status === "paid") return { state: "paid", payment: existing };
  if (existing.status === "processing") return { state: "processing", payment: existing };
  if (existing.status === "refund_required") return { state: "refund_required", payment: existing };
  if (existing.status === "cancelled") return { state: "cancelled", payment: existing };
  if (existing.status === "failed") return { state: "failed", payment: existing };

  // Status is "pending" or "expired" from here. First ask SSLCommerz if the payment is real.
  if (!valId) return { state: "invalid", payment: existing };

  const validation = await validateGatewayPayment(valId);
  const statusOk = ["VALID", "VALIDATED"].includes(String(validation?.status));
  const idOk = validation?.tran_id === tranId;
  const amountOk = Math.abs(Number(validation?.amount) - existing.amount) < 0.01;
  const currencyOk = String(validation?.currency_type ?? "BDT").toUpperCase() === "BDT";

  if (!statusOk || !idOk || !amountOk || !currencyOk) {
    console.error("Payment validation failed:", {
      tranId,
      status: validation?.status,
      amount: validation?.amount,
    });
    return { state: "invalid", payment: existing };
  }

  // Only one request can win this step, the others see "processing"
  const claimed = await payments.findOneAndUpdate(
    { tranId, status: { $in: ["pending", "expired"] } },
    { $set: { status: "processing", processingAt: new Date(), updatedAt: new Date() } },
    { returnDocument: "before" }
  );

  if (!claimed) {
    const latest = await payments.findOne({ tranId });
    return { state: latest?.status === "paid" ? "paid" : "processing", payment: latest };
  }

  const wasExpired = claimed.status === "expired";
  let reservedAgain = null;

  try {
    // The stock was given back when the payment expired, so take it again
    if (wasExpired) {
      const reservation = await reserveStock(db, claimed.groups);
      if (!reservation.ok) {
        await payments.updateOne(
          { tranId },
          {
            $set: {
              status: "refund_required",
              valId,
              bankTranId: validation.bank_tran_id ?? null,
              updatedAt: new Date(),
            },
          }
        );
        return { state: "refund_required", payment: await payments.findOne({ tranId }) };
      }
      reservedAgain = reservation.reserved;
    }

    const paidAt = new Date();
    const orders = await insertOrdersForGroups(db, {
      customer: { id: claimed.customerId, name: claimed.customerName, email: claimed.customerEmail },
      groups: claimed.groups,
      delivery: claimed.delivery,
      paymentMethod: PAYMENT_METHODS.ONLINE,
      payment: {
        status: "paid",
        transactionId: tranId,
        paidAt,
        extra: {
          paymentGateway: "SSLCommerz",
          bankTransactionId: validation.bank_tran_id ?? null,
          cardType: validation.card_type ?? null,
        },
      },
    });

    const paid = await payments.findOneAndUpdate(
      { tranId },
      {
        $set: {
          status: "paid",
          paidAt,
          valId,
          bankTranId: validation.bank_tran_id ?? null,
          cardType: validation.card_type ?? null,
          orderIds: orders.map((order) => String(order._id)),
          orderNumbers: orders.map((order) => order.orderNumber),
          updatedAt: new Date(),
        },
      },
      { returnDocument: "after" }
    );

    return { state: "paid", payment: paid };
  } catch (error) {
    // Something broke: put everything back so a retry (or the IPN call) can finish the job
    if (reservedAgain) await releaseStock(db, reservedAgain).catch(() => {});
    await payments.updateOne(
      { tranId },
      { $set: { status: wasExpired ? "expired" : "pending", updatedAt: new Date() } }
    );
    throw error;
  }
}

// Called when the customer cancels, or the payment fails. Gives the stock back.
export async function markPaymentUnsuccessful(tranId, status) {
  if (!tranId) return null;

  const db = await getDb();
  const before = await db.collection("payments").findOneAndUpdate(
    { tranId, status: { $in: ["pending", "expired"] } },
    { $set: { status, endedAt: new Date(), updatedAt: new Date() } },
    { returnDocument: "before" }
  );

  // Stock is still held only if the payment was "pending"
  if (before?.status === "pending") {
    await releaseStock(db, before.reservedItems);
  }

  return db.collection("payments").findOne({ tranId });
}

// What the customer sees on the result page
export async function getPaymentForCustomer(tranId, customerId) {
  const db = await getDb();
  const payment = await db.collection("payments").findOne({ tranId });

  if (!payment || payment.customerId !== customerId) {
    throw new HttpError(404, "Payment not found");
  }

  const orderIds = (payment.orderIds ?? [])
    .filter((id) => /^[a-f\d]{24}$/i.test(id))
    .map((id) => new ObjectId(id));

  const orders = orderIds.length
    ? await db
        .collection("orders")
        .find(
          { _id: { $in: orderIds } },
          { projection: { orderNumber: 1, storeName: 1, total: 1, status: 1 } }
        )
        .toArray()
    : [];

  return {
    tranId: payment.tranId,
    status: payment.status,
    amount: payment.amount,
    paidAt: payment.paidAt ?? null,
    orders,
  };
}