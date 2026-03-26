import { Command, Option } from "discord-hono";
import { factory } from "../init";
import type { APIMessage } from "discord-api-types/v10";
import { MODELS } from "../types";
import {
  getOption,
  getModelConfig,
  formatThinkingMessage,
  formatResponseFooter,
  runAI,
} from "./_shared";

const DISCORD_API_BASE = "https://discord.com/api/v10";
const SYSTEM_PROMPT =
  "You are a helpful assistant. Given a list of messages, " +
  "provide exactly N concise bullet points summarizing the key topics and discussions. " +
  "When a bullet point relates to a specific person, tag them using Discord format:" +
  "<@USER_ID> (e.g., <@123456789>). Use the user IDs provided in the message.";

async function fetchMessages(
  token: string,
  channelId: string,
  before: string | undefined,
  after: string | undefined,
): Promise<APIMessage[]> {
  const allMessages: APIMessage[] = [];
  const maxRequests = 5;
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
      headers: { Authorization: `Bot ${token}`, "Content-Type": "application/json" },
    });

    if (!res.ok) {
      throw new Error(`Discord API error: ${res.status} - ${await res.text()}`);
    }

    const messages: APIMessage[] = await res.json();
    if (messages.length === 0) break;

    allMessages.push(...messages);
    if (messages.length < limit) break;
    cursor = messages[messages.length - 1]?.id;
  }

  if (after) return allMessages.reverse().filter((m) => Number(m.id) >= Number(after));
  if (before) return allMessages.filter((m) => Number(m.id) <= Number(before));
  return allMessages;
}

function formatMessagesForSummary(messages: APIMessage[]): string {
  return messages.map((m) => `<@${m.author?.id}>: ${m.content}`).join("\n");
}

export const command_summarize = factory.command(
  new Command("summarize", "Summarize messages from a channel").options(
    new Option("after", "Start message link", "String"),
    new Option("before", "End message link", "String"),
    new Option("input", "User input to customize summary (e.g., language, detail level)", "String"),
    new Option("limit", "Number of summary points to generate (1-15)", "Integer"),
    new Option("model", "AI model to use", "String").choices(
      ...Object.entries(MODELS).map(([key, model]) => ({ name: model.label, value: key })),
    ),
  ),
  (c) => {
    const limit = Math.min(Math.max(parseInt(getOption(c.interaction, "limit") || "5", 10), 1), 15);
    const modelKey = getOption(c.interaction, "model") ?? "qwen";
    const modelConfig = getModelConfig(modelKey);
    const userInput = getOption(c.interaction, "input");
    const beforeLink = getOption(c.interaction, "before");
    const afterLink = getOption(c.interaction, "after");
    const before = beforeLink ? beforeLink.split("/").pop() : undefined;
    const after = afterLink ? afterLink.split("/").pop() : undefined;
    const channelId =
      beforeLink?.split("/").slice(-2, -1)[0] || afterLink?.split("/").slice(-2, -1)[0];
    if (!before && !after) {
      return c.res({
        content: "⚠️ Please provide at least one of: 'before' or 'after' message ID.",
      });
    }

    console.log("📥 Summarize request", { limit, modelKey, channelId, before, after, userInput });

    return c.resDefer(async (c) => {
      try {
        await c.followup({ content: formatThinkingMessage(modelConfig.label) });

        const messages = await fetchMessages(c.env.DISCORD_TOKEN, channelId!, before, after);
        if (messages.length === 0) {
          await c.followup({ content: "⚠️ No messages found in the specified range." });
          return;
        }

        const prompt = formatMessagesForSummary(messages);

        const userPrompt = userInput
          ? `ATTENTION: ALWAYS FOLLOW: "${userInput}".\n\nSummarize into exactly ${limit} bullet points:\n\n${prompt}`
          : `Summarize the following messages into exactly ${limit} bullet points:\n\n${prompt}`;

        const guildId = c.interaction.guild_id ?? "me";
        const fromLink = `[from message](https://discord.com/channels/${guildId}/${channelId}/${messages[0]!.id})`;
        const toLink = `[to message](https://discord.com/channels/${guildId}/${channelId}/${messages.at(-1)!.id})`;
        const rangeHeader = [fromLink, toLink].filter(Boolean).join(" | ");

        const { text, durationMs } = await runAI(c.env, modelConfig, SYSTEM_PROMPT, userPrompt);
        const footer = formatResponseFooter(modelConfig.label, durationMs);

        console.log("✅ Summarize complete", { fetched: messages.length, duration: durationMs });
        await c.followup({
          content: `📋 **Summary** ${rangeHeader ? `(${rangeHeader})` : ""}\n(${limit} points from ${messages.length} messages)\n\n${text}\n\n${footer}`,
        });
      } catch (err) {
        console.error("❌ Summarize error", { channel: channelId, error: err });
        await c.followup({
          content: `⚠️ Error generating summary: ${err}\n\n${formatResponseFooter(modelConfig.label)}`,
        });
      }
    });
  },
);
