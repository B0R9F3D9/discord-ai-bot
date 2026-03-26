import { Command, Option } from "discord-hono";
import { factory } from "../init";
import type { APIMessage } from "discord-api-types/v10";
import type { AppEnv } from "../init";
import type { ModelConfig } from "../types";
import { MODELS } from "../types";

const DISCORD_API_BASE = "https://discord.com/api/v10";

function getModelConfig(key: string): ModelConfig {
  return MODELS[key as keyof typeof MODELS] ?? (MODELS.qwen as ModelConfig);
}

function formatThinkingMessage(modelLabel: string): string {
  return `⏳ **${modelLabel}** thinking...`;
}

function formatResponseFooter(modelLabel: string, durationMs?: number): string {
  const timeInfo = durationMs ? `${(durationMs / 1000).toFixed(1)}s` : "";
  return `⚡ ${modelLabel} | ${timeInfo ? ` | ${timeInfo}` : ""}`;
}

function formatMessagesForSummary(messages: APIMessage[]): string {
  return messages
    .map((m) => `<@${m.author?.id}>(${m.author?.username}) said: ${m.content}`)
    .join("\n");
}

async function executeAIRequest(
  env: AppEnv["Bindings"],
  prompt: string,
  summaryCount: number,
  modelConfig: ModelConfig,
): Promise<{ text: string; durationMs: number }> {
  const start = Date.now();
  const response = await env.AI.run(modelConfig.id as any, {
    messages: [
      {
        role: "system",
        content:
          "You are a helpful assistant. Given a list of messages, provide exactly N concise bullet points summarizing the key topics and discussions. Each bullet should be a complete thought.",
      },
      {
        role: "user",
        content: `Summarize the following ${summaryCount} messages into exactly ${summaryCount} bullet points:\n\n${prompt}`,
      },
    ],
  });
  const durationMs = Date.now() - start;

  return {
    text: response?.choices?.[0]?.message?.content?.trim() || "No summary generated.",
    durationMs,
  };
}

function getOption(interaction: any, name: string): string | undefined {
  const option = interaction.data.options?.find((o: any) => o.name === name);
  if (option && "value" in option) {
    return option.value as string;
  }
  return undefined;
}

function getOptions(interaction: any) {
  const limit = Math.min(Math.max(parseInt(getOption(interaction, "limit") || "5", 10), 1), 15);
  const modelKey = getOption(interaction, "model") ?? "qwen";
  let before = getOption(interaction, "before");
  let after = getOption(interaction, "after");
  let channelId: string | undefined;

  if (!before && !after)
    return "⚠️ Please provide at least one of: 'before' or 'after' message ID.";

  if (before?.includes("-")) [channelId, before] = before.split("-")!;
  if (after?.includes("-")) {
    if (channelId != undefined && after.split("-")[0] !== channelId)
      return "⚠️ Channel ID in 'after' must match 'before' if both are provided.";
    after = after.split("-")[1]!;
  }

  if (getOption(interaction, "channel")) channelId = getOption(interaction, "channel")!;
  if (channelId == undefined) channelId = interaction.channel.id as string;

  const modelConfig = getModelConfig(modelKey);

  return { limit, modelKey, modelConfig, before, after, channelId };
}

async function fetchMessages(
  token: string,
  channelId: string,
  before: string | undefined,
  after: string | undefined,
): Promise<APIMessage[]> {
  const allMessages: APIMessage[] = [];
  const maxRequests = 10;
  const limit = 100;

  let cursor: string | undefined;

  for (let i = 0; i < maxRequests; i++) {
    const params = new URLSearchParams();
    params.set("limit", limit.toString());

    const useAfter = !!after;
    if (after && !cursor) params.set("after", after);
    else if (before && !cursor) params.set("before", before);
    else if (cursor) params.set(useAfter ? "after" : "before", cursor);

    const url = `${DISCORD_API_BASE}/channels/${channelId}/messages?${params.toString()}`;
    const res = await fetch(url, {
      headers: {
        Authorization: `Bot ${token}`,
        "Content-Type": "application/json",
      },
    });

    if (!res.ok) {
      const errorText = await res.text();
      throw new Error(`Discord API error: ${res.status} - ${errorText}`);
    }

    const messages: APIMessage[] = await res.json();
    if (messages.length === 0) {
      break;
    }

    allMessages.push(...messages);
    if (messages.length < limit) {
      break;
    }

    cursor = messages[messages.length - 1]?.id;
  }

  if (after) return allMessages.reverse().filter((m) => m.id >= after);
  if (before) return allMessages.filter((m) => m.id <= before);
  return allMessages;
}

export const command_summarize = factory.command(
  new Command("summarize", "Summarize messages from a channel").options(
    new Option("after", "Start message ID (messageId or channelId-messageId)", "String"),
    new Option("before", "End message ID (messageId or channelId-messageId)", "String"),
    new Option("model", "AI model to use", "String").choices(
      ...Object.entries(MODELS).map(([key, model]) => ({
        name: model.label,
        value: key,
      })),
    ),
    new Option("limit", "Number of summary points to generate (1-15)", "Integer"),
    new Option("channel", "Channel to fetch messages from", "String"),
  ),
  (c) => {
    const options = getOptions(c.interaction);
    if (typeof options === "string") return c.res({ content: options });
    const { limit, modelKey, modelConfig, before, after, channelId } = options;

    console.log(
      `📥 Summarize request | channel=${channelId} limit=${limit} model=${modelKey} before=${before ?? "none"} after=${after ?? "none"}`,
    );

    return c.resDefer(async (c) => {
      try {
        await c.followup({
          content: formatThinkingMessage(modelConfig.label),
        });

        const messages = await fetchMessages(c.env.DISCORD_TOKEN, channelId, before, after);
        if (messages.length === 0) {
          await c.followup({
            content: "⚠️ No messages found in the specified range.",
          });
          return;
        }

        const prompt = formatMessagesForSummary(messages);
        const { text, durationMs } = await executeAIRequest(c.env, prompt, limit, modelConfig);
        const footer = formatResponseFooter(modelConfig.label, durationMs);

        console.log(
          `✅ Summarize complete | channel=${channelId} fetched=${messages.length} summaryCount=${limit} duration=${durationMs}ms`,
        );

        await c.followup({
          content: `📋 **Summary (${limit} points from ${messages.length} messages)**\n\n${text}\n\n${footer}`,
        });
      } catch (err) {
        console.error(`❌ Summarize error | channel=${channelId} error=${err}`);
        const footer = formatResponseFooter(modelConfig.label);
        await c.followup({
          content: `⚠️ Error generating summary: ${err}\n\n${footer}`,
        });
      }
    });
  },
);
