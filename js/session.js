// 房間：開房、加入、分隊、開始、斷線重連、房主離開後接續。畫面只透過這裡和遊戲溝通，介面見 docs/遊戲規格.md 第 9 節。改自 Sheep year game。
//
// 換房主的做法（細節在各函式）：
// - 每台裝置都有自己的位址（node.addr），名單裡大家都看得到，所以房主不見時可以直接互連，不必等房號釋放。
// - epoch 是「第幾任房主」。交棒就加一；兩個房主碰到時，epoch 大的留下（一樣大就看 id 小的），另一個變成一般玩家。
// - 快照就是完整狀態，每個人手上都有；人選照房主廣播的效能分數排，所以大家算出來一樣。
// - 房號只是別名，新房主在背景接手；權杖由房間密碼 sid 算出，同房的人才能接手。
import { VERSION, GAME, NET, BOT, AUTO, MATCH, SKINS, ROCKET, BOX, HUMAN, colorOf, groundY, coolRate } from './config.js';
import { Sim, DT, pack, unpack, packInput, unpackInput, advance, walk, isFree, rateOf, wrap, spawnYaw } from './sim.js';
import { botThink } from './bot.js';
import { NetError, WHY, Bucket, Timeline, peerTransport, offlineTransport, wait, hex, newCode, okCode, okAddr, parse, b64, unb64, hash } from './net.js';
import { Matching, tidy } from './match.js';
export { WHY, okCode } from './net.js';

const mix = l => { l = [...l]; for (let i = l.length - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0; [l[i], l[j]] = [l[j], l[i]]; } return l; };
const noop = () => { }, clock = () => performance.now(), num = (v, a, b) => typeof v === 'number' && Number.isFinite(v) && v >= a && v <= b, PLAYING = ['countdown', 'play'], okSkin = v => Number.isInteger(v) && v >= 0 && v < SKINS.length;

/* ================= 名字與網址 ================= */
/** 整理名字：去掉控制字元、隱形字元、改變文字方向的字元，頭尾空白；1～8 個字。不合格回傳 null */
export function cleanName(v) {
  if (typeof v !== 'string' || v.length > 200) return null;
  const s = strip(v), l = [...s];
  return l.length >= 1 && l.length <= 8 ? s : null;
}
const strip = v => v.normalize('NFC').replace(/[\p{Cc}\p{Cs}\p{Co}\p{Cn}\p{Zl}\p{Zp}\u00ad\u061c\u180e\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff\u3164\uffa0\u115f\u1160]/gu, '').replace(/\s+/g, ' ').replace(/\p{M}{3,}/gu, '').trim();
/** 名字欄等於沒填（空的，或只有空白和隱形字元）：由房主自動取名 */
export const blankName = v => typeof v !== 'string' || (v.length <= 200 && !strip(v));
const local = k => { try { return globalThis[k] || null; } catch { return null; } };
export const loadName = () => { try { return cleanName(local('localStorage').getItem('cnyfwName')) || ''; } catch { return ''; } };
/** 存自己取的名字；沒填就清掉以前存的，下次名字欄還是空白。自動取的名字不可以存進來 */
export const saveName = v => { const n = cleanName(v); try { if (n) local('localStorage').setItem('cnyfwName', n); else if (blankName(v)) local('localStorage').removeItem('cnyfwName'); } catch { } return n; };
/** 網址裡的房號（掃 QR Code 進來）；沒有就回傳 null */
export const codeFromUrl = (search = location.search) => { const c = new URLSearchParams(search).get('room'); return okCode(c) ? c : null; };
/** 上次選的造型；沒選過是 null */
export const loadSkin = () => { try { const v = local('localStorage').getItem('cnyfwSkin'), n = v === null ? null : +v; return okSkin(n) ? n : null; } catch { return null; } };
export const saveSkin = v => { try { okSkin(v) ? local('localStorage').setItem('cnyfwSkin', v) : local('localStorage').removeItem('cnyfwSkin'); } catch { } };
export const linkFor = code => (typeof location === 'undefined' ? '' : location.origin + location.pathname) + '?room=' + code;

/** o：{ name, transport?, bots?, store?, offline?, skin?, match? }。offline＝電腦模式：完全不連網，沒有房號和 QR Code，用 solo() 開始。
 *  skin＝選好的造型（0～3，null 是自動分配）。match＝自由配對：用 match() 開始，名字一律不送出去；secret 是這次開網頁的隨機碼，slotPrefix 給測試換槽位用 */
export const createSession = (o = {}) => new Session(o);

export class Session {
  constructor({ name, transport, bots = 0, store, version = VERSION, offline = false, skin = null, match = false, secret, slotPrefix } = {}) {
    Object.assign(this, { name: match ? null : cleanName(name), mt: !!match, skin: okSkin(skin) ? skin : null, secret: secret || hex(16), slotPrefix, skip: new Map(), since: 0, offline: !!offline, tr: offline ? offlineTransport() : transport || null, bots0: bots, store: store === undefined ? local('sessionStorage') : store, ver: String(version), ev: {}, asleep: false, perf: { ms: 16.7, n: 0 } });
    this.reset();
  }
  reset() { Object.assign(this, { st: 'idle', me: null, R: null, V: null, node: null, sid: null, epoch: 0, seats: new Map(), waiters: new Set(), fresh: 0, sim: null, prev: null, acc: 0, tl: new Timeline(), snap: null, evq: [], wire: null, heard: 0, hold: null, M: null, ui: null, alias: null, seq: 0, in: { mx: 0, mz: 0, yaw: 0 }, pred: null, hist: [], evs: [], want: new Map(), mems: new Map(), last: Date.now(), t: {}, gen: (this.gen || 0) + 1, dirty: false, phase0: null, round0: 0, probes: [], goAt: 0, due: 0, tending: false, tendN: 0, born: -1, wasDead: false }); }

  /* ---------- 對外 ---------- */
  on(t, f) { (this.ev[t] ||= []).push(f); return this; }
  off(t, f) { this.ev[t] = (this.ev[t] || []).filter(g => g !== f); return this; }
  emit(t, ...a) { for (const f of this.ev[t] || []) try { f(...a); } catch (e) { console.error(e); } }
  get isHost() { return this.st === 'host'; }
  get code() { return this.R && !this.offline && !this.mt ? this.R.code : null; }
  /** 給 QR Code 用的網址 */
  get link() { return this.R && !this.offline && !this.mt ? linkFor(this.R.code) : null; }
  get room() { return this.V; }
  get paused() { return !!this.ui; }
  fail(code) { this.emit('error', { code, msg: WHY[code] || code }); return false; }

  async host() {
    this.begin(); const gen = this.gen;
    try {
      const node = await this.openNode(gen); this.sid = hex(8); let code;
      for (let i = 0; ; i++) { code = newCode(); try { this.alias = await node.claim(NET.prefix + code, this.aliasToken(), () => this.canClaim()); break; } catch (e) { if (e.code !== 'taken' || i > 5) throw e; } }
      if (gen !== this.gen) { node.close(); throw new NetError('left'); }
      this.token = hex(16); this.me = 1; this.epoch = 1;
      this.R = this.newRoom(code);
      this.st = 'host'; this.t.alias = Date.now() + 30000; this.saveSeat(); this.go(); if (this.bots0) this.addBots(this.bots0); this.sync(); return code;
    } catch (e) { this.abort(gen); throw e; }
  }
  newRoom(code, more = {}) { const p = this.player(1, this.name, hash(this.token), this.node.addr); this.wear(p, this.skin); return { rev: 0, sid: this.sid, code, epoch: 1, phase: 'lobby', hostId: 1, players: [p], mode: 'team', round: 0, nextId: 2, gone: [], ban: [], result: null, ...more }; }
  async join(code) {
    if (!okCode(code)) throw new NetError('code'); this.begin(); const gen = this.gen, old = this.readSeat(); this.token = old && old.code === code && /^[0-9a-f]{32}$/.test(old.token) ? old.token : hex(16);
    try {
      await this.openNode(gen); let addr = NET.prefix + code, err = null, refs = 0, none = false; const end = Date.now() + 22000;
      for (let i = 0; i < 4 && Date.now() < end; i++) { // 換房主途中房號可能暫時連不上，所以多試幾次
        const r = await this.attempt(addr, none ? NET.redial : NET.dial, {}); if (gen !== this.gen) throw new NetError('left'); if (r.k === 'ok') { this.go(); return code; }
        if (r.k === 'no') throw new NetError(WHY[r.why] ? r.why : 'unreachable'); if (r.k === 'ref' && r.host && refs++ < 3) { addr = r.host; i--; continue; }
        none ||= r.code === 'nobody'; err = none ? 'nobody' : r.code || 'unreachable'; addr = NET.prefix + code; await wait(1300);   // 媒合服務說沒這個房號，下一次常常不回話，所以少等一點，也記得第一次的答案
        if (gen !== this.gen) throw new NetError('left');
      }
      throw new NetError(err || 'unreachable');
    } catch (e) { this.abort(gen); throw e; }
  }
  /** 自己離開。房主離開時會先通知大家，由剩下的人接續 */
  leave() {
    if (this.st === 'idle') return;
    if (this.st === 'host') { for (const s of this.seats.values()) this.put(s.link, { k: 'bye', why: 'left' }); } else this.put(this.wire, { k: 'bye' });
    this.finish('left');
  }

  /** 換到另一隊（只有兩隊模式的等待室）。兩隊最多差 1 人：人數一樣時和對面的 NPC 對調，沒有 NPC 就先登記，等對面也有人想換再一起換；再按一次取消 */
  swapTeam() { if (!this.R || this.R.phase !== 'lobby' || this.mt) return false; if (this.isHost) { this.swap(this.p(this.me)); this.sync(); } else this.put(this.wire, { k: 'team' }); return true; }
  swap(p) {
    if (!p || this.R.mode !== 'team') return; if (p.want) { p.want = false; return; } const L = this.R.players, to = 1 - p.team, n = L.filter(q => q.team === p.team).length, m = L.length - n; if (n > m) { p.team = to; return; }
    const o = L.find(q => q.team === to && q.want) || L.filter(q => q.team === to && q.bot).pop(); if (o) { o.team = p.team; p.team = to; o.want = false; } else p.want = true;
  }
  /** 房主換模式：'team' 兩隊對戰、'ffa' 自由對戰 */
  setMode(m) { if (!this.isHost || this.mt) return this.fail('host'); if (this.R.phase !== 'lobby' || !GAME.modes.includes(m)) return false; this.R.mode = m; for (const p of this.R.players) p.want = false; this.sync(); return true; }
  /** 選造型：0～3，null＝自動分配。開始後鎖定，要回等待室才能改；選擇會跟著人走（換房主、斷線回來、再玩一局） */
  setSkin(v) { if (!okSkin(v)) v = null; if (this.R && this.R.phase !== 'lobby') return false; this.skin = v; if (this.isHost) { this.wear(this.p(this.me), v); this.sync(); } else if (this.st === 'guest') this.put(this.wire, { k: 'skin', v }); return true; }
  wear(p, v) { p.own = okSkin(v); if (p.own) p.skin = v; }
  /** 電腦模式：開離線房、加 NPC 就開始。team：0 紅隊、1 藍隊、null 隨機 */
  async solo({ mode = 'team', bots = BOT.solo, team = null } = {}) {
    if (!this.offline) throw new Error('solo() 只能用在 offline 的房間'); await this.host(); this.R.mode = GAME.modes.includes(mode) ? mode : 'team'; const p = this.p(this.me); p.team = team === 0 || team === 1 ? team : Math.random() * 2 | 0; this.setBots(Math.max(1, bots)); return this.start();
  }
  /** 房主開始；人不夠會發 error 並回傳 false */
  start() { if (!this.isHost || this.mt) return this.fail('host'); if (this.R.phase !== 'lobby' || this.hold) return false; return this.begin_(); }
  /** 結算後：房主按下立刻開始；其他人是「準備好」，再按一次取消 */
  restart() {
    if (!this.R || this.R.phase !== 'result') return false;
    const p = this.p(this.me); if (this.isHost && this.mt) { p.ready = !p.ready; this.sync(); return true; }
    if (this.isHost) return !this.hold && this.begin_();
    this.put(this.wire, { k: 'ready', v: !(p && p.ready) }); return true;
  }
  toLobby() { if (!this.isHost || this.mt) return this.fail('host'); const R = this.R; if (R.phase === 'lobby') return true; R.phase = 'lobby'; R.result = null; this.sim = null; this.trim(); for (const p of R.players) p.ready = false; this.balance(); this.sync(); return true; }
  kick(id) { if (!this.isHost) return this.fail('host'); const p = this.p(id); if (!p || id === this.me) return false; const s = this.seats.get(id); if (s) { this.put(s.link, { k: 'bye', why: 'kicked' }); this.shut(s); } if (p.h) { this.R.ban.push(p.h); if (this.R.ban.length > 20) this.R.ban.shift(); } this.drop(id, false); return true; }
  /** NPC 玩家：只有房主能加減，總人數含 NPC 最多 GAME.maxPlayers。只能在等待室加 */
  addBots(n = 1) { if (!this.isHost || this.mt) return this.fail('host'); if (this.R.phase !== 'lobby') return false; while (n-- > 0 && this.R.players.length < GAME.maxPlayers) { const p = this.player(this.newId(), null, '', '', true); this.R.players.push(p); } this.sync(); return true; }
  removeBots() { return this.setBots(0); }
  /** 把 NPC 調整成 n 個（超過上限就到上限為止） */
  setBots(n) { if (!this.isHost) return this.fail('host'); if (!Number.isInteger(n) || n < 0) return false; let c = this.R.players.filter(p => p.bot).length; if (n > c) return this.addBots(n - c); while (c-- > n) this.drop(this.spare().id, false); return true; }

  input({ mx = 0, mz = 0, yaw = 0 } = {}) { if (![mx, mz, yaw].every(Number.isFinite)) return; const l = Math.hypot(mx, mz), k = l > 1 ? 1 / l : 1; this.in = { mx: mx * k, mz: mz * k, yaw: wrap(yaw) }; }
  /** 0 放煙火、1 放箱子。yaw 不給：煙火自動瞄最近的敵人，箱子放正前方 */
  skill(i, yaw) {
    const y = Number.isFinite(yaw) ? wrap(yaw) : undefined; if (!(i === 0 || i === 1) || !this.R || this.R.phase !== 'play' || this.ui) return false;
    if (this.isHost) return this.press(this.me, i, y); if (this.st !== 'guest') return false; this.put(this.wire, slim({ k: 's', i, ...(y === undefined ? {} : { y }) })); return true;
  }
  reportPerf({ frameMs } = {}) { if (num(frameMs, .5, 5000)) { this.perf.ms += (frameMs - this.perf.ms) * (this.perf.n++ < 5 ? .5 : .08); } }
  /** 效能分數：每秒幀數為主，核心數和記憶體為輔；頁面在背景就是 0 */
  score() { if (this.hidden) return 0; if (this.fixedScore != null) return this.fixedScore; const n = typeof navigator === 'undefined' ? {} : navigator; return Math.round(Math.min(120, 1000 / this.perf.ms) + Math.min(8, n.hardwareConcurrency || 4) + Math.min(8, n.deviceMemory || 4)); }

  /* ---------- 生命週期 ---------- */
  begin() { if (this.st !== 'idle') throw new NetError('busy'); this.reset(); this.st = 'joining'; }
  async openNode(gen) { const node = await (this.tr || peerTransport()).open(); if (gen !== this.gen) { node.close(); throw new NetError('left'); } this.node = node; node.onlink = l => this.meet(l); return node; }
  abort(gen) { if (gen !== this.gen) return; const n = this.node; clearInterval(this.timer); this.unwatch && this.unwatch(); this.reset(); n && n.close(); }
  go() { this.last = Date.now(); clearInterval(this.timer); this.timer = setInterval(() => this.run(), 16); this.watch(); }
  finish(why) { const n = this.node, a = this.alias; if (this.M) this.M.done = true; clearInterval(this.timer); this.unwatch && this.unwatch(); if (why === 'kicked' && !this.mt) this.saveSeat(null); const ui = this.ui; this.reset(); setTimeout(() => { a && a.close(); n && n.close(); }, 350); if (ui && why !== 'left') this.emit('migrate', { state: 'failed', left: 0, newHostId: null, why }); this.emit('end', { why, msg: WHY[why] || why }); }
  saveSeat(v = { code: this.R && this.R.code, token: this.token }) { if (this.offline || this.mt) return; try { v ? this.store.setItem('cnyfwSeat', JSON.stringify(v)) : this.store.removeItem('cnyfwSeat'); } catch { } }
  readSeat() { try { return JSON.parse(this.store.getItem('cnyfwSeat')); } catch { return null; } }
  aliasToken() { return hash(this.sid + ':alias'); }
  /** 別名斷線後能不能自動登記回去：睡著過的房主不行，可能已經有新房主 */
  canClaim() { return this.st === 'host' && Date.now() - this.last < NET.quiet && !this.asleep; }

  /** 頁面切到背景、關掉、回來 */
  watch() {
    this.unwatch && this.unwatch(); if (typeof document === 'undefined') return;
    const vis = () => document.hidden ? this.hide() : this.show(), bye = () => this.pagehide(), back = () => { if (!document.hidden) this.show(); };
    document.addEventListener('visibilitychange', vis); addEventListener('pagehide', bye); addEventListener('pageshow', back); this.unwatch = () => { document.removeEventListener('visibilitychange', vis); removeEventListener('pagehide', bye); removeEventListener('pageshow', back); this.unwatch = null; };
    this.hidden = document.hidden;
  }
  hide() { this.hidden = true; this.in.mx = this.in.mz = 0; if (this.st === 'guest') this.put(this.wire, { k: 'perf', v: 0 }); const g = this.gen; clearTimeout(this.hideT); this.hideT = setTimeout(() => { if (g === this.gen && this.hidden && this.st === 'host' && this.mates().length) this.stepDown(null, 'hidden'); }, NET.hidden); }
  show() { this.hidden = false; clearTimeout(this.hideT); this.t.perf = this.t.tend = 0; this.run(); }
  pagehide() { if (this.st === 'host') { if (this.mates().length) this.stepDown(null, 'left'); else if (this.alias) this.alias.close(); } else if (this.st === 'guest') this.put(this.wire, { k: 'away' }); }

  /** 主迴圈（每 16 毫秒；frame() 也會呼叫） */
  run() {
    if (this.asleep || this.st === 'idle' || this.st === 'joining') return; const t = Date.now(), gap = t - this.last; this.last = t; if (gap > 2000) this.woke(gap); if (this.st === 'idle') return;
    if (this.st === 'host') this.pump(gap); else if (this.st === 'guest') this.pushInput(t);
    if (t - (this.t.beat || 0) >= NET.tick) { this.t.beat = t; this.beat(t); }
  }
  /** 計時器停了一陣子（鎖屏、切走）。房主停太久就不能再當房主；訪客先聽聽看房主還在不在 */
  woke(gap) {
    const t = Date.now(); this.node.wake(); if (this.st === 'host') { if (gap > NET.quiet - 200 && this.mates().length) return this.stepDown(null, 'hidden'); for (const s of this.seats.values()) s.heard = t; if (this.hold) this.hold.until += gap; }
    else if (this.st === 'guest') this.heard = Math.max(this.heard, t - NET.quiet + 1500);
    if (this.ui) { this.ui.t0 += gap; this.ui.until += gap; } if (this.M) this.M.t0 += gap;
  }
  beat(t) {
    if (this.ui) this.tickUi(t); const ping = t - (this.t.ping || 0) >= NET.ping; if (ping) this.t.ping = t;
    if (t - (this.t.perf || 0) > 3000) { this.t.perf = t; const v = this.score(); if (this.st === 'host') { const p = this.p(this.me); if (Math.abs(p.score - v) >= 3) { p.score = v; this.sync(); } } else if (this.st === 'guest') this.put(this.wire, { k: 'perf', v }); }
    if (this.evq.length && this.st !== 'host') this.flushEvents();
    if (this.st === 'host') {
      for (const s of [...this.seats.values()]) if (t - s.heard > NET.quiet) this.lose(s, true); else if (ping) this.put(s.link, { k: 'p', t });
      if (this.hold) { if (t >= this.hold.until) this.resume(); } else for (const p of [...this.R.players]) if (!p.on && !p.bot && t - p.lostAt > (this.idle_() ? MATCH.lost : NET.grace)) this.drop(p.id, true);
      if (this.mt) { this.tickMatch(t); if (this.st !== 'host') return; }
      else if (this.R.phase === 'result' && !this.hold) { const l = this.R.players.filter(p => p.on && !p.bot && p.id !== this.me); if (l.length && l.every(p => p.ready)) { for (const p of l) p.ready = false; if (!this.begin_()) this.sync(); } }
      while (this.probes.length && this.probes[0].at <= t) { const q = this.probes.shift(); this.suspect(q.addr); }
      if (!this.offline && !this.mt && !this.aliasBusy && t >= (this.t.alias || 0)) this.keepAlias();
    } else if (this.st === 'guest') {
      if (ping) this.put(this.wire, { k: 'p', t }); if (t - this.heard < 1000) this.answer();
      if (t - this.heard > NET.quiet) this.migrate({ why: 'lost' });
    } else if (this.st === 'migrate' && this.idle_() && t - this.M.t0 > 12000 && !this.hidden) this.rematch();   // 還在等人而已，接不上就重新找
    else if (this.st === 'migrate' && t - this.M.t0 > NET.giveUp && !this.hidden) this.finish('timeout');
  }

  /* ---------- 房間資料 ---------- */
  p(id) { return this.R && this.R.players.find(p => p.id === id); }
  /** auto＝沒填名字的真人；ci＝自由對戰的顏色編號；want＝想換隊 */
  player(id, name, h, a, bot = false) { return { id, name: name || this.number(bot ? AUTO.npc : AUTO.human), auto: !name && !bot, on: true, ready: false, want: false, team: this.lesser(), ci: this.freeColor(), skin: this.freeSkin(), own: false, score: 60, h, a, bot, wait: false, lostAt: 0 }; }
  /** 人比較少的那一隊；一樣多就看誰的分數落後，再一樣就隨機 */
  lesser() { const L = this.R ? this.R.players : [], d = L.filter(p => p.team === 0).length - L.filter(p => p.team === 1).length, s = this.sim && this.R.phase !== 'lobby' ? this.sim.s.score : [0, 0]; return d > 0 ? 1 : d < 0 ? 0 : s[0] > s[1] ? 1 : s[1] > s[0] ? 0 : Math.random() * 2 | 0; }
  freeColor() { const L = this.R ? this.R.players : []; let i = 0; while (L.some(p => p.ci === i)) i++; return i; }
  /** 兩隊最多差 1 人：先搬 NPC，沒有 NPC 才搬最後加入的人 */
  balance() { const L = this.R.players; for (; ;) { const a = L.filter(p => p.team === 0), b = L.filter(p => p.team === 1); if (Math.abs(a.length - b.length) < 2) return; const m = a.length > b.length ? a : b, p = m.filter(p => p.bot).pop() || m.at(-1); p.team = 1 - p.team; p.want = false; } }
  /** 其他真人（不含電腦） */
  mates() { return this.R ? this.R.players.filter(p => p.id !== this.me && !p.bot && (p.on || p.wait)) : []; }
  newId() { const R = this.R; for (; ;) { const i = R.nextId; R.nextId = i % 250 + 1; if (!this.p(i) && !R.gone.some(g => g.id === i)) return i; } }
  taken(v) { return !!this.R && this.R.players.some(p => p.name === v); }
  unique(n) { if (!this.taken(n)) return n; let i = 2; while (this.taken(n + i)) i++; return n + i; }
  /** 沒人用的最小號碼：玩家1、電腦1… */
  number(k) { let i = 1; while (this.taken(k + i)) i++; return k + i; }
  /** 要讓位時請哪個 NPC 走：先挑人多的那一隊，再挑最後加入的 */
  spare() { const L = this.R.players, n = t => L.filter(p => p.team === t).length, big = n(0) >= n(1) ? 0 : 1; return L.filter(p => p.bot).reverse().sort((a, b) => (b.team === big) - (a.team === big))[0]; }
  /** 總人數超過上限就請 NPC 讓位 */
  trim(max = GAME.maxPlayers) { let b; while (this.R.players.length > max && (b = this.spare())) this.drop(b.id, false); }
  freeSkin() { const c = SKINS.map((_, i) => (this.R ? this.R.players : []).filter(p => p.skin === i).length), m = Math.min(...c), l = c.map((n, i) => n === m ? i : -1).filter(i => i >= 0); return l[Math.random() * l.length | 0]; }
  /** 房主改了資料之後呼叫：整理、廣播、通知畫面 */
  sync(first) {
    const R = this.R; if (!R || !this.isHost) return; R.rev++; R.hostId = this.me; R.epoch = this.epoch; if (R.phase === 'lobby') this.balance();
    const m = { k: 'room', r: R }; if (first) m.snap = b64(pack(this.sim.s)); for (const s of this.seats.values()) this.put(s.link, m); this.changed();
  }
  changed() {
    const R = this.R; this.V = { rev: R.rev, code: R.code, phase: R.phase, hostId: R.hostId, round: R.round, match: this.mt, count: R.count ?? null, mode: R.mode, players: R.players.map(({ id, name, on, ready, want, team, ci, skin, own, score, bot }) => ({ id, name, on, ready, want: !!want, team, ci, skin, own: !!own, score, bot })), result: R.result };
    const ph = R.phase, old = this.phase0; this.phase0 = ph; const again = R.round !== this.round0; this.round0 = R.round; this.emit('change', this.V); if (ph !== old || (again && ph !== 'lobby')) this.emit('phase', ph, old);
  }
  /** 名單移除。keep＝記住他，回來時用同一個 id 和名字 */
  drop(id, keep) { const R = this.R, p = this.p(id); if (!p) return; const s = this.seats.get(id); if (s) this.shut(s); R.players = R.players.filter(q => q !== p); if (keep && p.h) { const a = this.sim?.actor(id); R.gone = R.gone.filter(g => g.h !== p.h); R.gone.push({ id, h: p.h, name: p.name, auto: p.auto, skin: p.skin, own: p.own, team: p.team, round: R.round, k: a?.k || 0, d: a?.d || 0 }); if (R.gone.length > GAME.maxPlayers) R.gone.shift(); } this.want.delete(id); this.mems.delete(id); if (this.sim) this.sim.remove(id); this.sync(); }

  /** 開局：兩隊平均分好、沒選造型的隨機分配 */
  begin_() {
    this.trim(); this.balance(); const R = this.R, on = R.players.filter(p => p.on), n = on.length; if (n < GAME.minPlayers) return this.fail('few'); if (R.mode === 'team' && new Set(on.map(p => p.team)).size < 2) on[n - 1].team = 1 - on[n - 1].team;
    R.round++; R.result = null; R.phase = 'countdown'; const skins = []; while (skins.length < n) skins.push(...mix(SKINS.map((_, i) => i))); for (const p of R.players) { p.ready = p.want = false; if (!p.own) p.skin = skins.pop() ?? p.skin; } if (this.mt) { R.count = null; this.due = 0; this.unlist(); }
    this.sim = Sim.create(mix(on), { mode: R.mode, seed: Math.random() * 4294967296, round: R.round }); this.prev = null; this.acc = 0; this.want.clear(); this.mems.clear(); this.evs = []; this.t.snap = 0; this.t.endAt = 0; this.facing(this.sim.actor(this.me)); this.sync(true); return true;
  }
  /** 自己剛出生：面向跟著出生方向，不沿用之前的輸入 */
  facing(a) { if (a) this.in = { mx: 0, mz: 0, yaw: spawnYaw(a) }; }
  /** 局中加入或回來的人直接上場 */
  enter(p, g) { if (!this.sim || !PLAYING.includes(this.R.phase) || this.sim.actor(p.id)) return; const back = g && g.round === this.R.round; this.sim.add({ id: p.id, team: p.team, ci: p.ci, k: back ? g.k : 0, d: back ? g.d : 0 }); }

  /* ---------- 房主：模擬 ---------- */
  /** 早按一點點（0.2 秒內，或還在準備動畫）也算 */
  press(id, i, yaw) { if (this.sim && this.sim.skill(id, i, yaw)) return true; const a = this.sim && this.sim.actor(id); if (a && a.act !== 'dead' && a.cd[i] <= .2) this.want.set(id, { i, yaw, n: a.act === 'windup' ? 17 : 6 }); return false; }
  pump(gap) {
    const S = this.sim, R = this.R; if (!S || this.hold || (this.offline && this.hidden)) return; this.acc += Math.min(gap / 1000, .25); let n = 0, k = 0;
    while (this.acc >= DT) {
      this.acc -= DT; n++; this.prev = new Map(S.s.actors.map(a => [a.id, { x: a.x, z: a.z, yaw: a.yaw }]));
      if (this.p(this.me)) S.input(this.me, this.in.mx, this.in.mz, this.in.yaw);
      for (const p of R.players) if (p.bot) { let m = this.mems.get(p.id); if (!m) this.mems.set(p.id, m = {}); botThink(S, p.id, m); }
      for (const [id, w] of this.want) if (S.skill(id, w.i, w.yaw) || --w.n <= 0) this.want.delete(id);
      S.step(); for (; k < S.events.length; k++) { const e = S.events[k]; if (e.t === 'hit') this.want.delete(e.id); else if (e.t === 'spawn' && e.id === this.me) this.facing(S.actor(e.id)); }   // 被炸倒就忘掉排隊中的按鍵，復活後不會自己補放
    }
    const l = S.take(); if (l.length) { this.tell({ k: 'ev', l: l.map(slim) }); for (const e of l) this.show_(e); }
    if (R.phase === 'countdown' && S.s.phase !== 'countdown') { R.phase = 'play'; this.sync(); }
    if (R.phase === 'play' && S.s.phase === 'end') { this.sendSnap(); R.phase = 'result'; R.result = { mode: S.s.mode, winner: S.s.winner, score: [...S.s.score], stats: S.stats().map(q => ({ ...q, name: this.p(q.id)?.name || '', bot: !!this.p(q.id)?.bot })) }; for (const p of R.players) p.ready = false; this.t.endAt = Date.now(); this.sync(); }
    const t = Date.now(), every = R.phase === 'result' && t - this.t.endAt > 3000 ? 1000 : NET.snap; if (n && t - (this.t.snap || 0) >= every - 8) { this.t.snap = t; this.sendSnap(); }
  }
  /** 一件事發生了：通知聽的人，也放進下一次 frame() 的 events */
  show_(e) { this.evs.push(e); if (this.evs.length > 200) this.evs.shift(); this.emit('event', e); }
  sendSnap() { if (!this.seats.size) return; const b = pack(this.sim.s); for (const s of this.seats.values()) if (s.link.buffered() < 16384) this.raw(s.link, b, true); }
  tell(o) { for (const s of this.seats.values()) this.put(s.link, o); }
  put(l, o) { if (l) this.raw(l, JSON.stringify(o)); }
  raw(l, d, fast) { try { l.send(d, fast); } catch { } }

  /* ---------- 有人連過來 ---------- */
  meet(l) {
    if (this.fresh >= NET.pending || this.st === 'idle' || this.asleep) return l.close(); this.fresh++; let off = () => { off = noop; clearTimeout(t); this.fresh--; }; const t = setTimeout(() => { off(); l.close(); }, NET.hello);
    l.onclose = () => off(); l.onmessage = d => {
      off(); l.onmessage = noop; if (this.asleep) return; const m = parse(d, 1024), later = () => setTimeout(() => l.close(), 1500); if (!m) return l.close();
      if (m.k === 'mq' && this.mt) { this.put(l, this.info()); return later(); }
      if (m.k === 'who') { this.put(l, m.sid === this.sid ? { k: 'iam', ...this.iam() } : { k: 'iam', no: true }); return later(); }
      if (m.k === 'yield') { later(); if (m.sid === this.sid && this.st === 'host' && okAddr(m.host) && this.worse(m)) this.stepDown(m.host, 'moved'); return; }
      if (m.k !== 'hi' || typeof m.t !== 'string' || !/^[0-9a-f]{32}$/.test(m.t) || !okAddr(m.a)) return l.close();
      if (m.p !== NET.proto || m.v !== this.ver) { this.put(l, { k: 'no', why: 'version' }); return later(); }
      if (this.st === 'host') return this.admit(l, m); if (m.sid !== this.sid || (this.hidden && this.st === 'migrate')) { this.put(l, { k: 'no', why: 'nobody' }); return later(); }
      // 我不是房主：知道房主是誰就轉介；我自己也在懷疑房主不見了，就先請對方等
      if (this.st === 'guest' && Date.now() - this.heard < 1500) { this.put(l, { k: 'ref', ...this.iam() }); return later(); }
      const w = { l, m }; if (this.waiters.size >= GAME.maxPlayers) return l.close(); this.waiters.add(w); l.onclose = () => this.waiters.delete(w); this.put(l, { k: 'wait' });
      const M = this.M; if (this.st === 'migrate' && M && !M.done && m.lost && M.dialing && this.p(M.dialing)?.h === hash(m.t)) { const r = Number.isInteger(m.rev) ? m.rev : 0; if (r > this.R.rev || (r === this.R.rev && this.me < M.dialing)) this.lead(M); } // 兩個人都以為對方是新房主：名單較新的說了算
    };
  }
  iam() { const live = this.st === 'host' || (this.st === 'guest' && Date.now() - this.heard < 1500), h = this.R && live ? this.p(this.R.hostId) : null; return { id: this.me, e: this.epoch, isHost: this.st === 'host', alive: live, host: this.st === 'host' ? this.node.addr : h ? h.a : null }; }
  /** 我這個房主應該讓給對方嗎 */
  worse(o) { return Number.isInteger(o.e) && (o.e > this.epoch || (o.e === this.epoch && o.id < this.me)); }
  /** 回覆正在等我決定的人 */
  answer() { for (const w of [...this.waiters]) { this.waiters.delete(w); w.l.onclose = null; if (this.st === 'host') this.admit(w.l, w.m); else { this.put(w.l, { k: 'ref', ...this.iam() }); setTimeout(() => w.l.close(), 1500); } } }

  /** 房主：讓一個人入座（新人、斷線回來、換房主後過來） */
  admit(l, m) {
    const R = this.R, h = hash(m.t), no = why => { this.put(l, { k: 'no', why }); setTimeout(() => l.close(), 1500); }; if (R.ban.includes(h)) return no('kicked'); if ((m.sid && m.sid !== this.sid) || !!m.mt !== this.mt) return no('nobody');
    if (m.lost && m.sid === this.sid && Number.isInteger(m.e) && m.e >= this.epoch && m.e < this.epoch + 50 && m.old !== this.me) this.epoch = m.e + 1;
    let p = R.players.find(q => q.h === h), g = null;
    if (!p) {
      if (this.mt && R.phase !== 'lobby' && !R.gone.some(q => q.h === h)) return no('mbusy'); if (this.mt && R.players.length >= MATCH.need) return no('mfull');
      if (R.players.filter(q => !q.bot).length >= GAME.maxPlayers) return no('full'); this.trim(GAME.maxPlayers - 1);   // 滿了就請一個 NPC 讓位
      g = R.gone.find(q => q.h === h); R.gone = R.gone.filter(q => q !== g); const n = this.mt ? null : cleanName(m.name); p = this.player(g ? g.id : this.newId(), n && this.unique(n), h, m.a); if (g && g.auto && p.auto && !this.taken(g.name)) p.name = g.name; if (g) { p.skin = g.skin; p.own = !!g.own; if (g.round === R.round && R.phase !== 'lobby') p.team = g.team; } if (okSkin(m.sk) && (!g || R.phase === 'lobby')) this.wear(p, m.sk); R.players.push(p);
    }
    this.enter(p, g); const o = this.seats.get(p.id); if (o) this.shut(o); const G = NET.guest, s = { id: p.id, link: l, heard: Date.now(), msgs: new Bucket(G.rate, G.burst), casts: new Bucket(G.castRate, G.castBurst), strikes: 0, flood: 0, seq: -1 };
    p.on = true; p.wait = p.left = false; p.a = m.a; if (num(m.sc, 0, 200)) p.score = Math.round(m.sc); R.rev++; R.epoch = this.epoch; R.hostId = this.me;
    l.onmessage = d => { if (s.link === l && !this.asleep) this.take(s, d); }; l.onclose = () => { if (this.seats.get(s.id) === s) this.lose(s, true); };
    this.put(l, { k: 'ok', id: p.id, sid: this.sid, e: this.epoch, r: R, hold: this.hold ? Math.max(1, this.hold.until - Date.now()) : 0, snap: this.sim && R.phase !== 'lobby' ? b64(pack(this.sim.s)) : null }); this.seats.set(p.id, s); this.sync();
  }
  /** 房主：訪客的一則訊息。格式不對記一次警告，太多或狂送就請出去 */
  take(s, d) {
    const G = NET.guest, p = this.p(s.id), bin = typeof d !== 'string'; s.heard = Date.now(); if (!p) return; if (!(bin ? s.casts : s.msgs).take()) { if (++s.flood > G.flood) this.kick(s.id); return; } const bad = () => { if (++s.strikes > G.strikes) this.kick(s.id); };
    if (bin) { const v = d instanceof ArrayBuffer && d.byteLength <= G.cast ? unpackInput(d) : null; if (!v) return bad(); const df = v.seq - s.seq & 65535; if (s.seq >= 0 && (df === 0 || df > 32767)) return; s.seq = v.seq; if (this.sim && !this.hold) this.sim.input(s.id, v.mx, v.mz, v.yaw, v.seq); return; }
    const m = parse(d, G.msg); if (!m) return bad();
    if (m.k === 'p') { num(m.t, 0, 1e15) ? this.put(s.link, { k: 'q', t: m.t }) : bad(); } else if (m.k === 'q') { if (!num(m.t, 0, 1e15)) bad(); }
    else if (m.k === 's') { if ((m.i !== 0 && m.i !== 1) || (m.y !== undefined && !num(m.y, -3.2, 3.2))) return bad(); if (!this.hold && this.R.phase === 'play') this.press(s.id, m.i, m.y); }
    else if (m.k === 'team') { if (this.R.phase === 'lobby' && !this.mt) { this.swap(p); this.sync(); } }
    else if (m.k === 'ready') { if (typeof m.v !== 'boolean') return bad(); if (this.R.phase !== 'result') return; p.ready = m.v; this.sync(); }
    else if (m.k === 'skin') { if (m.v !== null && !okSkin(m.v)) return bad(); if (this.R.phase === 'lobby') { this.wear(p, m.v); this.sync(); } }
    else if (m.k === 'perf') { if (!num(m.v, 0, 200)) return bad(); const v = Math.round(m.v); if (Math.abs(v - p.score) >= 3 || (!v && p.score)) { p.score = v; this.sync(); } }
    else if (m.k === 'bye') this.drop(s.id, false); else if (m.k === 'away') this.lose(s, false); else bad();
  }
  shut(s) { const l = s.link; if (this.seats.get(s.id) === s) this.seats.delete(s.id); if (l) { l.onmessage = l.onclose = noop; setTimeout(() => l.close(), 300); } }
  /** 訪客斷線：角色停在原地，保留 10 秒。也可能是我自己和大家斷了，所以問問看他是不是已經有別的房主 */
  lose(s, ask) { this.shut(s); const p = this.p(s.id), t = Date.now(); if (!p || !p.on) return; p.on = false; p.lostAt = t; if (this.sim) this.sim.halt(p.id); this.want.delete(p.id); if (ask && p.a) for (const d of [1500, 5000, 11000, 20000]) this.probes.push({ at: t + d, addr: p.a }); this.probes.sort((a, b) => a.at - b.at); this.sync(); }
  async who(addr, ms) { let l; try { l = await this.node.connect(addr, ms); } catch { return null; } try { return await new Promise(r => { const t = setTimeout(() => r(null), ms); l.onclose = () => { clearTimeout(t); r(null); }; l.onmessage = d => { clearTimeout(t); const m = parse(d, 1024); r(m && m.k === 'iam' && !m.no && Number.isInteger(m.e) && (m.host === null || okAddr(m.host)) ? m : null); }; this.put(l, { k: 'who', sid: this.sid }); }); } finally { l.onclose = l.onmessage = null; l.close(); } }
  async suspect(addr) { const g = this.gen, m = await this.who(addr, 3000); if (g === this.gen && this.st === 'host' && m && m.host && m.e > this.epoch) this.stepDown(m.host, 'moved'); }

  /** 房號別名：確認它真的指向我；不是就接手，碰到另一個同房的房主就比大小 */
  async keepAlias() {
    this.aliasBusy = true; const g = this.gen, id = NET.prefix + this.R.code, ok = () => g === this.gen && this.st === 'host' && !this.asleep; let next = 3000;
    try {
      const m = await this.who(id, 3000); if (!ok()) return;
      if (m && m.host === this.node.addr) { next = Date.now() - (this.t.led || 0) < 180000 ? 10000 : 45000; return; }
      if (m && m.isHost && this.worse(m)) return this.stepDown(m.host, 'moved');
      if (m && m.isHost) { try { const l = await this.node.connect(id, 3000); this.put(l, { k: 'yield', sid: this.sid, e: this.epoch, id: this.me, host: this.node.addr }); setTimeout(() => l.close(), 1500); } catch { } await wait(1200); if (!ok()) return; }
      const old = this.alias; this.alias = null; old && old.close(); if (old) await wait(400); if (!ok()) return; const a = await this.node.claim(id, this.aliasToken(), () => this.canClaim()); if (!ok()) return a.close(); this.alias = a; next = 10000;
    } catch (e) { next = e.code === 'taken' ? 8000 : 3000; } finally { this.aliasBusy = false; this.t.alias = Date.now() + next; }
  }

  /* ---------- 訪客 ---------- */
  /** 連到一個位址並報到。成功就入座；回傳 {k:'ok'|'ref'|'no'|'fail'|'stop'} */
  async attempt(addr, ms, { M = null, lost = false } = {}) {
    const g = this.gen, dead = () => g !== this.gen || (M && (M.done || this.M !== M)); let l; try { l = await this.node.connect(addr, ms); } catch (e) { return { k: dead() ? 'stop' : 'fail', code: e.code }; } if (dead()) { l.close(); return { k: 'stop' }; }
    const m = await new Promise(r => { let t = setTimeout(() => r(null), Math.min(ms, NET.hello)); l.onclose = () => { clearTimeout(t); r(null); }; l.onmessage = d => { const m = parse(d, 65536); if (!m) return; clearTimeout(t); if (m.k === 'wait') { t = setTimeout(() => r(null), 8000); return; } l.onmessage = d => (l.early ||= []).push(d); r(m); }; this.put(l, { k: 'hi', p: NET.proto, v: this.ver, t: this.token, a: this.node.addr, name: this.mt ? undefined : this.name, mt: this.mt || undefined, sk: this.skin ?? undefined, sid: this.sid || undefined, e: this.epoch, rev: this.R ? this.R.rev : 0, lost, old: M ? M.old : 0, sc: this.score() }); });
    const quit = r => { l.onclose = l.onmessage = null; l.close(); return r; }; if (dead()) return quit({ k: 'stop' }); if (!m) return quit({ k: 'fail', code: 'unreachable' });
    if (m.k === 'ref') return quit({ k: 'ref', host: okAddr(m.host) ? m.host : null, e: m.e, alive: !!m.alive }); if (m.k === 'no') return quit({ k: 'no', why: String(m.why) });
    if (m.k !== 'ok' || !Number.isInteger(m.id) || !Number.isInteger(m.e) || !okRoom(m.r, this.mt) || (this.sid && m.sid !== this.sid) || m.e < this.epoch) return quit({ k: 'fail', code: 'nobody' });
    tidy(m.r, this.mt); this.seated(l, m); return { k: 'ok' };
  }
  seated(l, m) {
    const M = this.M, same = this.R && this.R.hostId === m.r.hostId; if (M) M.done = true; const o = this.wire; if (o && o !== l) { o.onmessage = o.onclose = null; o.close(); }
    this.wire = l; this.sid = m.sid; this.epoch = m.e; this.me = m.id; this.R = m.r; this.st = 'guest'; this.M = null; this.heard = Date.now(); this.sim = null; this.tl = new Timeline(); this.snap = null; this.pred = null; this.evq = []; if (m.snap) this.gotSnap(unb64(m.snap)); this.saveSeat(); this.answer();
    const early = l.early || []; l.onmessage = d => { if (this.wire === l && !this.asleep) this.hear(d); }; l.onclose = () => { if (this.wire === l) { this.wire = null; this.relink(); } };
    if (m.hold > 0) { this.openUi('left'); this.ui.until = Date.now() + Math.min(m.hold, NET.giveUp); this.ui.newHost = m.r.hostId; } else if (this.ui) { if (!same) this.ui.newHost = m.r.hostId; this.closeUi(); }
    this.changed(); for (const d of early) this.hear(d);
  }
  /** 線斷了但還沒到 4 秒：先試著接回同一個房主 */
  async relink() { const g = this.gen; await wait(250); while (g === this.gen && this.st === 'guest' && !this.wire && !this.asleep) { const a = this.p(this.R.hostId)?.a, r = a ? await this.attempt(a, 2500, {}) : { k: 'fail' }; if (r.k === 'ok') return; if (r.k === 'no' && r.why === 'kicked') return g === this.gen && this.finish('kicked'); if (r.k === 'no' && this.idle_() && g === this.gen) return this.rematch(); if (r.k === 'fail' && r.code === 'nobody' && this.st === 'guest' && !this.wire && g === this.gen) return this.migrate({ why: 'lost' }); await wait(400); } }
  gotSnap(b) { const s = b && unpack(b); if (!s || s.round !== (this.R.round & 255)) return; const t = clock(); this.tl.push(s, t); if (!this.snap || s.t > this.snap.t) { this.snap = s; this.snapAt = t; this.reckon(s); } }
  hear(d) {
    this.heard = Date.now(); if (typeof d !== 'string') { if (d instanceof ArrayBuffer) this.gotSnap(d); return; } const m = parse(d, 65536); if (!m) return;
    if (m.k === 'p') this.put(this.wire, { k: 'q', t: m.t }); else if (m.k === 'q') this.rtt = Math.max(0, Date.now() - m.t);
    else if (m.k === 'room') { if (!okRoom(m.r, this.mt) || m.r.rev < this.R.rev) return; tidy(m.r, this.mt); const fresh = m.r.round !== this.R.round; this.R = m.r; this.epoch = m.r.epoch; if (fresh) { this.flushEvents(true); this.tl = new Timeline(); this.snap = null; this.pred = null; this.hist = []; if (m.snap) this.gotSnap(unb64(m.snap)); } this.changed(); }
    else if (m.k === 'ev') { if (Array.isArray(m.l)) for (const e of m.l.slice(0, 200)) if (e && typeof e.t === 'string') { e.got = clock(); this.evq.push(e); } }
    else if (m.k === 'go') { this.tl = new Timeline(); if (this.snap) this.tl.push(this.snap, clock()); if (this.ui) this.closeUi(); }
    else if (m.k === 'move') { if (this.idle_() && Number.isInteger(m.slot) && m.slot >= 0 && m.slot < MATCH.slots) this.rematch(m.slot); }
    else if (m.k === 'bye') { if (m.why === 'kicked' || (m.why === 'idle' && this.mt)) return this.finish(m.why); this.migrate({ sure: true, why: m.why === 'left' ? 'left' : m.why === 'hidden' ? 'hidden' : 'moved', follow: okAddr(m.host) ? m.host : null }); }
  }
  /** 事件跟著畫面的時間播，爆炸才不會比鞭炮先到 */
  flushEvents(all) { const c = clock(), T = this.tl.l.length ? this.tl.play : -1e15; while (this.evq.length) { const e = this.evq[0]; if (!all && e.at > T && c - e.got < 450) break; this.evq.shift(); delete e.got; this.show_(e); } }
  pushInput(t) { if (this.ui || !PLAYING.includes(this.R.phase) || t - (this.t.input || 0) < NET.input) return; const a = this.snap && this.snap.actors.find(a => a.id === this.me); if (!a) return; this.t.input = t; this.seq = this.seq + 1 & 65535; if (this.pred) { this.hist.push({ n: this.seq, x: this.pred.x, z: this.pred.z }); if (this.hist.length > 60) this.hist.shift(); } if (this.wire && this.wire.buffered() < 8192) this.raw(this.wire, packInput(this.seq, this.in.mx, this.in.mz, this.in.yaw), true); }
  /** 房主確認了第 ack 筆輸入時我在哪裡，和當時的預測比，差多少就慢慢修正 */
  reckon(s) { const a = s.actors.find(a => a.id === this.me); if (!a || !this.pred) return; if (!isFree(a.act)) { this.hist = []; return; } const i = this.hist.findIndex(h => h.n === a.ack); if (i < 0) return; const h = this.hist[i], ex = a.x - h.x, ez = a.z - h.z, k = Math.hypot(ex, ez) > 1.5 ? .7 : .2; this.hist.splice(0, i); this.pred.x += ex * k; this.pred.z += ez * k; for (const q of this.hist) { q.x += ex * k; q.z += ez * k; } }

  /* ---------- 換房主 ---------- */
  holdMs() { return this.idle_() ? MATCH.hold : NET.hold; }
  openUi(why) { const t = Date.now(); this.ui ||= { t0: t, until: t + this.holdMs(), why, newHost: null, chosen: false, shown: null }; this.tickUi(t); }
  tickUi(t) { const u = this.ui, left = Math.max(0, Math.ceil((u.until - t) / 1000)); if (!u.chosen && u.newHost && t >= u.t0 + (this.idle_() ? MATCH.choose : NET.choose)) { u.chosen = true; u.shown = null; } const key = left + (t > u.until + 500 ? 'late' : ''); if (u.shown === key) return; u.shown = key; this.emit('migrate', { state: u.chosen ? 'chosen' : 'waiting', left, newHostId: u.chosen ? u.newHost : null, why: u.why, late: t > u.until + 500 }); }
  closeUi() { const u = this.ui; this.ui = null; if (u.newHost && !u.chosen) this.emit('migrate', { state: 'chosen', left: 0, newHostId: u.newHost, why: u.why, late: false }); this.emit('migrate', { state: 'resumed', left: 0, newHostId: this.R.hostId, why: u.why, late: false }); }

  /** 房主不見了。sure＝他自己說要離開；不確定時會先試著連回去，並問問別人 */
  migrate({ sure = false, why = 'lost', follow = null, stepped = false } = {}) {
    const l = this.wire; this.wire = null; if (l) { l.onmessage = l.onclose = null; l.close(); } this.ui = null; // 新房主又離開時重新倒數
    const R = this.R, old = R.hostId; this.st = 'migrate'; const M = this.M = { sure, why, follow, stepped, old, e0: this.epoch, t0: Date.now(), done: false, dialing: 0 }; this.openUi(why); if (!sure && !stepped) this.backToOld(M); this.search(M).catch(e => console.error(e));
  }
  async backToOld(M) { const a = this.p(M.old)?.a; while (a && !M.done && this.M === M) { const r = await this.attempt(a, 2500, { M }); if (r.k === 'ok' || r.k === 'stop') return; if (r.k === 'no' && r.why === 'kicked') return this.finish('kicked'); await wait(600); } }
  async search(M) {
    const R = this.R, live = () => !M.done && this.M === M, try_ = async (a, id = 0) => { M.dialing = id; const r = await this.attempt(a, NET.candDial, { M, lost: true }); M.dialing = 0; if (r.k === 'no' && r.why === 'kicked' && live()) { this.finish('kicked'); return true; } if (r.k === 'ref' && r.host === this.node.addr && live() && !this.hidden && !M.stepped) { this.lead(M); return true; } return r.k === 'ok' || r.k === 'stop' ? true : r; };
    // 照效能排；我自己如果是退下來的房主就排最後
    const cands = R.players.filter(p => !p.bot && p.id !== M.old && p.id !== this.me && (p.on || p.wait) && p.a), self = this.p(this.me); if (!M.stepped && self) cands.push(self); cands.sort((a, b) => b.score - a.score || a.id - b.id); if (M.stepped) cands.push({ id: this.me });
    if (M.follow && await try_(M.follow) === true) return;
    for (let pass = 0; live(); pass++) {
      for (let i = 0; i < cands.length && live(); i++) {
        const c = cands[i]; if (c.id !== this.me) { let r = await try_(c.a, c.id); if (r === true) return; if (r.k === 'ref' && r.host && r.host !== c.a && r.e > M.e0) r = await try_(r.host); if (r === true) return; continue; }
        const v = await this.mayLead(M, i === 0 && pass === 0); if (!live()) return; if (v === true) return this.lead(M); if (v && await try_(v) === true) return;
      }
      const al = this.aliasId(); if (live() && al && await try_(al) === true) return; await wait(700);
    }
  }
  /** 我可以當房主嗎：true、false，或另一個房主的位址。避免只有我自己斷線時，變成兩個房主 */
  async mayLead(M, top) {
    if (this.hidden) return false; if (M.sure && !M.stepped && M.why !== 'moved' && top) return true;
    const min = M.stepped ? 12000 : M.sure ? 0 : 2500, l = this.R.players.filter(p => p.id !== this.me && !p.bot && p.a).map(p => p.a), live = () => !M.done && this.M === M; let left = l.length, host = null, alive = false, net = null;
    const lost = () => [...this.waiters].some(w => w.m.lost); if (!lost() && !await this.node.ping()) return false; if (!live()) return false; // 自己的網路不通，不能說是房主不見了
    for (const a of l) this.who(a, 3000).then(m => { left--; if (!m) return; if (m.host && m.e > this.epoch) host = m.host; else if (m.alive && m.e === this.epoch && !M.sure) alive = true; });
    for (; ;) { if (!live()) return false; if (host) return host; if (alive) return false; const t = Date.now() - M.t0; if (t >= min) { if (lost()) return true; if (!left && net === null) { net = 0; this.node.ping().then(v => { net = v; }); } if (net) return true; if (net === false) return false; } await wait(40); }
  }
  /** 接手當房主：拿最後一份快照接著跑，等到第 10 秒再繼續 */
  lead(M) {
    if (M.done || this.M !== M) return; M.done = true; this.M = null; const R = this.R, t = Date.now(); this.st = 'host'; this.epoch++; this.seats = new Map(); this.probes = []; this.t.led = t; this.t.alias = t; this.acc = 0; this.prev = null; this.want.clear(); this.mems.clear();
    this.hold = { until: Math.max(this.ui.t0 + this.holdMs(), t + 1000) }; this.ui.until = this.hold.until; this.ui.newHost = this.me; this.sim = this.snap && R.phase !== 'lobby' ? Sim.load(this.snap) : this.sim && R.phase !== 'lobby' ? this.sim : null; if (this.sim) for (const a of this.sim.s.actors) { a.mx = a.mz = 0; a.ack = 0; }
    for (const p of R.players) if (p.id === this.me) { p.on = true; p.wait = false; p.a = this.node.addr; } else if (!p.bot && p.on) { p.on = false; p.lostAt = t; p.wait = p.id !== M.old; p.left = p.id === M.old && M.why === 'left'; }
    if (!this.sim && PLAYING.includes(R.phase)) { R.phase = 'lobby'; } if (!PLAYING.includes(R.phase)) this.trim(); if (this.mt) { R.slot = R.count = null; this.goAt = 0; this.due = R.phase === 'result' ? t + 22000 : 0; this.t.tend = t + 700; } this.t.endAt = t; this.evq = []; this.tickUi(t); this.answer(); this.sync();
  }
  /** 第 10 秒：繼續。還沒連上的人從現在開始算 10 秒；說要離開的原房主直接移除 */
  resume() { const t = Date.now(); this.hold = null; for (const p of [...this.R.players]) if (!p.on && !p.bot) { p.wait = false; p.lostAt = t; if (p.left) this.drop(p.id, true); } this.tell({ k: 'go' }); this.closeUi(); this.sync(); }
  /** 不再當房主：切到背景太久、關頁，或發現已經有新房主。之後變成一般玩家回到房間 */
  stepDown(follow, why) {
    if (this.st !== 'host') return; for (const s of [...this.seats.values()]) { this.put(s.link, { k: 'bye', why, host: follow || undefined }); this.shut(s); } if (this.alias) this.alias.close(); this.alias = null; this.hold = null; this.probes = [];
    if (this.sim) { const s = this.sim.s; this.snap = s; this.snapAt = clock(); this.tl = new Timeline(); this.tl.push(s, this.snapAt); } this.pred = null; this.hist = []; this.migrate({ stepped: true, why, follow });
  }

  /* ---------- 畫面 ---------- */
  /** 每個畫面幀呼叫一次。回傳插值後的狀態（格式見 docs/遊戲規格.md 第 9 節）；events 每件只給一次。
   *  另外多給：pre 開始倒數、score 兩隊比分、winner、actors[].cd／cdMax（放煙火、放箱子的冷卻）、d（被炸倒幾次） */
  frame(now = clock()) {
    this.run(); const R = this.R, out = { mode: R ? R.mode : 'team', phase: R ? R.phase : null, pre: 0, left: GAME.time, score: [0, 0], winner: null, actors: [], rockets: [], boxes: [], gifts: [], events: [] }, dt = Math.min(.1, Math.max(0, (now - (this.fr ?? now)) / 1000)); this.fr = now; if (!R || R.phase === 'lobby') { this.evs = []; return out; }
    let s, late = 0, w; const pos = new Map();
    if (this.isHost) { if (!this.sim) return out; s = w = this.sim.s; const k = this.hold ? 1 : Math.min(1, this.acc / DT); late = this.hold ? 0 : this.acc - DT; if (this.prev) for (const a of s.actors) { const p = this.prev.get(a.id); if (p) pos.set(a.id, mixPos(p, a, k)); } }
    else {
      const T = this.tl.at(clock()); if (!T) return out; const { a, b, k } = T; s = b && k >= 1 ? b : a; w = this.snap || s; if (!this.ui) this.flushEvents();
      if (b) for (const q of b.actors) { const p = a.actors.find(p => p.id === q.id); if (p) pos.set(q.id, mixPos(p, q, k)); } late = this.ui ? 0 : Math.max(0, Math.min(.12, (T.t - s.t) / 1000));
    }
    if (s.phase !== 'play') late = s.phase === 'countdown' ? late : 0; const go = s.phase === 'play' ? late : 0, less = v => Math.max(0, v - Math.max(0, go));
    out.pre = Math.max(0, s.pre - (s.phase === 'countdown' ? late : 0)); out.left = Math.max(0, Math.min(GAME.time, s.left - go)); out.score = [...s.score]; out.winner = s.winner; out.events = this.evs; this.evs = [];
    for (const a of s.actors) { const p = pos.get(a.id) || a, P = this.p(a.id); out.actors.push({ id: a.id, x: p.x, y: groundY(p.x, p.z), z: p.z, yaw: p.yaw, vx: a.vx, vz: a.vz, act: a.act, actT: Math.max(0, a.actT + go * rateOf(a)), buff: a.buff || null, buffT: less(a.buffT), safe: less(a.safe), team: a.team, color: colorOf(a), skin: P ? P.skin : 0, k: a.k, d: a.d, cd: a.cd.map(less), cdMax: cdMax(s.left) }); }
    const o = out.actors.find(a => a.id === this.me), me = w.actors.find(a => a.id === this.me); if (o && me) { if (!this.isHost) { this.predict(o, me, w.boxes, dt); o.cdMax = cdMax(w.left); } else if ((me.act === 'idle' || me.act === 'run') && !this.hold && s.phase !== 'end') o.yaw = this.in.yaw; }
    for (const q of s.rockets) { const f = go > 0 ? advance(q, go) : q; out.rockets.push({ id: q.id, owner: q.owner, x: f.x, y: q.y, z: f.z, yaw: q.yaw, big: q.big, fast: q.fast, color: colorOf(q) }); }
    for (const b of w.boxes) out.boxes.push({ id: b.id, owner: b.owner, x: b.x, z: b.z, yaw: b.yaw, hx: b.hx, hz: b.hz, color: colorOf(b) });
    for (const g of s.gifts) out.gifts.push({ id: g.id, x: g.x, z: g.z, t: Math.max(0, g.t + go) }); return out;
  }
  /** 訪客的自己：走路先在本機走，其他跟著房主最新的狀態；復活換位置時直接跳過去 */
  predict(o, a, boxes, dt) {
    const age = this.ui ? 0 : Math.min(.15, (clock() - this.snapAt) / 1000), P = this.pred ||= { x: a.x, z: a.z }, live = this.R.phase === 'play' && !this.ui && isFree(a.act); if (a.act !== 'dead' && (this.wasDead || this.born !== this.R.round)) { this.born = this.R.round; this.facing(a); } if (a.act === 'dead' || this.wasDead || Math.hypot(a.x - P.x, a.z - P.z) > 4) { P.x = a.x; P.z = a.z; this.hist = []; } this.wasDead = a.act === 'dead';
    o.act = a.act; o.actT = a.actT + age * rateOf(a); o.yaw = a.yaw; o.vx = o.vz = 0;
    if (live) { walk(P, this.in.mx, this.in.mz, dt, boxes); o.vx = this.in.mx * HUMAN.speed; o.vz = this.in.mz * HUMAN.speed; if (a.act === 'idle' || a.act === 'run') { o.yaw = this.in.yaw; const m = Math.hypot(this.in.mx, this.in.mz) > .02 ? 'run' : 'idle'; if (m !== a.act) o.actT = 0; o.act = m; } }
    o.x = P.x; o.z = P.z; o.y = groundY(P.x, P.z); o.k = a.k; o.d = a.d; o.safe = Math.max(0, a.safe - age); o.buff = a.buff || null; o.buffT = Math.max(0, a.buffT - age); o.cd = a.cd.map(c => Math.max(0, c - age));
  }
}
Object.assign(Session.prototype, Matching);
/** 冷卻總秒數；要用同一份狀態的剩餘時間算，冷卻圈在減半的瞬間才不會跳 */
const cdMax = left => [ROCKET.cool, BOX.cool].map(c => c * coolRate(left));
/** 兩點之間插值；差太遠是復活換位置，直接用新的 */
const mixPos = (p, q, k) => Math.hypot(p.x - q.x, p.z - q.z) > 3 ? q : { x: p.x + (q.x - p.x) * k, z: p.z + (q.z - p.z) * k, yaw: wrap(p.yaw + wrap(q.yaw - p.yaw) * Math.min(1, k)) };
const slim = e => { const o = {}; for (const k in e) o[k] = typeof e[k] === 'number' ? Math.round(e[k] * 1000) / 1000 : e[k]; return o; };
/** 房主送來的房間資料，基本形狀要對 */
const okRoom = (r, mt) => !!r && typeof r === 'object' && Number.isInteger(r.rev) && Number.isInteger(r.epoch) && Number.isInteger(r.hostId) && Number.isInteger(r.round) && (mt ? r.match === true && r.players?.length <= MATCH.need : !r.match && okCode(r.code)) && ['lobby', 'countdown', 'play', 'result'].includes(r.phase) && GAME.modes.includes(r.mode) && Array.isArray(r.gone) && Array.isArray(r.ban) && Array.isArray(r.players) && r.players.length <= GAME.maxPlayers * 2 && r.players.filter(p => p && !p.bot).length <= GAME.maxPlayers && r.players.every(p => p && Number.isInteger(p.id) && typeof p.name === 'string' && p.name.length <= 40 && typeof p.auto === 'boolean' && (p.team === 0 || p.team === 1) && num(p.ci, 0, 255) && okSkin(p.skin) && num(p.score, 0, 200) && typeof p.h === 'string' && (p.a === '' || okAddr(p.a)));
