// 정보 창과 한영 전환을 연습용 폴더에서 눌러 본다. 메일 창은 열지 않는다. node app/about.check.mjs 장면폴더 연습폴더
import { spawn, spawnSync } from 'node:child_process'; import { mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs'; import { join } from 'node:path';
const [out, desk] = process.argv.slice(2), PORT = 9345, EXE = process.env.EXE ?? 'src-tauri/target/release/Deskling.exe', wait = (ms) => new Promise((r) => setTimeout(r, ms)); mkdirSync(out, { recursive: true });
let bad = 0; const ok = (n, v, more = '') => { if (!v) bad++; console.log(v ? '통과' : '실패', n, more); };
const env = { ...process.env, TECHNYONG_DIM: '1', WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}`, TECHNYONG_DO: 'wait:200', TECHNYONG_MAIL: process.env.MAIL ?? '1', TECHNYONG_DRY: '1', TECHNYONG_DESK: desk, TECHNYONG_LOG: join(out, 'log.txt') }; rmSync(env.TECHNYONG_LOG, { force: true });
env.TECHNYONG_CONSENT = join(out, 'consent.json'); writeFileSync(env.TECHNYONG_CONSENT, JSON.stringify({ version: 4, agreed: true, at: 1798300000 })); // 사용자의 답은 건드리지 않는다
const app = spawn(EXE, { env, stdio: 'ignore' }), log = () => readFileSync(env.TECHNYONG_LOG, 'utf8'), pages = new Map();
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
const look = (p, on) => p.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: on ? 'dark' : 'light' }] });
// 파일과 폴더 이름을 뺀 문구에 한글이 남았는지 본다
const korean = (p) => p.js(`[...document.querySelectorAll('h1,p,.note,button,.small,.levels label,.head span,.head')].filter((e) => !e.closest('.levels.two-way') && !e.children.length).map((e) => e.textContent.replace(/→.*/, '').replace(/졸업전시|강의|영상/g, '')).filter((s) => /[가-힣]/.test(s))`);
let stage, old;
try {
  stage = await page('stage'); await wait(1500); old = await stage.js(`JSON.stringify(['lang', 'level'].map((k) => [k, localStorage.getItem(k)]))`); await stage.js(`localStorage.setItem('level', 3)`);
  const open = (w) => stage.js(`window.__TAURI__.core.invoke('panel', { which: '${w}' })`), title = (p) => p.js(`window.__TAURI__.window.getCurrentWindow().title()`);
  await open('about'); const about = await page('about'); await until(async () => (await head(about)) !== ''); await click(about, '한국어'); await until(async () => (await head(about)) === '정리하뇽'); await look(about, false); await wait(2600); await about.shot('1한국어');
  const b0 = await text(about); ok('국문 저작권', b0.includes('© 2027 서울과학기술대학교 산업디자인학과 교수 고성찬')); ok('기본 크기에서 스크롤 없음', await about.js('(() => { const m = document.querySelector("main"); return m.scrollHeight <= m.clientHeight; })()')); ok('버전이 보임', /현재 버전\s*0\.5/.test(b0) && !b0.includes('문의'));
  await open('contact'); const ask = await page('contact'); await until(async () => (await head(ask)) !== ''); await look(ask, false); await ask.shot('2문의'); ok('문의는 두 가지', (await ask.js(`document.querySelectorAll('.way').length`)) === 2 && await ask.js('(() => { const m = document.querySelector("main"); return m.scrollHeight <= m.clientHeight; })()'));
  if (process.env.MAIL === '0') { await click(ask, '메일 주소 복사'); ok('브라우저가 메일을 맡은 PC에서는 주소를 복사함', await until(() => log().includes('문의 주소 복사')) && !log().includes('mailto') && await until(async () => (await text(ask, '.note')).includes('주소를 복사했습니다'))); await ask.shot('2주소 복사'); throw Error('여기까지'); }
  await click(ask, '메일 보내기'); await until(() => log().includes('문의 mailto')); const url = new URL(log().match(/문의 (mailto:\S+)/)[1]);
  ok('메일: 주소·제목·버전', url.pathname === 'sungchan@seoultech.ac.kr' && url.searchParams.get('subject') === '[정리하뇽] 문의' && url.searchParams.get('body').includes('정리하뇽 0.5.1 · Windows'), JSON.stringify(url.searchParams.get('body')));
  await click(ask, '인스타그램'); ok('인스타그램: DM 창 주소', await until(() => log().includes('문의 https://ig.me/m/sungchan.design'))); await until(async () => (await text(ask, '.note')).includes('DM 창')); await ask.shot('2문의 누른 뒤');
  await open('plan'); const plan = await page('plan'); await open('history'); const past = await page('history'); await until(async () => (await head(plan)) !== '' && (await head(past)) !== '');
  await click(about, 'English'); ok('영어로 바뀜', await until(async () => (await head(about)) === 'Deskling' && (await head(plan)).startsWith('Put') && (await head(past)).startsWith('No files'))); await wait(300);
  ok('영문 저작권', (await text(about)).includes('© 2027 Prof. Sungchan Ko, Department of Industrial Design, Seoul National University of Science and Technology'));
  ok('창 제목', (await title(about)) === 'About Deskling' && (await title(plan)) === 'Deskling · Start tidying' && (await title(past)) === 'Deskling · History'); ok('메뉴', /메뉴 문구 Start tidying, Ask AI to tidy, Identical files, History, -, Tidy on its own, Mode, Tidying level, Folder names, -, Photo and video previews, Move a test file, Turn off Windows auto arrange, -, Always on top, Hide Deskling, -, About Deskling, Contact the developer, -, Quit Deskling/.test(log()), log().match(/메뉴 문구 .*/g).at(-1)); ok('연습용 판', (await text(await page('board'), 'h1')).startsWith('Practice'));
  ok('새 폴더 이름도 영어', (await text(plan, 'main')).includes('Videos') && !(await text(plan, 'main')).includes('영상')); await look(plan, false); await about.shot('3영어'); await wait(200); await plan.shot('4목록 영어');
  await click(plan, 'Move 1'); await until(async () => (await head(plan)).startsWith('Deskling is moving')); await plan.shot('5옮기는 중'); await click(plan, 'Move the rest'); await until(async () => (await stage.js(`window.__TAURI__.core.invoke('tidy_progress')`)).left === 0, 15000);
  ok('말풍선', await until(async () => /^Moved \d+ files!$/.test(await stage.js(`document.querySelector('.say').textContent`)), 9000), await stage.js(`document.querySelector('.say').textContent`)); await look(past, false); await wait(300); await past.shot('6기록 영어');
  for (const [k, p] of [['정보', about], ['문의', ask], ['목록', plan], ['기록', past]]) { const l = await korean(p); ok(`${k} 창에 한국어가 남지 않음`, !l.length, JSON.stringify(l)); }
  for (const l of ['Just watch', 'Gather by type', 'Line up']) { await click(plan, l); await wait(400); const k = await korean(plan); ok(`${l} 화면`, !k.length, JSON.stringify(k)); }
  await look(about, true); await about.send('Emulation.setDeviceMetricsOverride', { width: 440, height: 420, deviceScaleFactor: 1.5, mobile: false }); await wait(200); await about.shot('7작은 창'); ok('작은 창에서 옆으로 넘치지 않음', await about.js('document.documentElement.scrollWidth <= innerWidth && document.querySelector("main").scrollWidth <= document.querySelector("main").clientWidth'));
  await click(about, '한국어'); ok('다시 한국어로', await until(async () => (await head(about)) === '정리하뇽' && /메뉴 문구 정리 시작/.test(log().match(/메뉴 문구 .*/g).at(-1)))); await look(about, true); await about.send('Emulation.clearDeviceMetricsOverride'); await wait(200); await about.shot('8어두운 화면');
  await about.js(`window.__TAURI__.core.invoke('log', { text: 'x' }).then(() => setTimeout(() => window.__TAURI__.event.emit('hide'), 0))`); await until(() => log().includes('숨음')); pages.delete('about');
  spawnSync(EXE, [], { env }); ok('아이콘을 다시 누르면 나오고 정보 창이 앞으로 옴', await until(() => log().includes('나옴')));
  const errors = log().split('\n').filter((l) => /오류|실패|못함/.test(l)); ok('오류 기록 없음', !errors.length, errors.join(' / '));
} catch (e) { if (e.message !== '여기까지') { bad++; console.log('오류', e); } } finally {
  await stage?.js(`${old ?? '[]'}.forEach(([k, v]) => (v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v)))`).catch(() => {}); await wait(400); app.kill();
}
console.log(bad ? `\n실패 ${bad}개` : '\n모두 통과'); process.exit(0);
