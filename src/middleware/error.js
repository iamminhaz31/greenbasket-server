export function notFound(req, res) {
  res.status(404).json({ message: `Route not found: ${req.method} ${req.originalUrl}` });
}

// eslint-disable-next-line no-unused-vars
export function errorHandler(error, req, res, next) {
  if (error?.type === "entity.parse.failed") {
    return res.status(400).json({ message: "Invalid JSON in request body" });
  }

  console.error(error);
  const status = Number.isInteger(error?.status) ? error.status : 500;
  res.status(status).json({
    message: status === 500 ? "Something went wrong on the server" : error.message,
  });
}