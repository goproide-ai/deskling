import { build } from 'esbuild'; import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
const r = await build({ entryPoints: ['preview/main.js'], bundle: true, write: false, format: 'iife', charset: 'utf8', minify: true });
mkdirSync('preview/dist', { recursive: true });
writeFileSync('preview/dist/motion-preview.html', readFileSync('preview/index.html', 'utf8').replace('<!--SCRIPT-->', () => `<script>${r.outputFiles[0].text.replace(/<\/script/g, '<\\/script')}</script>`));
