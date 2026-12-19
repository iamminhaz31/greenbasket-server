export function escapeRegex(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Reads a non-negative number from a query string value, or returns undefined
export function numberParam(value) {
  if (typeof value !== "string" || value.trim() === "") return undefined;
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : undefined;
}

export function parsePagination(query, defaultLimit = 12, maxLimit = 48) {
  const page = Math.max(1, Number.parseInt(String(query.page ?? "1"), 10) || 1);
  const requested = Number.parseInt(String(query.limit ?? defaultLimit), 10);
  const limit = Math.min(maxLimit, Math.max(1, requested || defaultLimit));
  return { page, limit, skip: (page - 1) * limit };
}

export function buildPagination(total, page, limit) {
  return { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) };
}

// Search by name, description, category or store name (case-insensitive)
export function buildSearchClause(search) {
  const text = String(search ?? "").trim().slice(0, 60);
  if (!text) return null;
  const regex = new RegExp(escapeRegex(text), "i");
  return {
    $or: [{ name: regex }, { description: regex }, { category: regex }, { storeName: regex }],
  };
}