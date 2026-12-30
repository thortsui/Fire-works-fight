// 遊戲中的介面：時間、比分或排名、兩顆技能鈕、瞄準、強化、復活倒數、擊倒訊息、頭頂名字。名字一律用 textContent。
import { AIM_R } from './input.js';
import { GIFT, HUMAN } from './config.js';
/** 紅包強化：短名（持續顯示）、撿到時的提示 */
export const BUFF = { big: ['煙火變大顆', '煙火變大顆！'], fast: ['兩倍快', '發射和飛行兩倍快！'], triple: ['並排三顆', '一次三顆！'] };
const $ = i => document.getElementById(i), el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x !== undefined) e.textContent = x; return e; }; export const svg = d => `<svg viewBox="0 0 48 48" fill="none" stroke="#fff3d6" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
export const ICON = {
  fire: '<path d="M31 5c6 1 9 4 10 10L23 33l-10-10z" fill="#ffc861"/><path d="M15 21l-8 2 7 7M25 31l-2 8-7-7M13 35l-7 7"/><path d="M39 25v5M44 32h-5M35 37l3 3"/>',
  box: '<path d="M7 15l17-8 17 8v19l-17 8-17-8z" fill="#c98434"/><path d="M7 15l17 8 17-8M24 23v19M15 11l17 8"/>',
};
export const SKILL = [['fire', '放煙火'], ['box', '放箱子']];
export const clock = t => { const s = Math.max(0, Math.ceil(t - .001)); return `${s / 60 | 0}:${String(s % 60).padStart(2, '0')}`; };
export class Hud {
  constructor() {
    this.root = $('hud'); this.labels = new Map(); this.box = $('skills'); this.cdT = ['', '']; this.cn = null; this.feed = [];
    this.btn = SKILL.map(([i, n]) => { const b = el('button', 'k-' + i); b.type = 'button'; b.setAttribute('aria-label', n); b.innerHTML = `<div>${svg(ICON[i])}</div><i></i><span></span><b></b>`; b.children[2].textContent = n; this.box.append(b); return b; });
  }
  show(v) { this.root.hidden = !v; if (v) return; $('role').textContent = $('count').textContent = ''; this.cn = this.rk = this.t = null; this.sayT = 0; $('say').classList.remove('on'); this.buff(null); this.fallen(null); this.feed = []; $('feed').replaceChildren(); this.aim(null); }
  setMode(m) { this.mode = m; this.root.dataset.mode = m; $('rank').replaceChildren(); this.rk = null; }
  /** 自己身上的強化和剩餘時間 */
  buff(a) {
    const e = $('buff'), k = a && a.act !== 'dead' && BUFF[a.buff] ? a.buff : ''; if (k !== this.bk) { this.bk = k; e.hidden = !k; if (k) e.firstChild.textContent = BUFF[k][0]; this.bs = null; } if (!k) return;
    const s = Math.ceil(a.buffT) + ' 秒'; if (s !== this.bs) { this.bs = s; e.children[1].textContent = s; e.classList.toggle('end', a.buffT <= 3); } e.lastChild.style.setProperty('--k', Math.max(0, Math.min(1, a.buffT / GIFT.time)).toFixed(3));
  }
  /** 自己被炸倒：3、2、1 後復活 */
  fallen(a) { const l = a ? Math.max(0, HUMAN.dead - a.actT) : 0, n = a ? Math.max(1, Math.ceil(l - .001)) : 0, e = $('rise'); if (n !== this.fl) { this.fl = n; e.hidden = !n; e.firstChild.textContent = n + ' 秒後復活'; this.box.classList.toggle('off', !!n); } if (n) e.lastChild.style.transform = `scaleX(${(l / HUMAN.dead).toFixed(3)})`; }
  tip(title, text) { const e = $('role'); e.textContent = ''; if (title) e.append(el('b', '', title), text); }
  /** sub 是第二行的小字。long＝重要提示：停久一點，2 秒內不被其他提示蓋掉（同一個位置只放一則，不會重疊） */
  say(t, sub = '', long = false) { const now = performance.now(); if (!long && now < this.sayT) return; this.sayT = long ? now + 2000 : 0; const e = $('say'); e.classList.toggle('long', long); e.textContent = t; if (sub) e.append(el('div', '', sub)); e.classList.remove('on'); void e.offsetWidth; e.classList.add('on'); this.sayBox = long ? [e.offsetLeft - e.offsetWidth / 2, e.offsetTop - e.offsetHeight / 2, e.offsetLeft + e.offsetWidth / 2, e.offsetTop + e.offsetHeight / 2] : null; }
  /** 重要提示出現時，會和它疊在一起的字先收起來（小螢幕的強化、擊倒訊息、名牌），2 秒後恢復 */
  under(l, t, r, b) { const B = performance.now() < this.sayT && this.sayBox; return !!B && l < B[2] && r > B[0] && t < B[3] && b > B[1]; }
  clear() { const on = performance.now() < this.sayT; if (!on && !this.hid) return; this.hid = on; for (const e of [$('buff'), ...$('feed').children]) { const r = e.getBoundingClientRect(); e.style.visibility = this.under(r.left, r.top, r.right, r.bottom) ? 'hidden' : ''; } }
  flash() { const e = $('flash'); e.classList.remove('on'); void e.offsetWidth; e.classList.add('on'); }
  count(v) { if (v === this.cn) return false; this.cn = v; const e = $('count'); e.textContent = v; e.classList.remove('pop'); if (v !== '') { void e.offsetWidth; e.classList.add('pop'); } return v !== ''; }
  /** 擊倒訊息：誰炸倒誰。最多 4 行，4 秒後消失 */
  kill(by, who, mine) { const li = el('li', mine ? 'me' : ''), n = (p, c) => { const e = el('b', '', p.name); e.style.color = p.color; return e; }, i = el('i'); i.innerHTML = svg(ICON.fire); li.append(n(by), i, n(who)); $('feed').append(li); this.feed.push({ li, t: performance.now() + 4000 }); if (this.feed.length > 4) this.feed.shift().li.remove(); }
  /** 瞄準中：按鈕外圈的方向盤與取消區 */
  aim(A) { const e = $('aimpad'), c = $('acancel'); e.hidden = c.hidden = !A; if (!A) return; e.style.left = A.cx + 'px'; e.style.top = A.cy + 'px'; const l = Math.hypot(A.dx, A.dy), k = l > AIM_R ? AIM_R / l : 1; e.firstChild.style.transform = `translate(${A.dx * k}px,${A.dy * k}px)`; e.classList.toggle('out', A.out); c.classList.toggle('on', A.out); }
  inCancel(x, y) { const r = $('acancel').getBoundingClientRect(); return r.width > 0 && Math.hypot(x - r.x - r.width / 2, y - r.y - r.height / 2) < r.width / 2 + 10; }
  again(i, c) { const b = this.btn[i]; b.classList.remove('no', 'go'); void b.offsetWidth; b.classList.add(c); }
  deny(i) { this.again(i, 'no'); }
  press(i) { this.again(i, 'go'); }
  /** 每幀更新；只有值變了才碰 DOM */
  update(f, me, nameOf) {
    const t = clock(f.left); if (t !== this.t) { this.t = t; $('timer').firstChild.textContent = t; $('timer').classList.toggle('hot', f.left <= 10 && f.phase === 'play'); }
    const a = f.actors.find(a => a.id === me); this.buff(a); this.fallen(a?.act === 'dead' ? a : null); while (this.feed.length && this.feed[0].t < performance.now()) this.feed.shift().li.remove();
    this.clear();
    if (a) for (let i = 0; i < 2; i++) { const c = a.cd[i], s = c > .05 ? c >= 1 ? '' + Math.ceil(c) : c.toFixed(1) : ''; if (s || this.cdT[i]) this.btn[i].style.setProperty('--k', 1 - Math.min(1, c / a.cdMax[i])); if (s !== this.cdT[i]) { this.cdT[i] = s; this.btn[i].lastChild.textContent = s; this.btn[i].classList.toggle('cool', !!s); } }
    if (f.mode === 'team') { for (const i of [0, 1]) { const e = $('s' + i), v = '' + f.score[i]; if (e.textContent !== v) { e.textContent = v; e.classList.remove('up'); if (v !== '0') { void e.offsetWidth; e.classList.add('up'); } } } return; }
    // 自由對戰：前三名，自己不在前三就再加一行
    const L = [...f.actors].sort((a, b) => b.k - a.k || a.id - b.id).map(o => ({ o, n: 1 + f.actors.filter(q => q.k > o.k).length })), l = L.slice(0, 3); if (a && !l.some(q => q.o.id === me)) l.push(L.find(q => q.o.id === me)); const key = JSON.stringify(l.map(q => [q.o.id, q.n, q.o.k, nameOf(q.o.id)])); if (key === this.rk) return; this.rk = key;
    $('rank').replaceChildren(...l.map(({ o, n }) => { const li = el('li', o.id === me ? 'me' : ''), d = el('i', 'dot'); d.style.background = o.color; li.append(el('em', '', n), d, el('span', '', nameOf(o.id)), el('b', '', o.k)); return li; }));
  }
  /** 頭頂名字：顏色是隊伍色或自己的顏色 */
  names(view, list, me, nameOf) {
    const seen = new Set(); for (const a of list) {
      let e = this.labels.get(a.id); if (!e) { e = { d: document.createElement('div'), nm: null, v: true }; $('labels').append(e.d); this.labels.set(a.id, e); } seen.add(a.id); const nm = nameOf(a.id), c = a.id === me ? 'me' : ''; if (e.nm !== nm) e.d.textContent = e.nm = nm; if (e.c !== c) e.d.className = e.c = c; if (e.col !== a.color) e.d.style.setProperty('--c', e.col = a.color);
      const p = a.act === 'dead' ? null : view.project(a.x, a.y + 1.95, a.z), v = !!p; if (v !== e.v) { e.v = v; e.d.style.display = v ? '' : 'none'; } if (!v) continue; const half = this.hid ? e.d.offsetWidth * .55 : 0, cover = this.hid && this.under(p[0] - half, p[1] - 24, p[0] + half, p[1]); if (cover !== !!e.cover) { e.cover = cover; e.d.style.visibility = cover ? 'hidden' : ''; } const s = Math.max(.7, Math.min(1.05, 12 / ((view.distTo?.(a.x, a.z) ?? 9) + 3))); e.d.style.transform = `translate(${p[0].toFixed(1)}px,${(p[1] - 22).toFixed(1)}px) translateX(-50%) scale(${s.toFixed(2)})`; e.d.style.opacity = a.safe > 0 ? .6 : 1;
    }
    for (const [id, e] of this.labels) if (!seen.has(id)) { e.d.remove(); this.labels.delete(id); }
  }
}
