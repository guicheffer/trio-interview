import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { existsSync, readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import { makeWorkspace, put, type Workspace } from '../../routes/__tests__/harness.js';
import { endedAt, endInterview, resumeInterview } from '../interview-end.js';
import { buildSummaryPrompt, readSummary, skillBody, startSummary, summaryFile, summaryJob, type SummaryDeps } from '../interview-summary.js';

let ws: Workspace;
beforeEach(() => {
  ws = makeWorkspace('demo');
  put(join(ws.root, '.solutions', 'maria', 'state.json'), JSON.stringify({ name: 'maria', currentExercise: 'demo', ui: { demo: { openTabs: ['a.ts'] } } }));
});
afterEach(() => ws.restore());

describe('ending an interview', () => {
  test('marks the time, keeps the first time, and keeps the rest of the state', () => {
    expect(endedAt('maria', 'demo')).toBeNull();
    const at = endInterview('maria', 'demo', new Date('2026-12-14T10:00:00Z'));
    expect(at).toBe('2026-12-14T10:00:00.000Z');
    expect(endInterview('maria', 'demo', new Date('2026-12-14T11:00:00Z'))).toBe(at);
    const state = JSON.parse(readFileSync(join(ws.root, '.solutions', 'maria', 'state.json'), 'utf8'));
    expect(state.ended).toEqual({ demo: at });
    expect(state.ui.demo.openTabs).toEqual(['a.ts']);
  });

  test('is per exercise, and resuming takes the mark off', () => {
    endInterview('maria', 'demo');
    expect(endedAt('maria', 'other')).toBeNull();
    resumeInterview('maria', 'demo');
    expect(endedAt('maria', 'demo')).toBeNull();
    expect(JSON.parse(readFileSync(join(ws.root, '.solutions', 'maria', 'state.json'), 'utf8')).ended).toBeUndefined();
  });

  test('the mark survives a restart: it is read back from the file', () => {
    writeFileSync(join(ws.root, '.solutions', 'maria', 'state.json'), JSON.stringify({ ended: { demo: '2026-12-14T09:00:00.000Z' } }));
    expect(endedAt('maria', 'demo')).toBe('2026-12-14T09:00:00.000Z');
  });

  test('an unsafe name or a missing candidate is never ended', () => {
    expect(endedAt('../x', 'demo')).toBeNull();
    expect(endedAt('nobody', 'demo')).toBeNull();
  });
});

describe('the summary', () => {
  const fake = (answer: string | Error, seen: { prompt?: string; exportDir?: string } = {}): SummaryDeps => ({
    async exportTo(_c, _e, dir) { seen.exportDir = dir; writeFileSync(join(dir, 'data.json'), '{}'); },
    async run(prompt, dir) { seen.prompt = prompt; expect(existsSync(join(dir, 'data.json'))).toBe(true); if (answer instanceof Error) throw answer; return answer; },
  });

  test('is written from the export, saved next to the candidate, and the export folder is removed', async () => {
    const seen: { prompt?: string; exportDir?: string } = {};
    expect(readSummary('maria', 'demo').status).toBe('none');
    expect(startSummary('maria', 'demo', fake('# Summary\n\nAll good.', seen))).toBe(true);
    expect(readSummary('maria', 'demo').status).toBe('running');
    await summaryJob('maria', 'demo');
    const state = readSummary('maria', 'demo');
    expect(state.status).toBe('ready');
    expect(state.text).toBe('# Summary\n\nAll good.\n');
    expect(existsSync(summaryFile('maria', 'demo'))).toBe(true);
    expect(existsSync(seen.exportDir!)).toBe(false);
    expect(seen.prompt).toContain('candidate "maria", exercise "demo"');
  });

  test('a second request while one is being written does nothing', async () => {
    expect(startSummary('maria', 'demo', fake('one'))).toBe(true);
    expect(startSummary('maria', 'demo', fake('two'))).toBe(false);
    await summaryJob('maria', 'demo');
    expect(readSummary('maria', 'demo').text).toBe('one\n');
  });

  test('a failure is reported, keeps the earlier summary, and can be tried again', async () => {
    startSummary('maria', 'demo', fake('first'));
    await summaryJob('maria', 'demo');
    startSummary('maria', 'demo', fake(new Error('Claude Code could not start: nope')));
    await summaryJob('maria', 'demo');
    const failed = readSummary('maria', 'demo');
    expect(failed.status).toBe('failed');
    expect(failed.error).toContain('could not start');
    expect(failed.text).toBe('first\n');
    startSummary('maria', 'demo', fake('second'));
    await summaryJob('maria', 'demo');
    expect(readSummary('maria', 'demo')).toMatchObject({ status: 'ready', text: 'second\n', error: null });
  });

  test('an empty answer is a failure, not an empty summary', async () => {
    startSummary('maria', 'demo', fake('   '));
    await summaryJob('maria', 'demo');
    expect(readSummary('maria', 'demo').status).toBe('failed');
    expect(existsSync(summaryFile('maria', 'demo'))).toBe(false);
  });

  test('the prompt is the skill, so an agent run by hand does the same', () => {
    const body = skillBody(join(__dirname, '..', '..', '..'));
    expect(body).not.toContain('name: summarize-interview');
    expect(body).toContain('Timeline');
    expect(body).toContain('Not in the logs');
    const prompt = buildSummaryPrompt('maria', 'demo', 'BODY', '/repo/exercises/demo');
    expect(prompt).toContain('BODY');
    expect(prompt).toContain('/repo/exercises/demo');
    expect(buildSummaryPrompt('maria', 'demo', 'BODY')).not.toContain('exercise template');
    expect(prompt).toContain('Do not create or edit any file');
  });
});
