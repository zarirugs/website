import { clefInput, clefOutput } from "./clef.ts";
import { compactRoomPrompt, parseModelObject, record, roomPrompt, validateRoom } from "./schema.ts";

export const models = {
  "@cf/cloudflare/clef-flash": { inputRate: 3455, outputRate: 0, estimatedInput: 2400, reserve: 24, kind: "clef" },
  "@cf/moondream/moondream3.1-9B-A2B": { inputRate: 27273, outputRate: 90909, estimatedInput: 1600, reserve: 100, kind: "moondream" },
  "@cf/meta/llama-3.2-11b-vision-instruct": { inputRate: 4410, outputRate: 61493, estimatedInput: 2800, reserve: 75, kind: "llama" },
  "@cf/google/gemma-4-26b-a4b-it": { inputRate: 9091, outputRate: 27273, estimatedInput: 1600, reserve: 75, kind: "gemma" },
} as const;

export type Model = keyof typeof models;
export const defaultModel = "@cf/cloudflare/clef-flash";
export const moondreamModel = "@cf/moondream/moondream3.1-9B-A2B";
export type ModelRunner = (model: Model, input: Record<string, unknown>) => Promise<unknown>;
export type VisionUsage = { input: number | null; output: number | null; neurons: number };
export const maxOutputTokens = 320;

function tokenCount(value: unknown) {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

export function estimateNeurons(model: Model, input: number, output: number) {
  const rates = models[model];
  return Math.ceil((input * rates.inputRate + output * rates.outputRate) / 1_000_000);
}

export function visionAdapter(model: Model, run: ModelRunner) {
  return async (image: string, prompt: "full" | "compact", timeoutMs: number, maxTokens = maxOutputTokens) => {
    const question = prompt === "full" ? roomPrompt : compactRoomPrompt;
    const kind = models[model].kind;
    const messages = [{ role: "user", content: [{ type: "text", text: question }, { type: "image_url", image_url: { url: image } }] }];
    const input = kind === "clef" ? clefInput(image, prompt) : kind === "moondream"
      ? { task: "query", image, question, reasoning: false, temperature: 0, max_tokens: maxTokens }
      : kind === "llama"
        ? { messages, temperature: 0, max_tokens: maxTokens }
        : { messages, temperature: 0, max_completion_tokens: maxTokens,
            chat_template_kwargs: { enable_thinking: false }, response_format: { type: "json_object" }, store: false };
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const timeout = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("vision_timeout")), timeoutMs); });
      const response = record(await Promise.race([run(model, input), timeout]));
      const usage = record(response?.usage) ?? record(response?.metrics);
      const inputTokens = tokenCount(usage?.prompt_tokens ?? usage?.input_tokens);
      const outputTokens = tokenCount(usage?.completion_tokens ?? usage?.output_tokens);
      const choice = Array.isArray(response?.choices) ? record(response.choices[0]) : null;
      const output = kind === "clef" ? JSON.stringify(clefOutput(response?.answers)) : response?.answer ?? response?.response ?? record(choice?.message)?.content;
      return {
        text: typeof output === "string" ? output : "",
        usage: { input: inputTokens, output: outputTokens,
          neurons: estimateNeurons(model, inputTokens ?? models[model].estimatedInput, outputTokens ?? maxTokens) },
      };
    } finally {
      clearTimeout(timer);
    }
  };
}

export async function analyseRoom(run: ReturnType<typeof visionAdapter>, image: string, timeout: number, prompt: "full" | "compact" = "compact") {
  const result = await run(image, prompt, timeout);
  return { profile: validateRoom(parseModelObject(result.text)), usage: result.usage };
}
