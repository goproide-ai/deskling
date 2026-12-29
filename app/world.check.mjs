// 모니터 배치별로 경로가 화면 밖으로 나가지 않는지 본다
import { World } from '../src/character/world.js';
const R = (x, y, w, h) => ({ x, y, w, h, work: { x, y, w, h: h - 40 } }), TALL = 119;
const sets = { '지금 배치(위)': [R(0, 0, 1440, 900), R(155, -1440, 2560, 1440)], '오른쪽': [R(0, 0, 1440, 900), R(1440, -200, 1920, 1080)], '왼쪽': [R(0, 0, 1440, 900), R(-1920, 100, 1920, 1080)], '아래': [R(0, 0, 1440, 900), R(-300, 900, 1920, 1080)], '3대': [R(0, 0, 1440, 900), R(1440, 0, 1440, 900), R(2880, 0, 1440, 900)], '모서리만 닿음': [R(0, 0, 1440, 900), R(1440, 900, 1440, 900)], '1대': [R(0, 0, 1440, 900)] };
let bad = 0;
for (const [name, rooms] of Object.entries(sets)) {
  const w = new World(rooms, TALL); let out = 0, none = 0, legs = 0; const N = 2000;
  for (let i = 0; i < N; i++) {
    const p = () => { const r = w.rooms[Math.floor(Math.random() * rooms.length)]; return [r.l + Math.random() * (r.r - r.l), r.t + Math.random() * (r.b - r.t)]; };
    const a = p(), b = p(), path = w.route(...a, ...b); if (!path) { none++; continue; } legs = Math.max(legs, path.length); let q = a;
    for (const s of path) { for (let k = 0; k <= 20; k++) { const x = q[0] + (s[0] - q[0]) * k / 20, y = q[1] + (s[1] - q[1]) * k / 20; if (!rooms.some((r) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h)) { out++; break; } } q = s; }
  }
  const fine = out === 0 && (name.startsWith('모서리') ? none > 0 : none === 0); if (!fine) bad++;
  console.log(`${fine ? '통과' : '실패'} ${name}: 화면 밖 ${out}, 길 없음 ${none}, 최대 경유 ${legs}`);
}
process.exit(bad ? 1 : 0);
