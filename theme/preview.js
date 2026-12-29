import { folder, file, FOLDERS } from './icons.js'; import { label, pickTone } from './label.js';
await Promise.all([400, 500, 700].map((w) => document.fonts.load(`${w} 13px "Pretendard Variable"`, '가A')));
const photo = new Image(); photo.src = WALL; await photo.decode();
const paint = (f) => { const c = document.createElement('canvas'); c.width = 1440; c.height = 900; f(c.getContext('2d')); return c; };
const flat = (v) => paint((x) => { x.fillStyle = v; x.fillRect(0, 0, 1440, 900); });
const WALLS = { mine: photo, black: flat('#000'), white: flat('#fff'), gray: flat('#808080'), yellow: flat('#ffd84d'), navy: flat('#12305e'),
  busy: paint((x) => { let s = 5; const r = () => (s = (s * 16807) % 2147483647) / 2147483647; for (let i = 0; i < 9000; i++) { x.fillStyle = `hsl(${r() * 360} ${r() * 70}% ${r() * 100}%)`; x.fillRect(r() * 1460 - 20, r() * 920 - 20, 8 + r() * 50, 8 + r() * 50); } }) };
let bg = 'mine', wall = photo;
const desk = document.getElementById('desk'), cv = document.createElement('canvas'); cv.width = 720; cv.height = 450; const g = cv.getContext('2d', { willReadFrequently: true });
const GRID = [['f', 'document', 'Document'], ['f', 'image', 'Image'], ['f', 'video', 'Video'], ['f', 'code', 'Vibe_Coding'], ['f', null, '특강'], ['f', 'work', '작업'], ['f', null, '포트폴리오와 커리어플래닝'], ['f', null, '학회·논문'],
  ['txt', '메모.txt'], ['hwp', '계획서 양식.hwp'], ['ppt', '발표자료.pptx'], ['xls', '참여 명단.xlsx'], ['pdf', '연구 보고서.pdf'], ['zip', '렌더링 설정.zip'], ['mp4', '촬영본.mp4'], ['png', '키비주얼.png']];
let kind = 'dragon', tone = 'auto'; if (WALLS[location.hash.slice(1)]) bg = location.hash.slice(1);
function draw() {
  wall = WALLS[bg]; desk.style.backgroundImage = `url(${bg === 'mine' ? WALL : wall.toDataURL()})`; desk.replaceChildren(); const W = desk.clientWidth, H = desk.clientHeight, cw = 104, ch = 108, n = Math.floor((H - 16) / ch);
  // 배경을 창과 같은 비율(cover)로 줄여 이름 뒤 밝기를 잰다
  const s = Math.max(W / wall.width, H / wall.height); g.drawImage(wall, (W - wall.width * s) / 2 * 720 / W, (H - wall.height * s) / 2 * 450 / H, wall.width * s * 720 / W, wall.height * s * 450 / H);
  GRID.forEach((it, i) => {
    const x = 16 + Math.floor(i / n) * cw, y = 8 + (i % n) * ch, e = document.createElement('div'); e.className = 'it'; e.style.cssText = `left:${x}px;top:${y}px;width:${cw}px`;
    e.innerHTML = it[0] === 'f' ? folder(kind, it[1]) : file(it[0]);
    const p = g.getImageData(x / W * 720, (y + 66) / H * 450, Math.max(1, cw / W * 720), Math.max(1, 26 / H * 450)).data;
    e.append(label(it.at(-1), tone === 'auto' ? pickTone(p) : {})); desk.append(e);
  });
}
document.querySelectorAll('[data-kind]').forEach((b) => b.onclick = () => { kind = b.dataset.kind; sync(); }); document.querySelectorAll('[data-tone]').forEach((b) => b.onclick = () => { tone = b.dataset.tone; sync(); });
document.querySelectorAll('[data-bg]').forEach((b) => b.onclick = () => { bg = b.dataset.bg; sync(); });
function sync() { document.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.kind === kind || b.dataset.bg === bg || b.dataset.tone === tone)); draw(); }
sync(); addEventListener('resize', draw); window.theme = { folder, file, label, FOLDERS, set: (k, t) => { kind = k; tone = t; sync(); } }; document.body.dataset.ready = 1;
