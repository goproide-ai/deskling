// AI로 정리 요청하기를 이 PC 안의 가짜 서버로 시험한다. 진짜 AI 회사에는 아무것도 보내지 않는다. 파일 3개만 옮기고 모두 되돌린다. node app/ai.check.mjs 장면폴더 바탕화면
import { spawn } from 'node:child_process'; import { mkdirSync, readFileSync, writeFileSync, existsSync, rmSync, readdirSync, statSync } from 'node:fs'; import { createHash, generateKeyPairSync, createSign, randomBytes } from 'node:crypto'; import { join } from 'node:path'; import { createServer } from 'node:http';
const [out, desk] = process.argv.slice(2), PORT = 9349, wait = (ms) => new Promise((r) => setTimeout(r, ms)); mkdirSync(out, { recursive: true }); if (!desk) throw Error('바탕화면을 적어야 합니다');
let bad = 0; const ok = (name, v, more) => { if (!v) bad++; console.log(v ? '통과' : '실패', name, v ? '' : more ?? ''); };
// ── 가짜 서버 ──
const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 }), other = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey, b64 = (x) => Buffer.from(typeof x === 'string' ? x : JSON.stringify(x)).toString('base64url');
const KEY = 'sk-ant-' + 'test'.repeat(8), GEM = 'AItest' + 'x'.repeat(30); let hits = [], mode = {}, codes = new Map(), refresh = null, access = null, pick = () => [], base = '';
const jwt = (c, key = privateKey) => { const d = `${b64({ alg: 'RS256', kid: 'k1' })}.${b64(c)}`; return `${d}.${createSign('RSA-SHA256').update(d).sign(key).toString('base64url')}`; };
const server = createServer(async (q, r) => {
  let body = ''; for await (const c of q) body += c; const url = new URL(q.url, base), h = q.headers; hits.push({ path: url.pathname, method: q.method, h, body });
  const send = (code, v, type = 'application/json') => { r.writeHead(code, { 'Content-Type': type }); r.end(typeof v === 'string' ? v : JSON.stringify(v)); };
  const answer = (text) => JSON.stringify({ moves: pick(JSON.parse(text)), note: '가짜 서버가 만든 계획입니다.' });
  if (mode.slow) await wait(mode.slow);
  if (url.pathname === '/.well-known/jwks.json') return send(200, { keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256' }] });
  if (url.pathname === '/api/accounts/oauth/revoke') return send(mode.revoke ?? 200, {});
  if (url.pathname === '/api/accounts/oauth/token') {
    const f = new URLSearchParams(body); if (mode.token) return send(400, { error: mode.token });
    if (f.get('grant_type') === 'refresh_token') { if (f.get('refresh_token') !== refresh || f.has('scope')) return send(400, { error: 'invalid_grant' }); }
    else { const c = codes.get(f.get('code')); codes.delete(f.get('code')); if (!c || c.redirect !== f.get('redirect_uri') || createHash('sha256').update(f.get('code_verifier')).digest('base64url') !== c.challenge || f.get('client_id') !== c.client) return send(400, { error: 'invalid_grant' }); mode.nonce = c.nonce; }
    access = 'at_' + randomBytes(8).toString('hex'); refresh = 'rt_' + randomBytes(8).toString('hex');
    const c = { iss: base, aud: f.get('client_id'), exp: Date.now() / 1000 + 3600 | 0, nonce: mode.nonce, email: 'tester@example.com', ...mode.claims };
    return send(200, { access_token: access, refresh_token: refresh, id_token: jwt(c, mode.forged ? other : privateKey), expires_in: mode.short ? 60 : 3600, scope: mode.scope ?? 'openid chatgpt.tokens.use.direct' });
  }
  if (url.pathname === '/v1/models') { if (h['x-api-key']) return send(h['x-api-key'] === KEY ? 200 : 401, h['x-api-key'] === KEY ? { data: [] } : { type: 'error', error: { type: 'authentication_error' } }); return h.authorization === `Bearer ${access}` ? send(200, { models: [{ slug: 'hidden', visibility: 'hide' }, { slug: 'test-model', visibility: 'list' }] }) : send(401, { error: { code: 'invalid_token' } }); }
  if (url.pathname === '/v1beta/models') return h['x-goog-api-key'] === GEM ? send(200, { models: [] }) : send(400, { error: { code: 400, status: 'INVALID_ARGUMENT', details: [{ reason: 'API_KEY_INVALID' }] } });
  if (url.pathname === '/v1/responses') { const b = JSON.parse(body); if (mode.limit) return send(429, { error: { code: 'subscription_sharing_usage_limit_exceeded' } }); const t = answer(b.input[0].content[0].text), ev = (v) => `event: ${v.type}\ndata: ${JSON.stringify(v)}\n\n`; return send(200, ev({ type: 'response.output_text.delta', delta: t.slice(0, 9) }) + ev({ type: 'response.output_text.delta', delta: t.slice(9) }) + (mode.cut ? '' : ev({ type: 'response.completed', response: {} })), 'text/event-stream'); }
  if (url.pathname === '/v1/messages') { const b = JSON.parse(body); return send(200, { stop_reason: mode.stop ?? 'end_turn', content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: answer(b.messages[0].content) }] }); }
  if (url.pathname === '/v1beta/interactions') { const b = JSON.parse(body); return send(200, { status: 'completed', steps: [{ type: 'thought' }, { type: 'model_output', content: [{ type: 'text', text: answer(b.input) }] }] }); }
  if (url.pathname === '/redirect') { r.writeHead(302, { Location: '/v1/models' }); return r.end(); }
  send(404, {});
});
await new Promise((r) => server.listen(0, '127.0.0.1', r)); base = `http://127.0.0.1:${server.address().port}`;
// ── 앱 ──
const env = { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}`, TECHNYONG_HISTORY: join(out, 'history.jsonl'), TECHNYONG_LOG: join(out, 'log.txt'), TECHNYONG_CONSENT: join(out, 'consent.json'), TECHNYONG_AI: base, TECHNYONG_DRY: '1' }; for (const k of ['TECHNYONG_DO', 'TECHNYONG_ONLY', 'TECHNYONG_DESK', 'TECHNYONG_AUTO']) delete env[k]; for (const f of ['history.jsonl', 'keep.json', 'folders.json', 'ai.bin', 'ai-test.bin', 'log.txt']) rmSync(join(out, f), { force: true });
writeFileSync(env.TECHNYONG_CONSENT, JSON.stringify({ version: 4, agreed: true, at: 1798300000 }));
const log = () => readFileSync(env.TECHNYONG_LOG, 'utf8'), pages = new Map(), app = spawn(process.env.EXE ?? 'src-tauri/target/release/Deskling.exe', { env, stdio: 'ignore' });
async function page(key) {
  for (let i = 0; i < 60; i++) {
    const all = await fetch(`http://127.0.0.1:${PORT}/json`).then((r) => r.json()).catch(() => []); for (const [k, p] of pages) if (!all.some((t) => t.id === p.id)) pages.delete(k);
    for (const t of all) {
      if (t.type !== 'page' || [...pages.values()].some((p) => p.id === t.id)) continue;
      const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r) => { ws.onopen = r; }); let n = 0; const q = new Map(); ws.onmessage = (m) => { const d = JSON.parse(m.data); q.get(d.id)?.(d); };
      const cdp = (method, params = {}) => new Promise((r) => { q.set(++n, r); ws.send(JSON.stringify({ id: n, method, params })); });
      const js = async (expression) => { const r = (await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result; if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text); return r.result.value; };
      for (let k = 0; k < 40 && !(await js('!!window.__TAURI__')); k++) await wait(50);
      pages.set(await js('window.__TAURI__.webviewWindow.getCurrentWebviewWindow().label'), { id: t.id, send: cdp, js, shot: async (f) => { await js('document.fonts.ready.then(() => 1)'); writeFileSync(join(out, f + '.png'), Buffer.from((await cdp('Page.captureScreenshot', { format: 'png' })).result.data, 'base64')); } });
    }
    if (pages.has(key)) return pages.get(key); await wait(150);
  }
  throw Error('창을 찾지 못함 ' + key);
}
const until = async (f, ms = 6000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await f()) return true; await wait(80); } return false; };
const see = () => readdirSync(desk, { withFileTypes: true }).map((e) => { const p = join(desk, e.name), t = statSync(p); return e.isFile() ? `${e.name}|${t.size}|${t.mtimeMs}` : e.name; }).sort().join('\n');
const first = see(); let was = null, call = null;
try {
  const s = await page('stage'); was = await s.js(`['auto', 'level', 'fast', 'lang'].map((k) => localStorage.getItem(k))`);
  await s.js(`(() => { localStorage.setItem('auto', 0); localStorage.setItem('level', 2); localStorage.setItem('fast', 1); localStorage.setItem('lang', 'ko'); location.reload(); })()`); await wait(1500);
  call = (c, a = {}) => s.js(`window.__TAURI__.core.invoke(${JSON.stringify(c)}, ${JSON.stringify(a)}).then((v) => v ?? null, (e) => '거절 ' + e)`);
  await call('panel', { which: 'ai' }); const p = await page('ai'), t = (q) => p.js(`document.querySelector(${JSON.stringify(q)})?.textContent ?? ''`), click = async (name) => { await until(() => p.js(`[...document.querySelectorAll('button')].some((b) => b.textContent === ${JSON.stringify(name)} && !b.disabled)`)); return p.js(`(() => { const b = [...document.querySelectorAll('button')].find((b) => b.textContent === ${JSON.stringify(name)}); if (!b || b.disabled) throw Error('단추 없음 ' + ${JSON.stringify(name)}); b.click(); })()`); }, has = (x, ms) => until(async () => (await p.js('document.body.innerText')).includes(x), ms);
  const fit = () => p.js('document.documentElement.scrollWidth <= innerWidth');
  // 전송 동의
  ok('처음 화면에 계정과 보내는 정보가 보임', await has('아래 개인 계정에 연결해') && await has('보내는 데 동의합니다')); await wait(200); await p.shot('1동의'); ok('동의 화면이 넘치지 않음', await p.js(`(() => { const m = document.querySelector('main'); return m.scrollHeight <= m.clientHeight + 1; })()`));
  ok('동의 전에는 요청을 거절', String(await call('ai_ask', { request: '정리' })).includes('동의하기 전에는')); ok('동의 전에는 아무것도 보내지 않음', hits.length === 0);
  await p.js(`document.querySelector('summary').click()`); await wait(200); await p.shot('2자세히'); ok('자세히 보기에 받는 곳까지 나옴', await has('30일 동안 보관합니다')); await p.js(`document.querySelector('summary').click()`);
  // API 키
  const paste = (i, v) => p.js(`(() => { const b = document.querySelectorAll('input[type=password]')[${i}]; b.value = ${JSON.stringify(v)}; [...b.parentElement.querySelectorAll('button')].find((x) => x.textContent === '연결').click(); })()`);
  await paste(1, KEY); ok('다른 회사의 키는 보내지 않고 거절', (await has('이 회사의 API 키가 아닙니다')) && hits.length === 0);
  await paste(0, KEY + 'wrong'); ok('틀린 Claude 키를 알려 줌', await has('키나 로그인 정보가 맞지 않습니다')); await paste(1, GEM + 'wrong'); await wait(500); ok('틀린 Gemini 키를 알려 줌', await has('키나 로그인 정보가 맞지 않습니다'));
  await paste(0, KEY); ok('Claude 연결', await has('정리 방법을 적으면')); ok('연결하면 전송 동의를 저장', (await call('ai_state')).agreed); await paste(0, GEM); ok('Gemini 연결', await until(async () => (await call('ai_state')).gemini));
  // ChatGPT 로그인. 브라우저가 할 일을 대신한다
  const enter = async (how = {}) => {
    const n = log().split('로그인 주소 ').length; await click('Continue with ChatGPT'); await until(() => log().split('로그인 주소 ').length > n); const u = new URL(log().split('로그인 주소 ').at(-1).split('\n')[0]), g = (k) => u.searchParams.get(k), back = g('redirect_uri');
    if (how.wrong) { const r = await fetch(`${back}?code=x&state=wrong`); ok('state가 다르면 무시', r.status === 404); }
    const client = g('client_id') === 'dynamic_agent_client' ? 'oaiapp_test1' : g('client_id'), code = randomBytes(8).toString('hex'); codes.set(code, { redirect: back, challenge: g('code_challenge'), client, nonce: g('nonce') });
    const r = await fetch(`${back}?${how.error ? `error=${how.error}` : `code=${code}&client_id=${how.client ?? client}`}&state=${encodeURIComponent(g('state'))}`); await r.text(); return u.searchParams;
  };
  const no = async (name, set, how, say) => { mode = set; await enter(how); await until(async () => !(await call('ai_state')).logging); ok(name, (await has(say)) && !(await call('ai_state')).gpt); mode = {}; await wait(150); };
  await no('허락하지 않으면 연결하지 않음', {}, { error: 'access_denied', wrong: true }, '허락하지 않았습니다'); await no('가짜 서명은 거절', { forged: true }, {}, '마치지 못했습니다'); await no('다른 앱의 신분증은 거절', { claims: { aud: 'oaiapp_other' } }, {}, '마치지 못했습니다');
  await no('다른 nonce는 거절', { claims: { nonce: 'x' } }, {}, '마치지 못했습니다'); await no('지난 신분증은 거절', { claims: { exp: 1 } }, {}, '마치지 못했습니다'); await no('요금제 권한이 없으면 거절', { scope: 'openid' }, {}, '요금제 사용을 허락하지');
  await click('Continue with ChatGPT'); await until(async () => (await call('ai_state')).logging); await p.shot('3로그인 중'); await click('그만두기'); ok('로그인을 그만둘 수 있음', (await has('로그인을 그만두었습니다')) && !(await call('ai_state')).logging);
  mode = { short: true }; const q = await enter(); ok('ChatGPT 연결', await until(async () => (await call('ai_state')).gpt)); mode = {}; ok('받아 둔 번호로 다시 로그인', q.get('client_id') === 'oaiapp_test1' && !q.has('agent_name_hint')); ok('고정된 PC 번호', /^urn:uuid:[0-9a-f-]{36}$/.test(q.get('ext_agent_host_id')) && q.get('code_challenge_method') === 'S256' && q.get('redirect_uri').startsWith('http://127.0.0.1:'));
  ok('요금제 안내를 한 번 보임', await has('ChatGPT 요금제로 요청합니다')); await wait(200); await p.shot('4모두 연결'); await p.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] }); await wait(200); await p.shot('4밝은 연결'); await p.send('Emulation.setEmulatedMedia', { features: [] }); await click('알겠습니다'); await wait(300); ok('안내는 다시 나오지 않음', !(await p.js('document.body.innerText')).includes('ChatGPT 요금제로 요청합니다')); ok('화면이 옆으로 넘치지 않음', await fit());
  // 저장한 파일과 기록에 비밀이 없다
  const bin = readFileSync(join(out, 'ai-test.bin')).toString('latin1'), secrets = [KEY, GEM, access, refresh]; ok('저장 파일은 암호화됨', secrets.every((x) => !bin.includes(x))); ok('화면 저장소에 비밀이 없음', !(await p.js('JSON.stringify(localStorage)')).match(/sk-ant|at_|rt_|AItest/)); ok('진짜 저장 파일은 만들지 않음', !existsSync(join(out, 'ai.bin')));
  // 요청. 파일 3개만 고르고 엉뚱한 답을 섞는다
  const TRIP = '정리하뇽 AI 시험'; let small = [];
  pick = (v) => { small = v.files.filter((f) => statSync(join(desk, f.name)).size < 2e8).slice(0, 3); return [...small.map((f) => ({ id: f.id, folder: TRIP })), { id: 99999, folder: TRIP }, { id: -1, folder: TRIP }, { id: small[0].id, folder: '../밖' }, { id: small[1].id, folder: 'C:\\밖' }]; };
  const write = (v) => p.js(`(() => { const b = document.querySelector('textarea'); b.value = ${JSON.stringify(v)}; b.dispatchEvent(new Event('input')); })()`), WISH = '사진 세 장을 시험 폴더에 넣어 주세요';
  const planned = async (who) => { await call('plan_usual'); if (pages.has('plan')) await until(async () => !(await pages.get('plan').js('document.body.innerText')).includes('AI에 요청')); hits = []; await call('ai_pick', { which: who }); await wait(200); await write(WISH); await click('계획 받기'); const w = await page('plan'); const good = await until(async () => (await w.js('document.body.innerText')).includes('AI에 요청')); return [w, good]; };
  mode = { slow: 700 }; await call('ai_pick', { which: 'gpt' }); await wait(200); await write(WISH); await click('계획 받기'); ok('기다리는 동안 알려 줌', await has('ChatGPT의 답을 기다리고')); await p.shot('5기다리는 중'); await click('그만두기'); ok('그만두면 알려 줌', await has('요청을 그만두었습니다')); await wait(3500); ok('늦게 온 답은 버림', !(await fetch(`http://127.0.0.1:${PORT}/json`).then((r) => r.json())).some((x) => x.type === 'page' && x.title.includes('정리 시작'))); mode = {};
  ok('만료가 가까우면 토큰을 갱신', hits.some((h) => h.path.endsWith('/token') && h.body.includes('refresh_token')));
  let [w, good] = await planned('gpt'); ok('ChatGPT 계획이 계획 창에 뜸', good); await wait(300); await w.shot('6AI 계획'); await w.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] }); await wait(200); await w.shot('7밝은 AI 계획'); await w.send('Emulation.setEmulatedMedia', { features: [] });
  const req = hits.find((h) => h.path === '/v1/responses'), b = JSON.parse(req.body), sent = JSON.parse(b.input[0].content[0].text); ok('ChatGPT 요청 모양', b.model === 'test-model' && b.store === false && b.stream === true && Object.keys(b).sort().join() === 'input,instructions,model,store,stream');
  ok('이름·종류·날짜만 보냄', sent.files.every((f) => Object.keys(f).sort().join() === 'created,edited,id,name,type') && Object.keys(sent).sort().join() === 'desktop,files,folders,request,today,wallpaper' && sent.wallpaper === 'not attached'); ok('경로와 바로가기를 보내지 않음', !/Users|gopro|OneDrive/.test(req.body) && !sent.files.some((f) => /\.(lnk|url|ini)$/i.test(f.name))); const local = (t) => new Date(t - new Date(t).getTimezoneOffset() * 6e4).toISOString().slice(0, 10), real = (f) => statSync(join(desk, f.name)); ok('오늘 날짜를 알림', sent.today === local(Date.now()), sent.today); ok('만든 날짜와 고친 날짜가 맞음', sent.files.every((f) => f.created === local(real(f).birthtimeMs) && f.edited === local(real(f).mtimeMs))); console.log('오늘 만든 파일', sent.files.filter((f) => f.created === sent.today).length, '최근 7일', sent.files.filter((f) => Date.now() - real(f).mtimeMs < 6048e5).length); console.log('보낸 파일', sent.files.length, '폴더', sent.folders.length);
  const pl = await call('tidy_plan', { level: 2 }); ok('엉뚱한 답을 빼고 3개만 남김', pl.rows.length === 3 && pl.rows.every((r) => r.folder === TRIP && r.new_folder), JSON.stringify(pl.rows)); ok('확인 전에는 그대로', see() === first);
  // 보통 계획으로 돌아가기, 다른 회사
  await w.js(`[...document.querySelectorAll('button')].find((b) => b.textContent === '보통 계획 보기').click()`); ok('보통 계획으로 돌아감', await until(async () => !(await w.js('document.body.innerText')).includes('AI에 요청')));
  [w, good] = await planned('claude'); let m = hits.find((h) => h.path === '/v1/messages'), c = JSON.parse(m?.body ?? '{}'); ok('Claude 계획', good && m.h['x-api-key'] === KEY && m.h['anthropic-version'] === '2026-10-21' && c.model === 'claude-opus-5-6' && c.output_config.format.type === 'json_schema'); ok('Claude 요청은 Claude로만', hits.every((h) => h.path === '/v1/messages'));
  [w, good] = await planned('gemini'); m = hits.find((h) => h.path === '/v1beta/interactions'); c = JSON.parse(m?.body ?? '{}'); ok('Gemini 계획', good && m.h['x-goog-api-key'] === GEM && c.store === false && hits.length === 1);
  // 오류
  const says = async (name, set, who, say) => { mode = set; await call('ai_pick', { which: who }); await wait(150); await click('계획 받기'); ok(name, await has(say)); mode = {}; };
  await says('사용량을 다 쓰면 알려 줌', { limit: true }, 'gpt', 'ChatGPT 사용량을 다 썼습니다'); await wait(150); await p.shot('8사용량'); await says('끊긴 답은 쓰지 않음', { cut: true }, 'gpt', 'AI의 답을 읽지 못했습니다'); await says('거절을 알려 줌', { stop: 'refusal' }, 'claude', 'AI가 이 요청을 거절했습니다'); await says('잘린 답은 쓰지 않음', { stop: 'max_tokens' }, 'claude', 'AI의 답을 읽지 못했습니다');
  // 실제로 옮기기. 하나는 체크를 푼다
  [w, good] = await planned('claude'); await until(async () => (await w.js(`document.querySelectorAll('main label.row input:checked').length`)) === 3); await w.js(`document.querySelectorAll('main label.row input')[2].click()`); await wait(200); const left = await w.js(`document.querySelectorAll('main label.row .name')[2].textContent`), gone = small.map((f) => f.name).filter((n) => n !== left), sum = (f) => createHash('sha256').update(readFileSync(f)).digest('hex'), sums = gone.map((n) => sum(join(desk, n)));
  ok('확인 단추에 고른 수가 보임', (await w.js(`document.querySelector('.go').textContent`)) === '2개 옮기기'); ok('AI 계획에서 푼 체크는 저장하지 않음', !existsSync(join(out, 'keep.json'))); await w.js(`document.querySelector('.go').click()`);
  ok('확인한 2개만 새 폴더로 옮김', (await until(() => gone.every((n) => existsSync(join(desk, TRIP, n))), 45000)) && existsSync(join(desk, left))); await until(async () => (await call('tidy_progress')).left === 0, 15000); ok('내용이 그대로임', gone.every((n, i) => sum(join(desk, TRIP, n)) === sums[i])); await wait(400); await w.shot('9옮긴 뒤');
  await call('tidy_undo', { ids: (await call('tidy_history')).items.map((d) => d.id) }); ok('모두 되돌리고 새 폴더도 치움', await until(async () => see() === first && (await call('tidy_progress')).left === 0, 45000));
  // 오늘 만든 파일. 시험용 파일 2개를 바탕화면에 만들고 예시 1번을 눌러 끝까지 간다
  const today = local(Date.now()), tmp = ['정리하뇽 시험 가.txt', '정리하뇽 시험 나.txt']; if (tmp.some((n) => existsSync(join(desk, n))) || existsSync(join(desk, today))) throw Error('같은 이름이 이미 있음');
  const before = pick; let all = 0; try {
    tmp.forEach((n) => writeFileSync(join(desk, n), n)); pick = (v) => { const t = v.files.filter((f) => f.created === v.today); all = t.length; return t.map((f) => ({ id: f.id, folder: v.today })); }; await call('plan_usual'); await call('ai_pick', { which: 'claude' }); await wait(200);
    await click('오늘 바탕화면에 생성된 파일들을 오늘 날짜 폴더를 만들어서 넣어줘'); await wait(150); await p.shot('11예시'); await click('계획 받기'); w = await page('plan'); ok('예시를 누르면 계획까지 감', await until(async () => (await w.js('document.body.innerText')).includes('오늘 날짜 폴더를 만들어서'))); await wait(300); await w.shot('12오늘 날짜');
    const q2 = await call('tidy_plan', { level: 2 }); ok('오늘 만든 파일이 오늘 날짜 폴더로 감', tmp.every((n) => q2.rows.some((r) => r.name === n)) && q2.rows.length === all && q2.rows.every((r) => r.folder === today && r.new_folder)); await call('plan_usual'); await wait(500); await click('계획 받기'); await until(async () => (await w.js('document.body.innerText')).includes('오늘 날짜 폴더를 만들어서')); await wait(500);
    await w.js(`[...document.querySelectorAll('main label.row')].forEach((r) => { if (!${JSON.stringify(tmp)}.includes(r.querySelector('.name').textContent)) r.querySelector('input').click(); })`); await wait(200); ok('시험용 2개만 남김', (await w.js(`document.querySelector('.go').textContent`)) === '2개 옮기기', await w.js(`[document.querySelector('.go').textContent, ...[...document.querySelectorAll('main label')].map((r) => r.className + ':' + r.innerText + ':' + r.querySelector('input').checked)].join(' | ')`)); await w.shot('12남긴 뒤'); await w.js(`document.querySelector('.go').click()`);
    ok('날짜 폴더를 만들어 옮김', await until(() => tmp.every((n) => existsSync(join(desk, today, n))), 45000), JSON.stringify(await call('tidy_progress'))); await until(async () => (await call('tidy_progress')).left === 0, 15000);
    await call('tidy_undo', { ids: (await call('tidy_history')).items.filter((d) => !d.undone).map((d) => d.id) }); ok('되돌리면 날짜 폴더도 사라짐', await until(() => tmp.every((n) => existsSync(join(desk, n))) && !existsSync(join(desk, today)), 45000)); await until(async () => (await call('tidy_progress')).left === 0, 10000);
  } finally { for (const n of tmp) for (const f of [join(desk, n), join(desk, today, n)]) if (existsSync(f) && readFileSync(f, 'utf8') === n) rmSync(f); pick = before; await call('plan_usual'); }
  // 만료, 연결 끊기, 동의 거두기
  [w, good] = await planned('claude'); ok('되돌린 파일도 다시 부탁하면 계획에 넣음', (await call('tidy_plan', { level: 2 })).rows.length === 3); await call('plan_usual');
  access = 'gone'; await says('접근 토큰이 막히면 갱신해서 이어 감', {}, 'gpt', '계획을 받았습니다'); await call('plan_usual'); access = 'gone'; refresh = 'gone'; await says('갱신도 안 되면 다시 로그인하라고 함', {}, 'gpt', '다시 로그인하세요'); ok('끝난 로그인은 지움', !(await call('ai_state')).gpt);
  await enter(); await until(async () => (await call('ai_state')).gpt); hits = []; await wait(200); await click('동의 거두기'); ok('동의를 거두면 다시 물음', (await has('보내는 데 동의합니다')) && String(await call('ai_ask', { request: 'a' })).includes('동의') && hits.length === 0); await wait(150); await p.shot('13거둠'); await click('동의하고 계속'); ok('다시 동의하면 요청 칸이 나옴', await has('정리 방법을 적으면')); hits = []; ok('끊으면 서버에도 알림', (await call('ai_forget', { which: 'gpt' })) === true && hits.some((h) => h.path.endsWith('/revoke') && h.body.includes('refresh_token'))); await call('ai_forget', { which: 'claude' }); await call('ai_forget', { which: 'gemini' }); const st = await call('ai_state'); ok('모두 끊김', !st.gpt && !st.claude && !st.gemini && st.pick === null);
  // 영어
  await call('set_lang', { en: true }); ok('영어 화면', await has('Connects to your own account')); await p.shot('10영어'); await call('set_lang', { en: false });
  ok('기록에 비밀이 없음', ![KEY, GEM, 'at_', 'rt_', 'tester@', ...small.map((f) => f.name)].some((x) => log().includes(x))); ok('메뉴에 있음', /메뉴 문구 정리 시작, AI로 정리 요청하기, 똑같은 파일/.test(log()));
} catch (e) { bad++; console.log('오류', e.message); } finally {
  try { if (see() !== first && call) { const h = (await call('tidy_history')).items.filter((d) => !d.undone); await call('tidy_undo', { ids: h.map((d) => d.id) }); await call('tidy_flush'); await wait(1500); } } catch (e) { console.log('되돌리기 오류', e.message); }
  try { const s = await page('stage'); await s.js(`(() => { const w = ${JSON.stringify(was)}; if (w) ['auto', 'level', 'fast', 'lang'].forEach((k, i) => w[i] === null ? localStorage.removeItem(k) : localStorage.setItem(k, w[i])); })()`); await wait(6000); } catch { /* 이미 꺼짐 */ } app.kill(); server.close(); server.closeAllConnections();
}
ok('바탕화면이 처음과 같음', see() === first); console.log(log().split('\n').filter((l) => /오류/.test(l)).join('\n')); console.log(bad ? `실패 ${bad}개` : '모두 통과'); process.exit(bad ? 1 : 0);
