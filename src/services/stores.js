import { getDb } from "../config/db.js";

// Every manager has exactly one store. It is created the first time it is needed.
export async function ensureStore(user) {
  const db = await getDb();
  const now = new Date();

  return db.collection("stores").findOneAndUpdate(
    { managerId: user.id },
    {
      $setOnInsert: {
        name: `${user.name}'s Store`.slice(0, 60),
        description: "",
        address: "",
        phone: "",
        isActive: true,
        createdAt: now,
        updatedAt: now,
      },
    },
    { upsert: true, returnDocument: "after" }
  );
}

// Products of deactivated stores are hidden from customers
export async function getInactiveStoreIds() {
  const db = await getDb();
  const stores = await db
    .collection("stores")
    .find({ isActive: false }, { projection: { _id: 1 } })
    .toArray();
  return stores.map((store) => String(store._id));
}