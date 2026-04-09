const ANTHROPIC_KEY = "";

export async function getSummary(title, url) {
  if (!ANTHROPIC_KEY) {
    return null;
  }

  try {
    const response = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": ANTHROPIC_KEY,
        "anthropic-version": "2023-06-01"
      },
      body: JSON.stringify({
        model: "claude-haiku-4-5-20251001",
        max_tokens: 100,
        messages: [
          {
            role: "user",
            content: `In one sentence (max 20 words), describe what this webpage is about based on its title and URL. Title: ${title}. URL: ${url}. Reply with only the sentence, no preamble.`
          }
        ]
      })
    });

    if (!response.ok) {
      return null;
    }

    const data = await response.json();
    const block = data.content?.find((c) => c.type === "text");
    const text = block?.text;

    if (typeof text !== "string" || !text.trim()) {
      return null;
    }

    return text.trim();
  } catch {
    return null;
  }
}
