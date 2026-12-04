import type { Deck, SRSCard } from '../types';
import { readSetting, writeSetting } from './repo';

export const GEMINI_API_KEY_STORAGE = 'recall_gemini_api_key';
export const GEMINI_MODEL_STORAGE = 'recall_gemini_model';
export const GEMINI_PROMPT_TEMPLATE_STORAGE = 'recall_gemini_prompt_template';

export const DEFAULT_GEMINI_PROMPT_TEMPLATE = [
  'Provide a concise, technical explanation strictly for this flashcard concept using professional ICAEW / IASB terminology.',
  '',
  'Guidelines:',
  '• Focus exclusively on explaining this specific concept and its direct accounting rationale.',
  '• Use formal, precise ICAEW language (IASB Conceptual Framework / IFRS / UK GAAP standard).',
  '• Keep it concise: 1 to 2 focused paragraphs or bullet points.',
  '• Strictly omit all conversational filler, welcomes, exam/study tips, hypothetical scenarios, food/everyday analogies, and mnemonics.',
].join('\n');

export function getGeminiPromptTemplate(): string {
  const saved = readSetting(GEMINI_PROMPT_TEMPLATE_STORAGE);
  if (saved && saved.trim().length > 0) return saved;
  return DEFAULT_GEMINI_PROMPT_TEMPLATE;
}

export function saveGeminiPromptTemplate(template: string): string {
  const trimmed = template.trim();
  const valueToSave = trimmed.length > 0 ? template : DEFAULT_GEMINI_PROMPT_TEMPLATE;
  writeSetting(GEMINI_PROMPT_TEMPLATE_STORAGE, valueToSave);
  return valueToSave;
}

/**
 * Builds a concise, professional ICAEW-aligned context prompt for the flashcard.
 */
export function buildGeminiPrompt(
  card: SRSCard,
  deck?: Deck | { name: string },
  folderName?: string | null,
  customTemplate?: string,
): string {
  const template = (customTemplate !== undefined ? customTemplate : getGeminiPromptTemplate()).trim() || DEFAULT_GEMINI_PROMPT_TEMPLATE;
  const subject = [folderName, deck?.name].filter(Boolean).join(' - ');
  const front = card.front.trim();
  const back = card.back.trim();

  const hasPlaceholders = /\{\{(question|answer|topic|deck|folder)\}\}/i.test(template);
  if (hasPlaceholders) {
    return template
      .replace(/\{\{question\}\}/gi, front)
      .replace(/\{\{answer\}\}/gi, back)
      .replace(/\{\{topic\}\}/gi, subject || 'General')
      .replace(/\{\{deck\}\}/gi, deck?.name || '')
      .replace(/\{\{folder\}\}/gi, folderName || '');
  }

  const parts: string[] = [template];

  if (subject) {
    parts.push(`\nTopic / Subject: ${subject}`);
  }

  parts.push(`\nQuestion / Concept:\n${front}`);
  parts.push(`\nAnswer / Target Definition:\n${back}`);

  return parts.join('\n');
}

/**
 * Copies prompt to clipboard and opens gemini.google.com.
 */
export function openGeminiWeb(prompt: string): void {
  try {
    if (navigator?.clipboard?.writeText) {
      navigator.clipboard.writeText(prompt).catch(() => {});
    }
  } catch {
    // Ignore clipboard permissions errors
  }
  window.open('https://gemini.google.com/app', '_blank', 'noopener,noreferrer');
}

/**
 * Opens ChatGPT which natively supports URL prompt pre-filling.
 */
export function openChatGPT(prompt: string): void {
  const encoded = encodeURIComponent(prompt);
  window.open(`https://chatgpt.com/?q=${encoded}`, '_blank', 'noopener,noreferrer');
}

/**
 * Opens Perplexity which natively supports URL prompt pre-filling.
 */
export function openPerplexity(prompt: string): void {
  const encoded = encodeURIComponent(prompt);
  window.open(`https://www.perplexity.ai/search?q=${encoded}`, '_blank', 'noopener,noreferrer');
}

export const GEMINI_MODELS = [
  { id: 'gemini-flash-lite-latest', label: 'Gemini Flash-Lite (Latest)', description: 'Fast & responsive' },
  { id: 'gemini-flash-latest', label: 'Gemini Flash (Latest)', description: 'Balanced & fast' },
  { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash', description: 'Advanced reasoning' },
  { id: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro', description: 'Deepest analysis' },
] as const;

export const DEFAULT_GEMINI_MODEL = 'gemini-flash-lite-latest';

export function normalizeGeminiModelId(modelId?: string | null): string {
  if (!modelId) return DEFAULT_GEMINI_MODEL;
  if (modelId === 'gemini-3.8-flash') return 'gemini-2.5-flash';
  return modelId;
}

export function formatModelLabel(modelId: string): string {
  const normalized = normalizeGeminiModelId(modelId);
  if (normalized === 'gemini-flash-lite-latest') return 'Gemini Flash-Lite';
  if (normalized === 'gemini-flash-latest') return 'Gemini Flash';
  if (normalized === 'gemini-2.5-flash') return 'Gemini 2.5 Flash';
  if (normalized === 'gemini-2.5-pro') return 'Gemini 2.5 Pro';
  return normalized.replace(/^models\//, '');
}

export interface GeminiExplanationResult {
  text: string;
  modelUsed: string;
}

/**
 * Directly calls Google Gemini REST API with candidate models (default: gemini-flash-lite-latest).
 * Automatically falls back to newer compatible models if the requested alias is unavailable.
 */
export interface GeminiTurn {
  role: 'user' | 'model';
  text: string;
}

export interface GeminiFetchOptions {
  /** Earlier turns of the conversation; `prompt` is appended as the final user turn */
  history?: GeminiTurn[];
  systemInstruction?: string;
  maxOutputTokens?: number;
}

export const GEMINI_FOLLOW_UP_INSTRUCTION =
  'You are an authoritative ICAEW technical accounting tutor continuing a conversation about one flashcard. Answer the learner\'s follow-up question directly and accurately, staying concise. Examples, analogies and simpler wording are welcome when asked for. Never include greetings or filler.';

export const GEMINI_FOLLOW_UP_SUGGESTIONS = [
  'Explain it more simply',
  'Give a worked example',
  'Why does this matter?',
  'What is commonly confused with this?',
];

/** Builds the Gemini `contents` array for a multi-turn follow-up. */
export function buildGeminiContents(prompt: string, history: GeminiTurn[] = []) {
  return [...history, { role: 'user' as const, text: prompt }].map((t) => ({
    role: t.role,
    parts: [{ text: t.text }],
  }));
}

export async function fetchGeminiExplanation(
  prompt: string,
  apiKey: string,
  preferredModel?: string,
  options: GeminiFetchOptions = {},
): Promise<GeminiExplanationResult> {
  const cleanKey = apiKey.trim();
  if (!cleanKey) {
    throw new Error('Please enter a valid Google Gemini API key.');
  }

  const rawUserModel =
    preferredModel ||
    (typeof window !== 'undefined' ? readSetting(GEMINI_MODEL_STORAGE) : null) ||
    DEFAULT_GEMINI_MODEL;
  const userModel = normalizeGeminiModelId(rawUserModel);

  const candidateModels = Array.from(
    new Set([
      userModel,
      'gemini-flash-latest',
      DEFAULT_GEMINI_MODEL,
      'gemini-2.5-flash',
    ]),
  );

  let lastError: Error | null = null;

  for (const model of candidateModels) {
    try {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${cleanKey}`;

      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          contents: buildGeminiContents(prompt, options.history),
          systemInstruction: {
            parts: [
              {
                text: options.systemInstruction ?? 'You are an authoritative ICAEW technical accounting tutor. Provide concise, rigorous, professional explanations strictly covering the specific card. Never include introductory filler, conversational greetings, exam tips, scenarios, analogies, or mnemonics.',
              },
            ],
          },
          generationConfig: {
            temperature: 0.2,
            maxOutputTokens: options.maxOutputTokens ?? 450,
          },
        }),
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        const rawMessage = errorData?.error?.message || `API error (${response.status}): ${response.statusText}`;

        const isModelUnavailable =
          response.status === 404 ||
          rawMessage.toLowerCase().includes('not found') ||
          rawMessage.toLowerCase().includes('no longer available') ||
          rawMessage.toLowerCase().includes('not supported') ||
          rawMessage.toLowerCase().includes('is not available');

        if (isModelUnavailable && model !== candidateModels[candidateModels.length - 1]) {
          console.warn(`Gemini model ${model} unavailable: ${rawMessage}. Falling back to next model...`);
          lastError = new Error(rawMessage);
          continue;
        }

        throw new Error(rawMessage);
      }

      const data = await response.json();
      const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!text) {
        throw new Error('Gemini returned an empty response.');
      }

      return { text, modelUsed: model };
    } catch (err: any) {
      lastError = err instanceof Error ? err : new Error(String(err));
      const msg = lastError.message.toLowerCase();
      const shouldTryNext =
        msg.includes('no longer available') ||
        msg.includes('not found') ||
        msg.includes('is not available');

      if (shouldTryNext && model !== candidateModels[candidateModels.length - 1]) {
        continue;
      }
      throw lastError;
    }
  }

  throw lastError || new Error('Failed to generate explanation with available Gemini models.');
}

/**
 * Backward compatibility helper: copies prompt to clipboard and opens Gemini.
 */
export function openGeminiExplanation(
  card: SRSCard,
  deck?: Deck | { name: string },
  folderName?: string | null,
): string {
  const prompt = buildGeminiPrompt(card, deck, folderName);
  openGeminiWeb(prompt);
  return prompt;
}
