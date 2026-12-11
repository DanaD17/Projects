import { readFile } from "node:fs/promises";
import { MESSAGE_REVIEW_PROMPT, QUESTION_PROMPT, SUMMARY_PROMPT } from "./prompts.ts";

export type Turn = { question: string; answer: string };
export type Review = { decision: "ACCEPT" } | { decision: "CLARIFY" | "REPHRASE"; question: string };
export type TokenUsage = { input_tokens: number; output_tokens: number };
export type UsageObserver = (usage: TokenUsage) => void;

export interface InterviewModel {
  question(topic: string, turns: Turn[], total: number, onUsage?: UsageObserver): Promise<string>;
  review(topic: string, original: string, current: string, message: string, turns: Turn[], onUsage?: UsageObserver): Promise<Review>;
  summary(topic: string, turns: Turn[], onUsage?: UsageObserver): Promise<string>;
}

async function getApiKey(): Promise<string> {
  try {
    return (await readFile("/run/secrets/anthropic_api_key", "utf8")).trim();
  } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error;
    return process.env.ANTHROPIC_API_KEY?.trim() ?? "";
  }
}

async function askClaude(system: string, payload: object, maxTokens: number, onUsage?: UsageObserver): Promise<string> {
  const key = await getApiKey();
  if (!key) throw new Error("Set ANTHROPIC_API_KEY in your terminal, then restart the app.");

  let response: Response;
  try {
    response = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        authorization: `Bearer ${key}`,
        "anthropic-version": "2026-10-21",
        "content-type": "application/json",
      },
      signal: AbortSignal.timeout(30_000),
      body: JSON.stringify({
        model: process.env.ANTHROPIC_MODEL || "claude-haiku-5-5",
        max_tokens: maxTokens,
        system,
        messages: [{ role: "user", content: JSON.stringify(payload) }],
      }),
    });
  } catch {
    throw new Error("Could not reach Claude. Please try again.");
  }

  const data = await response.json().catch(() => null);
  const usage = data?.usage;
  if (Number.isSafeInteger(usage?.input_tokens) && usage.input_tokens >= 0
      && Number.isSafeInteger(usage?.output_tokens) && usage.output_tokens >= 0) {
    onUsage?.({ input_tokens: usage.input_tokens, output_tokens: usage.output_tokens });
  }
  if (!response.ok) {
    const raw = typeof data?.error?.message === "string" ? data.error.message : "";
    const detail = raw.replaceAll(key, "[API key hidden]").replace(/sk-ant-[\w-]+/g, "[API key hidden]");
    throw new Error(`The Claude request failed (HTTP ${response.status}). ${detail.slice(0, 500)}`.trim());
  }
  const text = Array.isArray(data?.content)
    ? data.content
      .filter((block: { type?: string }) => block?.type === "text")
      .map((block: { text?: string }) => block.text)
      .join("\n").trim()
    : "";
  if (!text || data.stop_reason === "max_tokens") {
    throw new Error("Claude did not return a complete response. Please try again.");
  }
  return text;
}

export const claudeModel: InterviewModel = {
  question(topic, turns, total, onUsage) {
    return askClaude(QUESTION_PROMPT, {
      topic, question_number: turns.length + 1, question_count: total, previous_turns: turns,
    }, 800, onUsage);
  },
  async review(topic, original, current, message, turns, onUsage) {
    const response = await askClaude(MESSAGE_REVIEW_PROMPT, {
      topic, original_question: original, question: current, message, previous_turns: turns,
    }, 800, onUsage);
    let result;
    try {
      result = JSON.parse(response);
    } catch {
      throw new Error("Claude could not process your message. Please send it again.");
    }
    if (result?.decision === "ACCEPT") return { decision: "ACCEPT" };
    if ((result?.decision === "CLARIFY" || result?.decision === "REPHRASE")
      && typeof result.question === "string" && result.question.trim()) {
      return { decision: result.decision, question: result.question.trim() };
    }
    throw new Error("Claude could not process your message. Please send it again.");
  },
  summary(topic, turns, onUsage) {
    return askClaude(SUMMARY_PROMPT, { topic, turns }, 1200, onUsage);
  },
};
