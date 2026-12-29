// 화면 없이 수치로 확인한다: 발 미끄러짐, 이동 시간, 뿔 행렬의 늘어남
import { JSDOM } from 'jsdom';
const d = new JSDOM('<body></body>'); globalThis.document = d.window.document;
const { Technyong } = await import('../src/character/motion.js'); const { isSide } = await import('../src/character/rig.js');
const mk = () => { let s = 3; return new Technyong({ x: 300, y: 400, random: () => (s = (s * 16807) % 2147483647) / 2147483647 }); };
let stretch = 0, bad = 0;
function play(t, max = 60) {
  let slip = 0, stance = 0, n = 0, prev = null, jump = 0; const px = [t.x, t.y];
  while (t.busy && n < max * 60) {
    t.update(1 / 60); n++;
    const m = t.rig.views[t.view].head.getAttribute('transform').match(/-?[\d.]+(e-?\d+)?/g).map(Number);
    stretch = Math.max(stretch, Math.abs(Math.hypot(m[0], m[1]) - 1), Math.abs(Math.hypot(m[2], m[3]) - 1), Math.abs(m[0] * m[2] + m[1] * m[3]));
    if (t.rig.root.outerHTML.includes('NaN')) bad++;
    jump = Math.max(jump, Math.hypot(t.x - px[0], t.y - px[1])); px[0] = t.x; px[1] = t.y;
    const f = isSide(t.view) ? (t.view === 'left' ? -1 : 1) : 1;
    const now = t.feet.map((q, i) => ({ on: t.contact[i] && t.gait > 0.97 && t.v > 5, x: t.x + q.x * f * t.S, v: t.view }));
    if (prev) now.forEach((q, i) => { if (q.on && prev[i].on && prev[i].v === q.v && isSide(q.v)) { slip += Math.abs(q.x - prev[i].x); stance += Math.abs(t.x - prev.tx); } });
    prev = now; prev.tx = t.x;
  }
  return { sec: +(n / 60).toFixed(1), slip: stance ? +(100 * slip / stance).toFixed(1) : null, jump: +jump.toFixed(1), done: !t.busy };
}
const T = [];
let t = mk(); t.run(t.walkTo(900, 410)); T.push(['산책 600px', play(t)]);
for (const [n, b] of [['12KB', 12e3], ['5MB', 5e6], ['48MB', 48e6], ['300MB', 3e8], ['3.2GB', 3.2e9]]) for (const [m, to] of [['가로 500px', [900, 410]], ['세로 300px', [430, 710]]]) {
  t = mk(); const to0 = to; t.run(t.carry({ x: 400, y: 410, bytes: b, art: '<path/>' }, { x: to[0], y: to[1], into: true })); T.push([`${n} ${m}`, play(t)]);
}
// 빨리 모드
for (const [n, b] of [['12KB', 12e3], ['48MB', 48e6], ['3.2GB', 3.2e9]]) { t = mk(); t.fast = true; t.run(t.carry({ x: 400, y: 410, bytes: b, art: '<path/>' }, { x: 900, y: 410, into: true })); T.push([`빨리 ${n} 가로 500px`, play(t)]); }
// 옮기는 도중 두 번 클릭해도 멈췄다가 끝까지 옮긴다
for (const b of [12e3, 3.2e9]) { let ok = 0; t = mk(); t.run(t.carry({ x: 400, y: 410, bytes: b, art: '<path/>' }, { x: 800, y: 420, into: true }, { drop: () => ok++ })); for (let i = 0; i < 1800 && t.busy; i++) { if (i === 240 || i === 420) t.notice(); t.update(1 / 60); } T.push([`클릭 후 재개 ${b > 1e9 ? '큰' : '작은'} 파일`, { sec: +t.t.toFixed(1), done: !t.busy && ok === 1 && !t.carrying }]); }
console.table(Object.fromEntries(T)); console.log('뿔 늘어남 최대', stretch.toExponential(1), '· NaN 프레임', bad);
if (stretch > 1e-3 || bad || T.some(([, r]) => !r.done)) process.exit(1);
