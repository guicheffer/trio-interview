'use client';

import { useEffect, useRef, useState } from 'react';
import { useTheme } from '../context/ThemeContext';
import { useAction } from '../lib/actions';
import { useTerminalMenu } from '../lib/useTerminalMenu';
import { registerFileLinks } from '../lib/terminalFileLinks';
import { ClaudeCodeIcon } from './ClaudeCodeIcon';
import { OpenCodeIcon } from './OpenCodeIcon';
import { PiIcon } from './PiIcon';

interface AgentTerminalProps {
  interviewer: boolean;
  tool: 'claude-code' | 'opencode' | 'pi';
  /** The project's files and how to open one: the file names the assistant prints become links */
  files?: string[];
  onOpenFile?: (file: string) => void;
  /** Candidate only: go back and pick another assistant */
  onChange?: () => void;
}

/**
 * Claude Code in a real terminal. The server owns the process; every screen attached sees the same output and can type.
 * Nothing here says who typed, it is one terminal.
 */
export function AgentTerminal({ interviewer, tool, files, onOpenFile, onChange }: AgentTerminalProps) {
  const filesRef = useRef<string[]>([]);
  const openRef = useRef(onOpenFile);
  filesRef.current = files ?? [];
  openRef.current = onOpenFile;
  const termRef = useRef<HTMLDivElement>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const [connected, setConnected] = useState(false);
  const [restartKey, setRestartKey] = useState(0);
  const { theme } = useTheme();

  const xtermRef = useRef<any>(null);
  // The same action the chat answers to, so Focus the AI input (palette, shortcut) lands in whichever assistant is on screen
  useAction('chat:focus', () => xtermRef.current?.focus());
  const focusNewTerminal = useRef(false);
  useTerminalMenu({ host: termRef, getTerm: () => xtermRef.current, kind: 'assistant', connected, deps: [restartKey, tool] });

  useEffect(() => {
    if (!termRef.current) return;
    let term: any;
    let fit: any;
    let ws: WebSocket | null = null;
    let destroyed = false;
    let attempts = 0;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let observer: ResizeObserver | null = null;

    Promise.all([
      import('@xterm/xterm').then(m => m.Terminal),
      import('@xterm/addon-fit').then(m => m.FitAddon),
      import('@xterm/addon-web-links').then(m => m.WebLinksAddon),
      import('@xterm/xterm/css/xterm.css' as any).catch(() => {}),
    ]).then(([XTerm, FitAddon, WebLinksAddon]) => {
      if (destroyed || !termRef.current) return;
      const dark = theme === 'dark';
      term = new XTerm({
        fontFamily: '"Cascadia Code", "Fira Code", "Monaco", "Menlo", monospace',
        fontSize: 13,
        cursorBlink: true,
        scrollback: 5000,
        theme: dark
          ? { background: '#1a1a2e', foreground: '#e2e8f0', cursor: '#D97757', selectionBackground: 'rgba(96, 165, 250, 0.45)' }
          : { background: '#f8fafc', foreground: '#1e293b', cursor: '#D97757', selectionBackground: 'rgba(37, 99, 235, 0.3)' },
      });
      fit = new FitAddon();
      term.loadAddon(fit);
      term.loadAddon(new WebLinksAddon());
      registerFileLinks(term, () => filesRef.current, () => openRef.current);
      term.open(termRef.current);
      xtermRef.current = term;
      fit.fit();
      if (focusNewTerminal.current) { focusNewTerminal.current = false; term.focus(); }

      // Copy with a selection; without one the key goes to the program (Ctrl+C interrupts it)
      term.attachCustomKeyEventHandler((e: KeyboardEvent) => {
        if (e.type === 'keydown' && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c' && term.hasSelection()) {
          navigator.clipboard?.writeText(term.getSelection()).catch(() => {});
          return false;
        }
        return true;
      });

      const send = (frame: Record<string, unknown>) => {
        if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(frame));
      };

      const open = () => {
        ws = new WebSocket(`${window.location.protocol === 'https:' ? 'wss' : 'ws'}://${window.location.host}/api/agent-terminal`);
        wsRef.current = ws;
        ws.onopen = () => {
          attempts = 0;
          setConnected(true);
          try { fit.fit(); } catch {}
          send({ type: 'resize', cols: term.cols, rows: term.rows });
        };
        ws.onmessage = (e: MessageEvent<string>) => {
          let frame: any;
          try { frame = JSON.parse(e.data); } catch { return; }
          if (frame.type === 'replay') { term.reset(); term.write(frame.data ?? ''); }
          else if (frame.type === 'output') term.write(frame.data);
        };
        ws.onclose = () => {
          setConnected(false);
          wsRef.current = null;
          if (destroyed) return;
          attempts++;
          reconnectTimer = setTimeout(open, Math.min(1000 * attempts, 5000));
        };
        ws.onerror = () => {};
      };
      open();

      term.onData((data: string) => send({ type: 'data', data }));
      observer = new ResizeObserver(() => {
        try { fit.fit(); } catch {}
        send({ type: 'resize', cols: term.cols, rows: term.rows });
      });
      observer.observe(termRef.current);
    });

    return () => {
      destroyed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      observer?.disconnect();
      try { term?.dispose(); } catch {}
      try { ws?.close(); } catch {}
      wsRef.current = null;
      xtermRef.current = null;
    };
  }, [theme, restartKey, tool]);

  const restart = async () => {
    try { await fetch('/api/agent-terminal/restart', { method: 'POST' }); } catch {}
    focusNewTerminal.current = true;   // the person pressed Restart here, so the new terminal takes the keyboard
    setRestartKey(k => k + 1);
  };

  return (
    <div className="flex h-full flex-col bg-gray-900 dark:bg-gray-950">
      <div
        className="flex flex-shrink-0 items-center justify-between border-b border-gray-700 bg-gray-800 px-3 py-1.5"
        onMouseDown={(e) => {
          // A click on the strip above the terminal (not on its buttons) puts the keyboard in the assistant
          if ((e.target as HTMLElement).closest('button')) return;
          e.preventDefault();
          xtermRef.current?.focus();
        }}
      >
        <div className="flex items-center gap-2">
          {tool === 'claude-code' ? <ClaudeCodeIcon /> : tool === 'pi' ? <PiIcon /> : <OpenCodeIcon />}
          <span className="text-xs font-medium text-gray-200">{tool === 'claude-code' ? 'Claude Code' : tool === 'pi' ? 'Pi' : 'OpenCode'}</span>
          {connected ? <span className="text-xs text-green-400">● connected</span> : <span className="text-xs text-gray-500">○ connecting...</span>}
        </div>
        {!interviewer && onChange && (
          <button onClick={onChange} title="Choose another assistant" className="rounded bg-gray-700 px-1.5 py-0.5 text-xs text-gray-300 transition-colors hover:bg-gray-600">
            Change
          </button>
        )}
        {interviewer && (
          <button onClick={restart} title="Start the assistant again" className="rounded bg-gray-700 px-1.5 py-0.5 text-xs text-gray-300 transition-colors hover:bg-gray-600">
            Restart
          </button>
        )}
      </div>
      <div ref={termRef} className="flex-1 overflow-hidden p-1" style={{ minHeight: 0 }} />
    </div>
  );
}
