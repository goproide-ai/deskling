// 항상 맨 위에 띄우기를 켜고 끄며 창 순서를 본다. node app/top.check.mjs 결과폴더 연습폴더. PY에 파이썬 경로를 적는다
import { spawn, execFileSync } from 'node:child_process'; import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync, openSync, closeSync, existsSync, rmSync } from 'node:fs'; import { join } from 'node:path';
const [out, desk] = process.argv.slice(2), PORT = 9351, wait = (ms) => new Promise((r) => setTimeout(r, ms)); mkdirSync(out, { recursive: true });
let bad = 0; const ok = (name, v) => { if (!v) bad++; console.log(v ? '통과' : '실패', name); };
const env = { ...process.env, TECHNYONG_DIM: '1', WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}`, TECHNYONG_DO: 'wait:200', TECHNYONG_LOG: join(out, 'log.txt') }; rmSync(env.TECHNYONG_LOG, { force: true }); if (desk) env.TECHNYONG_DESK = desk; else delete env.TECHNYONG_DESK;
env.TECHNYONG_CONSENT = join(out, 'consent.json'); writeFileSync(env.TECHNYONG_CONSENT, JSON.stringify({ version: 4, agreed: true, at: 1798300000 })); // 사용자의 답은 건드리지 않는다
let app; const run = () => { pages.clear(); app = spawn(process.env.EXE ?? 'src-tauri/target/release/Deskling.exe', { env, stdio: 'ignore' }); };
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
const read = (p, s) => p.js(`document.querySelector(${JSON.stringify(s)}).textContent`);
const until = async (f, ms = 5000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await f()) return true; await wait(80); } return false; };
const order = (...more) => JSON.parse(execFileSync(process.env.PY ?? 'python', ['-X', 'utf8', 'app/top.wins.py', String(app.pid), ...more], { encoding: 'utf8' }));
const up = (o) => o.top && o.above, low = (o) => !o.top && o.below;
let old;
try {
  run(); let stage = await page('stage'); await wait(1500); old = await stage.js("localStorage.getItem('top')");
  const flip = () => stage.js("window.__TAURI__.event.emit('top')"), step = (grab, held) => stage.js(`window.__TAURI__.core.invoke('step', { x: 300, y: 300, grab: ${grab}, held: ${held} })`), said = () => read(stage, '.say');
  // 앱이 매 순간 보내는 집힘 값을 바꾼다. 따로 보내면 다음 순간에 지워진다
  const hold = async (on) => { await stage.js(`(() => { window.__f ??= window.fetch; window.__n = 0; window.fetch = ${on} ? (u, o) => { if (String(u).endsWith('/step') && typeof o?.body === 'string') { window.__n++; o = { ...o, body: JSON.stringify({ ...JSON.parse(o.body), held: true }) }; } return window.__f(u, o); } : window.__f; })()`); await wait(300); return on ? (await stage.js('window.__n')) > 0 : true; };
  if (old === '1') { await flip(); await wait(300); }
  let o = order(); console.log(JSON.stringify(o)); ok('견줄 보통 창이 있음', o.plain > 0); ok('꺼져 있으면 모든 창 뒤에 있음', low(o));
  await flip(); await wait(400); ok('켜면 모든 창 위로 올라옴', up(order())); ok('말풍선으로 알림', (await said()) === '이제 맨 위에서 다닌다뇽' || (await said()) === "I'll stay on top"); ok('켠 상태를 기억함', (await stage.js("localStorage.getItem('top')")) === '1');
  ok('바탕화면을 눌러도 맨 위', up(order('desk'))); await wait(1500); ok('시간이 지나도 맨 위', up(order()));
  ok('다른 창에 가려진 자리도 다닐 수 있음', (await stage.js("window.__TAURI__.core.invoke('seen', { points: [[500, 400], [900, 600]] })")).every(Boolean));
  await step(true, false); await step(false, false); await wait(200); ok('마우스를 받았다 놓아도 맨 위', up(order()));
  ok('집힘 값을 바꿈', await hold(true)); await wait(300); ok('집은 동안 맨 위', up(order())); await hold(false); await wait(300); ok('집었다 놓아도 맨 위', up(order()));
  await stage.js("window.__TAURI__.core.invoke('visible', { on: false }).then(() => window.__TAURI__.core.invoke('visible', { on: true }))"); await wait(200); ok('숨겼다 불러도 맨 위', up(order()));
  await wait(1200); app.kill(); await wait(1500); run(); stage = await page('stage'); await wait(1500); ok('앱을 다시 켜도 맨 위', up(order()));
  ok('다시 켠 뒤에도 바탕화면을 눌러도 맨 위', up(order('desk'))); await flip(); await wait(400); ok('끄면 다시 모든 창 뒤로 내려감', low(order())); ok('끈 뒤에는 바탕화면을 눌러도 뒤에 있음', low(order('desk'))); await hold(true); await wait(300); ok('꺼져 있어도 집은 동안은 위로 올라옴', up(order())); await hold(false); await wait(300); ok('놓으면 다시 뒤로 내려감', low(order()));
  await stage.js(old == null ? "localStorage.removeItem('top')" : `localStorage.setItem('top', ${JSON.stringify(old)})`); await wait(1200);
  ok('메뉴에 보임', /메뉴 문구 .*(항상 맨 위에 띄우기|Always on top)/.test(readFileSync(env.TECHNYONG_LOG, 'utf8')));
} catch (e) { bad++; console.log('오류', e.message); } finally { app?.kill(); }
await wait(400); console.log(readFileSync(env.TECHNYONG_LOG, 'utf8').split('\n').filter((l) => /오류|못함/.test(l)).join('\n')); console.log(bad ? `실패 ${bad}개` : '모두 통과'); process.exit(bad ? 1 : 0);
