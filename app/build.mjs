import { build } from 'esbuild'; import { copyFileSync, cpSync } from 'node:fs';
await build({ entryPoints: ['app/main.js', 'app/panel.js', 'app/board.js'], bundle: true, format: 'esm', charset: 'utf8', minify: true, outdir: 'app/dist' });
for (const f of ['index.html', 'panel.html', 'board.html']) copyFileSync(`app/${f}`, `app/dist/${f}`);
cpSync('app/fonts', 'app/dist/fonts', { recursive: true });
