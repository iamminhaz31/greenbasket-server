import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import { rateLimit } from "../middleware/rateLimit.js";
import { assertMessageLength, parseChatMessages } from "../validators/assistant.js";
import { chatWithAssistant } from "../services/assistant.js";
import { asyncHandler } from "../utils/asyncHandler.js";

const router = Router();

// Any logged-in user can chat, at most 8 messages every minute
router.use(requireAuth);
router.use(
  rateLimit({
    windowMs: 60 * 1000,
    max: 8,
    message: "You are sending messages too fast. Please wait a moment and try again.",
  })
);

router.post(
  "/chat",
  asyncHandler(async (req, res) => {
    const history = parseChatMessages(req.body?.messages);
    assertMessageLength(history);

    const result = await chatWithAssistant({ history });
    res.json(result);
  })
);

export default router;