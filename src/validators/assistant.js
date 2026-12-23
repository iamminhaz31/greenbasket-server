import { HttpError } from "../utils/HttpError.js";

const MAX_MESSAGES = 12;
const MAX_USER_CHARS = 500;
const MAX_ASSISTANT_CHARS = 2000;

// Checks the chat history sent by the browser and returns a clean list
export function parseChatMessages(raw) {
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new HttpError(400, "Please type a message");
  }

  const cleaned = [];

  for (const item of raw.slice(-MAX_MESSAGES)) {
    const role = item?.role === "assistant" ? "assistant" : item?.role === "user" ? "user" : null;
    if (!role || typeof item?.content !== "string") continue;

    const content =
      role === "user"
        ? item.content.replace(/\s+/g, " ").trim()
        : item.content.replace(/[ \t]+/g, " ").trim();
    if (!content) continue;

    const limit = role === "user" ? MAX_USER_CHARS : MAX_ASSISTANT_CHARS;
    cleaned.push({ role, content: content.slice(0, limit) });
  }

  // Join messages of the same sender, and start with a customer message
  const merged = [];
  for (const message of cleaned) {
    const last = merged[merged.length - 1];
    if (last && last.role === message.role) last.content += `\n${message.content}`;
    else merged.push({ ...message });
  }
  while (merged.length > 0 && merged[0].role !== "user") merged.shift();

  const last = merged[merged.length - 1];
  if (!last || last.role !== "user") {
    throw new HttpError(400, "Please type a message");
  }

  return merged;
}

export function assertMessageLength(history) {
  const last = history[history.length - 1];
  if (last.content.length >= MAX_USER_CHARS) {
    throw new HttpError(400, `Your message is too long. Please keep it under ${MAX_USER_CHARS} characters.`);
  }
}