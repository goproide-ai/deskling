// 처음 켠 사람처럼 동의 화면을 눌러 본다. node app/welcome.check.mjs 장면폴더 연습폴더
import { spawn, spawnSync } from 'node:child_process'; import { mkdirSync, writeFileSync, readFileSync, readdirSync, existsSync, rmSync } from 'node:fs'; import { join } from 'node:path';
const [out, desk] = process.argv.slice(2), PORT = 9346, EXE = process.env.EXE ?? 'src-tauri/target/release/Deskling.exe', wait = (ms) => new Promise((r) => setTimeout(r, ms)); mkdirSync(out, { recursive: true });
let bad = 0; const ok = (n, v, more = '') => { if (!v) bad++; console.log(v ? '통과' : '실패', n, more); };
const env = { ...process.env, TECHNYONG_DIM: '1', WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}`, TECHNYONG_DO: 'wait:200', TECHNYONG_DRY: '1', TECHNYONG_DESK: desk, TECHNYONG_LOG: join(out, 'log.txt') }; rmSync(env.TECHNYONG_LOG, { force: true });
env.TECHNYONG_CONSENT = join(out, 'consent.json'); rmSync(env.TECHNYONG_CONSENT, { force: true }); delete env.TECHNYONG_DO;
let app = spawn(EXE, { env, stdio: 'ignore' }); const log = () => readFileSync(env.TECHNYONG_LOG, 'utf8'), pages = new Map();
const until = async (f, ms = 6000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await f()) return true; await wait(80); } return false; };
async function page(key) {
  for (let i = 0; i < 60; i++) {
    for (const t of await fetch(`http://127.0.0.1:${PORT}/json`).then((r) => r.json()).catch(() => [])) {
      if (t.type !== 'page' || [...pages.values()].some((p) => p.id === t.id)) continue;
      const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r) => { ws.onopen = r; }); let n = 0; const q = new Map(); ws.onmessage = (m) => { const d = JSON.parse(m.data); q.get(d.id)?.(d); };
      const send = (method, params = {}) => new Promise((r) => { q.set(++n, r); ws.send(JSON.stringify({ id: n, method, params })); });
      const js = async (expression) => { const r = (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true })).result; if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text); return r.result.value; };
      for (let k = 0; k < 40 && !(await js('!!window.__TAURI__')); k++) await wait(50);
      pages.set(await js('window.__TAURI__.webviewWindow.getCurrentWebviewWindow().label'), { id: t.id, send, js, shot: async (f) => writeFileSync(join(out, f + '.png'), Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).result.data, 'base64')) });
    }
    if (pages.has(key)) return pages.get(key); await wait(150);
  }
  throw Error('창을 찾지 못함 ' + key);
}
const text = (p, s = 'body') => p.js(`document.querySelector(${JSON.stringify(s)}).innerText`), head = (p) => text(p, 'h1');
const click = (p, s) => p.js(`(() => { const b = [...document.querySelectorAll('button,label')].find((e) => e.textContent.includes(${JSON.stringify(s)})); if (!b || b.disabled) return false; b.click(); return true; })()`);
const type = (p, s) => p.js(`(() => { const t = document.querySelector('textarea'); t.value = ${JSON.stringify(s)}; t.dispatchEvent(new Event('input')); })()`);
const look = (p, on) => p.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: on ? 'dark' : 'light' }] });
// 파일과 폴더 이름을 뺀 문구에 한글이 남았는지 본다
const korean = (p) => p.js(`[...document.querySelectorAll('h1,p,.note,button,.small,.levels label,.head span,.head')].filter((e) => !e.closest('.levels.two-way') && !e.children.length).map((e) => e.textContent.replace(/→.*/, '').replace(/졸업전시|강의|영상/g, '')).filter((s) => /[가-힣]/.test(s))`);
let stage, old;
const saved = () => (existsSync(env.TECHNYONG_CONSENT) ? JSON.parse(readFileSync(env.TECHNYONG_CONSENT, 'utf8')).agreed : null), files = () => readdirSync(desk, { recursive: true }).sort().join();
const call = (cmd, args = {}) => stage.js(`window.__TAURI__.core.invoke('${cmd}', ${JSON.stringify(args)}).then((v) => ({ v }), (e) => ({ e: String(e) }))`), labels = async () => (await fetch(`http://127.0.0.1:${PORT}/json`).then((r) => r.json())).filter((t) => t.type === 'page').length;
const picked = (p) => p.js(`[0, 4, 1, 2, 3][[...document.querySelectorAll('[name=level]')].findIndex((r) => r.checked)] ?? -1`), closed = async (k) => { const id = pages.get(k).id; const r = await until(async () => !(await fetch(`http://127.0.0.1:${PORT}/json`).then((r) => r.json())).some((t) => t.id === id)); pages.delete(k); return r; };
try {
  stage = await page('stage'); old = await stage.js(`JSON.stringify(['lang', 'level'].map((k) => [k, localStorage.getItem(k)]))`); const before = files();
  let w = await page('welcome'); await until(async () => (await text(w, 'h1')) !== ''); ok('처음 켜면 동의 화면이 저절로 열림', true); await look(w, false); await wait(300); await w.shot('1처음');
  ok('알아서 정리하기 체크가 동의 화면에 없음', (await w.js(`[...document.querySelectorAll('input[type=checkbox]')].map((c) => c.id + c.checked).join()`)) === 'freetrue' && (await text(w, 'main')).includes('우클릭 메뉴의 알아서 정리하기')); ok('동의 전에는 메뉴에 체크가 없음', !/알아서 정리하기 true/.test(log()));
  ok('수준을 고르기 전에는 시작할 수 없음', (await picked(w)) === -1 && !(await click(w, '동의하고 시작'))); ok('한 화면에 다 보임', await w.js(`(() => { const m = document.querySelector('main'); return m.scrollHeight <= m.clientHeight; })()`), await w.js(`[document.querySelector('main').scrollHeight, document.querySelector('main').clientHeight].join('/')`));
  const p0 = (await call('tidy_plan', { level: 3 })).v; ok('답하기 전에는 목록을 만들지 않음', p0.rows.length === 0); const a0 = await call('tidy_apply', { id: p0.id, picks: [0] }); ok('직접 불러도 거절함', a0.e?.includes('동의하기 전')); ok('시험용 파일도 옮기지 않음', (await call('prepare')).e?.includes('동의하기 전'));
  await call('panel', { which: 'plan' }); const plan = await page('plan'); await until(async () => (await text(plan, 'h1')) !== ''); ok('승인 창은 구경만으로 시작', (await picked(plan)) === 0);
  await click(plan, '폴더까지'); ok('승인 창에서 고르면 동의 화면에 그 수준이 표시됨', await until(async () => (await picked(w)) === 3)); ok('승인 창은 구경만 그대로', await until(async () => (await picked(plan)) === 0)); await w.shot('2고름');
  await click(w, 'English'); await until(async () => (await text(w, 'h1')).startsWith('Once')); await wait(200); await w.shot('3영어'); const left = await w.js(`[...document.querySelectorAll('h1,h2,p,li,.note,.what,.small,.go')].map((e) => e.textContent).filter((s) => /[가-힣]/.test(s) && s !== '한국어')`); ok('영어 화면에 한국어가 남지 않고 고른 수준 유지', !left.length && (await picked(w)) === 3, JSON.stringify(left)); await click(w, '한국어'); await until(async () => (await text(w, 'h1')).startsWith('동의'));
  await look(w, true); await w.send('Emulation.setDeviceMetricsOverride', { width: 440, height: 600, deviceScaleFactor: 1.5, mobile: false }); await wait(250); await w.shot('4작은 창'); ok('작은 창에서 옆으로 넘치지 않음', await w.js(`document.documentElement.scrollWidth <= innerWidth && document.querySelector('main').scrollWidth <= document.querySelector('main').clientWidth`)); await w.send('Emulation.clearDeviceMetricsOverride');
  await click(w, '구경만'); await click(w, '구경만 하기'); await w.js(`document.querySelector('.go').click()`).catch(() => {}); ok('구경만을 고르면 창이 닫히고 동의하지 않음으로 저장', (await closed('welcome')) && saved() === false); ok('여기까지 파일이 그대로임', files() === before);
  await click(plan, '있는 폴더'); w = await page('welcome'); await until(async () => (await picked(w)) === 2); await click(w, '폴더까지'); await w.js(`document.querySelector('.go').click()`).catch(() => {}); ok('동의하면 Windows 자동 정렬을 끔', await until(() => log().includes('자동 정렬 끄기 true'))); ok('동의하면 저장하고 닫힘', (await closed('welcome')) && saved() === true); ok('승인 창에 목록이 나옴', await until(async () => (await picked(plan)) === 3 && /14개/.test(await text(plan, 'h1')))); ok('동의만으로는 옮기지 않음', files() === before);
  await call('panel', { which: 'about' }); const about = await page('about'); await until(async () => (await text(about, 'main')).includes('동의했습니다')); await look(about, false); await wait(300); await about.shot('5정보'); ok('정보 창이 한 화면에 보임', await about.js(`(() => { const m = document.querySelector('main'); return m.scrollHeight <= m.clientHeight; })()`));
  await click(plan, '개 옮기기'); await until(() => log().includes('듦'), 15000); await click(about, '동의 거두기'); ok('옮기는 중에 거둠', await until(async () => (await text(about, 'main')).includes('구경만 합니다'))); const g = (await call('tidy_progress')).v; ok('안고 있던 것만 넣고 나머지는 그만둠', g.left === 0 && g.moved === 1, JSON.stringify(g)); await until(() => log().includes('놓음'), 9000); const mid = files(); await wait(2500); ok('더 옮기지 않음', files() === mid && mid !== before && log().split('듦').length === 2); await about.shot('6거둠'); ok('승인 창도 구경만으로', (await picked(plan)) === 0);
  const h = (await call('tidy_history')).v; await call('tidy_undo', { ids: [h.items[0].id] }); ok('거둔 뒤에도 되돌릴 수 있음', await until(() => files() === before, 15000)); await wait(500);
  app.kill(); await wait(1500); pages.clear(); app = spawn(EXE, { env, stdio: 'ignore' }); stage = await page('stage'); await wait(2500); ok('한 번 답했으면 다시 묻지 않음', (await labels()) === 2, `열린 화면 ${await labels()}개`); ok('다시 켜도 구경만', (await stage.js(`localStorage.getItem('level')`)) === '0');
  const errors = log().split('\n').filter((l) => /오류|못함/.test(l)); ok('오류 기록 없음', !errors.length, errors.join(' / '));
} catch (e) { bad++; console.log('오류', e); } finally {
  await stage?.js(`${old ?? '[]'}.forEach(([k, v]) => (v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v)))`).catch(() => {}); await wait(400); app.kill();
}
console.log(bad ? `\n실패 ${bad}개` : '\n모두 통과'); process.exit(0);
