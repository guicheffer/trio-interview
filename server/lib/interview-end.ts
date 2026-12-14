import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { join, resolve } from 'path';
import { isSafeCandidateName } from './candidate-name.js';

/**
 * Ending an interview is a mark in the candidate's state.json (`ended.<exercise>`, the time it happened). The mark is what
 * the candidate's screen shows the closing page for, and what `endedGate` uses to stop answering the candidate. Only the
 * interviewer sets or removes it. Reads are cached because the gate asks on every candidate request.
 */
const cache = new Map<string, string | null>();

const solutions = () => resolve(process.cwd(), '.solutions');
const statePath = (candidate: string) => join(solutions(), candidate, 'state.json');
const keyOf = (candidate: string, exercise: string) => `${solutions()}|${candidate}|${exercise}`;

function readState(candidate: string): Record<string, any> {
  try { return JSON.parse(readFileSync(statePath(candidate), 'utf-8')); } catch { return {}; }
}

function writeState(candidate: string, state: Record<string, any>): void {
  mkdirSync(join(solutions(), candidate), { recursive: true });
  writeFileSync(statePath(candidate), JSON.stringify(state, null, 2), 'utf-8');
}

/** When the interview of this candidate and exercise was ended, or null */
export function endedAt(candidate: string, exercise: string): string | null {
  if (!isSafeCandidateName(candidate) || !exercise) return null;
  const key = keyOf(candidate, exercise);
  if (cache.has(key)) return cache.get(key) ?? null;
  const value = existsSync(statePath(candidate)) ? readState(candidate).ended?.[exercise] : null;
  const at = typeof value === 'string' ? value : null;
  cache.set(key, at);
  return at;
}

/** Ends the interview. Ending it again keeps the first time. */
export function endInterview(candidate: string, exercise: string, now: Date = new Date()): string {
  const already = endedAt(candidate, exercise);
  if (already) return already;
  const at = now.toISOString();
  const state = readState(candidate);
  state.ended = { ...(state.ended ?? {}), [exercise]: at };
  writeState(candidate, state);
  cache.set(keyOf(candidate, exercise), at);
  return at;
}

/** Takes the mark off, so the candidate can go on */
export function resumeInterview(candidate: string, exercise: string): void {
  if (!endedAt(candidate, exercise)) return;
  const state = readState(candidate);
  if (state.ended) {
    delete state.ended[exercise];
    if (Object.keys(state.ended).length === 0) delete state.ended;
  }
  writeState(candidate, state);
  cache.set(keyOf(candidate, exercise), null);
}
