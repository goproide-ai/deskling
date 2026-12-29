// 똑같은 파일 창을 연습용 폴더와 가짜 휴지통으로 눌러 본다. node app/dupes.check.mjs 장면폴더 연습폴더
import { spawn, execFileSync } from 'node:child_process'; import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync, openSync, closeSync, existsSync, rmSync } from 'node:fs'; import { join } from 'node:path';
const [out, desk] = process.argv.slice(2), PORT = 9341, wait = (ms) => new Promise((r) => setTimeout(r, ms)); mkdirSync(out, { recursive: true });
const tree = (d) => readdirSync(d, { recursive: true }).map(String).sort().map((f) => `${f}|${statSync(join(d, f)).isDirectory() ? '' : readFileSync(join(d, f), 'utf8')}`).join('\n');
let bad = 0; const ok = (name, v) => { if (!v) bad++; console.log(v ? '통과' : '실패', name); };
const env = { ...process.env, TECHNYONG_DIM: '1', WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}`, TECHNYONG_DO: 'wait:200', TECHNYONG_LOG: join(out, 'log.txt') }; rmSync(env.TECHNYONG_LOG, { force: true }); if (desk) env.TECHNYONG_DESK = desk; else { delete env.TECHNYONG_DESK; env.TECHNYONG_ONLY = '?'; env.TECHNYONG_HISTORY = join(out, 'history.jsonl'); }
env.TECHNYONG_CONSENT = join(out, 'consent.json'); writeFileSync(env.TECHNYONG_CONSENT, JSON.stringify({ version: 4, agreed: true, at: 1798300000 })); // 사용자의 답은 건드리지 않는다
env.TECHNYONG_SKIN = join(out, 'state'); env.TECHNYONG_BIN = join(out, 'bin'); for (const d of [env.TECHNYONG_SKIN, env.TECHNYONG_BIN]) { rmSync(d, { recursive: true, force: true }); mkdirSync(d); }
writeFileSync(join(env.TECHNYONG_SKIN, 'daily.json'), JSON.stringify({ on: true, last: 0 }));
for (const [n, s] of [['안내문.txt', '같은 내용'], ['안내문 (1).txt', '같은 내용'], ['안내문 - 복사본.txt', '같은 내용'], ['비슷한 글.txt', '다른 내용'], ['정리한 글.txt', '폴더에도 있음'], ['Document/정리한 글.txt', '폴더에도 있음']]) writeFileSync(join(desk, n), s);
execFileSync('powershell', ['-NoProfile', '-Command', `Get-ChildItem -LiteralPath '${desk}' -File -Recurse | % { $_.CreationTime = (Get-Date).AddDays(-9); $_.LastWriteTime = (Get-Date).AddDays(-9) }`]); writeFileSync(join(desk, '방금 만든 사본.txt'), '같은 내용');
const app = spawn(process.env.EXE ?? 'src-tauri/target/release/Deskling.exe', { env, stdio: 'ignore' });
const pages = new Map();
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
const click = (p, text, i = 0) => p.js(`(() => { const b = [...document.querySelectorAll('button,label')].filter((e) => e.textContent.includes(${JSON.stringify(text)}))[${i}]; if (!b || b.disabled) return false; b.click(); return true; })()`);
const read = (p, s) => p.js(`document.querySelector(${JSON.stringify(s)}).textContent`);
const until = async (f, ms = 5000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await f()) return true; await wait(80); } return false; };
const dark = (p, on) => p.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: on ? 'dark' : 'light' }] });
try {
  const stage = await page('stage'), names = () => readdirSync(desk, { recursive: true }).map(String).sort().join('\n'), before = names();
  ok('하루에 한 번 찾아 말로 알림', await until(async () => (await read(stage, '.say')).includes('찾았다뇽'), 15000)); console.log(await read(stage, '.say'));
  const day = JSON.parse(readFileSync(join(env.TECHNYONG_SKIN, 'daily.json'), 'utf8')); ok('확인한 시각을 적음', day.on && Date.now() / 1000 - day.last < 60); ok('알리기만 하고 보내지 않음', names() === before);
  await stage.js(`(() => { const b = document.querySelector('.body'); b.setPointerCapture = () => {}; for (const t of ['pointerdown', 'pointerup']) b.dispatchEvent(new PointerEvent(t, { button: 0, bubbles: true })); })()`);
  const p = await page('dupes'); ok('누르면 목록이 열림', await until(async () => (await read(p, 'h1')).includes('더 있습니다'))); await dark(p, false); await wait(300); await p.shot('1목록'); console.log(await read(p, 'h1'), '|', await read(p, 'main'));
  const list = await p.js(`[...document.querySelectorAll('label.row .name')].map((e) => e.textContent).join('|')`); ok('사본만 고르고 원본과 방금 만든 파일은 뺌: ' + list, list === ['안내문 (1).txt', '안내문 - 복사본.txt', '정리한 글.txt'].join('|'));
  await dark(p, true); await wait(200); await p.shot('2어두운 화면'); await dark(p, false);
  rmSync(join(desk, '방금 만든 사본.txt')); await stage.js(`window.__TAURI__.core.invoke('panel', { which: 'dupes' })`); await until(async () => (await p.js(`document.querySelectorAll('label.row').length`)) === 3); await wait(200); await p.shot('3새 목록');
  ok('체크를 풀면 줄어듦', (await click(p, '안내문 - 복사본')) && (await read(p, 'button.go')).includes('2개')); ok('휴지통으로 보냄', await click(p, '휴지통으로')); await until(async () => (await read(p, 'h1')).includes('보냈습니다')); await wait(200); await p.shot('4보냄');
  ok('남긴 사본은 체크가 풀려 있음', await p.js(`[...document.querySelectorAll('label.row input')].every((e) => !e.checked) && document.querySelector('button.go').offsetParent === null`));
  const bin = readdirSync(env.TECHNYONG_BIN).sort().join('|'); ok('고른 2개만 보냄: ' + bin, bin === ['안내문 (1).txt', '정리한 글.txt'].sort().join('|')); ok('원본과 체크를 푼 사본은 그대로', ['안내문.txt', '안내문 - 복사본.txt', 'Document/정리한 글.txt', '비슷한 글.txt'].every((n) => existsSync(join(desk, n))));
  const r = await p.js(`(async () => { const i = window.__TAURI__.core.invoke, f = await i('dupes_find'); await i('dupes_find'); return await i('dupes_bin', { id: f.id, picks: [0] }).catch(String); })()`); ok('지난 목록으로는 보내지 않음', String(r).includes('목록이 바뀌었습니다'));
  writeFileSync(env.TECHNYONG_CONSENT, JSON.stringify({ version: 4, agreed: false, at: 1 })); const q = await p.js(`(async () => { const i = window.__TAURI__.core.invoke, f = await i('dupes_find'); return f.rows.length + ' ' + await i('dupes_bin', { id: f.id, picks: [] }).catch(String); })()`); ok('동의하지 않으면 찾지도 보내지도 않음', q.startsWith('0 동의하기 전'));
} catch (e) { bad++; console.log('오류', e.message); } finally { app.kill(); }
await wait(400); console.log(readFileSync(env.TECHNYONG_LOG, 'utf8').split('\n').filter((l) => /오류|못함/.test(l)).join('\n')); console.log(bad ? `실패 ${bad}개` : '모두 통과'); process.exit(bad ? 1 : 0);
