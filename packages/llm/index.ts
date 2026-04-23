import { UnifiedProvider, azureConfigured } from "./provider.js";
import type { LLMCallOptions, LLMProvider, LLMResult, ModelTier } from "./types.js";
import type { z } from "zod";

export * from "./types.js";

/**
 * Single-provider router backed by Azure AI Foundry's OpenAI-compatible
 * v1 endpoint (which can host Grok, GPT, and others behind named deployments).
 */
export class LLMRouter {
  private provider = new UnifiedProvider();

  isConfigured(): boolean {
    return this.provider.isConfigured();
  }

  describe(): string {
    if (!azureConfigured()) return "(none configured)";
    const ep = process.env.AZURE_OPENAI_ENDPOINT ?? "?";
    const dep = process.env.AZURE_OPENAI_DEPLOYMENT ?? "?";
    return `Azure AI Foundry — ${ep} / default deployment "${dep}"`;
  }

  async call<T extends z.ZodTypeAny>(
    opts: LLMCallOptions<T>
  ): Promise<LLMResult<z.infer<T>>> {
    return this.provider.call(opts);
  }
}

/** Default shared router instance. */
export const llm = new LLMRouter();

export type { LLMCallOptions, LLMProvider, LLMResult, ModelTier };
