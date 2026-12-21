import "dotenv/config";
import { getDb } from "../src/config/db.js";

const email = (process.argv[2] ?? "").trim().toLowerCase();

if (!email) {
  console.error("Usage: node scripts/make-admin.js <email>");
  process.exit(1);
}

try {
  const db = await getDb();
  const user = await db.collection("user").findOne({ email });

  if (!user) {
    console.error(`No account found for ${email}. Register it on the website first.`);
    process.exit(1);
  }

  if (user.role === "admin") {
    console.log(`${email} is already an admin.`);
    process.exit(0);
  }

  await db
    .collection("user")
    .updateOne({ _id: user._id }, { $set: { role: "admin", isActive: true, updatedAt: new Date() } });

  console.log(`Done. ${email} is now an admin. Log out and log in again to see the admin menu.`);
  process.exit(0);
} catch (error) {
  console.error("Could not update the account:", error.message);
  process.exit(1);
}