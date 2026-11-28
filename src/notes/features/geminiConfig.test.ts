import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_NOTES_GEMINI_MODEL,
  NOTES_GEMINI_MODELS,
  SETTING_NOTES_GEMINI_MODEL,
  callNotesGeminiGenerateContent,
  getStoredGeminiModel,
  setStoredGeminiModel,
} from './geminiConfig';
import { writeNotesSetting } from '../data/idbStore';

describe('geminiConfig', () => {
  it('defaults to gemini-flash-lite-latest and migrates deprecated gemini-2.5-flash', () => {
    writeNotesSetting(SETTING_NOTES_GEMINI_MODEL, null);
    expect(getStoredGeminiModel()).toBe(DEFAULT_NOTES_GEMINI_MODEL);
    expect(DEFAULT_NOTES_GEMINI_MODEL).toBe('gemini-flash-lite-latest');

    writeNotesSetting(SETTING_NOTES_GEMINI_MODEL, 'gemini-2.5-flash');
    expect(getStoredGeminiModel()).toBe('gemini-flash-lite-latest');

    setStoredGeminiModel('gemini-3.8-flash');
    expect(getStoredGeminiModel()).toBe('gemini-3.8-flash');
    expect(NOTES_GEMINI_MODELS.map((m) => m.id)).toContain('gemini-flash-lite-latest');
  });

  it('automatically falls back to next model when preferred model is deprecated/unavailable', async () => {
    const fetchMock = vi.fn(async (url: string | URL) => {
      const s = String(url);
      if (s.includes('gemini-flash-lite-latest')) {
        return new Response(
          JSON.stringify({
            error: {
              message: 'This model models/gemini-flash-lite-latest is no longer available.',
            },
          }),
          { status: 404 },
        );
      }
      return new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: 'Transcribed notes' }] } }],
        }),
        { status: 200 },
      );
    });

    const res = await callNotesGeminiGenerateContent({
      apiKey: 'AIza-test-key',
      model: 'gemini-flash-lite-latest',
      body: { contents: [{ parts: [{ text: 'hello' }] }] },
      fetchFn: fetchMock as unknown as typeof fetch,
    });

    expect(res.text).toBe('Transcribed notes');
    expect(res.modelUsed).toBe('gemini-3.8-flash');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
