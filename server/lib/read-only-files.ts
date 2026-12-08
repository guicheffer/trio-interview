import { chmodSync, lstatSync, readdirSync, statSync, writeFileSync, type WriteFileOptions } from 'fs';
import { join } from 'path';
import { isLockedPath } from '../../shared/locks.js';

/**
 * `lockedFiles` used to hold only in the editor and in the file API. A terminal (`echo > file`, `sed -i`) or an assistant writes
 * straight to the disk, so a locked file could still be changed and saved. Now the write bits are taken off every locked file in the
 * candidate's folder, so those writes fail with "permission denied". Folders are left as they are: a locked `phases/` has to keep
 * accepting the phases the interviewer releases. The platform's own writes (the interviewer editing a locked file) go through
 * `writeAllowingReadOnly`, which lifts the lock for the write and puts it back.
 */
const SKIP = new Set(['node_modules', '.git', '.claude', '.hidden']);

function filesIn(root: string, base = ''): string[] {
  const out: string[] = [];
  let entries;
  try { entries = readdirSync(join(root, base), { withFileTypes: true }); } catch { return out; }
  for (const entry of entries) {
    if (SKIP.has(entry.name) || entry.isSymbolicLink()) continue;
    const rel = base ? `${base}/${entry.name}` : entry.name;
    if (entry.isDirectory()) out.push(...filesIn(root, rel));
    else if (entry.isFile()) out.push(rel);
  }
  return out;
}

/** Takes the write bits off every file the exercise locks. Returns how many changed. */
export function protectLockedFiles(workPath: string, lockedFiles: string[]): number {
  if (lockedFiles.length === 0) return 0;
  let changed = 0;
  for (const rel of filesIn(workPath)) {
    if (!isLockedPath(rel, lockedFiles)) continue;
    const abs = join(workPath, rel);
    try {
      const mode = statSync(abs).mode;
      if (mode & 0o222) { chmodSync(abs, mode & ~0o222); changed++; }
    } catch { /* gone in the meantime */ }
  }
  return changed;
}

/** True for a file that is there and cannot be written, which is what a locked file looks like to the platform */
function isReadOnlyFile(path: string): boolean {
  try { const s = lstatSync(path); return s.isFile() && (s.mode & 0o200) === 0; } catch { return false; }
}

/** Writes a file the way the platform may: a locked file is made writable for the write and put back as it was */
export function writeAllowingReadOnly(path: string, data: string | Uint8Array, options?: WriteFileOptions): void {
  if (!isReadOnlyFile(path)) { writeFileSync(path, data, options); return; }
  const mode = statSync(path).mode;
  chmodSync(path, mode | 0o200);
  try { writeFileSync(path, data, options); } finally { chmodSync(path, mode); }
}
