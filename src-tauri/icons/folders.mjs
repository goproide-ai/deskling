// 바탕화면 테마의 회색 폴더 그림을 SVG로 뽑는다. folders.py가 부른다
import { writeFileSync } from 'node:fs'; import { folder } from '../../theme/icons.js';
for (const m of ['', 'document', 'image', 'video', 'code', 'work']) writeFileSync(`${process.argv[2]}/${m || 'plain'}.html`, `<style>body{margin:0}svg{display:block;width:1024px;height:1024px}</style>${folder('dragon', m || null)}`);
