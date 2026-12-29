// 실제 바탕화면 테마를 하나씩 켜고 끈 뒤 처음과 같은지 본다. node app/skin.check.mjs 장면폴더 바탕화면 [화면을 찍는 스크립트]
import { spawn, execFileSync } from 'node:child_process'; import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync, openSync, closeSync, existsSync, rmSync } from 'node:fs'; import { join } from 'node:path'; 
const [out, desk, grab] = process.argv.slice(2), PORT = 9341, wait = (ms) => new Promise((r) => setTimeout(r, ms)); mkdirSync(out, { recursive: true });
const tree = (d) => readdirSync(d, { recursive: true }).map(String).sort().map((f) => `${f}|${statSync(join(d, f)).isDirectory() ? '' : readFileSync(join(d, f), 'utf8')}`).join('\n');
let bad = 0; const ok = (name, v) => { if (!v) bad++; console.log(v ? '통과' : '실패', name); };
const env = { ...process.env, TECHNYONG_DIM: '1', WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}`, TECHNYONG_DO: 'wait:200', TECHNYONG_LOG: join(out, 'log.txt') }; rmSync(env.TECHNYONG_LOG, { force: true }); delete env.TECHNYONG_DESK; env.TECHNYONG_ONLY = '?'; env.TECHNYONG_HISTORY = join(out, 'history.jsonl'); rmSync(env.TECHNYONG_HISTORY, { force: true });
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
const ps = (c) => execFileSync('powershell', ['-NoProfile', '-Command', '[Console]::OutputEncoding=[Text.Encoding]::UTF8; ' + c], { encoding: 'utf8' }).trim();
const font = () => ps(`[BitConverter]::ToString((Get-ItemProperty 'HKCU:\\Control Panel\\Desktop\\WindowMetrics').IconFont)`), dirs = () => ps(`Get-ChildItem -LiteralPath '${desk}' -Directory -Force | % { $_.Name + '|' + [int]$_.Attributes + '|' + $_.LastWriteTimeUtc.Ticks + '|' + (Test-Path -LiteralPath ($_.FullName + '\\desktop.ini')) }`);
const only = () => ps(`(Get-ItemProperty 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced').IconsOnly`);
const face = (h) => { const b = Buffer.from(h.replaceAll('-', ''), 'hex'); return [b.subarray(28).toString('utf16le').split('\0')[0], b.readInt32LE(0), b[26]].join(); };
const shot = (n) => { if (grab) execFileSync(process.env.PY ?? 'python', [grab, join(out, n + '.png')]); };
const o0 = only(), f0 = font(), d0 = dirs(), log = () => readFileSync(env.TECHNYONG_LOG, 'utf8');
try {
  const stage = await page('stage'); await stage.js(`window.__TAURI__.core.invoke('panel', { which: 'skin' })`); const p = await page('skin'); await until(async () => (await p.js(`document.querySelectorAll('main input').length`)) === 4);
  // 창에 보이는 체크. 순서는 테마, 글꼴, 부드럽게, 미리보기
  const marks = () => p.js(`[...document.querySelectorAll('main input')].map((e) => +e.checked).join('')`), P = o0 === '1' ? '0' : '1', Q = P === '1' ? '0' : '1', idle = () => until(async () => (await read(p, 'footer .note')) === '', 25000);
  const press = async (w) => { await p.js(w === 'off' ? `document.querySelector('footer button').click()` : `document.getElementById('${w}').click()`); return marks(); }, set = async (w, v) => { const a = await press(w), r = await idle(), b = await marks(); if (a !== v || b !== v) console.log(w, a, b); await wait(300); return r && a === v && b === v && !log().includes('못함'); };
  ok('메뉴에 바탕화면 테마가 있음', log().includes('바탕화면 테마')); ok('처음에는 되돌릴 것이 없음', (await marks()) === `000${P}` && await p.js(`document.querySelector('footer button').disabled`)); await p.js('document.fonts.ready.then(() => 1)'); await wait(300); await p.shot('1창'); await dark(p, true); await wait(200); await p.shot('2어두운 창'); await dark(p, false);
  ok('회색 뿔 테마를 누르면 셋 다 켜짐', await set('folder', `111${P}`)); const on = dirs().split(/\r?\n/).filter((l) => l.endsWith('True')).length; ok(`폴더 ${d0.split(/\r?\n/).length}개 가운데 ${on}개`, on > 0); ok('글꼴과 부드러운 글자: ' + face(font()), face(font()).startsWith('Pretendard Variable') && face(font()).endsWith(',4')); await wait(1200); shot('3테마');
  ok('창이 그대로 떠 있음', await p.js(`window.__TAURI__.window.getCurrentWindow().isVisible()`));
  ok('글꼴만 끔', await set('font', `101${P}`) && face(font()) === face(f0).replace(/\d+$/, '4')); ok('부드러운 글자도 끔', await set('smooth', `100${P}`) && font() === f0);
  ok('미리보기를 바꿈', await set('peek', `100${Q}`) && only() !== o0); ok('테마를 꺼도 미리보기는 그대로', await set('folder', `000${Q}`) && dirs() === d0 && only() !== o0);
  ok('모두 원래대로', await set('off', `000${P}`) && font() === f0 && dirs() === d0 && only() === o0);
  await press('folder'); await press('peek'); await press('font'); const mid = await marks(); ok('기다리지 않고 이어서 눌러도 누른 대로 됨: ' + mid, mid === `101${Q}` && await idle() && (await marks()) === mid && face(font()) === face(f0).replace(/\d+$/, '4') && only() !== o0);
  await press('off'); p.js(`window.__TAURI__.window.getCurrentWindow().close()`).catch(() => {}); await wait(300); ok('누르고 바로 창을 닫아도 끝까지 되돌림', await until(() => log().includes('테마 off') && font() === f0 && dirs() === d0 && only() === o0, 15000));
  // 앱을 지울 때와 같은 방법
  { const n = log().length; await stage.js(`(async () => { for (const w of ['folder', 'peek']) await window.__TAURI__.core.invoke('set_skin', { which: w, on: w === 'folder' || ${o0 === '1'} }); })()`); await until(() => log().slice(n).includes('테마 peek'), 15000); } app.kill(); await wait(500); execFileSync(process.env.EXE, ['--reset-theme']); ok('앱을 지울 때도 처음과 같음', font() === f0 && dirs() === d0 && only() === o0);
} catch (e) { bad++; console.log('오류', e.message); } finally { app.kill(); }
await wait(300); console.log(log().split('\n').filter((l) => /오류|못함/.test(l)).join('\n')); console.log(bad ? `실패 ${bad}개` : '모두 통과'); process.exit(bad ? 1 : 0);
