// 목록 앞에 붙이는 작은 그림. 바탕화면 테마와 같은 그림을 쓴다
import { icon } from './theme.js';
const SIDE = 28;
/** 바로가기처럼 앱마다 그림이 다른 것은 자리만 비워 둔다 */
export function pic(name, dir = false) {
  const i = new Image(SIDE, SIDE); i.className = 'pic'; i.alt = ''; i.draggable = false;
  icon(name, dir, SIDE * 4).then((c) => { if (c) i.src = c.toDataURL(); }, () => {}); return i;
}
