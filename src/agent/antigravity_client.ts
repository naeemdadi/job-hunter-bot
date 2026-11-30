import process from "node:process";

export interface AntigravityAgentResponse {
  thoughts: string[];
  output: string;
  usage?: {
    totalTokens: number;
    thoughtTokens: number;
    outputTokens: number;
  };
}

/**
 * Client for Gemini / Antigravity Agent using Gemini 3.5 Flash Lite
 */
export async function callAntigravityAgent(
  systemInstruction: string,
  userPrompt: string
): Promise<AntigravityAgentResponse> {
  if (!process.env.GEMINI_API_KEY && typeof process.loadEnvFile === "function") {
    try {
      process.loadEnvFile();
    } catch (_) {}
  }

  const apiKey = process.env.GEMINI_API_KEY || "";
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is required to invoke Antigravity Agent.");
  }

  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${apiKey}`;
  const payload = {
    systemInstruction: { parts: [{ text: systemInstruction }] },
    contents: [{ role: "user", parts: [{ text: userPrompt }] }],
    generationConfig: { temperature: 0.15 },
  };

  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    if (!res.ok) {
      throw new Error(`LLM Error ${res.status}: ${await res.text()}`);
    }

    const data = await res.json();
    const text = data.candidates?.[0]?.content?.parts?.[0]?.text || "";
    return {
      thoughts: [],
      output: text.trim(),
    };
  } catch (err) {
    console.error("Antigravity / Gemini Agent API invocation error:", err);
    throw err;
  }
}
