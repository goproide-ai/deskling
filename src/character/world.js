// 여러 모니터를 이어진 바닥으로 본다. 좌표는 모두 테크뇽 단위(기준 모니터의 배율로 나눈 px)
import { clamp } from './math.js';
const SIDE = 60, FOOT = 8; // 가장자리에서 남기는 여백

export class World {
  // rooms: [{ x, y, w, h, work: { x, y, w, h } }] / tall: 테크뇽 키
  constructor(rooms, tall) {
    this.rooms = rooms.map((r) => ({ ...r, l: r.work.x + SIDE, r: r.work.x + r.work.w - SIDE, t: r.work.y + tall + 12, b: r.work.y + r.work.h - FOOT }));
    this.doors = this.rooms.map((a) => this.rooms.map((b) => (a === b ? null : door(a, b))));
  }
  // 점이 있는 모니터. 밖이면 가장 가까운 모니터
  room(x, y) {
    let best = 0, d = Infinity;
    this.rooms.forEach((r, i) => { const e = Math.hypot(x - clamp(x, r.x, r.x + r.w), y - clamp(y, r.y, r.y + r.h)); if (e < d) { d = e; best = i; } });
    return best;
  }
  inside(x, y, i = this.room(x, y)) { const r = this.rooms[i]; return [clamp(x, r.l, r.r), clamp(y, r.t, r.b)]; }
  // 모니터가 맞닿은 곳을 지나는 경유지 목록. 이어지지 않으면 null
  route(x0, y0, x1, y1) {
    const from = this.room(x0, y0), to = this.room(x1, y1), prev = { [from]: -1 }, q = [from];
    while (q.length && !(to in prev)) { const a = q.shift(); this.doors[a].forEach((g, b) => { if (g && !(b in prev)) { prev[b] = a; q.push(b); } }); }
    if (!(to in prev)) return null;
    const path = []; for (let i = to; i !== -1; i = prev[i]) path.unshift(i);
    const pts = []; let [x, y] = [x0, y0];
    for (let k = 1; k < path.length; k++) {
      const g = this.doors[path[k - 1]][path[k]], next = path[k + 1] === undefined ? [x1, y1] : [x, y];
      if (g.up) { x = clamp(clamp(x, g.lo, g.hi) === x ? x : next[0], g.lo, g.hi); pts.push([x, g.a], [x, g.b]); y = g.b; }
      else { y = clamp(clamp(y, g.lo, g.hi) === y ? y : next[1], g.lo, g.hi); pts.push([g.a, y], [g.b, y]); x = g.b; }
    }
    pts.push([x1, y1]);
    // 곧게 이어지는 경유지는 합쳐 멈추지 않고 걷는다
    return pts.filter((p, i) => { const a = i ? pts[i - 1] : [x0, y0], b = pts[i + 1]; return !b || Math.abs((p[0] - a[0]) * (b[1] - p[1]) - (p[1] - a[1]) * (b[0] - p[0])) > 1 || (p[0] - a[0]) * (b[0] - p[0]) + (p[1] - a[1]) * (b[1] - p[1]) < 0; });
  }
}
function door(a, b) {
  const near = (p, q) => Math.abs(p - q) < 3;
  const across = (lo, hi, up, pa, pb) => (hi - lo > 20 ? { up, lo, hi, a: pa, b: pb } : null);
  if (near(a.y, b.y + b.h)) return across(Math.max(a.l, b.l), Math.min(a.r, b.r), true, a.t, b.b);
  if (near(a.y + a.h, b.y)) return across(Math.max(a.l, b.l), Math.min(a.r, b.r), true, a.b, b.t);
  if (near(a.x, b.x + b.w)) return across(Math.max(a.t, b.t), Math.min(a.b, b.b), false, a.l, b.r);
  if (near(a.x + a.w, b.x)) return across(Math.max(a.t, b.t), Math.min(a.b, b.b), false, a.r, b.l);
  return null;
}
