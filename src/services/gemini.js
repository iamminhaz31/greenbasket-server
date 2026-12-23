import { HttpError } from "../utils/HttpError.js";

const API_BASE = "https://generativelanguage.googleapis.com/v1beta/models";
const DEFAULT_MODEL = "gemini-3.5-flash-lite";

function settings() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is not set in the environment variables");
  }
  return { apiKey, model: process.env.GEMINI_MODEL || DEFAULT_MODEL };
}

function callGemini({ apiKey, model, body }) {
  return fetch(`${API_BASE}/${encodeURIComponent(model)}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20000),
  });
}

// Turns a Gemini error into a friendly message (the real reason is written to the server log)
async function toHttpError(response) {
  const data = await response.json().catch(() => null);
  console.error(
    "Gemini request failed:",
    response.status,
    data?.error?.status,
    data?.error?.message
  );

  if (response.status === 429) {
    return new HttpError(
      429,
      "The assistant has reached its usage limit for now. Please wait a minute and try again."
    );
  }
  if (response.status === 503) {
    return new HttpError(503, "The assistant is very busy right now. Please try again in a moment.");
  }
  return new HttpError(502, "The assistant is not available right now. Please try again later.");
}

// Sends the chat to Gemini and asks for an answer in JSON format
export async function generateJson({ systemPrompt, history }) {
  const { apiKey, model } = settings();

  const body = {
    systemInstruction: { parts: [{ text: systemPrompt }] },
    contents: history.map((message) => ({
      role: message.role === "assistant" ? "model" : "user",
      parts: [{ text: message.content }],
    })),
    generationConfig: {
      temperature: 0.4,
      maxOutputTokens: 2048,
      responseMimeType: "application/json",
    },
  };

  let response;
  try {
    response = await callGemini({ apiKey, model, body });

    // "Busy" answers often work on the second try
    if (response.status === 503) {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      response = await callGemini({ apiKey, model, body });
    }
  } catch (error) {
    if (error?.name === "TimeoutError") {
      throw new HttpError(504, "The assistant took too long to answer. Please try again.");
    }
    console.error("Could not reach Gemini:", error.message);
    throw new HttpError(502, "Could not reach the assistant. Please try again.");
  }

  if (!response.ok) throw await toHttpError(response);

  const data = await response.json();
  const candidate = data?.candidates?.[0];

  const blocked =
    Boolean(data?.promptFeedback?.blockReason) || candidate?.finishReason === "SAFETY";

  // Skip the "thinking" parts, keep only the real answer
  const text = (candidate?.content?.parts ?? [])
    .filter((part) => typeof part?.text === "string" && !part.thought)
    .map((part) => part.text)
    .join("")
    .trim();

  return { text, blocked };
}