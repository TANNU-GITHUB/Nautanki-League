import { env } from "../config/env.js";

export function isGrokConfigured(): boolean {
  return Boolean(env.GROK_API_KEY);
}

export function getDirectorSource(): "groq" | "grok" {
  return env.GROK_BASE_URL.includes("groq.com") || env.GROK_API_KEY.startsWith("gsk_") ? "groq" : "grok";
}

async function postCompletion(model: string, system: string, prompt: string, temperature: number, timeoutMs: number): Promise<Response> {
  const isGroqGptOss = getDirectorSource() === "groq" && model.includes("gpt-oss");
  return fetch(`${env.GROK_BASE_URL}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${env.GROK_API_KEY}`
    },
    body: JSON.stringify({
      model,
      temperature,
      max_completion_tokens: 3200,
      ...(isGroqGptOss ? { reasoning_effort: "low" } : {}),
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: system },
        { role: "user", content: prompt }
      ]
    }),
    signal: AbortSignal.timeout(timeoutMs)
  });
}

/**
 * Calls Groq or Grok (xAI) via its OpenAI-compatible chat completions endpoint
 * for main creative tasks (non-deterministic 15-20s bot acting scripts & prompts).
 */
export async function callGrokJson<T>({
  system,
  prompt,
  timeoutMs = 15_000,
  temperature = 0.95
}: {
  system: string;
  prompt: string;
  timeoutMs?: number;
  temperature?: number;
}): Promise<T | null> {
  if (!env.GROK_API_KEY) return null;

  let response = await postCompletion(env.GROK_MODEL, system, prompt, temperature, timeoutMs);
  // If primary Groq model hits a temporary rate limit, retry once with fast secondary Groq model.
  if (response.status === 429 && getDirectorSource() === "groq" && env.GROK_MODEL !== "openai/gpt-oss-20b") {
    console.warn(`[groq] ${env.GROK_MODEL} returned 429; retrying with openai/gpt-oss-20b`);
    response = await postCompletion("openai/gpt-oss-20b", system, prompt, temperature, timeoutMs);
  }

  if (!response.ok) {
    throw new Error(`Grok/Groq API returned HTTP ${response.status}`);
  }

  const body = await response.json() as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const content = body.choices?.[0]?.message?.content?.trim() ?? "";
  const start = content.indexOf("{");
  const end = content.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) {
    throw new Error("Grok response did not contain valid JSON");
  }
  return JSON.parse(content.slice(start, end + 1)) as T;
}
