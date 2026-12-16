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
  History,
  MessageSquare,
  Plus,
  Send,
  Settings,
  ShieldAlert,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import type {
  AggregatedHolding,
  ChatMessage,
  ChatSession,
  LlmProviderId,
  PortfolioSummary,
} from '../types';
import {
  buildPortfolioInsights,
  FOLLOW_UP_PROMPTS,
  type InsightIconKind,
} from '../utils/chatInsights';
import { formatTimestamp } from '../utils/format';
import {
  isChatActivityStale,
  loadCachedChatState,
  resolveInitialChatSession,
  saveCachedChatState,
} from '../utils/chatSessionState';
import {
  trackAiAgentInteraction,
  trackAiAgentInteractionResult,
  trackAiAgentModelChanged,
  type AiInteractionSource,
} from '../utils/analytics';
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
  source?: AiInteractionSource;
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

function formatMessageTime(iso?: string): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

function mergeAndSortSessions(a: ChatSession[], b: ChatSession[]): ChatSession[] {
  const byId = new Map<string, ChatSession>();
  for (const s of [...a, ...b]) {
    const prev = byId.get(s.id);
    if (!prev || (Date.parse(s.updatedAt) || 0) >= (Date.parse(prev.updatedAt) || 0)) {
      byId.set(s.id, s);
    }
  }
  return Array.from(byId.values()).sort(
    (x, y) => (Date.parse(y.updatedAt) || 0) - (Date.parse(x.updatedAt) || 0)
  );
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
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [sessionsError, setSessionsError] = useState<string | null>(null);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [deletingSessionId, setDeletingSessionId] = useState<string | null>(null);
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
  const hasInteractedRef = useRef(false);
  const lastActivityAtRef = useRef<number | null>(null);
  const canAutoResetRef = useRef(false);

  const isExpanded = expandedProp ?? internalExpanded;
  canAutoResetRef.current =
    !loading && !input.trim() && (activeSessionId !== null || messages.length > 0);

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

    api
      .getChatSessions()
      .then(({ sessions: loaded }) => {
        setSessionsError(null);
        setSessions((prev) => mergeAndSortSessions(prev, loaded));
        if (!hasInteractedRef.current) {
          const cachedState = loadCachedChatState();
          const initialSession = resolveInitialChatSession(loaded, cachedState);
          if (initialSession) {
            const activityAt =
              cachedState?.mode === 'session' && cachedState.sessionId === initialSession.id
                ? cachedState.updatedAt
                : Date.parse(initialSession.updatedAt);
            const resolvedActivityAt = Number.isFinite(activityAt) ? activityAt : Date.now();
            lastActivityAtRef.current = resolvedActivityAt;
            setActiveSessionId(initialSession.id);
            setMessages(initialSession.messages);
            if (!cachedState) {
              saveCachedChatState({
                mode: 'session',
                sessionId: initialSession.id,
                updatedAt: resolvedActivityAt,
              });
            }
          } else if (cachedState?.mode !== 'new') {
            lastActivityAtRef.current = null;
            saveCachedChatState({
              mode: 'new',
              sessionId: null,
              updatedAt: Date.now(),
            });
          }
        }
      })
      .catch((err) => {
        setSessionsError((err as Error).message || 'Unable to load saved chats.');
      });
  }, []);

  useEffect(() => {
    if (isExpanded && !historyOpen) {
      listEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, loading, isExpanded, historyOpen]);

  // Allow Escape key to close the expanded AI Agent modal
  useEffect(() => {
    if (!isExpanded) return;

    if (!historyOpen) {
      textareaRef.current?.focus();
    }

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
    trackAiAgentModelChanged({
      provider: status?.provider ?? 'gemini',
      model: nextModel,
    });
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
    async (text: string, source: AiInteractionSource = 'manual_input') => {
      const trimmed = text.trim();
      if (!trimmed || loading) return;

      hasInteractedRef.current = true;
      setHistoryOpen(false);
      setError(null);

      trackAiAgentInteraction({
        source,
        model: activeModel,
        privacyMode,
        isNewSession: !activeSessionId,
        selectedTagsCount: selectedTags?.length ?? 0,
      });

      const priorMessages = messages;
      const userMessage: ChatMessage = {
        role: 'user',
        content: trimmed,
        createdAt: new Date().toISOString(),
      };
      setMessages([...priorMessages, userMessage]);
      setInput('');
      setLoading(true);

      try {
        const response = await api.sendChatMessage({
          sessionId: activeSessionId ?? undefined,
          message: trimmed,
          history: priorMessages.slice(-30),
          selectedTags,
          privacyMode,
          model: activeModel,
        });
        trackAiAgentInteractionResult({
          source,
          model: response.model || activeModel,
          status: 'success',
        });
        if (response.session) {
          const savedSession = response.session;
          const now = Date.now();
          lastActivityAtRef.current = now;
          setActiveSessionId(savedSession.id);
          setMessages(savedSession.messages);
          setSessions((prev) => mergeAndSortSessions([savedSession], prev));
          saveCachedChatState({
            mode: 'session',
            sessionId: savedSession.id,
            updatedAt: now,
          });
        } else {
          const now = Date.now();
          const resolvedId = response.sessionId ?? activeSessionId;
          lastActivityAtRef.current = now;
          if (response.sessionId) {
            setActiveSessionId(response.sessionId);
          }
          if (resolvedId) {
            saveCachedChatState({
              mode: 'session',
              sessionId: resolvedId,
              updatedAt: now,
            });
          }
          setMessages((prev) => [
            ...prev,
            { role: 'assistant', content: response.reply, createdAt: new Date().toISOString() },
          ]);
        }
      } catch (err) {
        trackAiAgentInteractionResult({
          source,
          model: activeModel,
          status: 'error',
        });
        setError((err as Error).message);
      } finally {
        setLoading(false);
      }
    },
    [activeModel, activeSessionId, loading, messages, privacyMode, selectedTags]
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
      void sendMessage(queuedPrompt.text, queuedPrompt.source ?? 'insight_card');
    } else {
      setInput(queuedPrompt.text);
    }

    onQueuedPromptHandled?.(queuedPrompt.id);
  }, [queuedPrompt, status, sendMessage, setExpanded, onQueuedPromptHandled]);

  const resetToNewChat = useCallback((focusInput: boolean) => {
    hasInteractedRef.current = true;
    lastActivityAtRef.current = null;
    setActiveSessionId(null);
    setMessages([]);
    setError(null);
    setHistoryOpen(false);
    saveCachedChatState({
      mode: 'new',
      sessionId: null,
      updatedAt: Date.now(),
    });
    if (focusInput) {
      textareaRef.current?.focus();
    }
  }, []);

  // Automatically start a fresh chat if the open session has been inactive for 24+ hours
  useEffect(() => {
    function resetIfStale() {
      if (!canAutoResetRef.current) return;
      const activityAt = lastActivityAtRef.current ?? loadCachedChatState()?.updatedAt ?? null;
      if (activityAt !== null && isChatActivityStale(activityAt)) {
        resetToNewChat(false);
      }
    }

    if (isExpanded) {
      resetIfStale();
    }

    function handleVisibilityChange() {
      if (document.visibilityState === 'visible') {
        resetIfStale();
      }
    }

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [isExpanded, resetToNewChat]);

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void sendMessage(input, 'manual_input');
    }
  }

  function handleResetConversation() {
    if (loading) return;
    resetToNewChat(true);
  }

  function handleSelectSession(session: ChatSession) {
    if (loading) return;
    const now = Date.now();
    hasInteractedRef.current = true;
    lastActivityAtRef.current = now;
    setActiveSessionId(session.id);
    setMessages(session.messages);
    setError(null);
    setHistoryOpen(false);
    saveCachedChatState({
      mode: 'session',
      sessionId: session.id,
      updatedAt: now,
    });
  }

  async function handleDeleteSession(sessionId: string) {
    if (loading || deletingSessionId) return;
    setDeletingSessionId(sessionId);
    setError(null);
    try {
      const { sessions: nextSessions } = await api.deleteChatSession(sessionId);
      setSessions(nextSessions);
      if (activeSessionId === sessionId) {
        lastActivityAtRef.current = null;
        setActiveSessionId(null);
        setMessages([]);
        saveCachedChatState({
          mode: 'new',
          sessionId: null,
          updatedAt: Date.now(),
        });
        if (nextSessions.length === 0) {
          setHistoryOpen(false);
        }
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setDeletingSessionId(null);
    }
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
          ? 'flex h-[75dvh] max-h-full w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-300 bg-white shadow-2xl ring-1 ring-slate-900/5 sm:h-[85dvh] lg:h-[90dvh] dark:border-slate-700 dark:bg-slate-900 dark:ring-white/10'
          : 'pefi-card flex h-[560px] flex-col xl:h-full xl:min-h-0'
      }
      onClick={isExpanded ? (e) => e.stopPropagation() : undefined}
    >
      {/* Header */}
      <div className="pefi-card-header flex shrink-0 flex-col gap-2.5 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-300 bg-white text-slate-800 shadow-2xs dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100">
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

        <div className="flex flex-wrap items-center gap-1.5 sm:shrink-0">
          <button
            type="button"
            onClick={() => setHistoryOpen((prev) => !prev)}
            disabled={loading}
            aria-pressed={historyOpen}
            title={
              historyOpen
                ? 'Back to active chat'
                : sessions.length > 0
                  ? `View previous chats (${sessions.length})`
                  : 'View previous chats'
            }
            aria-label={historyOpen ? 'Back to active chat' : 'View previous chats'}
            className={[
              'inline-flex items-center gap-1.5 rounded-lg border px-2 py-1.5 text-[11px] font-medium transition-colors disabled:opacity-50',
              historyOpen
                ? 'border-slate-900 bg-slate-900 text-white dark:border-slate-100 dark:bg-slate-100 dark:text-slate-900'
                : 'border-slate-300 bg-white text-slate-700 hover:border-slate-400 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-slate-600 dark:hover:text-white',
            ].join(' ')}
          >
            <History className="h-3.5 w-3.5" />
            {isExpanded && (
              <span>{sessions.length > 0 ? `History (${sessions.length})` : 'History'}</span>
            )}
            {!isExpanded && sessions.length > 0 && (
              <span className="text-[10px] tabular-nums">{sessions.length}</span>
            )}
          </button>

          {(messages.length > 0 || historyOpen) && (
            <button
              type="button"
              onClick={handleResetConversation}
              disabled={loading}
              title="Start a new chat (previous chat stays saved)"
              aria-label="Start a new chat"
              className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white p-1.5 text-slate-600 transition-colors hover:border-slate-400 hover:text-slate-900 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-slate-600 dark:hover:text-white"
            >
              <Plus className="h-3.5 w-3.5" />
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
                : 'border-slate-300 bg-white text-slate-600 hover:border-slate-400 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-slate-600 dark:hover:text-white',
            ].join(' ')}
          >
            {privacyMode ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
            {isExpanded && <span>{privacyMode ? 'Privacy on' : 'Privacy'}</span>}
          </button>

          <Link
            to="/settings"
            title="Configure LLM token & model"
            aria-label="Configure LLM token and model"
            className="rounded-lg border border-slate-300 bg-white p-1.5 text-slate-600 transition-colors hover:border-slate-400 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-slate-600 dark:hover:text-white"
          >
            <Settings className="h-3.5 w-3.5" />
          </Link>

          <button
            type="button"
            onClick={() => setExpanded(false)}
            title="Close AI Agent (Esc)"
            aria-label="Close AI Agent"
            className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white p-1.5 text-slate-600 transition-colors hover:border-slate-400 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-slate-600 dark:hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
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
          {historyOpen ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                    Saved Chats ({sessions.length})
                  </h3>
                  <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                    Select a previous conversation to view or continue it.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleResetConversation}
                  title="Start a new chat"
                  aria-label="Start a new chat"
                  className="inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white p-1.5 text-slate-700 transition-colors hover:border-slate-300 hover:text-slate-950 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-slate-600"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </div>

              {sessionsError && (
                <div className="rounded-xl border border-amber-500/30 bg-amber-50 p-3 text-xs text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
                  Unable to fetch saved chats from the server ({sessionsError}). Make sure the backend server was restarted after the update.
                </div>
              )}

              {sessions.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 p-4 text-center dark:border-slate-800 dark:bg-slate-950/40">
                  <p className="text-xs font-medium text-slate-700 dark:text-slate-200">
                    No saved chats yet
                  </p>
                  <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                    Your conversations with PeFi AI are automatically stored here once you send a message.
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  {sessions.map((session) => {
                    const isActive = session.id === activeSessionId;
                    return (
                      <div
                        key={session.id}
                        className={[
                          'group flex items-start justify-between gap-2 rounded-xl border p-3 transition-colors',
                          isActive
                            ? 'border-slate-900 bg-slate-100 dark:border-slate-500 dark:bg-slate-800'
                            : 'border-slate-300/85 bg-white hover:border-slate-400 dark:border-slate-700/80 dark:bg-slate-950/60 dark:hover:border-slate-600',
                        ].join(' ')}
                      >
                        <button
                          type="button"
                          onClick={() => handleSelectSession(session)}
                          className="min-w-0 flex-1 text-left"
                        >
                          <div className="flex items-center gap-1.5">
                            <MessageSquare className="h-3.5 w-3.5 shrink-0 text-slate-400 dark:text-slate-500" />
                            <span className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                              {session.title}
                            </span>
                            {isActive && (
                              <span className="shrink-0 rounded bg-slate-900 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-white dark:bg-slate-100 dark:text-slate-900">
                                Open
                              </span>
                            )}
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                            <span>
                              {session.messages.length}{' '}
                              {session.messages.length === 1 ? 'msg' : 'msgs'}
                            </span>
                            <span>•</span>
                            <span>{formatTimestamp(session.updatedAt)}</span>
                            {session.model && (
                              <>
                                <span>•</span>
                                <span className="font-mono text-[10px]">{session.model}</span>
                              </>
                            )}
                          </div>
                        </button>

                        <button
                          type="button"
                          disabled={deletingSessionId === session.id}
                          onClick={() => void handleDeleteSession(session.id)}
                          title="Delete saved chat"
                          aria-label={`Delete chat ${session.title}`}
                          className="shrink-0 rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600 disabled:opacity-40 dark:text-slate-500 dark:hover:bg-rose-500/10 dark:hover:text-rose-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : messages.length === 0 ? (
            <div className="space-y-4">
              {/* Psychological Value Proposition & Mental Model Framing */}
              <div className="pefi-inset p-4">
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
                        className="rounded-md border border-slate-300/80 bg-white px-2 py-0.5 text-[10px] font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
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
                      onClick={() => void sendMessage(item.prompt, 'starter_prompt')}
                      className="group flex w-full flex-col rounded-xl border border-slate-300/85 bg-white p-3 text-left shadow-2xs transition-all hover:border-slate-400 hover:bg-slate-50/60 hover:shadow-xs disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700/80 dark:bg-slate-950/65 dark:hover:border-slate-500 dark:hover:bg-slate-800/75"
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
            messages.map((msg, idx) => {
              const timeLabel = formatMessageTime(msg.createdAt);
              return (
                <div
                  key={idx}
                  className={[
                    'min-w-0 rounded-xl px-3.5 py-2.5 leading-relaxed',
                    isExpanded ? 'text-[13px]' : 'text-xs',
                    msg.role === 'user'
                      ? 'ml-8 whitespace-pre-wrap border border-slate-300 bg-slate-100 text-slate-900 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100'
                      : 'mr-2 border border-slate-300/85 bg-slate-50 text-slate-800 dark:border-slate-700/80 dark:bg-slate-950/75 dark:text-slate-200',
                  ].join(' ')}
                >
                  <div className="mb-1 flex items-center justify-between gap-2 text-[10px] font-semibold uppercase tracking-wider opacity-60">
                    <span>{msg.role === 'user' ? 'You' : 'PeFi AI'}</span>
                    {timeLabel && <span className="font-normal normal-case">{timeLabel}</span>}
                  </div>
                  {msg.role === 'assistant' ? (
                    <ChatMarkdown content={msg.content} />
                  ) : (
                    msg.content
                  )}
                </div>
              );
            })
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
          void sendMessage(input, 'manual_input');
        }}
        className="shrink-0 border-t border-slate-200 bg-slate-50/90 p-3 dark:border-slate-700/80 dark:bg-slate-800/45"
      >
        <div className={isExpanded ? 'mx-auto w-full max-w-3xl space-y-2' : 'space-y-2'}>
          {!historyOpen && messages.length > 0 && !loading && status?.configured && (
            <div className="flex flex-wrap items-center gap-1.5">
              {FOLLOW_UP_PROMPTS.map((followUp) => (
                <button
                  key={followUp.label}
                  type="button"
                  onClick={() => void sendMessage(followUp.prompt, 'follow_up')}
                  className="rounded-full border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 transition-colors hover:border-slate-400 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-slate-500 dark:hover:text-white"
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
                'pefi-input flex-1 resize-none px-3 py-2',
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
            <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-400">
              <span>Model</span>
              <select
                value={activeModel}
                onChange={(e) => handleModelChange(e.target.value)}
                disabled={loading}
                aria-label="Select Gemini model"
                title="Switch Gemini model"
                className="pefi-input rounded-lg px-2 py-1 font-mono text-[11px] font-medium disabled:opacity-50"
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

  if (!isExpanded || typeof document === 'undefined') {
    return null;
  }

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
