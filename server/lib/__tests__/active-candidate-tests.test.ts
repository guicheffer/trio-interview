import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { join } from 'path';
import { makeWorkspace, put, type Workspace } from '../../routes/__tests__/harness.js';
import { writeAllowingReadOnly } from '../read-only-files.js';

describe('activating a candidate whose folder is older than the exercise tests', () => {
  let ws: Workspace;
  beforeEach(() => {
    ws = makeWorkspace('demo');
    put(join(ws.exercise, 'demo.test.js'), 'the tests');
    writeFileSync(join(ws.exercise, 'exercise.json'), JSON.stringify({
      lockedFiles: ['demo.test.js'],
      run: { start: 'node demo.js', port: null },
      tests: { command: 'node --test', files: ['demo.test.js'], cases: [] },
    }));
  });
  afterEach(() => ws.restore());

  test('puts a missing test file back, so Run tests does not say "Could not find"', async () => {
    const { activateCandidate } = await import('../active-candidate.js');
    const work = activateCandidate('maria', ws.exercise, 'demo');
    rmSync(join(work, 'demo.test.js'));                      // a folder made before the exercise had tests
    activateCandidate('maria', ws.exercise, 'demo');
    expect(readFileSync(join(work, 'demo.test.js'), 'utf8')).toBe('the tests');
  });

  test('leaves a test file that is there alone', async () => {
    const { activateCandidate } = await import('../active-candidate.js');
    const work = activateCandidate('maria', ws.exercise, 'demo');
    writeAllowingReadOnly(join(work, 'demo.test.js'), 'edited by the interviewer');   // the file is locked, so only the platform writes it
    activateCandidate('maria', ws.exercise, 'demo');
    expect(readFileSync(join(work, 'demo.test.js'), 'utf8')).toBe('edited by the interviewer');
  });

  test('an exercise without tests restores nothing', async () => {
    writeFileSync(join(ws.exercise, 'exercise.json'), JSON.stringify({ run: { start: 'x', port: null } }));
    const { activateCandidate } = await import('../active-candidate.js');
    const work = activateCandidate('maria', ws.exercise, 'demo');
    rmSync(join(work, 'demo.test.js'));
    activateCandidate('maria', ws.exercise, 'demo');
    expect(existsSync(join(work, 'demo.test.js'))).toBe(false);
  });
});
