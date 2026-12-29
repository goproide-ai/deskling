// 폴더 합치기를 연습용 폴더와 이 PC 안의 가짜 서버로 끝까지 시험한다. 실제 바탕화면은 건드리지 않는다. node app/merge.check.mjs 장면폴더 연습용폴더/desk
import { spawn } from 'node:child_process'; import { mkdirSync, readFileSync, writeFileSync, existsSync, rmSync, readdirSync, statSync, openSync, closeSync } from 'node:fs'; import { join } from 'node:path'; import { createServer } from 'node:http';
const [out, desk] = process.argv.slice(2), PORT = 9351, wait = (ms) => new Promise((r) => setTimeout(r, ms)); mkdirSync(out, { recursive: true }); if (!existsSync(join(desk ?? '', '../연습용.txt'))) throw Error('연습용 폴더가 아닙니다');
let bad = 0, sent = null, reply = {}; const ok = (n, v, more) => { if (!v) bad++; console.log(v ? '통과' : '실패', n, v ? '' : more ?? ''); }, KEY = 'sk-ant-' + 'test'.repeat(8);
const server = createServer(async (q, r) => { let b = ''; for await (const c of q) b += c; r.setHeader('Content-Type', 'application/json'); if (q.url.startsWith('/v1/models')) return r.end('{"data":[]}'); const v = JSON.parse(b); sent = { v, ask: JSON.parse(v.messages[0].content) }; r.end(JSON.stringify({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(reply) }] })); });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
for (const n of ['논문', '학회', '특강', '수상', '장관상']) { mkdirSync(join(desk, n, '안쪽'), { recursive: true }); writeFileSync(join(desk, n, '안쪽', n + '.txt'), n); }
const env = { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}`, TECHNYONG_DESK: desk, TECHNYONG_HISTORY: join(out, 'history.jsonl'), TECHNYONG_LOG: join(out, 'log.txt'), TECHNYONG_CONSENT: join(out, 'consent.json'), TECHNYONG_AI: `http://127.0.0.1:${server.address().port}`, TECHNYONG_DRY: '1', TECHNYONG_DIM: '1' }; for (const k of ['TECHNYONG_DO', 'TECHNYONG_ONLY', 'TECHNYONG_AUTO']) delete env[k];
for (const f of ['history.jsonl', 'keep.json', 'ai-test.bin', 'log.txt']) rmSync(join(out, f), { force: true }); writeFileSync(env.TECHNYONG_CONSENT, JSON.stringify({ version: 4, agreed: true, at: 1798300000 }));
const app = spawn(process.env.EXE ?? 'src-tauri/target/release/Deskling.exe', { env, stdio: 'ignore' }), pages = new Map();
async function page(key) {
  for (let i = 0; i < 60; i++) {
    for (const t of await fetch(`http://127.0.0.1:${PORT}/json`).then((r) => r.json()).catch(() => [])) {
      if (t.type !== 'page' || [...pages.values()].some((p) => p.id === t.id)) continue;
      const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r) => { ws.onopen = r; }); let n = 0; const q = new Map(); ws.onmessage = (m) => { const d = JSON.parse(m.data); q.get(d.id)?.(d); };
      const cdp = (method, params = {}) => new Promise((r) => { q.set(++n, r); ws.send(JSON.stringify({ id: n, method, params })); }), js = async (e) => { const r = (await cdp('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true })).result; if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text); return r.result.value; };
      for (let k = 0; k < 40 && !(await js('!!window.__TAURI__')); k++) await wait(50);
      pages.set(await js('window.__TAURI__.webviewWindow.getCurrentWebviewWindow().label'), { id: t.id, js, cdp, shot: async (f) => { await js('document.fonts.ready.then(() => 1)'); await wait(200); writeFileSync(join(out, f + '.png'), Buffer.from((await cdp('Page.captureScreenshot', { format: 'png' })).result.data, 'base64')); } });
    }
    if (pages.has(key)) return pages.get(key); await wait(150);
  }
  throw Error('창을 찾지 못함 ' + key);
}
const until = async (f, ms = 6000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await f()) return true; await wait(80); } return false; };
const see = (d = desk) => readdirSync(d, { withFileTypes: true }).flatMap((e) => { const p = join(d, e.name); return e.isDirectory() ? [p, ...see(p)] : [`${p}|${statSync(p).size}|${statSync(p).mtimeMs}`]; }).sort();
const first = see().join('\n'), tops = () => readdirSync(desk, { withFileTypes: true }).filter((e) => e.isDirectory()).length; let was = null;
try {
  const s = await page('stage'); was = await s.js(`['auto', 'level', 'fast', 'lang'].map((k) => localStorage.getItem(k))`);
  await s.js(`(() => { localStorage.setItem('auto', 0); localStorage.setItem('level', 2); localStorage.setItem('fast', 1); localStorage.setItem('lang', 'ko'); location.reload(); })()`); await wait(1500);
  const call = (c, a = {}) => s.js(`window.__TAURI__.core.invoke(${JSON.stringify(c)}, ${JSON.stringify(a)}).then((v) => v ?? null, (e) => '거절 ' + e)`), idle = () => until(async () => (await call('tidy_progress')).left === 0, 45000);
  await call('ai_agree', { on: true }); await call('ai_key', { which: 'claude', key: KEY }); await call('panel', { which: 'ai' }); const p = await page('ai'); await until(() => p.js(`!!document.querySelector('textarea')`));
  // 엉뚱한 답을 섞는다: 돌고 도는 답, 없는 폴더, 바깥
  const good = [['논문', '연구'], ['학회', '연구'], ['장관상', '수상'], ['특강', '강의']]; reply = { moves: [], merges: [...good, ['수상', '장관상'], ['강의', '논문'], ['없는 폴더', '연구'], ['Image', '../밖'], ['Image', 'Image']].map(([folder, into]) => ({ folder, into })), note: '비슷한 폴더를 묶었습니다.' };
  const n0 = tops(); ok('예시에 합치기가 있음', await p.js(`[...document.querySelectorAll('.try button')].some((b) => b.textContent.includes('합쳐서'))`)); await p.js(`(() => { const b = document.querySelector('textarea'); b.value = '바탕화면 폴더를 6개로 병합해줘'; b.oninput(); document.querySelector('.go').click(); })()`);
  const w = await page('plan'), text = () => w.js('document.body.innerText'); ok('계획 제목', await until(async () => (await text()).includes('폴더 4개를 폴더 3곳에 합칩니다')), await text()); ok('AI 창이 폴더 수를 알림', await until(async () => (await p.js('document.body.innerText')).includes('폴더 4개의 계획을 받았습니다'))); await p.shot('1요청'); await w.shot('2계획');
  await w.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] }); await w.shot('3밝은 계획'); await w.cdp('Emulation.setEmulatedMedia', { features: [] });
  ok('폴더 이름만 보내고 안의 파일은 보내지 않음', sent.ask.folders.includes('논문') && !JSON.stringify(sent.v).includes('논문.txt') && !!sent.v.output_config.format.schema.properties.merges); ok('남는 폴더 수', (await text()).includes(`${n0}개 → ${n0 - 3}개`), await text()); ok('화면이 옆으로 넘치지 않음', await w.js('document.documentElement.scrollWidth <= innerWidth')); ok('확인 전에는 그대로', see().join('\n') === first);
  // 특강은 체크를 푼다
  await w.js(`[...document.querySelectorAll('label.row')].find((r) => r.querySelector('.name').textContent === '특강').querySelector('input').click()`); ok('체크를 풀면 수가 바뀜', (await text()).includes(`${n0}개 → ${n0 - 2}개`) && (await w.js(`document.querySelector('.go').textContent`)) === '폴더 3개 합치기'); await w.js(`document.querySelector('.go').click()`); await wait(400); await idle();
  ok('고른 것만 폴더째 합침', ['연구/논문/안쪽/논문.txt', '연구/학회/안쪽/학회.txt', '수상/장관상/안쪽/장관상.txt', '특강/안쪽/특강.txt'].every((f) => existsSync(join(desk, f))) && !existsSync(join(desk, '논문')) && tops() === n0 - 2);
  ok('끝나면 알림', await until(async () => (await text()).includes('폴더 3개를 합쳤습니다')), await text()); await w.shot('4합친 뒤'); await call('panel', { which: 'history' }); const h = await page('history'); ok('기록에 폴더로 남음', await until(async () => (await h.js('document.body.innerText')).includes('폴더 · 바탕화면 → 연구'))); await h.shot('5기록');
  // 하나만 되돌리고, 나머지를 되돌린다
  const list = (await call('tidy_history')).items; await call('tidy_undo', { ids: [list.find((d) => d.name === '장관상').id] }); await wait(300); await idle(); ok('하나만 되돌림', existsSync(join(desk, '장관상/안쪽/장관상.txt')) && existsSync(join(desk, '연구/논문')));
  await h.js(`[...document.querySelectorAll('button')].find((b) => b.textContent.includes('모두 되돌리기')).click()`); await wait(300); await idle(); ok('모두 되돌리면 처음과 같음', await until(() => see().join('\n') === first, 5000)); await h.shot('6되돌린 뒤');
  // 안의 파일이 열려 있으면 그대로 둔다
  const fd = openSync(join(desk, '논문/안쪽/논문.txt'), 'r'); reply = { moves: [], merges: [{ folder: '논문', into: '연구' }], note: '' }; await call('ai_ask', { request: '합쳐줘' }); await until(async () => (await text()).includes('폴더 1개를 폴더 1곳에')); await w.js(`document.querySelector('.go').click()`); await wait(400); await idle(); await wait(500); ok('열린 파일이 든 폴더는 두고 까닭을 알림', see().join('\n') === first && (await text()).includes('안의 파일이 열려 있는지') && !(await text()).includes('언제든 되돌릴'), await text()); closeSync(fd); await w.shot('7열려 있음');
  await call('set_lang', { en: true }); await call('ai_ask', { request: 'merge' }); ok('영어 화면', await until(async () => (await text()).includes('Merge 1 folder'))); await w.shot('8영어'); await call('set_lang', { en: false }); await call('plan_usual'); await call('ai_forget', { which: 'claude' });
} catch (e) { bad++; console.log('오류', e.message); } finally {
  try { const s = await page('stage'); await s.js(`(() => { const w = ${JSON.stringify(was)}; if (w) ['auto', 'level', 'fast', 'lang'].forEach((k, i) => w[i] === null ? localStorage.removeItem(k) : localStorage.setItem(k, w[i])); })()`); await wait(6000); } catch { /* 이미 꺼짐 */ } app.kill(); server.close(); server.closeAllConnections();
}
ok('연습용 폴더가 처음과 같음', see().join('\n') === first); console.log(readFileSync(join(out, 'log.txt'), 'utf8').split('\n').filter((l) => /오류/.test(l)).join('\n')); console.log(bad ? `실패 ${bad}개` : '모두 통과'); process.exit(bad ? 1 : 0);
