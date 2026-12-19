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