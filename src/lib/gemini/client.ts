import 'server-only';
import { GoogleGenAI } from '@google/genai';
import type { z } from 'zod';

export class AiUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AiUnavailableError';
  }
}

interface GenerateStructuredOptions<T> {
  systemInstruction: string;
  userPrompt: string;
  schema: z.ZodType<T>;
  imageBytes?: Buffer;
  imageMimeType?: string;
  timeoutMs?: number;
  maxRetries?: number;
}

function isTransientError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const msg = error.message.toLowerCase();
  const status = (error as { status?: number }).status;
  return (
    error.name === 'AbortError' ||
    error.name === 'TimeoutError' ||
    status === 429 ||
    status === 503 ||
    msg.includes('429') ||
    msg.includes('503') ||
    msg.includes('timeout') ||
    msg.includes('aborted')
  );
}

function stripJsonCodeFences(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith('```')) {
    return trimmed
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/, '')
      .trim();
  }
  return trimmed;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

let cachedClientKey: string | null = null;
let cachedClient: GoogleGenAI | null = null;

function getGeminiClient(apiKey: string): GoogleGenAI {
  if (!cachedClient || cachedClientKey !== apiKey) {
    cachedClient = new GoogleGenAI({ apiKey });
    cachedClientKey = apiKey;
  }
  return cachedClient;
}

/**
 * Server-side Gemini wrapper enforcing AbortSignal timeouts, bounded retries,
 * JSON mime output, and strict Zod validation.
 */
export async function generateStructuredJson<T>(
  options: GenerateStructuredOptions<T>,
): Promise<T> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new AiUnavailableError('GEMINI_API_KEY is not configured');
  }

  const model = process.env.GEMINI_MODEL?.trim() || 'gemini-2.5-flash';
  const timeoutMs = options.timeoutMs ?? 15_000;
  const maxRetries = options.maxRetries ?? 1;

  const ai = getGeminiClient(apiKey);

  const parts: Array<string | { inlineData: { data: string; mimeType: string } }> = [
    options.userPrompt,
  ];
  if (options.imageBytes && options.imageMimeType) {
    parts.push({
      inlineData: {
        data: options.imageBytes.toString('base64'),
        mimeType: options.imageMimeType,
      },
    });
  }

  let lastError: unknown = null;

  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    try {
      const response = await ai.models.generateContent({
        model,
        contents: parts,
        config: {
          systemInstruction: options.systemInstruction,
          responseMimeType: 'application/json',
          abortSignal: AbortSignal.timeout(timeoutMs),
        },
      });

      const rawText = response.text;
      if (!rawText) {
        throw new Error('Gemini returned empty response text');
      }

      const jsonText = stripJsonCodeFences(rawText);
      const parsedJson: unknown = JSON.parse(jsonText);
      const validated = options.schema.safeParse(parsedJson);

      if (!validated.success) {
        throw new Error(`Gemini output failed schema validation: ${validated.error.message}`);
      }

      return validated.data;
    } catch (error) {
      lastError = error;
      if (attempt < maxRetries && isTransientError(error)) {
        await delay(500);
        continue;
      }
      break;
    }
  }

  throw new AiUnavailableError(
    lastError instanceof Error ? lastError.message : 'Gemini request failed',
  );
}
