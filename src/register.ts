import { register } from "discord-hono";
import * as handlers from "./handlers/index.js";
import { factory } from "./init.js";

const commands = factory.getCommands(Object.values(handlers));

if (!process.env.DISCORD_APPLICATION_ID || !process.env.DISCORD_TOKEN) {
  console.error("Missing DISCORD_APPLICATION_ID or DISCORD_TOKEN");
  process.exit(1);
}

register(
  commands,
  process.env.DISCORD_APPLICATION_ID,
  process.env.DISCORD_TOKEN,
  process.env.DISCORD_GUILD_ID,
);
