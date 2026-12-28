// 0.18.3: the controller, read by Crimson Vault itself, so the guide opens even while the app is
// minimized or in the tray (the page can only read a controller while its window has focus).
// A small PowerShell helper reads Xbox style controllers through XInput (built into Windows) and
// prints a line only when something changes. With no controller plugged in it checks once a second.
// Nothing is sent anywhere: the lines go straight to Crimson Vault on this PC.
const { spawn } = require('child_process');

const CS = `
using System;
using System.Runtime.InteropServices;
using System.Threading;
public static class CvPad {
  [StructLayout(LayoutKind.Sequential)] public struct GP { public ushort b; public byte lt; public byte rt; public short lx; public short ly; public short rx; public short ry; }
  [StructLayout(LayoutKind.Sequential)] public struct ST { public uint pkt; public GP g; }
  [DllImport("xinput1_4.dll", EntryPoint = "#100")] static extern uint GetEx(uint i, out ST s);
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool BringWindowToTop(IntPtr h);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, IntPtr pid);
  [DllImport("user32.dll")] static extern bool AttachThreadInput(uint a, uint b, bool attach);
  [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
  [DllImport("user32.dll")] static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
  [StructLayout(LayoutKind.Sequential)] struct MI { public int dx; public int dy; public uint data; public uint flags; public uint time; public IntPtr extra; }
  [StructLayout(LayoutKind.Sequential)] struct KI { public ushort vk; public ushort scan; public uint flags; public uint time; public IntPtr extra; }
  [StructLayout(LayoutKind.Explicit)] struct UN { [FieldOffset(0)] public MI mi; [FieldOffset(0)] public KI ki; }
  [StructLayout(LayoutKind.Sequential)] struct INPUT { public uint type; public UN u; }
  [DllImport("user32.dll", SetLastError = true)] static extern uint SendInput(uint n, INPUT[] inputs, int size);
  static void Mouse(int dx, int dy, uint data, uint flags) {
    var i = new INPUT[1]; i[0].type = 0; i[0].u.mi.dx = dx; i[0].u.mi.dy = dy; i[0].u.mi.data = data; i[0].u.mi.flags = flags;
    SendInput(1, i, Marshal.SizeOf(typeof(INPUT)));
  }
  static void KeyVk(ushort vk, bool up) {
    var i = new INPUT[1]; i[0].type = 1; i[0].u.ki.vk = vk; i[0].u.ki.flags = up ? 2u : 0u;
    SendInput(1, i, Marshal.SizeOf(typeof(INPUT)));
  }
  // Typing: each character as itself (KEYEVENTF_UNICODE), so any language and symbol works.
  static void Type(string text) {
    foreach (char ch in text) {
      if (ch == '\\n') { KeyVk(0x0D, false); KeyVk(0x0D, true); continue; }
      var i = new INPUT[2];
      i[0].type = 1; i[0].u.ki.scan = ch; i[0].u.ki.flags = 4;
      i[1].type = 1; i[1].u.ki.scan = ch; i[1].u.ki.flags = 4 | 2;
      SendInput(2, i, Marshal.SizeOf(typeof(INPUT)));
    }
  }
  static void Input(string line) {
    string[] p = line.Split(':');
    if (p[0] == "mm" && p.Length == 3) { int x, y; if (int.TryParse(p[1], out x) && int.TryParse(p[2], out y)) Mouse(x, y, 0, 0x0001); }
    else if (p[0] == "mc" && p.Length == 2) {
      if (p[1] == "l") { Mouse(0, 0, 0, 0x0002); Mouse(0, 0, 0, 0x0004); }
      else if (p[1] == "r") { Mouse(0, 0, 0, 0x0008); Mouse(0, 0, 0, 0x0010); }
      else if (p[1] == "m") { Mouse(0, 0, 0, 0x0020); Mouse(0, 0, 0, 0x0040); }
      else if (p[1] == "d") { Mouse(0, 0, 0, 0x0002); Mouse(0, 0, 0, 0x0004); Mouse(0, 0, 0, 0x0002); Mouse(0, 0, 0, 0x0004); }
      else if (p[1] == "ld") Mouse(0, 0, 0, 0x0002); else if (p[1] == "lu") Mouse(0, 0, 0, 0x0004);
    }
    else if (p[0] == "mw" && p.Length == 3) { int v, hz; if (int.TryParse(p[1], out v) && int.TryParse(p[2], out hz)) { if (v != 0) Mouse(0, 0, (uint)(v * 120), 0x0800); if (hz != 0) Mouse(0, 0, (uint)(hz * 120), 0x1000); } }
    else if (p[0] == "kt" && p.Length == 2) { try { Type(System.Text.Encoding.UTF8.GetString(Convert.FromBase64String(p[1]))); } catch {} }
    else if (p[0] == "kk" && p.Length == 2) {
      // Key presses, with Ctrl/Alt/Shift/Win held for combos like "ctrl+c" or "alt+tab".
      string[] keys = p[1].Split('+'); var held = new System.Collections.Generic.List<ushort>();
      for (int k = 0; k < keys.Length; k++) { ushort vk; if (!ushort.TryParse(keys[k], out vk) || vk == 0) return; if (k < keys.Length - 1) { KeyVk(vk, false); held.Add(vk); } else { KeyVk(vk, false); KeyVk(vk, true); } }
      for (int k = held.Count - 1; k >= 0; k--) KeyVk(held[k], true);
    }
  }
  // Windows only lets the app in front hand over focus, so join its input for a moment.
  public static void Front(long handle) {
    IntPtr h = new IntPtr(handle);
    IntPtr fg = GetForegroundWindow();
    uint me = GetCurrentThreadId();
    uint other = GetWindowThreadProcessId(fg, IntPtr.Zero);
    bool joined = other != 0 && other != me && AttachThreadInput(me, other, true);
    BringWindowToTop(h); SetForegroundWindow(h);
    if (joined) AttachThreadInput(me, other, false);
    if (GetForegroundWindow() != h) { keybd_event(0x12, 0, 0, UIntPtr.Zero); keybd_event(0x12, 0, 2, UIntPtr.Zero); SetForegroundWindow(h); }
  }
  static void Key(byte vk) { keybd_event(vk, 0, 1, UIntPtr.Zero); keybd_event(vk, 0, 3, UIntPtr.Zero); }
  // 0.37.0: placing app windows on your monitors (Settings, Two monitors).
  [StructLayout(LayoutKind.Sequential)] struct RECT { public int l, t, r, b; }
  [StructLayout(LayoutKind.Sequential)] struct MINFO { public int size; public RECT mon; public RECT work; public uint flags; }
  delegate bool MonProc(IntPtr m, IntPtr dc, IntPtr r, IntPtr d);
  [DllImport("user32.dll")] static extern bool EnumDisplayMonitors(IntPtr dc, IntPtr clip, MonProc f, IntPtr d);
  [DllImport("user32.dll")] static extern bool GetMonitorInfo(IntPtr m, ref MINFO i);
  [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int w, int ht, uint flags);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int cmd);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
  static System.Collections.Generic.HashSet<long> placed = new System.Collections.Generic.HashSet<long>();
  // "win:<process>:<monitor, 0 = leftmost>:<region>:<f = again even if placed before>"
  static void Place(string line) {
    string[] p = line.Split(':');
    if (p.Length < 5) return;
    int mi; if (!int.TryParse(p[2], out mi)) return;
    var mons = new System.Collections.Generic.List<RECT>();
    EnumDisplayMonitors(IntPtr.Zero, IntPtr.Zero, (m, dc, r, d) => { var i = new MINFO(); i.size = Marshal.SizeOf(typeof(MINFO)); if (GetMonitorInfo(m, ref i)) mons.Add(i.work); return true; }, IntPtr.Zero);
    mons.Sort((a, b) => a.l.CompareTo(b.l));
    if (mi < 0 || mi >= mons.Count) return;
    RECT w = mons[mi];
    int W = w.r - w.l, H = w.b - w.t, x = w.l, y = w.t, cw = W, ch = H;
    switch (p[3]) {
      case "left": cw = W / 2; break;
      case "right": x = w.l + W / 2; cw = W - W / 2; break;
      case "left2": cw = W * 2 / 3; break;
      case "right1": x = w.l + W * 2 / 3; cw = W - W * 2 / 3; break;
      case "left1": cw = W / 3; break;
      case "right2": x = w.l + W / 3; cw = W - W / 3; break;
      case "top": ch = H / 2; break;
      case "bottom": y = w.t + H / 2; ch = H - H / 2; break;
    }
    bool force = p[4] == "f";
    foreach (var pr in System.Diagnostics.Process.GetProcessesByName(p[1])) {
      IntPtr h = pr.MainWindowHandle;
      if (h == IntPtr.Zero || !IsWindowVisible(h)) continue;
      if (!force && placed.Contains(h.ToInt64())) continue;
      placed.Add(h.ToInt64());
      if (IsIconic(h)) ShowWindow(h, 9);
      ShowWindow(h, 9); // restore first, or a maximized window will not move
      SetWindowPos(h, IntPtr.Zero, x, y, cw, ch, 0x14);
      if (p[3] == "full") ShowWindow(h, 3);
      Console.WriteLine("w " + p[1] + " " + h.ToInt64());
    }
  }
  public static void Run() {
    try { SetProcessDPIAware(); } catch {}
    new Thread(() => {
      string line;
      while ((line = Console.ReadLine()) != null) {
        if (line.StartsWith("front:")) { long v; if (long.TryParse(line.Substring(6), out v)) { try { Front(v); } catch {} } }
        // 0.29.0: Windows volume keys, for the phone remote (the same as the keys on a keyboard).
        else if (line == "vol:up") Key(0xAF); else if (line == "vol:down") Key(0xAE); else if (line == "vol:mute") Key(0xAD);
        // 0.30.0: mouse and keyboard from the phone remote.
        else if (line.StartsWith("mm:") || line.StartsWith("mc:") || line.StartsWith("mw:") || line.StartsWith("kt:") || line.StartsWith("kk:")) { try { Input(line); } catch {} }
        else if (line.StartsWith("win:")) { try { Place(line); } catch {} }
        else if (line == "quit") Environment.Exit(0);
      }
      Environment.Exit(0);
    }) { IsBackground = true }.Start();
    int last = -1;
    while (true) {
      int mask = 0; bool any = false;
      for (uint i = 0; i < 4; i++) {
        ST s;
        if (GetEx(i, out s) != 0) continue;
        any = true;
        mask |= s.g.b;
        // Left stick counts as the d-pad.
        if (s.g.ly > 16000) mask |= 0x1; if (s.g.ly < -16000) mask |= 0x2;
        if (s.g.lx < -16000) mask |= 0x4; if (s.g.lx > 16000) mask |= 0x8;
        if (s.g.lt > 120) mask |= 0x10000; if (s.g.rt > 120) mask |= 0x20000;
      }
      if (mask != last) { Console.WriteLine("p " + mask); last = mask; }
      Thread.Sleep(any ? 33 : 1000);
    }
  }
}`;

// XInput button bits.
const BITS = { up: 0x1, down: 0x2, left: 0x4, right: 0x8, menu: 0x10, view: 0x20, ls: 0x40, rs: 0x80, lb: 0x100, rb: 0x200, guide: 0x400, a: 0x1000, b: 0x2000, x: 0x4000, y: 0x8000, lt: 0x10000, rt: 0x20000 };

class PadWatch {
  // onInput(name, repeat) for each press; onGuide() when the guide button (or View + Menu) is pressed.
  constructor({ onInput, onGuide, log }) {
    this.onInput = onInput;
    this.onGuide = onGuide;
    this.log = log || (() => {});
    this.proc = null;
    this.mask = 0;
    this.combo = null;
    this.timers = {};
    this.failures = 0;
    this.mode = 'both';
  }

  start(mode) {
    this.mode = mode || 'both';
    if (process.platform !== 'win32' || this.proc || this.mode === 'off') return;
    const ps = `$ProgressPreference='SilentlyContinue'\nAdd-Type -TypeDefinition @'\n${CS}\n'@\n[CvPad]::Run()`;
    try {
      this.proc = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(ps, 'utf16le').toString('base64')], { windowsHide: true });
    } catch (e) { this.proc = null; this.log('pad-helper-failed', { e: e.message }); return; }
    const proc = this.proc;
    let buf = '';
    proc.stdout.on('data', (d) => {
      buf += d.toString('utf8');
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        const m = /^p (\d+)$/.exec(line);
        if (m) { this.failures = 0; this.update(Number(m[1])); }
      }
    });
    proc.stderr.on('data', (d) => this.log('pad-helper-error', { e: String(d).slice(0, 300) }));
    proc.on('close', () => {
      if (this.proc !== proc) return;
      this.proc = null;
      this.clear();
      if (this.mode === 'off' || ++this.failures > 5) return;
      setTimeout(() => this.start(this.mode), 5000 * this.failures);
    });
  }

  stop() {
    const p = this.proc;
    this.proc = null;
    this.clear();
    if (p) { try { p.stdin.write('quit\n'); } catch {} setTimeout(() => { try { p.kill(); } catch {} }, 500); }
  }

  restart(mode) { this.stop(); this.failures = 0; this.start(mode); }

  // Windows volume up, down or mute; false when the helper is not running.
  volume(kind) {
    if (!this.proc || !['up', 'down', 'mute'].includes(kind)) return false;
    try { this.proc.stdin.write(`vol:${kind}\n`); return true; } catch { return false; }
  }

  // Mouse and keyboard lines for the helper; checked again here so nothing else gets through.
  // Put an app's window on a monitor (0 = leftmost) and part of it. force: even if placed before.
  place(proc, monitor, region, force) {
    if (!this.proc || !/^[A-Za-z0-9 ._-]{1,60}$/.test(String(proc)) || !['full', 'left', 'right', 'left2', 'right1', 'left1', 'right2', 'top', 'bottom'].includes(region)) return false;
    try { this.proc.stdin.write(`win:${proc}:${Math.max(0, Math.min(8, Number(monitor) || 0))}:${region}:${force ? 'f' : 'o'}\n`); return true; } catch { return false; }
  }

  input(line) {
    if (!this.proc || !/^(mm:-?\d{1,4}:-?\d{1,4}|mc:(l|r|m|d|ld|lu)|mw:-?\d{1,2}:-?\d{1,2}|kt:[A-Za-z0-9+/=]{1,1400}|kk:\d{1,3}(\+\d{1,3}){0,3})$/.test(line)) return false;
    try { this.proc.stdin.write(`${line}\n`); return true; } catch { return false; }
  }

  // Bring a window to the front (the overlay, opened from the controller).
  front(handle) { if (this.proc) { try { this.proc.stdin.write(`front:${handle}\n`); } catch {} } }

  clear() { for (const t of Object.values(this.timers)) clearTimeout(t); this.timers = {}; clearTimeout(this.combo); this.combo = null; this.mask = 0; }

  update(mask) {
    const was = this.mask;
    this.mask = mask;
    const down = (n) => (mask & BITS[n]) && !(was & BITS[n]);
    // The Xbox button, or View + Menu together.
    if (this.mode === 'none') { this.mask = mask; return; }
    if (this.mode !== 'combo' && down('guide')) { this.onGuide('guide'); return; }
    const both = (mask & BITS.view) && (mask & BITS.menu);
    if (this.mode !== 'guide' && both && !((was & BITS.view) && (was & BITS.menu))) { clearTimeout(this.timers.solo); delete this.timers.solo; this.onGuide('combo'); return; }
    for (const name of Object.keys(BITS)) {
      if (name === 'guide') continue;
      const on = mask & BITS[name];
      if (on && !(was & BITS[name])) {
        if (both && (name === 'view' || name === 'menu')) continue;
        // View and Menu wait a moment in case the other one follows (View + Menu opens the guide).
        if ((name === 'view' || name === 'menu') && this.mode !== 'guide' && this.mode !== 'off') {
          clearTimeout(this.timers.solo);
          this.timers.solo = setTimeout(() => { delete this.timers.solo; const m = this.mask; if (!((m & BITS.view) && (m & BITS.menu))) this.onInput(name, false); }, 150);
          continue;
        }
        this.onInput(name, false);
        // Directions repeat while held, like the app does.
        if (['up', 'down', 'left', 'right'].includes(name)) {
          const tick = (delay) => { this.timers[name] = setTimeout(() => { if (this.mask & BITS[name]) { this.onInput(name, true); tick(85); } }, delay); };
          tick(380);
        }
      } else if (!on && this.timers[name]) { clearTimeout(this.timers[name]); delete this.timers[name]; }
    }
  }
}

module.exports = { PadWatch, BITS };
