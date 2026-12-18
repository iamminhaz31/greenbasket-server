import "dotenv/config";
import express from "express";
import cors from "cors";
import { MongoClient, ServerApiVersion } from "mongodb";

const app = express();
const port = process.env.PORT || 5000;

// Allowed client URLs (comma separated in .env)
const allowedOrigins = (process.env.CLIENT_URL || "http://localhost:3000")
  .split(",")
  .map((url) => url.trim());

app.use(
  cors({
    origin: allowedOrigins,
    credentials: true,
  })
);
app.use(express.json());

// MongoDB connection (cached for serverless)
const client = new MongoClient(process.env.MONGODB_URI, {
  serverApi: {
    version: ServerApiVersion.v1,
    strict: true,
    deprecationErrors: true,
  },
});

let db;
export async function getDb() {
  if (!db) {
    await client.connect();
    db = client.db(process.env.DB_NAME || "greenbasket");
  }
  return db;
}

app.get("/", (req, res) => {
  res.json({ message: "GreenBasket server is running" });
});

app.get("/api/health", async (req, res) => {
  try {
    const database = await getDb();
    await database.command({ ping: 1 });
    res.json({ status: "ok", database: "connected" });
  } catch (error) {
    console.error(error);
    res.status(500).json({ status: "error", database: "not connected" });
  }
});

// Run the server locally only (Vercel handles it in production)
if (!process.env.VERCEL) {
  app.listen(port, () => {
    console.log(`GreenBasket server running on port ${port}`);
  });
}

export default app;