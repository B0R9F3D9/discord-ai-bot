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
  fetchMessagesRateLimited,
  parseDiscordTimeDuration,
} from "./_shared";

const SYSTEM_PROMPT =
  "You are a helpful assistant. Given a list of messages, " +
  "provide exactly N concise bullet points summarizing the key topics and discussions. " +
  "When a bullet point relates to a specific person, tag them using Discord format:" +
  "<@USER_ID> (e.g., <@123456789>). Use the user IDs provided in the message. " +
  "IMPORTANT: Each message includes a MSG_ID (e.g., MSG_ID: 123456789012345678). " +
  "When a bullet point references a specific message, generate your own Discord link using the format: " +
  "[link](https://discord.com/channels/GUILD_ID/CHANNEL_ID/MSG_ID). " +
  "Replace GUILD_ID and CHANNEL_ID with the appropriate IDs from the message context.";

function formatMessagesForSummary(
  messages: APIMessage[],
  guildId: string,
  channelId: string,
): string {
  return (
    `GUILD_ID: ${guildId}\n` +
    `CHANNEL_ID: ${channelId}\n` +
    messages.map((m) => `<@${m.author?.id}>: ${m.content} (MSG_ID: ${m.id})`).join("\n")
  );
}

function formatTimeDuration(ms: number): string {
  const seconds = Math.floor(ms / 1000);
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);

  if (days > 0) return `${days} day${days > 1 ? "s" : ""}`;
  if (hours > 0) return `${hours} hour${hours > 1 ? "s" : ""}`;
  if (minutes > 0) return `${minutes} minute${minutes > 1 ? "s" : ""}`;
  return `${seconds} second${seconds > 1 ? "s" : ""}`;
}

export const command_summarize_last = factory.command(
  new Command("summarize-last", "Summarize messages from the last N time").options(
    new Option("time", "Duration (e.g., 15h, 2d, 30min)", "String").required(),
    new Option("input", "User input to customize summary (e.g., language, detail level)", "String"),
    new Option(
      "points-limit",
      "Number of summary points to generate (1-15, default: 10)",
      "Integer",
    ),
    new Option("max-messages", "Maximum messages to fetch (default 2500)", "Integer"),
    new Option("model", "AI model to use (default: qwen3)", "String").choices(
      ...Object.entries(MODELS).map(([key, model]) => ({ name: model.label, value: key })),
    ),
    new Option("channel-id", "Channel ID to summarize (defaults to current channel)", "String"),
  ),
  (c) => {
    const limit = Math.min(
      Math.max(parseInt(getOption(c.interaction, "points-limit") || "10", 10), 1),
      15,
    );
    const modelKey = getOption(c.interaction, "model") ?? "qwen";
    const modelConfig = getModelConfig(modelKey);
    const userInput = getOption(c.interaction, "input");
    const timeStr = getOption(c.interaction, "time");
    const maxMessages = parseInt(getOption(c.interaction, "max-messages") || "2500", 10);
    const channelId = getOption(c.interaction, "channel-id") || c.interaction.channel.id;

    if (!timeStr) {
      return c.res({
        content: "⚠️ Please provide a time duration (e.g., 15h, 2d, 30min).",
      });
    }

    const durationMs = parseDiscordTimeDuration(timeStr);
    if (!durationMs) {
      return c.res({
        content:
          "⚠️ Invalid time format. Use formats like: 15h, 2d, 30min, 45s (hours, days, minutes, seconds).",
      });
    }

    const discordEpoch = 1420070400000n;
    const afterTimestamp = BigInt(Date.now() - durationMs - Number(discordEpoch)) << 22n;
    const afterMessageId = afterTimestamp.toString();

    console.log("📥 Summarize-last request", {
      limit,
      modelKey,
      channelId,
      timeStr,
      durationMs,
      durationFormatted: formatTimeDuration(durationMs),
      maxMessages,
    });

    return c.resDefer(async (c) => {
      try {
        await c.followup({ content: formatThinkingMessage(modelConfig.label) });

        const messages = await fetchMessagesRateLimited(c.env.DISCORD_TOKEN, channelId!, {
          after: afterMessageId,
          maxMessages,
        });

        if (messages.length === 0) {
          await c.followup({
            content: `⚠️ No messages found in the last ${formatTimeDuration(durationMs)}.`,
          });
          return;
        }

        const guildId = c.interaction.guild!.id!;
        const prompt = formatMessagesForSummary(messages, guildId, channelId!);

        const userPrompt = userInput
          ? `ATTENTION: ALWAYS FOLLOW: "${userInput}".\n\nSummarize into exactly ${limit} bullet points:\n\n${prompt}`
          : `Summarize the following messages into exactly ${limit} bullet points:\n\n${prompt}`;

        const fromLink = `[from ${formatTimeDuration(durationMs)} ago](https://discord.com/channels/${guildId}/${channelId}/${messages[0]!.id})`;
        const toLink = `[now](https://discord.com/channels/${guildId}/${channelId}/${messages.at(-1)!.id})`;
        const rangeHeader = [fromLink, toLink].filter(Boolean).join(" | ");

        const { text, durationMs: aiDurationMs } = await runAI(
          c.env,
          modelConfig,
          SYSTEM_PROMPT,
          userPrompt,
        );
        const footer = formatResponseFooter(modelConfig.label, aiDurationMs);

        console.log("✅ Summarize-last complete", {
          fetched: messages.length,
          duration: aiDurationMs,
          timeRange: formatTimeDuration(durationMs),
        });
        await c.followup({
          content: `📋 **Summary** ${rangeHeader ? `(${rangeHeader})` : ""}\n(${limit} points from ${messages.length} messages)\n\n${text}\n\n${footer}`,
        });
      } catch (err) {
        console.error("❌ Summarize-last error", { channel: channelId, error: err });
        await c.followup({
          content: `⚠️ Error generating summary: ${err}\n\n${formatResponseFooter(modelConfig.label)}`,
        });
      }
    });
  },
);
