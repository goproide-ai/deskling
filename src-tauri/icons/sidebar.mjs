// 설치 창 왼쪽에 넣을 정리하뇽 그림을 만든다. 설치 창이 그림을 칸에 맞춰 늘이므로 한국어 설치 창의 칸과 같은 비율로 그린다. node src-tauri/icons/sidebar.mjs
import { build } from 'esbuild'; import { execFileSync } from 'node:child_process'; import { mkdtempSync, writeFileSync, existsSync } from 'node:fs'; import { join } from 'node:path'; import { tmpdir } from 'node:os'; import { pathToFileURL } from 'node:url';
const W = 354, H = 579, t = mkdtempSync(join(tmpdir(), 'sidebar-')), root = new URL('../../', import.meta.url).pathname.slice(1);
const { outputFiles: [js] } = await build({ stdin: { contents: `import { Technyong } from './src/character/motion.js';
  const t = new Technyong({ height: 300, x: ${W / 2}, y: 440 }); document.querySelector('svg').append(t.node); for (let i = 0; i < 4; i++) t.update(0.016);`, resolveDir: root }, bundle: true, write: false, charset: 'utf8' });
writeFileSync(join(t, 'i.html'), `<meta charset="utf-8"><style>body{margin:0;background:#f7f7f8}svg{display:block}</style><svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"></svg><script>${js.text}</script>`);
const edge = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find(existsSync);
execFileSync(edge, ['--headless', '--disable-gpu', `--user-data-dir=${join(t, 'p')}`, '--hide-scrollbars', `--window-size=${W},${H}`, '--force-device-scale-factor=1', '--virtual-time-budget=1000', `--screenshot=${join(t, 'o.png')}`, pathToFileURL(join(t, 'i.html')).href], { stdio: 'ignore', timeout: 60000 });
console.log(join(t, 'o.png'));
