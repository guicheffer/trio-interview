import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { readFileSync, statSync, writeFileSync } from 'fs';
import { join } from 'path';
import { makeWorkspace, put, type Workspace } from '../../routes/__tests__/harness.js';
import { protectLockedFiles, writeAllowingReadOnly } from '../read-only-files.js';
import { FileSandbox } from '../file-sandbox.js';

const writable = (path: string) => (statSync(path).mode & 0o200) !== 0;
const isRoot = process.getuid?.() === 0;

describe('locked files are read-only on disk', () => {
  let ws: Workspace;
  beforeEach(() => { ws = makeWorkspace('demo'); });
  afterEach(() => ws.restore());

  test('protectLockedFiles takes the write bit off what the exercise locks, and only that', () => {
    const dir = join(ws.root, 'work');
    put(join(dir, 'description.md'), 'brief');
    put(join(dir, 'phases', 'phase-1.md'), 'one');
    put(join(dir, 'src', 'app.ts'), 'code');
    expect(protectLockedFiles(dir, ['description.md', 'phases/'])).toBe(2);
    expect(writable(join(dir, 'description.md'))).toBe(false);
    expect(writable(join(dir, 'phases', 'phase-1.md'))).toBe(false);
    expect(writable(join(dir, 'src', 'app.ts'))).toBe(true);
    expect(protectLockedFiles(dir, ['description.md', 'phases/'])).toBe(0);   // already done
  });

  test('a write that does not go through the platform fails, like echo > file or sed -i would', () => {
    const dir = join(ws.root, 'work');
    put(join(dir, 'description.md'), 'brief');
    protectLockedFiles(dir, ['description.md']);
    if (isRoot) return;   // root can write anything, so the check only means something for everyone else
    expect(() => writeFileSync(join(dir, 'description.md'), 'hacked')).toThrow(/EACCES|EPERM/);
    expect(readFileSync(join(dir, 'description.md'), 'utf8')).toBe('brief');
  });

  test('the platform can still write a locked file, and it is locked again afterwards', () => {
    const dir = join(ws.root, 'work');
    put(join(dir, 'description.md'), 'brief');
    protectLockedFiles(dir, ['description.md']);
    writeAllowingReadOnly(join(dir, 'description.md'), 'edited by the interviewer');
    expect(readFileSync(join(dir, 'description.md'), 'utf8')).toBe('edited by the interviewer');
    expect(writable(join(dir, 'description.md'))).toBe(false);
  });

  test('the file API (the interviewer saving a locked file) works and keeps it locked', async () => {
    const dir = join(ws.root, 'work');
    put(join(dir, 'description.md'), 'brief');
    protectLockedFiles(dir, ['description.md']);
    await new FileSandbox(dir).writeFile('description.md', 'new text');
    expect(readFileSync(join(dir, 'description.md'), 'utf8')).toBe('new text');
    expect(writable(join(dir, 'description.md'))).toBe(false);
  });

  test('an ordinary file is written as before', () => {
    const file = join(ws.root, 'plain.txt');
    put(file, 'a');
    writeAllowingReadOnly(file, 'b');
    expect(readFileSync(file, 'utf8')).toBe('b');
    expect(writable(file)).toBe(true);
  });
});

describe('activating a candidate', () => {
  let ws: Workspace;
  beforeEach(() => { ws = makeWorkspace('demo'); });
  afterEach(() => ws.restore());

  test('locks description.md and phases/ in the candidate folder, and activating again does not fail on them', async () => {
    const { activateCandidate } = await import('../active-candidate.js');
    const work = activateCandidate('maria', ws.exercise, 'demo');
    expect(writable(join(work, 'description.md'))).toBe(false);
    expect(writable(join(work, 'phases', 'phase-1.md'))).toBe(false);
    expect(writable(join(work, 'src', 'index.ts'))).toBe(true);
    expect(() => activateCandidate('maria', ws.exercise, 'demo')).not.toThrow();
    expect(() => activateCandidate('maria', ws.exercise, 'demo', true)).not.toThrow();   // a reset removes the read-only files too
  });
});
