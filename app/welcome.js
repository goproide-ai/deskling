// 첫 실행 동의 화면. 하는 일, 하지 않는 일, 정리 수준을 한 화면에 보인다
import { tr, word, isKo, setLang, ORDER, levels } from './text.js';
const { invoke } = window.__TAURI__.core;
const DOES = () => [
  tr('바탕화면에 있는 파일과 폴더의 이름, 종류, 크기, 수정한 날짜를 봅니다.', 'Looks at the name, type, size and edit date of files and folders on your desktop.'),
  // 알아서 정리하기는 우클릭 메뉴에서만 켜고 끈다. 여기서는 지금 설정을 알리기만 한다
  localStorage.getItem('auto') !== '0'
    ? tr('맞는 폴더가 분명한 파일을 묻지 않고 하나씩 옮깁니다. 우클릭 메뉴의 알아서 정리하기에서 끌 수 있습니다.', 'Moves files with a clear folder one by one without asking. Turn this off with Tidy on its own in the right-click menu.')
    : tr('확인하신 파일만 옮깁니다. 우클릭 메뉴의 알아서 정리하기를 켜면 묻지 않고 옮깁니다.', 'Moves only files you confirm. Turn on Tidy on its own in the right-click menu to skip asking.'),
  tr('바탕화면에 회색 뿔 테마를 적용합니다. 우클릭 메뉴의 바탕화면 테마에서 끌 수 있습니다.', 'Applies the gray horned theme to your desktop. Turn it off with Desktop theme in the right-click menu.'),
  tr('옮긴 기록을 이 PC에 남깁니다. 기록에서 되돌릴 수 있습니다.', 'Keeps a history on this PC so you can undo moves.'),
];
const NEVER = () => [
  tr('바로가기와 사용 중인 파일은 옮기지 않습니다.', 'Never moves shortcuts or files in use.'),
  tr('파일을 덮어쓰거나 바로 지우지 않습니다. 똑같은 사본도 승인한 것만 휴지통으로 보냅니다.', 'Never overwrites or permanently deletes files. Copies go to the Recycle Bin only when you approve.'),
  tr('문서나 사진의 내용을 분석하지 않습니다. 똑같은 파일을 찾을 때만 이 PC에서 비교합니다.', 'Never analyzes your documents or photos. Files are compared on this PC only when you use the identical file check.'),
  tr('동의하신 AI 요청 외에는 파일 정보를 인터넷으로 보내지 않습니다.', 'Never sends file information online, except AI requests you agree to separately.'),
];
const MEANS = () => [
  tr('파일과 아이콘을 그대로 둡니다. 정리하뇽은 돌아다니기만 합니다.', 'Leaves files and icons alone. Deskling only walks around.'),
  tr('모든 아이콘을 종류별로 줄 맞춥니다. 폴더로 옮기지 않습니다.', 'Lines up every icon by type. Moves nothing into folders.'),
  tr('바탕화면에 있는 폴더 중 맞는 곳에 파일을 넣습니다. 새 폴더는 만들지 않습니다.', 'Puts files into matching folders on your desktop. Makes no new folders.'),
  tr('있는 폴더에 넣고, 갈 곳 없는 파일이 같은 종류로 2개 이상이면 새 폴더를 만들어 넣습니다.', 'Uses your folders, then makes a new one when 2 or more leftover files share a type.'),
  tr('파일만 PDF, 엑셀, 이미지처럼 종류별로 모읍니다. 모을 자리는 직접 누릅니다. 폴더로 옮기지 않습니다.', 'Gathers only files, by type such as PDF, Excel and images, where you click. Moves nothing into folders.'),
];

let chosen = null, busy = false, free = true;
/** want가 있으면 다른 창에서 고른 수준을 표시해 둔다 */
export async function drawWelcome({ el, title, lead, extra, main, foot }, fresh) {
  const s = await invoke('consent_state'); if (fresh || chosen === null) chosen = s.want ?? null;
  document.body.classList.add('welcome');
  title.textContent = tr('동의하면 바탕화면 파일을 폴더로 옮깁니다', 'Once you agree, Deskling moves files into folders'); lead.textContent = tr('동의하기 전까지 정리하뇽은 바탕화면을 돌아다니기만 합니다.', 'Until you agree, Deskling only walks around your desktop.');
  const other = el('button', { className: 'small', textContent: isKo() ? 'English' : '한국어', lang: isKo() ? 'en' : 'ko' }); other.onclick = () => setLang(isKo() ? 'en' : 'ko'); extra.replaceChildren(other);
  const list = (name, rows) => el('section', {}, el('h2', { className: 'head', textContent: name }), el('ul', {}, ...rows.map((r) => el('li', { textContent: r }))));

  const note = el('span', { className: 'note', role: 'status' }), go = el('button', { className: 'go' });
  const auto = el('input', { type: 'checkbox', className: 'switch', checked: free, id: 'free' }); auto.onchange = () => { free = auto.checked; };
  const sync = () => {
    auto.disabled = chosen === 0;
    go.disabled = busy || chosen === null; go.textContent = chosen === 0 ? tr('구경만 하기', 'Just watch') : tr('동의하고 시작', 'Agree and start');
    note.textContent = chosen === null ? tr('정리 수준을 골라 주세요.', 'Choose a tidying level.') : !s.can_move ? tr('지금은 미리보기입니다. 동의해도 실제 파일은 옮기지 않습니다.', 'This is a preview. Even if you agree, your real files stay where they are.') : tr('동의는 정보 창에서 거둘 수 있습니다.', 'You can withdraw consent in the About window.');
  };
  const pick = el('div', { role: 'radiogroup', ariaLabel: tr('정리 수준', 'Tidying level') });
  ORDER.forEach((i) => { const name = levels()[i], r = el('input', { type: 'radio', name: 'level', checked: i === chosen }); r.onchange = () => { chosen = i; sync(); }; pick.append(el('label', { className: 'row' }, r, el('span', { className: 'what', textContent: name }), el('span', { className: 'small', textContent: MEANS()[i] }))); });
  go.onclick = async () => {
    if (busy || chosen === null) return; busy = true; sync();
    try { await invoke('consent_set', { level: chosen, free }); busy = false; window.__TAURI__.window.getCurrentWindow().close(); } catch (e) { busy = false; sync(); note.textContent = word(e); }
  };
  main.replaceChildren(el('div', { className: 'pair' }, list(tr('하는 일', 'What it does'), DOES()), list(tr('하지 않는 일', 'What it never does'), NEVER())), el('section', {}, el('h2', { className: 'head', textContent: tr('정리 수준', 'Tidying level') }), pick),
    el('section', {}, el('label', { className: 'row' }, el('span', { className: 'two' }, el('span', { className: 'name', textContent: tr('Windows 자동 정렬 끄기', 'Turn off Windows auto arrange') }), el('span', { className: 'small', textContent: tr('자동 정렬이 켜져 있으면 정리하뇽이 놓은 아이콘 자리가 풀립니다', 'With auto arrange on, Windows moves the icons Deskling places') })), auto)));
  foot.replaceChildren(note, go); sync();
}
