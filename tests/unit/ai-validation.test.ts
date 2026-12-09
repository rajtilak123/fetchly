import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AiAttributesSchema } from '@/lib/validators/items';

const mockGenerateContent = vi.fn();

vi.mock('@google/genai', () => ({
  GoogleGenAI: vi.fn().mockImplementation(function MockGenAI() {
    return {
      models: {
        generateContent: mockGenerateContent,
      },
    };
  }),
}));

import { AiUnavailableError, generateStructuredJson } from '@/lib/gemini/client';

describe('Gemini structured JSON validation & retries', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.GEMINI_API_KEY = 'test-gemini-key';
  });

  it('parses valid AiAttributes JSON cleanly', async () => {
    mockGenerateContent.mockResolvedValueOnce({
      text: JSON.stringify({
        category: 'electronics',
        brand: 'Sony',
        model: 'WF-1000XM5',
        primary_color: 'black',
        secondary_color: 'silver',
        material: 'matte plastic',
        distinguishing_features: ['hinge scratch'],
        visible_text: 'SONY',
        condition: 'good',
        summary: 'Black Sony earbuds case.',
        confidence: 0.92,
      }),
    });

    const res = await generateStructuredJson({
      systemInstruction: 'sys',
      userPrompt: 'usr',
      schema: AiAttributesSchema,
    });
    expect(res.brand).toBe('Sony');
    expect(res.confidence).toBe(0.92);
  });

  it('rejects malformed prose and Zod schema violations', async () => {
    mockGenerateContent.mockResolvedValueOnce({ text: 'Sorry, here is prose not JSON.' });
    await expect(
      generateStructuredJson({
        systemInstruction: 'sys',
        userPrompt: 'usr',
        schema: AiAttributesSchema,
        maxRetries: 0,
      }),
    ).rejects.toBeInstanceOf(AiUnavailableError);

    mockGenerateContent.mockResolvedValueOnce({
      text: JSON.stringify({
        category: 'spaceship',
        brand: null,
        model: null,
        primary_color: null,
        secondary_color: null,
        material: null,
        distinguishing_features: [],
        visible_text: null,
        condition: 'good',
        summary: 'Invalid category',
        confidence: 1.8,
      }),
    });

    await expect(
      generateStructuredJson({
        systemInstruction: 'sys',
        userPrompt: 'usr',
        schema: AiAttributesSchema,
        maxRetries: 0,
      }),
    ).rejects.toBeInstanceOf(AiUnavailableError);
  });

  it('retries once on transient 429 error and succeeds on retry', async () => {
    const rateErr = Object.assign(new Error('429 Too Many Requests'), { status: 429 });
    mockGenerateContent
      .mockRejectedValueOnce(rateErr)
      .mockResolvedValueOnce({
        text: JSON.stringify({
          category: 'keys',
          brand: null,
          model: null,
          primary_color: 'silver',
          secondary_color: null,
          material: 'metal',
          distinguishing_features: ['brass tag'],
          visible_text: null,
          condition: 'good',
          summary: 'Silver keyset.',
          confidence: 0.8,
        }),
      });

    const res = await generateStructuredJson({
      systemInstruction: 'sys',
      userPrompt: 'usr',
      schema: AiAttributesSchema,
      maxRetries: 1,
    });

    expect(mockGenerateContent).toHaveBeenCalledTimes(2);
    expect(res.category).toBe('keys');
  });
});
