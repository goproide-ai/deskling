// 정보 창과 개발자 문의 창. 정보에는 버전, 동의, 언어, 저작권만 둔다
import { Technyong } from '../src/character/motion.js';
import { tr, word, isKo, setLang } from './text.js';
const { invoke } = window.__TAURI__.core;
const MAIL = 'sungchan@seoultech.ac.kr', INSTA = '@sungchan.design';
const RIGHTS = ['© 2027 서울과학기술대학교 산업디자인학과 교수 고성찬', '© 2027 Prof. Sungchan Ko, Department of Industrial Design, Seoul National University of Science and Technology'];

const version = (await window.__TAURI__.app.getVersion()).replace(/^(\d+\.\d+)\.0$/, '$1');
// 문의에 적을 Windows 버전. 11부터는 13 이상으로 온다
const major = Number((await navigator.userAgentData?.getHighEntropyValues(['platformVersion']).catch(() => null))?.platformVersion?.split('.')[0] ?? 0);
const system = major >= 13 ? 'Windows 11' : major ? 'Windows 10' : 'Windows';

let face = null;
/** 문구를 다시 그려도 정리하뇽은 그대로 둔다 */
function portrait() {
  if (face) return face; const box = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); box.setAttribute('viewBox', '-60 -122 120 132'); box.setAttribute('aria-hidden', 'true');
  const t = new Technyong({ height: 104, x: 0, y: 0 }); box.append(t.node); face = box; for (let i = 0; i < 4; i++) t.update(0.016);
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return box;
  // 창을 열 때 한 번만 손을 흔든다
  t.run(t.greet()); let prev = performance.now(); requestAnimationFrame(function tick(now) { t.update(Math.min(0.04, (now - prev) / 1000)); prev = now; if (t.busy || t.up > 0) requestAnimationFrame(tick); }); return box;
}

export async function drawAbout({ el, title, lead, extra, main, foot }) {
  const consent = await invoke('consent_state');
  document.body.classList.add('about');
  title.textContent = tr('정리하뇽', 'Deskling'); lead.textContent = tr('바탕화면을 돌아다니며 파일을 정리합니다.', 'Walks around your desktop and tidies your files.'); extra.replaceChildren(portrait());

  const lang = el('div', { className: 'levels two-way', role: 'radiogroup', ariaLabel: tr('언어', 'Language') });
  for (const [code, name] of [['ko', '한국어'], ['en', 'English']]) { const r = el('input', { type: 'radio', name: 'lang', checked: isKo() === (code === 'ko') }); r.onchange = () => { setLang(code).then(() => document.querySelector('[name=lang]:checked')?.focus()); }; lang.append(el('label', { lang: code }, r, name)); }

  // 동의를 거두면 새로 옮기지 않는다. 이미 옮긴 파일은 그대로 두고 기록에서 되돌린다
  const day = new Date(consent.at * 1000).toLocaleDateString(tr('ko-KR', 'en-US'), { year: 'numeric', month: 'long', day: 'numeric' });
  const agree = el('button', { textContent: consent.agreed ? tr('동의 거두기', 'Withdraw') : tr('내용 보고 동의하기', 'Review and agree') });
  agree.onclick = () => (consent.agreed ? invoke('consent_set', { level: 0 }).catch((e) => { state.textContent = word(e); }) : invoke('panel', { which: 'welcome' }));
  const state = el('span', { className: 'small', role: 'status', textContent: consent.agreed ? tr(`${day}에 동의했습니다`, `Agreed on ${day}`) : tr('동의하지 않아 구경만 합니다', 'Not agreed, so it only watches') });
  const row = (name, ...kids) => el('div', { className: 'row' }, el('span', { className: 'name', textContent: name }), ...kids);
  main.replaceChildren(el('section', {},
    row(tr('현재 버전', 'Version'), el('span', { className: 'value', textContent: version })),
    row(tr('언어', 'Language'), lang),
    el('div', { className: 'row' }, el('span', { className: 'two' }, el('span', { className: 'name', textContent: tr('파일 이동 동의', 'Consent to move files') }), state), agree)));
  foot.replaceChildren(el('span', { className: 'note', textContent: tr(...RIGHTS) }));
}

const ICON = {
  mail: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="m4 7.5 8 6 8-6"/>',
  dm: '<rect x="3.5" y="3.5" width="17" height="17" rx="5"/><circle cx="12" cy="12" r="4"/><path d="M16.8 7.2v.01"/>',
};
/** 메일과 인스타그램. 창만 열고 보내기는 사용자가 누른다 */
export async function drawContact({ el, title, lead, extra, main, foot }) {
  const app = await invoke('mail_app');
  title.textContent = tr('편한 쪽으로 문의하세요', 'Reach out whichever way you like'); lead.textContent = tr('멈춘 순간이나 바라는 점을 구체적으로 적어 주세요.', 'Tell us when it stopped or what you would like changed.'); extra.replaceChildren();
  const note = el('span', { className: 'note', role: 'status' });
  const way = (kind, name, where, done) => {
    const b = el('button', { className: 'way' }), i = el('span', { className: 'glyph' }); i.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[kind]}</svg>`;
    b.append(i, el('span', { className: 'two' }, el('span', { className: 'name', textContent: name }), el('span', { className: 'small', textContent: where })));
    b.onclick = async () => {
      const body = `\n\n--\n${tr('정리하뇽', 'Deskling')} ${version} · ${system}`;
      try { await invoke('contact', { subject: tr('[정리하뇽] 문의', '[Deskling] Feedback'), body, dm: kind === 'dm' }); note.textContent = done; }
      catch (e) { invoke('log', { text: '문의 창 오류 ' + e }); note.textContent = tr(`창을 열지 못했습니다. ${where}로 직접 연락해 주세요.`, `Could not open it. Please contact ${where} directly.`); }
    };
    return b;
  };
  main.replaceChildren(el('section', { className: 'ways' },
    // 메일을 여는 기본 앱이 브라우저면 엉뚱한 로그인 화면이 열린다. 그때는 주소를 복사한다
    app ? way('mail', tr('메일 보내기', 'Send an email'), MAIL, tr('메일 앱에서 내용을 적고 보내세요.', 'Write your message in the mail app and send it.'))
      : way('mail', tr('메일 주소 복사', 'Copy email address'), MAIL, tr('주소를 복사했습니다. 쓰는 메일의 받는 사람에 붙여 넣으세요.', 'Address copied. Paste it into the To field of your email.')),
    way('dm', tr('인스타그램 DM 보내기', 'Send an Instagram DM'), INSTA, tr('브라우저에서 DM 창이 열립니다. 인스타그램 로그인이 필요합니다.', 'The DM opens in your browser. You need to be signed in to Instagram.'))));
  foot.replaceChildren(note);
}
