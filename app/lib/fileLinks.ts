/** Turns file names the assistant mentions into links the chat can open in the editor */
export const FILE_LINK_PREFIX = 'trio-file:';

const SKIP = /(`[^`\n]*`|\[[^\]\n]*\]\([^)\n]*\))/;
const BARE = /(?<![\w/.@-])((?:[\w.-]+\/)*[\w.-]*\w\.[A-Za-z][A-Za-z0-9]{0,7})(?::(\d+))?(?![\w/-])/g;

/** Shorthand prefixes a tool or a person writes in front of a project path: ./  @/  ~/  src alias roots */
const ALIAS_PREFIX = /^(?:\.{1,2}\/|[@~]\/|[ab]\/(?=.*\/))/;

/**
 * The file a mention points at: the full path, a path with a shorthand prefix (`./x`, `@/x`, `~/x`), an absolute path that
 * ends in a project file, or a bare name when only one file has it.
 */
export function resolveFile(mention: string, files: string[]): string | null {
  const name = mention.replace(/^\.\//, '');
  if (files.includes(name)) return name;
  const same = files.filter(f => f === name || f.endsWith(`/${name}`));
  if (same.length === 1) return same[0];
  if (same.length > 1) return null;
  // `@/lib/x.ts` or `~/lib/x.ts`: the root is an alias, so the rest may sit under any folder (src/, app/ ...)
  const stripped = name.replace(ALIAS_PREFIX, '');
  if (stripped !== name && stripped !== '') {
    const hit = files.filter(f => f === stripped || f.endsWith(`/${stripped}`));
    if (hit.length === 1) return hit[0];
  }
  // An absolute path (what a tool prints) inside a candidate's folder: the longest project file it ends with, when only one does
  if (name.startsWith('/') && name.includes('/.solutions/')) {
    const hit = files.filter(f => name.endsWith(`/${f}`));
    if (hit.length === 0) return null;
    const longest = Math.max(...hit.map(f => f.length));
    const best = hit.filter(f => f.length === longest);
    return best.length === 1 ? best[0] : null;
  }
  return null;
}

const link = (label: string, file: string, line?: string) =>
  `[${label}](${FILE_LINK_PREFIX}${encodeURI(file)}${line ? `#${line}` : ''})`;

function linkSegment(text: string, files: string[]): string {
  return text.replace(BARE, (match, mention: string, line?: string) => {
    const file = resolveFile(mention, files);
    return file ? link(match, file, line) : match;
  });
}

/** Links every mention of a known file outside code blocks. Mentions inside inline code keep the code look. */
export function linkFiles(markdown: string, files: string[]): string {
  if (files.length === 0) return markdown;
  let inFence = false;
  return markdown.split('\n').map(line => {
    if (/^\s*(```|~~~)/.test(line)) { inFence = !inFence; return line; }
    if (inFence) return line;
    return line.split(SKIP).map(part => {
      if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
        const inner = part.slice(1, -1).trim();
        const m = /^(.+?)(?::(\d+))?$/.exec(inner);
        const file = m ? resolveFile(m[1], files) : null;
        return file ? link(part, file, m?.[2]) : part;
      }
      if (part.startsWith('[')) return part;
      return linkSegment(part, files);
    }).join('');
  }).join('\n');
}

/** Reads a link made by linkFiles back into the file and the line */
export function parseFileLink(href: string | undefined): { file: string; line?: number } | null {
  if (!href?.startsWith(FILE_LINK_PREFIX)) return null;
  const [path, line] = href.slice(FILE_LINK_PREFIX.length).split('#');
  try { return { file: decodeURI(path), ...(line ? { line: Number(line) } : {}) }; } catch { return null; }
}

// A mention in terminal output: also absolute paths and the shorthand prefixes, with an optional :line and :column
const TERM = /(?<![\w.@~/-])((?:[@~]?\/|\.{1,2}\/)?(?:[\w.@-]+\/)*[\w.-]*\w\.[A-Za-z][A-Za-z0-9]{0,7})(?::(\d+)(?::\d+)?)?(?![\w/-])/g;

export interface FileMention { start: number; end: number; text: string; file: string; line?: number }

/** The known files mentioned in one line of terminal output, with where each one sits in the line */
export function findFileMentions(text: string, files: string[]): FileMention[] {
  if (files.length === 0) return [];
  const out: FileMention[] = [];
  for (const m of text.matchAll(TERM)) {
    const file = resolveFile(m[1], files);
    if (file) out.push({ start: m.index!, end: m.index! + m[0].length, text: m[0], file, ...(m[2] ? { line: Number(m[2]) } : {}) });
  }
  return out;
}
