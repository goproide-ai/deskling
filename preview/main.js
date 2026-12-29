import { Technyong } from '../src/character/motion.js';
const page = (c) => `<path d="M-32,-96h44l22,22v70a4,4 0 0 1 -4,4h-62a4,4 0 0 1 -4,-4v-88a4,4 0 0 1 4,-4Z" fill="#fff" stroke="#111113" stroke-width="5" stroke-linejoin="round"/><path d="M12,-96v22h22" fill="none" stroke="#111113" stroke-width="5" stroke-linejoin="round"/><text x="0" y="-26" text-anchor="middle" font-family="Pretendard Variable,sans-serif" font-size="20" font-weight="700" fill="#111113">${c}</text>`;
const FOLDER = '<path d="M-46,-70a6,6 0 0 1 6,-6h26l10,11h44a6,6 0 0 1 6,6v53a6,6 0 0 1 -6,6h-80a6,6 0 0 1 -6,-6Z" fill="#c9c9ce" stroke="#111113" stroke-width="5" stroke-linejoin="round"/>';
const desk = document.getElementById('desk'), stage = document.getElementById('stage');
const W = () => desk.clientWidth, H = () => desk.clientHeight;
const MB = 1024 ** 2;
const FILES = {
  light: { name: '메모.txt', size: '12KB', bytes: 12 * 1024, art: page('TXT'), at: [0.14, 0.4], to: [0.82, 0.36] },
  mid: { name: '발표자료.pptx', size: '48MB', bytes: 48 * MB, art: page('PPT'), at: [0.8, 0.86], to: [0.2, 0.86] },
  heavy: { name: '촬영본.mp4', size: '3.2GB', bytes: 3277 * MB, art: page('MP4'), at: [0.36, 0.62], to: [0.68, 0.62] },
};
function icon(art, name, size) { const d = document.createElement('div'); d.className = 'icon'; d.innerHTML = `<svg viewBox="-50 -100 100 100">${art}</svg>${name}${size ? `<small>${size}</small>` : ''}`; desk.insertBefore(d, stage); return d; }
for (const f of Object.values(FILES)) { f.el = icon(f.art, f.name, f.size); f.folder = icon(FOLDER, { light: '문서', mid: '수업', heavy: '영상' }[Object.keys(FILES).find((k) => FILES[k] === f)]); }
const put = (e, [x, y]) => { e.style.left = x + 'px'; e.style.top = y - 56 + 'px'; };
const P = ([x, y]) => [Math.round(x * W()), Math.round(Math.max(190, y * H() - 24))];
function layout() { for (const f of Object.values(FILES)) { f.p = P(f.at); f.q = P(f.to); put(f.el, f.p); put(f.folder, f.q); } }
layout(); addEventListener('resize', layout);
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const t = new Technyong({ height: 170, x: W() / 2, y: H() * 0.5, random: rnd }); stage.append(t.node);
function carry(k) {
  const f = FILES[k]; f.el.classList.remove('away');
  t.run(t.carry({ x: f.p[0], y: f.p[1], bytes: f.bytes, art: f.art }, { x: f.q[0], y: f.q[1], into: true }, {
    lift: () => f.el.classList.add('away'), drop: () => { f.folder.firstChild.animate([{ transform: 'translateY(0)' }, { transform: 'translateY(4px)' }, { transform: 'translateY(0)' }], { duration: 220 }); setTimeout(() => f.el.classList.remove('away'), 1800); } }));
}
const spot = () => [90 + rnd() * (W() - 180), 190 + rnd() * (H() - 220)];
const DO = { light: () => carry('light'), mid: () => carry('mid'), heavy: () => carry('heavy'), look: () => t.run(t.lookAround()), doze: () => t.run(t.doze()),
  walk: () => t.run((function* () { t.rest(); for (let i = 0; i < 3; i++) { yield* t.walkTo(...spot()); yield* t.wait(0.5); } yield* t.face('front'); })()) };
let rate = 1, idle = 0, n = 0; const buttons = [...document.querySelectorAll('button')], quiet = matchMedia('(prefers-reduced-motion: reduce)').matches;
let current = null;
const start = (k) => { current = k; idle = 0; DO[k](); };
buttons.forEach((b) => b.addEventListener('click', () => { const k = b.dataset.do; if (k === 'slow') { rate = rate === 1 ? 0.3 : 1; b.setAttribute('aria-pressed', rate !== 1); return; } if (!t.carrying) start(k); }));
// 클릭하면 돌아보고, 끌면 집어 옮긴다
let down = null; t.rig.root.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY, held: false }; t.rig.root.setPointerCapture(e.pointerId); });
t.rig.root.addEventListener('pointermove', (e) => { if (!down) return; if (!down.held && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6) down.held = t.grab(); if (down.held) { const r = desk.getBoundingClientRect(); t.drag(e.clientX - r.left, e.clientY - r.top + 150); } });
const up = () => { if (!down) return; if (down.held) t.release(); else t.notice(); down = null; idle = 0; }; t.rig.root.addEventListener('pointerup', up); t.rig.root.addEventListener('pointercancel', up);
const TOUR = ['light', 'look', 'heavy', 'walk', 'mid', 'doze'];
window.lab = { t, FILES, DO, carry, W, H };
if (!location.hash.includes('lab')) { let prev = performance.now(); requestAnimationFrame(function loop(now) {
  const dt = Math.min(0.05, (now - prev) / 1000); prev = now; t.update(dt * rate);
  if (!t.busy) { current = null; if (!down && !quiet && (idle += dt) > 1.4) start(TOUR[n++ % TOUR.length]); }
  buttons.forEach((b) => { if (b.dataset.do !== 'slow') { b.disabled = t.carrying; } });
  requestAnimationFrame(loop); }); }
