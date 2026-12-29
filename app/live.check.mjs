// 실제 바탕화면에서 지정한 파일 하나만 옮기고 되돌린다. node app/live.check.mjs 장면폴더 바탕화면 파일이름
import { spawn } from 'node:child_process'; import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync, openSync, closeSync, existsSync, rmSync } from 'node:fs'; import { join } from 'node:path'; import { createHash } from 'node:crypto';
const [out, desk, file, level = '2'] = process.argv.slice(2), PORT = 9341, wait = (ms) => new Promise((r) => setTimeout(r, ms)); mkdirSync(out, { recursive: true });
const tree = (d) => readdirSync(d, { recursive: true }).map(String).sort().map((f) => `${f}|${statSync(join(d, f)).isDirectory() ? '' : readFileSync(join(d, f), 'utf8')}`).join('\n');
let bad = 0; const ok = (name, v) => { if (!v) bad++; console.log(v ? '통과' : '실패', name); };
const env = { ...process.env, TECHNYONG_DIM: '1', WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}`, TECHNYONG_DO: 'wait:200', TECHNYONG_LOG: join(out, 'log.txt') }; rmSync(env.TECHNYONG_LOG, { force: true }); delete env.TECHNYONG_DESK; env.TECHNYONG_ONLY = file; env.TECHNYONG_HISTORY = join(out, 'history.jsonl'); rmSync(env.TECHNYONG_HISTORY, { force: true });
env.TECHNYONG_CONSENT = join(out, 'consent.json'); writeFileSync(env.TECHNYONG_CONSENT, JSON.stringify({ version: 4, agreed: true, at: 1798300000 })); // 사용자의 답은 건드리지 않는다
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
const at = join(desk, file), look = (p) => { const s = statSync(p); return createHash('sha256').update(readFileSync(p)).digest('hex') + ' ' + s.size + ' ' + s.mtimeMs; }, first = look(at), log = () => readFileSync(env.TECHNYONG_LOG, 'utf8');
try {
  const stage = await page('stage'), call = (c, a = {}) => stage.js(`window.__TAURI__.core.invoke(${JSON.stringify(c)}, ${JSON.stringify(a)}).then((v) => v ?? null, (e) => '거절 ' + e)`);
  // 정리하뇽의 발 위치. 화면 px
  const foot = () => stage.js(`(async () => { const w = window.__TAURI__.window.getCurrentWindow(), a = await w.outerPosition(), s = await w.outerSize(); return [Math.round(a.x + s.width / 2), Math.round(a.y + s.height * 262 / 320)]; })()`);
  const p = await call('tidy_plan', { level: +level }), n = p.rows.findIndex((r) => r.name === file), other = p.rows.findIndex((r) => r.name !== file);
  ok('목록에 있음: ' + p.rows[n]?.folder, n >= 0 && p.can_move); if (n < 0) throw Error('목록에 없는 파일');
  if (other >= 0) ok('다른 파일은 거절함', String(await call('tidy_apply', { id: p.id, picks: [n, other] })).includes('아닙니다'));
  const to = join(desk, p.rows[n].folder, file); await call('tidy_apply', { id: p.id, picks: [n] });
  ok('드는 순간까지는 그대로임', existsSync(at)); ok('안고 가서 폴더에 넣음', await until(() => log().includes('놓음'), 40000)); console.log('놓은 자리', (await foot()).join());
  ok('파일이 폴더로 옮겨짐', !existsSync(at) && existsSync(to) && look(to) === first); await wait(1500);
  const h = await call('tidy_history'); ok('기록에 한 줄 남음', h.items.length === 1 && h.items[0].name === file);
  const m = log().length; await call('tidy_undo', { ids: [h.items[0].id] }); ok('되돌리러 가서 듦', await until(() => log().slice(m).includes('듦'), 40000)); ok('안고 오는 동안 파일은 폴더에 있음', existsSync(to) && !existsSync(at));
  ok('바탕화면에 내려놓음', await until(() => existsSync(at), 40000)); console.log('놓은 자리', (await foot()).join());
  ok('내용과 수정 시각이 처음과 같음', !existsSync(to) && look(at) === first); await wait(4000); ok('기록에 되돌림으로 남음', (await call('tidy_history')).items[0].undone);
} catch (e) { bad++; console.log('오류', e.message); } finally { app.kill(); }
await wait(400); console.log(log().split('\n').filter((l) => /오류|못함|실패/.test(l)).join('\n')); console.log(bad ? `실패 ${bad}개` : '모두 통과'); process.exit(bad ? 1 : 0);
