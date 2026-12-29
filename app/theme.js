// 정리하뇽 테마. 파일 이름으로 그림을 고르고, 지정한 크기의 그림으로 만든다
import { folder, file, FILES } from '../theme/icons.js';
export { label, pickTone } from '../theme/label.js';
const KIND = { txt: 'txt md log', hwp: 'hwp hwpx', doc: 'doc docx', ppt: 'ppt pptx', xls: 'xls xlsx csv', pdf: 'pdf', zip: 'zip 7z rar', mp4: 'mp4 mov avi mkv wmv webm m4v', png: 'png jpg jpeg gif webp heic bmp tif tiff svg' };
const MARKS = { document: /^(documents?|문서)$/i, image: /^(images?|pictures|그림|사진|이미지)$/i, video: /^(videos?|영상|동영상)$/i, code: /cod(e|ing)|코드/i, work: /^(work|작업)$/i };
/** 캔버스에 쓰기 전에 앱에 넣은 글꼴을 불러온다 */
export const fonts = () => Promise.all([500, 700].map((w) => document.fonts.load(`${w} 13px "Pretendard Variable"`, '가A')));
const made = new Map();
/** 사진과 영상의 미리보기를 아이콘 자리에 맞춘다. 영상에는 재생 표시를 얹는다 */
export function frame({ w, h, px: raw, film }, px) {
  const src = document.createElement('canvas'); src.width = w; src.height = h; src.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(raw), w, h), 0, 0);
  const c = document.createElement('canvas'), x = c.getContext('2d'), u = px / 128, k = Math.min(116 / w, 104 / h), W = w * k, H = h * k, L = 64 - W / 2, T = 119 - H; c.width = c.height = px; x.scale(u, u);
  const box = () => { x.beginPath(); x.roundRect(L, T, W, H, 6); };
  x.save(); x.shadowColor = 'rgba(0,0,0,.26)'; x.shadowBlur = 4 * u; x.shadowOffsetY = 1.6 * u; x.fillStyle = '#fff'; box(); x.fill(); x.restore();
  x.save(); box(); x.clip(); x.imageSmoothingQuality = 'high'; x.drawImage(src, L, T, W, H); x.restore(); x.strokeStyle = 'rgba(0,0,0,.16)'; x.lineWidth = 1.4; box(); x.stroke();
  if (film) { const y = T + H / 2; x.fillStyle = 'rgba(0,0,0,.55)'; x.beginPath(); x.arc(64, y, 17, 0, 7); x.fill(); x.fillStyle = '#fff'; x.beginPath(); x.moveTo(59, y - 8.5); x.lineTo(73, y); x.lineTo(59, y + 8.5); x.fill(); }
  return c;
}
/** 바로 가기는 앱마다 그림이 달라 Windows 그림을 그대로 쓴다. 그때는 null */
export async function icon(name, dir, px) {
  const ext = dir || !name.includes('.') ? '' : name.split('.').pop().toLowerCase(); if (/^(lnk|url|exe)$/.test(ext)) return null;
  const mark = dir ? Object.keys(MARKS).find((k) => MARKS[k].test(name)) ?? null : null, key = `${dir ? 'd' + mark : 'f' + ext}|${px}`;
  if (!made.has(key)) made.set(key, (async () => {
    const type = Object.keys(KIND).find((k) => KIND[k].split(' ').includes(ext)) ?? 'etc', svg = dir ? folder('dragon', mark) : file(type, '');
    const i = new Image(); i.width = i.height = px; i.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg.replace('<svg ', `<svg width="${px}" height="${px}" `)); await i.decode();
    const c = document.createElement('canvas'); c.width = c.height = px; c.getContext('2d').drawImage(i, 0, 0, px, px);
    // 그림 속 글자는 앱에 넣은 글꼴을 쓰지 못한다. 형식 이름은 따로 쓴다
    if (!dir && /^[a-z0-9]{1,4}$/.test(ext)) { const x = c.getContext('2d'); await fonts(); x.scale(px / 128, px / 128); x.font = '700 23px "Pretendard Variable", sans-serif'; x.letterSpacing = '.2px'; x.textAlign = 'center'; x.fillStyle = FILES[type].c; x.fillText(ext.toUpperCase(), 64, 104); }
    return c;
  })());
  return made.get(key);
}
