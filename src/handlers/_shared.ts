import type { AppEnv } from "../init";
import type { ModelConfig, LengthConfig } from "../types";
import type { APIMessage } from "discord-api-types/v10";
import { MODELS, MAX_TOKENS } from "../types";

const DISCORD_API_BASE = "https://discord.com/api/v10";

export function parseDiscordTimeDuration(input: string): number | null {
  const match = input.match(/^(\d+)(s|sec|m|min|h|d|day|days|hour|hours)$/i);
  if (!match) return null;

  const valueStr = match[1];
  const unit = match[2]?.toLowerCase() ?? "";
  if (!valueStr) return null;

  const value = parseInt(valueStr, 10);

  switch (unit) {
    case "s":
    case "sec":
      return value * 1000;
    case "m":
    case "min":
      return value * 60 * 1000;
    case "h":
    case "hour":
    case "hours":
      return value * 60 * 60 * 1000;
    case "d":
    case "day":
    case "days":
      return value * 24 * 60 * 60 * 1000;
    default:
      return null;
  }
}

async function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseRetryAfter(header: string | null): number {
  if (!header) return 1000;
  const parsed = parseFloat(header);
  return isNaN(parsed) ? 1000 : Math.ceil(parsed * 1000) + 100;
}

export async function fetchMessagesRateLimited(
  token: string,
  channelId: string,
  options: {
    before?: string;
    after?: string;
    maxMessages?: number;
  } = {},
): Promise<APIMessage[]> {
  const maxMessages = options.maxMessages ?? 2500;
  const allMessages: APIMessage[] = [];
  const limit = 100;
  const maxRequests = Math.ceil(maxMessages / limit);

  const hasAfter = !!options.after;
  const hasBefore = !!options.before;

  let cursor: string | undefined;

  for (let i = 0; i < maxRequests; i++) {
    const params = new URLSearchParams();
    params.set("limit", limit.toString());

    if (i === 0) {
      if (hasAfter) params.set("after", options.after!);
      else if (hasBefore) params.set("before", options.before!);
    } else if (cursor) {
      if (hasAfter) params.set("after", cursor);
      else if (hasBefore) params.set("before", cursor);
    }

    const url = `${DISCORD_API_BASE}/channels/${channelId}/messages?${params.toString()}`;
    const res = await fetch(url, {
      headers: { Authorization: `Bot ${token}`, "Content-Type": "application/json" },
    });

    const rateLimitReset = res.headers.get("X-RateLimit-Reset-After");

    if (res.status === 429 && i !== maxRequests - 1) {
      const sleepMs = parseRetryAfter(rateLimitReset);
      console.log(`⏳ Rate limited, sleeping ${sleepMs}ms`);
      await sleep(sleepMs);
      i--;
      continue;
    }

    if (!res.ok) {
      throw new Error(`Discord API error: ${res.status} - ${await res.text()}`);
    }

    const messages: APIMessage[] = await res.json();
    if (messages.length === 0) break;

    allMessages.push(...messages);
    if (messages.length < limit || allMessages.length >= maxMessages) break;
    cursor = messages[messages.length - 1]?.id;
  }

  const trimmed = allMessages.slice(0, maxMessages);

  if (options.after) return trimmed.reverse().filter((m) => Number(m.id) >= Number(options.after));
  if (options.before) return trimmed.filter((m) => Number(m.id) <= Number(options.before));
  return trimmed;
}

export function getOption(interaction: any, name: string): string | undefined {
  const option = interaction.data.options?.find((o: any) => o.name === name);
  if (option && "value" in option) {
    return option.value as string;
  }
  return undefined;
}

export function getModelConfig(key: string): ModelConfig {
  return MODELS[key as keyof typeof MODELS] ?? (MODELS.qwen as ModelConfig);
}

export function getLengthConfig(key: string): LengthConfig {
  return MAX_TOKENS[key as keyof typeof MAX_TOKENS] ?? (MAX_TOKENS.medium as LengthConfig);
}

export function formatThinkingMessage(modelLabel: string): string {
  return `⏳ **${modelLabel}** thinking...`;
}

export function formatResponseFooter(
  modelLabel: string,
  durationMs?: number,
  extraLabel?: string,
): string {
  const timeInfo = durationMs ? `${(durationMs / 1000).toFixed(1)}s` : "";
  const parts = [modelLabel, extraLabel, timeInfo].filter(Boolean);
  return parts.length > 0 ? `⚡ ${parts.join(" | ")}` : "⚡";
}

export function formatError(): string {
  return "⚠️ Something went wrong - try again later";
}

export async function runAI(
  env: AppEnv["Bindings"],
  modelConfig: ModelConfig,
  systemPrompt: string,
  userPrompt: string,
  options?: { maxTokens?: number },
): Promise<{ text: string; durationMs: number }> {
  const start = Date.now();
  const payload: any = {
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content: userPrompt },
    ],
  };
  if (options?.maxTokens) {
    payload.max_tokens = options.maxTokens;
  }

  const response = await env.AI.run(modelConfig.id as any, payload);
  const durationMs = Date.now() - start;

  return {
    text: response?.choices?.[0]?.message?.content?.trim() || "No response generated.",
    durationMs,
  };
}
