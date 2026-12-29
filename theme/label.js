// 부드러운 이름 글자. 4배로 크게 그린 뒤 줄여 색 테두리와 획 뭉침을 없앤다
const FONT = '"Pretendard Variable", Pretendard, sans-serif', OVER = 4;

function lines(ctx, text, max) {
  const out = ['']; // 단어와 확장자 앞에서 나누고, 한 단어가 칸보다 길면 글자에서 끊는다. 두 줄을 넘으면 줄인다
  for (const w of text.split(/(?<=[\s_-])|(?=\.[^.\s]+$)/).flatMap((v) => (ctx.measureText(v).width > max ? [...v] : [v]))) { const i = out.length - 1; if (ctx.measureText((out[i] + w).trimEnd()).width <= max || !out[i]) out[i] += w; else out.push(w); }
  const cut = (s) => { if (ctx.measureText(s).width <= max) return s; while (s && ctx.measureText(s + '…').width > max) s = s.slice(0, -1); return s + '…'; };
  return (out.length > 2 ? [out[0], out.slice(1).join('')] : out).map((s) => cut(s.trim()));
}
const lin = (v) => (v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
// 이름 뒤 배경 픽셀(RGBA)로 글자색과 후광 세기(0~1)를 정한다.
// 평균이 아니라 가장 읽기 어려운 쪽 10%의 대비로 비교해 무늬가 있는 배경에서도 맞는다
export function pickTone(px) {
  const L = []; for (let i = 0; i < px.length; i += 4) L.push(0.2126 * lin(px[i]) + 0.7152 * lin(px[i + 1]) + 0.0722 * lin(px[i + 2]));
  L.sort((a, b) => a - b); const lo = L[Math.floor(L.length * 0.1)], hi = L[Math.floor(L.length * 0.9)];
  const white = 1.05 / (hi + 0.05), dark = (lo + 0.05) / 0.062;
  const light = white < 2.6 && dark > white; // 흰 글자가 기본. 그림자로도 모자랄 만큼 밝을 때만 짙은 글자
  return { light, halo: Math.min(1, Math.max(0, (5 - (light ? dark : white)) / 2.4)) };
}
export function label(text, { size = 12.5, max = 88, light = false, halo = 0, dpr = devicePixelRatio } = {}) {
  const k = dpr * OVER, pad = 6, lh = size * 1.28, big = document.createElement('canvas'), c = big.getContext('2d');
  const font = () => { c.font = `500 ${size}px ${FONT}`; c.letterSpacing = '-0.1px'; c.textAlign = 'center'; c.textBaseline = 'alphabetic'; c.fontKerning = 'normal'; c.textRendering = 'geometricPrecision'; };
  font(); const L = lines(c, text, max), W = Math.ceil(max + pad * 2), H = Math.ceil(lh * L.length + pad * 2);
  big.width = W * k; big.height = H * k; c.scale(k, k); font(); c.fillStyle = light ? '#1d1d1f' : '#fff';
  const draw = () => L.forEach((s, i) => c.fillText(s, W / 2, pad + size * 0.98 + i * lh));
  if (light && halo) { c.shadowColor = `rgba(255,255,255,${0.9 * halo})`; c.shadowBlur = 5 * k; draw(); draw(); c.shadowBlur = 2 * k; draw(); c.shadowColor = 'transparent'; }
  if (!light) { // 가까운 그림자 하나와 넓게 번지는 그림자 하나
    c.shadowColor = `rgba(0,0,0,${0.28 + 0.4 * halo})`; c.shadowBlur = 5 * k; draw(); if (halo > 0.5) draw();
    c.shadowColor = `rgba(0,0,0,${0.42 + 0.3 * halo})`; c.shadowBlur = 1.6 * k; c.shadowOffsetY = 0.6 * k; draw(); c.shadowColor = 'transparent';
  }
  draw();
  const o = document.createElement('canvas'); o.width = W * dpr; o.height = H * dpr; o.style.cssText = `width:${W}px;height:${H}px;display:block`;
  const d = o.getContext('2d'); d.imageSmoothingQuality = 'high'; d.drawImage(big, 0, 0, o.width, o.height); o.setAttribute('role', 'img'); o.setAttribute('aria-label', text); return o;
}
