import { createRemoteJWKSet, jwtVerify } from "jose";
import { ObjectId } from "mongodb";
import { getDb } from "../config/db.js";
import { ROLES } from "../config/constants.js";

let authUrl;
let keys;

// Public keys of Better Auth are downloaded once and cached
function getAuthConfig() {
  if (!authUrl) {
    const value = process.env.AUTH_URL;
    if (!value) {
      throw new Error("AUTH_URL is not set in the environment variables");
    }
    authUrl = value.replace(/\/+$/, "");
    keys = createRemoteJWKSet(new URL(`${authUrl}/api/auth/jwks`));
  }
  return { authUrl, keys };
}

async function findUser(userId) {
  const db = await getDb();
  const conditions = [{ id: userId }, { _id: userId }];
  if (ObjectId.isValid(userId)) {
    conditions.push({ _id: new ObjectId(userId) });
  }
  return db.collection("user").findOne({ $or: conditions });
}

// Reads "Authorization: Bearer <token>", verifies it and loads the user from the database.
// Role and active status always come from the database, never from the token.
export async function requireAuth(req, res, next) {
  try {
    const [scheme, token] = (req.headers.authorization || "").split(" ");
    if (scheme !== "Bearer" || !token) {
      return res.status(401).json({ message: "Authentication required" });
    }

    let payload;
    try {
      const config = getAuthConfig();
      const result = await jwtVerify(token, config.keys, {
        issuer: config.authUrl,
        audience: config.authUrl,
      });
      payload = result.payload;
    } catch (error) {
      if (typeof error?.code === "string" && error.code.startsWith("ERR_J")) {
        console.error("JWT verification failed:", error.code, error.message);
        return res
          .status(401)
          .json({ message: "Invalid or expired token", code: error.code });
      }
      throw error;
    }

    const userId = String(payload.sub ?? payload.id ?? "");
    const user = userId ? await findUser(userId) : null;

    if (!user) {
      return res.status(401).json({ message: "User account not found" });
    }
    if (user.isActive === false) {
      return res.status(403).json({
        message: "Your account has been deactivated. Please contact support.",
      });
    }

    req.user = {
      id: String(user._id),
      name: user.name,
      email: user.email,
      image: user.image || null,
      role: user.role || ROLES.CUSTOMER,
    };
    next();
  } catch (error) {
    next(error);
  }
}

// Use after requireAuth: requireRole("admin", "manager")
export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res
        .status(403)
        .json({ message: "You do not have permission to access this resource" });
    }
    next();
  };
}