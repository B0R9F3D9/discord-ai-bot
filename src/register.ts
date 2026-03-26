import { register } from "discord-hono";
import { askCommand } from ".";

const commands = [askCommand];

if (!process.env.DISCORD_APPLICATION_ID || !process.env.DISCORD_TOKEN) {
  console.error("Missing DISCORD_APPLICATION_ID or DISCORD_TOKEN");
  process.exit(1);
}

register(
  commands,
  process.env.DISCORD_APPLICATION_ID,
  process.env.DISCORD_TOKEN,
  process.env.DISCORD_TEST_GUILD_ID,
);
