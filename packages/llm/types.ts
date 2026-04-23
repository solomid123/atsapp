import type { z } from "zod";

export type ModelTier = "reasoning" | "fast" | "verifier";

export interface LLMCallOptions<T extends z.ZodTypeAny> {
  /** System prompt (Constitution is injected by callers that need it). */
  system: string;
  /** User prompt carrying the task + inputs. */
  user: string;
  /** Zod schema for structured output. */
  schema: T;
  /** Schema name (must be alphanumeric + underscore, used by OpenAI structured output). */
  schemaName: string;
  /** Which tier to route to. */
  tier: ModelTier;
  /** Optional temperature. Defaults 0.2 for reasoning/verifier, 0.0 for fast. */
  temperature?: number;
  /** Max retries on schema validation failure. Default 2. */
  maxRetries?: number;
}

export interface LLMResult<T> {
  data: T;
  model: string;
  provider: "openai" | "anthropic";
  latency_ms: number;
}

export interface LLMProvider {
  name: "openai" | "anthropic";
  isConfigured(): boolean;
  call<T extends z.ZodTypeAny>(
    opts: LLMCallOptions<T>
  ): Promise<LLMResult<z.infer<T>>>;
}
