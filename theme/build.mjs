// 사용: node theme/build.mjs <배경 그림>
import { build } from 'esbuild'; import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
const wall = 'data:image/jpeg;base64,' + readFileSync(process.argv[2]).toString('base64');
const r = await build({ entryPoints: ['theme/preview.js'], bundle: true, write: false, format: 'esm', charset: 'utf8', minify: true, define: { WALL: 'window.WALL' } });
mkdirSync('theme/dist', { recursive: true });
writeFileSync('theme/dist/icon-preview.html', readFileSync('theme/preview.html', 'utf8').replace('<!--SCRIPT-->', () => `<script>window.WALL=${JSON.stringify(wall)}</script><script type="module">${r.outputFiles[0].text.replace(/<\/script/g, '<\\/script')}</script>`));
