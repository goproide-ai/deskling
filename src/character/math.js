export const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (t) => { t = clamp(t); return t * t * (3 - 2 * t); };
export const ramp = (v, a, b) => smooth((v - a) / (b - a));
export const RAD = Math.PI / 180;

// 2D 행렬 [a,b,c,d,e,f] — SVG matrix()와 같은 순서
export const mul = (m, n) => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
export const move = (x, y) => [1, 0, 0, 1, x, y];
export const rotate = (deg, x = 0, y = 0) => {
  const c = Math.cos(deg * RAD), s = Math.sin(deg * RAD);
  return [c, s, -s, c, x - c * x + s * y, y - s * x - c * y];
};
export const scale = (sx, sy, x = 0, y = 0) => [sx, 0, 0, sy, x - sx * x, y - sy * y];
export const chain = (...ms) => ms.reduce(mul);
export const at = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
export const css = (m) => `matrix(${m.map((v) => +v.toFixed(4)).join(' ')})`;

// 목표값을 따라가는 용수철. 감쇠비 1이면 출렁이지 않는다
export class Spring {
  constructor(v = 0, stiffness = 170, damping = 1) { this.v = v; this.to = v; this.vel = 0; this.k = stiffness; this.z = damping; }
  step(dt) {
    const c = 2 * this.z * Math.sqrt(this.k);
    this.vel += ((this.to - this.v) * this.k - this.vel * c) * dt;
    this.v += this.vel * dt;
    return this.v;
  }
}
