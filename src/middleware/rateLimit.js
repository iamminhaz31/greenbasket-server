// Simple limit per user: at most "max" requests in every "windowMs"
// (kept in memory, so every server instance counts on its own)
const hits = new Map();

export function rateLimit({ windowMs, max, message }) {
  return (req, res, next) => {
    const key = req.user?.id ?? req.ip;
    const now = Date.now();
    const recent = (hits.get(key) ?? []).filter((time) => now - time < windowMs);

    if (recent.length >= max) {
      res.set("Retry-After", String(Math.ceil((recent[0] + windowMs - now) / 1000)));
      return res.status(429).json({ message });
    }

    recent.push(now);
    hits.set(key, recent);

    // Remove people who have not sent anything for a while
    if (hits.size > 5000) {
      for (const [id, times] of hits) {
        if (!times.some((time) => now - time < windowMs)) hits.delete(id);
      }
    }

    next();
  };
}