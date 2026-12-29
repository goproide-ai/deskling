// 테크뇽의 움직임. update(dt)만 부르면 되므로 어느 화면에서도 같은 결과가 나온다
import { Rig, isSide } from './rig.js';
import { Spring, clamp, lerp, ramp, smooth } from './math.js';
import { carryStyle } from './weight.js';

const FOOT = { side: 30, face: 15 }; // 발이 앞뒤로 닿는 거리(캐릭터 단위)
const CARRY = { side: 225, face: 0 }; // 발밑에서 물건 중심까지 거리
// 호다닥 정리하뇽: 동작은 1.8배 빠르게 감고, 걸음은 보폭을 1.45배 넓힌다. 밀 때는 보폭을 그대로 둔다
export const FAST = { rate: 1.8, stride: 1.45 };
export const HOLD_SIZE = 172; // 두 손으로 안았을 때 물건 크기(캐릭터 단위)

export class Technyong {
  constructor({ height = 170, x = 200, y = 300, iconSize = 56, random = Math.random } = {}) {
    this.rig = new Rig(); this.S = height / 700; this.x = x; this.y = y; this.icon = iconSize; this.random = random;
    this.fx = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    this.node = document.createElementNS('http://www.w3.org/2000/svg', 'g'); this.node.append(this.rig.root, this.fx);
    this.view = 'front'; this.t = 0; this.v = 0; this.phase = 0; this.dir = [0, 1]; this.turnLock = 0;
    const s = (v, k, z) => new Spring(v, k, z);
    this.sp = { lean: s(0, 160), roll: s(0, 160), crouch: s(0, 260, 0.62), bob: s(0, 900), headY: s(0, 240, 0.55), nod: s(0, 140, 0.7), tilt: s(0, 120, 0.7), armA: s(0, 260, 0.7), armB: s(0, 260, 0.7), reach: s(0, 200), brace: s(0, 120), ear: s(0, 190, 0.32), tail: s(0, 90, 0.35), brow: s(0, 300), load: s(0, 330, 0.42) };
    this.up = 0; this.upV = 0; this.want = {}; this.item = null; this.hold = 0; this.parts = []; this.blinkAt = 1.2; this.script = null; this.effort = 0; this.gait = 0; this.feet = [{ x: 0, y: 0 }, { x: 0, y: 0 }];
    this.rest();
  }

  get busy() { return !!this.script; }
  get carrying() { return !!this.item; }
  run(gen) { this.script = gen; }
  rest() { this.want = { lean: 0, roll: 0, crouch: 0, nod: 0, tilt: 0, armA: 0, armB: 0, reach: 0, brow: 0, brace: 0 }; this.eyes = 'open'; this.mouth = 'normal'; this.effort = 0; this.hug = 0; this.swing = 1; }

  // ── 기본 동작 ──────────────────────────────
  *wait(s) { for (let t = 0; t < s; t += this.dt) yield; }
  *tween(s, fn) { for (let t = 0; t < s; t += this.dt) { fn(clamp(t / s)); yield; } fn(1); }
  hop(h) { this.upV = Math.sqrt(2 * 2600 * h); this.up = Math.max(this.up, 0.01); }
  *hopWait(h) { this.hop(h); while (this.up > 0) yield; }

  // 몸 방향을 바꾼다. 좌우 반대로 돌 때는 정면이나 후면을 한 번 거친다
  *face(view) {
    while (this.view !== view) {
      const mid = isSide(this.view) && isSide(view) ? (this.dir[1] < -0.2 && !this.item ? 'back' : 'front') : (!isSide(this.view) && !isSide(view) ? 'left' : view);
      this.#turn(mid); yield* this.wait(0.085);
    }
  }
  #turn(view) {
    this.view = view; this.turnLock = 0.16; this.gait = 0;
    if (this.up <= 0 && this.effort < 0.5) this.hop(9);
    this.sp.ear.vel += 160; this.sp.tail.vel += 130;
  }
  #viewFor(dx, dy) {
    const keep = isSide(this.view) ? 0.42 : 0.62; // 경계에서 시점이 떨리지 않게 문턱을 다르게 둔다
    if (Math.abs(dx) > keep * Math.abs(dy)) return dx < 0 ? 'left' : 'right';
    // 물건을 안고 위로 갈 때 뒷모습이면 물건이 몸에 가린다. 옆모습을 유지한다
    if (dy < 0 && this.noBack) return isSide(this.view) ? this.view : dx < 0 ? 'left' : 'right';
    return dy < 0 ? 'back' : 'front';
  }

  // 목적지까지 부드러운 곡선으로 걷는다. 발은 지나온 거리만큼만 움직인다
  *walkTo(x1, y1, { speed = 72, cadence = 2.6, bob = 9, lean = 3, lockView = null, pulse = null, noBack = false } = {}) {
    const x0 = this.x, y0 = this.y, dx = x1 - x0, dy = y1 - y0, dist = Math.hypot(dx, dy);
    if (dist < 1.5) return;
    this.noBack = noBack;
    const bend = lockView === 'front' ? 0 : ramp(Math.abs(dx) / (Math.abs(dy) + 1), 0.5, 1.4); // 옆으로 갈 때만 S자로 휜다
    const P = [[x0, y0], [x0 + dx * lerp(0.33, 0.42, bend), y0 + dy * lerp(0.33, 0.14, bend)], [x0 + dx * lerp(0.67, 0.7, bend), y0 + dy * lerp(0.67, 0.88, bend)], [x1, y1]];
    const B = (t) => [0, 1].map((k) => (1 - t) ** 3 * P[0][k] + 3 * (1 - t) ** 2 * t * P[1][k] + 3 * (1 - t) * t * t * P[2][k] + t ** 3 * P[3][k]);
    const N = 60, len = [0], pts = [B(0)];
    for (let i = 1; i <= N; i++) { pts.push(B(i / N)); len.push(len[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])); }
    const total = len[N]; const where = (s) => { let i = 1; while (i < N && len[i] < s) i++; const u = (s - len[i - 1]) / (len[i] - len[i - 1] || 1); return [lerp(pts[i - 1][0], pts[i][0], u), lerp(pts[i - 1][1], pts[i][1], u), pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]]; };
    const p0 = where(Math.min(6, total * 0.1)); this.dir = [p0[2], p0[3]].map((v) => v / Math.hypot(p0[2], p0[3]));
    yield* this.face(lockView ?? this.#viewFor(p0[2], p0[3]));
    this.walk = { cadence, bob, lean, fixed: pulse ? speed * 0.7 : 0 }; let s = 0, T = 0;
    while (s < total - 0.4) {
      const stop = this.hold > 0, top = speed * (this.fast && !pulse ? FAST.stride : 1), acc = top / 0.26;
      const brake = Math.sqrt(2 * acc * 1.2 * Math.max(0, total - s)) + 5;
      const goal = stop ? 0 : Math.min(top, brake) * (pulse ? pulse(T) : 1);
      this.v += clamp(goal - this.v, -acc * 2.2 * this.dt, acc * this.dt);
      const ds = Math.min(this.v * this.dt, total - s); s += ds; if (!stop) T += this.dt;
      const [x, y, tx, ty] = where(s); const l = Math.hypot(tx, ty) || 1; this.dir = [tx / l, ty / l];
      this.x = x; this.y = y; this.#advance(ds);
      if (stop && this.v < 2) { if (!pulse && this.view !== 'front' && this.turnLock <= 0) this.#turn('front'); }
      else if (!lockView && this.turnLock <= 0) {
        const want = this.#viewFor(tx, ty);
        if (want !== this.view && this.v < top * 1.01) this.#turn(isSide(want) && isSide(this.view) ? 'front' : want);
      }
      yield;
    }
    this.v = 0; this.x = x1; this.y = y1; this.walk = null;
  }
  #advance(px) {
    const u = px / this.S, side = isSide(this.view), A = side ? FOOT.side : FOOT.face;
    const cyc = Math.max(2 * A / 0.56, (this.walk.fixed || this.v) / this.S / this.walk.cadence);
    this.duty = Math.min(0.56, 2 * A / cyc); this.phase = (this.phase + u / cyc) % 1; this.A = A;
  }

  // ── 물건 옮기기 ────────────────────────────
  // thing: { x, y(바닥), bytes, art } / to: { x, y, into } / hooks: 화면 쪽 아이콘을 숨기고 보이는 함수
  *carry(thing, to, hooks = {}) {
    const st = carryStyle(thing.bytes); this.rest();
    if (st.mode === 'push') { if ((yield* this.#push(thing, to, st, hooks)) === false) return false; } else if ((yield* this.#inArms(thing, to, st, hooks)) === false) return false;
    if (hooks.more) this.rest(); else yield* this.#dustOff(st.w); // 옮길 것이 남았으면 바로 다음으로 간다
    this.rest();
  }
  // 내려놓은 자리에 실제 아이콘이 나타날 때까지 들고 있는다
  *#put(r) { while (r && r.done === false) yield; this.item = null; this.rig.setItem(null); this.hug = 0; }
  get gap() { return CARRY.side * this.S; }
  get grip() { return Math.min(HOLD_SIZE, this.full); }
  get full() { return this.icon / this.S; }

  // 실제 파일이 옮겨질 때까지 숙인 채 기다린다. 실패하면 물건을 놓는다
  *#got(r) {
    if (!r) return true;
    this.want.crouch = 0.5; while (!r.done) yield;
    if (!r.ok) { this.item = null; this.hug = 0; this.rig.setItem(null); if (!r.gone) yield* this.#stuck(r); }
    return r.ok;
  }
  // 옮기지 못했을 때. 실제 아이콘은 가만히 있고 테크뇽만 힘을 쓰다가 포기한다
  *#stuck(r) {
    const side = isSide(this.view), arm = { armA: 58, armB: 70, reach: 1.9 };
    Object.assign(this.want, { crouch: 0.9, lean: 9, brow: 1, ...arm }); yield* this.wait(0.22);
    this.eyes = 'squeeze'; this.effort = 1;
    yield* this.tween(0.95, (t) => { const k = Math.sin(Math.min(1, t * 1.5) * Math.PI / 2); this.want.lean = side ? lerp(9, -13, k) : 0; this.want.crouch = lerp(0.9, 0.6, k); });
    // 손이 미끄러진다
    this.effort = 0; Object.assign(this.want, { armA: 30, armB: 36, reach: 0, lean: -4, crouch: 0.2 }); this.hop(16); this.sweat(); this.eyes = 'closed'; this.mouth = 'open'; yield* this.wait(0.4);
    this.rest(); yield* this.face('front'); this.want.brow = 1; r.say?.();
    // 고개를 젓는다
    yield* this.tween(1.3, (t) => { this.want.tilt = Math.sin(t * Math.PI * 5) * 7 * (1 - t); this.want.crouch = 0.25; if (t > 0.5) this.eyes = 'open'; });
    this.sweat(); yield* this.wait(1.2); this.rest(); yield* this.wait(0.3);
  }

  *#inArms(thing, to, st, hooks) {
    const w = st.w / 0.74, dir = to.x >= thing.x ? 1 : -1;
    const near = this.x <= thing.x ? -1 : 1; const from = Math.abs(this.x - thing.x) < this.gap ? -dir : near;
    yield* this.walkTo(thing.x + from * this.gap, thing.y, { speed: 95, cadence: 2.9 });
    yield* this.face(from < 0 ? 'right' : 'left');
    this.rig.setItem(thing.art); const got = hooks.lift?.();
    const it = this.item = { slot: 'front', x: -from * CARRY.side, y: 0, held: 0, arc: 0, out: lerp(46, 10, w), size: this.full, rot: 0 };
    if (!(yield* this.#got(got))) return false;
    // 허리를 숙여 두 손으로 잡는다. 묵직하면 한 번 실패하고 다시 든다
    Object.assign(this.want, { crouch: lerp(0.75, 1, w), lean: lerp(9, 11, w), armA: 58, armB: 70, reach: 1.9 });
    yield* this.wait(lerp(0.17, 0.34, w));
    if (st.tries > 1) {
      this.eyes = 'squeeze'; this.want.brow = 1; this.effort = 1;
      yield* this.tween(0.5, (t) => { it.y = -Math.sin(t * Math.PI) * 16; it.rot = Math.sin(t * Math.PI * 7) * 1.6; this.want.crouch = 1 - Math.sin(t * Math.PI) * 0.35; });
      this.sweat(); this.eyes = 'open'; this.effort = 0; yield* this.wait(0.28); this.eyes = 'squeeze'; this.effort = 1; this.want.crouch = 1.15; yield* this.wait(0.22);
    }
    // 가벼우면 폴짝 뛰며 번쩍 들고, 묵직하면 몸을 젖혀 천천히 끌어안는다
    Object.assign(this.want, { crouch: lerp(-0.4, 0.2, w), lean: lerp(-8, -9, w), armA: lerp(104, 72, w), armB: lerp(110, 80, w) });
    if (w < 0.55) this.hop(lerp(40, 10, w));
    const keep = lerp(20, 0, w);
    yield* this.tween(lerp(0.28, 0.7, w), (t) => {
      const e = w < 0.55 ? 1 - (1 - t) ** 2 : smooth(t);
      it.held = e; it.lift = keep; it.arc = Math.sin(t * Math.PI) * lerp(95, 0, w); it.size = lerp(this.full, this.grip, e);
      it.rot = Math.sin(t * 30) * 1.5 * w * (1 - t);
    });
    it.rot = 0; it.arc = 0; this.keep = keep; this.sp.crouch.vel += lerp(3, 9, w); this.sp.load.vel = lerp(150, 0, w); this.sp.ear.vel -= 260;
    this.eyes = w < 0.55 ? 'happy' : 'open'; this.effort = 0; this.loadW = w; this.hug = 1;
    Object.assign(this.want, { lean: lerp(0, -6, w), nod: 0, crouch: lerp(0, 0.35, w), armA: lerp(82, 72, w), armB: lerp(92, 80, w), brow: w > 0.55 ? 0.6 : 0 });
    yield* this.wait(lerp(0.16, 0.42, w)); this.eyes = 'open';
    const side = Math.abs(to.x - this.x) < this.gap * 1.4 ? (from < 0 ? -1 : 1) : (to.x > this.x ? -1 : 1);
    yield* this.walkTo(to.x + side * this.gap, to.y, { speed: st.speed, cadence: st.cadence, bob: lerp(24, 7, w), lean: lerp(8, 1, w), noBack: true });
    yield* this.face(side < 0 ? 'right' : 'left');
    // 허리를 숙여 내려놓는다
    const end = to.into ? this.full * 0.22 : this.full; it.x = -side * CARRY.side; it.y = to.into ? -this.full * 0.35 : 0; it.lift = this.item.lift;
    Object.assign(this.want, { crouch: lerp(0.35, 1, w), lean: lerp(10, 13, w), armA: 60, armB: 70 }); if (w < 0.4) this.hop(10);
    yield* this.tween(lerp(0.26, 0.6, w), (t) => { const e = smooth(t); it.held = 1 - e; it.arc = Math.sin(t * Math.PI) * lerp(50, 0, w); it.size = lerp(this.grip, end, e ** 1.4); });
    yield* this.#put(hooks.drop?.());
  }

  *#push(thing, to, st, hooks) {
    const dx = to.x - thing.x, dy = to.y - thing.y, sideways = Math.abs(dx) > 0.5 * Math.abs(dy), h = (st.w - 0.74) / 0.26;
    const from = sideways ? -Math.sign(dx) : 0;
    const spot = [thing.x + from * this.gap, thing.y];
    // 물건을 통과하지 않도록 반대편에 있으면 아래로 돌아간다
    if (sideways && Math.sign(this.x - thing.x) !== from && Math.abs(this.y - thing.y) < 70) yield* this.walkTo(thing.x, thing.y + 74, { speed: 95, cadence: 2.9 });
    yield* this.walkTo(...spot, { speed: 95, cadence: 2.9 });
    const view = sideways ? (dx > 0 ? 'right' : 'left') : 'front'; yield* this.face(view);
    this.rig.setItem(thing.art); const got = hooks.lift?.();
    const it = this.item = { slot: 'front', x: sideways ? -from * CARRY.side : 0, y: sideways ? 0 : 6, size: this.full, rot: 0 };
    if (!sideways) this.hug = 1;
    if (!(yield* this.#got(got))) return false;
    // 들어 보려다 실패한다
    Object.assign(this.want, { crouch: 1, lean: sideways ? 6 : 0, armA: sideways ? 66 : 0, armB: sideways ? 78 : 0, reach: 1, brow: 1 }); yield* this.wait(0.3);
    this.eyes = 'squeeze'; this.effort = 1;
    yield* this.tween(0.75, (t) => { const k = Math.sin(t * Math.PI); it.rot = (view === 'left' ? -1 : 1) * k * 2.2 * (sideways ? 1 : 0); it.y = (sideways ? 0 : 6) - k * 4; this.want.crouch = 1 - k * 0.5; this.want.lean = sideways ? 6 - k * 14 : 0; });
    this.effort = 0; it.rot = 0; this.eyes = 'open'; this.mouth = 'open'; this.sweat(); this.want.lean = 0; this.want.crouch = 0.35; yield* this.wait(0.5);
    // 온몸으로 민다. 한 번 밀고 잠깐 멈추며, 네 번마다 숨을 고른다
    const beat = lerp(0.82, 1.05, h), every = 4, rest = lerp(0.75, 1.15, h); const cycle = beat * every + rest; let last = -1;
    const pulse = (T) => {
      const c = T % cycle; const resting = c > beat * every; const q = (c % beat) / beat; const push = resting ? 0 : Math.sin(clamp(q / 0.72) * Math.PI) ** 0.7;
      const n = Math.floor(T / cycle) * 10 + (resting ? 9 : Math.floor(c / beat));
      if (n !== last) { last = n; if (resting) { this.sweat(); this.eyes = 'closed'; } else { this.dust(); if (n % 2) this.sweat(); } }
      this.effort = push > 0.25 ? 1 : 0; this.eyes = resting ? 'closed' : 'squeeze'; this.mouth = resting ? 'open' : 'normal';
      Object.assign(this.want, { lean: sideways ? (resting ? 2 : lerp(9, 19, push)) : 0, crouch: resting ? 0.25 + Math.sin(this.t * 13) * 0.12 : lerp(0.55, 0.9, push), brace: resting ? 0.3 : 1, brow: resting ? 0.2 : 1, nod: resting ? 7 : -3 });
      return resting ? 0 : push;
    };
    const target = sideways ? [to.x + from * (this.gap + (to.into ? this.icon * 0.72 : 0)), to.y] : [to.x, to.y - Math.sign(dy) * (to.into ? this.icon * 0.72 : 0)];
    yield* this.walkTo(...target, { speed: st.speed, cadence: st.cadence, bob: 3, lean: 0, lockView: view, pulse });
    // 마지막 한 번
    if (to.into) {
      const gx = (to.x - this.x) / this.S, gy = (to.y - this.y) / this.S; const a = { ...it }; this.effort = 1; this.eyes = 'squeeze'; this.want.lean = 16; this.dust(); it.slot = 'over';
      yield* this.tween(0.34, (t) => { const e = t * t; it.x = lerp(a.x, gx, e); it.y = lerp(a.y, gy - this.full * 0.35, e); it.size = lerp(this.full, this.full * 0.22, e); });
    }
    yield* this.#put(hooks.drop?.());
    // 숨을 몰아쉰다
    this.effort = 0; Object.assign(this.want, { lean: 7, brace: 0, reach: 0, armA: 8, armB: 4, brow: 0.2, nod: 9, tilt: 0 }); this.eyes = 'closed'; this.mouth = 'open';
    yield* this.tween(1.3, () => { this.want.crouch = 0.45 + Math.sin(this.t * 12) * 0.16; }); this.sweat();
  }

  *#dustOff(w) {
    this.rest(); yield* this.face('front'); this.eyes = 'happy';
    yield* this.tween(0.5, (t) => { const k = Math.sin(t * Math.PI * 6) * 16; this.want.armA = 26 + k; this.want.armB = 26 - k; });
    this.want.armA = this.want.armB = 0; if (w < 0.74) yield* this.hopWait(22); yield* this.wait(0.35);
  }

  // ── 쉬는 동작 ──────────────────────────────
  *greet() {
    const old = this.eyes; this.rest(); yield* this.face('front'); this.eyes = 'happy'; yield* this.hopWait(26);
    yield* this.tween(1.1, (t) => { this.want.armA = 72 + Math.sin(t * Math.PI * 7) * 20; this.want.tilt = -4; }); this.rest(); yield* this.wait(0.3);
  }
  *lookAround() {
    this.rest(); yield* this.face('front'); this.want.tilt = -5; yield* this.wait(0.7); this.want.tilt = 5; yield* this.wait(0.7); this.want.tilt = 0;
    const a = this.random() < 0.5 ? ['left', 'right'] : ['right', 'left']; yield* this.face(a[0]); yield* this.wait(0.8); yield* this.face(a[1]); yield* this.wait(0.8); yield* this.face('front'); yield* this.wait(0.3);
  }
  *doze(s = 6) {
    this.rest(); yield* this.face('front'); this.want.crouch = 0.9; yield* this.wait(0.5); this.eyes = 'closed'; let z = 0;
    yield* this.tween(s, (t) => { const k = (t * s) % 2.6; this.want.tilt = 9 * smooth(k / 2.2) * (k < 2.3 ? 1 : 0); if (t * s > z) { z += 1.3; this.emit('z'); } });
    this.eyes = 'open'; this.want.tilt = 0; this.want.crouch = 0; this.sp.ear.vel += 300; yield* this.hopWait(18); yield* this.wait(0.4);
  }
  // 클릭했을 때. 일하던 중이면 잠깐 멈췄다가 이어서 한다
  notice() { if (this.script && this.walk) this.hold = 1.6; else if (!this.item) this.run(this.greet()); this.sp.ear.vel += 260; }

  // 마우스로 집어 옮기기
  grab() { if (this.item) return false; this.script = null; this.walk = null; this.v = 0; this.rest(); this.held = true; this.view = 'front'; this.vx = 0; return true; }
  drag(x, y) { this.vx = lerp(this.vx, (x - this.x) / 0.016, 0.25); this.x = x; this.y = y; }
  release() { if (!this.held) return; this.held = false; this.upV = 0; this.up = Math.max(this.up, 1); this.rest(); const me = this; this.run((function* () { while (me.up > 0) yield; me.eyes = 'closed'; yield* me.wait(0.25); me.eyes = 'open'; yield* me.wait(0.3); })()); }

  // ── 효과 ──────────────────────────────────
  sweat() { this.emit('sweat'); this.emit('sweat'); }
  dust() { this.emit('dust'); this.emit('dust'); }
  emit(kind) {
    const r = this.random, f = this.view === 'left' ? -1 : 1, side = isSide(this.view);
    const n = document.createElementNS('http://www.w3.org/2000/svg', 'path'); let p;
    if (kind === 'sweat') { n.setAttribute('d', 'M0,-20C9,-6 14,0 14,8A14,14 0 0 1 -14,8C-14,0 -9,-6 0,-20Z'); n.setAttribute('fill', '#cfe6f2'); const s = r() < 0.5 ? -1 : 1; p = { x: side ? -f * (95 + r() * 45) : s * (215 + r() * 20), y: -(545 + r() * 60), vx: side ? -f * (60 + r() * 70) : s * (110 + r() * 80), vy: -170 - r() * 120, g: 900, life: 0.65 }; }
    if (kind === 'dust') { n.setAttribute('d', 'M-24,0A14,14 0 0 1 -14,-22A17,17 0 0 1 16,-20A13,13 0 0 1 24,0Z'); n.setAttribute('fill', '#e6e6e8'); p = { x: side ? -f * (60 + r() * 40) : (r() < 0.5 ? -1 : 1) * (105 + r() * 30), y: 4, vx: side ? -f * (70 + r() * 110) : 0, vy: -30 - r() * 40, g: 0, life: 0.5 }; if (!side) { p.vx = Math.sign(p.x) * (90 + r() * 90); p.follow = true; } } // 세로로 끌 때는 발밑을 따라간다
    if (kind === 'z') { n.setAttribute('d', 'M-14,-16L14,-16L-14,16L14,16'); n.setAttribute('fill', 'none'); p = { x: 262, y: -600, vx: 34, vy: -75, g: 0, life: 1.7, grow: 1 }; }
    n.setAttribute('stroke', '#000'); n.setAttribute('stroke-width', kind === 'z' ? 10 : 7); n.setAttribute('stroke-linejoin', 'round'); n.setAttribute('stroke-linecap', 'round');
    this.fx.append(n); this.parts.push({ ...p, n, t: 0, ox: this.x, oy: this.y });
  }

  // ── 매 프레임 ──────────────────────────────
  update(dt) {
    dt = Math.min(dt, 0.05) * (this.fast ? FAST.rate : 1); const n = Math.max(1, Math.ceil(dt / 0.009)); for (let i = 0; i < n; i++) this.#tick(dt / n); this.#render();
  }
  #tick(dt) {
    this.dt = dt; this.t += dt; this.turnLock -= dt; this.hold = Math.max(0, this.hold - dt);
    const pv = this.v; if (this.script?.next().done) this.script = null;
    const moving = !!this.walk && this.v > 1, side = isSide(this.view), sp = this.sp, w = this.want;
    this.gait += ((moving ? (this.walk.fixed ? 1 : ramp(this.v, 2, 30)) : this.walk?.fixed ? this.gait : 0) - this.gait) * Math.min(1, dt * 16);
    // 발: 바닥에 닿은 동안은 몸이 나아간 만큼 뒤로 물러나 제자리에 붙어 있다
    const d = this.duty ?? 0.5, A = this.A ?? 0, lift = side ? lerp(13, 24, clamp(this.v / 220)) : 15;
    const fx = side ? Math.abs(this.dir[0]) : this.dir[0], fy = this.dir[1]; this.contact = [false, false];
    for (let i = 0; i < 2; i++) {
      const p = (this.phase + i * 0.5) % 1; let u, l = 0;
      if (p < d) { u = A * (1 - 2 * p / d); this.contact[i] = true; } else { const q = (p - d) / (1 - d); u = A * (-1 + 2 * smooth(q)); l = Math.sin(q * Math.PI) * lift; }
      this.feet[i] = { x: u * fx * this.gait, y: (u * fy * (side ? 0.8 : 1) - l) * this.gait - this.up };
    }
    if (this.held) { this.feet[0].y += 6; this.feet[1].y += 6; const s = Math.sin(this.t * 9) * 9 - clamp(this.vx / 40, -14, 14); this.feet[0].x = s; this.feet[1].x = s; this.vx *= Math.exp(-dt * 6); }
    // 몸: 뛸 때는 두 발이 뜬 순간, 걸을 때는 한 발로 선 순간이 가장 높다
    const W = this.walk ?? { bob: 0, lean: 0 }; const peak = d < 0.47 ? (d + 0.5) / 2 : d / 2; const wave = 0.5 + 0.5 * Math.cos(4 * Math.PI * (this.phase - peak));
    sp.bob.to = -W.bob * wave * this.gait + (d < 0.47 ? 0 : 3 * this.gait);
    const waddle = Math.sin(2 * Math.PI * (this.phase - d / 2 + 0.25)) * this.gait;
    sp.roll.to = w.roll + (side ? 0 : waddle * 4.5); sp.lean.to = w.lean + W.lean * this.gait * (side ? 1 : 0) + clamp((this.v - pv) / dt / 260, -6, 6);
    sp.tilt.to = w.tilt; sp.nod.to = w.nod; sp.crouch.to = w.crouch + (d < 0.47 ? (1 - wave) * 0.22 * this.gait : 0); sp.brow.to = w.brow; sp.reach.to = w.reach; sp.brace.to = w.brace;
    const k = waddle * (side ? 24 : 9) * (this.walk && !this.effort && !w.reach ? 1 : 0); sp.armA.to = w.armA + k; sp.armB.to = w.armB - k;
    if (this.held) { sp.armA.to = 74; sp.armB.to = 74; sp.roll.to = clamp(-this.vx / 60, -14, 14); }
    // 중력. 착지하면 몸이 눌리고 귀와 꼬리가 늦게 따라온다
    if (this.held) this.up += (34 - this.up) * Math.min(1, dt * 14);
    else if (this.up > 0 || this.upV > 0) { this.upV -= 2600 * dt; this.up += this.upV * dt; if (this.up <= 0) { const hit = -this.upV; this.up = 0; this.upV = 0; sp.crouch.vel += clamp(hit / 75, 0, 9); sp.headY.vel += clamp(hit / 5, 0, 110); sp.ear.vel += hit * 0.5; sp.load.vel += hit * 0.35; } }
    const bobV = sp.bob.vel; sp.ear.to = clamp(bobV * 0.055 - this.upV * 0.02, -16, 16); sp.tail.to = Math.sin(this.t * 2.1) * 3 + clamp(bobV * 0.03, -7, 7) + waddle * 3 + (this.effort ? -7 : 0);
    sp.headY.to = clamp(bobV * 0.03, -3, 5); sp.load.to = clamp(-sp.bob.vel * lerp(0.05, 0.012, this.loadW ?? 0), 0, 12);
    for (const k in sp) sp[k].step(dt);
    if (sp.load.v < 0) { sp.load.v = 0; sp.load.vel *= -0.35; }
    this.blinkAt -= dt; if (this.blinkAt < -0.12) this.blinkAt = 1.8 + this.random() * 2.8;
    this.parts = this.parts.filter((p) => { p.t += dt; p.x += p.vx * dt; p.vy += p.g * dt; p.y += p.vy * dt; if (p.t >= p.life) { p.n.remove(); return false; } return true; });
  }
  #render() {
    const sp = this.sp, v = (k) => sp[k].v, eff = this.effort;
    if (this.item?.held === 1) { this.item.lift = this.keep + v('load'); this.item.rot = Math.sin(this.t * 7) * 1.4 * (this.loadW ?? 0); }
    this.rig.apply({
      view: this.view, up: this.up, bob: v('bob'), crouch: clamp(v('crouch'), -0.5, 1.5), breath: Math.sin(this.t * 2.6) * 0.012 * (1 - this.gait), lean: v('lean'), roll: v('roll'), nod: v('nod'), tilt: v('tilt'), headY: clamp(v('headY'), -5, 14),
      armA: v('armA'), armB: v('armB'), reach: v('reach'), brace: v('brace'), ear: clamp(v('ear'), -24, 24), tail: clamp(v('tail'), -16, 14), brow: v('brow'), shake: eff * Math.sin(this.t * 95) * 1.6, feet: this.feet, hug: this.hug,
      eyes: this.hold > 0 ? 'happy' : this.eyes === 'open' && this.blinkAt < 0 ? 'closed' : this.eyes, mouth: this.mouth, effort: eff, item: this.item,
    });
    this.rig.root.setAttribute('transform', `translate(${this.x.toFixed(2)} ${this.y.toFixed(2)}) scale(${this.S})`);
    for (const p of this.parts) { const k = this.S * (p.grow ? 0.7 + p.t * 0.5 : 1); p.n.setAttribute('transform', `translate(${(p.ox + p.x * this.S).toFixed(2)} ${((p.follow ? this.y : p.oy) + p.y * this.S).toFixed(2)}) scale(${k.toFixed(4)})`); p.n.setAttribute('opacity', (1 - ramp(p.t / p.life, 0.6, 1)).toFixed(2)); }
  }
}
