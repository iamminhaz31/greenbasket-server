import { MongoClient, ServerApiVersion } from "mongodb";

let dbPromise = null;

async function connect() {
  if (!process.env.MONGODB_URI) {
    throw new Error("MONGODB_URI is not set in the environment variables");
  }

  const client = new MongoClient(process.env.MONGODB_URI, {
    serverApi: {
      version: ServerApiVersion.v1,
      strict: true,
      deprecationErrors: true,
    },
  });

  await client.connect();
  const db = client.db(process.env.DB_NAME || "greenbasket");

  // Indexes make searching and filtering fast. Creating them again is safe.
  await Promise.all([
    db.collection("stores").createIndex({ managerId: 1 }, { unique: true }),
    db.collection("products").createIndex({ storeId: 1, createdAt: -1 }),
    db.collection("products").createIndex({ category: 1, finalPrice: 1 }),
    db.collection("products").createIndex({ createdAt: -1 }),
    db.collection("orders").createIndex({ orderNumber: 1 }, { unique: true }),
    db.collection("orders").createIndex({ customerId: 1, createdAt: -1 }),
    db.collection("orders").createIndex({ storeId: 1, createdAt: -1 }),
    db.collection("payments").createIndex({ tranId: 1 }, { unique: true }),
    db.collection("payments").createIndex({ customerId: 1, status: 1 }),
    db.collection("payments").createIndex({ status: 1, createdAt: 1 }),
  ]).catch((error) => {
    console.error("Could not create indexes:", error.message);
  });

  return db;
}

// One shared connection (also reused between serverless calls)
export function getDb() {
  if (!dbPromise) {
    dbPromise = connect().catch((error) => {
      dbPromise = null;
      throw error;
    });
  }
  return dbPromise;
}