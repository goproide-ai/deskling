// 폴더 이름 창. 종류마다 넣을 폴더 이름을 정한다. 적은 이름은 입력을 마치면 바로 저장한다
import { tr, word } from './text.js';
const { invoke } = window.__TAURI__.core;
const level = () => Number(localStorage.getItem('level') ?? 2);
/** 폴더 옆에 붙이는 설명. 받침에 맞춰 조사를 고르지 않아도 되게 쓴다 */
export const about = (kind) => tr(`${word(kind).replace(/ 파일$/, '')} 파일을 이동합니다`, `For ${word(kind).toLowerCase()} files`);

export async function drawFolders({ el, title, lead, extra, main, foot }) {
  const rows = await invoke('folder_names'); extra.replaceChildren();
  title.textContent = tr('종류마다 넣을 폴더를 정합니다', 'Choose a folder for each type');
  lead.textContent = tr('이름을 바꿔도 지금 있는 폴더는 그대로 둡니다. 앞으로 옮길 파일부터 새 이름의 폴더에 넣습니다.', 'Existing folders stay as they are. New names apply to files moved from now on.');
  const note = el('span', { className: 'note', role: 'status' });
  const state = (r) => r.exists ? tr('지금 있는 폴더', 'Existing folder') : level() !== 3 ? tr('아직 없는 폴더. 정리 수준이 폴더까지 만들기일 때 만듭니다', 'Not there yet. Made only when the level is Make new folders')
    : r.custom ? tr('옮길 파일이 생기면 새로 만듭니다', 'Made when there is a file to move') : tr(`파일이 ${r.enough}개 모이면 새로 만듭니다`, `Made once ${r.enough} files gather`);
  main.replaceChildren(el('section', {}, ...rows.map((r) => {
    const box = el('input', { type: 'text', value: r.folder, maxLength: 60, spellcheck: false, ariaLabel: tr(`${word(r.kind)} 폴더 이름`, `Folder for ${word(r.kind)}`) }), now = el('span', { className: 'small', textContent: state(r) });
    const save = async (name) => {
      try { await invoke('folder_rename', { key: r.key, name }); note.textContent = tr('저장했습니다', 'Saved'); } catch (e) { box.setAttribute('aria-invalid', 'true'); note.textContent = word(e); return; }
      const next = (await invoke('folder_names')).find((x) => x.key === r.key); Object.assign(r, next); box.value = r.folder; box.removeAttribute('aria-invalid'); now.textContent = state(r); back.hidden = !r.custom;
    };
    box.onchange = () => { if (box.value.trim() !== r.folder) save(box.value); }; box.onkeydown = (e) => { if (e.key === 'Enter') box.blur(); };
    const back = el('button', { textContent: tr('처음 이름으로', 'Reset'), hidden: !r.custom }); back.onclick = () => save('');
    return el('div', { className: 'row folder' }, el('span', { className: 'two' }, el('span', { className: 'pair-line' }, box, el('span', { className: 'small', textContent: `(${about(r.kind)})`, title: r.ext.join(', ') })), now), back);
  })));
  foot.replaceChildren(note);
}
