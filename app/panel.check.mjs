// 승인 창과 히스토리 창을 연습용 폴더에서 눌러 본다. node app/panel.check.mjs 장면폴더 연습폴더
import { spawn } from 'node:child_process'; import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync, openSync, closeSync, existsSync, rmSync } from 'node:fs'; import { join } from 'node:path';
const [out, desk] = process.argv.slice(2), PORT = 9341, wait = (ms) => new Promise((r) => setTimeout(r, ms)); mkdirSync(out, { recursive: true });
const tree = (d) => readdirSync(d, { recursive: true }).map(String).sort().map((f) => `${f}|${statSync(join(d, f)).isDirectory() ? '' : readFileSync(join(d, f), 'utf8')}`).join('\n');
let bad = 0; const ok = (name, v) => { if (!v) bad++; console.log(v ? '통과' : '실패', name); };
const env = { ...process.env, TECHNYONG_DIM: '1', WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}`, TECHNYONG_DO: 'wait:200', TECHNYONG_LOG: join(out, 'log.txt') }; rmSync(env.TECHNYONG_LOG, { force: true }); if (desk) env.TECHNYONG_DESK = desk; else { delete env.TECHNYONG_DESK; env.TECHNYONG_ONLY = '?'; env.TECHNYONG_HISTORY = join(out, 'history.jsonl'); }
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
let lock = null;
try {
  const stage = await page('stage'); const level0 = await stage.js(`localStorage.getItem('level')`); await stage.js(`localStorage.setItem('level', 2)`);
  await stage.js(`window.__TAURI__.core.invoke('panel', { which: 'plan' })`); const plan = await page('plan'); await until(async () => (await read(plan, 'h1')) !== ''); await dark(plan, false); await wait(300);
  if (!desk) { // 실제 바탕화면은 읽기만 한다. 시험용 이름을 지정해 어떤 파일도 옮기지 못하게 한다
    await plan.shot('실제'); console.log(await read(plan, 'h1'), '|', await read(plan, 'footer'));
    const r = await plan.js(`(async () => { const i = window.__TAURI__.core.invoke, p = await i('tidy_plan', { level: 2 }), a = await i('tidy_apply', { id: p.id, picks: [0] }).catch(String), b = await i('tidy_plan', { level: 0 }); return [a, b.rows.length, (await i('tidy_progress')).left].join(' / '); })()`); ok('정하지 않은 파일은 거절함: ' + r, /아닙니다 \/ 0 \/ 0$/.test(r));
    writeFileSync(env.TECHNYONG_CONSENT, JSON.stringify({ version: 4, agreed: false, at: 1 })); const c = await plan.js(`(async () => { const i = window.__TAURI__.core.invoke, p = await i('tidy_plan', { level: 3 }); return p.rows.length + ' ' + (await i('tidy_apply', { id: p.id, picks: [] }).catch(String)); })()`); ok('동의하지 않으면 목록도 없고 옮기지도 않음: ' + c, c.startsWith('0 동의하기 전'));
  } else {
    const before = tree(desk); await plan.shot('01승인'); console.log(await read(plan, 'h1'));
    ok('어제 만든 파일은 있고 같은 이름은 없음', (await read(plan, 'main')).includes('어제 만든') && !(await plan.js(`[...document.querySelectorAll('.name')].some((e) => e.textContent === '메모.txt')`)));
    await click(plan, '구경만'); await until(async () => (await read(plan, 'h1')).includes('건드리지')); await plan.shot('02구경만'); await click(plan, '자리만 정돈'); await until(async () => (await read(plan, 'h1')).includes('자리만')); await plan.shot('03자리');
    await click(plan, '폴더까지'); await until(async () => (await read(plan, 'main')).includes('새 폴더')); await click(plan, '예산표'); await wait(100); await plan.shot('04폴더까지'); await dark(plan, true); await wait(250); await plan.shot('05어두운 화면'); await dark(plan, false);
    ok('수준이 저장됨', (await stage.js(`localStorage.getItem('level')`)) === '3'); ok('보기만 해서는 파일이 그대로임', tree(desk) === before);
    const n = +(await read(plan, 'button.go')).match(/\d+/)[0]; ok('체크를 푼 만큼 줄어듦', n === (await plan.js(`document.querySelectorAll('label.row').length`)) - 1);
    // 파일 하나를 사용 중으로 만든 채 옮긴다
    const holder = spawn('powershell', ['-NoProfile', '-Command', `$f=[IO.File]::Open('${join(desk, '아주아주 긴 이름을 가진 파일이라서 창 너비를 넘어가는 문서_최종_진짜최종_수정본_v12.pptx')}','Open','Read','None'); [Console]::Out.WriteLine('ok'); [Console]::In.ReadLine(); $f.Close()`]); lock = holder; await new Promise((r) => holder.stdout.once('data', r));
    const board = await page('board'); await wait(300);
    // 정리하뇽과 판을 따로 찍어 두고 나중에 겹친다. 다른 창이 가려도 볼 수 있다
    const place = (p) => p.js(`(async () => { const w = window.__TAURI__.window.getCurrentWindow(), a = await w.outerPosition(); return [a.x, a.y]; })()`);
    for (const p of [board, stage]) await p.send('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } });
    let film = 0; const snap = async () => { const k = String(film++).padStart(3, '0'); const [bp, sp] = [await place(board), await place(stage)]; await Promise.all([board.shot(`film/${k}b`), stage.shot(`film/${k}s`)]); writeFileSync(join(out, `film/${k}.json`), JSON.stringify([bp, sp])); };
    const at = (n) => existsSync(join(desk, n)), log = () => readFileSync(env.TECHNYONG_LOG, 'utf8');
    rmSync(join(out, 'film'), { recursive: true, force: true }); mkdirSync(join(out, 'film'));
    ok('옮기기를 누름', await click(plan, '개 옮기기')); await until(async () => (await read(plan, 'h1')).includes('옮기고 있습니다')); ok('누른 순간에는 아직 옮기지 않음', at('강의계획서.pdf')); await plan.shot('06옮기는 중');
    await until(() => log().includes('듦'), 15000); for (let i = 0; i < 14; i++) await snap();
    ok('첫 파일을 안고 가서 넣음', await until(() => log().includes('놓음'), 9000) && at('Document/강의계획서.pdf') && !at('강의계획서.pdf'));
    ok('사용 중인 파일은 말로 알림', await until(async () => (await read(stage, '.say')).includes('작업을 마치면'), 25000)); await snap(); ok('사용 중인 파일은 그대로 있음', at('아주아주 긴 이름을 가진 파일이라서 창 너비를 넘어가는 문서_최종_진짜최종_수정본_v12.pptx'));
    await click(plan, '멈추기'); await until(async () => !(await read(plan, 'h1')).includes('옮기고')); const names = () => readdirSync(desk, { recursive: true }).sort().join(), n1 = names(); await wait(2500); ok('멈추면 남은 파일은 그대로임', names() === n1 && at('촬영본_5.mp4')); await plan.shot('06멈춤');
    await click(plan, '있는 폴더'); await wait(200); await click(plan, '폴더까지'); await until(async () => (await read(plan, 'main')).includes('새 폴더')); await click(plan, '개 옮기기'); await until(async () => (await read(plan, 'footer')).includes('나머지')); await click(plan, '나머지 바로');
    ok('나머지를 바로 옮김', await until(() => at('영상') && readdirSync(join(desk, '영상')).length === 5 && !at('포스터_최종.png'), 3000)); await until(async () => (await read(plan, 'h1')).includes('옮겼습니다')); await plan.shot('06결과'); console.log(await read(plan, 'h1')); ok('체크를 푼 파일은 그대로 있음', at('예산표.xlsx'));
    await click(plan, '옮긴 기록 보기'); const past = await page('history'); await until(async () => (await read(past, 'main')) !== ''); await dark(past, false); await wait(250); await past.shot('07기록');
    const row = (t) => past.js(`(() => { const r = [...document.querySelectorAll('.row')].find((r) => r.textContent.includes(${JSON.stringify(t)})), b = r?.querySelector('button'); b?.click(); return !!b; })()`);
    const mark = log().length; holder.stdin.write('\n'); ok('닫은 뒤 스스로 가서 옮김', await until(() => at('Document/아주아주 긴 이름을 가진 파일이라서 창 너비를 넘어가는 문서_최종_진짜최종_수정본_v12.pptx'), 25000) && log().slice(mark).includes('듦')); await until(() => log().slice(mark).includes('놓음'), 8000);
    // 되돌리기는 내려놓는 순간에 옮긴다
    const m2 = log().length; await row('여행 사진 01'); await until(() => log().slice(m2).includes('듦'), 15000); ok('안고 오는 동안 파일은 폴더에 있음', at('Image/여행 사진 01.jpg') && !at('여행 사진 01.jpg')); await past.shot('08되돌리는 중'); for (let i = 0; i < 8; i++) await snap();
    ok('하나만 되돌림', await until(() => at('여행 사진 01.jpg'), 12000)); await wait(300); await snap();
    writeFileSync(join(desk, '포스터_최종.png'), '새로 만든 파일'); await row('포스터_최종'); await until(async () => (await read(past, 'main')).includes('되돌리지 못함'), 15000); await wait(1800); await past.shot('08되돌리지 못함');
    ok('덮어쓰지 않고 이유를 알림', (await read(past, 'main')).includes('같은 이름') && readFileSync(join(desk, '포스터_최종.png'), 'utf8') === '새로 만든 파일'); rmSync(join(desk, '포스터_최종.png'));
    for (let i = 0; i < 3; i++) { await click(past, '모두 되돌리기'); await wait(250); await click(past, '나머지 바로'); await wait(500); } for (const t of ['회의록', '강의계획서', '아주아주']) { await row(t); await wait(150); await click(past, '나머지 바로'); await wait(300); }
    ok('모두 되돌리면 처음과 같음', await until(() => { try { return tree(desk) === before; } catch { return false; } }, 9000)); await until(async () => (await read(past, 'h1')).includes('모두 원래')); await past.shot('10모두 되돌림');
    await click(plan, '구경만'); await wait(200); await click(plan, '폴더까지'); await wait(500); console.log(await read(plan, 'h1')); ok('되돌린 파일은 다시 권하지 않음', !(await read(plan, 'main')).includes('여행 사진'));
    await plan.send('Emulation.setDeviceMetricsOverride', { width: 440, height: 420, deviceScaleFactor: 2, mobile: false }); await wait(200); await plan.shot('11작은 창'); ok('작은 창에서 옆으로 넘치지 않음', await plan.js('document.documentElement.scrollWidth <= innerWidth'));
  }
  await stage.js(level0 == null ? `localStorage.removeItem('level')` : `localStorage.setItem('level', ${level0})`); await wait(500);
} catch (e) { bad++; console.log('오류', e.message); } finally { lock?.kill(); app.kill(); }
await wait(400); console.log(readFileSync(env.TECHNYONG_LOG, 'utf8').split('\n').filter((l) => /오류|못함/.test(l)).join('\n')); console.log(bad ? `실패 ${bad}개` : '모두 통과'); process.exit(bad ? 1 : 0);
