// 승인 창, 히스토리 창, 정보 창, 문의 창. 파일 이름은 textContent로만 넣는다
import { tr, files, things, word, onLang, moves, ORDER, levels as names } from './text.js';
import { drawAbout, drawContact } from './about.js';
import { pic } from './pic.js';
import { drawWelcome } from './welcome.js';
import { drawDupes } from './dupes.js';
import { drawSkin } from './skin.js';
import { drawAi } from './ai.js';
import { drawFolders, about } from './folders.js';
import { drawResume } from './resume.js';
const { invoke } = window.__TAURI__.core, { listen } = window.__TAURI__.event;
const which = window.__TAURI__.webviewWindow.getCurrentWebviewWindow().label;
const $ = (s) => document.querySelector(s), title = $('h1'), lead = $('p'), extra = $('.extra'), main = $('main'), foot = $('footer');
function el(tag, props = {}, ...kids) { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter((k) => k != null)); return e; }
addEventListener('contextmenu', (e) => e.preventDefault());
const readLevel = () => { const v = Number(localStorage.getItem('level') ?? 2); return names()[v] ? v : 2; };
const tag = (p) => (p ? tr('연습용 폴더입니다. ', 'Practice folder. ') : '');
function by(list, key) { const m = new Map(); for (const x of list) { const k = key(x); if (!m.has(k)) m.set(k, []); m.get(k).push(x); } return m; }

// ── 승인 창 ─────────────────────────────────
let wished = '', skipped = new Set(), tidyUp = true;
let level = readLevel(), plan = null, picked = new Set(), dropped = new Set(), result = null, busy = false, turn = 0;
// 체크를 푼 파일은 새로 읽어도 그대로 둔다
async function loadPlan() { const my = ++turn, g = await invoke('tidy_progress'); if (g.undoing || g.undone) result = null; else if (g.left || g.arranging || result) result = g; const p = await invoke('tidy_plan', { level }); if (my !== turn) return; plan = p;
  if (p.asked && !result?.left) result = null; const ask = String(p.asked ?? ''); if (ask !== wished) { wished = ask; skipped = new Set(); tidyUp = true; }
  picked = new Set([...p.rows.keys()].filter((i) => !p.rows[i].kept && !(p.asked ? skipped : dropped).has(p.rows[i].name))); drawPlan(); }
function levels() {
  const box = el('div', { className: 'levels', role: 'radiogroup', ariaLabel: tr('정리 수준', 'Tidying level') });
  ORDER.forEach((i) => { const s = names()[i], r = el('input', { type: 'radio', name: 'level', checked: i === level, disabled: !!result?.left }); r.onchange = () => invoke('pick_level', { level: i }); // 동의가 없으면 동의 화면이 열리고 수준은 그대로다
     box.append(el('label', {}, r, s)); });
  return box;
}
// AI 계획일 때는 정리 수준 대신 요청한 말을 보인다
function request() {
  const b = el('button', { textContent: tr('보통 계획 보기', 'Usual plan') }); b.onclick = () => invoke('plan_usual');
  return el('div', { className: 'asked' }, el('span', { className: 'two small', textContent: tr(`AI에 요청: ${plan.asked[0]}`, `Asked AI: ${plan.asked[0]}`), title: plan.asked[0] }), b);
}
function leftText({ left }) {
  return [left.same && tr(`폴더에 같은 이름이 있는 파일 ${left.same}개`, `${files(left.same)} already in the folder under the same name`), left.unsure && tr(`맞는 폴더를 정하지 못한 파일 ${left.unsure}개`, `${files(left.unsure)} without a clear folder`)].filter(Boolean);
}
const merging = () => [...picked].filter((i) => plan.rows[i].inside != null).length;
function drawHead() {
  const n = picked.size, d = merging(), folders = new Set([...picked].map((i) => plan.rows[i].folder)).size;
  if (result?.left) title.textContent = tr(`정리하뇽이 ${result.total}개를 옮기고 있습니다`, `Deskling is moving ${result.total} ${result.total === 1 ? 'item' : 'items'}`);
  else if (result?.arranging) title.textContent = tr('아이콘 자리를 맞추고 있습니다', 'Lining up icons');
  else if (result && result.placed != null && !result.moved) title.textContent = result.placed ? tr(`아이콘 ${result.placed}개의 자리를 맞췄습니다`, `Lined up ${result.placed} icons`) : tr('아이콘이 이미 제자리에 있습니다', 'Icons are already in place');
  else if (result) title.textContent = result.moved ? result.merged === result.moved ? tr(`폴더 ${result.moved}개를 합쳤습니다`, `Merged ${things(result.moved, result.merged)}`) : tr(`${things(result.moved, result.merged)}를 옮겼습니다`, `Moved ${things(result.moved, result.merged)}`) : tr('아무것도 옮기지 않았습니다', 'Nothing was moved');
  else if (level === 0 && !plan.asked) title.textContent = tr('정리하뇽이 파일을 건드리지 않습니다', 'Deskling leaves your files alone');
  else if (level === 4 && !plan.asked) title.textContent = !plan.files.length ? tr('바탕화면에 모을 파일이 없습니다', 'No files to gather') : gathers() ? tr(`파일 ${gathers()}개를 종류별로 모읍니다`, `Gather ${files(gathers())} by type`) : tr('모을 파일을 고르세요', 'Choose files to gather');
  else if (level === 1 && !plan.asked) title.textContent = tr('파일은 두고 아이콘 자리만 맞춥니다', 'Files stay put and only icons line up');
  else if (plan.asked && !plan.rows.length && plan.arrange) title.textContent = tr('파일은 두고 아이콘 자리만 맞춥니다', 'Files stay put and only icons line up');
  else title.textContent = !plan.rows.length ? tr('지금은 옮길 파일이 없습니다', 'Nothing to move right now') : n ? tr(`${things(n, d)}를 폴더 ${folders}곳에 ${d === n ? '합칩니다' : '넣습니다'}`, `Put ${things(n, d)} into ${folders} ${folders === 1 ? 'folder' : 'folders'}`) : plan.folders ? tr('옮길 항목을 고르세요', 'Choose what to move') : tr('옮길 파일을 고르세요', 'Choose files to move');
  lead.textContent = tag(plan.practice) + (result?.left ? tr(`${result.moved}개를 옮겼고 ${result.left}개 남았습니다.`, `${result.moved} moved, ${result.left} to go.`) : result?.arranging ? tr('끝나면 여기에 알립니다.', 'This window will tell you when it is done.') : result ? (result.placed && result.moved ? tr(`아이콘 ${result.placed}개의 자리도 맞췄습니다. `, `Lined up ${result.placed} icons too. `) : '') + (result.moved || result.placed ? tr('옮긴 기록에서 언제든 되돌릴 수 있습니다.', 'You can undo this any time from the history.') : '') : plan.asked ? [plan.asked[1], plan.rows.length && (plan.folders ? tr('그대로 둘 항목은 체크를 푸세요.', 'Uncheck anything you want to keep in place.') : tr('옮기지 않을 파일은 체크를 푸세요.', 'Uncheck the files you want to keep in place.'))].filter(Boolean).join(' ') : level === 0 ? tr('바탕화면을 돌아다니기만 합니다.', 'It only walks around your desktop.') : level === 4 ? tr('폴더와 바로가기는 그대로 둡니다.', 'Folders and shortcuts stay where they are.') + (plan.auto ? tr(' 새로 생긴 파일은 정리하뇽이 같은 종류 옆에 둡니다.', ' Deskling puts new files next to the same type.') : '') : level === 1 ? tr('종류별로 모아 줄을 맞춥니다.', 'Icons are grouped by type and lined up.') : plan.rows.length ? (plan.auto ? tr('이 창을 닫으면 정리하뇽이 하나씩 옮깁니다. ', 'Close this window and Deskling moves them one by one. ') : '') + tr('옮기지 않을 파일은 체크를 푸세요.', 'Uncheck the files you want to keep in place.') : tr('새로 정리할 파일이 생기면 여기에 보입니다.', 'New files to tidy will show up here.'));
}
const gathers = () => plan.files.filter((f) => !f[2]).length, gathering = () => level === 4 && !plan.asked;
const arranges = () => !!plan?.arrange && tidyUp && (!gathering() || gathers() > 0);
function drawFoot() {
  countMerged();
  if (result?.left) { foot.replaceChildren(...rest()); return; }
  if (result?.arranging) { foot.replaceChildren(); return; }
  const go = el('button', { className: 'go', textContent: result ? tr('옮긴 기록 보기', 'View history') : gathering() ? tr('이 자리에 모으기', 'Gather here') : arranges() && !picked.size ? tr('자리 맞추기', 'Line up icons') : arranges() ? tr(`${picked.size}개 옮기고 자리 맞추기`, `Move ${things(picked.size, merging())} and line up`) : picked.size && merging() === picked.size ? tr(`폴더 ${picked.size}개 합치기`, `Merge ${things(picked.size, picked.size)}`) : tr(`${picked.size}개 옮기기`, `Move ${things(picked.size, merging())}`) });
  if (result) { go.onclick = () => invoke('panel', { which: 'history' }); const again = level === 4 && !plan.asked && plan.files.length ? el('button', { textContent: tr('자리 다시 정하기', 'Choose another spot') }) : null; if (again) again.onclick = () => { result = null; loadPlan(); }; foot.replaceChildren(...[el('span', { className: 'note' }), again, go].filter(Boolean)); return; }
  if (!plan.arrange && ((!moves(level) && !plan.asked) || !plan.rows.length)) { foot.replaceChildren(...((level === 1 || level === 4) && !plan.asked && plan.practice ? [el('span', { className: 'note', textContent: tr('연습용 폴더에서는 아이콘을 움직이지 않습니다.', 'Icons do not move in the practice folder.') })] : [])); return; }
  go.disabled = busy || !plan.can_move || !(picked.size || arranges()); go.onclick = apply;
  foot.replaceChildren(el('span', { className: 'note', textContent: plan.can_move ? '' : tr('지금은 미리보기입니다. 실제 파일은 옮기지 않습니다.', 'This is a preview. Your real files stay where they are.') }), go);
}
// 이 폴더에 넣는 까닭을 폴더 이름 옆에 적는다
function reason(ids) {
  const named = ids.some((i) => plan.rows[i].named), kinds = [...new Set(ids.filter((i) => !plan.rows[i].named).map((i) => plan.rows[i].kind))];
  return [kinds.length && (kinds.length === 1 ? about(kinds[0]) : tr(`${kinds.join(', ')} 파일을 이동합니다`, `For ${kinds.map(word).join(', ').toLowerCase()} files`)), named && tr('이름에 폴더 이름이 들어간 파일을 이동합니다', 'For files with the folder name in theirs')].filter(Boolean).join(' · ');
}
function rename() { const b = el('button', { className: 'small', textContent: tr('새 폴더 · 이름 바꾸기', 'New folder · Rename') }); b.onclick = (e) => { e.preventDefault(); invoke('panel', { which: 'folders' }); }; return b; }
// 기다리기 어려울 때 쓰는 버튼 두 개
function rest() {
  const stop = el('button', { textContent: tr('멈추기', 'Stop') }), now = el('button', { className: 'go', textContent: tr('나머지 바로 옮기기', 'Move the rest now') });
  stop.onclick = () => invoke('tidy_stop'); now.onclick = () => invoke('tidy_flush'); return [el('span', { className: 'note' }), stop, now];
}
// 아이콘을 놓을 자리. 채운 칸이 폴더다
const KIND = () => ({ folders: tr('폴더', 'Folders'), files: tr('파일', 'Files'), shortcuts: tr('바로가기', 'Shortcuts'), system: tr('휴지통 같은 기본 아이콘', 'System icons'), rest: tr('나머지 아이콘', 'Other icons') });
const make = (t, o) => { const e = document.createElementNS('http://www.w3.org/2000/svg', t); for (const [k, v] of Object.entries(o)) e.setAttribute(k, v); return e; };
function sketch(a) {
  const [w, h] = a.screen;
  const s = make('svg', { viewBox: `0 0 ${w} ${h}`, class: 'sketch', role: 'img', 'aria-label': tr('아이콘을 놓을 자리', 'Where icons will go') });
  for (const [x, y, k] of a.cells) s.append(make('rect', { x, y, width: a.icon, height: a.icon, rx: a.icon / 8, class: k === 'folders' ? 'full' : 'line' }));
  const on = el('input', { type: 'checkbox', checked: tidyUp, disabled: !plan.asked || !plan.rows.length }); on.onchange = () => { tidyUp = on.checked; drawHead(); drawFoot(); };
  const say = a.counts.filter((c) => c.all).map((c) => { const n = KIND()[c.what], over = c.all - c.placed; return [n, over ? tr(`${c.all}개 가운데 ${c.placed}개는 정한 곳에, ${over}개는 다른 빈 자리에 놓습니다`, `${c.placed} of ${c.all} fit; ${over} go to other free spots`) : tr(`${c.all}개`, `${c.all}`)]; });
  if (a.pinned) say.unshift([tr('자리를 정한 아이콘', 'Placed on request'), tr(`${a.pinned}개`, `${a.pinned}`)]);
  if (a.auto) say.push([tr('아이콘 자동 정렬', 'Auto arrange'), tr('끕니다. 되돌리면 다시 켭니다', 'Turned off. Undo turns it back on')]);
  return el('section', {}, el('label', { className: 'head' }, on, el('span', { className: 'name', textContent: tr('아이콘 자리', 'Icon layout') }), el('span', { className: 'small', textContent: tr('채운 칸이 폴더', 'Filled cells are folders') })), s, ...say.map(([n, t]) => el('div', { className: 'row' }, el('span', { className: 'name', textContent: n }), el('span', { className: 'small', textContent: t }))));
}
// ── 종류별로 모으기 ── 그림을 누르면 그 자리로 바뀌고, 같은 자리를 다시 누르면 배열이 바뀐다. 고른 종류만 따로 옮길 수도 있다
let sortOf = '*', placing = false;
const SHAPES = () => [tr('네모로', 'Block'), tr('종류마다 가로줄', 'A row per type'), tr('종류마다 세로줄', 'A column per type'), tr('가로 한 줄', 'One row'), tr('세로 한 줄', 'One column')];
/** turn이 있으면 모양이 정말 달라질 때까지 다음 배열로 넘긴다 */
async function place(at, shape = 0, { focus, turn } = {}) {
  if (placing) return; placing = true; const y = main.scrollTop, look = () => JSON.stringify(plan.arrange?.cells), was = look(), n = SHAPES().length;
  try { for (let i = 0; i < (turn ? n - 1 : 1); i++) { await invoke('tidy_place', { what: at ? sortOf : '*', at, shape: turn ? (shape + 1 + i) % n : shape }); await loadPlan(); if (look() !== was) break; } main.scrollTop = y; if (focus) $('.map')?.focus({ preventScroll: true }); } catch (e) { foot.firstChild.textContent = word(e); } finally { placing = false; }
}
function map(a) {
  const [w, h] = a.screen, n = new Map(); for (const [, k, off] of plan.files) if (!off) n.set(k, (n.get(k) ?? 0) + 1); if (!n.has(sortOf)) sortOf = '*';
  const s = make('svg', { viewBox: `0 0 ${w} ${h}`, class: 'sketch map', tabindex: 0, role: 'application', 'aria-label': tr('모을 자리. 누르거나 방향키로 옮기고 Enter로 배열을 바꿉니다', 'Where files go. Click or use the arrow keys, Enter changes the layout') });
  const put = () => { s.replaceChildren(...a.cells.map(([x, y, k]) => make('rect', { x, y, width: a.icon, height: a.icon, rx: a.icon / 8, class: !n.has(k) ? 'line' : sortOf === '*' || sortOf === k ? 'new' : 'full' })), ghost); };
  const ghost = make('rect', { width: a.icon, height: a.icon, rx: a.icon / 8, class: 'ghost', visibility: 'hidden' });
  const at = (e) => { const r = s.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]; };
  s.onpointermove = (e) => { const [x, y] = at(e); ghost.setAttribute('x', x * w - a.icon / 2); ghost.setAttribute('y', y * h - a.icon / 2); ghost.setAttribute('visibility', 'visible'); }; s.onpointerleave = () => ghost.setAttribute('visibility', 'hidden');
  // 정한 자리가 없으면 지금 모인 곳의 가운데를 쓴다
  const mine = () => a.cells.filter((c) => (sortOf === '*' ? n.has(c[2]) && !plan.at[c[2]] : c[2] === sortOf)), now = () => { const v = mine(), mid = (i, l) => (Math.min(...v.map((c) => c[i])) + Math.max(...v.map((c) => c[i])) + a.icon) / 2 / l; return plan.at[sortOf] ?? (v.length ? [mid(0, w), mid(1, h), -1] : [0.5, 0.5, -1]); };
  const turn = (focus) => { const p = now(); place([p[0], p[1]], p[2], { focus, turn: true }); };
  s.onclick = (e) => {
    const [x, y] = at(e), p = plan.at[sortOf], on = mine().some(([l, t]) => x * w >= l - a.icon * 0.3 && x * w <= l + a.icon * 1.3 && y * h >= t - a.icon * 0.3 && y * h <= t + a.icon * 1.3);
    if (on || (p && Math.abs(x - p[0]) * w < a.icon * 0.8 && Math.abs(y - p[1]) * h < a.icon)) turn(); else place([x, y], p?.[2] ?? plan.at['*']?.[2] ?? 0);
  };
  s.onkeydown = (e) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); turn(true); return; }
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (!d) return; e.preventDefault();
    const p = now(), in1 = (v) => Math.min(1, Math.max(0, v));
    place([in1(p[0] + d[0] * a.icon * 1.6 / w), in1(p[1] + d[1] * a.icon * 2 / h)], Math.max(0, p[2]), { focus: true });
  };
  const kinds = el('div', { className: 'kinds', role: 'radiogroup', ariaLabel: tr('자리를 정할 파일', 'Files to place') });
  for (const [k, c] of [['*', gathers()], ...n]) { const r = el('input', { type: 'radio', name: 'sort', checked: k === sortOf }); r.onchange = () => { sortOf = k; put(); name(); }; kinds.append(el('label', {}, r, k === '*' ? tr('모든 파일', 'All files') : word(k), el('span', { textContent: c }))); }
  const shape = el('span', { className: 'name' }), name = () => { const p = plan.at[sortOf] ?? plan.at['*']; shape.textContent = SHAPES()[p ? p[2] : 2]; }; name(); const next = el('button', { textContent: tr('배열 바꾸기', 'Change layout') }); next.onclick = () => turn();
  put(); const back = el('button', { className: 'small', textContent: tr('빈 쪽으로 되돌리기', 'Back to the empty side') }); back.onclick = () => place(null);
  return el('section', {}, el('div', { className: 'head' }, el('span', { className: 'name', textContent: tr('원하는 자리를 누르세요', 'Click where you want them') }), Object.keys(plan.at).length ? back : null), kinds, s, el('div', { className: 'row' }, el('span', { className: 'two' }, shape, el('span', { className: 'small', textContent: tr('같은 자리를 다시 눌러도 바뀝니다', 'Or click the same spot again') })), next),
    a.auto ? el('div', { className: 'row' }, el('span', { className: 'name', textContent: tr('아이콘 자동 정렬', 'Auto arrange') }), el('span', { className: 'small', textContent: tr('끕니다. 되돌리면 다시 켭니다', 'Turned off. Undo turns it back on') })) : null);
}
/** 종류마다 파일 목록. 체크를 풀면 그 파일은 지금 자리에 둔다 */
function sorts() {
  const keep = async (names, on) => { const y = main.scrollTop; await invoke('tidy_keep', { names, on: !on }); await loadPlan(); main.scrollTop = y; };
  return [...by(plan.files, (f) => f[1])].map(([k, list]) => {
    const on = list.filter((f) => !f[2]).length, all = el('input', { type: 'checkbox', checked: on === list.length, indeterminate: on > 0 && on < list.length }); all.onchange = () => keep(list.map((f) => f[0]), all.checked);
    return el('section', {}, el('label', { className: 'head' }, all, el('span', { className: 'name', textContent: word(k) }), el('span', { className: 'small', textContent: tr(`${on}/${list.length}개`, `${on}/${list.length}`) })), ...list.map(([n, , off]) => { const c = el('input', { type: 'checkbox', checked: !off }); c.onchange = () => keep([n], c.checked); return el('label', { className: off ? 'row off' : 'row' }, c, pic(n), el('span', { className: 'name', textContent: n, title: n })); }));
  });
}
// 폴더를 합치면 무엇이 달라지는지. 체크를 바꾸면 개수도 바뀐다
let merged = null;
function countMerged() {
  if (!merged) return; const rows = [...picked].map((i) => plan.rows[i]), after = plan.folders - merging() + new Set(rows.filter((r) => r.new_folder).map((r) => r.folder.toLowerCase())).size;
  merged.textContent = tr(`${plan.folders}개 → ${after}개`, `${plan.folders} → ${after}`);
}
function mergeInfo() {
  merged = el('span', { className: 'small' }); const line = (n, v) => el('div', { className: 'row' }, el('span', { className: 'name', textContent: n }), v), say = (s) => el('span', { className: 'small', textContent: s });
  return el('section', {}, el('div', { className: 'head', textContent: tr('폴더 합치기', 'Merging folders') }), line(tr('바탕화면 폴더', 'Folders on the desktop'), merged), line(tr('합치는 방법', 'How'), say(tr('폴더째 넣고 안의 파일은 섞지 않음', 'Folders go in whole, files are not mixed'))), line(tr('바로가기', 'Shortcuts'), say(tr('합친 폴더 안을 가리키면 열리지 않을 수 있음', 'Ones pointing inside a merged folder may stop working'))));
}
async function apply() {
  if (busy) return; busy = true; drawFoot();
  try { await invoke('tidy_apply', { id: plan.id, picks: [...picked], arrange: arranges() }); result = {}; } catch (e) { busy = false; await loadPlan(); foot.firstChild.textContent = word(e); return; }
  busy = false; await loadPlan(); main.scrollTop = 0;
}
function drawPlan() {
  drawHead(); extra.replaceChildren(plan.asked && !result ? request() : levels()); drawFoot(); const out = [];
  if (result) {
    const list = (name, rows) => rows.length && out.push(el('section', {}, el('div', { className: 'head', textContent: name }), ...rows.map(([n, why]) => el('div', { className: 'row' }, el('span', { className: 'name', textContent: n, title: n }), el('span', { className: 'small', textContent: why })))));
    list(tr('닫으면 옮길 항목', 'Moves once you close it'), result.waiting.map((n) => [n, word('사용 중')])); list(tr('옮기지 못한 항목', 'Not moved'), result.failed.map(([n, e]) => [n, word(e)])); if (result.unplaced) list(tr('아이콘 자리를 맞추지 못했습니다', 'Could not line up icons'), [[tr('까닭', 'Reason'), word(result.unplaced)]]);
  }
  merged = null; if (plan.folders && !result) out.push(mergeInfo());
  if (!result && gathering()) { if (plan.arrange && gathers()) out.push(map(plan.arrange)); out.push(...sorts()); } else if (plan.arrange && !result) out.push(sketch(plan.arrange));
  if (!result) for (const [folder, ids] of by([...plan.rows.keys()], (i) => plan.rows[i].folder)) {
    const all = el('input', { type: 'checkbox' }), boxes = [];
    const count = el('span', { className: 'small' });
    const mark = (i, on) => { on ? picked.add(i) : picked.delete(i); plan.rows[i].kept = !on; const set = plan.asked ? skipped : dropped; on ? set.delete(plan.rows[i].name) : set.add(plan.rows[i].name); };
    const save = (list, on) => plan.asked || invoke('tidy_keep', { names: list.map((i) => plan.rows[i].name), on: !on });
    const sync = () => { const n = ids.filter((i) => picked.has(i)).length; all.checked = n === ids.length; all.indeterminate = n > 0 && n < ids.length; count.textContent = tr(`${n}/${ids.length}개`, `${n}/${ids.length}`); drawHead(); drawFoot(); };
    const rows = ids.map((i) => {
      const r = plan.rows[i], c = el('input', { type: 'checkbox', checked: picked.has(i) }), row = el('label', { className: picked.has(i) ? 'row' : 'row off' }, c, pic(r.name, r.inside != null), el('span', { className: 'name', textContent: r.name, title: r.name }), el('span', { className: 'small', textContent: r.inside != null ? (r.inside ? tr(`폴더 · 안에 ${r.inside}개`, `Folder · ${r.inside} inside`) : tr('빈 폴더', 'Empty folder')) : r.days ? tr(`${r.days}일 전 수정`, `Edited ${r.days} ${r.days === 1 ? 'day' : 'days'} ago`) : tr('하루 안에 수정', 'Edited within a day') }));
      c.onchange = () => { mark(i, c.checked); save([i], c.checked); row.classList.toggle('off', !c.checked); sync(); }; boxes.push([c, row, i]); return row;
    });
    all.onchange = () => { const on = all.checked; save(ids, on); for (const [c, row, i] of boxes) { c.checked = on; mark(i, on); row.classList.toggle('off', !on); } sync(); };
    out.push(el('section', {}, el('label', { className: 'head' }, all, pic(folder, true), el('span', { className: 'two', title: folder }, el('span', { className: 'name', textContent: folder }), plan.asked ? null : el('span', { className: 'small', textContent: reason(ids) })), !plan.rows[ids[0]].new_folder ? null : plan.asked ? el('span', { className: 'small', textContent: tr('새 폴더', 'New folder') }) : rename(), count), ...rows)); sync();
  }
  const left = moves(level) && !result && !plan.asked ? leftText(plan) : [];
  if (left.length) out.push(el('section', {}, el('div', { className: 'head', textContent: tr('그대로 두는 파일', 'Staying in place') }), ...left.map((s) => el('div', { className: 'row small', textContent: s }))));
  main.replaceChildren(...out);
}

// ── 히스토리 창 ─────────────────────────────
const when = (sec) => { const d = new Date(sec * 1000), day = (x) => new Date(x).setHours(0, 0, 0, 0), gap = Math.round((day(Date.now()) - day(d)) / 864e5); return `${gap === 0 ? tr('오늘', 'Today') : gap === 1 ? tr('어제', 'Yesterday') : d.toLocaleDateString(tr('ko-KR', 'en-US'), { month: 'long', day: 'numeric' })} ${d.toLocaleTimeString(tr('ko-KR', 'en-US'), { hour: 'numeric', minute: '2-digit' })}`; };
async function undo(ids) {
  if (busy) return; busy = true; document.querySelectorAll('main button').forEach((b) => { b.disabled = true; });
  try { await invoke('tidy_undo', { ids }); } catch (e) { lead.textContent = word(e); busy = false; return; }
  busy = false; await loadPast();
}
async function loadPast() {
  const my = ++turn, r = await invoke('tidy_history'); if (my !== turn) return;
  const live = r.items.filter((d) => !d.undone).length, out = [];
  const whole = r.items.filter((d) => !d.undone && d.whole).length;
  title.textContent = live ? tr(`${things(live, whole)}를 옮겨 두었습니다`, `${things(live, whole)} moved so far`) : r.items.length ? tr('모두 원래 자리로 되돌렸습니다', 'Everything is back in place') : tr('아직 옮긴 파일이 없습니다', 'No files moved yet');
  lead.textContent = tag(r.practice) + (r.items.length ? tr('되돌린 파일은 정리하뇽이 알아서 다시 옮기지 않습니다.', 'Deskling will not move a file again on its own after you undo it.') : tr('정리하뇽이 옮긴 파일이 여기에 남습니다.', 'Files Deskling moves are listed here.'));
  if (r.waiting.length) out.push(el('section', {}, el('div', { className: 'head', textContent: tr('사용 중 · 닫히면 옮길 예정', 'In use · moves once closed') }), ...r.waiting.map(([id, n, f]) => { const b = el('button', { textContent: tr('옮기지 않기', 'Leave it') }); b.onclick = () => invoke('tidy_drop', { id }); return el('div', { className: 'row' }, pic(n), el('span', { className: 'two' }, el('span', { className: 'name', textContent: n, title: n }), el('span', { className: 'small', textContent: `${word('바탕화면')} → ${f}` })), b); })));
  for (const [, list] of [...by(r.items, (d) => d.batch)].reverse()) {
    const can = list.filter((d) => !d.undone && !d.undoing), all = can.length > 1 ? el('button', { textContent: tr(`${can.length}개 모두 되돌리기`, `Undo all ${can.length}`) }) : null; if (all) all.onclick = () => undo(can.map((d) => d.id));
    out.push(el('section', {}, el('div', { className: 'head' }, el('span', { textContent: when(list[0].at) }), all), ...list.map((d) => {
      const why = d.error, still = d.undone || d.undoing, b = still ? el('span', { className: 'small', textContent: d.undone ? tr('되돌림', 'Undone') : tr('되돌리는 중', 'Undoing') }) : el('button', { textContent: tr('되돌리기', 'Undo'), ariaLabel: tr(`${d.name} 되돌리기`, `Undo ${d.name}`) }); if (!still) b.onclick = () => undo([d.id]);
      return el('div', { className: d.undone ? 'row off' : 'row' }, pic(d.name, d.whole), el('span', { className: 'two' }, el('span', { className: 'name', textContent: d.name, title: d.name }), el('span', { className: why ? 'small err' : 'small', textContent: why ? `${tr('되돌리지 못함', 'Could not undo')} · ${word(why)}` : d.undone ? `${d.folder} → ${word(d.was)}` : `${d.whole ? tr('폴더 · ', 'Folder · ') : ''}${word(d.was)} → ${d.folder}` })), b);
    })));
  }
  if (r.spots) {
    const b = el('button', { textContent: tr('자리 되돌리기', 'Undo layout'), disabled: !!r.left }); b.onclick = async () => { if (busy) return; busy = true; b.disabled = true; try { await invoke('spots_undo'); } catch (e) { lead.textContent = word(e); busy = false; b.disabled = false; return; } busy = false; await loadPast(); };
    out.unshift(el('section', {}, el('div', { className: 'head', textContent: tr('마지막 자리 정돈', 'Last icon layout') }), el('div', { className: 'row' }, el('span', { className: 'two' }, el('span', { className: 'name', textContent: tr(`아이콘 ${r.spots[1]}개의 자리를 맞춤`, `Lined up ${r.spots[1]} icons`) }), el('span', { className: 'small', textContent: when(r.spots[0]) })), b)));
  }
  if (r.rest) { const b = el('button', { textContent: tr('살펴보기', 'Review') }); b.onclick = () => invoke('panel', { which: 'resume' }); out.unshift(el('section', {}, el('div', { className: 'head', textContent: tr('지난번에 하던 정리', 'Unfinished tidying') }), el('div', { className: 'row' }, el('span', { className: 'name', textContent: tr('끝내지 못한 일이 남음', 'Some work is left') }), b))); }
  main.replaceChildren(...out); foot.replaceChildren(...(r.left ? rest() : [])); if (r.left) foot.firstChild.textContent = tr(`정리하뇽이 옮기는 중입니다. ${r.left}개 남았습니다.`, `Deskling is on it. ${r.left} to go.`);
}

const parts = { el, title, lead, extra, main, foot };
const load = which === 'plan' ? loadPlan : which === 'about' ? () => drawAbout(parts) : which === 'contact' ? () => drawContact(parts) : which === 'ai' ? () => drawAi(parts) : which === 'resume' ? () => drawResume(parts) : which === 'folders' ? () => drawFolders(parts) : which === 'skin' ? () => drawSkin(parts) : which === 'dupes' ? () => drawDupes(parts) : which === 'welcome' ? () => drawWelcome(parts) : loadPast;
const fail = (e) => { title.textContent = tr('목록을 읽지 못했습니다', 'Could not read the list'); lead.textContent = word(e); invoke('log', { text: '창 오류 ' + e }); };
addEventListener('unhandledrejection', (e) => fail(e.reason));
if (which === 'plan' || which === 'history') listen('tidy', () => { if (!busy) load(); });
onLang(() => load());
if (which === 'plan') listen('level', ({ payload }) => { if (payload !== level) { level = payload; result = null; loadPlan(); } else if (plan) drawPlan(); });
if (which === 'about' || which === 'dupes') listen('consent', load);
listen('refresh', ({ payload }) => { if (payload === which && which === 'welcome') { drawWelcome(parts, true); return; } if (payload === which && which !== 'about' && which !== 'contact' && !busy) { result = null; load(); } }); // 메뉴에서 다시 열면 새로 읽는다
load();
