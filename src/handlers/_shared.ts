import type { AppEnv } from "../init";
import type { ModelConfig, LengthConfig } from "../types";
import { MODELS, MAX_TOKENS } from "../types";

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
