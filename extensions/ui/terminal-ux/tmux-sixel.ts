import { execFileSync } from 'node:child_process';
import { readlinkSync } from 'node:fs';
import { join } from 'node:path';
import type { TUI } from '@earendil-works/pi-tui';

// Escape the inner DCS terminator as well as its introducer. One passthrough
// per tile keeps even large previews below tmux's per-string input limit.
const passthrough = (s: string) => `\x1bPtmux;${s.replaceAll('\x1b', '\x1b\x1b')}\x1b\\`;
const tileStart = '\x1bP0;0;q"1;1;';
const tileRow = /(\x1b\[(\d+);1H\x1b\[2K)( *)(\x1bP0;0;q"1;1;\d+;\d+#[ -~]*\x1b\\)/g;

// Only the final fullscreen frame knows which rows survived scrolling. tmux
// batches text but forwards DCS immediately, without the preceding cursor move.
export function tmuxFrame(frame: string) {
 if (frame === '\x1b[16t') return passthrough(frame); // Ask Tabby, not tmux's guessed cell size.
 if (!frame.startsWith('\x1b[?2026h') || !frame.includes(tileStart)) return frame;
 const tiles: string[] = [];
 const text = frame.replace(tileRow, (_, clear, row, pad, tile) => {
  tiles.push(passthrough(`\x1b7\x1b[${row};${pad.length + 1}H${tile}\x1b8`));
  // A styled blank makes tmux erase this row when the image scrolls away.
  // An empty line (or an unstyled space) is optimized out, leaving stale pixels.
  return `${clear}${pad}\x1b[38;2;24;24;24m \x1b[0m`;
 });
 return text + tiles.join(''); // after Pi's synchronized text flush
}

// With extended keys enabled, tmux rewrites the ESC [ in a cell-size reply
// as Alt+[. Pi then receives that key and one event per remaining character.
// Rejoin only a solicited reply, so its digits never end up in the editor.
export function cellSizeReplies() {
 let until = 0, pending = 0;
 let tail: string | undefined;
 return {
  expect() {
   const now = Date.now();
   pending = now > until ? 1 : pending + 1;
   until = now + 3000;
  },
  input(data: string) {
   if (!pending) return;
   if (/^\x1b\[6;\d+;\d+t$/.test(data)) { pending--; tail = undefined; return; }
   if (data === '\x1b[27;3;91~' || data === '\x1b[91;3u') {
    if (Date.now() > until) return;
    tail = '';
    return { consume: true };
   }
   if (tail === undefined) return;
   const next = tail + data;
   tail = undefined;
   if (/^6;\d{1,3};\d{1,3}t$/.test(next)) { pending--; return { data: '\x1b[' + next }; }
   if (/^6(?:;\d{0,3}){0,2}$/.test(next) && Date.now() <= until) {
    tail = next;
    return { consume: true };
   }
   return { data: next };
  },
 };
}

// Only manage the foreground Pi pane on the workspace's private winlink server.
// Absolute cursor positions require a single pane and no tmux status bar.
function acquirePane() {
 const { PI_TMUX_KIT: root, TMUX, TMUX_PANE: pane } = process.env;
 if (!root || !pane || !/^%\d+$/.test(pane)) return;
 const socket = join(root, 'run/tmux/default');
 if (TMUX?.replace(/,\d+,\d+$/, '') !== socket) return;
 const bin = join(root, 'tmux/bin/tmux');
 const run = (...args: string[]) => execFileSync(bin, ['-N', '-S', socket, ...args], {
  encoding: 'utf8', timeout: 800, stdio: ['ignore', 'pipe', 'ignore'],
 }).trim();
 try {
  const [tty, panes, status, features, allowed] = run('display-message', '-p', '-t', pane,
   '#{pane_tty}|#{window_panes}|#{status}|#{client_termfeatures}|#{allow-passthrough}').split('|');
  if (tty !== readlinkSync('/proc/self/fd/1') || panes !== '1' || status !== 'off' || !features.split(',').includes('sixel')) return;
  if (allowed === 'on' || allowed === 'all') return () => {};
  if (allowed !== 'off') return;
  // -o refuses to overwrite an explicit pane setting, including an explicit off.
  run('set-option', '-po', '-t', pane, 'allow-passthrough', 'on');
  return () => {
   try {
    if (run('show-options', '-pv', '-t', pane, 'allow-passthrough') === 'on')
     run('set-option', '-pu', '-t', pane, 'allow-passthrough');
   } catch { /* the pane may already be gone */ }
  };
 } catch { return; }
}

export function installTmuxSixel(tui: TUI) {
 if (tui.mode !== 'fullscreen') return;
 const release = acquirePane();
 if (!release) return;
 const { terminal } = tui;
 const original = terminal.write;
 const replies = cellSizeReplies();
 let timer: ReturnType<typeof setTimeout> | undefined;
 const unsubscribe = tui.addInputListener(data => {
  const result = replies.input(data);
  // The guessed geometry may have spilled into an extra row. On /reload the
  // old and new screen lines can also compare equal after tmux cleared them.
  if (/^\x1b\[6;\d+;\d+t$/.test(result?.data ?? data)) {
   clearTimeout(timer);
   tui.requestRender(true);
  }
  return result;
 });
 const write = (data: string) => {
  if (data === '\x1b[16t') replies.expect();
  original.call(terminal, tmuxFrame(data));
 };
 terminal.write = write;

 // winlink refreshes the client on focus/reattach. tmux cannot restore pixels
 // it never stored. Pi's viewport consumes focus before extension input hooks.
 const onFocus = (data: string) => {
  if (data !== '\x1b[I') return;
  clearTimeout(timer);
  timer = setTimeout(() => {
   if (!('getScreenLines' in tui) || typeof tui.getScreenLines !== 'function' ||
       !tui.getScreenLines().some((line: string) => line.includes(tileStart))) return;
   // A round trip also orders the repaint after a reattached client's DA
   // handshake. Fall back to the last known dimensions if it never answers.
   write('\x1b[16t');
   timer = setTimeout(() => tui.requestRender(true), 600);
  }, 60);
 };
 process.stdin.on('data', onFocus);
 let closed = false;
 return () => {
  if (closed) return;
  closed = true;
  clearTimeout(timer);
  process.stdin.off('data', onFocus);
  unsubscribe();
  if (terminal.write === write) terminal.write = original;
  release();
 };
}
