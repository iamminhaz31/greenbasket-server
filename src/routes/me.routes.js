import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import { ROLES } from "../config/constants.js";
import { ensureStore } from "../services/stores.js";
import { asyncHandler } from "../utils/asyncHandler.js";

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

export default router;