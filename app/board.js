// 연습용 폴더를 바탕화면처럼 보여 준다. 클릭은 받지 않는다
import { tr, onLang } from './text.js'; import { icon as themed, fonts, frame, label, pickTone } from './theme.js';
const { invoke } = window.__TAURI__.core;
const head = () => { document.querySelector('h1').textContent = tr('연습용 바탕화면 · 가짜 파일만 있습니다', 'Practice desktop · sample files only'); }; head(); onLang(head);
const shown = new Map(), pictures = new Map(), dirs = new Map(), dpr = devicePixelRatio;
// 이름 뒤 배경이 밝으면 짙은 글자, 어두우면 흰 글자
const tone = () => pickTone(getComputedStyle(document.body).backgroundColor.match(/\d+/g).slice(0, 3).map(Number).concat(255));
const write = (e, name) => { const max = e.offsetWidth - 6, c = label(name, { ...tone(), max, size: 12, dpr }); c.style.margin = `-3px ${(e.offsetWidth - parseFloat(c.style.width)) / 2}px 0`; e.querySelector('[role=img]')?.remove(); e.append(c); };
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { for (const [name, e] of shown) write(e, name); });
// 사진과 영상은 미리보기, 바로 가기는 Windows 그림, 나머지는 새 아이콘
async function paint(c, name, dir, icon) {
  const look = dir ? null : await invoke('board_preview', { name }).catch(() => null), art = look ? frame(look, icon) : await themed(name, dir, icon);
  if (!art && !pictures.has(name)) pictures.set(name, await invoke('board_picture', { name }).catch(() => null));
  const p = pictures.get(name), x = c.getContext('2d'); x.clearRect(0, 0, icon, icon); c.dataset.look = look ? (look.film ? 'film' : 'photo') : 'icon';
  if (art) x.drawImage(art, 0, 0); else if (p) x.putImageData(new ImageData(new Uint8ClampedArray(p.px), p.w, p.h), Math.round((icon - p.w) / 2), icon - p.h);
}
window.__TAURI__.event.listen('look', () => { for (const [name, e] of shown) { const c = e.firstChild; paint(c, name, dirs.get(name), c.width); } });
let again = false, busy = false;
async function draw() {
  if (busy) { again = true; return; } busy = true;
  do {
    again = false; const { icon, gap, items } = await invoke('board_items'), now = new Set(items.map((i) => i[0]));
    for (const [name, e] of shown) if (!now.has(name)) { e.remove(); shown.delete(name); }
    for (const [name, x, y, dir] of items) {
      let e = shown.get(name);
      if (!e) {
        const c = document.createElement('canvas'); e = document.createElement('div'); e.className = 'icon'; dirs.set(name, dir);
        c.width = c.height = icon; c.style.width = c.style.height = `${icon / dpr}px`; await paint(c, name, dir, icon);
        e.append(c); e.style.width = `${gap[0] / dpr}px`; shown.set(name, e); document.body.append(e); write(e, name);
      }
      e.style.left = `${(x - (gap[0] - icon) / 2) / dpr}px`; e.style.top = `${y / dpr}px`;
    }
  } while (again);
  busy = false;
}
window.__TAURI__.event.listen('tidy', draw); await fonts(); draw();
