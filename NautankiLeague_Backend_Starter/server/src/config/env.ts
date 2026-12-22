import "dotenv/config";

const port = Number(process.env.PORT ?? 5000);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("PORT must be a valid integer between 1 and 65535.");
}

const mongoUri =
  process.env.MONGODB_URI?.trim() ??
  "mongodb://127.0.0.1:27017/NautankiLeague";

const grokApiKey = (process.env.GROQ_API_KEY ?? process.env.GROK_API_KEY ?? process.env.XAI_API_KEY)?.trim() ?? "";
const isGroqKey = grokApiKey.startsWith("gsk_");
const grokBaseUrl = (
  process.env.GROQ_BASE_URL?.trim()
  || process.env.GROK_BASE_URL?.trim()
  || (isGroqKey ? "https://api.groq.com/openai/v1" : "https://api.x.ai/v1")
).replace(/\/+$/, "");
const grokModel =
  process.env.GROQ_MODEL?.trim()
  || process.env.GROK_MODEL?.trim()
  || (isGroqKey ? "openai/gpt-oss-120b" : "grok-3-mini");

export const env = {
  PORT: port,
  NODE_ENV: process.env.NODE_ENV ?? "development",
  MONGODB_URI: mongoUri,
  CLIENT_ORIGIN: process.env.CLIENT_ORIGIN ?? "http://localhost:5173",
  // Main creative tasks (dynamic 15-20s bot acting scripts & prompts) use Groq / Grok (xAI).
  GROK_API_KEY: grokApiKey,
  GROK_BASE_URL: grokBaseUrl,
  GROK_MODEL: grokModel,
  // Small tasks (semantic guess matching & fallback prompt tasks) use Gemini.
  GEMINI_API_KEY: process.env.GEMINI_API_KEY?.trim() ?? "",
  GEMINI_MODEL: process.env.GEMINI_MODEL?.trim() || "gemini-3.8-flash"
};
