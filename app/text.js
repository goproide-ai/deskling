// 한국어와 영어 문구. 고른 언어는 저장하고, 고르기 전에는 Windows 언어를 따른다
const { invoke } = window.__TAURI__.core;
let ko = (localStorage.getItem('lang') ?? (navigator.language.toLowerCase().startsWith('ko') ? 'ko' : 'en')) === 'ko';
export const isKo = () => ko;
export const tr = (k, e) => (ko ? k : e);
export const files = (n) => (ko ? `파일 ${n}개` : `${n} ${n === 1 ? 'file' : 'files'}`);
const dirs = (n) => (ko ? `폴더 ${n}개` : `${n} ${n === 1 ? 'folder' : 'folders'}`);
/** 파일과 폴더를 함께 센 말. n은 모두, d는 그 가운데 폴더 */
export const things = (n, d = 0) => (!d ? files(n) : n === d ? dirs(d) : ko ? `${dirs(d)}와 ${files(n - d)}` : `${dirs(d)} and ${files(n - d)}`);
export const levels = () => (ko ? ['구경만', '자리만 정돈', '있는 폴더에 넣기', '폴더까지 만들기', '종류별로 모으기'] : ['Just watch', 'Line up icons', 'Use my folders', 'Make new folders', 'Gather by type']);
/** 화면에 보이는 순서. 하는 일이 적은 것부터 */
export const ORDER = [0, 4, 1, 2, 3];
/** 파일을 폴더로 옮기는 수준인지 */
export const moves = (level) => level === 2 || level === 3;

const mark = () => { document.documentElement.lang = ko ? 'ko' : 'en'; };
/** 메뉴와 창 제목을 지금 언어로 맞춘다. 열린 창에도 알린다 */
export const share = () => invoke('set_lang', { en: !ko });
export function setLang(to) { ko = to === 'ko'; localStorage.setItem('lang', to); mark(); return share(); }
export function onLang(draw) { window.__TAURI__.event.listen('lang', ({ payload: en }) => { ko = !en; mark(); draw(); }); }
mark();

// 앱 안쪽에서 온 말은 한국어다. 모르는 말은 그대로 보여 준다
const EN = {
  'ChatGPT 로그인이 끝났습니다. 다시 로그인하세요': 'Your ChatGPT sign-in has ended. Please sign in again.',
  'AI의 답을 읽지 못했습니다. 다시 요청하세요': 'Could not read the AI’s answer. Please ask again.',
  'ChatGPT 로그인을 마치지 못했습니다. 다시 시도하세요': 'Could not finish signing in to ChatGPT. Please try again.',
  '인터넷에 연결하지 못했습니다': 'Could not connect to the internet',
  '키에 쓸 수 없는 글자가 있습니다': 'The key has characters that cannot be used',
  '답이 너무 깁니다': 'The answer is too long',
  '이 회사의 API 키가 아닙니다': 'That is not an API key from this company',
  '로그인하고 있습니다': 'Already signing in',
  'ChatGPT 연결을 허락하지 않았습니다': 'ChatGPT access was not allowed',
  '이 ChatGPT 계정에서는 요금제 사용을 허락하지 않았습니다': 'Plan usage was not allowed for this ChatGPT account',
  '로그인을 그만두었습니다': 'Sign-in cancelled',
  '로그인 시간이 지났습니다. 다시 시도하세요': 'Sign-in timed out. Please try again.',
  '동의하기 전에는 파일 이름을 보내지 않습니다': 'No file names are sent until you agree.',
  '요청은 1000자까지 적을 수 있습니다': 'Requests can be up to 1000 characters',
  '연결한 AI가 없습니다': 'No AI is connected',
  '배경화면이 그림이 아니어서 맞출 수 없습니다': 'Your wallpaper is not a picture, so icons cannot follow it',
  '되돌릴 자리 기록이 없습니다': 'There is no icon layout to undo',
  '정리하뇽이 옮기는 중입니다. 끝난 뒤에 다시 하세요': 'Deskling is still working. Please try again when it is done.',
  '모니터를 찾지 못했습니다': 'Could not find a display',
  '보낼 파일이 없습니다': 'There are no files to send',
  '요청을 그만두었습니다': 'Cancelled',
  '쓸 수 있는 ChatGPT 모델이 없습니다': 'No ChatGPT model is available',
  'AI가 이 요청을 거절했습니다': 'The AI declined this request',
  'ChatGPT 사용량을 다 썼습니다': 'ChatGPT usage limit reached',
  '이 ChatGPT 계정은 요금제를 다른 앱에서 쓸 수 없습니다': 'This ChatGPT account cannot use its plan in other apps',
  'AI 서버가 지금은 답하지 못합니다. 잠시 뒤에 다시 하세요': 'The AI service is unavailable right now. Please try again shortly.',
  '키나 로그인 정보가 맞지 않습니다': 'The key or sign-in is not valid',
  '이 계정에 남은 금액이 없습니다': 'This account has no credit left',
  '이 계정이나 키로는 쓸 수 없습니다': 'This account or key does not have access',
  '요청이 많거나 한도를 넘었습니다. 잠시 뒤에 다시 하세요': 'Too many requests or over the limit. Please try again shortly.',
  'AI가 요청을 처리하지 못했습니다': 'The AI could not process the request',
  '사용 중': 'In use', '그사이 내용이 달라짐': 'The content has changed', '휴지통으로 보내지 못함': 'Could not send to the Recycle Bin', '파일이 없음': 'File not found', '넣을 폴더가 없음': 'The folder is gone', '같은 이름의 파일이 있음': 'A file with the same name exists', '폴더를 알 수 없음': 'Unknown folder', '폴더 이름으로 쓸 수 없는 글자나 이름입니다': 'That name cannot be used for a folder', '기록이 없음': 'No record found', '이미 되돌림': 'Already undone',
  '폴더를 옮길 수 없음. 안의 파일이 열려 있는지 확인하세요': 'Could not move the folder. Check whether a file inside is open',
  '원래 자리에 같은 이름의 파일이 있음': 'A file with the same name is in the original place', '옮긴 파일을 찾지 못함': 'The moved file is missing', '자리를 찾지 못함': 'No free spot', '목록이 바뀌었습니다. 다시 확인하세요': 'The list has changed. Please check it again.',
  '지금은 미리보기입니다. 실제 파일은 옮기지 않습니다': 'This is a preview. Your real files stay where they are.',
  '동의하기 전에는 파일을 옮기지 않습니다': 'No files are moved until you agree.',
  폴더: 'Folders', 바로가기: 'Shortcuts', '그 밖의 파일': 'Other files', 이미지: 'Images', 영상: 'Videos', 문서: 'Documents', 한글: 'Hangul', 워드: 'Word', 엑셀: 'Excel', 파워포인트: 'PowerPoint', 텍스트: 'Text', 음악: 'Music', '압축 파일': 'Archives', 바탕화면: 'Desktop',
};
export const word = (s) => (ko ? String(s) : EN[s] ?? String(s).replace(/^기록하지 못함/, 'Could not save the record:').replace(/^동의를 저장하지 못함/, 'Could not save your answer:'));
