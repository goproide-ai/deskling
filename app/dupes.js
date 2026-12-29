// 똑같은 파일 창. 체크한 사본만 휴지통으로 보낸다
import { tr, files, word } from './text.js';
import { pic } from './pic.js';
const { invoke } = window.__TAURI__.core;
const size = (n) => (n < 1024 ? `${n}B` : n < 1048576 ? `${Math.round(n / 1024)}KB` : n < 1073741824 ? `${(n / 1048576).toFixed(1)}MB` : `${(n / 1073741824).toFixed(1)}GB`);
let turn = 0, busy = false;
export async function drawDupes({ el, title, lead, extra, main, foot }, done) {
  if (busy) return; const my = ++turn; extra.replaceChildren(); foot.replaceChildren();
  if (!done) { title.textContent = tr('똑같은 파일을 찾고 있습니다', 'Looking for identical files'); lead.textContent = tr('이 PC 안에서만 비교합니다.', 'Files are compared only on this PC.'); main.replaceChildren(); }
  const r = await invoke('dupes_find'); if (my !== turn) return;
  if (!r.agreed) { title.textContent = tr('동의가 필요합니다', 'Your consent is needed'); lead.textContent = tr('동의한 뒤에 똑같은 파일을 찾습니다.', 'Deskling looks for copies after you agree.'); const b = el('button', { className: 'go', textContent: tr('동의 화면 열기', 'Open consent') }); b.onclick = () => invoke('panel', { which: 'welcome' }); foot.replaceChildren(el('span', { className: 'note' }), b); return; }
  const picked = new Set(done ? [] : r.rows.keys()) /* 방금 남긴 사본은 체크를 푼 채로 둔다 */, go = el('button', { className: 'go' }), note = el('span', { className: 'note', role: 'status' });
  const sync = () => {
    const n = picked.size; go.disabled = busy || !n || !r.can_move; go.hidden = !!done && !n; go.textContent = tr(`${n}개 휴지통으로 보내기`, `Send ${files(n)} to Recycle Bin`);
    title.textContent = done?.sent ? tr(`파일 ${done.sent}개를 휴지통으로 보냈습니다`, `Sent ${files(done.sent)} to the Recycle Bin`) : r.rows.length ? tr(`똑같은 파일이 ${r.rows.length}개 더 있습니다`, `${files(r.rows.length)} ${r.rows.length === 1 ? 'is a copy' : 'are copies'}`) : tr('똑같은 파일이 없습니다', 'No identical files');
    lead.textContent = done?.sent ? tr('휴지통에서 ‘복원’을 누르면 원래 자리로 돌아옵니다.', 'Choose Restore in the Recycle Bin to bring them back.') : r.rows.length ? tr('용량과 내용이 모두 같습니다. 남길 사본은 체크를 푸세요.', 'Same size and same content. Uncheck any copy you want to keep.') : tr('만든 지 하루가 지난 바탕화면 파일만 확인합니다.', 'Only desktop files older than a day are checked.');
  };
  const out = [];
  if (done?.failed.length) out.push(el('section', {}, el('div', { className: 'head', textContent: tr('보내지 못한 파일', 'Not sent') }), ...done.failed.map(([n, e]) => el('div', { className: 'row' }, el('span', { className: 'name', textContent: n, title: n }), el('span', { className: 'small', textContent: word(e) })))));
  if (r.rows.length) out.push(el('section', {}, el('div', { className: 'head', textContent: tr('휴지통으로 보낼 사본', 'Copies to send') }), ...r.rows.map((x, i) => {
    const c = el('input', { type: 'checkbox', checked: picked.has(i) }), where = x.folder || word('바탕화면');
    const row = el('label', { className: picked.has(i) ? 'row' : 'row off' }, c, pic(x.name), el('span', { className: 'two' }, el('span', { className: 'name', textContent: x.name, title: x.name }), el('span', { className: 'small', textContent: tr(`남길 파일: ${where} · ${x.keep}`, `Keeping: ${where} · ${x.keep}`) })), el('span', { className: 'small', textContent: size(x.size) }));
    c.onchange = () => { c.checked ? picked.add(i) : picked.delete(i); row.classList.toggle('off', !c.checked); sync(); }; return row;
  })));
  main.replaceChildren(...out); sync();
  go.onclick = async () => {
    if (busy) return; busy = true; sync(); let s = null;
    try { s = await invoke('dupes_bin', { id: r.id, picks: [...picked] }); } catch (e) { note.textContent = word(e); }
    busy = false; if (s) drawDupes({ el, title, lead, extra, main, foot }, s); else sync();
  };
  foot.replaceChildren(...(r.rows.length ? [note, go] : []));
}
