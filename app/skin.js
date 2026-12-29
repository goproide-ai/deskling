// 바탕화면 테마 창. Windows 자동 정렬도 여기서 끄고 켠다. 닫을 때까지 떠 있고, 누른 순서대로 하나씩 적용한다
import { tr } from './text.js';
const { invoke } = window.__TAURI__.core, { listen } = window.__TAURI__.event;
let now = null, waiting = 0, failed = false, draw = () => {};
listen('skin', async ({ payload: [, ok] }) => { waiting = Math.max(0, waiting - 1); failed = !ok; if (!waiting) now = await invoke('skin_state'); draw(); });
function ask(which, on) { waiting++; failed = false; invoke('set_skin', { which, on }).catch(() => { waiting--; failed = true; draw(); }); draw(); }

let held = null;
export async function drawSkin({ el, title, lead, extra, main, foot }) {
  if (!waiting) now = await invoke('skin_state'); held = await invoke('desk_held').catch(() => null); extra.replaceChildren();
  title.textContent = tr('누르면 바로 바탕화면에 적용됩니다', 'Changes apply to your desktop right away');
  lead.textContent = tr('이 창은 닫을 때까지 떠 있습니다.', 'This window stays open until you close it.');
  const boxes = {}, line = (c, name, about) => el('label', { className: 'row' }, el('span', { className: 'two' }, el('span', { className: 'name', textContent: name }), el('span', { className: 'small', textContent: about })), c);
  const row = (key, name, about) => {
    const c = el('input', { type: 'checkbox', id: key, className: 'switch' }); boxes[key] = c;
    // 회색 뿔 테마는 글꼴과 부드러운 글자를 함께 바꾼다
    c.onchange = () => { now = { ...now, [key]: c.checked, ...(key === 'folder' ? { font: c.checked, smooth: c.checked } : {}), changed: true }; ask(key, c.checked); };
    return line(c, name, about);
  };
  // 자동 정렬이 켜져 있으면 아이콘을 원하는 자리에 놓을 수 없다
  const free = el('input', { type: 'checkbox', id: 'free', className: 'switch', checked: held === true, disabled: held === null });
  free.onchange = async () => { free.disabled = true; failed = false; try { await invoke('desk_hold', { on: free.checked }); held = free.checked; } catch { failed = true; free.checked = held; } free.disabled = false; draw(); };
  main.replaceChildren(
    el('section', {}, el('div', { className: 'head', textContent: tr('테마', 'Theme') }),
      row('folder', tr('회색 뿔 테마', 'Gray horned theme'), tr('폴더, 글꼴, 부드러운 글자를 한 번에', 'Folders, font and smooth text together')),
      row('font', tr('프리텐다드 글꼴', 'Pretendard labels'), tr('아이콘 이름의 글꼴', 'Font of icon names')),
      row('smooth', tr('부드러운 글자', 'Smooth text'), tr('아이콘 이름의 가장자리', 'Edges of icon names'))),
    el('section', {}, el('div', { className: 'head', textContent: tr('미리보기', 'Previews') }),
      row('peek', tr('사진·영상 미리보기', 'Photo and video previews'), tr('탐색기의 모든 폴더에 함께 적용', 'Applies to every folder in File Explorer'))),
    el('section', {}, el('div', { className: 'head', textContent: tr('아이콘 자리', 'Icon positions') }),
      line(free, tr('Windows 자동 정렬 끄기', 'Turn off Windows auto arrange'), tr('아이콘을 놓은 자리에 그대로 둠', 'Icons stay where you put them'))));
  const note = el('span', { className: 'note', role: 'status' }), off = el('button', { textContent: tr('모두 원래대로', 'Restore original look') });
  off.onclick = () => { now = { ...now, folder: false, font: false, smooth: false, peek: now.first_peek, changed: false }; ask('off', false); };
  foot.replaceChildren(note, off);
  draw = () => {
    for (const [k, c] of Object.entries(boxes)) c.checked = now[k]; off.disabled = !now.changed;
    note.textContent = waiting ? tr('적용하고 있습니다', 'Applying') : failed ? tr('바꾸지 못했습니다. 다시 눌러 주세요.', 'Could not change it. Please try again.') : '';
  };
  draw();
}
