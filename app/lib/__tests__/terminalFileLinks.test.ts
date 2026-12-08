import { describe, expect, test, vi } from 'vitest';
import { registerFileLinks } from '../terminalFileLinks';

function fakeTerm(lines: string[]) {
  let provider: any;
  return {
    term: {
      buffer: { active: { getLine: (y: number) => (lines[y] === undefined ? undefined : { translateToString: () => lines[y] }) } },
      registerLinkProvider: (p: any) => { provider = p; return { dispose() {} }; },
    },
    links: (y: number) => { let got: any; provider.provideLinks(y, (l: any) => { got = l; }); return got; },
  };
}

describe('registerFileLinks', () => {
  test('gives each known file a range and opens it on click', () => {
    const { term, links } = fakeTerm(['● Update(src/app.ts:4)']);
    const open = vi.fn();
    registerFileLinks(term, () => ['src/app.ts'], () => open);
    const l = links(1);
    expect(l).toHaveLength(1);
    expect(l[0].range).toEqual({ start: { x: 10, y: 1 }, end: { x: 21, y: 1 } });
    l[0].activate();
    expect(open).toHaveBeenCalledWith('src/app.ts');
  });
  test('reads the file list when the line is drawn, so a new file becomes a link without a new terminal', () => {
    const { term, links } = fakeTerm(['new.ts']);
    let files: string[] = [];
    registerFileLinks(term, () => files, () => undefined);
    expect(links(1)).toBeUndefined();
    files = ['new.ts'];
    expect(links(1)).toHaveLength(1);
  });
  test('no line, no links', () => {
    const { term, links } = fakeTerm([]);
    registerFileLinks(term, () => ['a.ts'], () => undefined);
    expect(links(5)).toBeUndefined();
  });
});
