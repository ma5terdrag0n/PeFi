import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  Bot,
  Eye,
  EyeOff,
  GitCompare,
  Maximize2,
  Minimize2,
  RotateCcw,
  Send,
  Settings,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import type { AggregatedHolding, ChatMessage, LlmProviderId, PortfolioSummary } from '../types';
import {
  buildPortfolioInsights,
  FOLLOW_UP_PROMPTS,
  type InsightIconKind,
} from '../utils/chatInsights';
import { ChatMarkdown } from './ChatMarkdown';

const AI_PRIVACY_STORAGE_KEY = 'pefi-ai-privacy-mode';
const AI_MODEL_STORAGE_KEY = 'pefi-ai-model';
const CHAT_MODEL_OPTIONS = ['gemini-4-hydrogen', 'gemini-flash-latest'] as const;

function getInitialPrivacyMode(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(AI_PRIVACY_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

function getInitialSelectedModel(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const saved = window.localStorage.getItem(AI_MODEL_STORAGE_KEY);
    return saved && saved.trim() ? saved.trim() : null;
  } catch {
    return null;
  }
}

export interface QueuedChatPrompt {
  id: number;
  text: string;
  expand?: boolean;
}

interface PortfolioChatPaneProps {
  hasPortfolioData: boolean;
  holdings?: AggregatedHolding[];
  summary?: PortfolioSummary;
  selectedTags?: string[];
  expanded?: boolean;
  onExpandedChange?: (expanded: boolean) => void;
  queuedPrompt?: QueuedChatPrompt | null;
  onQueuedPromptHandled?: (id: number) => void;
}

function InsightIcon({ kind }: { kind: InsightIconKind }) {
  const cls = 'h-3.5 w-3.5 shrink-0 text-slate-600 dark:text-slate-300';
  switch (kind) {
    case 'concentration':
      return <ShieldAlert className={cls} />;
    case 'laggards':
      return <AlertTriangle className={cls} />;
    case 'chart':
      return <BarChart3 className={cls} />;
    case 'compare':
      return <GitCompare className={cls} />;
    case 'summary':
      return <Sparkles className={cls} />;
  }
}

export function PortfolioChatPane({
  hasPortfolioData,
  holdings = [],
  summary,
  selectedTags,
  expanded: expandedProp,
  onExpandedChange,
  queuedPrompt,
  onQueuedPromptHandled,
}: PortfolioChatPaneProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [internalExpanded, setInternalExpanded] = useState(false);
  const [privacyMode, setPrivacyMode] = useState<boolean>(getInitialPrivacyMode);
  const [selectedModel, setSelectedModel] = useState<string | null>(getInitialSelectedModel);
  const [status, setStatus] = useState<{
    configured: boolean;
    provider: LlmProviderId;
    model: string;
  } | null>(null);

  const listEndRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const handledPromptIdRef = useRef<number | null>(null);

  const isExpanded = expandedProp ?? internalExpanded;

  const setExpanded = useCallback(
    (next: boolean) => {
      if (onExpandedChange) {
        onExpandedChange(next);
      } else {
        setInternalExpanded(next);
      }
    },
    [onExpandedChange]
  );

  useEffect(() => {
    try {
      window.localStorage.setItem(AI_PRIVACY_STORAGE_KEY, String(privacyMode));
    } catch {
      // Ignore storage failures
    }
  }, [privacyMode]);

  useEffect(() => {
    api
      .getChatStatus()
      .then(setStatus)
      .catch(() => {
        // Handled cleanly in UI if chat is attempted
      });
  }, []);

  useEffect(() => {
    listEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading, isExpanded]);

  // Allow Escape key to shrink the expanded modal back to the side pane
  useEffect(() => {
    if (!isExpanded) return;

    function handleWindowKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setExpanded(false);
      }
    }

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleWindowKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleWindowKeyDown);
    };
  }, [isExpanded, setExpanded]);

  const activeModel = selectedModel ?? status?.model ?? CHAT_MODEL_OPTIONS[1];

  const modelOptions = useMemo(() => {
    const opts: string[] = [...CHAT_MODEL_OPTIONS];
    if (status?.model && !opts.includes(status.model)) {
      opts.push(status.model);
    }
    if (selectedModel && !opts.includes(selectedModel)) {
      opts.push(selectedModel);
    }
    return opts;
  }, [selectedModel, status?.model]);

  function handleModelChange(nextModel: string) {
    setSelectedModel(nextModel);
    try {
      window.localStorage.setItem(AI_MODEL_STORAGE_KEY, nextModel);
    } catch {
      // Ignore storage failures
    }
    setStatus((prev) => (prev ? { ...prev, model: nextModel } : prev));
    if (status?.configured) {
      void api
        .saveLlmConfig({
          provider: status.provider,
          model: nextModel,
        })
        .catch(() => {
          // Local selection still overrides the model per chat request
        });
    }
  }

  const sendMessage = useCallback(
    async (text: string) => {
      const trimmed = text.trim();
      if (!trimmed || loading) return;

      setError(null);
      const nextHistory = [...messages];
      setMessages([...nextHistory, { role: 'user', content: trimmed }]);
      setInput('');
      setLoading(true);

      try {
        const response = await api.sendChatMessage({
          message: trimmed,
          history: nextHistory,
          selectedTags,
          privacyMode,
          model: activeModel,
        });
        setMessages((prev) => [...prev, { role: 'assistant', content: response.reply }]);
      } catch (err) {
        setError((err as Error).message);
      } finally {
        setLoading(false);
      }
    },
    [activeModel, loading, messages, privacyMode, selectedTags]
  );

  // Handle contextual prompts triggered from dashboard cards
  useEffect(() => {
    if (!queuedPrompt) return;
    if (handledPromptIdRef.current === queuedPrompt.id) return;
    // Wait for status check so we don't fire a doomed request when unconfigured
    if (status === null) return;

    handledPromptIdRef.current = queuedPrompt.id;
    if (queuedPrompt.expand) {
      setExpanded(true);
    }

    if (status.configured) {
      void sendMessage(queuedPrompt.text);
    } else {
      setInput(queuedPrompt.text);
    }

    onQueuedPromptHandled?.(queuedPrompt.id);
  }, [queuedPrompt, status, sendMessage, setExpanded, onQueuedPromptHandled]);

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void sendMessage(input);
    }
  }

  function handleResetConversation() {
    if (loading) return;
    setMessages([]);
    setError(null);
    textareaRef.current?.focus();
  }

  const insights = useMemo(
    () => buildPortfolioInsights(holdings, summary, selectedTags, privacyMode),
    [holdings, privacyMode, selectedTags, summary]
  );

  const isReadyWithData = Boolean(status?.configured && hasPortfolioData);

  const subtitleText = status
    ? status.configured
      ? hasPortfolioData
        ? privacyMode
          ? `Privacy on • ${holdings.length} ${holdings.length === 1 ? 'holding' : 'holdings'} (% only)`
          : `Live context • ${holdings.length} ${holdings.length === 1 ? 'holding' : 'holdings'} indexed`
        : privacyMode
          ? `Ready (Privacy on) • ${activeModel}`
          : `Ready • ${activeModel}`
      : 'Configure Gemini in Settings to begin'
    : 'Checking assistant status...';

  const paneContent = (
    <aside
      aria-label="Portfolio AI Agent"
      className={
        isExpanded
          ? 'flex h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900'
          : 'flex h-[560px] flex-col rounded-2xl border border-slate-200 bg-white shadow-sm ring-1 ring-slate-900/[0.04] xl:h-full xl:min-h-0 dark:border-slate-700/80 dark:bg-slate-900/80 dark:shadow-none dark:ring-white/[0.04]'
      }
      onClick={isExpanded ? (e) => e.stopPropagation() : undefined}
    >
      {/* Header */}
      <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 px-4 py-3.5 dark:border-slate-800/80">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100">
            <Bot className="h-4 w-4" />
            {isReadyWithData && (
              <span
                title={
                  privacyMode
                    ? 'Privacy mode active (% gain & % allocation only)'
                    : 'Live portfolio context active'
                }
                className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-slate-900"
              />
            )}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                Portfolio AI Agent
              </h2>
              {isExpanded && status?.configured && (
                <span className="hidden rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[10px] font-medium text-slate-600 sm:inline-block dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                  {activeModel}
                </span>
              )}
            </div>
            <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
              {subtitleText}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {messages.length > 0 && (
            <button
              type="button"
              onClick={handleResetConversation}
              disabled={loading}
              title="Start a fresh conversation"
              aria-label="Start a fresh conversation"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-[11px] font-medium text-slate-600 transition-colors hover:border-slate-300 hover:text-slate-900 disabled:opacity-50 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-300 dark:hover:border-slate-700 dark:hover:text-white"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              {isExpanded && <span>New chat</span>}
            </button>
          )}

          <button
            type="button"
            onClick={() => setPrivacyMode((prev) => !prev)}
            aria-pressed={privacyMode}
            aria-label={
              privacyMode
                ? 'Disable AI privacy mode (send invested and current amounts)'
                : 'Enable AI privacy mode (hide amounts; send % gain and % allocation only)'
            }
            title={
              privacyMode
                ? 'Privacy mode ON: sending % gain & % allocation only (click to send amounts)'
                : 'Privacy mode OFF: click to hide invested/current amounts and send % gain & % allocation only'
            }
            className={[
              'inline-flex items-center gap-1.5 rounded-lg border text-[11px] font-medium transition-colors',
              isExpanded ? 'px-2 py-1.5' : 'p-1.5',
              privacyMode
                ? 'border-emerald-500/40 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-500/40 dark:bg-emerald-500/15 dark:text-emerald-300 dark:hover:bg-emerald-500/25'
                : 'border-slate-200 bg-slate-50 text-slate-500 hover:border-slate-300 hover:text-slate-900 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400 dark:hover:border-slate-700 dark:hover:text-white',
            ].join(' ')}
          >
            {privacyMode ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
            {isExpanded && <span>{privacyMode ? 'Privacy on' : 'Privacy'}</span>}
          </button>

          <Link
            to="/settings"
            title="Configure LLM token & model"
            aria-label="Configure LLM token and model"
            className="rounded-lg border border-slate-200 bg-slate-50 p-1.5 text-slate-500 transition-colors hover:border-slate-300 hover:text-slate-900 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400 dark:hover:border-slate-700 dark:hover:text-white"
          >
            <Settings className="h-3.5 w-3.5" />
          </Link>

          {isExpanded ? (
            <button
              type="button"
              onClick={() => setExpanded(false)}
              title="Shrink back to side panel (Esc)"
              aria-label="Shrink AI Agent"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-900 px-2.5 py-1.5 text-[11px] font-medium text-white transition-colors hover:bg-slate-800 dark:border-slate-600 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
            >
              <Minimize2 className="h-3.5 w-3.5" />
              <span>Shrink</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setExpanded(true)}
              title="Expand AI Agent to larger view"
              aria-label="Expand AI Agent"
              className="rounded-lg border border-slate-200 bg-slate-50 p-1.5 text-slate-600 transition-colors hover:border-slate-300 hover:bg-slate-100 hover:text-slate-900 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-300 dark:hover:border-slate-700 dark:hover:bg-slate-800 dark:hover:text-white"
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {status && !status.configured && (
        <div className="m-4 mb-0 shrink-0 rounded-xl border border-amber-500/30 bg-amber-50 p-3 text-xs text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
          <p className="font-medium">Gemini API token required</p>
          <p className="mt-1 text-amber-800 dark:text-amber-200/80">
            Add your Gemini API token and model in{' '}
            <Link to="/settings" className="underline hover:text-slate-950 dark:hover:text-white">
              Settings
            </Link>{' '}
            to unlock live portfolio Q&amp;A and interactive charts.
          </p>
        </div>
      )}

      {/* Message & Discovery Body */}
      <div className="pefi-scroll min-h-0 flex-1 overflow-y-auto p-4 sm:p-5">
        <div className={isExpanded ? 'mx-auto w-full max-w-3xl space-y-4' : 'space-y-3'}>
          {messages.length === 0 ? (
            <div className="space-y-4">
              {/* Psychological Value Proposition & Mental Model Framing */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-4 dark:border-slate-800 dark:bg-slate-950/60">
                <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  <Sparkles className="h-3 w-3" />
                  <span>Interactive Portfolio Analyst</span>
                </div>
                <h3 className="mt-1.5 text-sm font-semibold text-slate-900 dark:text-white">
                  {hasPortfolioData
                    ? "Uncover what the holdings table doesn't show"
                    : 'Your personal portfolio analyst'}
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                  {hasPortfolioData
                    ? 'I inspect concentration, hidden drags, and cross-account patterns across your live holdings—and build charts on demand.'
                    : 'Connect a broker (or enable Demo Mode) to analyze live holdings, spot risks, and generate visual charts.'}
                </p>

                <div className="mt-3 flex flex-wrap gap-1.5">
                  {[
                    privacyMode ? 'Privacy mode (% only)' : 'Live holdings context',
                    'Instant charts',
                    'Risk & overlap audit',
                  ].map((capability) => (
                      <span
                        key={capability}
                        className="rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-medium text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300"
                      >
                        {capability}
                      </span>
                    )
                  )}
                </div>
              </div>

              {/* Curiosity-Driven Portfolio Hooks */}
              <div>
                <div className="mb-2 flex items-center justify-between px-0.5">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    {hasPortfolioData ? 'Noticed in your portfolio' : 'Popular starting points'}
                  </span>
                  <span className="text-[11px] text-slate-400 dark:text-slate-500">
                    Click to explore
                  </span>
                </div>

                <div
                  className={
                    isExpanded ? 'grid grid-cols-1 gap-2.5 sm:grid-cols-2' : 'space-y-2'
                  }
                >
                  {insights.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      disabled={!status?.configured || loading}
                      onClick={() => void sendMessage(item.prompt)}
                      className="group flex w-full flex-col rounded-xl border border-slate-200 bg-white p-3 text-left transition-all hover:border-slate-400 hover:shadow-xs disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-800 dark:bg-slate-950/50 dark:hover:border-slate-600 dark:hover:bg-slate-900"
                    >
                      <div className="flex w-full items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                          <InsightIcon kind={item.icon} />
                          <span>{item.badge}</span>
                        </span>
                        <ArrowRight className="h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:text-slate-700 dark:text-slate-500 dark:group-hover:text-slate-200" />
                      </div>
                      <div className="mt-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
                        {item.title}
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                        {item.subtitle}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            messages.map((msg, idx) => (
              <div
                key={idx}
                className={[
                  'min-w-0 rounded-xl px-3.5 py-2.5 leading-relaxed',
                  isExpanded ? 'text-[13px]' : 'text-xs',
                  msg.role === 'user'
                    ? 'ml-8 whitespace-pre-wrap border border-slate-300 bg-slate-100 text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100'
                    : 'mr-2 border border-slate-200 bg-slate-50 text-slate-800 dark:border-slate-800 dark:bg-slate-950/70 dark:text-slate-200',
                ].join(' ')}
              >
                <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider opacity-60">
                  {msg.role === 'user' ? 'You' : 'PeFi AI'}
                </div>
                {msg.role === 'assistant' ? (
                  <ChatMarkdown content={msg.content} />
                ) : (
                  msg.content
                )}
              </div>
            ))
          )}

          {loading && (
            <div className="mr-4 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-950/70 dark:text-slate-400">
              Analyzing portfolio with {activeModel}...
            </div>
          )}

          {error && (
            <div className="rounded-xl border border-rose-500/30 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:bg-rose-500/10 dark:text-rose-300">
              {error}
            </div>
          )}
          <div ref={listEndRef} />
        </div>
      </div>

      {/* Follow-up prompts + Composer */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void sendMessage(input);
        }}
        className="shrink-0 border-t border-slate-200 bg-slate-50/50 p-3 dark:border-slate-800/80 dark:bg-slate-950/30"
      >
        <div className={isExpanded ? 'mx-auto w-full max-w-3xl space-y-2' : 'space-y-2'}>
          {messages.length > 0 && !loading && status?.configured && (
            <div className="flex flex-wrap items-center gap-1.5">
              {FOLLOW_UP_PROMPTS.map((followUp) => (
                <button
                  key={followUp.label}
                  type="button"
                  onClick={() => void sendMessage(followUp.prompt)}
                  className="rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-600 transition-colors hover:border-slate-400 hover:text-slate-900 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-slate-600 dark:hover:text-white"
                >
                  {followUp.label}
                </button>
              ))}
            </div>
          )}

          <div className="flex items-end gap-2">
            <textarea
              ref={textareaRef}
              rows={isExpanded ? 2 : 2}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder={
                hasPortfolioData
                  ? 'Ask about concentration, underperformers, tax/rebalancing, or request a chart...'
                  : 'Ask a question about your holdings, returns, risk...'
              }
              className={[
                'flex-1 resize-none rounded-xl border border-slate-200 bg-white px-3 py-2 text-slate-900 placeholder-slate-400 focus:border-slate-400 focus:outline-none dark:border-slate-800 dark:bg-slate-950/90 dark:text-slate-100 dark:placeholder-slate-500 dark:focus:border-slate-600',
                isExpanded ? 'text-[13px]' : 'text-xs',
              ].join(' ')}
            />
            <button
              type="submit"
              disabled={!input.trim() || loading}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-900 text-white transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
              title="Send message"
              aria-label="Send message"
            >
              <Send className="h-4 w-4" />
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
            <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
              <span>Model</span>
              <select
                value={activeModel}
                onChange={(e) => handleModelChange(e.target.value)}
                disabled={loading}
                aria-label="Select Gemini model"
                title="Switch Gemini model"
                className="rounded-lg border border-slate-200 bg-white px-2 py-1 font-mono text-[11px] font-medium text-slate-700 transition-colors hover:border-slate-300 focus:border-slate-400 focus:outline-none disabled:opacity-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-slate-700 dark:focus:border-slate-600"
              >
                {modelOptions.map((modelId) => (
                  <option key={modelId} value={modelId}>
                    {modelId}
                  </option>
                ))}
              </select>
            </label>

            <span className="text-[10px] text-slate-400 dark:text-slate-500">
              {privacyMode ? 'Privacy on • % only' : 'Enter to send'}
            </span>
          </div>
        </div>
      </form>
    </aside>
  );

  if (isExpanded && typeof document !== 'undefined') {
    return createPortal(
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Portfolio AI Agent expanded view"
        onClick={() => setExpanded(false)}
        className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-3 backdrop-blur-xs sm:p-6"
      >
        {paneContent}
      </div>,
      document.body
    );
  }

  return paneContent;
}
