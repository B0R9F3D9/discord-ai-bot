import { Command, Option } from "discord-hono";
import type { AppEnv } from "../init";
import { factory } from "../init";
import type { ModelConfig, LengthConfig } from "../types";
import { MODELS, MAX_TOKENS } from "../types";

function getOption(interaction: any, name: string): string | undefined {
  const option = interaction.data.options?.find((o: any) => o.name === name);
  if (option && "value" in option) {
    return option.value as string;
  }
  return undefined;
}

function parseOptions(interaction: any): {
  question: string | undefined;
  modelKey: string;
  lengthKey: string;
} {
  return {
    question: getOption(interaction, "question"),
    modelKey: getOption(interaction, "model") ?? "qwen",
    lengthKey: getOption(interaction, "length") ?? "medium",
  };
}

function validateQuestion(question: string | undefined): string | null {
  if (!question || question.trim() === "") {
    return "Please provide a question.";
  }
  return null;
}

function getModelConfig(key: string): ModelConfig {
  return MODELS[key as keyof typeof MODELS] ?? (MODELS.qwen as ModelConfig);
}

function getLengthConfig(key: string): LengthConfig {
  return MAX_TOKENS[key as keyof typeof MAX_TOKENS] ?? (MAX_TOKENS.medium as LengthConfig);
}

function formatQuestionHeader(userId: string | undefined, question: string): string {
  return `👤 **<@${userId ?? "user"}>** asked: \`${question}\``;
}

function formatResponseFooter(
  modelLabel: string,
  lengthLabel: string,
  durationMs?: number,
): string {
  const timeInfo = durationMs ? `${(durationMs / 1000).toFixed(1)}s` : "";
  return `⚡ ${modelLabel} | ${lengthLabel}${timeInfo ? ` | ${timeInfo}` : ""}`;
}

function formatThinkingMessage(modelLabel: string): string {
  return `⏳ **${modelLabel}** thinking...`;
}

function formatError(): string {
  return "⚠️ Something went wrong - try again later";
}

async function executeAIRequest(
  env: AppEnv["Bindings"],
  question: string,
  modelConfig: ModelConfig,
  lengthConfig: LengthConfig,
): Promise<{ text: string; durationMs: number }> {
  const start = Date.now();
  const response = await env.AI.run(modelConfig.id as any, {
    messages: [
      {
        role: "system",
        content: "You are a helpful AI assistant. Answer questions concisely and accurately.",
      },
      { role: "user", content: question },
    ],
    max_tokens: lengthConfig.tokens,
  });
  const durationMs = Date.now() - start;

  return {
    text: response?.choices?.[0]?.message?.content?.trim() || "No response generated.",
    durationMs,
  };
}

export const command_ask = factory.command(
  new Command("ask", "Ask AI a question").options(
    new Option("question", "Your question", "String").required(),
    new Option("model", "AI model to use", "String").choices(
      ...Object.entries(MODELS).map(([key, model]) => ({
        name: model.label,
        value: key,
      })),
    ),
    new Option("length", "Response length", "String").choices(
      ...Object.entries(MAX_TOKENS).map(([key, config]): { name: string; value: string } => ({
        name: config.label,
        value: key,
      })),
    ),
  ),
  (c) => {
    const { question, modelKey, lengthKey } = parseOptions(c.interaction);
    const userId = c.interaction.member?.user?.id;
    const username = c.interaction.member?.user?.username ?? "unknown";

    console.log(
      `📥 Request | user=${username}(${userId}) model=${modelKey} length=${lengthKey} question="${question}"`,
    );

    return c.resDefer(async (c) => {
      const validationError = validateQuestion(question);
      if (validationError) {
        console.log(
          `⚠️ Validation failed | user=${username}(${userId}) reason="${validationError}"`,
        );
        return await c.followup(validationError);
      }

      const modelConfig = getModelConfig(modelKey);
      const lengthConfig = getLengthConfig(lengthKey);
      const header = formatQuestionHeader(userId, question!);
      const thinking = formatThinkingMessage(modelConfig.label);

      await c.followup({
        content: `${header}\n\n${thinking}`,
      });

      try {
        const { text, durationMs } = await executeAIRequest(
          c.env,
          question!,
          modelConfig,
          lengthConfig,
        );
        const footer = formatResponseFooter(modelConfig.label, lengthConfig.label, durationMs);

        console.log(
          `✅ Response | user=${username}(${userId}) question="${question}" duration=${durationMs}ms chars=${text.length}`,
        );

        await c.followup({
          content: `${header}\n\n${text}\n\n${footer}`,
        });
      } catch (err) {
        console.error(`❌ Error | user=${username}(${userId}) error=${err}`);
        const footer = formatResponseFooter(modelConfig.label, lengthConfig.label);
        await c.followup({
          content: `${header}\n\n${formatError()}\n\n${footer}`,
        });
      }
    });
  },
);
