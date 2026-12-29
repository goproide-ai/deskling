import { Technyong } from '../src/character/motion.js';
import { World } from '../src/character/world.js';
import { tr, files, things, share, onLang } from './text.js'; import { icon as themed, frame } from './theme.js';
const { invoke } = window.__TAURI__.core;
const log = (text) => invoke('log', { text });
addEventListener('error', (e) => log('오류 ' + e.message)); addEventListener('unhandledrejection', (e) => log('오류 ' + e.reason));
addEventListener('contextmenu', (e) => { e.preventDefault(); if (!down && !leaving) openMenu(); });

const BOX = { w: 360, h: 320, x: 180, y: 262 }; // 창 크기와 창 안의 발 위치
const start = await invoke('start'); // { scale, icon, rooms, todo }
const K = start.scale, SIZE = start.icon, TALL = Math.min(SIZE * 3.3, 150); // 정리하뇽 단위 1 = 화면 K px
const unit = (r) => ({ x: r.x / K, y: r.y / K, w: r.w / K, h: r.h / K });
const read = (rooms) => new World(rooms.map((r) => ({ ...unit(r.full), work: unit(r.work), zoom: r.scale / K })), TALL);
let world = read(start.rooms); const home = world.rooms[0];
const t = new Technyong({ height: TALL, x: (home.l + home.r) / 2, y: home.b - 40, iconSize: SIZE });
const stage = document.getElementById('stage'), body = t.rig.root;
stage.setAttribute('viewBox', `0 0 ${BOX.w} ${BOX.h}`); t.fx.classList.add('fx'); body.classList.add('body'); stage.append(t.node);

// ── 마우스 ──────────────────────────────────
let mouse = [-1e6, -1e6], over = false, down = null;
const world2box = () => [mouse[0] - t.x + BOX.x, mouse[1] - t.y + BOX.y];
function touching() {
  const [x, y] = world2box(); if (x < 0 || y < 0 || x > BOX.w || y > BOX.h) return false;
  const e = document.elementFromPoint((x / BOX.w) * innerWidth, (y / BOX.h) * innerHeight); return !!e && body.contains(e);
}
body.addEventListener('pointerdown', (e) => { if (e.button) return; body.setPointerCapture(e.pointerId); down = { at: [...mouse], dx: t.x - mouse[0], dy: t.y - mouse[1], held: false }; });
// 한 번 누르면 아는 체하고, 두 번 누르면 느긋느긋과 호다닥을 오간다
let second = 0;
function tap() {
  if (second) { clearTimeout(second); second = 0; setFast(!hurry); return; }
  second = setTimeout(() => { second = 0; if (leaving) return; t.notice(); log('클릭'); if (copies) { copies = 0; invoke('panel', { which: 'dupes' }); } else showPast(); }, 250);
}
// 누르면 옮긴 기록을 보여 준다. 기록이 없으면 말로 알린다
async function showPast() {
  const r = await invoke('tidy_history'); if (r.items.length || r.waiting.length) invoke('panel', { which: 'history' }); else say(tr('아직 옮긴 파일이 없다뇽', 'Nothing moved yet'), 1.8);
}
const working = () => !!job && t.script === job;
let hurry = localStorage.getItem('fast') === '1', job = null;
function setFast(on, quiet) {
  hurry = on; localStorage.setItem('fast', on ? '1' : '0'); invoke('mark_fast', { on }); log('호다닥 정리하뇽 ' + on); if (quiet) return;
  say(on ? tr('호다닥 정리하뇽!', 'Zippy Deskling!') : tr('느긋느긋 정리하뇽!', 'Easy Deskling!'), 1.8); if (t.up <= 0) t.hop(on ? 26 : 12); t.sp.ear.vel += 300;
  // 켜자마자 달려 나가 빨라진 것을 보여 준다
  if (on && !leaving && !working() && !t.item && !t.walk && !t.held) t.run(dash());
}
// ── 메뉴와 숨기 ──
let menu = false, leaving = false, hidden = false, lifted = false;
async function openMenu() { if (menu) return; menu = true; log('메뉴 열림'); try { await invoke('popup'); } finally { menu = false; log('메뉴 닫힘'); } }
// 파일을 들고 있으면 다 옮긴 뒤에 숨는다
function hide() {
  if (hidden || leaving) return; leaving = 'soon'; log('숨기 요청');
  if (working() && lifted) say(tr('이것만 옮기고 숨는다뇽', "I'll hide after this one"), 1.8);
}
function* bye() {
  yield* t.face('front'); say(tr('트레이 아이콘을 누르면 나온다뇽', 'Click my tray icon to call me'), 2.2); yield* t.wait(2.2);
  stage.classList.add('away'); yield* t.wait(0.4); hidden = true; leaving = false; invoke('visible', { on: false }); log('숨음');
}
async function show() {
  if (leaving) { stay(); return; } if (!hidden) return;
  world = read(await invoke('rooms')); if (!hidden) return; // 숨은 사이 모니터 구성이 바뀌었을 수 있다
  [t.x, t.y] = world.inside(t.x, t.y, world.room(t.x, t.y)); hidden = false; step(); await invoke('visible', { on: true });
  prev = performance.now(); requestAnimationFrame(loop); stage.classList.remove('away'); t.run(t.greet()); if (copies) tellCopies(); log('나옴');
}
function stay() { leaving = false; stage.classList.remove('away'); }
const { listen } = window.__TAURI__.event;
listen('hide', () => (hidden ? show() : hide())); listen('call', show);
function* dash() { yield* t.hopWait(26); const p = yield* open(world.room(t.x, t.y), 260); if (p) yield* go(...p); yield* t.face('front'); }
function letGo() {
  if (!down) return; const d = down; down = null; stage.classList.remove('held');
  if (!d.held) { tap(); return; }
  { t.release(); log(`놓음 ${Math.round(t.x)},${Math.round(t.y)} 모니터 ${world.room(t.x, t.y)}`); }
}
body.addEventListener('pointerup', letGo); body.addEventListener('pointercancel', letGo); body.addEventListener('lostpointercapture', letGo);
function drag() {
  if (!down) return;
  if (!down.held && Math.hypot(mouse[0] - down.at[0], mouse[1] - down.at[1]) > 5 && t.grab()) { down.held = true; stay(); stage.classList.add('held'); log('집음'); }
  if (down.held) t.drag(...world.inside(mouse[0] + down.dx, mouse[1] + down.dy + t.up, world.room(...mouse)));
}

// ── 말풍선 ──────────────────────────────────
const bubble = document.querySelector('.say'); let sayEnd = 0;
function say(text, sec = 2.8) { bubble.textContent = text; bubble.classList.add('on'); sayEnd = performance.now() + sec * 1000; }
function placeBubble(now) {
  if (now > sayEnd) { bubble.classList.remove('on'); return; }
  const k = (innerWidth / BOX.w) * (world.rooms[world.room(t.x, t.y)].zoom), top = (BOX.y - t.S * 760) * (innerHeight / BOX.h); // 뿔 바로 위
  bubble.style.transform = `translate(${innerWidth / 2 - bubble.offsetWidth / 2}px, ${Math.max(0, top - bubble.offsetHeight * k)}px) scale(${k})`;
}

// ── 행동 ────────────────────────────────────
function* ask(p) { let r; p.then((v) => { r = [v]; }, (e) => { log('실패 ' + e); r = [null]; }); while (!r) yield; return r[0]; }
function* go(x, y) {
  const pts = world.route(t.x, t.y, x, y); if (!pts) return;
  const far = Math.hypot(x - t.x, y - t.y) > 420;
  const z = (world.rooms[world.room(t.x, t.y)].zoom + world.rooms[world.room(x, y)].zoom) / 2;
  for (const p of pts) yield* t.walkTo(p[0], p[1], far ? { speed: 105 * z, cadence: 2.9, bob: 13, lean: 5 } : { speed: 72 * z });
}
// 다른 창에 가리지 않은 자리를 고른다
function* open(only, least = 0) {
  const pick = () => { const others = world.rooms.length > 1 && Math.random() < 0.35, here = world.room(t.x, t.y); let i = only ?? here; if (only == null && others) do i = Math.floor(Math.random() * world.rooms.length); while (i === here); const r = world.rooms[i]; return [r.l + Math.random() * (r.r - r.l), r.t + Math.random() * (r.b - r.t)]; };
  const pts = Array.from({ length: 14 }, pick), seen = yield* ask(invoke('seen', { points: pts.map(([x, y]) => [Math.round(x * K), Math.round((y - TALL / 2) * K)]) }));
  const ok = pts.filter((_, i) => seen?.[i]); return ok.find((p) => Math.hypot(p[0] - t.x, p[1] - t.y) >= least) ?? ok[0];
}
function* live() {
  const quiet = matchMedia('(prefers-reduced-motion: reduce)').matches;
  yield* t.wait((1.5 + Math.random() * 2.5) * (hurry ? 0.4 : 1)); if (yield* tidyAlone()) return; if (quiet) return;
  // 다른 창에 가려졌으면 보이는 곳으로 나온다
  const here = yield* ask(invoke('seen', { points: [[Math.round(t.x * K), Math.round((t.y - t.S * 350) * K)]] }));
  const k = here && !here[0] ? 0 : Math.random();
  if (k < 0.6) { const rooms = yield* ask(invoke('rooms')); if (rooms) world = read(rooms); const p = yield* open(); if (p) yield* go(...p); yield* t.face('front'); }
  else if (k < 0.82) yield* t.lookAround(); else if (k < 0.92) yield* t.doze();
}

// ── 시험용 파일 옮기기 ──────────────────────
function art({ w, h, px }, icon) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(px), w, h), 0, 0);
  const k = 100 / icon; return `<image href="${c.toDataURL()}" x="${(-w * k) / 2}" y="${-50 - (h * k) / 2}" width="${w * k}" height="${h * k}"/>`;
}
const skin = (c) => `<image href="${c.toDataURL()}" x="-50" y="-100" width="100" height="100"/>`;
let waiting_file = null;
const BUSY = () => tr('사용 중 - 작업을 마치면 옮긴다뇽!', "In use - I'll move it when you're done!"), FAIL = () => tr('옮기지 못했다뇽', "I couldn't move it");
const lift = () => { lifted = true; const r = { done: false, ok: false }; log('복제 아이콘 표시'); invoke('lift').then(() => { r.ok = true; }, (e) => { log('옮기지 못함 ' + e); r.say = () => say(e.includes('사용 중') ? BUSY() : FAIL()); if (e.includes('사용 중')) { waiting_file = { free: 0 }; log('닫히기를 기다림'); } }).finally(() => { r.done = true; }); return r; };
function* demo() {
  const s = yield* ask(invoke('prepare')); if (!s) return;
  const px = Math.round(SIZE * K), at = (i) => ({ x: (i.x + px / 2) / K, y: (i.y + px) / K }), file = at(s.file), folder = at(s.folder);
  yield* go(...world.inside(file.x + 90, file.y + 30, world.room(file.x, file.y - 5)));
  lifted = false;
  yield* t.carry({ ...file, bytes: s.bytes, art: art(s.picture, px) }, { ...folder, into: true }, { lift, drop: () => log('폴더에 넣음') });
  lifted = false;
}
// 사용 중이던 파일이 닫혔는지 조용히 확인한다. 두 번 연속 닫혀 있어야 옮기러 간다
setInterval(async () => {
  if (!waiting_file || hidden || leaving) return; const w = waiting_file; w.free = (await invoke('in_use')) ? 0 : w.free + 1;
  if (w.free < 2 || w !== waiting_file || t.carrying || t.held || down || leaving) return;
  waiting_file = null; log('닫힘 확인. 옮기러 감'); work();
}, 4000);
const work = () => { job = (function* () { yield* demo(); job = null; })(); t.run(job); };
listen('demo', async () => { if (hidden) await show(); if (!t.carrying && !t.held && !leaving) work(); });
// 메뉴에서 고르면 값이 오고, 값이 없으면 바꾼다
listen('fast', ({ payload }) => { const on = payload ?? !hurry; if (on === hurry) invoke('mark_fast', { on }); else setFast(on); });
invoke('mark_fast', { on: hurry });
// 사진·영상 미리보기. 기본은 켜짐
let peek = localStorage.getItem('peek') !== '0'; invoke('mark_peek', { on: peek });
listen('peek', () => { peek = !peek; localStorage.setItem('peek', peek ? '1' : '0'); invoke('mark_peek', { on: peek }); log('미리보기 ' + peek); if (!hidden && !leaving) say(peek ? tr('미리보기를 켰다뇽', 'Previews on') : tr('미리보기를 껐다뇽', 'Previews off'), 1.8); });
// 항상 맨 위에 띄우기. 기본은 꺼짐
let top = localStorage.getItem('top') === '1'; invoke('mark_top', { on: top });
listen('top', () => { top = !top; localStorage.setItem('top', top ? '1' : '0'); invoke('mark_top', { on: top }); log('항상 맨 위 ' + top); if (!hidden && !leaving) say(top ? tr('이제 맨 위에서 다닌다뇽', "I'll stay on top") : tr('다시 창 뒤로 간다뇽', "I'll go behind windows"), 2.2); });
// 똑같은 파일을 찾으면 알린다. 그때 누르면 목록을 연다
let copies = 0; const tellCopies = () => say(tr(`똑같은 파일 ${copies}개를 찾았다뇽. 나를 눌러 달라뇽`, `Found ${copies === 1 ? '1 copy' : copies + ' copies'}. Click me`), 8);
listen('dupes', ({ payload }) => { copies = payload; if (!hidden && !leaving) tellCopies(); });
invoke('dupes_waiting').then((n) => { if (n && !copies) { copies = n; tellCopies(); } });
// 바탕화면 테마. 바뀐 뒤에 무엇이 달라졌는지 말한다
const SKIN_SAY = { folder: [['회색 뿔 테마로 바꿨다뇽', 'Gray horned theme on'], ['테마를 되돌렸다뇽', 'Theme restored']], font: [['프리텐다드로 바꿨다뇽', 'Pretendard on'], ['글꼴을 되돌렸다뇽', 'Font restored']], peek: [['미리보기를 켰다뇽', 'Previews on'], ['미리보기를 껐다뇽', 'Previews off']], smooth: [['글자를 부드럽게 했다뇽', 'Smooth text on'], ['글자 표현을 되돌렸다뇽', 'Text restored']] };
listen('skin', ({ payload: [which, ok, folder, font, smooth, peek] }) => { if (hidden || leaving) return; say(!ok ? tr('테마를 바꾸지 못했다뇽', "I couldn't change the theme") : which === 'off' ? tr('모두 원래대로 되돌렸다뇽', 'Original look restored') : tr(...SKIN_SAY[which][{ folder, font, smooth, peek }[which] ? 0 : 1]), 2.2); });
// 정리 수준. 0 구경만, 1 자리만 정돈, 2 있는 폴더에 넣기, 3 폴더까지 만들기, 4 종류별로 모으기
const LEVEL_SAY = [['구경만 한다뇽', "I'll just watch"], ['자리만 정돈한다뇽', "I'll only line up icons"], ['있는 폴더에 넣는다뇽', "I'll use your folders"], ['폴더도 만들어 넣는다뇽', "I'll make folders too"], ['종류별로 모은다뇽', "I'll gather files by type"]];
listen('hold', ({ payload: on }) => { if (!hidden && !leaving) say(on ? tr('아이콘이 놓은 자리에 그대로 있는다뇽', 'Icons stay where you put them') : tr('Windows가 아이콘 줄을 맞춘다뇽', 'Windows lines up your icons'), 2.2); });
let level = Number(localStorage.getItem('level') ?? 2); if (!LEVEL_SAY[level]) level = 2;
const consent = await invoke('consent_state'); if (!consent.agreed) level = 0; localStorage.setItem('level', level); // 동의 전에는 구경만 한다
invoke('mark_level', { level });
// ── 알아서 옮기기 ── 기본은 켜짐. 동의하고 정리 수준이 2 이상일 때만 움직인다
let auto = localStorage.getItem('auto') !== '0', autoAt = 0, told = false;
// 메뉴에는 실제로 옮기는 때만 체크를 보인다
const works = () => auto && consent.agreed && level > 1, mark = () => invoke('mark_auto', { on: works() }); mark();
listen('auto', ({ payload }) => {
  const was = works(), on = payload ?? !was; auto = on; autoAt = 0; told = false; localStorage.setItem('auto', on ? '1' : '0'); mark(); if (on === was) return;
  if (on && level < 2) invoke('pick_level', { level: 2 }); // 구경만 하던 중이면 있는 폴더에 넣기로 바꾼다
  if (!hidden && !leaving) say(on ? tr('이제 알아서 정리한다뇽', "I'll tidy on my own") : tr('정리 시작을 누를 때만 옮긴다뇽', "I'll move files only when asked"), 2.2);
});
listen('consent', async () => { Object.assign(consent, await invoke('consent_state')); mark(); });
function* tidyAlone() {
  if (!auto || level < 2 || performance.now() < autoAt) return false;
  const r = yield* ask(invoke('tidy_auto', { level }).catch((e) => { log('알아서 옮기지 못함 ' + e); return 'none'; }));
  autoAt = performance.now() + (r === 'none' ? 60000 : r === 'go' && !hurry ? 15000 : 2000);
  if (r === 'set') { told = true; say(tr('새 파일을 같은 종류끼리 모았다뇽', 'Gathered new files by type'), 2.2); }
  if (r === 'none' && !told) { told = true; say(level === 4 ? tr('새로 모을 파일이 없다뇽', 'No new files to gather') : tr('지금은 옮길 파일이 없다뇽', 'Nothing to move right now'), 3); }
  if (r === 'go') told = true; return r === 'go';
}
// ── 옮길 파일 나르기 ──
let queue = false;
listen('work', ({ payload: call }) => {
  queue = true; if (hidden) { if (call) show(); return; }
  if (!leaving && !t.held && !down && !(working() && lifted)) startQueue(); // 들고 있는 것은 마저 옮긴다
});
// 준비하는 사이에 들어온 일은 알림을 놓쳤을 수 있다
invoke('tidy_progress').then((r) => { if (r.left) queue = true; }, () => {});
function startQueue() { lifted = false; job = carryAll(); t.run(job); }
function* carryAll() {
  let undid = false;
  for (;;) {
    const s = yield* ask(invoke('carry_next')); if (!s) break;
    undid = s.undo; const px = Math.round(SIZE * K), own = s.preview ? frame(s.preview, px * 2) : s.theme ? yield* ask(themed(s.theme, false, px * 2)) : null, at = ([x, y]) => ({ x: (x + px / 2) / K, y: (y + px) / K }), from = at(s.from), to = { ...at(s.to), into: !s.undo };
    const act = (cmd) => { const r = { done: false, ok: false }; invoke(cmd, { id: s.id }).then((p) => { if (p) Object.assign(to, at(p)); r.ok = true; }, (e) => { log(`${cmd} ${e}`); r.gone = e === '이미 처리함'; r.say = () => say(e === '사용 중' ? BUSY() : e.includes('같은 이름') ? tr('같은 이름의 파일이 있다뇽', 'A file with that name is there') : FAIL()); }).finally(() => { r.done = true; }); return r; };
    lifted = false;
    yield* t.carry({ ...from, bytes: s.bytes, art: own ? skin(own) : art(s.picture, px) }, to, { more: s.more, lift: () => { lifted = true; log('듦 ' + s.id); return act('carry_lift'); }, drop: () => { log('놓음 ' + s.id); return act('carry_drop'); } });
    lifted = false;
  }
  queue = false; const r = yield* ask(invoke('tidy_progress')); if (r && (undid || r.undone) && r.undone) say(tr(`${r.undone}개를 되돌렸다뇽`, `${r.undone} back in place`), 2.2); else if (r?.moved) say(r.merged === r.moved ? tr(`폴더 ${r.moved}개를 합쳤다뇽`, `Merged ${things(r.moved, r.merged)}!`) : tr(`${things(r.moved, r.merged)}를 옮겼다뇽`, `Moved ${things(r.moved, r.merged)}!`), 2.2);
}
listen('level', ({ payload }) => { if (payload === level) { invoke('mark_level', { level }); return; } level = payload; autoAt = 0; told = false; localStorage.setItem('level', level); invoke('mark_level', { level }); mark(); log('정리 수준 ' + level); if (!hidden && !leaving) say(tr(...LEVEL_SAY[level]), 1.8); });

// 자동 시험 순서. 평소에는 비어 있다
function* tour(steps) {
  for (const s of steps) {
    log('시험 ' + s); const [what, a, b] = s.split(':');
    if (what === 'room') { const r = world.rooms[+a]; if (r) yield* go(r.l + (r.r - r.l) * +(b ?? 0.5), Math.min(r.b, r.b - 60)); }
    if (what === 'later') setTimeout(hide, +a * 1000);
    if (what === 'fast') setFast(a === '1', true);
    if (what === 'demo') { job = t.script; yield* demo(); job = null; }
    if (what === 'wait') yield* t.wait(+a);
    log(`도착 ${Math.round(t.x)},${Math.round(t.y)} 모니터 ${world.room(t.x, t.y)}`);
  }
  invoke('finish');
}
share(); onLang(() => {}); // 메뉴를 고른 언어로 맞춘다
// 아직 답하지 않았으면 동의 화면을 연다
if (!start.todo && !consent.asked) invoke('panel', { which: 'welcome' });
// 지난번에 하던 정리가 남아 있으면 이어서 할지 묻는다
else if (!start.todo) invoke('rest_look').then((r) => { if (r) { invoke('panel', { which: 'resume' }); say(tr('지난번에 하던 정리가 남았다뇽', 'We left some tidying unfinished'), 6); } }, (e) => log('남은 일을 읽지 못함 ' + e));
const todo = start.todo ? start.todo.split(',') : null; if (todo) t.run(tour(todo));

// ── 매 프레임 ───────────────────────────────
let prev = performance.now(), waiting = 0, n = 0, worst = 0, last = '';
function step() {
  const X = Math.round((t.x - BOX.x) * K), Y = Math.round((t.y - BOX.y) * K);
  // 창은 정수 px로만 움직인다. 남는 소수점은 그림에서 맞춘다
  t.node.setAttribute('transform', `translate(${-X / K} ${-Y / K})`);
  const key = `${X},${Y},${over},${!!t.held}`; n++;
  if (waiting > 2 || (key === last && n % 3)) return;
  last = key; waiting++;
  invoke('step', { x: X, y: Y, grab: over, held: !!t.held }).then((c) => { waiting--; mouse = [c[0] / K, c[1] / K]; }, () => { waiting--; });
}
requestAnimationFrame(loop);
function loop(now) {
  if (hidden) return; // 숨어 있는 동안에는 아무것도 하지 않는다
  requestAnimationFrame(loop);
  // 움직일 때 60장, 가만히 있을 때 30장이면 충분하다
  const calm = !t.walk && !t.item && !t.held && !down && t.up <= 0;
  if (now - prev < (calm ? 30 : 14)) return;
  const dt = (now - prev) / 1000; prev = now; if (n > 60) worst = Math.max(worst, dt);
  over = !!down || touching(); drag();
  if (menu) t.hold = Math.max(t.hold, 0.3);
  if (leaving === 'soon' && !t.held && !down && !(working() && lifted)) { leaving = 'now'; t.run(bye()); }
  if (!t.busy && !t.held && !down) { if (queue && !leaving) startQueue(); else t.run(live()); }
  // 모니터 배율에 맞춰 키를 바꾼다. 넘어가는 동안 서서히 변한다
  if (!t.item) t.S += ((TALL / 700) * world.rooms[world.room(t.x, t.y)].zoom - t.S) * Math.min(1, dt * 3);
  t.fast = hurry && (working() || !!t.walk); // 걷거나 옮길 때 서두른다. 쉴 때는 그대로다
  t.update(dt); placeBubble(now); step();
  if (n % 600 === 0) { log(`프레임 ${n} 가장 긴 간격 ${Math.round(worst * 1000)}ms`); worst = 0; }
}
