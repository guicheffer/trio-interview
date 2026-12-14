import { execFile, spawn } from 'child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join, resolve } from 'path';
import { BIN } from './binaries.js';
import { sanitizeEnvironment } from './sanitize-env.js';

/**
 * The summary of an interview, written after it was ended. The page builds the same export `make export` makes, in a folder
 * of its own, and Claude Code (the program the chat already runs on, so it is always there) reads it with read-only tools
 * and writes the summary. What it is told to do is the `summarize-interview` skill, so an agent run by hand does the same.
 */
export type SummaryStatus = 'none' | 'running' | 'ready' | 'failed';

export interface SummaryState {
  status: SummaryStatus;
  /** The last summary written, also shown while a new one is being written */
  text: string | null;
  updatedAt: string | null;
  error: string | null;
}

export interface SummaryDeps {
  /** Writes the export of the interview into `dir` */
  exportTo(candidate: string, exercise: string, dir: string): Promise<void>;
  /** Runs the assistant on `prompt` with `dir` as its folder (and `template` readable, when there is one) and returns what it answered */
  run(prompt: string, dir: string, template?: string): Promise<string>;
}

const SKILL = '.claude/skills/summarize-interview/SKILL.md';
const FALLBACK = 'Summarize the interview: overview, timeline of what was asked and what the assistant generated, what was built, how the assistant was used, points for the debrief, and what the logs cannot show.';

const running = new Map<string, Promise<void>>();
const failed = new Map<string, string>();

const solutions = () => resolve(process.cwd(), '.solutions');
export const summaryFile = (candidate: string, exercise: string) => join(solutions(), candidate, `summary-${exercise}.md`);
const keyOf = (candidate: string, exercise: string) => `${solutions()}|${candidate}|${exercise}`;

/** The instructions of the skill, without its front matter */
export function skillBody(root: string = process.cwd()): string {
  try {
    return readFileSync(resolve(root, SKILL), 'utf-8').replace(/^---[\s\S]*?\n---\s*/, '').trim() || FALLBACK;
  } catch {
    return FALLBACK;
  }
}

export function buildSummaryPrompt(candidate: string, exercise: string, body: string = skillBody(), template?: string): string {
  return [
    `Your current folder is the export of one finished live coding interview: candidate "${candidate}", exercise "${exercise}".`,
    ...(template ? [`What the candidate started from (the exercise template) is at ${template}. You may read it to see exactly what they changed.`] : []),
    'Read it with your file tools and write the interview summary for the interviewer, following these instructions.',
    '',
    body,
    '',
    'Print the summary as your final answer, as Markdown, and nothing else. Do not create or edit any file.',
  ].join('\n');
}

export function readSummary(candidate: string, exercise: string): SummaryState {
  const file = summaryFile(candidate, exercise);
  let text: string | null = null;
  let updatedAt: string | null = null;
  if (existsSync(file)) {
    try {
      text = readFileSync(file, 'utf-8');
      updatedAt = new Date(statSync(file).mtimeMs).toISOString();
    } catch { /* unreadable: treated as none */ }
  }
  const key = keyOf(candidate, exercise);
  if (running.has(key)) return { status: 'running', text, updatedAt, error: null };
  if (failed.has(key)) return { status: 'failed', text, updatedAt, error: failed.get(key)! };
  return { status: text ? 'ready' : 'none', text, updatedAt, error: null };
}

/** Starts writing the summary. False when one is already being written for this interview. */
export function startSummary(candidate: string, exercise: string, deps: SummaryDeps = defaultDeps, template?: string): boolean {
  const key = keyOf(candidate, exercise);
  if (running.has(key)) return false;
  failed.delete(key);
  const job = (async () => {
    const dir = mkdtempSync(join(tmpdir(), 'trio-summary-'));
    try {
      await deps.exportTo(candidate, exercise, dir);
      const answer = (await deps.run(buildSummaryPrompt(candidate, exercise, skillBody(), template), dir, template)).trim();
      if (!answer) throw new Error('The assistant answered with nothing');
      writeFileSync(summaryFile(candidate, exercise), `${answer}\n`, 'utf-8');
    } catch (err) {
      failed.set(key, (err as Error).message || 'The summary could not be written');
    } finally {
      rmSync(dir, { recursive: true, force: true });
      running.delete(key);
    }
  })();
  running.set(key, job);
  return true;
}

/** Waits for the summary being written, for tests */
export function summaryJob(candidate: string, exercise: string): Promise<void> {
  return running.get(keyOf(candidate, exercise)) ?? Promise.resolve();
}

const EXPORT_TIMEOUT_MS = 60_000;
const RUN_TIMEOUT_MS = 5 * 60_000;

const defaultDeps: SummaryDeps = {
  exportTo(candidate, exercise, dir) {
    return new Promise((resolveRun, reject) => {
      execFile(process.execPath, ['--import', 'tsx', 'scripts/export-candidate.ts', candidate, exercise], {
        cwd: process.cwd(),
        env: { ...process.env, TRIO_EXPORT_DIR: dir },
        timeout: EXPORT_TIMEOUT_MS,
      }, (err, _out, stderr) => {
        if (err) reject(new Error(`The export of the interview failed: ${(stderr || err.message).trim().split('\n').pop()}`));
        else resolveRun();
      });
    });
  },

  run(prompt, dir, template) {
    return new Promise((resolveRun, reject) => {
      // Same limits as the chat (no MCP servers, no browser), and read-only tools: it reads the export and writes nothing
      const child = spawn(BIN.claude, [
        '--print', '--output-format=text', '--strict-mcp-config', '--no-chrome', '--disable-slash-commands',
        ...(template ? ['--add-dir', template] : []),
        '--allowedTools', 'Read,Grep,Glob',
      ], { cwd: dir, env: sanitizeEnvironment(dir) as NodeJS.ProcessEnv, stdio: ['pipe', 'pipe', 'pipe'] });
      let out = '';
      let err = '';
      const timer = setTimeout(() => { child.kill('SIGTERM'); reject(new Error('Writing the summary took too long')); }, RUN_TIMEOUT_MS);
      child.stdout.on('data', d => { out += d; });
      child.stderr.on('data', d => { err += d; });
      child.on('error', e => { clearTimeout(timer); reject(new Error(`Claude Code could not start: ${e.message}`)); });
      child.on('close', code => {
        clearTimeout(timer);
        if (code === 0) resolveRun(out);
        else reject(new Error(`Claude Code stopped with code ${code}${err.trim() ? `: ${err.trim().split('\n').pop()}` : ''}`));
      });
      child.stdin.end(prompt);
    });
  },
};
