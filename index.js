import "dotenv/config";
import express from "express";
import cors from "cors";
import { getDb } from "./src/config/db.js";
import meRoutes from "./src/routes/me.routes.js";
import storeRoutes from "./src/routes/stores.routes.js";
import productRoutes from "./src/routes/products.routes.js";
import managerProductRoutes from "./src/routes/manager.products.routes.js";
import managerOrderRoutes from "./src/routes/manager.orders.routes.js";
import orderRoutes from "./src/routes/orders.routes.js";
import paymentRoutes from "./src/routes/payments.routes.js";
import statsRoutes from "./src/routes/stats.routes.js";
import assistantRoutes from "./src/routes/assistant.routes.js";
import adminRoutes from "./src/routes/admin.routes.js";
import { errorHandler, notFound } from "./src/middleware/error.js";

const app = express();
const port = process.env.PORT || 5000;

// Allowed client URLs (comma separated in .env)
const allowedOrigins = (process.env.CLIENT_URL || "http://localhost:3000")
  .split(",")
  .map((url) => url.trim());

app.disable("x-powered-by");
app.use(
  cors({
    origin: allowedOrigins,
    credentials: true,
  })
);
app.use(express.json({ limit: "1mb" }));
// SSLCommerz sends its payment result as a form
app.use(express.urlencoded({ extended: false, limit: "1mb" }));

app.get("/", (req, res) => {
  res.json({ message: "GreenBasket server is running" });
});

app.get("/api/health", async (req, res) => {
  try {
    const db = await getDb();
    await db.command({ ping: 1 });
    res.json({ status: "ok", database: "connected" });
  } catch (error) {
    console.error(error);
    res.status(500).json({ status: "error", database: "not connected" });
  }
});

app.use("/api/me", meRoutes);
app.use("/api/stores", storeRoutes);
app.use("/api/products", productRoutes);
app.use("/api/manager/products", managerProductRoutes);
app.use("/api/manager/orders", managerOrderRoutes);
app.use("/api/orders", orderRoutes);
app.use("/api/payments", paymentRoutes);
app.use("/api/stats", statsRoutes);
app.use("/api/assistant", assistantRoutes);
app.use("/api/admin", adminRoutes);

app.use(notFound);
app.use(errorHandler);

// Run the server locally only (Vercel handles it in production)
if (!process.env.VERCEL) {
  app.listen(port, () => {
    console.log(`GreenBasket server running on port ${port}`);
  });
}

export default app;