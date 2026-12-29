// 이어서 하기 창. 지난번에 승인했지만 끝내지 못한 일을 보여 주고, 사용자가 누를 때만 이어 간다
import { tr, things, word } from './text.js';
import { pic } from './pic.js';
const { invoke } = window.__TAURI__.core;
const close = () => window.__TAURI__.window.getCurrentWindow().close();

export async function drawResume({ el, title, lead, extra, main, foot }) {
  const r = await invoke('rest_look'); extra.replaceChildren();
  if (!r) { title.textContent = tr('이어서 할 정리가 없습니다', 'Nothing left to pick up'); lead.textContent = ''; main.replaceChildren(); foot.replaceChildren(); return; }
  const n = r.moves.length, u = r.undos.length, dirs = r.moves.filter((m) => m[2]).length;
  title.textContent = n ? tr(`지난번에 옮기던 ${things(n, dirs)}가 남았습니다`, `${things(n, dirs)} left to move from last time`) : u ? tr(`지난번에 되돌리던 ${u}개가 남았습니다`, `${u} left to undo from last time`) : tr('지난번에 맞추던 아이콘 자리가 남았습니다', 'Icons were still being lined up');
  lead.textContent = (r.practice ? tr('연습용 폴더입니다. ', 'Practice folder. ') : '') + (u && !n ? tr('이어서 하기를 누르면 나머지도 원래 자리로 되돌립니다.', 'Continue to put the rest back.') : tr('이어서 하기를 누르면 지난번에 승인하신 대로 마칩니다.', 'Continue to finish what you approved last time.'));
  const part = (name, rows) => el('section', {}, el('div', { className: 'head' }, el('span', { className: 'name', textContent: name, title: name }), el('span', { className: 'small', textContent: tr(`${rows.length}개`, `${rows.length}`) })), ...rows.map(([s, why, dir]) => el('div', { className: 'row' }, pic(s, !!dir), el('span', { className: 'name', textContent: s, title: s }), why ? el('span', { className: 'small', textContent: why }) : ''))), out = [], to = new Map();
  for (const [name, folder, dir] of r.moves) { if (!to.has(folder)) to.set(folder, []); to.get(folder).push([name, dir ? tr('폴더', 'Folder') : '', dir]); }
  for (const [folder, rows] of to) out.push(part(folder, rows));
  if (u) out.push(part(tr('원래 자리로 되돌릴 항목', 'To put back'), r.undos.map((s) => [s])));
  if (r.arrange && (n || u)) out.push(el('section', {}, el('div', { className: 'head', textContent: tr('아이콘 자리', 'Icon layout') }), el('div', { className: 'row small', textContent: tr('옮긴 뒤에 자리도 맞춥니다', 'Icons line up after the move') })));
  if (r.gone.length) out.push(part(tr('건너뛸 항목', 'Skipped'), r.gone.map(([s, why]) => [s, word(why)])));
  main.replaceChildren(...out);
  const note = el('span', { className: 'note', role: 'status', textContent: tr('창을 닫으면 다음에 켤 때 다시 묻습니다.', 'Close this window to be asked again next time.') }), no = el('button', { textContent: tr('그만두기', 'Discard') }), go = el('button', { className: 'go', textContent: tr('이어서 하기', 'Continue') });
  const run = (f) => async () => { no.disabled = go.disabled = true; try { await f(); close(); } catch (e) { note.textContent = word(e); no.disabled = go.disabled = false; } };
  go.onclick = run(async () => invoke('panel', { which: await invoke('rest_go') })); no.onclick = run(() => invoke('rest_drop'));
  foot.replaceChildren(note, no, go);
}
