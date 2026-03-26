import type { Ai } from "@cloudflare/workers-types";

export interface ModelConfig {
  id: string;
  label: string;
}

export interface LengthConfig {
  tokens: number;
  label: string;
}

export const MODELS: Record<string, ModelConfig> = {
  glm: { id: "@cf/zai-org/glm-4.7-flash", label: "GLM-4.7" },
  mistral: { id: "@cf/meta/mistral-7b-instruct-v0.1-fp16", label: "Mistral 7B" },
  qwen: { id: "@cf/qwen/qwen3-30b-a3b-fp8", label: "Qwen3 30B" },
} as const;

export const MAX_TOKENS: Record<string, LengthConfig> = {
  short: { tokens: 256, label: "Short (~256 tokens)" },
  medium: { tokens: 512, label: "Medium (~512 tokens)" },
  long: { tokens: 1024, label: "Long (~1024 tokens)" },
} as const;

export type AppEnv = {
  Bindings: {
    AI: Ai;
    DISCORD_TOKEN: string;
  };
};
