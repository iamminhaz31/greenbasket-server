import { CATEGORIES, UNITS } from "../config/constants.js";

const round2 = (value) => Math.round(value * 100) / 100;

function isEmpty(value) {
  return value === undefined || value === null || value === "";
}

// Checks the product form and returns clean data (or a list of field errors)
export function validateProduct(body) {
  const errors = {};

  const name = typeof body.name === "string" ? body.name.trim() : "";
  const description = typeof body.description === "string" ? body.description.trim() : "";
  const category = typeof body.category === "string" ? body.category : "";
  const unit = typeof body.unit === "string" ? body.unit : "";
  const image = typeof body.image === "string" ? body.image.trim() : "";

  if (name.length < 2 || name.length > 100) {
    errors.name = "Product name must be 2-100 characters";
  }
  if (description.length < 5 || description.length > 1000) {
    errors.description = "Description must be 5-1000 characters";
  }
  if (!CATEGORIES.includes(category)) {
    errors.category = "Select a valid category";
  }
  if (!UNITS.includes(unit)) {
    errors.unit = "Select a valid unit";
  }

  // Regular price
  const price = Number(body.price);
  if (isEmpty(body.price) || !Number.isFinite(price) || price <= 0 || price > 1000000) {
    errors.price = "Enter a valid price greater than 0";
  }

  // Discounted price (optional)
  let discountPrice = null;
  if (!isEmpty(body.discountPrice)) {
    const value = Number(body.discountPrice);
    if (!Number.isFinite(value) || value <= 0) {
      errors.discountPrice = "Discounted price must be greater than 0";
    } else if (!errors.price && value >= price) {
      errors.discountPrice = "Discounted price must be lower than the regular price";
    } else {
      discountPrice = round2(value);
    }
  }

  // Stock
  const stock = Number(body.stock);
  if (isEmpty(body.stock) || !Number.isInteger(stock) || stock < 0 || stock > 100000) {
    errors.stock = "Stock must be a whole number (0 or more)";
  }

  // Image URL
  if (!image) {
    errors.image = "Product image is required";
  } else {
    try {
      const url = new URL(image);
      if (!["http:", "https:"].includes(url.protocol) || image.length > 500) {
        errors.image = "Enter a valid image URL";
      }
    } catch {
      errors.image = "Enter a valid image URL";
    }
  }

  if (Object.keys(errors).length > 0) {
    return { errors, data: null };
  }

  const regularPrice = round2(price);
  const finalPrice = discountPrice ?? regularPrice;
  const discountPercent = discountPrice
    ? Math.round((1 - discountPrice / regularPrice) * 100)
    : 0;

  return {
    errors,
    data: {
      name,
      description,
      category,
      unit,
      price: regularPrice,
      discountPrice,
      finalPrice,
      discountPercent,
      stock,
      image,
    },
  };
}