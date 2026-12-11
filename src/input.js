// Entrada de teclado (hasta 4 jugadores en un mismo teclado) y mandos.
const down = new Set();
const pressedOnce = [];

export const DEFAULT_KEYMAPS = [
  { left: 'ArrowLeft', right: 'ArrowRight', lean: 'ArrowUp' },
  { left: 'KeyA', right: 'KeyD', lean: 'KeyW' },
  { left: 'KeyJ', right: 'KeyL', lean: 'KeyI' },
  { left: 'Numpad4', right: 'Numpad6', lean: 'Numpad8' },
];

const LS = 'zl_keymaps';
export function loadKeymaps() {
  try { const k = JSON.parse(localStorage.getItem(LS)); if (Array.isArray(k) && k.length === 4) return k; } catch { /* nada */ }
  return DEFAULT_KEYMAPS.map(k => ({ ...k }));
}
export function saveKeymaps(k) { localStorage.setItem(LS, JSON.stringify(k)); }
export let KEYMAPS = loadKeymaps();
export function setKeymaps(k) { KEYMAPS = k; saveKeymaps(k); }

export function keyLabel(code) {
  const map = { ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', Space: 'Espacio', Enter: 'Enter', ShiftLeft: 'Shift', ShiftRight: 'Shift D' };
  if (map[code]) return map[code];
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Numpad')) return 'Num' + code.slice(6);
  return code;
}

let captureCb = null;
export function captureNextKey(cb) { captureCb = cb; }

window.addEventListener('keydown', (e) => {
  if (captureCb) { e.preventDefault(); const cb = captureCb; captureCb = null; cb(e.code); return; }
  if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT')) return;
  if (!down.has(e.code)) pressedOnce.push(e.code);
  down.add(e.code);
  if (e.code.startsWith('Arrow') || e.code === 'Space' || e.code.startsWith('Numpad')) e.preventDefault();
});
window.addEventListener('keyup', (e) => { down.delete(e.code); });
window.addEventListener('blur', () => down.clear());

export function isDown(code) { return down.has(code); }
export function consumePresses() { const p = pressedOnce.slice(); pressedOnce.length = 0; return p; }

/** Entrada del jugador p (0..3): teclado + mando opcional del mismo índice. */
export function playerInput(p) {
  const k = KEYMAPS[p];
  const inp = { left: down.has(k.left), right: down.has(k.right), lean: down.has(k.lean) };
  const pads = navigator.getGamepads ? navigator.getGamepads() : [];
  const gp = pads && pads[p];
  if (gp && gp.connected) {
    const b = (i) => gp.buttons[i] && (gp.buttons[i].pressed || gp.buttons[i].value > 0.4);
    inp.left = inp.left || b(6) || b(4) || b(14);   // gatillo / bumper / cruceta izq.
    inp.right = inp.right || b(7) || b(5) || b(15); // gatillo / bumper / cruceta der.
    inp.lean = inp.lean || b(0) || b(12) || b(3);   // A / arriba / Y
  }
  return inp;
}
export function anyPlayerKey(p) {
  const i = playerInput(p); return i.left || i.right || i.lean;
}
