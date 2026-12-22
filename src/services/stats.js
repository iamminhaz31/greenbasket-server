import { getDb } from "../config/db.js";
import { LOW_STOCK_LIMIT, ORDER_STATUS, ROLES } from "../config/constants.js";

// All days and months are counted in Bangladesh time
const TIMEZONE = "Asia/Dhaka";
const DHAKA_OFFSET_MS = 6 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const round2 = (value) => Math.round(value * 100) / 100;

// Revenue is money that was really paid. Cancelled orders are not counted.
const PAID_AND_ACTIVE = { paymentStatus: "paid", status: { $ne: ORDER_STATUS.CANCELLED } };
const REVENUE_VALUE = {
  $cond: [
    {
      $and: [{ $eq: ["$paymentStatus", "paid"] }, { $ne: ["$status", ORDER_STATUS.CANCELLED] }],
    },
    "$total",
    0,
  ],
};

// The last N days (today included) with their labels, and the start time of the first day
function lastDays(count) {
  const dhakaNow = new Date(Date.now() + DHAKA_OFFSET_MS);
  const days = [];

  for (let i = count - 1; i >= 0; i--) {
    const day = new Date(dhakaNow.getTime() - i * DAY_MS);
    days.push({
      date: day.toISOString().slice(0, 10),
      label: `${day.getUTCDate()} ${MONTHS[day.getUTCMonth()]}`,
    });
  }

  return { days, start: new Date(`${days[0].date}T00:00:00+06:00`) };
}

// The last N months (this month included) and the start time of the first month
function lastMonths(count) {
  const dhakaNow = new Date(Date.now() + DHAKA_OFFSET_MS);
  let year = dhakaNow.getUTCFullYear();
  let month = dhakaNow.getUTCMonth();
  const months = [];

  for (let i = 0; i < count; i++) {
    months.unshift({
      key: `${year}-${String(month + 1).padStart(2, "0")}`,
      label: MONTHS[month],
    });
    month -= 1;
    if (month < 0) {
      month = 11;
      year -= 1;
    }
  }

  return { months, start: new Date(`${months[0].key}-01T00:00:00+06:00`) };
}

// Every status appears in the result, even when its count is 0
function statusBreakdown(grouped) {
  const counts = new Map(grouped.map((row) => [row._id, row.count]));
  return Object.values(ORDER_STATUS).map((status) => ({ status, count: counts.get(status) ?? 0 }));
}

function summarizeOrders(breakdown) {
  const countOf = (status) => breakdown.find((item) => item.status === status)?.count ?? 0;

  return {
    total: breakdown.reduce((sum, item) => sum + item.count, 0),
    pending: countOf(ORDER_STATUS.PENDING),
    inProgress:
      countOf(ORDER_STATUS.CONFIRMED) + countOf(ORDER_STATUS.READY) + countOf(ORDER_STATUS.OUT),
    completed: countOf(ORDER_STATUS.DELIVERED),
    cancelled: countOf(ORDER_STATUS.CANCELLED),
  };
}

// Orders and revenue for every one of the last days (days without orders show 0)
async function dailySales(db, match, days, start) {
  const rows = await db
    .collection("orders")
    .aggregate([
      {
        $match: {
          ...match,
          status: { $ne: ORDER_STATUS.CANCELLED },
          createdAt: { $gte: start },
        },
      },
      {
        $group: {
          _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt", timezone: TIMEZONE } },
          orders: { $sum: 1 },
          revenue: { $sum: REVENUE_VALUE },
        },
      },
    ])
    .toArray();

  const byDate = new Map(rows.map((row) => [row._id, row]));

  return days.map((day) => ({
    date: day.date,
    label: day.label,
    orders: byDate.get(day.date)?.orders ?? 0,
    revenue: round2(byDate.get(day.date)?.revenue ?? 0),
  }));
}

// ---------------- Admin ----------------

export async function getAdminStats() {
  const db = await getDb();
  const { days, start } = lastDays(14);

  const [roleRows, stores, products, statusRows, revenueRows, daily, topStores] =
    await Promise.all([
      db
        .collection("user")
        .aggregate([{ $group: { _id: { $ifNull: ["$role", ROLES.CUSTOMER] }, count: { $sum: 1 } } }])
        .toArray(),
      db.collection("stores").countDocuments(),
      db.collection("products").countDocuments(),
      db
        .collection("orders")
        .aggregate([{ $group: { _id: "$status", count: { $sum: 1 } } }])
        .toArray(),
      db
        .collection("orders")
        .aggregate([{ $match: PAID_AND_ACTIVE }, { $group: { _id: null, revenue: { $sum: "$total" } } }])
        .toArray(),
      dailySales(db, {}, days, start),
      db
        .collection("orders")
        .aggregate([
          { $match: PAID_AND_ACTIVE },
          {
            $group: {
              _id: "$storeId",
              storeName: { $first: "$storeName" },
              orders: { $sum: 1 },
              sales: { $sum: "$total" },
            },
          },
          { $sort: { sales: -1 } },
          { $limit: 5 },
        ])
        .toArray(),
    ]);

  const roleCount = (role) => roleRows.find((row) => row._id === role)?.count ?? 0;
  const breakdown = statusBreakdown(statusRows);
  const orders = summarizeOrders(breakdown);

  return {
    totals: {
      customers: roleCount(ROLES.CUSTOMER),
      managers: roleCount(ROLES.MANAGER),
      stores,
      products,
      orders: orders.total,
      pendingOrders: orders.pending,
      deliveredOrders: orders.completed,
      revenue: round2(revenueRows[0]?.revenue ?? 0),
    },
    statusBreakdown: breakdown,
    daily,
    topStores: topStores.map((row) => ({
      storeId: row._id,
      storeName: row.storeName,
      orders: row.orders,
      sales: round2(row.sales),
    })),
  };
}

// ---------------- Store manager (own store only) ----------------

export async function getManagerStats(store) {
  const db = await getDb();
  const storeId = String(store._id);
  const { days, start } = lastDays(14);

  const [productRows, statusRows, salesRows, daily, topProducts] = await Promise.all([
    db
      .collection("products")
      .aggregate([
        { $match: { storeId } },
        {
          $group: {
            _id: null,
            total: { $sum: 1 },
            available: { $sum: { $cond: [{ $gt: ["$stock", 0] }, 1, 0] } },
            low: {
              $sum: {
                $cond: [
                  { $and: [{ $gt: ["$stock", 0] }, { $lte: ["$stock", LOW_STOCK_LIMIT] }] },
                  1,
                  0,
                ],
              },
            },
            out: { $sum: { $cond: [{ $lte: ["$stock", 0] }, 1, 0] } },
          },
        },
      ])
      .toArray(),
    db
      .collection("orders")
      .aggregate([{ $match: { storeId } }, { $group: { _id: "$status", count: { $sum: 1 } } }])
      .toArray(),
    db
      .collection("orders")
      .aggregate([
        { $match: { storeId, ...PAID_AND_ACTIVE } },
        { $group: { _id: null, sales: { $sum: "$total" } } },
      ])
      .toArray(),
    dailySales(db, { storeId }, days, start),
    db
      .collection("orders")
      .aggregate([
        { $match: { storeId, status: { $ne: ORDER_STATUS.CANCELLED } } },
        { $unwind: "$items" },
        {
          $group: {
            _id: "$items.productId",
            name: { $first: "$items.name" },
            quantity: { $sum: "$items.quantity" },
            sales: { $sum: "$items.lineTotal" },
          },
        },
        { $sort: { quantity: -1 } },
        { $limit: 5 },
      ])
      .toArray(),
  ]);

  const products = productRows[0] ?? { total: 0, available: 0, low: 0, out: 0 };
  const breakdown = statusBreakdown(statusRows);

  return {
    store: { _id: storeId, name: store.name },
    products: {
      total: products.total,
      available: products.available,
      low: products.low,
      out: products.out,
    },
    orders: summarizeOrders(breakdown),
    sales: round2(salesRows[0]?.sales ?? 0),
    statusBreakdown: breakdown,
    daily,
    topProducts: topProducts.map((row) => ({
      productId: row._id,
      name: row.name,
      quantity: row.quantity,
      sales: round2(row.sales),
    })),
  };
}

// ---------------- Customer (own orders only) ----------------

export async function getCustomerStats(customerId) {
  const db = await getDb();
  const { months, start } = lastMonths(6);
  const notCancelled = { customerId, status: { $ne: ORDER_STATUS.CANCELLED } };

  const [statusRows, spentRows, monthlyRows, recentOrders] = await Promise.all([
    db
      .collection("orders")
      .aggregate([{ $match: { customerId } }, { $group: { _id: "$status", count: { $sum: 1 } } }])
      .toArray(),
    db
      .collection("orders")
      .aggregate([{ $match: notCancelled }, { $group: { _id: null, spent: { $sum: "$total" } } }])
      .toArray(),
    db
      .collection("orders")
      .aggregate([
        { $match: { ...notCancelled, createdAt: { $gte: start } } },
        {
          $group: {
            _id: { $dateToString: { format: "%Y-%m", date: "$createdAt", timezone: TIMEZONE } },
            orders: { $sum: 1 },
            spent: { $sum: "$total" },
          },
        },
      ])
      .toArray(),
    db
      .collection("orders")
      .find(
        { customerId },
        {
          projection: {
            orderNumber: 1,
            storeName: 1,
            total: 1,
            status: 1,
            paymentStatus: 1,
            createdAt: 1,
          },
        }
      )
      .sort({ createdAt: -1 })
      .limit(5)
      .toArray(),
  ]);

  const breakdown = statusBreakdown(statusRows);
  const byMonth = new Map(monthlyRows.map((row) => [row._id, row]));

  return {
    orders: summarizeOrders(breakdown),
    totalSpent: round2(spentRows[0]?.spent ?? 0),
    statusBreakdown: breakdown,
    monthly: months.map((month) => ({
      key: month.key,
      label: month.label,
      orders: byMonth.get(month.key)?.orders ?? 0,
      spent: round2(byMonth.get(month.key)?.spent ?? 0),
    })),
    recentOrders,
  };
}