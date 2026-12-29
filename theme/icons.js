// 바탕화면 아이콘. 모두 128 정사각형 안에 새로 그린 도형이다
let uid = 0;
const HORN = {
  red: 'M131.75,97.25C129.62,102.95 126.44,106.89 124.16,112.06C121.89,117.23 120.52,123.63 121.18,129.27C121.83,134.91 124.52,139.79 126.64,145.14C128.77,150.48 130.34,156.30 133.74,160.55C137.14,164.81 142.38,167.49 148.05,168.47C153.72,169.45 159.83,168.72 165.50,166.80C171.16,164.87 176.38,161.75 179.04,156.94C181.71,152.13 181.82,145.63 181.48,139.59C181.14,133.54 180.35,127.94 179.46,122.28C178.57,116.62 177.59,110.90 176.54,105.26C175.49,99.63 174.37,94.08 173.07,88.56C171.76,83.04 170.27,77.55 168.65,72.17C167.02,66.80 165.26,61.54 163.15,56.33C161.05,51.12 158.59,45.94 155.09,41.36C151.59,36.79 147.03,32.80 141.62,30.90C136.21,29.00 129.95,29.19 124.51,31.17C119.06,33.14 114.43,36.92 111.38,41.63C108.34,46.35 106.87,52.00 106.17,57.83C105.46,63.66 105.52,69.66 107.47,75.03C109.43,80.39 113.29,85.13 118.39,87.86C123.48,90.58 129.81,91.29 131.75,97.25Z',
  blue: 'M411.75,128.50C416.57,130.11 421.88,132.12 427.47,132.30C433.05,132.47 438.91,130.80 442.94,127.32C446.97,123.83 449.17,118.55 450.39,113.15C451.61,107.76 451.85,102.25 450.28,97.10C448.71,91.95 445.33,87.14 440.80,84.28C436.27,81.42 430.59,80.51 426.00,78.25C427.60,72.99 428.25,66.86 428.22,60.75C428.18,54.64 427.46,48.54 424.80,43.60C422.14,38.66 417.53,34.89 411.99,32.91C406.45,30.93 399.98,30.75 394.44,32.56C388.89,34.38 384.27,38.18 380.66,42.72C377.05,47.25 374.46,52.52 372.22,57.75C369.97,62.98 368.08,68.17 366.35,73.55C364.63,78.92 363.07,84.48 361.59,89.98C360.11,95.47 358.70,100.91 357.51,106.55C356.32,112.18 355.35,118.02 354.30,123.64C353.25,129.26 352.12,134.67 351.65,140.79C351.18,146.92 351.36,153.76 354.15,158.44C356.94,163.12 362.34,165.65 368.08,167.63C373.82,169.62 379.91,171.06 385.32,169.80C390.74,168.55 395.47,164.60 398.59,159.80C401.72,155.01 403.22,149.36 405.42,144.16C407.62,138.96 410.52,134.20 411.75,128.50Z',
};
export const FOLDERS = {
  sky: { name: '하늘', back: ['#5aa9dc', '#4796cd'], front: ['#9bd3f5', '#63b3e6'], mark: '#3f8dc4' },
  dragon: { name: '테크뇽', back: ['#676a73', '#5a5d66'], front: ['#a3a6ae', '#7f828a'], mark: '#5b5e67', horns: true },
  snow: { name: '눈', back: ['#c3c7cc', '#b2b7bd'], front: ['#fbfbfc', '#dfe2e6'], mark: '#a4a9b0' },
};
// 폴더 앞면에 옅게 새기는 표시
const MARK = {
  document: '<path d="M-12,-15h15l9,9v21h-24ZM-6,1h12M-6,8h12"/>',
  image: '<rect x="-17" y="-13" width="34" height="26" rx="4"/><path d="M-16,8l9,-9l7,7l5,-5l11,10"/><circle cx="7" cy="-5" r="2.4"/>',
  video: '<rect x="-17" y="-13" width="34" height="26" rx="4"/><path d="M-4,-6l10,6l-10,6Z"/>',
  code: '<path d="M-8,-10l-10,10l10,10M8,-10l10,10l-10,10"/>',
  work: '<rect x="-17" y="-9" width="34" height="22" rx="4"/><path d="M-6,-9v-5h12v5M-17,1h34"/>',
};
const grad = (id, [a, b]) => `<linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>`;
const wrap = (defs, body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><defs>${defs}</defs>${body}</svg>`;

export function folder(kind = 'sky', mark = null) {
  const c = FOLDERS[kind], k = `f${uid++}`;
  const horn = (d, fill, x, y) => `<path d="${d}" fill="${fill}" transform="translate(${x} ${y}) scale(.2)"/>`;
  const horns = c.horns ? `<g stroke="#33353b" stroke-width="10" stroke-linejoin="round">${horn(HORN.red, '#c85c5e', 7, -4.4)}${horn(HORN.blue, '#4860aa', 12, 0)}</g>` : '';
  const m = mark ? `<g transform="translate(64 76)" fill="none" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"><g stroke="#fff" stroke-opacity=".45" transform="translate(0 1.2)">${MARK[mark]}</g><g stroke="${c.mark}" stroke-opacity=".8">${MARK[mark]}</g></g>` : '';
  return wrap(grad(k + 'b', c.back) + grad(k + 'f', c.front) + `<filter id="${k}s" x="-20%" y="-20%" width="140%" height="150%"><feDropShadow dx="0" dy="1.6" stdDeviation="1.8" flood-color="#000" flood-opacity=".22"/></filter>`,
    `<g filter="url(#${k}s)">${horns}<path d="M10,31a9,9 0 0 1 9,-9h24a9,9 0 0 1 6.6,2.9l4,4.3a7,7 0 0 0 5.1,2.2H109a9,9 0 0 1 9,9V98a9,9 0 0 1 -9,9H19a9,9 0 0 1 -9,-9Z" fill="url(#${k}b)"/>
    <rect x="17" y="37" width="94" height="30" rx="4" fill="#fff" fill-opacity=".9"/>
    <path d="M10,53a9,9 0 0 1 9,-9H109a9,9 0 0 1 9,9V98a10,10 0 0 1 -10,10H20a10,10 0 0 1 -10,-10Z" fill="url(#${k}f)"/></g>
    <path d="M11,53a8,8 0 0 1 8,-8H109a8,8 0 0 1 8,8" fill="none" stroke="#fff" stroke-opacity=".6" stroke-width="1.6"/>${m}`);
}
export const FILES = {
  txt: { c: '#6b6b70', a: '<path d="M42,46h30M42,56h44M42,66h38"/>' },
  etc: { c: '#8a8a90', a: '<path d="M42,46h44M42,56h30"/>' },
  doc: { c: '#4a68b8', a: '<path d="M42,38h20v16h-20ZM70,40h16M70,50h16M42,62h44M42,71h28"/>' },
  hwp: { c: '#2b86c5', a: '<path d="M42,46h44M42,56h44M42,66h26"/>' },
  ppt: { c: '#cf5b35', a: '<path d="M64,40a16,16 0 1 0 16,16h-16Z"/><path d="M70,34a16,16 0 0 1 16,16h-16Z" fill="COLOR"/>' },
  xls: { c: '#2f8a57', a: '<rect x="43" y="38" width="42" height="32" rx="3"/><path d="M43,48.6h42M43,59.3h42M57,38v32"/>' },
  pdf: { c: '#c8443f', a: '<path d="M42,44h20v20h-20ZM70,44h16M70,54h16M70,64h16"/>' },
  zip: { c: '#77777d', a: '<path d="M64,20v5M64,30v5M64,40v5"/><rect x="57" y="50" width="14" height="19" rx="4"/><path d="M64,57v5"/>' },
  mp4: { c: '#6a5bb0', a: '<circle cx="64" cy="54" r="17"/><path d="M59.5,46.5l12.5,7.5l-12.5,7.5Z" fill="COLOR"/>' },
  png: { c: '#3b8f8a', a: '<rect x="41" y="37" width="46" height="34" rx="4"/><path d="M42,65l12,-12l9,9l6,-6l17,14"/><circle cx="74" cy="47" r="3"/>' },
};
/** 이름표에는 실제 확장자를 적는다. 너무 길면 비운다 */
export function file(ext, tag = ext) {
  const f = FILES[ext], k = `p${uid++}`;
  return wrap(grad(k, ['#ffffff', '#f0f1f3']) + `<filter id="${k}s" x="-20%" y="-20%" width="140%" height="150%"><feDropShadow dx="0" dy="1.6" stdDeviation="2" flood-color="#000" flood-opacity=".26"/></filter>`,
    `<path filter="url(#${k}s)" d="M24,18a9,9 0 0 1 9,-9H78L104,35V110a9,9 0 0 1 -9,9H33a9,9 0 0 1 -9,-9Z" fill="url(#${k})" stroke="#000" stroke-opacity=".16" stroke-width="1.4"/><path d="M78,9L104,35H86a8,8 0 0 1 -8,-8Z" fill="#d5d8dc"/>
    <g fill="none" stroke="${f.c}" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round">${f.a.replaceAll('COLOR', f.c)}</g>
    <text x="64" y="104" text-anchor="middle" font-family="Pretendard Variable,Pretendard,sans-serif" font-weight="700" font-size="23" letter-spacing=".2" fill="${f.c}">${/^[a-z0-9]{1,4}$/i.test(tag) ? tag.toUpperCase() : ''}</text>`);
}
