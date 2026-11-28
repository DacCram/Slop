import { useEffect, useState } from 'react';
import {
  Bot,
  Check,
  Copy,
  ExternalLink,
  Key,
  Loader2,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import type { Deck, SRSCard } from '../types';
import { Modal } from './Modal';
import {
  buildGeminiPrompt,
  DEFAULT_GEMINI_MODEL,
  DEFAULT_GEMINI_PROMPT_TEMPLATE,
  fetchGeminiExplanation,
  formatModelLabel,
  GEMINI_API_KEY_STORAGE,
  GEMINI_MODEL_STORAGE,
  GEMINI_MODELS,
  getGeminiPromptTemplate,
  normalizeGeminiModelId,
  openChatGPT,
  openGeminiWeb,
  openPerplexity,
  saveGeminiPromptTemplate,
} from '../lib/gemini';
import { useToast } from '../store/ToastContext';
import { readSetting, writeSetting } from '../lib/repo';

interface GeminiExplainModalProps {
  open: boolean;
  onClose: () => void;
  card: SRSCard | null;
  deck?: Deck | { name: string };
  folderName?: string | null;
}

export function GeminiExplainModal({
  open,
  onClose,
  card,
  deck,
  folderName,
}: GeminiExplainModalProps) {
  const toast = useToast();
  const [apiKey, setApiKey] = useState<string>(() => readSetting(GEMINI_API_KEY_STORAGE) || '');
  const [selectedModel, setSelectedModel] = useState<string>(
    () => normalizeGeminiModelId(readSetting(GEMINI_MODEL_STORAGE) || DEFAULT_GEMINI_MODEL),
  );
  const [activeModelUsed, setActiveModelUsed] = useState<string>(
    () => normalizeGeminiModelId(readSetting(GEMINI_MODEL_STORAGE) || DEFAULT_GEMINI_MODEL),
  );
  const [inputKey, setInputKey] = useState('');
  const [showSettings, setShowSettings] = useState(false);
  const [showPromptEditor, setShowPromptEditor] = useState(false);
  const [promptTemplate, setPromptTemplate] = useState<string>(() => getGeminiPromptTemplate());
  const [draftPromptTemplate, setDraftPromptTemplate] = useState<string>(() => getGeminiPromptTemplate());
  const [loading, setLoading] = useState(false);
  const [explanation, setExplanation] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const prompt = card ? buildGeminiPrompt(card, deck, folderName, promptTemplate) : '';
  const draftFullPrompt = card ? buildGeminiPrompt(card, deck, folderName, draftPromptTemplate) : '';

  // Automatically fetch explanation if API key is present and modal opened
  useEffect(() => {
    if (!open || !card || !apiKey) {
      if (!open) {
        setExplanation(null);
        setError(null);
      }
      return;
    }

    let isMounted = true;
    setLoading(true);
    setError(null);
    setActiveModelUsed(selectedModel);

    fetchGeminiExplanation(prompt, apiKey, selectedModel)
      .then((res) => {
        if (isMounted) {
          setExplanation(res.text);
          setActiveModelUsed(res.modelUsed);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (isMounted) {
          setError(err?.message || 'Failed to fetch Gemini explanation.');
          setLoading(false);
        }
      });

    return () => {
      isMounted = false;
    };
  }, [open, card?.id, apiKey, selectedModel, prompt]);

  if (!card) return null;

  const handleSaveKey = () => {
    const trimmed = inputKey.trim();
    if (!trimmed) {
      toast.push('Please enter a valid API key', { kind: 'error' });
      return;
    }
    writeSetting(GEMINI_API_KEY_STORAGE, trimmed);
    setApiKey(trimmed);
    setInputKey('');
    setShowSettings(false);
    toast.push('Gemini API key saved!', { kind: 'success' });
  };

  const handleClearKey = () => {
    writeSetting(GEMINI_API_KEY_STORAGE, null);
    setApiKey('');
    setExplanation(null);
    setShowSettings(false);
    toast.push('API key removed', { kind: 'info' });
  };

  const handleCopyPrompt = () => {
    navigator?.clipboard?.writeText(prompt);
    setCopied(true);
    toast.push('Prompt copied to clipboard!', { kind: 'success' });
    setTimeout(() => setCopied(false), 2000);
  };

  const handleOpenGemini = () => {
    openGeminiWeb(prompt);
    toast.push('Prompt copied! Press Ctrl+V in Gemini to send.', { kind: 'info', duration: 4000 });
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      icon={<Sparkles className="h-5 w-5 text-sky-400" />}
      title="Explain with Gemini"
      subtitle={deck?.name ? `${deck.name} • ${card.front}` : card.front}
    >
      <div className="space-y-4">
        {/* If In-App Gemini API is Active */}
        {apiKey ? (
          <div className="space-y-3">
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-zinc-400 pb-1 border-b border-slate-100 dark:border-white/[0.06]">
              <div className="flex items-center gap-1.5 font-medium text-sky-500">
                <Bot className="h-3.5 w-3.5" />
                <span>{formatModelLabel(activeModelUsed)} In-App AI</span>
                {activeModelUsed !== selectedModel && (
                  <span
                    className="rounded px-1.5 py-0.5 text-[10px] bg-sky-500/10 text-sky-400 border border-sky-500/20"
                    title={`Requested ${selectedModel}, auto-migrated to ${activeModelUsed}`}
                  >
                    Auto-migrated
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => {
                    setLoading(true);
                    setError(null);
                    setActiveModelUsed(selectedModel);
                    fetchGeminiExplanation(prompt, apiKey, selectedModel)
                      .then((res) => {
                        setExplanation(res.text);
                        setActiveModelUsed(res.modelUsed);
                      })
                      .catch((err) => setError(err.message))
                      .finally(() => setLoading(false));
                  }}
                  disabled={loading}
                  className="hover:text-slate-900 dark:hover:text-zinc-200 flex items-center gap-1 transition"
                  title="Regenerate explanation"
                >
                  <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
                  <span>Regenerate</span>
                </button>
                <span>•</span>
                <button
                  onClick={() => {
                    setDraftPromptTemplate(promptTemplate);
                    setShowPromptEditor((v) => !v);
                  }}
                  className="hover:text-slate-900 dark:hover:text-zinc-200 transition"
                >
                  {showPromptEditor ? 'Hide Prompt' : 'Edit Prompt'}
                </button>
                <span>•</span>
                <button
                  onClick={() => setShowSettings((v) => !v)}
                  className="hover:text-slate-900 dark:hover:text-zinc-200 transition"
                >
                  {showSettings ? 'Hide Settings' : 'Settings'}
                </button>
              </div>
            </div>

            {showSettings && (
              <div className="rounded-xl border border-slate-200 dark:border-white/[0.08] bg-slate-50 dark:bg-zinc-900/60 p-3.5 space-y-3 text-xs">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <span className="font-semibold text-slate-700 dark:text-zinc-300">
                    Gemini Model:
                  </span>
                  <select
                    value={selectedModel}
                    onChange={(e) => {
                      const val = e.target.value;
                      setSelectedModel(val);
                      writeSetting(GEMINI_MODEL_STORAGE, val);
                      toast.push(`Model switched to ${formatModelLabel(val)}`, { kind: 'info' });
                    }}
                    className="rounded-lg border border-slate-200 dark:border-white/10 bg-white dark:bg-zinc-800 text-slate-800 dark:text-zinc-200 px-2.5 py-1.5 focus:outline-none focus:ring-1 focus:ring-sky-500"
                  >
                    {GEMINI_MODELS.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label} ({m.description})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="pt-2 border-t border-slate-200/60 dark:border-white/[0.06] space-y-2">
                  <span className="font-semibold text-slate-700 dark:text-zinc-300">
                    Change API Key:
                  </span>
                  <div className="flex items-center gap-2">
                    <input
                      type="password"
                      placeholder="Enter new Gemini API key..."
                      value={inputKey}
                      onChange={(e) => setInputKey(e.target.value)}
                      className="input !py-1.5 !text-xs flex-1"
                    />
                    <button onClick={handleSaveKey} className="btn-primary !py-1.5 !px-3 text-xs">
                      Update
                    </button>
                    <button onClick={handleClearKey} className="btn-ghost !py-1.5 !px-3 text-xs text-rose-500">
                      Remove
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* AI Explanation Content Box */}
            <div className="min-h-[160px] max-h-[420px] overflow-y-auto scrollbar-thin rounded-xl border border-slate-200/80 dark:border-white/[0.08] bg-slate-50/50 dark:bg-zinc-900/50 p-4">
              {loading ? (
                <div className="flex flex-col items-center justify-center py-10 gap-2 text-slate-400 dark:text-zinc-500">
                  <Loader2 className="h-6 w-6 animate-spin text-sky-500" />
                  <span className="text-xs">Generating breakdown with {formatModelLabel(selectedModel)}...</span>
                </div>
              ) : error ? (
                <div className="text-xs text-rose-500 p-2 space-y-2">
                  <p className="font-semibold">Error from Gemini API:</p>
                  <p className="font-mono bg-rose-500/10 p-2 rounded-lg">{error}</p>
                  <p className="text-slate-500 dark:text-zinc-400">
                    You can switch models in Settings or open this prompt in Gemini Web directly below.
                  </p>
                </div>
              ) : explanation ? (
                <div className="prose prose-sm dark:prose-invert max-w-none text-xs sm:text-sm leading-relaxed whitespace-pre-wrap break-words text-slate-800 dark:text-zinc-200 font-sans">
                  {explanation}
                </div>
              ) : null}
            </div>
          </div>
        ) : (
          /* If No API Key is Configured Yet */
          <div className="space-y-4">
            <div className="rounded-xl border border-sky-500/20 bg-sky-500/5 p-4 space-y-3">
              <div className="flex items-start gap-3">
                <div className="h-8 w-8 rounded-lg bg-sky-500/10 border border-sky-500/20 flex items-center justify-center shrink-0 text-sky-500">
                  <Sparkles className="h-4 w-4" />
                </div>
                <div className="space-y-1 text-xs">
                  <h4 className="font-semibold text-slate-900 dark:text-zinc-100">
                    Why didn't Gemini Web auto-fill?
                  </h4>
                  <p className="text-slate-600 dark:text-zinc-400 leading-relaxed">
                    Google's website (<code>gemini.google.com</code>) intentionally blocks external links from auto-typing into their chat box for security reasons.
                  </p>
                  <p className="text-slate-600 dark:text-zinc-400 leading-relaxed">
                    Your flashcard context is <strong>already formatted and copied to your clipboard</strong>. Click below to open Gemini and <span className="hidden sm:inline">simply press <kbd className="kbd">Ctrl</kbd>+<kbd className="kbd">V</kbd> to paste</span><span className="sm:hidden">paste into the chat</span>!
                  </p>
                </div>
              </div>

              {/* Big Direct Action Button */}
              <button
                onClick={handleOpenGemini}
                className="w-full py-2.5 px-4 rounded-xl font-semibold text-xs transition-all bg-sky-500 hover:bg-sky-400 text-white shadow-md shadow-sky-500/20 flex items-center justify-center gap-2 active:scale-[0.99]"
              >
                <ExternalLink className="h-4 w-4" />
                <span>Open Gemini Web & Paste<span className="hidden sm:inline"> (Ctrl + V)</span></span>
              </button>
            </div>

            {/* Optional: Direct In-App API Key setup */}
            <div className="rounded-xl border border-slate-200 dark:border-white/[0.08] bg-slate-50 dark:bg-zinc-900/40 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-800 dark:text-zinc-200 flex items-center gap-1.5">
                  <Key className="h-3.5 w-3.5 text-amber-500" />
                  <span>Prefer instant in-app answers without opening new tabs?</span>
                </span>
                <a
                  href="https://aistudio.google.com/app/apikey"
                  target="_blank"
                  rel="noreferrer"
                  className="text-[11px] font-medium text-sky-500 hover:underline flex items-center gap-1"
                >
                  <span>Get Free Key</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                Google provides free API keys with no credit card required at Google AI Studio. Powered by <code>gemini-flash-lite-latest</code>.
              </p>
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                <select
                  value={selectedModel}
                  onChange={(e) => {
                    const val = e.target.value;
                    setSelectedModel(val);
                    writeSetting(GEMINI_MODEL_STORAGE, val);
                  }}
                  className="rounded-lg border border-slate-200 dark:border-white/10 bg-white dark:bg-zinc-800 text-xs text-slate-800 dark:text-zinc-200 px-2.5 py-1.5 focus:outline-none focus:ring-1 focus:ring-sky-500 shrink-0"
                >
                  {GEMINI_MODELS.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))}
                </select>
                <div className="flex items-center gap-2 flex-1">
                  <input
                    type="password"
                    placeholder="Paste your Google Gemini API key (AIzaSy...)"
                    value={inputKey}
                    onChange={(e) => setInputKey(e.target.value)}
                    className="input !py-1.5 !text-xs flex-1"
                  />
                  <button
                    onClick={handleSaveKey}
                    disabled={!inputKey.trim()}
                    className="btn-primary !py-1.5 !px-3 text-xs disabled:opacity-50 shrink-0"
                  >
                    Save & Explain
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* View & Edit Persistent Prompt Template */}
        {showPromptEditor && (
          <div className="rounded-xl border border-slate-200 dark:border-white/[0.08] bg-slate-50/70 dark:bg-zinc-900/60 p-3.5 space-y-2.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <div>
                <span className="font-semibold text-slate-800 dark:text-zinc-200">
                  Explanation Prompt Template
                </span>
                <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                  Saved for all future explanations. Placeholders:{' '}
                  <code className="font-mono">{'{{question}}'}</code>,{' '}
                  <code className="font-mono">{'{{answer}}'}</code>,{' '}
                  <code className="font-mono">{'{{topic}}'}</code> (or card details are appended).
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDraftPromptTemplate(DEFAULT_GEMINI_PROMPT_TEMPLATE)}
                className="text-[11px] font-medium text-slate-500 hover:text-slate-800 dark:text-zinc-400 dark:hover:text-zinc-200 underline shrink-0 cursor-pointer"
              >
                Reset Default
              </button>
            </div>
            <textarea
              value={draftPromptTemplate}
              onChange={(e) => setDraftPromptTemplate(e.target.value)}
              rows={5}
              className="input w-full !text-xs font-mono leading-relaxed resize-y"
              placeholder="Enter instructions for Gemini..."
            />
            <details className="rounded-lg border border-slate-200/70 dark:border-white/[0.06] bg-white/60 dark:bg-zinc-950/40 px-2.5 py-1.5">
              <summary className="cursor-pointer text-[11px] font-medium text-slate-600 dark:text-zinc-400 select-none">
                Preview full prompt for this card
              </summary>
              <pre className="mt-2 whitespace-pre-wrap break-words text-[11px] text-slate-600 dark:text-zinc-400 font-mono max-h-40 overflow-y-auto">
                {draftFullPrompt}
              </pre>
            </details>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowPromptEditor(false)}
                className="btn-ghost !py-1.5 !px-3 text-xs"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const saved = saveGeminiPromptTemplate(draftPromptTemplate);
                  setPromptTemplate(saved);
                  setDraftPromptTemplate(saved);
                  setShowPromptEditor(false);
                  toast.push('Prompt saved for all future explanations', { kind: 'success' });
                }}
                className="btn-primary !py-1.5 !px-3 text-xs"
              >
                {apiKey ? 'Save & Regenerate' : 'Save Prompt'}
              </button>
            </div>
          </div>
        )}

        {/* Prompt Preview & Alternative Web Launchers */}
        <div className="pt-2 border-t border-slate-100 dark:border-white/[0.06] flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2">
            <button
              onClick={handleCopyPrompt}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-white/[0.08] text-slate-700 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-white/[0.06] transition"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copied ? 'Copied' : 'Copy Prompt'}</span>
            </button>
            <button
              onClick={() => {
                setDraftPromptTemplate(promptTemplate);
                setShowPromptEditor((v) => !v);
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-white/[0.08] text-slate-700 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-white/[0.06] transition"
            >
              <span>{showPromptEditor ? 'Hide Prompt' : 'View / Edit Prompt'}</span>
            </button>
            <button
              onClick={handleOpenGemini}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-white/[0.08] text-slate-700 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-white/[0.06] transition"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              <span>Gemini Web</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-[11px] text-slate-400">Auto-fill options:</span>
            <button
              onClick={() => openChatGPT(prompt)}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-emerald-500/20 text-emerald-600 dark:text-emerald-400 bg-emerald-500/5 hover:bg-emerald-500/10 transition text-[11px]"
              title="ChatGPT supports automatic prompt pre-filling via URL"
            >
              <span>ChatGPT</span>
              <ExternalLink className="h-3 w-3" />
            </button>
            <button
              onClick={() => openPerplexity(prompt)}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-indigo-500/20 text-indigo-600 dark:text-indigo-400 bg-indigo-500/5 hover:bg-indigo-500/10 transition text-[11px]"
              title="Perplexity supports automatic prompt pre-filling via URL"
            >
              <span>Perplexity</span>
              <ExternalLink className="h-3 w-3" />
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
