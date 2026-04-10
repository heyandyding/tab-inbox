import { readSettings } from "./settings-store.js";

export async function getSummary(title, url) {
  const settings = await readSettings();
  const apiKey = settings.anthropicApiKey;

  if (!apiKey) {
    return { status: "unavailable", reason: "missing-key" };
  }

  try {
    const response = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01"
      },
      body: JSON.stringify({
        model: "claude-haiku-4-5-20251001",
        max_tokens: 100,
        messages: [
          {
            role: "user",
            content:
              `In one sentence (max 20 words), describe what this webpage is about based on its title and URL. ` +
              `Title: ${title}. URL: ${url}. Reply with only the sentence, no preamble.`
          }
        ]
      })
    });

    if (!response.ok) {
      return { status: "unavailable", reason: "request-failed" };
    }

    const data = await response.json();
    const block = data.content?.find((contentBlock) => contentBlock.type === "text");
    const text = typeof block?.text === "string" ? block.text.trim() : "";

    if (!text) {
      return { status: "unavailable", reason: "empty-response" };
    }

    return { status: "ready", text };
  } catch {
    return { status: "unavailable", reason: "request-failed" };
  }
}
