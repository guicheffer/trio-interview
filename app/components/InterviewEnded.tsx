'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { TrioLogo } from './TrioLogo';

export interface InterviewSummary {
  status: 'none' | 'running' | 'ready' | 'failed';
  text: string | null;
  updatedAt: string | null;
  error: string | null;
}

const EMPTY: InterviewSummary = { status: 'none', text: null, updatedAt: null, error: null };
const POLL_MS = 3000;

/** The summary of the interview, as the server has it: asks for it, starts writing it, and follows it while it is being written */
export function useInterviewSummary(enabled: boolean) {
  const [summary, setSummary] = useState<InterviewSummary>(EMPTY);
  const load = useCallback(() => {
    fetch('/api/interviewer/summary', { cache: 'no-store' }).then(r => (r.ok ? r.json() : EMPTY)).then(setSummary).catch(() => {});
  }, []);
  useEffect(() => { if (enabled) load(); }, [enabled, load]);
  useEffect(() => {
    if (!enabled || summary.status !== 'running') return;
    const timer = setInterval(load, POLL_MS);
    return () => clearInterval(timer);
  }, [enabled, summary.status, load]);
  const write = useCallback(() => {
    setSummary(s => ({ ...s, status: 'running', error: null }));
    fetch('/api/interviewer/summary', { method: 'POST' })
      .then(async r => {
        if (r.ok || r.status === 202) setSummary(await r.json());
        else {
          const body = await r.json().catch(() => ({}));
          setSummary(s => ({ ...s, status: 'failed', error: body.error ?? 'The summary could not be started' }));
        }
      })
      .catch(() => setSummary(s => ({ ...s, status: 'failed', error: 'The server did not answer' })));
  }, []);
  return { summary, write };
}

const timeOf = (iso: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
};

interface InterviewEndedProps {
  /** What the person sees: the closing page of the candidate, or the summary page of the interviewer */
  role: 'candidate' | 'interviewer';
  candidateName: string | null;
  exerciseTitle?: string;
  endedAt: string | null;
  /** Interviewer: takes the end back, the candidate goes on where they were */
  onResume?: () => void;
  /** Interviewer: back to the work, the header keeps a way to open this again */
  onClose?: () => void;
}

export function InterviewEnded({ role, candidateName, exerciseTitle, endedAt, onResume, onClose }: InterviewEndedProps) {
  if (role === 'candidate') {
    return (
      <div role="status" data-testid="interview-ended-candidate" className="fixed inset-0 z-[300] flex items-center justify-center bg-gray-50 p-6 dark:bg-gray-950">
        <div className="w-full max-w-md rounded-2xl border border-gray-200 bg-white p-8 text-center shadow-xl dark:border-gray-700 dark:bg-gray-900">
          <div className="mb-6 flex justify-center"><TrioLogo size={40} /></div>
          <h1 className="text-xl font-semibold text-gray-900 dark:text-gray-100">The interview has ended</h1>
          <p className="mt-3 text-sm leading-relaxed text-gray-600 dark:text-gray-300">
            {candidateName ? `Thank you, ${candidateName}. ` : 'Thank you. '}
            Your interviewer closed the session and your work is saved. You can close this tab.
          </p>
          {endedAt && <p className="mt-4 text-xs text-gray-400 dark:text-gray-500">Ended {timeOf(endedAt)}</p>}
        </div>
      </div>
    );
  }
  return <InterviewerSummary candidateName={candidateName} exerciseTitle={exerciseTitle} endedAt={endedAt} onResume={onResume} onClose={onClose} />;
}

function InterviewerSummary({ candidateName, exerciseTitle, endedAt, onResume, onClose }: Omit<InterviewEndedProps, 'role'>) {
  const { summary, write } = useInterviewSummary(true);
  const closeRef = useRef<HTMLButtonElement>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose?.(); } };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  const running = summary.status === 'running';
  const copy = () => {
    if (!summary.text) return;
    navigator.clipboard?.writeText(summary.text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1800); }).catch(() => {});
  };

  return (
    <div className="fixed inset-0 z-[160] flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose?.(); }}>
      <div role="dialog" aria-modal="true" aria-labelledby="ended-title" data-testid="interview-ended-panel"
        className="flex max-h-[90vh] w-full max-w-2xl flex-col rounded-2xl border border-gray-200 bg-white shadow-2xl dark:border-gray-700 dark:bg-gray-800">
        <div className="border-b border-gray-200 px-6 py-4 dark:border-gray-700">
          <h2 id="ended-title" className="text-base font-semibold text-gray-900 dark:text-gray-100">Interview ended</h2>
          <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
            {[candidateName, exerciseTitle, endedAt ? timeOf(endedAt) : ''].filter(Boolean).join(' · ')}
          </p>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
          <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-100">Interview summary</h3>

          {summary.status === 'none' && (
            <p className="mt-2 text-sm leading-relaxed text-gray-600 dark:text-gray-300">
              Claude Code reads what the interview logged (every chat with the assistant, the terminal output and the final code) and writes the story of it, end to end.
              Nothing records what was said out loud, so the summary is built from the logs.
            </p>
          )}
          {running && (
            <p role="status" className="mt-2 flex items-center gap-2 text-sm text-gray-600 dark:text-gray-300">
              <span className="inline-block h-3 w-3 animate-spin rounded-full border-2 border-gray-300 border-t-accent-600" aria-hidden />
              Writing the summary. This takes a minute or two.
            </p>
          )}
          {summary.status === 'failed' && (
            <p role="alert" className="mt-2 text-sm text-red-600 dark:text-red-400">The summary could not be written: {summary.error}</p>
          )}
          {summary.text && (
            <div data-testid="interview-summary-text" className="prose prose-sm mt-3 max-w-none rounded-lg border border-gray-200 bg-gray-50 p-4 dark:prose-invert dark:border-gray-700 dark:bg-gray-900/50">
              <ReactMarkdown remarkPlugins={[remarkGfm]}>{summary.text}</ReactMarkdown>
            </div>
          )}

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button onClick={write} disabled={running} data-testid="write-summary"
              className="rounded-lg bg-accent-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-accent-700 disabled:cursor-not-allowed disabled:opacity-60">
              {summary.text ? 'Write it again' : 'Write the summary'}
            </button>
            {summary.text && (
              <button onClick={copy}
                className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-100 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-700">
                {copied ? 'Copied' : 'Copy'}
              </button>
            )}
          </div>

          <p className="mt-4 text-xs leading-relaxed text-gray-500 dark:text-gray-400">
            To use another tool: run <code className="rounded bg-gray-100 px-1 dark:bg-gray-700">make export</code> and ask your agent (Claude Code, OpenCode, Pi) to run the <code className="rounded bg-gray-100 px-1 dark:bg-gray-700">summarize-interview</code> skill on it.
          </p>
        </div>

        <div className="flex justify-between gap-2 border-t border-gray-200 px-6 py-4 dark:border-gray-700">
          <button onClick={onResume}
            className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-100 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-700">
            Resume interview
          </button>
          <button ref={closeRef} onClick={onClose}
            className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-100 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-700">
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
