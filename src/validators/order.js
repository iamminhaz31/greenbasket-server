import { HttpError } from "../utils/HttpError.js";

const OBJECT_ID = /^[a-f\d]{24}$/i;

// Checks the delivery address form
export function validateDelivery(input) {
  const errors = {};

  const name = typeof input?.name === "string" ? input.name.trim() : "";
  const phone = typeof input?.phone === "string" ? input.phone.replace(/[\s-]/g, "") : "";
  const address = typeof input?.address === "string" ? input.address.trim() : "";

  if (name.length < 2 || name.length > 80) {
    errors.name = "Name must be 2-80 characters";
  }
  if (!/^(?:\+?88)?01[3-9]\d{8}$/.test(phone)) {
    errors.phone = "Enter a valid mobile number (for example 01712345678)";
  }
  if (address.length < 10 || address.length > 300) {
    errors.address = "Address must be 10-300 characters";
  }

  return { errors, data: { name, phone, address } };
}

// Checks the cart items sent by the browser. Only ids and quantities are accepted.
export function parseCartItems(rawItems) {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    throw new HttpError(400, "Your cart is empty");
  }
  if (rawItems.length > 50) {
    throw new HttpError(400, "Too many items in the cart");
  }

  const merged = new Map();
  for (const raw of rawItems) {
    const productId = typeof raw?.productId === "string" ? raw.productId : "";
    const quantity = Number(raw?.quantity);

    if (!OBJECT_ID.test(productId) || !Number.isInteger(quantity) || quantity < 1 || quantity > 1000) {
      throw new HttpError(400, "Your cart contains an invalid item");
    }
    merged.set(productId, (merged.get(productId) ?? 0) + quantity);
  }

  return [...merged].map(([productId, quantity]) => ({ productId, quantity }));
}