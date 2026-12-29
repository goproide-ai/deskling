// 테크뇽 관절. 원본 SVG 부품에 자세 값을 적용한다. 화면이나 운영체제를 알지 못한다
// 뿔은 머리와 같은 행렬만 받는다. 머리 행렬에는 회전과 이동만 넣어 뿔 모양이 변하지 않게 한다
import { ART } from './art.js';
import { at, chain, css, move, ramp, rotate, scale } from './math.js';

const NS = 'http://www.w3.org/2000/svg';
const el = (html) => { const g = document.createElementNS(NS, 'g'); g.innerHTML = html; return g; };
export const GROUND = 728;
export const ITEM = 100; // 물건 그림의 기준 크기
// anchor: 발밑 중심, neck: 머리 회전축, hip: 몸통 회전축, hold: 두 손으로 안은 물건의 바닥 중심
const SPEC = {
  front: { anchor: 268.5, neck: [268.5, 500], hip: [268.5, 655], hold: [268.5, 684], legs: ['leg-right', 'leg-left'], arms: [['arm-right', 165, 522, 1], ['arm-left', 372, 522, -1]], ears: [['ear-right', 88, 236, 1], ['ear-left', 449, 236, -1]] },
  back: { anchor: 262.5, neck: [262.5, 500], hip: [262.5, 655], hold: [262.5, 684], legs: ['leg-left', 'leg-right'], arms: [['arm-left', 159, 522, 1], ['arm-right', 366, 522, -1]], ears: [['ear-left', 82, 236, 1], ['ear-right', 443, 236, -1]] },
  left: { anchor: 230, neck: [235, 500], hip: [230, 655], hold: [52, 672], legs: ['leg-left'], arms: [['arm-left', 228, 538, 1]], ears: [['ear-left', 217.5, 268, 1]] },
  right: { anchor: 230, neck: [235, 500], hip: [230, 655], hold: [52, 672], legs: ['leg-right'], arms: [['arm-right', 228, 538, 1]], ears: [['ear-right', 217.5, 268, 1]] },
};
export const isSide = (v) => v === 'left' || v === 'right';

const parsePath = (d) => d.match(/[MCLZ]|-?\d*\.?\d+/g).map((t) => (/[MCLZ]/.test(t) ? t : +t));
function warp(path, fn) {
  const out = []; const src = path.src;
  for (let i = 0; i < src.length; i++) {
    if (typeof src[i] === 'string') { out.push(src[i]); continue; }
    const p = fn(src[i], src[i + 1]); out.push(p[0].toFixed(2) + ',' + p[1].toFixed(2)); i++;
  }
  path.node.setAttribute('d', out.join(' '));
}
const paths = (g) => [...g.querySelectorAll('path')].filter((n) => !n.closest('clipPath')).map((node) => ({ node, src: parsePath(node.getAttribute('d')) }));

// 원본과 같은 선 굵기로 그리는 추가 표정
const EYE = {
  closed: (x, y) => `<path class="ln" style="stroke-width:9" d="M${x - 17},${y - 3}C${x - 9},${y + 9} ${x + 9},${y + 9} ${x + 17},${y - 3}"/>`,
  happy: (x, y) => `<path class="ln" style="stroke-width:9" d="M${x - 17},${y + 6}C${x - 9},${y - 13} ${x + 9},${y - 13} ${x + 17},${y + 6}"/>`,
  squeeze: (x, y, s) => `<path class="ln" style="stroke-width:9" d="M${x - 13 * s},${y - 13}L${x + 12 * s},${y}L${x - 13 * s},${y + 13}"/>`,
};

export class Rig {
  constructor() {
    this.root = el('<style>.ln{fill:none;stroke:#000;stroke-width:12.4;stroke-linecap:round;stroke-linejoin:round}</style><ellipse class="shadow" cx="0" cy="0" rx="118" ry="17" fill="#000" opacity=".13"/>');
    this.root.setAttribute('class', 'technyong');
    this.shadow = this.root.querySelector('.shadow');
    this.views = {};
    for (const v of Object.keys(SPEC)) this.views[v] = this.#build(v);
    this.item = null; this.view = null;
  }

  #build(v) {
    const S = SPEC[v]; const g = el(`<g>${ART[v]}</g>`); const body = g.firstChild;
    const q = (n) => body.querySelector(`[data-part="${n}"]`);
    const V = { S, g, body, torso: q('torso'), head: q('head'), tail: q('tail'), spikes: q('spikes') };
    V.legs = S.legs.map((n) => ({ node: q(n), paths: paths(q(n)) }));
    V.arms = S.arms.map(([n, x, y, s]) => ({ node: q(n), x, y, s }));
    V.ears = S.ears.map(([n, x, y, s]) => ({ node: q(n), x, y, s }));
    // 정면·후면 팔의 안쪽 선은 몸통 뒤에 숨는다. 팔을 벌릴 때만 드러난다
    if (!isSide(v)) for (const a of V.arms) {
      const [f, l] = a.node.querySelectorAll('path'); const d = l.getAttribute('d'), [x, y] = parsePath(d).slice(-2), s = a.s;
      const closed = `${d}C${x + 9 * s},${y - 2} ${x + 15 * s},${y - 12} ${x + 14 * s},${y - 30}Z`; f.setAttribute('d', closed); l.setAttribute('d', closed);
    }
    if (isSide(v)) {
      // 원본 측면에는 보이지 않는 반대쪽 팔다리. 같은 도형을 뒤에 한 벌 더 둔다
      const far = V.legs[0].node.cloneNode(true); far.querySelector('path').setAttribute('fill', '#6f727a');
      const arm = V.arms[0].node.cloneNode(true); arm.querySelector('path').setAttribute('fill', '#6f727a');
      far.removeAttribute('data-part'); arm.removeAttribute('data-part');
      body.prepend(far, arm);
      V.legs.push({ node: far, paths: paths(far) }); V.arms.push({ node: arm, x: 222, y: 538, s: 1 });
      V.tailPaths = paths(q('tail-body')); V.spikePaths = paths(q('spikes')); V.tip = q('tail-tip');
      V.nearArm = V.arms[0].node;
    }
    V.slot = {};
    for (const n of ['front', 'over']) V.slot[n] = document.createElementNS(NS, 'g');
    if (isSide(v)) V.nearArm.before(V.slot.front); else V.head.before(V.slot.front);
    body.append(V.slot.over);
    if (v === 'front') {
      // 물건을 안을 때 앞으로 굽힌 팔. 어깨 쪽 끝은 머리 뒤에 숨는다
      V.hands = [1, -1].map((s) => {
        const h = el('<path fill="none" stroke="#000" stroke-width="59" stroke-linecap="round"/><path fill="none" stroke="#7f828a" stroke-width="34.4" stroke-linecap="round"/>');
        V.head.before(h); return { node: h, s };
      });
    }
    V.eyes = ['eye-right', 'eye-left'].map(q).filter(Boolean).map((open) => {
      const e = open.querySelector('ellipse'); const x = +e.getAttribute('cx'), y = +e.getAttribute('cy');
      const s = isSide(v) ? -1 : (x < 268 ? 1 : -1); const alt = {};
      for (const k of Object.keys(EYE)) { alt[k] = el(EYE[k](x, y, s)); open.after(alt[k]); }
      return { open, alt };
    });
    V.brows = ['brow-right', 'brow-left'].map(q).filter(Boolean).map((node) => {
      const e = node.firstChild; const x = +e.getAttribute('cx'); return { node, x, y: +e.getAttribute('cy'), s: isSide(v) ? -1 : (x < 268 ? 1 : -1) };
    });
    V.cheeks = ['cheek-right', 'cheek-left'].map(q).filter(Boolean).map((n) => n.querySelector('ellipse'));
    V.mouth = q('mouth');
    if (V.mouth) {
      const c = isSide(v) ? [52, 440, 9] : [268.5, 442, 13];
      V.pant = el(`<ellipse cx="${c[0]}" cy="${c[1]}" rx="${c[2]}" ry="15" fill="#3b2325" stroke="#000" stroke-width="9"/>`); V.mouth.after(V.pant);
    }
    const flip = v === 'right' ? 'scale(-1 1) ' : '';
    g.setAttribute('transform', `${flip}translate(${-S.anchor} ${-GROUND})`);
    g.style.display = 'none';
    this.root.append(g);
    return V;
  }

  setView(v) {
    if (v === this.view) return;
    if (this.view) this.views[this.view].g.style.display = 'none';
    this.views[v].g.style.display = ''; this.view = v; this.itemSlot = null;
  }

  // 발밑 기준 좌표(캐릭터 단위) → 현재 시점의 부품 좌표
  local(x, y, v = this.view) { return [SPEC[v].anchor + (v === 'right' ? -x : x), GROUND + y]; }

  setItem(svg) {
    this.item?.remove(); this.item = null; this.itemSlot = null;
    if (svg) { this.item = document.createElementNS(NS, 'g'); this.item.innerHTML = svg; }
  }

  // p: 자세 값. motion.js의 pose()가 만든다
  apply(p) {
    this.setView(p.view);
    const V = this.views[p.view], S = V.S, side = isSide(p.view);
    const lift = -p.up; // 공중에 뜬 높이
    const lean = side ? -p.lean : p.roll;
    const jx = p.shake;
    // 몸통: 기울기 + 눌림. 숨쉬기와 눌림은 여기에만 넣는다
    const U = chain(move(jx, lift + p.bob + p.crouch * 26), rotate(lean, ...S.hip), scale(1 + p.crouch * 0.05 - p.breath * 0.3, 1 - p.crouch * 0.1 + p.breath, ...S.hip));
    const [nx, ny] = at(U, ...S.neck);
    const H = chain(move(nx - S.neck[0], ny - S.neck[1] + p.headY), rotate(lean * 0.8 + (side ? -p.nod : p.tilt), ...S.neck));
    V.torso.setAttribute('transform', css(U));
    V.head.setAttribute('transform', css(H));
    if (p.view === 'back') V.spikes.setAttribute('transform', css(U));

    // 다리: 골반 쪽 점은 몸통을, 발 쪽 점은 바닥에 고정된 발 위치를 따른다
    V.legs.forEach((leg, i) => {
      const f = p.feet[i];
      for (const q of leg.paths) warp(q, (x, y) => {
        const w = ramp(y, 652, side ? 690 : 684); const a = at(U, x, y);
        const fx = side ? -f.x : f.x; // 측면 부품은 왼쪽이 앞이다
        return [a[0] + (x + fx + (side ? p.brace * 30 : 0) - a[0]) * w, a[1] + (y + f.y - a[1]) * w];
      });
    });
    V.arms.forEach((arm, i) => {
      const a = i ? p.armB : p.armA;
      arm.node.setAttribute('transform', css(chain(U, move(side ? -p.reach * 24 : 0, 0), rotate(a * arm.s, arm.x, arm.y))));
    });
    V.arms.forEach((a) => { a.node.style.display = V.hands && p.hug > 0.5 ? 'none' : ''; });
    V.hands?.forEach(({ node, s }) => {
      node.style.display = p.hug > 0.5 ? '' : 'none'; if (p.hug <= 0.5) return;
      const x = (v) => 268.5 - s * v, w = p.item ? p.item.size * 0.45 : 80; // 물건 폭에 맞춰 손을 벌린다
      const d = `M${x(92)},498C${x(122)},532 ${x(136)},588 ${x(112)},604C${x(104)},610 ${x(w + 12)},612 ${x(w)},608`;
      for (const n of node.children) n.setAttribute('d', d);
      node.setAttribute('transform', css(U));
    });
    V.ears.forEach((e) => e.node.setAttribute('transform', css(rotate(side ? p.ear * 0.5 : p.ear * e.s, e.x, e.y))));

    if (side) {
      // 꼬리: 몸에 붙은 쪽은 고정하고 끝으로 갈수록 많이 휜다
      const bend = (x, y) => at(rotate(p.tail * ramp(x, 318, 440) * ramp(y, 590, 650), 318, 690), x, y);
      for (const q of V.tailPaths) warp(q, bend);
      for (const q of V.spikePaths) warp(q, bend);
      V.tip.setAttribute('transform', css(rotate(p.tail, 318, 690)));
      V.tail.setAttribute('transform', css(U));
    } else if (p.view === 'back') {
      V.tail.setAttribute('transform', css(chain(U, rotate(p.tail * 0.6, 262.5, 600))));
    }

    // 표정
    for (const e of V.eyes) {
      e.open.style.display = p.eyes === 'open' ? '' : 'none';
      for (const k in e.alt) e.alt[k].style.display = p.eyes === k ? '' : 'none';
    }
    for (const b of V.brows) b.node.setAttribute('transform', css(chain(move(0, p.brow * 11), rotate(p.brow * 13 * b.s, b.x, b.y))));
    for (const c of V.cheeks) c.setAttribute('fill', p.effort > 0.5 ? '#e5988a' : '#e6b3a0');
    if (V.mouth) { V.mouth.style.display = p.mouth === 'open' ? 'none' : ''; V.pant.style.display = p.mouth === 'open' ? '' : 'none'; }

    // 들고 있는 물건. held 0은 바닥, 1은 두 손 안. 안고 있으면 몸통의 기울기를 함께 따른다
    if (this.item && p.item) {
      const it = p.item, slot = V.slot[it.slot], held = it.held ?? 0;
      if (this.itemSlot !== slot) { slot.append(this.item); this.itemSlot = slot; }
      const g = this.local(it.x, it.y), h = at(U, S.hold[0], S.hold[1] - (it.lift ?? 0));
      const out = Math.sin(held * Math.PI) * (it.out ?? 0) * (side ? -1 : 0);
      const x = g[0] + (h[0] - g[0]) * held + out, y = g[1] + (h[1] - g[1]) * held - (it.arc ?? 0);
      const k = it.size / ITEM, m = p.view === 'right' ? -1 : 1; // 글자가 뒤집히지 않게 되돌린다
      this.item.setAttribute('transform', css(chain(move(x, y), rotate(it.rot + lean * held), [k * m, 0, 0, k, 0, 0])));
    }
    const s = 1 - Math.min(0.45, p.up / 260);
    this.shadow.setAttribute('transform', `scale(${(s * (side ? 1.05 : 1)).toFixed(3)})`);
  }
}
