// 選造型：等待室、配對、電腦模式共用同一種選單。圖片是 icons/skins/<造型>.webp（場景方用遊戲裡的模型拍的）；抓不到圖就只顯示名字。
import { SKINS, SKIN_NAMES } from './config.js';

const url = i => new URL(`../icons/skins/${SKINS[i]}.webp`, import.meta.url).href;
const el = (t, c) => { const e = document.createElement(t); if (c) e.className = c; return e; };
/** 一小張人像；i 是 null 就畫問號（還沒選，開始時隨機分配） */
export function face(i) { const e = el('i', 'sface'); if (Number.isInteger(i) && SKINS[i]) { e.style.backgroundImage = `url("${url(i)}")`; e.title = SKIN_NAMES[i]; } else { e.textContent = '？'; e.title = '隨機分配'; } return e; }
/** 四張圖點了就換，再點一次取消（隨機分配）。回傳更新用的函式 */
export function picker(box, on) {
  const b = SKIN_NAMES.map((n, i) => { const e = el('button'), t = el('span'); e.type = 'button'; e.setAttribute('aria-label', n); t.textContent = n; e.append(face(i), t); e.addEventListener('click', () => on(e.classList.contains('on') ? null : i)); return e; }); box.classList.add('skins'); box.setAttribute('role', 'group'); box.setAttribute('aria-label', '選造型'); box.replaceChildren(...b);
  return v => b.forEach((e, i) => { e.classList.toggle('on', i === v); e.setAttribute('aria-pressed', i === v); });
}
