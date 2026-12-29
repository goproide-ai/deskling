import { clamp, lerp } from './math.js';

// 파일 크기 → 무게감 0~1. 100KB 이하는 0, 2GB 이상은 1
export function weightOf(bytes) {
  return clamp((Math.log10(Math.max(1, bytes)) - 5) / 4.3);
}

// 무게감에 따라 들기 방식과 이동 속도(px/s, 캐릭터 키 170px 기준)를 정한다
export function carryStyle(bytes) {
  const w = weightOf(bytes);
  if (w >= 0.74) return { w, mode: 'push', speed: lerp(150, 118, (w - 0.74) / 0.26), cadence: 2.6 };
  const t = w / 0.74;
  return { w, mode: 'arms', tries: t > 0.55 ? 2 : 1, speed: lerp(235, 105, Math.pow(t, 0.8)), cadence: lerp(3.4, 2.7, t) };
}
