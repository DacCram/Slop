// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  buildGeminiPrompt,
  DEFAULT_GEMINI_MODEL,
  DEFAULT_GEMINI_PROMPT_TEMPLATE,
  fetchGeminiExplanation,
  formatModelLabel,
  GEMINI_PROMPT_TEMPLATE_STORAGE,
  getGeminiPromptTemplate,
  normalizeGeminiModelId,
  saveGeminiPromptTemplate,
} from './gemini';
import { readSetting, writeSetting } from './repo';
import type { SRSCard } from '../types';

describe('gemini.ts', () => {
  const mockCard: SRSCard = {
    id: 'c1',
    front: 'What is EBITDA?',
    back: 'Earnings Before Interest, Taxes, Depreciation, and Amortization.',
    state: 'review',
    dueDate: '2026-10-06',
    interval: 1,
    easeFactor: 2.5,
    reps: 1,
  };

  const mockDeck: { name: string } = {
    name: 'Finance 101',
  };

  it('buildGeminiPrompt includes card context, topic, and ICAEW instructions', () => {
    const prompt = buildGeminiPrompt(mockCard, mockDeck, 'Accounting');
    expect(prompt).toContain('Topic / Subject: Accounting - Finance 101');
    expect(prompt).toContain('What is EBITDA?');
    expect(prompt).toContain('Earnings Before Interest, Taxes, Depreciation, and Amortization.');
    expect(prompt).toContain('ICAEW');
    expect(prompt).toContain('Strictly omit all conversational filler');
  });

  it('formatModelLabel returns friendly readable model titles', () => {
    expect(formatModelLabel('gemini-flash-lite-latest')).toBe('Gemini Flash-Lite');
    expect(formatModelLabel('gemini-3.8-flash')).toBe('Gemini 2.5 Flash');
    expect(formatModelLabel('gemini-2.5-flash')).toBe('Gemini 2.5 Flash');
    expect(formatModelLabel('gemini-2.5-pro')).toBe('Gemini 2.5 Pro');
    expect(formatModelLabel('gemini-flash-latest')).toBe('Gemini Flash');
    expect(formatModelLabel('custom-model')).toBe('custom-model');
    expect(normalizeGeminiModelId('gemini-3.8-flash')).toBe('gemini-2.5-flash');
  });

  it('persists custom prompt template and supports placeholders', () => {
    const prev = readSetting(GEMINI_PROMPT_TEMPLATE_STORAGE);
    try {
      saveGeminiPromptTemplate('Explain simply for {{topic}}: {{question}} -> {{answer}}');
      expect(getGeminiPromptTemplate()).toBe('Explain simply for {{topic}}: {{question}} -> {{answer}}');
      const rendered = buildGeminiPrompt(mockCard, mockDeck, 'Accounting');
      expect(rendered).toBe(
        'Explain simply for Accounting - Finance 101: What is EBITDA? -> Earnings Before Interest, Taxes, Depreciation, and Amortization.',
      );

      saveGeminiPromptTemplate(DEFAULT_GEMINI_PROMPT_TEMPLATE);
    } finally {
      writeSetting(GEMINI_PROMPT_TEMPLATE_STORAGE, prev);
    }
  });

  describe('fetchGeminiExplanation', () => {
    const originalFetch = globalThis.fetch;

    beforeEach(() => {
      vi.restoreAllMocks();
    });

    afterEach(() => {
      globalThis.fetch = originalFetch;
    });

    it('throws when apiKey is empty', async () => {
      await expect(fetchGeminiExplanation('prompt', '   ')).rejects.toThrow(
        'Please enter a valid Google Gemini API key.',
      );
    });

    it('successfully calls gemini-flash-lite-latest on 200 response', async () => {
      globalThis.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          candidates: [{ content: { parts: [{ text: 'Here is an explanation of EBITDA...' }] } }],
        }),
      } as any);

      const res = await fetchGeminiExplanation('prompt', 'test-key', DEFAULT_GEMINI_MODEL);
      expect(res.text).toBe('Here is an explanation of EBITDA...');
      expect(res.modelUsed).toBe('gemini-flash-lite-latest');
      expect(globalThis.fetch).toHaveBeenCalledWith(
        expect.stringContaining('/models/gemini-flash-lite-latest:generateContent?key=test-key'),
        expect.any(Object),
      );
    });

    it('sends prior turns and the follow-up as a multi-turn conversation', async () => {
      globalThis.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ candidates: [{ content: { parts: [{ text: 'Simpler answer' }] } }] }),
      } as any);

      await fetchGeminiExplanation('Explain it more simply', 'test-key', DEFAULT_GEMINI_MODEL, {
        history: [
          { role: 'user', text: 'first prompt' },
          { role: 'model', text: 'first answer' },
        ],
        systemInstruction: 'follow-up system',
        maxOutputTokens: 700,
      });
      const body = JSON.parse((globalThis.fetch as any).mock.calls[0][1].body);
      expect(body.contents.map((c: any) => c.role)).toEqual(['user', 'model', 'user']);
      expect(body.contents[2].parts[0].text).toBe('Explain it more simply');
      expect(body.systemInstruction.parts[0].text).toBe('follow-up system');
      expect(body.generationConfig.maxOutputTokens).toBe(700);
    });

    it('automatically falls back to next candidate model if first returns 404/unavailable', async () => {
      let callCount = 0;
      globalThis.fetch = vi.fn().mockImplementation((url: string) => {
        callCount++;
        if (url.includes('gemini-flash-lite-latest')) {
          return Promise.resolve({
            ok: false,
            status: 404,
            statusText: 'Not Found',
            json: async () => ({
              error: {
                message:
                  'This model models/gemini-flash-lite-latest is no longer available. Please update your code to use models/gemini-3.8-flash.',
              },
            }),
          } as any);
        }
        return Promise.resolve({
          ok: true,
          json: async () => ({
            candidates: [{ content: { parts: [{ text: 'Answer from fallback gemini-3.8-flash' }] } }],
          }),
        } as any);
      });

      const res = await fetchGeminiExplanation('prompt', 'test-key', 'gemini-flash-lite-latest');
      expect(res.text).toBe('Answer from fallback gemini-3.8-flash');
      expect(res.modelUsed).toBe('gemini-flash-latest');
      expect(callCount).toBe(2);
    });
  });
});
