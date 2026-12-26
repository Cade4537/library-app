// Loads before app.js, so it talks to window.library directly.
// 0.34.0: your phone as a controller for the Arcade. The phone remote's Arcade tab sends which
// buttons are held; this turns that into a controller the games see like a real one (for held
// directions) and presses for the buttons, even when the window is not focused.
(() => {
  const BIT = { a: 0, b: 1, x: 2, y: 3, view: 8, menu: 9, up: 12, down: 13, left: 14, right: 15 };
  const st = { mask: 0, at: 0 };
  const live = () => st.mask && Date.now() - st.at < 1500;
  const orig = navigator.getGamepads ? navigator.getGamepads.bind(navigator) : () => [];
  const vpad = () => ({
    id: 'Crimson Vault phone controller', index: 3, connected: true, mapping: 'standard', cvPhone: true, timestamp: st.at,
    axes: [0, 0, 0, 0],
    buttons: Array.from({ length: 17 }, (_, i) => { const on = !!(st.mask & (1 << i)); return { pressed: on, touched: on, value: on ? 1 : 0 }; }),
  });
  // Held directions: the phone comes first while in use, so games reading the first controller see it.
  try { Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => { const l = [...orig()]; return live() ? [vpad(), ...l] : l; } }); } catch {}

  // Presses: sent straight to the open game, with the same repeat as a held controller direction.
  const rep = {};
  const press = (name, again) => { if (window.arcadeInput) { try { window.arcadeInput(name, again); } catch {} } };
  const dirs = ['up', 'down', 'left', 'right'];
  function set(mask) {
    const before = st.mask;
    st.mask = mask >>> 0; st.at = Date.now();
    for (const [name, bit] of Object.entries(BIT)) {
      const was = !!(before & (1 << bit)), now = !!(st.mask & (1 << bit));
      if (now && !was) {
        press(name, false);
        if (dirs.includes(name)) { clearTimeout(rep[name]); rep[name] = setTimeout(function tick() { if (live() && (st.mask & (1 << bit))) { press(name, true); rep[name] = setTimeout(tick, 85); } }, 380); }
      }
      if (!now && was) clearTimeout(rep[name]);
    }
  }
  // If the phone goes quiet (lost connection), let go of everything.
  setInterval(() => { if (st.mask && Date.now() - st.at > 1500) set(0); }, 500);
  const lib = window.library;
  if (lib && lib.onPhonePad) lib.onPhonePad(set);
})();
