export const ROLES = {
  ADMIN: "admin",
  MANAGER: "manager",
  CUSTOMER: "customer",
};

// Keep these lists identical to the client (src/lib/categories.ts)
export const CATEGORIES = [
  "Fruits",
  "Vegetables",
  "Dairy & Eggs",
  "Meat & Fish",
  "Bakery",
  "Grains & Staples",
  "Beverages",
  "Snacks",
];

export const UNITS = ["kg", "g", "litre", "ml", "piece", "dozen", "pack", "bundle"];

// A product with stock between 1 and this number is a "low stock" product
export const LOW_STOCK_LIMIT = 10;

export const ORDER_STATUS = {
  PENDING: "pending",
  CONFIRMED: "confirmed",
  READY: "ready_for_delivery",
  OUT: "out_for_delivery",
  DELIVERED: "delivered",
  CANCELLED: "cancelled",
};

// A customer can cancel only while the store has not started delivery
export const CUSTOMER_CANCELLABLE = [ORDER_STATUS.PENDING, ORDER_STATUS.CONFIRMED];

export const PAYMENT_METHODS = {
  COD: "cod",
  ONLINE: "online",
};

// Delivery charge is added to every store order, free above this amount
export const DELIVERY_CHARGE = 60;
export const FREE_DELIVERY_ABOVE = 1000;