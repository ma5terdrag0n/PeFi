import { useEffect, useRef, useState } from 'react';
import { Bot, Send, Settings, Sparkles } from 'lucide-react';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import type { ChatMessage } from '../types';
import { ChatMarkdown } from './ChatMarkdown';

const STARTER_PROMPTS = [
  'Summarize my portfolio performance and top gainers.',
  'Show my equity vs mutual fund allocation with a chart.',
  'Which holdings have negative returns right now?',
  'Check for concentration risk across my stocks.',
];

interface PortfolioChatPaneProps {
  hasPortfolioData: boolean;
  selectedTags?: string[];
}

export function PortfolioChatPane({ hasPortfolioData, selectedTags }: PortfolioChatPaneProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<{
    configured: boolean;
    provider: string;
    model: string;
  } | null>(null);

  const listEndRef = useRef<HTMLDivElement | null>(null);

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
  }, [messages, loading]);

  async function sendMessage(text: string) {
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
      });
      setMessages((prev) => [...prev, { role: 'assistant', content: response.reply }]);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void sendMessage(input);
    }
  }

  return (
    <aside className="flex h-[540px] flex-col rounded-2xl border border-slate-200 bg-white shadow-xs xl:h-full xl:min-h-0 dark:border-slate-800/80 dark:bg-slate-900/60 dark:shadow-none">
      <div className="flex shrink-0 items-center justify-between border-b border-slate-200 px-4 py-3.5 dark:border-slate-800/80">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-500/10 text-indigo-600 ring-1 ring-indigo-500/25 dark:bg-indigo-500/15 dark:text-indigo-400 dark:ring-indigo-500/30">
            <Bot className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Portfolio AI Agent
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {status?.configured
                ? `${status.provider.toUpperCase()} • ${status.model}`
                : 'LLM not configured yet'}
            </p>
          </div>
        </div>
        <Link
          to="/settings"
          title="Configure LLM token & model"
          className="rounded-lg border border-slate-200 bg-slate-50 p-1.5 text-slate-500 transition-colors hover:border-slate-300 hover:text-slate-900 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400 dark:hover:border-slate-700 dark:hover:text-white"
        >
          <Settings className="h-3.5 w-3.5" />
        </Link>
      </div>

      {status && !status.configured && (
        <div className="m-4 shrink-0 rounded-xl border border-amber-500/30 bg-amber-50 p-3 text-xs text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
          <p className="font-medium">Gemini API token required</p>
          <p className="mt-1 text-amber-800 dark:text-amber-200/80">
            Add your Gemini API token and model in{' '}
            <Link to="/settings" className="underline hover:text-slate-950 dark:hover:text-white">
              Settings
            </Link>{' '}
            to ask questions about your portfolio. All LLM calls run strictly on the Node backend.
          </p>
        </div>
      )}

      <div className="pefi-scroll min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
        {messages.length === 0 ? (
          <div className="space-y-3">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-700 dark:border-slate-800 dark:bg-slate-950/50 dark:text-slate-300">
              <div className="flex items-center gap-1.5 font-medium text-indigo-600 dark:text-indigo-300">
                <Sparkles className="h-3.5 w-3.5" />
                <span>Ask about your aggregated portfolio</span>
              </div>
              <p className="mt-1 leading-relaxed text-slate-500 dark:text-slate-400">
                {hasPortfolioData
                  ? 'I have your live aggregated Zerodha & Upstox holdings in context. Try one of these questions:'
                  : 'Connect a broker (or enable Demo Mode) first, or ask general portfolio questions.'}
              </p>
            </div>

            <div className="space-y-1.5">
              {STARTER_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  disabled={!status?.configured || loading}
                  onClick={() => void sendMessage(prompt)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/80 px-3 py-2 text-left text-xs text-slate-700 transition-colors hover:border-indigo-400 hover:bg-indigo-50/60 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-800/80 dark:bg-slate-950/40 dark:text-slate-300 dark:hover:border-indigo-500/40 dark:hover:bg-slate-800/60"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((msg, idx) => (
            <div
              key={idx}
              className={[
                'min-w-0 rounded-xl px-3.5 py-2.5 text-xs leading-relaxed',
                msg.role === 'user'
                  ? 'ml-6 whitespace-pre-wrap border border-emerald-500/25 bg-emerald-50 text-emerald-950 dark:bg-emerald-500/15 dark:text-emerald-100'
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
            Analyzing portfolio with {status?.model ?? 'Gemini'}...
          </div>
        )}

        {error && (
          <div className="rounded-xl border border-rose-500/30 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:bg-rose-500/10 dark:text-rose-300">
            {error}
          </div>
        )}
        <div ref={listEndRef} />
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void sendMessage(input);
        }}
        className="shrink-0 border-t border-slate-200 p-3 dark:border-slate-800/80"
      >
        <div className="flex items-end gap-2">
          <textarea
            rows={2}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Ask a question about your holdings, returns, risk..."
            className="flex-1 resize-none rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 placeholder-slate-400 focus:border-indigo-500/50 focus:outline-none dark:border-slate-800 dark:bg-slate-950/80 dark:text-slate-100 dark:placeholder-slate-500"
          />
          <button
            type="submit"
            disabled={!input.trim() || loading}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-white transition-colors hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-40 dark:bg-indigo-500 dark:hover:bg-indigo-400"
            title="Send message"
          >
            <Send className="h-4 w-4" />
          </button>
        </div>
      </form>
    </aside>
  );
}
