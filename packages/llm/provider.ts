import OpenAI from "openai";
import { zodToJsonSchema } from "zod-to-json-schema";
import type { z } from "zod";
import type { LLMCallOptions, LLMProvider, LLMResult, ModelTier } from "./types.js";

/**
 * Unified provider for Azure AI Foundry's OpenAI-compatible v1 API
 * (the endpoint that hosts Grok, GPT, etc. under a single base URL).
 *
 * The Python snippet the user showed us works because the endpoint accepts
 * the standard OpenAI SDK with just `base_url` + `api_key`. We mirror that here
 * with the TypeScript SDK.
 *
 * Key choice: we DO NOT use `response_format: { type: "json_schema" }` because
 * that is an OpenAI-specific strict mode. Grok-via-Azure supports `json_object`
 * mode. We embed the schema into the system prompt, validate the JSON with zod,
 * and retry (up to N times) with the validation error injected on failure.
 * This keeps us portable across every OpenAI-compatible backend.
 */

function azureConfigured(): boolean {
  return Boolean(
    process.env.AZURE_OPENAI_API_KEY && process.env.AZURE_OPENAI_ENDPOINT
  );
}

/* --------------------- Model / deployment resolution --------------------- */

function deploymentFor(tier: ModelTier): string {
  const map: Record<ModelTier, string | undefined> = {
    reasoning:
      process.env.AZURE_OPENAI_DEPLOYMENT_REASONING ??
      process.env.AZURE_OPENAI_DEPLOYMENT,
    fast:
      process.env.AZURE_OPENAI_DEPLOYMENT_FAST ??
      process.env.AZURE_OPENAI_DEPLOYMENT,
    verifier:
      process.env.AZURE_OPENAI_DEPLOYMENT_VERIFIER ??
      process.env.AZURE_OPENAI_DEPLOYMENT_REASONING ??
      process.env.AZURE_OPENAI_DEPLOYMENT,
  };
  const picked = map[tier];
  if (!picked) {
    throw new Error(
      `No deployment configured for tier "${tier}". Set AZURE_OPENAI_DEPLOYMENT or a per-tier override.`
    );
  }
  return picked;
}

/* --------------------- Client -------------------------------------------- */

let client: OpenAI | null = null;

function getClient(): OpenAI {
  if (!client) {
    if (!azureConfigured()) {
      throw new Error(
        "LLM not configured. Set AZURE_OPENAI_API_KEY and AZURE_OPENAI_ENDPOINT in .env."
      );
    }
    client = new OpenAI({
      apiKey: process.env.AZURE_OPENAI_API_KEY!,
      baseURL: process.env.AZURE_OPENAI_ENDPOINT!,
    });
  }
  return client;
}

/* --------------------- Unified call -------------------------------------- */

export class UnifiedProvider implements LLMProvider {
  readonly name = "azure-foundry" as any;

  isConfigured(): boolean {
    return azureConfigured();
  }

  async call<T extends z.ZodTypeAny>(
    opts: LLMCallOptions<T>
  ): Promise<LLMResult<z.infer<T>>> {
    const c = getClient();
    const model = deploymentFor(opts.tier);

    // Produce a compact JSON Schema to include in the system prompt.
    const jsonSchema = zodToJsonSchema(opts.schema, {
      name: opts.schemaName,
      $refStrategy: "none",
    });
    const schemaText = JSON.stringify(jsonSchema, null, 2);

    const schemaInstruction = [
      "You MUST reply with a single JSON object that conforms EXACTLY to this JSON Schema.",
      "No markdown fences, no prose, no explanation — JSON only.",
      "",
      `JSON Schema (name="${opts.schemaName}"):`,
      schemaText,
    ].join("\n");

    const systemFull = `${opts.system}\n\n---\n${schemaInstruction}`;

    const started = Date.now();
    const temperature =
      opts.temperature ?? (opts.tier === "fast" ? 0.0 : 0.2);
    const maxRetries = opts.maxRetries ?? 2;

    let lastError: unknown;
    let lastRaw = "";

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        const userContent =
          attempt === 0
            ? opts.user
            : [
                opts.user,
                "",
                "---",
                `PREVIOUS ATTEMPT WAS INVALID. Error: ${
                  (lastError as Error)?.message ?? "unknown"
                }`,
                "Your previous JSON was:",
                lastRaw.slice(0, 2000),
                "",
                "Return ONLY valid JSON that matches the schema. Do not include markdown fences.",
              ].join("\n");

        const response = await c.chat.completions.create({
          model,
          temperature,
          messages: [
            { role: "system", content: systemFull },
            { role: "user", content: userContent },
          ],
          response_format: { type: "json_object" },
        });

        lastRaw = response.choices[0]?.message?.content ?? "";
        const cleaned = stripJsonFences(lastRaw);
        const parsed = JSON.parse(cleaned);
        const validated = opts.schema.parse(parsed);
        return {
          data: validated,
          model,
          provider: "azure-foundry" as any,
          latency_ms: Date.now() - started,
        };
      } catch (err) {
        lastError = err;
        if (attempt < maxRetries) continue;
        throw new Error(
          `LLM call failed for schema "${opts.schemaName}" after ${
            maxRetries + 1
          } attempts against deployment "${model}": ${(err as Error).message}`
        );
      }
    }
    throw lastError;
  }
}

function stripJsonFences(text: string): string {
  const trimmed = text.trim();
  // Common: model wraps JSON in ```json ... ``` despite instructions.
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/);
  return fenced ? fenced[1].trim() : trimmed;
}

export { azureConfigured };
