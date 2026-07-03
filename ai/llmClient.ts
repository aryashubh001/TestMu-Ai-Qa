/**
 * Minimal Anthropic API client shared by all agents in this repo:
 * - generateTests.ts   (test-case generation)
 * - selfHealingAgent.ts (locator repair)
 * - failureExplainer.ts (root-cause analysis)
 *
 * Swap the fetch URL/headers if you'd rather point this at OpenAI or a
 * local model server -- everything else in the repo just calls askLLM().
 */
import 'dotenv/config';

const API_KEY = process.env.ANTHROPIC_API_KEY;
const MODEL = process.env.ANTHROPIC_MODEL ?? 'claude-sonnet-4-6';
const ENDPOINT = 'https://api.anthropic.com/v1/messages';

interface AnthropicContentBlock {
  type: string;
  text?: string;
}

interface AnthropicResponse {
  content: AnthropicContentBlock[];
}

export async function askLLM(prompt: string, maxTokens = 1024): Promise<string> {
  if (!API_KEY) {
    throw new Error(
      'ANTHROPIC_API_KEY is not set. Copy .env.example to .env and add your key.'
    );
  }

  const res = await fetch(ENDPOINT, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': API_KEY,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: MODEL,
      max_tokens: maxTokens,
      messages: [{ role: 'user', content: prompt }],
    }),
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`LLM request failed (${res.status}): ${body}`);
  }

  const data = (await res.json()) as AnthropicResponse;
  return data.content
    .filter((block) => block.type === 'text' && block.text)
    .map((block) => block.text as string)
    .join('\n')
    .trim();
}
