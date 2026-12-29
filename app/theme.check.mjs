// 연습용 바탕화면에 새 아이콘과 글자가 제대로 나오는지 본다. node app/theme.check.mjs 장면폴더 연습폴더
import { spawn } from 'node:child_process'; import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync, openSync, closeSync, existsSync, rmSync } from 'node:fs'; import { join } from 'node:path';
const [out, desk] = process.argv.slice(2), PORT = 9343, wait = (ms) => new Promise((r) => setTimeout(r, ms)); mkdirSync(out, { recursive: true });
const tree = (d) => readdirSync(d, { recursive: true }).map(String).sort().map((f) => `${f}|${statSync(join(d, f)).isDirectory() ? '' : readFileSync(join(d, f), 'utf8')}`).join('\n');
let bad = 0; const ok = (name, v) => { if (!v) bad++; console.log(v ? '통과' : '실패', name); };
const env = { ...process.env, TECHNYONG_DIM: '1', WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}`, TECHNYONG_DO: 'wait:200', TECHNYONG_LOG: join(out, 'log.txt') }; rmSync(env.TECHNYONG_LOG, { force: true }); if (desk) env.TECHNYONG_DESK = desk; else delete env.TECHNYONG_DESK;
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
try {
  for (const n of ['계획서.hwp', '자료.zip', '사진.JPG', '이름만', '띄어쓰기없이길게쓴파일이름.pdf']) writeFileSync(join(desk, n), n); mkdirSync(join(desk, '작업')); mkdirSync(join(desk, '버전 1.0'));
  const board = await page('board'); await until(() => board.js(`document.querySelectorAll('.icon').length === ${readdirSync(desk).length}`)); await wait(300);
  ok('파일마다 아이콘과 이름이 하나씩', await board.js(`document.querySelectorAll('.icon').length === ${readdirSync(desk).length} && [...document.querySelectorAll('.icon')].every((e) => e.querySelectorAll('canvas').length === 2)`));
  const ink = (i) => board.js(`(() => { const out = []; for (const e of document.querySelectorAll('.icon')) { const c = e.querySelectorAll('canvas')[${i}], d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0, sum = 0, gray = 0; for (let k = 0; k < d.length; k += 4) if (d[k + 3] > 200) { n++; sum += d[k]; if (Math.max(d[k], d[k + 1], d[k + 2]) - Math.min(d[k], d[k + 1], d[k + 2]) > 3) gray++; } out.push([n, sum / n, gray]); } return out; })()`);
  ok('빈 아이콘이 없음', (await ink(0)).every(([n]) => n > 100));
  const names = await board.js(`[...document.querySelectorAll('.icon [role=img]')].map((e) => e.getAttribute('aria-label')).sort().join('|')`); ok('이름이 파일과 같음', names === readdirSync(desk).sort().join('|'));
  ok('이름이 옆 칸이나 아래 칸과 겹치지 않음', await board.js(`(() => { const r = [...document.querySelectorAll('.icon')].map((e) => { const a = e.getBoundingClientRect(), b = e.lastChild.getBoundingClientRect(); return [b.left + 6, a.top, b.right - 6, b.bottom - 6]; }); return r.every((a, i) => r.every((b, k) => i === k || a[2] <= b[0] || b[2] <= a[0] || a[3] <= b[1] || b[3] <= a[1])); })()`));
  ok('이름이 판 밖으로 나가지 않음', await board.js(`[...document.querySelectorAll('.icon')].every((e) => { const b = e.lastChild.getBoundingClientRect(); return b.left >= 0 && b.right <= innerWidth && b.bottom - 6 <= innerHeight; })`));
  for (const on of [false, true]) { await dark(board, on); await wait(400); const t = await ink(1); await board.shot(on ? '2어두운 판' : '1밝은 판'); ok(on ? '어두운 판에서는 흰 글자' : '밝은 판에서는 짙은 글자', t.every(([, v]) => (on ? v > 150 : v < 90))); ok('글자에 색 테두리가 없음', t.every(([, , g]) => g === 0)); }
  const stage0 = await page('stage'), peek0 = await stage0.js(`JSON.stringify(Object.fromEntries(['peek','level','auto','fast','lang','top'].map((k) => [k, localStorage.getItem(k)])))`); console.log('쓰던 설정', peek0); const wasOff = JSON.parse(peek0).peek === '0'; globalThis.peekOff = wasOff; if (wasOff) { await stage0.js(`window.__TAURI__.event.emit('peek')`); await wait(500); } // 꺼 두었으면 켜고 시작한다
  const looks = () => board.js(`Object.fromEntries([...document.querySelectorAll('.icon')].map((e) => [e.lastChild.getAttribute('aria-label'), e.firstChild.dataset.look]))`); await until(async () => Object.values(await looks()).includes('film'), 15000); const L = await looks();
  ok('사진은 미리보기', ['여행 사진 01.jpg', '여행 사진 02.jpg', '포스터_최종.png'].every((n) => L[n] === 'photo')); ok('영상은 미리보기', [1, 2, 3, 4, 5].every((n) => L[`촬영본_${n}.mp4`] === 'film')); ok('나머지와 깨진 사진은 새 아이콘', Object.entries(L).every(([n, v]) => v === 'icon' || /\.(png|jpg|mp4)$/.test(n)) && L['사진.JPG'] === 'icon');
  const stage = await page('stage'), emit = () => stage.js(`window.__TAURI__.event.emit('peek')`), old = await stage.js(`localStorage.getItem('peek')`); // 메뉴를 누르면 오는 신호
  await emit(); ok('끄면 모두 새 아이콘', await until(async () => Object.values(await looks()).every((v) => v === 'icon'))); ok('끈 상태를 기억함', (await stage.js(`localStorage.getItem('peek')`)) === '0'); await wait(200); await board.shot('3미리보기 끔');
  await emit(); ok('켜면 미리보기로 돌아옴', await until(async () => JSON.stringify(await looks()) === JSON.stringify(L))); ok('켠 상태를 기억함', (await stage.js(`localStorage.getItem('peek')`)) === '1'); await stage.js(old == null ? `localStorage.removeItem('peek')` : `localStorage.setItem('peek', '${old}')`);
  const fast = () => stage.js(`window.__TAURI__.event.emit('fast')`), was = await stage.js(`localStorage.getItem('fast')`); if (was === '1') await fast(); await wait(200); await fast(); ok('모드를 켜면 말풍선으로 알림', await until(async () => (await read(stage, '.say')) === '호다닥 정리하뇽!')); await fast(); ok('돌아올 때도 이름을 말함', await until(async () => (await read(stage, '.say')) === '느긋느긋 정리하뇽!')); await stage.js(`window.__TAURI__.event.emit('fast', true)`); ok('메뉴에서 고르면 그 모드로 감', await until(async () => (await stage.js(`localStorage.getItem('fast')`)) === '1')); await stage.js(`window.__TAURI__.event.emit('fast', true)`); await wait(200); ok('같은 모드를 다시 골라도 그대로', (await stage.js(`localStorage.getItem('fast')`)) === '1'); if (was !== '1') await fast(); await wait(200);
  ok('메뉴 이름', /메뉴 문구 .*정리하뇽 모드, .*-, 사진·영상 미리보기, 시험용 파일 옮기기, Windows 자동 정렬 끄기, -/.test(readFileSync(env.TECHNYONG_LOG, 'utf8')));
  ok('띄어쓰기 없는 긴 이름은 두 줄로 나눔', await board.js(`(() => { const h = (n) => document.querySelector('[aria-label="' + n + '"]').height; return h('강의계획서.pdf') > h('메모.txt') && h('띄어쓰기없이길게쓴파일이름.pdf') > h('메모.txt'); })()`));
  for (const [n, p] of [['판', board], ['정리하뇽', stage]]) ok(`${n}에서 앱에 넣은 글꼴을 읽음`, await p.js(`document.fonts.load('500 12px "Pretendard Variable"', '가').then((f) => f.length === 1 && f[0].status === 'loaded')`));
  ok('Pretendard로 그림', await board.js(`(() => { const c = document.createElement('canvas').getContext('2d'), w = (f) => { c.font = '40px ' + f; return c.measureText('정리하뇽 Deskling 가나다').width; }; return w('"Pretendard Variable", monospace') !== w('monospace'); })()`));
} catch (e) { bad++; console.log('오류', e.message); } finally { if (pages.has('stage')) { if (globalThis.peekOff) await pages.get('stage').js(`localStorage.setItem('peek', '0')`).catch(() => {}); await wait(1200); } app.kill(); }
await wait(400); console.log(readFileSync(env.TECHNYONG_LOG, 'utf8').split('\n').filter((l) => /오류|못함/.test(l)).join('\n')); console.log(bad ? `실패 ${bad}개` : '모두 통과'); process.exit(bad ? 1 : 0);
