import { Command, Option } from "discord-hono";
import { factory } from "../init";
import { MODELS, MAX_TOKENS } from "../types";
import {
  getOption,
  getModelConfig,
  getLengthConfig,
  formatThinkingMessage,
  formatResponseFooter,
  formatError,
  runAI,
} from "./_shared";

const SYSTEM_PROMPT = "You are a helpful AI assistant. Answer questions concisely and accurately.";

export const command_ask = factory.command(
  new Command("ask", "Ask AI a question").options(
    new Option("question", "Your question", "String").required(),
    new Option("model", "AI model to use", "String").choices(
      ...Object.entries(MODELS).map(([key, model]) => ({ name: model.label, value: key })),
    ),
    new Option("length", "Response length", "String").choices(
      ...Object.entries(MAX_TOKENS).map(([key, config]) => ({ name: config.label, value: key })),
    ),
  ),
  (c) => {
    const question = getOption(c.interaction, "question");
    const modelKey = getOption(c.interaction, "model") ?? "qwen";
    const lengthKey = getOption(c.interaction, "length") ?? "medium";
    const userId = c.interaction.member?.user?.id;
    const username = c.interaction.member?.user?.username ?? "unknown";

    console.log("📥 Ask request", { user: username, userId, modelKey, lengthKey });

    if (!question?.trim()) {
      return c.res({ content: "⚠️ Please provide a question." });
    }

    const modelConfig = getModelConfig(modelKey);
    const lengthConfig = getLengthConfig(lengthKey);

    return c.resDefer(async (c) => {
      await c.followup({
        content: `👤 **<@${userId ?? "user"}>** asked: \`${question}\`\n\n${formatThinkingMessage(modelConfig.label)}`,
      });

      try {
        const { text, durationMs } = await runAI(c.env, modelConfig, SYSTEM_PROMPT, question, {
          maxTokens: lengthConfig.tokens,
        });

        console.log("✅ Ask complete", {
          user: username,
          duration: durationMs,
          chars: text.length,
        });
        await c.followup({
          content: `👤 **<@${userId ?? "user"}>** asked: \`${question}\`\n\n${text}\n\n${formatResponseFooter(modelConfig.label, durationMs, lengthConfig.label)}`,
        });
      } catch (err) {
        console.error("❌ Ask error", { user: username, error: err });
        await c.followup({
          content: `👤 **<@${userId ?? "user"}>** asked: \`${question}\`\n\n${formatError()}\n\n${formatResponseFooter(modelConfig.label, undefined, lengthConfig.label)}`,
        });
      }
    });
  },
);
