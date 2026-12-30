// 「玩法」頁：四張卡片，可左右滑，能關掉。數字都從 config 讀；按鈕圖示和遊戲裡同一份。
import { GAME, HUMAN, GIFT, BOX, ROCKET } from './config.js';
import { ICON, svg } from './hud.js';

const $ = i => document.getElementById(i), el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x !== undefined) e.textContent = x; return e; };
const MAN = (x, y, k, c) => `<g transform="translate(${x} ${y}) scale(${k})"><circle cx="0" cy="-10" r="6" fill="${c}"/><path d="M0-4v12M0 0l-8 5M0 0l8 5M0 8l-6 9M0 8l6 9"/></g>`;
const PIC = {
  team: MAN(13, 24, .95, '#e5352b') + MAN(35, 24, .95, '#2f7bff'), ffa: MAN(24, 15, .7, '#ffd21f') + MAN(11, 33, .7, '#2ecc52') + MAN(37, 33, .7, '#b44bff'), up: '<path d="M24 40V10M12 21L24 9l12 12"/><path d="M8 42h32"/>',
  stick: '<circle cx="24" cy="24" r="18"/><circle cx="29" cy="20" r="8" fill="#ffc861"/>', swipe: '<path d="M6 16h36M12 10l-6 6 6 6M36 10l6 6-6 6"/><path d="M21 44V28c0-4 6-4 6 0v7l8 2c3 1 3 4 2 7"/>', tap: '<circle cx="24" cy="20" r="13" fill="#e8562c"/><path d="M21 44V24c0-4 6-4 6 0v10l8 2c3 1 3 4 2 8"/>', aim: '<circle cx="13" cy="35" r="7" fill="#ffc861"/><path d="M18 30L33 15M24 13l10 1 1 10"/><circle cx="37" cy="11" r="6" stroke-dasharray="4 4"/>',
  big: '<circle cx="24" cy="24" r="8" fill="#ffc861"/><path d="M24 4v7M24 37v7M4 24h7M37 24h7M10 10l5 5M33 33l5 5M38 10l-5 5M15 33l-5 5"/>', fast: '<path d="M8 12l12 12L8 36M24 12l12 12-12 12"/>', triple: '<path d="M10 40V12M24 40V8M38 40V12"/><path d="M5 17l5-6 5 6M19 13l5-6 5 6M33 17l5-6 5 6"/>', gift: '<rect x="12" y="6" width="24" height="36" rx="4" fill="#d9220f"/><circle cx="24" cy="22" r="6" fill="#ffc861"/><path d="M4 12l3 2M44 12l-3 2M4 34l3-2M44 34l-3-2"/>',
};
const line = (d, b, t) => { const e = el('li'), x = el('div'), p = el('i', 'pic'); p.innerHTML = svg(d); p.setAttribute('aria-hidden', 'true'); x.append(el('b', '', b), el('span', '', t)); e.append(p, x); return e; };

export class Guide {
  constructor(act) {
    this.act = act; this.open = false; this.page = 0; const P = this.pages = [], m = GAME.time, add = (t, ...l) => { const s = el('section', 'gpage'), u = el('ul', 'glist'); s.setAttribute('aria-label', t); u.append(...l.filter(e => e.tagName === 'LI')); s.append(el('h3', '', t), u, ...l.filter(e => e.tagName !== 'LI')); P.push(s); };
    add('誰會贏？', line(PIC.team, '兩隊對戰', `紅隊打藍隊，${m} 秒內全隊炸倒最多人的贏`), line(PIC.ffa, '自由對戰', `每個人都是敵人，${m} 秒內炸倒最多人的贏`), line(PIC.up, `被炸倒，${HUMAN.dead} 秒後復活`, `剛復活 ${HUMAN.safe} 秒炸不到，自己一出手就沒了`));
    add('怎麼操作？', line(PIC.stick, '左手推搖桿', '走路；過河要走中間的橋'), line(PIC.swipe, '滑中間的畫面', '轉視角'), line(PIC.tap, '右手點一下按鈕', '自動瞄最近的敵人'), line(PIC.aim, '右手按住拖曳', '自己瞄準，放開才施放；拖到「取消」就不放'), el('p', 'gkey', '電腦：WASD 走路、滑鼠拖曳轉視角、J 放煙火、K 放箱子（按住再按方向鍵可瞄準）'));
    add('兩個技能', line(ICON.fire, '放煙火', `直直飛 ${ROCKET.range} 公尺，碰到人就爆炸，範圍內的敵人都會倒。${ROCKET.cool} 秒一發`), line(ICON.box, '放箱子', `擋一發煙火，躲後面沒事。${BOX.cool} 秒一次，場上只能有一個；橋上也能放`), line(PIC.fast, `最後 ${GAME.rush} 秒`, `冷卻減半：煙火 ${ROCKET.cool * GAME.rushCool} 秒一發，箱子 ${BOX.cool * GAME.rushCool} 秒一次`));
    add('撿紅包變強', line(PIC.big, '煙火變大顆', '爆炸範圍也變 2 倍'), line(PIC.fast, '兩倍快', '發射和飛行都快 2 倍'), line(PIC.triple, '並排三顆', '一次放三顆'), line(PIC.gift, `隨機一種，${GIFT.time} 秒`, '撿到新的就換掉舊的'));
    this.track = $('gtrack'); this.track.append(...P); this.dots = P.map(() => { const b = el('i'); $('gdots').append(b); return b; });
    const on = (i, f) => $(i).addEventListener('click', () => { act.click(); f(); }); on('gclose', () => this.shut());
    // 點卡片外面也關；剛跳出來的 0.4 秒不算，免得連按「加入」「開始」時一閃就關掉
    $('guide').addEventListener('click', e => { if (e.target === $('guide') && performance.now() - this.at > 400) this.shut(); }); on('gprev', () => this.to(this.page - 1)); on('gnext', () => this.page < P.length - 1 ? this.to(this.page + 1) : this.shut());
    this.track.addEventListener('scroll', () => { const w = this.track.clientWidth; if (w) this.mark(Math.round(this.track.scrollLeft / w)); }, { passive: true }); addEventListener('resize', () => { if (this.open) this.to(this.page, true); });
    addEventListener('keydown', e => { if (!this.open || !$('ask').hidden || !$('migrate').hidden) return; const k = { Escape: () => this.shut(), ArrowRight: () => this.to(this.page + 1), ArrowLeft: () => this.to(this.page - 1) }[e.key]; if (k) { e.preventDefault(); k(); } });
  }
  /** 玩家自己關掉。擋住 0.35 秒，連點兩下的第二下才不會按到底下的按鈕 */
  shut() { if (!this.open) return; this.hide(); const s = $('shield'); s.hidden = false; clearTimeout(this.st); this.st = setTimeout(() => s.hidden = true, 350); }
  mark(i) { i = Math.max(0, Math.min(this.pages.length - 1, i)); this.page = i; $('gnow').textContent = this.pages[i].getAttribute('aria-label'); this.dots.forEach((d, j) => d.classList.toggle('on', i === j)); $('gprev').disabled = i === 0; $('gnext').textContent = i === this.pages.length - 1 ? '知道了' : '下一頁'; this.pages.forEach((p, j) => p.setAttribute('aria-hidden', j !== i)); }
  to(i, now) { i = Math.max(0, Math.min(this.pages.length - 1, i)); this.track.scrollTo({ left: i * this.track.clientWidth, behavior: now ? 'instant' : 'smooth' }); if (now) this.mark(i); }
  /** 開著時後面的畫面不能按，也不會被 Tab 選到 */
  show() { if (this.open) return; this.open = true; this.at = performance.now(); document.body.classList.add('teach'); this.back = document.activeElement; $('guide').hidden = false; $('lobby').inert = $('match').inert = true; this.to(0, true); $('gclose').focus({ preventScroll: true }); }
  hide() { if (!this.open) return; this.open = false; document.body.classList.remove('teach'); $('guide').hidden = true; $('lobby').inert = $('match').inert = false; if (this.back?.isConnected && this.back !== document.body) this.back.focus?.({ preventScroll: true }); this.back = null; }
  /** 開著也看得到現在幾個人、在等誰 */
  status(t) { if ($('gstat').textContent !== t) $('gstat').textContent = t; }
}
