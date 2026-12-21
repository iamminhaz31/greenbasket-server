import { Router } from "express";
import { getDb } from "../config/db.js";
import { ROLES } from "../config/constants.js";
import { requireAuth } from "../middleware/auth.js";
import { ensureStore } from "../services/stores.js";
import { validateProfile } from "../validators/profile.js";
import { HttpError } from "../utils/HttpError.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { userFilter } from "../utils/users.js";

const router = Router();

// Returns the logged-in user (and the store, for managers)
router.get(
  "/",
  requireAuth,
  asyncHandler(async (req, res) => {
    const response = { user: req.user, store: null };

    if (req.user.role === ROLES.MANAGER) {
      response.store = await ensureStore(req.user);
    }

    res.json(response);
  })
);

// Update my own profile (every role)
router.put(
  "/profile",
  requireAuth,
  asyncHandler(async (req, res) => {
    const { errors, data } = validateProfile(req.body ?? {});
    if (Object.keys(errors).length > 0) {
      return res.status(400).json({ message: "Please fix the highlighted fields", errors });
    }

    const db = await getDb();
    const updated = await db
      .collection("user")
      .findOneAndUpdate(
        userFilter(req.user.id),
        { $set: { ...data, updatedAt: new Date() } },
        { returnDocument: "after" }
      );

    if (!updated) throw new HttpError(404, "Account not found");

    res.json({
      message: "Profile updated successfully",
      user: {
        id: String(updated._id),
        name: updated.name,
        email: updated.email,
        image: updated.image || null,
        role: updated.role || ROLES.CUSTOMER,
        phone: updated.phone || "",
        address: updated.address || "",
      },
    });
  })
);

export default router;