// 아이콘 자리 정돈을 실제 바탕화면에서 시험하고 처음 자리로 되돌린다. AI는 이 PC 안의 가짜 서버다. ICONS=단위 시험 실행 파일 KINDS=1이면 종류별로 모으기, KINDS=auto면 알아서 모으기 node app/spots.check.mjs 장면폴더 바탕화면
import { spawn, execFileSync } from 'node:child_process'; import { mkdirSync, readFileSync, writeFileSync, existsSync, rmSync, readdirSync, statSync } from 'node:fs'; import { join } from 'node:path'; import { createServer } from 'node:http';
const [out, desk] = process.argv.slice(2), PORT = 9351, KEY = 'sk-ant-' + 'test'.repeat(8), wait = (ms) => new Promise((r) => setTimeout(r, ms)); mkdirSync(out, { recursive: true }); if (!desk || !process.env.ICONS) throw Error('바탕화면과 ICONS를 적어야 합니다');
let bad = 0; const ok = (name, v, more) => { if (!v) bad++; console.log(v ? '통과' : '실패', name, v ? '' : more ?? ''); };
const tool = (name, env = {}) => execFileSync(process.env.ICONS, ['--ignored', '--exact', '--nocapture', 'tidy::tests::' + name], { env: { ...process.env, ...env }, encoding: 'utf8' });
const icons = () => new Map(tool('icons').split('\n').filter((l) => l.includes('@')).map((l) => { const [y, x, ...p] = l.slice(l.indexOf('@') + 1).trim().split('|').reverse(); return [p.reverse().join('|'), [+x, +y]]; }));
const raw = tool('icons'), first = icons(); if (first.size < 5) throw Error('아이콘을 읽지 못함'); const save = join(out, `icons-${Date.now()}.txt`); writeFileSync(save, raw);
const moved = (a, b) => [...a].filter(([k, p]) => { const q = b.get(k); return !q || q[0] !== p[0] || q[1] !== p[1]; }).map(([k, p]) => `${k.split('\\').at(-1)} ${p} ${b.get(k)}`);
const see = () => readdirSync(desk).sort().join('\n'), names = see();
let hits = [], reply = () => ({}); const AREA = { x: 0.387, y: 0.23, w: 0.232, h: 0.482 }, ALL = { x: 0, y: 0, w: 1, h: 1 };
const server = createServer(async (q, r) => {
  let body = ''; for await (const c of q) body += c; const send = (v) => { r.writeHead(200, { 'Content-Type': 'application/json' }); r.end(JSON.stringify(v)); };
  if (q.url.startsWith('/v1/models')) return send({ data: [] });
  const b = JSON.parse(body), c = b.messages[0].content, pic = Array.isArray(c) ? c.find((x) => x.type === 'image') : null, v = JSON.parse(Array.isArray(c) ? c.find((x) => x.type === 'text').text : c); hits.push({ v, pic, b });
  send({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ moves: [], need_wallpaper: false, sort: 'name', groups: [], pins: [], note: '가짜 서버가 만든 계획입니다.', ...reply(v, pic) }) }] });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const env = { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}`, TECHNYONG_HISTORY: join(out, 'history.jsonl'), TECHNYONG_LOG: join(out, 'log.txt'), TECHNYONG_CONSENT: join(out, 'consent.json'), TECHNYONG_AI: `http://127.0.0.1:${server.address().port}`, TECHNYONG_DRY: '1' }; for (const k of ['TECHNYONG_DO', 'TECHNYONG_ONLY', 'TECHNYONG_DESK', 'TECHNYONG_AUTO']) delete env[k]; for (const f of ['history.jsonl', 'keep.json', 'folders.json', 'spots.json', 'places.json', 'gathered.json', 'ai-test.bin', 'log.txt']) rmSync(join(out, f), { force: true });
if (process.env.KINDS === 'auto') env.TECHNYONG_AUTO = '1';
writeFileSync(env.TECHNYONG_CONSENT, JSON.stringify({ version: 4, agreed: true, at: 1798300000 }));
const pages = new Map(), app = spawn(process.env.EXE ?? 'src-tauri/target/release/Deskling.exe', { env, stdio: 'ignore' });
async function page(key) {
  for (let i = 0; i < 80; i++) {
    const all = await fetch(`http://127.0.0.1:${PORT}/json`).then((r) => r.json()).catch(() => []); for (const [k, p] of pages) if (!all.some((t) => t.id === p.id)) pages.delete(k);
    for (const t of all) {
      if (t.type !== 'page' || [...pages.values()].some((p) => p.id === t.id)) continue;
      const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r) => { ws.onopen = r; }); let n = 0; const q = new Map(); ws.onmessage = (m) => { const d = JSON.parse(m.data); q.get(d.id)?.(d); };
      const cdp = (method, params = {}) => new Promise((r) => { q.set(++n, r); ws.send(JSON.stringify({ id: n, method, params })); });
      const js = async (expression) => { const r = (await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result; if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text); return r.result.value; };
      for (let k = 0; k < 40 && !(await js('!!window.__TAURI__')); k++) await wait(50);
      pages.set(await js('window.__TAURI__.webviewWindow.getCurrentWebviewWindow().label'), { id: t.id, send: cdp, js, shot: async (f) => { await js('document.fonts.ready.then(() => 1)'); writeFileSync(join(out, f + '.png'), Buffer.from((await cdp('Page.captureScreenshot', { format: 'png' })).result.data, 'base64')); } });
    }
    if (pages.has(key)) return pages.get(key); await wait(150);
  }
  throw Error('창을 찾지 못함 ' + key);
}
const until = async (f, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await f()) return true; await wait(100); } return false; };
const text = (p) => p.js('document.body.innerText'), has = (p, x, ms) => until(async () => (await text(p)).includes(x), ms), click = async (p, name) => { const f = `[...document.querySelectorAll('button')].find((b) => b.textContent === ${JSON.stringify(name)} && !b.disabled)`; if (!(await until(() => p.js(`!!${f}`)))) throw Error('단추 없음 ' + name); await p.js(f + '.click()'); };
const apart = (m, w = 150, h = 188) => { const v = [...m.values()]; return v.every((a, i) => v.slice(i + 1).every((b) => Math.abs(a[0] - b[0]) >= w * 0.8 || Math.abs(a[1] - b[1]) >= h * 0.8)); };
const kind = (p) => (p.startsWith('::') ? 'system' : /\.(lnk|url)$/i.test(p) ? 'shortcut' : existsSync(p) && statSync(p).isDirectory() ? 'folder' : 'file'), BIN = [...first.keys()].find((k) => /645FF040/i.test(k));
let was = null, call = null; const mine = ['1.txt', '2.txt', '3.csv'].map((n) => `정리하뇽 시험 ${n}`); if (process.env.KINDS && mine.some((n) => existsSync(join(desk, n)))) throw Error('같은 이름의 파일이 이미 있음');
try {
  const s = await page('stage'); was = await s.js(`['auto', 'level', 'fast', 'lang'].map((k) => localStorage.getItem(k))`); await s.js(`(() => { localStorage.setItem('auto', 0); localStorage.setItem('level', 2); localStorage.setItem('fast', 1); localStorage.setItem('lang', 'ko'); location.reload(); })()`); await wait(1200);
  call = (c, a = {}) => s.js(`window.__TAURI__.core.invoke(${JSON.stringify(c)}, ${JSON.stringify(a)}).then((v) => v ?? null, (e) => '거절 ' + e)`);
  if (!process.env.KINDS) {
  await call('ai_agree', { on: true }); await call('ai_key', { which: 'claude', key: KEY }); await call('panel', { which: 'ai' }); const p = await page('ai'); await has(p, '정리 방법을 적으면');
  const ask = async (v) => { hits = []; await p.js(`(() => { const b = document.querySelector('textarea'); b.value = ${JSON.stringify(v)}; b.dispatchEvent(new Event('input')); })()`); await click(p, '계획 받기'); const w = await page('plan'); await has(w, 'AI에 요청'); await wait(300); return w; };
  // 1. 배경화면 창문과 휴지통
  reply = (v, pic) => (pic ? { groups: [{ what: 'folders', area: AREA, flow: 'rows' }], pins: [{ name: 'recycle_bin', spot: 'bottom_right' }] } : { need_wallpaper: true });
  let w = await ask('휴지통은 오른쪽 아래에 두고 나머지는 배경화면 창문에 폴더를 정렬시켜줘');
  ok('배경화면이 필요할 때만 그림을 붙여 다시 물음', hits.length === 2 && !hits[0].pic && hits[1].pic?.source.media_type === 'image/jpeg' && hits[1].v.wallpaper === 'attached'); writeFileSync(join(out, 'sent.jpg'), Buffer.from(hits[1].pic.source.data, 'base64'));
  ok('바로가기 이름과 경로를 보내지 않음', !/\.lnk|gopro|OneDrive/i.test(JSON.stringify(hits.map((h) => h.v)))); console.log('보낸 아이콘 정보', JSON.stringify(hits[0].v.desktop));
  await w.shot('1창문 계획'); ok('계획에 자리가 보임', (await w.js(`document.querySelectorAll('.sketch rect').length`)) > 20 && (await text(w)).includes('아이콘 자리')); ok('확인 전에는 그대로', moved(first, icons()).length === 0); const c = { placed: +(await text(w)).match(/(\d+)개는 정한 곳에/)[1] }; const t0 = Date.now(); await click(w, '자리 맞추기'); ok('자리를 맞췄다고 알림', await has(w, '자리를 맞췄습니다', 20000), await text(w)); console.log('걸린 시간', Date.now() - t0, 'ms'); await w.shot('2맞춘 뒤');
  let now = icons(); const b = now.get(BIN), inside = [...now].filter(([k, [x, y]]) => kind(k) === 'folder' && x >= AREA.x * 2880 - 2 && y >= AREA.y * 1800 - 2 && x + 96 <= (AREA.x + AREA.w) * 2880 + 2 && y + 96 <= (AREA.y + AREA.h) * 1800 + 2).length;
  ok('휴지통이 오른쪽 아래에 있음', b[0] > 2550 && b[1] > 1300, b); ok(`폴더 ${c.placed}개가 창문 안에 있음`, c.placed > 0 && inside === c.placed, `${inside} / ${c.placed}`); ok('겹치지 않고 모두 남아 있음', now.size === first.size && apart(now)); ok('파일은 그대로', see() === names); if (process.env.GRAB) execFileSync('powershell', ['-NoProfile', '-File', process.env.GRAB, '0', '0', '2880', '1800', join(out, '바탕화면1.png')]);
  await call('panel', { which: 'history' }); const h = await page('history'); ok('기록에 자리 정돈이 있음', await has(h, '마지막 자리 정돈')); await h.shot('3기록'); await click(h, '자리 되돌리기'); await until(async () => !(await text(h)).includes('마지막 자리 정돈'), 15000); let d = moved(first, icons()); ok('모두 처음 자리로 돌아옴', d.length === 0, d.slice(0, 5));
  // 2. 숫자 이름 그림을 폴더에 넣고 폴더를 먼저 정렬
  const TO = existsSync(join(desk, '2027')) ? '정리하뇽 2027 시험' : '2027'; let pics = []; reply = (v) => { pics = v.files.filter((f) => /^\d+\.(png|jpe?g)$/i.test(f.name)); return { moves: pics.map((f) => ({ id: f.id, folder: TO })), groups: [{ what: 'folders', area: ALL, flow: 'columns' }, { what: 'rest', area: ALL, flow: 'columns' }] }; };
  w = await ask('숫자로 된 이미지들을 2027 폴더로 옮기고 폴더 먼저, 파일은 그다음에 정렬해줘'); await w.shot('4옮기고 정렬'); console.log('옮길 그림', pics.length); ok('그림을 다시 보내지 않음', hits.length === 1 && !hits[0].pic); await click(w, `${pics.length}개 옮기고 자리 맞추기`); await until(async () => (await call('tidy_progress')).moved > 0, 15000); await call('tidy_flush');
  ok('옮긴 뒤에 자리를 맞춤', await has(w, '자리도 맞췄습니다', 30000), await text(w)); await w.shot('5모두 끝'); ok('그림이 폴더에 들어감', pics.every((f) => existsSync(join(desk, TO, f.name)) && !existsSync(join(desk, f.name))));
  now = icons(); const order = [...now].filter(([, [x, y]]) => y >= 0 && x >= 0).sort((a, b) => a[1][0] - b[1][0] || a[1][1] - b[1][1]).map(([k]) => kind(k)), lastF = order.lastIndexOf('folder'), firstO = order.findIndex((k) => k !== 'folder'); ok('폴더가 모두 앞에 있음', lastF < firstO, `${lastF} ${firstO}`); ok('겹치지 않음', apart(now)); if (process.env.GRAB) execFileSync('powershell', ['-NoProfile', '-File', process.env.GRAB, '0', '0', '2880', '1800', join(out, '바탕화면2.png')]);
  await call('tidy_undo', { ids: (await call('tidy_history')).items.map((x) => x.id) }); await call('tidy_flush'); ok('파일을 되돌림', await until(async () => see() === names && (await call('tidy_progress')).left === 0, 30000)); await wait(1500); const u = await call('spots_undo'); d = moved(first, icons()); ok('자리도 되돌림', u === null && d.length === 0, [u, ...d.slice(0, 5)]);
  // 3. 정리 수준의 자리만 정돈
  await call('panel', { which: 'plan' }); w = await page('plan'); await s.js(`localStorage.setItem('level', 1)`); await w.js(`localStorage.setItem('level', 1); location.reload()`); await wait(800); ok('자리만 정돈 계획', await has(w, '파일은 두고 아이콘 자리만')); await w.shot('6자리만'); await w.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] }); await wait(200); await w.shot('7밝은 자리만'); await click(w, '자리 맞추기'); ok('자리만 정돈함', await has(w, '자리를 맞췄습니다', 20000)); now = icons(); ok('기본 아이콘이 맨 앞', now.get(BIN)[0] < 200 && apart(now), now.get(BIN)); ok('두 번 되돌리기는 거절', (await call('spots_undo')) === null && String(await call('spots_undo')).includes('되돌릴 자리 기록이')); d = moved(first, icons()); ok('마지막에도 처음 자리', d.length === 0, d.slice(0, 5));
  } else if (process.env.KINDS === 'auto') { // 있는 파일을 스스로 모으고, 새 파일은 그 하나만 같은 종류 옆에 둔다
    const age = (n) => execFileSync('powershell', ['-NoProfile', '-Command', `$f = Get-Item -LiteralPath '${join(desk, n)}'; $f.CreationTime = $f.LastWriteTime = (Get-Date).AddMinutes(-5)`]), pos = (m, n) => [...m].find(([k]) => k.endsWith('\\' + n))?.[1], go = () => call('tidy_auto', { level: 4 });
    writeFileSync(join(desk, mine[0]), '시험용'); age(mine[0]); await wait(2000); ok('꺼져 있으면 기다림', (await go()) === 'wait'); await call('mark_auto', { on: true }); await call('tidy_place', { what: '*', at: [0.8, 0.5] }); ok('켜면 스스로 모음', (await go()) === 'set'); await wait(500); const a = icons(); ok('한 번 모은 뒤에는 쉼', (await go()) === 'none');
    writeFileSync(join(desk, mine[1]), '시험용'); await wait(2000); ok('방금 생긴 파일은 1분 기다림', (await go()) === 'none'); age(mine[1]); const b = icons(); ok('1분이 지나면 모음', (await go()) === 'set'); await wait(500); const c = icons(), m = moved(b, c), [p, q] = [pos(c, mine[0]), pos(c, mine[1])]; ok('새 파일 하나만 움직임', m.length === 1 && m[0].startsWith(mine[1]), m); ok('같은 종류 바로 옆', Math.abs(p[0] - q[0]) <= 160 && Math.abs(p[1] - q[1]) <= 200, [p, q]); ok('처음 모은 파일은 정한 자리 근처', pos(a, mine[0])[0] > 1500, pos(a, mine[0])); await call('mark_auto', { on: false });
  } else { // KINDS=1이면 종류별로 모으기를 시험한다. 시험용 파일 3개를 만들었다가 지운다
    for (const n of mine) writeFileSync(join(desk, n), '시험용'); await wait(2500); const before = icons();
    await s.js(`localStorage.setItem('level', 4)`); await call('panel', { which: 'plan' }); const w = await page('plan'); ok('종류별 계획', await has(w, '종류별로 모읍니다')); await wait(400); await w.shot('8종류');
    const list = await w.js(`[...document.querySelectorAll('main label.row .name')].map((e) => e.textContent)`), loose = readdirSync(desk, { withFileTypes: true }).filter((f) => f.isFile() && !/^~\$|^\.|\.(lnk|url|ini)$/i.test(f.name)).map((f) => f.name); console.log('모을 파일', list.join(' / '));
    ok('날짜와 상관없이 모든 파일이 들어 있음', loose.length === list.length && loose.every((n) => list.includes(n)), loose);
    const tap = (x, y) => w.js(`(() => { const r = document.querySelector('.map').getBoundingClientRect(); document.querySelector('.map').dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: r.left + r.width * ${x}, clientY: r.top + r.height * ${y} })); })()`), marks = () => w.js(`[...document.querySelectorAll('.map .new')].map((r) => [+r.getAttribute('x'), +r.getAttribute('y')])`);
    const m0 = JSON.stringify(await marks()); await tap(0.8, 0.5); ok('누르면 그림이 바뀜', await until(async () => JSON.stringify(await marks()) !== m0)); await w.shot('8누른 뒤');
    const shape = () => w.js(`document.querySelector('.map + .row .name').textContent`), seen = [[await shape(), JSON.stringify(await marks())]]; await wait(300);
    for (let i = 0; i < 6; i++) { const was = seen.at(-1)[1]; await tap(0.8, 0.5); if (!(await until(async () => JSON.stringify(await marks()) !== was, 4000))) break; await wait(300); const now = [await shape(), JSON.stringify(await marks())]; if (now[0] === seen[0][0]) { seen.push(now); break; } seen.push(now); await w.shot('8배열 ' + now[0]); }
    ok('같은 자리를 다시 누르면 배열이 바뀜', new Set(seen.map((x) => x[1])).size >= 4, seen.map((x) => x[0])); ok('한 바퀴 돌면 처음 배열', seen.length > 4 && seen.at(-1)[1] === seen[0][1], seen.map((x) => x[0])); console.log('배열', seen.map((x) => x[0]).join(' > '));
    for (let i = 0; i < 5 && (await shape()) !== '종류마다 세로줄'; i++) { const was = await shape(); await click(w, '배열 바꾸기'); await until(async () => (await shape()) !== was, 4000); await wait(300); } ok('단추로도 바뀜', (await shape()) === '종류마다 세로줄', await shape());
    await w.js(`[...document.querySelectorAll('.kinds label')].find((l) => l.textContent.startsWith('텍스트')).querySelector('input').click()`); ok('고른 종류만 칠함', (await marks()).length === list.filter((n) => /\.(txt|md)$/i.test(n)).length); await tap(0.08, 0.9); ok('한 종류만 따로 옮김', await until(async () => (await marks())[0]?.[0] < 900)); await w.shot('8따로');
    const off = mine[2]; await w.js(`[...document.querySelectorAll('main label.row')].find((l) => l.textContent.includes(${JSON.stringify(off)})).querySelector('input').click()`); ok('체크를 풀면 하나 줄어듦', await has(w, `파일 ${list.length - 1}개를`));
    ok('확인 전에는 그대로', moved(before, icons()).length === 0); await click(w, '이 자리에 모으기'); ok('모았다고 알림', await has(w, '자리를 맞췄습니다', 20000), await text(w)); const now = icons(), file = (k) => list.includes(k.split('\\').at(-1)) && !k.endsWith(off), pos = (n) => [...now].find(([k]) => k.endsWith('\\' + n))?.[1];
    const other = moved(new Map([...before].filter(([k]) => !file(k))), now); ok('폴더, 바로가기, 체크를 푼 파일은 제자리', !other.length, other.slice(0, 5)); console.log('모은 자리', JSON.stringify([...now].filter(([k]) => file(k)).map(([k, p]) => [k.split('\\').at(-1), ...p]))); ok('겹치지 않음', [...now].filter(([k]) => file(k)).every(([k, a]) => [...now].every(([q, b]) => q === k || Math.abs(a[0] - b[0]) >= 120 || Math.abs(a[1] - b[1]) >= 150)));
    const pdf = list.filter((n) => /\.pdf$/i.test(n)).map(pos); ok('같은 종류는 한 줄에 섬', new Set(pdf.map((p) => p[0])).size <= 1, pdf); ok('종류마다 정한 자리에 있음', pos(mine[0])[0] < 900 && pdf.every((p) => p[0] > 1700), [pos(mine[0]), pdf]);
    await w.shot('9모은 뒤'); if (process.env.GRAB) execFileSync('powershell', ['-NoProfile', '-File', process.env.GRAB, '0', '0', '2880', '1800', join(out, '바탕화면.png')]);
    await click(w, '자리 다시 정하기'); ok('이어서 다시 정할 수 있음', await has(w, '원하는 자리를 누르세요')); await click(w, '빈 쪽으로 되돌리기'); ok('정한 자리를 지움', await until(async () => !(await text(w)).includes('빈 쪽으로 되돌리기')));
    ok('자리를 되돌림', (await call('spots_undo')) === null); await wait(800); const d = moved(first, icons()); ok('처음 자리로 돌아옴', !d.length, d.slice(0, 5));
  }
} catch (e) { bad++; console.log('오류', e.message); } finally {
  for (const n of mine) rmSync(join(desk, n), { force: true });
  try { if (see() !== names && call) { await call('tidy_undo', { ids: (await call('tidy_history')).items.filter((x) => !x.undone).map((x) => x.id) }); await call('tidy_flush'); await until(() => see() === names, 15000); } } catch (e) { console.log('되돌리기 오류', e.message); }
  try { const s = await page('stage'); await s.js(`(() => { const w = ${JSON.stringify(was)}; if (w) ['auto', 'level', 'fast', 'lang'].forEach((k, i) => w[i] === null ? localStorage.removeItem(k) : localStorage.setItem(k, w[i])); })()`); await wait(6000); } catch { /* 이미 꺼짐 */ } app.kill(); server.close(); server.closeAllConnections();
}
if (moved(first, icons()).length) { console.log('따로 저장한 자리로 되돌림'); for (let i = 0; i < 3 && moved(first, icons()).length; i++) { tool('put_back', { ICONS: save }); await wait(500); } }
const ghost = [...icons().keys()].filter((k) => !first.has(k)); ok('없는 파일의 아이콘이 남지 않음', !ghost.length, ghost); const end = moved(first, icons()); ok('바탕화면이 처음과 같음', see() === names && end.length === 0, end.slice(0, 5)); console.log(readFileSync(env.TECHNYONG_LOG, 'utf8').split('\n').filter((l) => /오류|못함|자리 /.test(l)).join('\n')); console.log(bad ? `실패 ${bad}개` : '모두 통과'); process.exit(bad ? 1 : 0);
