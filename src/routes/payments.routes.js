import { Router } from "express";
import { ROLES } from "../config/constants.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { parseCartItems, validateDelivery } from "../validators/order.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { clientBaseUrl } from "../services/sslcommerz.js";
import {
  finalizePayment,
  getPaymentForCustomer,
  markPaymentUnsuccessful,
  startOnlinePayment,
} from "../services/payments.js";

const router = Router();

// Sends the customer's browser back to a page of the website
function sendToClient(res, path, params = {}) {
  const url = new URL(`${clientBaseUrl()}${path}`);
  for (const [key, value] of Object.entries(params)) {
    if (value) url.searchParams.set(key, value);
  }
  res.redirect(303, url.toString());
}

// ---- Routes used by the logged-in customer ----

// Starts an online payment and returns the SSLCommerz page address
router.post(
  "/init",
  requireAuth,
  requireRole(ROLES.CUSTOMER),
  asyncHandler(async (req, res) => {
    const cartItems = parseCartItems(req.body?.items);

    const { errors, data: delivery } = validateDelivery(req.body?.delivery);
    if (Object.keys(errors).length > 0) {
      return res.status(400).json({ message: "Please fix the highlighted fields", errors });
    }

    const result = await startOnlinePayment({ user: req.user, cartItems, delivery });
    res.json(result);
  })
);

// ---- Routes called by SSLCommerz (the customer's browser is redirected here) ----

router.post("/success", async (req, res) => {
  const tranId = String(req.body?.tran_id ?? "");

  try {
    const { state } = await finalizePayment({
      tranId,
      valId: String(req.body?.val_id ?? ""),
    });

    if (state === "paid" || state === "processing") {
      return sendToClient(res, "/payment/success", { tran_id: tranId });
    }
    if (state === "refund_required") {
      return sendToClient(res, "/payment/fail", { tran_id: tranId, reason: "refund" });
    }
    if (state === "cancelled") {
      return sendToClient(res, "/payment/cancel", { tran_id: tranId });
    }
    return sendToClient(res, "/payment/fail", {
      tran_id: tranId,
      reason: state === "invalid" ? "invalid" : "",
    });
  } catch (error) {
    console.error("Payment success handler failed:", error);
    return sendToClient(res, "/payment/fail", { tran_id: tranId, reason: "error" });
  }
});

router.all("/fail", async (req, res) => {
  const tranId = String(req.body?.tran_id ?? req.query?.tran_id ?? "");
  try {
    await markPaymentUnsuccessful(tranId, "failed");
  } catch (error) {
    console.error("Payment fail handler failed:", error);
  }
  sendToClient(res, "/payment/fail", { tran_id: tranId });
});

router.all("/cancel", async (req, res) => {
  const tranId = String(req.body?.tran_id ?? req.query?.tran_id ?? "");
  try {
    await markPaymentUnsuccessful(tranId, "cancelled");
  } catch (error) {
    console.error("Payment cancel handler failed:", error);
  }
  sendToClient(res, "/payment/cancel", { tran_id: tranId });
});

// SSLCommerz also calls this directly (server to server) as a backup
router.post("/ipn", async (req, res) => {
  try {
    const status = String(req.body?.status ?? "");
    if (["VALID", "VALIDATED"].includes(status)) {
      await finalizePayment({
        tranId: String(req.body?.tran_id ?? ""),
        valId: String(req.body?.val_id ?? ""),
      });
    }
  } catch (error) {
    console.error("Payment IPN handler failed:", error);
  }
  res.status(200).send("OK");
});

// Status of one payment (only its owner can read it)
router.get(
  "/:tranId",
  requireAuth,
  requireRole(ROLES.CUSTOMER),
  asyncHandler(async (req, res) => {
    const payment = await getPaymentForCustomer(req.params.tranId, req.user.id);
    res.json(payment);
  })
);

export default router;