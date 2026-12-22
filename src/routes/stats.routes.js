import { Router } from "express";
import { ROLES } from "../config/constants.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { ensureStore } from "../services/stores.js";
import { getAdminStats, getCustomerStats, getManagerStats } from "../services/stats.js";
import { asyncHandler } from "../utils/asyncHandler.js";

const router = Router();

// Statistics change all the time, so the browser must never reuse an old answer
router.use((req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});

router.use(requireAuth);

router.get(
  "/admin",
  requireRole(ROLES.ADMIN),
  asyncHandler(async (req, res) => {
    res.json(await getAdminStats());
  })
);

router.get(
  "/manager",
  requireRole(ROLES.MANAGER),
  asyncHandler(async (req, res) => {
    const store = await ensureStore(req.user);
    res.json(await getManagerStats(store));
  })
);

router.get(
  "/customer",
  requireRole(ROLES.CUSTOMER),
  asyncHandler(async (req, res) => {
    res.json(await getCustomerStats(req.user.id));
  })
);

export default router;