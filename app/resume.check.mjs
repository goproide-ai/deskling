// 정리하는 도중에 앱을 강제로 끄고 다시 켜서 이어지는지 연습용 폴더로 시험한다. node app/resume.check.mjs 장면폴더 연습용폴더/desk
import { spawn } from 'node:child_process'; import { mkdirSync, readFileSync, writeFileSync, existsSync, rmSync, readdirSync, statSync, appendFileSync } from 'node:fs'; import { join } from 'node:path';
const [out, desk] = process.argv.slice(2), PORT = 9371, wait = (ms) => new Promise((r) => setTimeout(r, ms)); mkdirSync(out, { recursive: true }); if (!existsSync(join(desk ?? '', '../연습용.txt'))) throw Error('연습용 폴더가 아닙니다');
let bad = 0; const ok = (n, v, more) => { if (!v) bad++; console.log(v ? '통과' : '실패', n, v ? '' : more ?? ''); };
const env = { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}`, TECHNYONG_DESK: desk, TECHNYONG_HISTORY: join(out, 'history.jsonl'), TECHNYONG_LOG: join(out, 'log.txt'), TECHNYONG_CONSENT: join(out, 'consent.json'), TECHNYONG_AUTO: '1', TECHNYONG_DRY: '1', TECHNYONG_DIM: '1' }; for (const k of ['TECHNYONG_DO', 'TECHNYONG_ONLY', 'TECHNYONG_AI']) delete env[k];
const rest = join(out, 'resume.json'); for (const f of ['history.jsonl', 'keep.json', 'log.txt', 'resume.json']) rmSync(join(out, f), { force: true }); writeFileSync(env.TECHNYONG_CONSENT, JSON.stringify({ version: 4, agreed: true, at: 1798300000 }));
let app, pages;
async function start() { app = spawn(process.env.EXE ?? 'src-tauri/target/release/Deskling.exe', { env, stdio: 'ignore' }); pages = new Map(); return page('stage'); }
/** 작업 관리자에서 끝내듯이 바로 끈다 */
async function crash() { const end = new Promise((r) => app.on('exit', r)); app.kill('SIGKILL'); await end; await wait(1500); }
async function page(key, tries = 60) {
  for (let i = 0; i < tries; i++) {
    for (const t of await fetch(`http://127.0.0.1:${PORT}/json`).then((r) => r.json()).catch(() => [])) {
      if (t.type !== 'page' || [...pages.values()].some((p) => p.id === t.id)) continue;
      const ws = new WebSocket(t.webSocketDebuggerUrl); if (!(await Promise.race([new Promise((r) => { ws.onopen = () => r(true); }), wait(3000)]))) continue; let n = 0; const q = new Map(); ws.onmessage = (m) => { const d = JSON.parse(m.data); q.get(d.id)?.(d); };
      const cdp = (method, params = {}) => new Promise((r) => { q.set(++n, r); ws.send(JSON.stringify({ id: n, method, params })); }), js = async (e) => { const r = (await cdp('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true })).result; if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text); return r.result.value; };
      for (let k = 0; k < 40 && !(await js('!!window.__TAURI__')); k++) await wait(50);
      pages.set(await js('window.__TAURI__.webviewWindow.getCurrentWebviewWindow().label'), { id: t.id, js, cdp, shot: async (f) => { await js('document.fonts.ready.then(() => 1)'); await wait(200); writeFileSync(join(out, f + '.png'), Buffer.from((await cdp('Page.captureScreenshot', { format: 'png' })).result.data, 'base64')); } });
    }
    if (pages.has(key)) return pages.get(key); await wait(150);
  }
  if (tries < 60) return null; throw Error('창을 찾지 못함 ' + key);
}
const until = async (f, ms = 6000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await f()) return true; await wait(60); } return false; };
const see = (d = desk) => readdirSync(d, { withFileTypes: true }).flatMap((e) => { const p = join(d, e.name); return e.isDirectory() ? [p, ...see(p)] : [`${p}|${statSync(p).size}|${statSync(p).mtimeMs}`]; }).sort();
const call = (s, c, a = {}) => s.js(`window.__TAURI__.core.invoke(${JSON.stringify(c)}, ${JSON.stringify(a)}).then((v) => v ?? null, (e) => '거절 ' + e)`), idle = (s) => until(async () => (await call(s, 'tidy_progress')).left === 0, 60000);
const press = (w, t) => w.js(`[...document.querySelectorAll('footer button')].find((b) => b.textContent === ${JSON.stringify(t)}).click()`), text = (w) => w.js('document.body.innerText'), left = () => (existsSync(rest) ? JSON.parse(readFileSync(rest, 'utf8')) : null);
const approve = async (s) => { const p = await call(s, 'tidy_plan', { level: 3 }); await call(s, 'tidy_apply', { id: p.id, picks: p.rows.map((_, i) => i), arrange: false }); return p.rows.length; };
// 시험이 도중에 끊겨도 쓰던 설정을 잃지 않게 파일에도 적어 둔다
const first = see().join('\n'), saved = join(out, 'was.json'); let was = existsSync(saved) ? JSON.parse(readFileSync(saved, 'utf8')) : null;
try {
  let s = await start(); was ??= await s.js(`['auto', 'level', 'fast', 'lang'].map((k) => localStorage.getItem(k))`); writeFileSync(saved, JSON.stringify(was));
  await s.js(`(() => { localStorage.setItem('auto', 0); localStorage.setItem('level', 3); localStorage.setItem('fast', 1); localStorage.setItem('lang', 'ko'); location.reload(); })()`); await wait(6500);
  ok('남은 일이 없으면 묻지 않음', !(await page('resume', 4)));
  // 1. 옮기는 도중에 끈다
  const all = await approve(s); await until(async () => (await call(s, 'tidy_progress')).moved >= 2, 30000); await crash();
  const r1 = left(), n = r1?.moves.length ?? 0; ok('강제로 꺼도 남은 목록이 저장됨', n > 2 && n < all, `${n}/${all}`); const names = r1.moves.map((m) => m.from.split('\\').pop()), [gone, edited] = names; const kept = readFileSync(join(desk, gone)), stat = statSync(join(desk, gone));
  rmSync(join(desk, gone)); appendFileSync(join(desk, edited), '고침'); const paused = see().join('\n');
  // 2. 다시 켜면 묻기만 한다. 알아서 정리하기가 켜져 있어도 건드리지 않는다
  s = await start(); let w = await page('resume'); ok('다시 켜면 이어서 할지 물음', await until(async () => (await text(w)).includes(`파일 ${n - 2}개가 남았습니다`)), await text(w)); const t1 = await text(w); ok('없어진 파일과 바뀐 파일은 건너뜀', t1.includes('파일이 없음') && t1.includes('그사이 내용이 달라짐'), t1); await w.shot('1이어서 하기');
  await w.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] }); await w.shot('2밝은 화면'); ok('화면이 옆으로 넘치지 않음', await w.js('document.documentElement.scrollWidth <= innerWidth'));
  await s.js(`window.__TAURI__.event.emit('auto', true)`); await wait(7000); ok('답하기 전에는 옮기지 않음', see().join('\n') === paused); await s.js(`window.__TAURI__.event.emit('auto', false)`);
  // 3. 답하지 않고 끄면 다시 묻는다
  await crash(); s = await start(); w = await page('resume'); ok('답하지 않으면 다음에 다시 물음', await until(async () => (await text(w)).includes(`파일 ${n - 2}개가 남았습니다`)));
  await press(w, '이어서 하기'); const p = await page('plan'); await until(async () => (await call(s, 'tidy_progress')).left > 0); await idle(s); ok('남은 파일만 마저 옮김', names.slice(2).every((f) => !existsSync(join(desk, f))) && existsSync(join(desk, edited)) && !existsSync(join(desk, gone))); ok('다 옮기면 알림', await until(async () => (await text(p)).includes(`파일 ${n - 2}개를 옮겼습니다`)), await text(p)); ok('저장한 목록을 지움', await until(() => !existsSync(rest)));
  let past = (await call(s, 'tidy_history')).items; ok('기록이 한 묶음으로 남음', past.length === all - 2 && new Set(past.map((d) => d.batch)).size === 1, `${past.length}/${all}`);
  // 4. 되돌리는 도중에 꺼도 이어진다
  await call(s, 'tidy_undo', { ids: past.map((d) => d.id) }); await until(async () => (await call(s, 'tidy_progress')).undone >= 2, 30000); await crash(); const u = left()?.undos.length; ok('되돌리던 목록이 저장됨', u > 0 && u < past.length, u);
  s = await start(); w = await page('resume'); ok('되돌리던 일도 물음', await until(async () => (await text(w)).includes(`되돌리던 ${u}개가 남았습니다`)), await text(w)); await w.shot('3되돌리기'); await press(w, '이어서 하기'); await until(async () => (await call(s, 'tidy_progress')).left > 0); await idle(s);
  past = (await call(s, 'tidy_history')).items; ok('모두 되돌림', past.every((d) => d.undone) && !existsSync(rest));
  // 5. 그만두면 다시 묻지 않는다. 되돌린 파일은 계획에 나오지 않으므로 기록을 비우고 시작한다
  await crash(); rmSync(join(out, 'history.jsonl'), { force: true }); s = await start(); await approve(s); await until(async () => (await call(s, 'tidy_progress')).moved >= 1, 30000); await crash(); s = await start(); w = await page('resume'); await until(async () => (await text(w)).includes('남았습니다')); const h = (await call(s, 'panel', { which: 'history' }), await page('history')); ok('기록 창에서도 다시 열 수 있음', await until(async () => (await text(h)).includes('지난번에 하던 정리'))); await h.shot('4기록');
  const before = see().join('\n'); await press(w, '그만두기'); ok('그만두면 목록을 지우고 파일은 그대로 둠', await until(() => !existsSync(rest)) && see().join('\n') === before);
  past = (await call(s, 'tidy_history')).items; await call(s, 'tidy_undo', { ids: past.map((d) => d.id) }); await wait(300); await idle(s);
  // 6. 동의를 거두면 지운다
  await crash(); rmSync(join(out, 'history.jsonl'), { force: true }); s = await start(); ok('그만둔 뒤에는 묻지 않음', !(await page('resume', 14))); await approve(s); await until(async () => (await call(s, 'tidy_progress')).moved >= 1, 30000); await crash(); s = await start(); await page('resume'); await call(s, 'consent_set', { level: 0 }); ok('동의를 거두면 남은 목록을 지움', await until(() => !existsSync(rest)));
  past = (await call(s, 'tidy_history')).items; await call(s, 'tidy_undo', { ids: past.map((d) => d.id) }); await wait(300); await idle(s);
  writeFileSync(join(desk, gone), kept); const { utimesSync, truncateSync } = await import('node:fs'); utimesSync(join(desk, gone), stat.atimeMs / 1000, stat.mtimeMs / 1000);
  const strip = (x) => x.split('\n').filter((l) => !l.includes(edited) && !l.includes(gone)).join('\n'); ok('연습용 폴더가 처음과 같음', strip(see().join('\n')) === strip(first));
} catch (e) { bad++; console.log('오류', e.message); } finally {
  try { const s = await page('stage'); await s.js(`(() => { const w = ${JSON.stringify(was)}; if (w) ['auto', 'level', 'fast', 'lang'].forEach((k, i) => w[i] === null ? localStorage.removeItem(k) : localStorage.setItem(k, w[i])); })()`); await wait(6000); rmSync(saved); } catch { bad++; console.log('쓰던 설정을 되돌리지 못함', saved); } app.kill();
}
console.log(readFileSync(join(out, 'log.txt'), 'utf8').split('\n').filter((l) => /오류|못함/.test(l)).join('\n')); console.log(bad ? `실패 ${bad}개` : '모두 통과'); process.exit(bad ? 1 : 0);
