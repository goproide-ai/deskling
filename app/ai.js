// AI로 정리를 부탁하는 창. 연결, 요청 순서로 보인다. 연결을 누르면 전송에 동의한다. 키는 저장소에 남기지 않고 바로 넘긴다
import { tr, word, files, things } from './text.js';
const { invoke } = window.__TAURI__.core, { listen } = window.__TAURI__.event;
const SENT = () => [
  tr('요청하신 글', 'Your request'),
  tr('바탕화면에 나와 있는 파일의 이름, 종류, 만든 날짜, 고친 날짜', 'Name, type, creation date and edit date of files on your desktop'),
  tr('바탕화면에 있는 폴더의 이름, 아이콘의 종류와 개수', 'Names of folders and counts of icons by type'),
  tr('배경화면 그림. 배경화면에 맞춰 달라고 요청하실 때만', 'Your wallpaper picture, only when your request depends on it'),
];
const KEPT = () => [
  tr('배경화면이 아닌 사진과 문서의 내용, 바로가기 이름, 숨김 파일', 'Contents of documents and other photos, shortcut names, hidden files'),
  tr('바탕화면 폴더 안에 있는 파일', 'Files inside your desktop folders'),
];
const WHO = () => [
  tr('OpenAI, Anthropic, Google 가운데 고르신 한 곳에만 보냅니다.', 'Only the one AI company you choose: OpenAI, Anthropic or Google.'),
  tr('받은 회사는 자기 약관에 따라 보관합니다. Claude는 30일 동안 보관합니다.', 'They keep it under their own terms. Claude keeps it for 30 days.'),
  tr('Gemini 무료 키로 보낸 글은 Google이 제품 개선에 쓰고, 사람이 읽을 수 있습니다.', 'With a free Gemini key, Google may use it to improve products, and people may read it.'),
];
// 누르면 요청 칸에 들어간다. 실제로 할 수 있는 것만 적는다
const TRY = () => [
  tr('오늘 바탕화면에 생성된 파일들을 오늘 날짜 폴더를 만들어서 넣어줘', 'Make a folder with today’s date and put the files created today in it'),
  tr('한 달 넘게 고치지 않은 파일들을 보관 폴더에 넣어줘', 'Put files I have not edited for over a month in an Archive folder'),
  tr('비슷한 폴더끼리 합쳐서 폴더를 20개로 줄여줘', 'Merge similar folders until 20 are left'),
  tr('폴더를 먼저, 파일을 그다음에 정렬하고 휴지통은 오른쪽 아래에 놓아줘', 'Line up folders first, then files, and put the Recycle Bin at the bottom right'),
  tr('배경화면 그림의 빈 곳에 폴더를 정렬해줘', 'Line up folders in the empty part of my wallpaper'),
];
const NAMES = { gpt: 'ChatGPT', claude: 'Claude', gemini: 'Gemini' };
let wide = false, ui = null, wish = null, note = '', used = false, busy = null, turn = 0, asks = 0;
export function drawAi(parts) { if (!ui) { ui = parts; listen('ai', () => draw()); listen('consent', () => draw()); } return draw(); }
const run = async (f) => { note = ''; used = false; try { await f(); } catch (e) { note = word(e); used = e === 'ChatGPT 사용량을 다 썼습니다'; } await draw(); };

async function draw() {
  const my = ++turn, s = await invoke('ai_state'); if (my !== turn) return;
  const { el, title, lead, extra, main, foot } = ui, said = el('span', { className: 'note', role: 'status', textContent: note });
  const button = (name, f, more = {}) => { const b = el('button', { textContent: name, ...more }); b.onclick = f; return b; };
  const list = (name, rows) => el('section', {}, el('h2', { className: 'head', textContent: name }), el('ul', {}, ...rows.map((r) => el('li', { textContent: r }))));
  extra.replaceChildren();
  if (!s.ready) {
    title.textContent = tr('파일 이동에 동의해야 쓸 수 있습니다', 'Agree to moving files to use this'); lead.textContent = tr('AI가 만든 계획도 정리하뇽이 옮깁니다.', 'Deskling carries out the plan the AI makes.');
    main.replaceChildren(); foot.replaceChildren(said, button(tr('동의 화면 열기', 'Open consent'), () => invoke('panel', { which: 'welcome' }), { className: 'go' })); return;
  }
  // 동의하고 연결한 뒤에만 요청 칸을 보인다. 그 전에는 계정과 보내는 정보만 보인다
  const on = s.agreed && !!s.pick, agree = () => (s.agreed ? null : invoke('ai_agree', { on: true }));
  // 쓰던 글은 다시 그려도 남는다
  if (!wish) { wish = el('textarea', { rows: 4, maxLength: 1000 }); wish.oninput = () => sync(); }
  wish.ariaLabel = tr('정리 요청', 'Request'); wish.placeholder = tr('어떻게 정리할지 적어 주세요', 'Describe how to tidy');
  title.textContent = tr('AI로 요청하기', 'Ask AI');
  lead.textContent = on ? tr('정리 방법을 적으면 AI가 계획을 만듭니다. 확인하신 뒤에만 옮깁니다.', 'Describe how to tidy and the AI makes a plan. Nothing moves until you check it.') : tr('아래 개인 계정에 연결해 정리를 시도합니다.', 'Connects to your own account below and tries to tidy.');
  const out = [];
  if (on && s.welcome) out.push(el('section', {}, el('div', { className: 'head' }, el('span', { textContent: tr('ChatGPT 요금제로 요청합니다', 'You’re using your ChatGPT plan') }), button(tr('알겠습니다', 'Got it'), () => run(() => invoke('ai_told')))), el('div', { className: 'row small', textContent: tr('요청할 때마다 ChatGPT 요금제의 사용량을 씁니다. 한도는 ChatGPT 설정에서 정합니다.', 'Requests here use your ChatGPT plan. Manage usage in your ChatGPT settings.') })));
  if (on) out.push(el('section', {}, wish, el('div', { className: 'under small' }, el('span', { textContent: (s.files > s.most ? tr(`최근 파일 ${s.most}개의 이름을 보냅니다`, `Sends the names of the ${s.most} most recent files`) : tr(`파일 ${s.files}개의 이름을 보냅니다`, `Sends the names of ${files(s.files)}`)) }), s.pick === 'gpt' ? el('span', { textContent: tr('ChatGPT 요금제 사용 중', 'Using ChatGPT plan') }) : null), el('div', { className: 'try' }, el('span', { className: 'small', textContent: tr('예시를 누르면 요청 칸에 들어갑니다', 'Pick an example to fill in the request') }), ...TRY().map((x) => button(x, () => { wish.value = x; wish.oninput(); wish.focus(); }, { disabled: s.asking })))));
  const cut = (w) => button(tr('연결 끊기', 'Disconnect'), () => run(async () => { if (!(await invoke('ai_forget', { which: w }))) note = tr('이 PC에서는 지웠습니다. OpenAI에는 알리지 못했습니다. ChatGPT 설정에서 확인해 주세요.', 'Removed from this PC, but OpenAI could not be told. Please check your ChatGPT settings.'); }), { ariaLabel: tr(`${NAMES[w]} 연결 끊기`, `Disconnect ${NAMES[w]}`) });
  const row = (w, about, ...more) => {
    const r = el('input', { type: 'radio', name: 'ai', checked: s.pick === w, disabled: !s[w] || s.asking, ariaLabel: NAMES[w] }); r.onchange = () => run(() => invoke('ai_pick', { which: w }));
    return el('div', { className: s.pick ? 'link' : 'link first' }, el('label', { className: 'row' }, s.pick ? r : null, el('span', { className: 'two' }, el('span', { className: 'name', textContent: NAMES[w] }), el('span', { className: 'small', textContent: about }))), ...more);
  };
  const key = (w) => {
    if (s[w]) return row(w, tr('API 키로 연결됨 · 쓴 만큼 요금을 냅니다', 'Connected with an API key · pay as you go'), el('div', { className: 'side' }, cut(w)));
    const box = el('input', { type: 'password', autocomplete: 'off', spellcheck: false, maxLength: 300, placeholder: tr('API 키 붙여 넣기', 'Paste an API key'), ariaLabel: tr(`${NAMES[w]} API 키`, `${NAMES[w]} API key`) });
    const go = () => { const k = box.value; if (!k.trim() || busy) return; box.value = ''; busy = w; note = tr('키를 확인하고 있습니다', 'Checking the key'); said.textContent = note; run(async () => { try { await agree(); await invoke('ai_key', { which: w, key: k }); } finally { busy = null; } }); };
    box.onkeydown = (e) => { if (e.key === 'Enter') go(); };
    return row(w, tr('API 키로 연결 · 쓴 만큼 요금을 냅니다', 'Connect with an API key · pay as you go'), el('div', { className: 'side key' }, box, button(tr('연결', 'Connect'), go), button(tr('키 만들기', 'Get a key'), () => invoke('ai_page', { which: w }))));
  };
  out.push(el('section', {}, on ? el('h2', { className: 'head', textContent: tr('연결한 계정', 'Accounts') }) : null,
    s.gpt ? row('gpt', tr('구독 계정으로 연결됨', 'Connected with your plan') + (s.who ? ` · ${s.who}` : ''), el('div', { className: 'side' }, button(tr('사용량 관리', 'Manage usage'), () => invoke('ai_page', { which: 'usage' })), cut('gpt')))
      : row('gpt', s.logging ? tr('브라우저에서 로그인을 마치면 연결합니다', 'Finish signing in with your browser') : tr('구독 계정으로 로그인해 연결', 'Sign in with your plan'), el('div', { className: 'side' }, s.logging ? button(tr('그만두기', 'Cancel'), () => invoke('ai_login_stop')) : button('Continue with ChatGPT', () => run(async () => { await agree(); await invoke('ai_login'); })))),
    key('claude'), key('gemini')));
  if (!on) {
    const more = el('details', { open: wide }, el('summary', { textContent: tr('보내는 정보 자세히 보기', 'See exactly what is sent') }), list(tr('보내는 정보', 'What is sent'), SENT()), list(tr('보내지 않는 정보', 'What is never sent'), KEPT()), list(tr('받는 곳', 'Who receives it'), WHO()));
    more.ontoggle = () => { wide = more.open; };
    out.push(el('section', { className: 'small told' }, el('div', { textContent: (s.pick ? tr('계속하면 ', 'By continuing') : tr('연결하면 ', 'By connecting')) + tr('요청하신 글과 바탕화면의 파일·폴더 이름, 날짜를 그 AI로 보내는 데 동의합니다.', ', you agree to send your requests and the names and dates of files and folders on your desktop to that AI.') }), more));
  } else out.push(el('section', {}, el('div', { className: 'row' }, el('span', { className: 'small', textContent: tr('파일 이름을 보내는 데 동의하셨습니다', 'You agreed to send file names') }), button(tr('동의 거두기', 'Withdraw'), () => run(() => invoke('ai_agree', { on: false }))))));
  const at = main.scrollTop, focused = document.activeElement === wish; main.replaceChildren(...out); main.scrollTop = at; if (focused) wish.focus();

  const go = button(tr('계획 받기', 'Get a plan'), ask, { className: 'go' }), sync = () => { go.disabled = !wish.value.trim(); };
  wish.oninput = sync; wish.readOnly = s.asking; sync();
  if (s.asking) { said.textContent = tr(`${NAMES[s.pick]}의 답을 기다리고 있습니다`, `Waiting for ${NAMES[s.pick]}`); foot.replaceChildren(said, button(tr('그만두기', 'Cancel'), () => { asks++; run(async () => { await invoke('ai_stop'); note = tr('요청을 그만두었습니다', 'Cancelled'); }); })); }
  else if (s.pick && !s.agreed) foot.replaceChildren(said, button(tr('동의하고 계속', 'Agree and continue'), () => run(agree), { className: 'go' }));
  else if (on) foot.replaceChildren(said, ...(used ? [button(tr('사용량 관리', 'Manage usage'), () => invoke('ai_page', { which: 'usage' }))] : []), go); else foot.replaceChildren(...(note ? [said] : []));
}
async function ask() {
  const my = ++asks, done = run(async () => {
    let a; try { a = await invoke('ai_ask', { request: wish.value }); } catch (e) { if (my === asks) throw e; return; }
    if (my === asks) note = a.count ? tr(`${things(a.count, a.folders)}의 계획을 받았습니다. 계획 창에서 확인하세요.`, `Got a plan for ${things(a.count, a.folders)}. Check it in the plan window.`) : a.arrange ? tr('아이콘 자리 계획을 받았습니다. 계획 창에서 확인하세요.', 'Got a plan for your icons. Check it in the plan window.') : a.note || tr('옮길 파일이나 폴더를 찾지 못했습니다.', 'Nothing to move.');
  });
  await new Promise((r) => setTimeout(r, 60)); draw(); await done;
}
