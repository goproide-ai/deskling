// 실제 바탕화면에서 파일 3개만 옮기고 모두 되돌린다. 나머지는 체크를 풀어 막는다. node app/real.check.mjs 장면폴더 바탕화면
import { spawn } from 'node:child_process'; import { mkdirSync, readFileSync, writeFileSync, existsSync, rmSync, readdirSync, statSync } from 'node:fs'; import { createHash } from 'node:crypto'; import { join } from 'node:path';
const [out, desk] = process.argv.slice(2), PORT = 9348, wait = (ms) => new Promise((r) => setTimeout(r, ms)); mkdirSync(out, { recursive: true }); if (!desk) throw Error('연습용 폴더를 적어야 합니다');
let bad = 0; const ok = (name, v) => { if (!v) bad++; console.log(v ? '통과' : '실패', name); };
const env = { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}`, TECHNYONG_HISTORY: join(out, 'history.jsonl'), TECHNYONG_LOG: join(out, 'log.txt'), TECHNYONG_CONSENT: join(out, 'consent.json') }; delete env.TECHNYONG_DO; delete env.TECHNYONG_ONLY; delete env.TECHNYONG_DESK; for (const f of ['history.jsonl', 'keep.json', 'folders.json']) rmSync(join(out, f), { force: true });
const answer = (agreed) => writeFileSync(env.TECHNYONG_CONSENT, JSON.stringify({ version: 4, agreed, at: 1798300000 })); answer(true);
const log = () => readFileSync(env.TECHNYONG_LOG, 'utf8'); let app, pages;
const run = (more) => { rmSync(env.TECHNYONG_LOG, { force: true }); pages = new Map(); app = spawn(process.env.EXE ?? 'src-tauri/target/release/Deskling.exe', { env: { ...env, ...more }, stdio: 'ignore' }); };
async function page(key) {
  for (let i = 0; i < 60; i++) {
    for (const t of await fetch(`http://127.0.0.1:${PORT}/json`).then((r) => r.json()).catch(() => [])) {
      if (t.type !== 'page' || [...pages.values()].some((p) => p.id === t.id)) continue;
      const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r) => { ws.onopen = r; }); let n = 0; const q = new Map(); ws.onmessage = (m) => { const d = JSON.parse(m.data); q.get(d.id)?.(d); };
      const send = (method, params = {}) => new Promise((r) => { q.set(++n, r); ws.send(JSON.stringify({ id: n, method, params })); });
      const js = async (expression) => { const r = (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result; if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text); return r.result.value; };
      for (let k = 0; k < 40 && !(await js('!!window.__TAURI__')); k++) await wait(50);
      pages.set(await js('window.__TAURI__.webviewWindow.getCurrentWebviewWindow().label'), { id: t.id, send, js, shot: async (f) => writeFileSync(join(out, f + '.png'), Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).result.data, 'base64')) });
    }
    if (pages.has(key)) return pages.get(key); await wait(150);
  }
  throw Error('창을 찾지 못함 ' + key);
}
const until = async (f, ms = 5000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await f()) return true; await wait(80); } return false; };
const see = () => readdirSync(desk, { withFileTypes: true }).filter((e) => e.isFile()).map((e) => { const p = join(desk, e.name), t = statSync(p); return `${e.name}|${t.size}|${t.mtimeMs}`; }).sort().join('\n'), sum = (p) => createHash('sha256').update(readFileSync(p)).digest('hex');
const read = (p, q) => p.js(`document.querySelector(${JSON.stringify(q)})?.textContent ?? ''`), dark = (p, on) => p.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: on ? 'dark' : 'light' }] });
const first = see(), dirs = readdirSync(desk).filter((n) => statSync(join(desk, n)).isDirectory()).sort().join(); let was = null, call = null;
try {
  run({ TECHNYONG_AUTO: '1' }); let s = await page('stage'); was = await s.js(`['auto', 'level', 'fast', 'lang'].map((k) => localStorage.getItem(k))`);
  await s.js(`(() => { localStorage.setItem('auto', 0); localStorage.setItem('level', 2); localStorage.setItem('fast', 1); localStorage.setItem('lang', 'ko'); location.reload(); })()`); await wait(1500);
  call = (c, a = {}) => s.js(`window.__TAURI__.core.invoke(${JSON.stringify(c)}, ${JSON.stringify(a)}).then((v) => v ?? null, (e) => '거절 ' + e)`); const emit = (e, v) => s.js(`window.__TAURI__.event.emit(${JSON.stringify(e)}, ${JSON.stringify(v ?? null)})`);
  const menu = log().match(/메뉴 문구 .*/g)?.at(-1) ?? ''; ok(menu, /메뉴 문구 정리 시작, AI로 정리 요청하기, 똑같은 파일, 옮긴 기록 보기, -, 알아서 정리하기, 정리하뇽 모드, 정리 수준, 폴더 이름 정하기, -/.test(menu));
  // 폴더 이름
  await call('panel', { which: 'folders' }); let f = await page('folders'); await until(async () => (await f.js(`document.querySelectorAll('input').length`)) === 6); await wait(300); await f.shot('1폴더 이름'); await dark(f, true); await wait(200); await f.shot('2어두운 폴더 이름'); await dark(f, false);
  const type = (i, v) => f.js(`(() => { const b = document.querySelectorAll('input')[${i}]; b.value = ${JSON.stringify(v)}; b.dispatchEvent(new Event('change')); })()`), names = async () => (await call('folder_names')).map((r) => `${r.folder}${r.custom ? '*' : ''}${r.exists ? '' : '?'}`).join();
  const n0 = await names(); console.log('처음 폴더', n0); await type(4, '묶음 자료'); ok('이름을 바꾸면 저장함', await until(async () => (await names()).includes('묶음 자료*?'))); await wait(200); await f.shot('3바꾼 이름'); await type(4, 'a/b'); ok('쓸 수 없는 이름은 알려 줌', await until(async () => (await read(f, 'footer .note')).includes('쓸 수 없는')));
  await f.js(`[...document.querySelectorAll('.folder button')].find((b) => !b.hidden).click()`); ok('처음 이름으로 돌아감', await until(async () => (await names()) === n0)); f.js(`window.__TAURI__.window.getCurrentWindow().close()`).catch(() => {}); await wait(500);
  // 정리 시작. 계획을 보고 하나만 확인한다
  await call('panel', { which: 'plan' }); const p = await page('plan'); await until(async () => (await p.js(`document.querySelectorAll('main label.row').length`)) > 3); await wait(300); await p.shot('4정리 시작'); await dark(p, true); await wait(200); await p.shot('5어두운 정리 시작'); await dark(p, false);
  const rows = (await call('tidy_plan', { level: 2 })).rows; console.log('옮길 수 있는 파일', rows.length, (await p.js(`[...document.querySelectorAll('.head .name')].map((e) => e.textContent).join(' / ')`)));
  await emit('tidy'); await wait(600); await p.js(`[...document.querySelectorAll('main .head input')].forEach((c) => { if (c.checked) c.click(); })`); await until(() => existsSync(join(out, 'keep.json')) && JSON.parse(readFileSync(join(out, 'keep.json'), 'utf8')).length === rows.length); ok('모두 체크를 풀면 저장함', JSON.parse(readFileSync(join(out, 'keep.json'), 'utf8')).length === rows.length);
  const small = rows.map((r) => r.name).filter((n) => statSync(join(desk, n)).size < 3e8).slice(0, 3), sums = small.map((n) => sum(join(desk, n))); if (small.length < 3) throw Error('시험할 파일이 모자람'); console.log('시험할 파일', small.join(' / '));
  await p.js(`[...document.querySelectorAll('main label.row')].find((r) => r.querySelector('.name').textContent === ${JSON.stringify(small[0])}).querySelector('input').click()`); await wait(200); const go = await read(p, '.go'); ok('확인 버튼: ' + go, go === '1개 옮기기'); ok('확인하기 전에는 그대로', see() === first);
  await p.js(`document.querySelector('.go').click()`); ok('확인한 파일을 옮김', await until(() => !existsSync(join(desk, small[0])), 25000)); await until(async () => (await call('tidy_progress')).left === 0, 10000); await wait(500); await p.shot('6옮긴 뒤'); p.js(`window.__TAURI__.window.getCurrentWindow().close()`).catch(() => {}); await wait(3500);
  ok('끄면 스스로 옮기지 않음', small.slice(1).every((n) => existsSync(join(desk, n))));
  // 알아서 정리하기
  await call('tidy_keep', { names: small.slice(1), on: false }); await emit('auto'); ok('켜면 묻지 않고 옮김', await until(() => small.every((n) => !existsSync(join(desk, n))), 40000)); await wait(4000);
  const h = (await call('tidy_history')).items; ok('정한 3개만 옮김', h.length === 3 && see().split('\n').length === first.split('\n').length - 3); ok('내용이 그대로임', small.every((n, i) => sum(join(desk, h.find((d) => d.name === n).folder, n)) === sums[i]));
  await emit('auto'); await wait(300); await call('tidy_undo', { ids: h.map((d) => d.id) }); ok('모두 되돌림', await until(async () => see() === first && (await call('tidy_progress')).left === 0, 45000)); await wait(1200);
} catch (e) { bad++; console.log('오류', e.message); } finally {
  // 중간에 멈췄어도 옮긴 파일은 모두 되돌린다
  try { if (see() !== first && call) { const h = (await call('tidy_history')).items.filter((d) => !d.undone); await call('tidy_undo', { ids: h.map((d) => d.id) }); await call('tidy_flush'); await wait(1500); } } catch (e) { console.log('되돌리기 오류', e.message); }
  try { const s = await page('stage'); await s.js(`(() => { const w = ${JSON.stringify(was)}; if (w) ['auto', 'level', 'fast', 'lang'].forEach((k, i) => w[i] === null ? localStorage.removeItem(k) : localStorage.setItem(k, w[i])); })()`); await wait(6000); } catch { /* 이미 꺼짐 */ } app.kill();
}
ok('바탕화면 파일이 처음과 같음', see() === first); ok('폴더도 처음과 같음', readdirSync(desk).filter((n) => statSync(join(desk, n)).isDirectory()).sort().join() === dirs);
await wait(400); console.log(log().split('\n').filter((l) => /오류|못함/.test(l)).join('\n')); console.log(bad ? `실패 ${bad}개` : '모두 통과'); process.exit(bad ? 1 : 0);
