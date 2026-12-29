// 켜 두면 알아서 옮기는지 연습용 폴더에서 본다. node app/auto.check.mjs 장면폴더 연습폴더
import { spawn } from 'node:child_process'; import { mkdirSync, readFileSync, writeFileSync, existsSync, rmSync, readdirSync } from 'node:fs'; import { join, dirname } from 'node:path';
const [out, desk] = process.argv.slice(2), PORT = 9347, wait = (ms) => new Promise((r) => setTimeout(r, ms)); mkdirSync(out, { recursive: true }); if (!desk) throw Error('연습용 폴더를 적어야 합니다');
let bad = 0; const ok = (name, v) => { if (!v) bad++; console.log(v ? '통과' : '실패', name); };
const env = { ...process.env, TECHNYONG_DIM: '1', WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}`, TECHNYONG_DESK: desk, TECHNYONG_LOG: join(out, 'log.txt'), TECHNYONG_CONSENT: join(out, 'consent.json') }; delete env.TECHNYONG_DO; delete env.TECHNYONG_ONLY; delete env.TECHNYONG_AUTO;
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
const top = () => readdirSync(desk).filter((n) => n.includes('.')).length, drops = () => (log().match(/놓음/g) ?? []).length, store = (p, o) => p.js(`(() => { ${Object.entries(o).map(([k, v]) => `localStorage.setItem('${k}', '${v}')`).join('; ')}; location.reload(); })()`);
const calm = async (n0, ms = 9000) => { await wait(ms); return top() === n0; };
let was = null;
try {
  // 시험 환경 변수가 있으면 따로 켜지 않는 한 움직이지 않는다
  const n = top(); run({}); let s = await page('stage'); was = await s.js(`[localStorage.getItem('auto'), localStorage.getItem('level'), localStorage.getItem('fast')]`);
  await store(s, { auto: 1, level: 2, fast: 1 }); ok('시험용 실행에서는 스스로 옮기지 않음', await calm(n, 7000)); app.kill(); await wait(700);

  run({ TECHNYONG_AUTO: '1' }); s = await page('stage'); const call = (c, a = {}) => s.js(`window.__TAURI__.core.invoke(${JSON.stringify(c)}, ${JSON.stringify(a)}).then((v) => v ?? null, (e) => '거절 ' + e)`), emit = (e, v) => s.js(`window.__TAURI__.event.emit(${JSON.stringify(e)}, ${JSON.stringify(v ?? null)})`);
  await call('panel', { which: 'plan' }); let p = await page('plan'); await until(async () => (await p.js(`document.querySelectorAll('main input').length`)) > 2); const m0 = top(), lead = await p.js(`document.querySelector('p').textContent`); ok('목록 안내: ' + lead, lead.includes('창을 닫으면')); await p.shot('1목록');
  const kept = await p.js(`(() => { const r = document.querySelector('main label.row'); r.querySelector('input').click(); return r.querySelector('.name').textContent; })()`); ok('목록을 보는 동안에는 기다림', await calm(m0, 5000)); ok('체크를 푼 것을 저장함: ' + kept, readFileSync(join(dirname(desk), 'keep.json'), 'utf8').includes(kept));
  p.js(`window.__TAURI__.window.getCurrentWindow().close()`).catch(() => {}); await wait(300); pages.delete('plan'); ok('창을 닫으면 승인 없이 옮기기 시작함', await until(() => top() < m0 && drops() >= 1, 20000)); ok('이어서 또 옮김', await until(() => drops() >= 3, 40000));
  const h = await call('tidy_history'); ok('기록에 한 묶음으로 남음', h.items.length >= 3 && new Set(h.items.map((d) => d.batch)).size === 1);
  await emit('auto'); await until(() => /알아서 정리하기 false/.test(log())); await until(async () => (await call('tidy_progress')).left === 0, 12000); await wait(600); const m1 = top(); ok('끄면 멈춤', await calm(m1)); ok('끈 것을 기억함', (await s.js(`localStorage.getItem('auto')`)) === '0');
  const back = (await call('tidy_history')).items[0]; await call('tidy_undo', { ids: [back.id] }); ok('되돌림: ' + back.name, await until(() => existsSync(join(desk, back.name)), 20000));
  await emit('auto'); ok('다시 켜면 남은 파일을 모두 옮기고 멈춤', await until(async () => (await call('tidy_auto', { level: 2 })) === 'none' && (await call('tidy_progress')).left === 0, 110000)); await wait(1500);
  ok('체크를 푼 파일과 되돌린 파일은 그대로', existsSync(join(desk, kept)) && existsSync(join(desk, back.name))); ok('어제 만든 파일도 옮김', kept === '어제 만든 그림.png' || back.name === '어제 만든 그림.png' || !existsSync(join(desk, '어제 만든 그림.png'))); ok('바로가기와 모르는 파일은 그대로', ['앱.lnk', '알 수 없음.xyz', '메모.txt'].every((f) => existsSync(join(desk, f))));
  await emit('level', 1); ok('수준을 낮추면 메뉴의 체크가 풀림', await until(() => /정리하기 false/.test(log().split('알아서 ').at(-1)))); await emit('auto'); ok('메뉴에서 누르면 수준을 올리고 켜짐', await until(async () => /정리하기 true/.test(log().split('알아서 ').at(-1)) && (await s.js(`localStorage.getItem('level')`)) === '2'));
  answer(false); ok('동의를 거두면 옮기지 않음', (await call('tidy_auto', { level: 3 })) === 'wait');
} catch (e) { bad++; console.log('오류', e.message); } finally {
  try { const s = await page('stage'); await s.js(`(() => { const w = ${JSON.stringify(was)}; if (w) ['auto', 'level', 'fast'].forEach((k, i) => w[i] === null ? localStorage.removeItem(k) : localStorage.setItem(k, w[i])); })()`); await wait(6000); } catch { /* 이미 꺼짐 */ } app.kill();
}
await wait(400); console.log(log().split('\n').filter((l) => /오류|못함/.test(l)).join('\n')); console.log(bad ? `실패 ${bad}개` : '모두 통과'); process.exit(bad ? 1 : 0);
