import { findFileMentions } from './fileLinks';

/** The part of xterm's Terminal this needs, so it can be tested without a browser */
interface LinkTerm {
  buffer: { active: { getLine(y: number): { translateToString(trim: boolean): string } | undefined } };
  registerLinkProvider(p: {
    provideLinks(y: number, cb: (links: any[] | undefined) => void): void;
  }): { dispose(): void };
}

/**
 * Makes the project files a terminal prints clickable, so a click opens them in the editor. The file list and the opener are read
 * when the click happens, so the terminal does not have to be rebuilt when the list changes.
 */
export function registerFileLinks(term: LinkTerm, getFiles: () => string[], open: () => ((file: string) => void) | undefined) {
  return term.registerLinkProvider({
    provideLinks(y, cb) {
      const text = term.buffer.active.getLine(y - 1)?.translateToString(true) ?? '';
      const found = findFileMentions(text, getFiles());
      cb(found.length === 0 ? undefined : found.map(f => ({
        text: f.text,
        range: { start: { x: f.start + 1, y }, end: { x: f.end, y } },
        activate: () => open()?.(f.file),
      })));
    },
  });
}
