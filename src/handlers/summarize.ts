import { Command, Option } from "discord-hono";
import { factory } from "../init";
import type { APIMessage } from "discord-api-types/v10";

const DISCORD_API_BASE = "https://discord.com/api/v10";

function getOption(interaction: any, name: string): string | undefined {
  const option = interaction.data.options?.find((o: any) => o.name === name);
  if (option && "value" in option) {
    return option.value as string;
  }
  return undefined;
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
    new Option("channel", "Channel to fetch messages from", "String"),
  ),
  (c) => {
    let before = getOption(c.interaction, "before");
    let after = getOption(c.interaction, "after");
    let channelId: string | undefined;

    if (!before && !after)
      return c.res({
        content: "⚠️ Please provide at least one of: 'before' or 'after' message ID.",
      });

    if (before?.includes("-")) [channelId, before] = before.split("-")!;
    if (after?.includes("-")) {
      if (after.split("-")[0] !== channelId) {
        return c.res({
          content: "⚠️ Channel ID in 'after' must match 'before' if both are provided.",
        });
      }

      after = after.split("-")[1]!;
    }

    if (!channelId) channelId = getOption(c.interaction, "channel") || c.interaction.channel.id;

    console.log(
      `📥 Summarize request | channel=${channelId} before=${before ?? "none"} after=${after ?? "none"}`,
    );

    return c.resDefer(async (c) => {
      try {
        const messages = await fetchMessages(c.env.DISCORD_TOKEN, channelId, before, after);
        if (messages.length === 0) {
          await c.followup({
            content: "⚠️ No messages found in the specified range.",
          });
          return;
        }

        const content = `📋 **Fetched ${messages.length} messages**`;

        console.log(`✅ Summarize complete | channel=${channelId} count=${messages.length}`);
        console.debug(`Messages: ${JSON.stringify(messages.map((m) => ({ id: m.id })))}`);

        await c.followup({ content });
      } catch (err) {
        console.error(`❌ Summarize error | channel=${channelId} error=${err}`);
        await c.followup({
          content: `⚠️ Error fetching messages: ${err}`,
        });
      }
    });
  },
);
