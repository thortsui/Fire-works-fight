// 頭頂名牌的排版：互不重疊，也不碰固定的介面。自己最優先，其他人近的優先；位置被佔就往上錯開，錯不開就只留顏色點，連點都放不下才不顯示。
// 名字寬度用 canvas 量一次就記住；固定介面只在有變動時（和每秒一次保險）量一次，不會每格都逼瀏覽器重新排版。
const EM = 15, H = 18, DOT = 9, PAD = 3, HOLD = 500, BACK = 500;   // 字級、行高、顏色點、換位置要多空幾像素、換位置前至少停多久、點變回名字前要空多久（毫秒）
const UP = [0, 1, 2, 3], MINE = [0, 1, 2, 3, -1, -2, -3, -4];      // 往上錯開幾行；自己的名牌一定要看得到，所以也可以往下
const $ = i => document.getElementById(i), hit = (a, b, p) => a[0] < b[2] + p && a[2] > b[0] - p && a[1] < b[3] + p && a[3] > b[1] - p;
export class Names {
  constructor(hud) { this.hud = hud; this.root = $('labels'); this.L = new Map(); this.fixed = []; this.dirty = true; this.at = 0; this.pen = document.createElement('canvas').getContext('2d'); addEventListener('resize', () => { this.dirty = true; }); }
  width(t) { if (!this.font) { this.font = getComputedStyle(this.root).fontFamily; this.pen.font = `800 ${EM}px ${this.font}`; } return Math.ceil(this.pen.measureText(t).width + EM * .92) + 2; }
  /** 固定介面佔住的地方。會動的（擊倒訊息滑入、中央提示放大）用排版位置算，不受動畫影響 */
  measure(now) {
    const l = this.fixed = [], add = e => { const r = e.getBoundingClientRect(); if (r.width && r.height) l.push([r.left, r.top, r.right, r.bottom]); }; this.dirty = false; this.at = now;
    // 上方那一疊（比分、排名、強化）的底：直式的擊倒訊息、開局提示接在它下面
    const top = document.querySelector('.top'), tb = top.offsetTop + top.offsetHeight; if (tb !== this.tb) this.hud.root.style.setProperty('--tb', (this.tb = tb) + 'px');
    this.W = innerWidth; this.H = innerHeight;
    for (const e of document.querySelectorAll('#board,#rank li,#buff,#skills button,#tools button,#stick,#role:not(:empty),#rise,#aimpad,#acancel')) add(e);
    const f = $('feed'), q = f.getBoundingClientRect(); if (getComputedStyle(f).visibility !== 'hidden') for (const e of f.children) if (e.offsetWidth) l.push([q.left + e.offsetLeft, q.top + e.offsetTop, q.left + e.offsetLeft + e.offsetWidth, q.top + e.offsetTop + e.offsetHeight]);
    const c = $('count').textContent; if (c) { const s = parseFloat(getComputedStyle($('count')).fontSize), w = s * c.length / 2; l.push([this.W / 2 - w, this.H / 2 - s * .6, this.W / 2 + w, this.H / 2 + s * .6]); }
  }
  update(view, list, me, nameOf) {
    const now = performance.now(), L = this.L, seen = new Set(), I = [], hold = $('stick').style.cssText; if (hold !== this.hold) { this.hold = hold; this.dirty = true; } if (list.length && (this.dirty || now - this.at > 1000)) this.measure(now);
    for (const a of list) {
      let e = L.get(a.id); if (!e) { e = { d: document.createElement('div'), k: 0, t: 0, z: -1e9, on: true }; this.root.append(e.d); L.set(a.id, e); } seen.add(a.id); const nm = nameOf(a.id); if (e.nm !== nm) { e.d.textContent = e.nm = nm; e.w = this.width(nm); } if (e.me !== (a.id === me)) { e.me = a.id === me; e.d.classList.toggle('me', e.me); } if (e.col !== a.color) e.d.style.setProperty('--c', e.col = a.color);
      const p = a.act === 'dead' ? null : view.project(a.x, a.y + 1.95, a.z); if (!p || p[0] < 0 || p[0] > this.W || p[1] < 0 || p[1] > this.H) { this.put(e, false); continue; }
      const far = view.distTo?.(a.x, a.z) ?? 9; e.p = p; e.s = Math.max(.7, Math.min(1.05, 12 / (far + 3))); e.far = e.me ? -99 : far - (e.on && e.k !== null ? 3 : 0); /* 正在顯示的多一點優先，差不多近的兩個人才不會輪流閃 */ e.op = a.safe > 0 ? .6 : 1; I.push(e);
    }
    const said = this.hud.saying(now), used = said ? [...this.fixed, said] : [...this.fixed], free = (b, p) => b[1] >= 0 && b[3] <= this.H && !used.some(o => hit(b, o, p)); I.sort((a, b) => a.far - b.far);
    for (const e of I) {
      const w = e.w * e.s, h = H * e.s, x = Math.max(2, Math.min(this.W - w - 2, e.p[0] - w / 2)), box = k => { const b = e.p[1] - 4 - k * (h + 1) + (k < 0 ? 4 : 0); return [x, b - h, x + w, b]; };
      const best = (e.me ? MINE : UP).find(k => free(box(k), k === e.k ? 0 : PAD)) ?? null;
      if (best === e.k) e.t = now; else if (e.k === null) { if (e.me || now - e.t > BACK) { e.k = best; e.t = now; } } else if (best === null || !free(box(e.k), 0) || now - e.t > HOLD) { e.k = best; e.t = now; }
      let b; if (e.k !== null) b = box(e.k); else { const r = DOT / 2, y = e.p[1] - 6; b = [e.p[0] - r, y - DOT, e.p[0] + r, y]; if (b[0] < 0 || b[2] > this.W || !free(b, 0)) { e.z = now; this.put(e, false); continue; } if (now - e.z < BACK) { this.put(e, false); continue; } }
      used.push(b); const dot = e.k === null; if (dot !== !!e.dot) { e.dot = dot; e.d.classList.toggle('pt', dot); } this.put(e, true); const T = `translate(${b[0].toFixed(1)}px,${b[1].toFixed(1)}px)${dot ? '' : ` scale(${e.s.toFixed(2)})`}`; if (T !== e.T) e.d.style.transform = e.T = T; if (e.o !== e.op) e.d.style.opacity = e.o = e.op;
    }
    for (const [id, e] of L) if (!seen.has(id)) { e.d.remove(); L.delete(id); }
  }
  put(e, on) { if (on !== e.on) { e.on = on; e.d.style.display = on ? '' : 'none'; } }
}
