// 遊戲規則：純邏輯，不碰 DOM、three.js、時間與網路。只在房主執行；訪客只用 walk() 預測自己。
// state 是單純的物件，dump() 可以轉 JSON，pack()/unpack() 是網路用的精簡格式；兩種都能接續（換房主）。
import { ARENA, GAME, HUMAN, ROCKET, BOX, GIFT, BUFFS, giftEvery, giftMax, coolRate, colorOf, groundY } from './config.js';

export const DT = 1 / GAME.tick;
export const ACTS = ['idle', 'run', 'windup', 'fire', 'place', 'dead'];
const PHASES = ['countdown', 'play', 'end'], TAU = Math.PI * 2, LOADS = ['', ...BUFFS];
const clamp = (v, a, b) => v < a ? a : v > b ? b : v, hyp = Math.hypot, { sin, cos, abs, min, max } = Math;
export const wrap = a => { a = (a + Math.PI) % TAU; return (a < 0 ? a + TAU : a) - Math.PI; };
/** 可以走路的動作：除了被炸倒都可以 */
export const isFree = act => act !== 'dead';
/** 可以出手的動作（準備動畫中不行） */
export const canAct = act => act !== 'dead' && act !== 'windup';
/** 兩個人是不是敵人 */
export const foes = (a, b) => a.id !== b.id && (a.team < 0 || a.team !== b.team);
/** 動作的播放速度：拿到「兩倍快」時準備動畫快一倍（actT 一律走到 ROCKET.windup） */
export const rateOf = a => a.act === 'windup' && a.load === 'fast' ? GIFT.fast : 1;

/* ================= 形狀 ================= */
/** 河分成橋左、橋右兩塊，當成擋人的方塊；煙火可以飛過 */
const WATER = [-1, 1].map(s => { const w = (ARENA.hx + 4 - ARENA.bridge) / 2; return { x: s * (ARENA.bridge + w), z: 0, hx: w, hz: ARENA.river }; });
/** 世界座標 → 方塊自己的座標（yaw 是方塊的轉角，沒有就是 0） */
const local = (b, x, z) => { const dx = x - b.x, dz = z - b.z; if (!b.yaw) return [dx, dz]; const c = cos(b.yaw), s = sin(b.yaw); return [dx * c - dz * s, dx * s + dz * c]; };
const world = (b, u, v) => { if (!b.yaw) return [b.x + u, b.z + v]; const c = cos(b.yaw), s = sin(b.yaw); return [b.x + u * c + v * s, b.z - u * s + v * c]; };
/** 圓和方塊離多近（重疊是負的） */
const gap = (b, x, z, r) => { const [u, v] = local(b, x, z), cx = clamp(u, -b.hx, b.hx), cz = clamp(v, -b.hz, b.hz), d = hyp(u - cx, v - cz); return d > 0 ? d - r : -r - min(b.hx - abs(u), b.hz - abs(v)); };
/** 線段碰到方塊（四邊加寬 pad）的比例 0～1；沒碰到是 null；起點就在裡面是 0 */
function ray(b, x0, z0, x1, z1, pad = 0) {
  const [u0, v0] = local(b, x0, z0), [u1, v1] = local(b, x1, z1), hx = b.hx + pad, hz = b.hz + pad; let a = 0, e = 1;
  for (const [p, q, h] of [[u0, u1, hx], [v0, v1, hz]]) { const d = q - p; if (abs(d) < 1e-9) { if (abs(p) >= h) return null; continue; } let m = (-h - p) / d, n = (h - p) / d; if (m > n) [m, n] = [n, m]; a = max(a, m); e = min(e, n); if (a >= e) return null; }
  return a;
}
/** 線段碰到圓的比例 */
function rayCircle(x, z, r, x0, z0, x1, z1) { const dx = x1 - x0, dz = z1 - z0, fx = x0 - x, fz = z0 - z, c = fx * fx + fz * fz - r * r; if (c <= 0) return 0; const a = dx * dx + dz * dz, b = fx * dx + fz * dz; if (a < 1e-12 || b >= 0) return null; const q = b * b - a * c; if (q < 0) return null; const t = (-b - Math.sqrt(q)) / a; return t <= 1 ? t : null; }
/** 兩個方塊有沒有重疊（分離軸） */
function overlap(a, b) {
  const pts = o => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => world(o, u * o.hx, v * o.hz)), P = pts(a), Q = pts(b);
  for (const o of [a, b]) { const y = o.yaw || 0; for (const [ax, az] of [[cos(y), -sin(y)], [sin(y), cos(y)]]) { const p = P.map(([x, z]) => x * ax + z * az), q = Q.map(([x, z]) => x * ax + z * az); if (max(...p) <= min(...q) + 1e-6 || max(...q) <= min(...p) + 1e-6) return false; } }
  return true;
}
const corners = b => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => world(b, u * b.hx, v * b.hz));

/* ================= 移動與碰撞 ================= */
const solids = boxes => [...ARENA.blocks, ...WATER, ...boxes];
/** 站在這裡會不會卡到東西 */
export const isClear = (x, z, r, boxes = []) => abs(x) <= ARENA.hx && abs(z) <= ARENA.hz && solids(boxes).every(b => gap(b, x, z, r) >= -1e-6);
/** 把圓推出方塊、河與場外；夾在兩樣東西中間時多推幾次 */
function pushOut(p, r, boxes) {
  for (let k = 0; k < 4; k++) {
    let hit = false; for (const b of solids(boxes)) {
      const [u, v] = local(b, p.x, p.z), cx = clamp(u, -b.hx, b.hx), cz = clamp(v, -b.hz, b.hz), ex = u - cx, ez = v - cz, d = hyp(ex, ez); if (d >= r - 1e-9) continue; hit = true; let nu = u, nv = v;
      if (d > 1e-6) { nu = cx + ex / d * r; nv = cz + ez / d * r; } else if (b.hx - abs(u) < b.hz - abs(v)) nu = (u < 0 ? -1 : 1) * (b.hx + r); else nv = (v < 0 ? -1 : 1) * (b.hz + r);
      [p.x, p.z] = world(b, nu, nv);
    }
    const x = clamp(p.x, -ARENA.hx, ARENA.hx), z = clamp(p.z, -ARENA.hz, ARENA.hz); if (x !== p.x || z !== p.z) { p.x = x; p.z = z; hit = true; } if (!hit) return;
  }
}
/** 走路一步；房主和訪客的預測用同一份。縫隙太小、兩邊都推不出來時就停在原地，不會擠過去 */
export function walk(p, mx, mz, dt, boxes) { const l = hyp(mx, mz), v = HUMAN.speed * dt * (l > 1 ? 1 / l : 1), n = max(1, Math.ceil(l * v / .2)); for (let i = 0; i < n; i++) { const ox = p.x, oz = p.z; p.x += mx * v / n; p.z += mz * v / n; pushOut(p, HUMAN.r, boxes); if (!isClear(p.x, p.z, HUMAN.r - .02, boxes) && isClear(ox, oz, HUMAN.r - .02, boxes)) { p.x = ox; p.z = oz; return; } } }
/** 真的卡在東西裡面（推不出來）：移到最近的空位 */
export function unstick(p, boxes) {
  if (isClear(p.x, p.z, HUMAN.r - .03, boxes)) return false;
  for (let r = .2; r < 9; r += .2) for (let i = 0, n = Math.ceil(r * 12); i < n; i++) { const a = i / n * TAU, x = p.x + sin(a) * r, z = p.z + cos(a) * r; if (isClear(x, z, HUMAN.r + .01, boxes)) { p.x = x; p.z = z; return true; } }
  return false;
}

/* ================= 給畫面、NPC、介面共用的判斷 ================= */
/** 最近的敵人；range 以外不算 */
export function nearestFoe(actors, me, range = ROCKET.range) { let b = null, m = range; for (const o of actors) if (o.act !== 'dead' && foes(me, o)) { const d = hyp(o.x - me.x, o.z - me.z); if (d <= m) { m = d; b = o; } } return b; }
/** a 往 yaw 方向放箱子會放在哪裡；ok＝能不能放。自己的舊箱子會消失，所以不算擋到 */
export function boxSpot(st, a, yaw) {
  const b = { x: a.x + sin(yaw) * BOX.dist, z: a.z + cos(yaw) * BOX.dist, yaw: wrap(yaw), hx: BOX.hx, hz: BOX.hz };
  const ok = corners(b).every(([x, z]) => abs(x) <= ARENA.hx + HUMAN.r && abs(z) <= ARENA.hz + HUMAN.r) && ![...ARENA.blocks, ...WATER, ...st.boxes.filter(o => o.owner !== a.id)].some(o => overlap(b, o)) && !st.actors.some(o => o.act !== 'dead' && gap(b, o.x, o.z, HUMAN.r) < 0);
  return { ...b, ok };
}
/** 兩點之間有沒有箱子擋著 */
export const blocked = (x0, z0, x1, z1, boxes) => [...ARENA.blocks, ...boxes].some(b => ray(b, x0, z0, x1, z1) !== null);
export const rocketSpeed = q => ROCKET.speed * (q.fast ? GIFT.fast : 1);
/** 把煙火往前推 dt 秒（畫面外插用，不判定） */
export const advance = (q, dt) => { const d = clamp(rocketSpeed(q) * dt, 0, max(0, ROCKET.range - q.gone)); return { ...q, x: q.x + sin(q.yaw) * d, z: q.z + cos(q.yaw) * d, gone: q.gone + d }; };

/* ================= 模擬 ================= */
/** 出生時面向：兩隊朝對岸，FFA 朝場地中間 */
export const spawnYaw = a => a.team < 0 ? Math.atan2(-a.x, -a.z) : a.team === 0 ? 0 : -Math.PI;
export class Sim {
  /** players：[{id, team:0|1|-1, ci}]；mode：'team'｜'ffa' */
  static create(players, { mode = 'team', seed = 1, round = 0 } = {}) {
    const st = { round: round & 255, t: 0, phase: 'countdown', pre: GAME.countdown, left: GAME.time, mode, seed: seed >>> 0, next: 1, winner: null, score: [0, 0], giftT: giftEvery(players.length), actors: [], rockets: [], boxes: [], wrecks: [], gifts: [] }, S = new Sim(st);
    for (const p of players) S.add(p, true); return S;
  }
  constructor(st) { this.s = st; this.events = []; }
  dump() { return JSON.parse(JSON.stringify(this.s)); }
  static load(st) { return new Sim(JSON.parse(JSON.stringify(st))); }
  actor(id) { return this.s.actors.find(a => a.id === id); }
  rnd() { let t = this.s.seed = this.s.seed + 0x6D2B79F5 >>> 0; t = Math.imul(t ^ t >>> 15, t | 1); t ^= t + Math.imul(t ^ t >>> 7, t | 61); return ((t ^ t >>> 14) >>> 0) / 4294967296; }
  emit(t, o) { this.events.push({ t, at: this.s.t, ...o }); }
  /** 取走累積的事件 */
  take() { const e = this.events; this.events = []; return e; }
  id() { const s = this.s, n = s.next; s.next = n % 60000 + 1; return n; }

  /** 加一個人；局中加入的人有復活無敵。k、d 是斷線太久又回來時接著算的成績 */
  add({ id, team, ci = 0, k = 0, d = 0 }, start = false) {
    const s = this.s; if (this.actor(id)) return; const a = { id, team: s.mode === 'ffa' ? -1 : team, ci, x: 0, z: 0, yaw: 0, vx: 0, vz: 0, mx: 0, mz: 0, act: 'idle', actT: 0, cd: [0, 0], buff: '', buffT: 0, safe: start ? 0 : HUMAN.safe, ayaw: 0, tgt: 0, load: '', k, d, g: 0, ack: 0 };
    this.place(a, start); s.actors.push(a); if (!start) this.emit('spawn', { id });
  }
  /** 找復活的位置：兩隊在自己那一邊；FFA 完全隨機。開局時和別人隔開一點 */
  place(a, start) {
    const s = this.s, side = a.team === 0 ? -1 : 1; let x = 0, z = 0;
    for (let i = 0; i < 200; i++) {
      x = (this.rnd() * 2 - 1) * (ARENA.hx - .5); z = a.team < 0 ? (this.rnd() * 2 - 1) * (ARENA.hz - .5) : side * (start ? 11 + this.rnd() * 8 : 7 + this.rnd() * 12);
      if (abs(z) < ARENA.river + .6 || !isClear(x, z, HUMAN.r + .15, s.boxes)) continue; if (start && i < 120 && s.actors.some(o => hyp(o.x - x, o.z - z) < 2.2)) continue; break;
    }
    a.x = x; a.z = z; if (!isClear(x, z, HUMAN.r, s.boxes)) unstick(a, s.boxes); a.yaw = spawnYaw(a); a.vx = a.vz = 0;
  }

  input(id, mx, mz, yaw, ack) {
    const a = this.actor(id); if (!a || ![mx, mz, yaw].every(Number.isFinite)) return;
    const l = hyp(mx, mz), k = l > 1 ? 1 / l : 1; a.mx = mx * k; a.mz = mz * k; if (ack != null) a.ack = ack; if ((a.act === 'idle' || a.act === 'run') && this.s.phase !== 'end') a.yaw = wrap(yaw);
  }
  /** 斷線的人原地不動 */
  halt(id) { const a = this.actor(id); if (a) a.mx = a.mz = 0; }
  /** 使用技能：0 放煙火、1 放箱子。yaw 不給：煙火自動瞄最近的敵人（射程內沒有就朝面向），箱子放正前方。不能用就回傳 false。冷卻從按下開始算，最後 30 秒減半；
   *  0.75 秒不是整數步，差半步以內就先放、差額加到下一次，平均才會剛好 0.75 秒一發 */
  skill(id, i, yaw) {
    const s = this.s, a = this.actor(id); if (!a || s.phase !== 'play' || !canAct(a.act) || (i !== 0 && i !== 1) || a.cd[i] > DT / 2 + .001) return false; const given = Number.isFinite(yaw); let y = given ? wrap(yaw) : a.yaw;
    if (i === 1) {
      const b = boxSpot(s, a, y); if (!b.ok) return false; s.boxes = s.boxes.filter(o => o.owner !== id); s.boxes.push({ id: this.id(), owner: id, team: a.team, ci: a.ci, x: b.x, z: b.z, yaw: b.yaw, hx: BOX.hx, hz: BOX.hz });
      a.cd[1] += BOX.cool * coolRate(s.left); a.act = 'place'; this.emit('boxput', { x: b.x, z: b.z, by: id });
    } else { a.tgt = 0; if (!given) { const f = nearestFoe(s.actors, a); if (f) { a.tgt = f.id; y = Math.atan2(f.x - a.x, f.z - a.z); } } a.cd[0] += ROCKET.cool * coolRate(s.left); a.load = a.buff; a.act = 'windup'; }
    a.yaw = a.ayaw = wrap(y); a.actT = 0; a.safe = 0; return true;
  }

  /** 玩家離開：他的箱子一起消失；有一方全走光就分出勝負 */
  remove(id) { const s = this.s; s.actors = s.actors.filter(a => a.id !== id); s.boxes = s.boxes.filter(b => b.owner !== id); if (s.phase !== 'end') this.judge(); }
  judge() { const s = this.s, L = s.actors; if (s.mode === 'ffa') { if (L.length < 2) this.finish(L.length ? L[0].id : -1); return; } const n = [0, 1].map(t => L.filter(a => a.team === t).length); if (!n[0] || !n[1]) this.finish(n[0] ? 0 : n[1] ? 1 : -1); }
  /** 時間到誰贏：隊伍 0／1，或 FFA 的玩家 id；平手是 -1 */
  leader() { const s = this.s; if (s.mode === 'team') return s.score[0] === s.score[1] ? -1 : s.score[0] > s.score[1] ? 0 : 1; const l = [...s.actors].sort((a, b) => b.k - a.k); return !l.length || (l[1] && l[1].k === l[0].k) ? -1 : l[0].id; }
  finish(winner = this.leader()) { const s = this.s; if (s.phase === 'end') return; s.phase = 'end'; s.winner = winner; s.rockets = []; s.wrecks = []; for (const a of s.actors) { a.mx = a.mz = a.vx = a.vz = a.actT = a.safe = a.buffT = 0; a.buff = ''; a.act = 'idle'; } this.emit('end', { winner }); }
  stats() { return this.s.actors.map(a => ({ id: a.id, team: a.team, ci: a.ci, k: a.k, d: a.d, g: a.g })); }

  /** 走一步，固定 DT 秒 */
  step() {
    const s = this.s, dt = DT; s.t += 1000 / GAME.tick; if (s.phase === 'end') return;
    if (s.phase === 'countdown') { s.pre -= dt; if (s.pre <= 1e-6) { s.pre = 0; s.phase = 'play'; } return; }
    for (const a of s.actors) this.act(a, dt); this.fly(dt); this.gifts(dt);
    const k = coolRate(s.left); s.left = max(0, s.left - dt); if (coolRate(s.left) < k) for (const a of s.actors) a.cd = a.cd.map(c => c * GAME.rushCool);   // 進入最後 30 秒：正在跑的冷卻也砍半
    if (s.left <= 1e-6) { s.left = 0; this.finish(this.leader()); }
  }
  act(a, dt) {
    const s = this.s, go = n => { a.act = n; a.actT = 0; }; a.cd[0] = max(0, a.cd[0] - dt); a.cd[1] = max(0, a.cd[1] - dt); if (a.buff && (a.buffT -= dt) <= 1e-6) { a.buff = ''; a.buffT = 0; }
    a.actT += dt * rateOf(a); const T = a.actT + 1e-6; if (a.act === 'dead') { if (T >= HUMAN.dead) { this.place(a); go('idle'); a.safe = HUMAN.safe; this.emit('spawn', { id: a.id }); } return; }
    a.safe = max(0, a.safe - dt); const ox = a.x, oz = a.z, m = hyp(a.mx, a.mz); if (m > .02) walk(a, a.mx, a.mz, dt, s.boxes); unstick(a, s.boxes);
    if (a.act === 'windup') { const f = a.tgt && this.actor(a.tgt); if (f && f.act !== 'dead') a.ayaw = Math.atan2(f.x - a.x, f.z - a.z); a.yaw = a.ayaw; if (T >= ROCKET.windup) { this.launch(a); go('fire'); } }
    else if (a.act === 'fire') { if (T >= ROCKET.fire) go('idle'); } else if (a.act === 'place') { if (T >= BOX.act) go('idle'); } else if ((m > .02) !== (a.act === 'run')) go(m > .02 ? 'run' : 'idle');
    a.vx = (a.x - ox) / dt; a.vz = (a.z - oz) / dt;
  }
  /** 放出去：一顆，或並排三顆（同一發）。從身體中心出發，貼著箱子放也不會穿過去；側邊的先往旁邊移，被擋住就停在擋住的地方 */
  launch(a) {
    const s = this.s, v = this.id(), y = a.ayaw, y0 = groundY(a.x, a.z) + ROCKET.y; this.emit('fire', { x: a.x, z: a.z, id: a.id, yaw: y });
    for (const o of a.load === 'triple' ? [0, -GIFT.gap, GIFT.gap] : [0]) {
      const lx = clamp(a.x + cos(y) * o, -ARENA.hx, ARENA.hx), lz = clamp(a.z - sin(y) * o, -ARENA.hz, ARENA.hz); let t = 1; if (o) for (const b of [...ARENA.blocks, ...s.boxes]) { const h = ray(b, a.x, a.z, lx, lz, ROCKET.wall + .02); if (h !== null) t = min(t, h * .98); }
      const q = { id: this.id(), v, owner: a.id, team: a.team, ci: a.ci, big: a.load === 'big', fast: a.load === 'fast', x: a.x + (lx - a.x) * t, z: a.z + (lz - a.z) * t, y: y0, yaw: wrap(y), gone: 0 }; if (!this.move(q, ROCKET.start)) s.rockets.push(q);
    }
  }
  fly(dt) { const s = this.s; s.rockets = s.rockets.filter(q => !this.move(q, rocketSpeed(q) * dt)); if (s.wrecks.length) s.wrecks = s.wrecks.filter(w => s.rockets.some(q => q.v === w.v)); }
  /** 煙火往前 d 公尺，途中最先碰到的東西讓它爆炸；整段連續檢查，再快也不會穿過人或箱子。炸了回傳 true */
  move(q, d) {
    const s = this.s, end = q.gone + d >= ROCKET.range - 1e-6; d = min(d, ROCKET.range - q.gone); const x1 = q.x + sin(q.yaw) * d, z1 = q.z + cos(q.yaw) * d; let t = 2, box = null; const near = (h, b = null) => { if (h !== null && h < t) { t = h; box = b; } };
    for (const b of ARENA.blocks) near(ray(b, q.x, q.z, x1, z1, ROCKET.wall)); for (const b of s.boxes) near(ray(b, q.x, q.z, x1, z1, ROCKET.wall), b); for (const b of s.wrecks) if (b.v === q.v) near(ray(b, q.x, q.z, x1, z1, ROCKET.wall));
    for (const a of s.actors) if (a.id !== q.owner && a.act !== 'dead') near(rayCircle(a.x, a.z, HUMAN.r + ROCKET.r * (q.big ? GIFT.big : 1), q.x, q.z, x1, z1));
    for (const [p, e, h] of [[q.x, x1, ARENA.hx + .5], [q.z, z1, ARENA.hz + .5]]) if (abs(e) > h) near(clamp(((e < 0 ? -h : h) - p) / (e - p), 0, 1));
    const k = min(1, t); q.x += (x1 - q.x) * k; q.z += (z1 - q.z) * k; q.gone += d * k; if (t > 1 && !end) return false;
    this.boom(q); if (box) { s.boxes = s.boxes.filter(b => b !== box); s.wrecks.push({ ...box, v: q.v }); this.emit('boxbreak', { x: box.x, z: box.z, by: q.owner }); } return true;
  }
  /** 範圍爆炸：炸倒範圍內的敵人；和爆炸中心之間有箱子就沒事（這一發撞壞的箱子也算）。不傷自己和隊友 */
  boom(q) {
    const s = this.s, r = ROCKET.boom * (q.big ? GIFT.big : 1), walls = [...s.boxes, ...s.wrecks.filter(w => w.v === q.v)]; this.emit('boom', { x: q.x, y: q.y, z: q.z, r, color: colorOf(q), by: q.owner });
    for (const a of s.actors) if (a.act !== 'dead' && a.safe <= 0 && foes({ id: q.owner, team: q.team }, a) && hyp(a.x - q.x, a.z - q.z) <= r && !blocked(q.x, q.z, a.x, a.z, walls)) this.down(a, q);
  }
  down(a, q) { const o = this.actor(q.owner); a.act = 'dead'; a.actT = a.vx = a.vz = a.safe = 0; a.buff = a.load = ''; a.buffT = 0; a.d++; if (o) o.k++; if (q.team >= 0) this.s.score[q.team]++; this.emit('hit', { id: a.id, by: q.owner }); }

  /** 紅包：照現在場上的人數隔幾秒掉一個（有人進來，等待中的這一個也跟著提早；有人離開，從下一個開始變慢），掉在比較少的那一岸；落地後第一個碰到的人得到隨機強化，蓋掉舊的 */
  gifts(dt) {
    const s = this.s, n = s.actors.length, every = giftEvery(n); for (const g of s.gifts) g.t = min(60, g.t + dt); if (s.giftT <= GIFT.per) s.giftT = min(s.giftT, every); if ((s.giftT -= dt) <= 1e-6) { s.giftT += every; if (s.gifts.length < giftMax(n)) this.dropGift(); }
    s.gifts = s.gifts.filter(g => { if (g.t < GIFT.fall) return true; let b = null, m = GIFT.r + HUMAN.r; for (const a of s.actors) if (a.act !== 'dead') { const d = hyp(a.x - g.x, a.z - g.z); if (d <= m) { m = d; b = a; } } if (!b) return true; this.give(b, BUFFS[min(BUFFS.length - 1, this.rnd() * BUFFS.length | 0)]); return false; });
  }
  dropGift() {
    const s = this.s, n = s.gifts.reduce((n, g) => n + Math.sign(g.z), 0), side = n > 0 ? -1 : n < 0 ? 1 : this.rnd() < .5 ? -1 : 1; let x = 0, z = side * 7;
    for (let i = 0; i < 80; i++) { const u = (this.rnd() * 2 - 1) * (ARENA.hx - 1), v = side * (ARENA.river + 1.2 + this.rnd() * (ARENA.hz - ARENA.river - 2.2)); if (isClear(u, v, GIFT.r + .3, s.boxes)) { x = u; z = v; if (i > 50 || s.gifts.every(g => hyp(g.x - u, g.z - v) > 3)) break; } }
    const g = { id: this.id(), x, z, t: 0 }; s.gifts.push(g); return g;
  }
  give(a, buff) { a.buff = buff; a.buffT = GIFT.time; a.g++; this.emit('pick', { id: a.id, buff }); }
}

/* ================= 精簡格式 ================= */
class W { constructor(n) { this.v = new DataView(new ArrayBuffer(n)); this.i = 0; } u8(x) { this.v.setUint8(this.i++, clamp(Math.round(x), 0, 255)); } i8(x) { this.v.setInt8(this.i++, clamp(Math.round(x), -127, 127)); } u16(x) { this.v.setUint16(this.i, clamp(Math.round(x), 0, 65535)); this.i += 2; } i16(x) { this.v.setInt16(this.i, clamp(Math.round(x), -32767, 32767)); this.i += 2; } u32(x) { this.v.setUint32(this.i, x >>> 0); this.i += 4; } done() { return this.v.buffer.slice(0, this.i); } }
class R { constructor(b) { this.v = new DataView(b); this.i = 0; } u8() { return this.v.getUint8(this.i++); } i8() { return this.v.getInt8(this.i++); } u16() { this.i += 2; return this.v.getUint16(this.i - 2); } i16() { this.i += 2; return this.v.getInt16(this.i - 2); } u32() { this.i += 4; return this.v.getUint32(this.i - 4); } }
const ANG = 10000, FMT = 1;
/** 完整狀態 → ArrayBuffer（20 人約 1 KB），新房主可以直接用它接續 */
export function pack(s) {
  const w = new W(64 + s.actors.length * 48 + s.rockets.length * 24 + (s.boxes.length + s.wrecks.length) * 16 + s.gifts.length * 8); w.u8(FMT); w.u8(s.round); w.u32(s.t); w.u8(PHASES.indexOf(s.phase)); w.u8(s.mode === 'ffa' ? 1 : 0); w.u16(s.pre * 1000); w.u32(s.left * 1000); w.u32(s.seed); w.u16(s.next); w.i16(s.winner === null ? -2 : s.winner); w.u16(s.score[0]); w.u16(s.score[1]); w.u16(s.giftT * 1000);
  w.u8(s.actors.length); for (const a of s.actors) { w.u8(a.id); w.u8(a.team + 1 | ACTS.indexOf(a.act) << 2); w.u8(a.ci); w.i16(a.x * 1000); w.i16(a.z * 1000); w.i16(wrap(a.yaw) * ANG); w.i16(a.vx * 1000); w.i16(a.vz * 1000); w.i8(a.mx * 127); w.i8(a.mz * 127); w.u16(a.actT * 1000); w.u16(a.cd[0] * 1000); w.u16(a.cd[1] * 1000); w.u16(a.safe * 1000); w.u8(LOADS.indexOf(a.buff) | LOADS.indexOf(a.load) << 3); w.u16(a.buffT * 1000); w.i16(wrap(a.ayaw) * ANG); w.u8(a.tgt); w.u16(a.ack); w.u16(a.k); w.u16(a.d); w.u8(a.g); }
  w.u8(s.rockets.length); for (const q of s.rockets) { w.u16(q.id); w.u16(q.v); w.u8(q.owner); w.u8(q.team + 1 | (q.big ? 4 : 0) | (q.fast ? 8 : 0)); w.u8(q.ci); w.i16(q.x * 1000); w.i16(q.z * 1000); w.u16(q.y * 1000); w.i16(wrap(q.yaw) * ANG); w.u16(q.gone * 1000); }
  for (const l of [s.boxes, s.wrecks]) { w.u8(l.length); for (const b of l) { w.u16(b.id); w.u8(b.owner); w.u8(b.team + 1); w.u8(b.ci); w.i16(b.x * 1000); w.i16(b.z * 1000); w.i16(wrap(b.yaw) * ANG); w.u16(b.v || 0); } }
  w.u8(s.gifts.length); for (const g of s.gifts) { w.u16(g.id); w.i16(g.x * 1000); w.i16(g.z * 1000); w.u16(g.t * 1000); } return w.done();
}
/** 格式不對回傳 null */
export function unpack(b) {
  try {
    const r = new R(b), m = () => r.i16() / 1000, u = () => r.u16() / 1000, y = () => r.i16() / ANG; if (r.u8() !== FMT) return null; const s = { round: r.u8(), t: r.u32(), phase: PHASES[r.u8()], mode: r.u8() ? 'ffa' : 'team', pre: u(), left: r.u32() / 1000, seed: r.u32(), next: r.u16(), winner: r.i16(), score: [r.u16(), r.u16()], giftT: u(), actors: [], rockets: [], boxes: [], wrecks: [], gifts: [] }; if (s.winner === -2) s.winner = null; if (!s.phase) return null;
    let n = r.u8(); if (n > GAME.maxPlayers) return null; while (n--) { const id = r.u8(), f = r.u8(), act = ACTS[f >> 2]; if (!act) return null; const a = { id, team: (f & 3) - 1, act, ci: r.u8(), x: m(), z: m(), yaw: y(), vx: m(), vz: m(), mx: r.i8() / 127, mz: r.i8() / 127, actT: u(), cd: [u(), u()], safe: u() }, l = r.u8(); a.buff = LOADS[l & 7] || ''; a.load = LOADS[l >> 3] || ''; s.actors.push(Object.assign(a, { buffT: u(), ayaw: y(), tgt: r.u8(), ack: r.u16(), k: r.u16(), d: r.u16(), g: r.u8() })); }
    n = r.u8(); while (n--) { const q = { id: r.u16(), v: r.u16(), owner: r.u8() }, f = r.u8(); s.rockets.push(Object.assign(q, { team: (f & 3) - 1, big: !!(f & 4), fast: !!(f & 8), ci: r.u8(), x: m(), z: m(), y: u(), yaw: y(), gone: u() })); }
    for (const l of [s.boxes, s.wrecks]) { n = r.u8(); while (n--) l.push({ id: r.u16(), owner: r.u8(), team: r.u8() - 1, ci: r.u8(), x: m(), z: m(), yaw: y(), v: r.u16(), hx: BOX.hx, hz: BOX.hz }); }
    n = r.u8(); while (n--) s.gifts.push({ id: r.u16(), x: m(), z: m(), t: u() }); return s;
  } catch { return null; }
}
/** 訪客的操作：序號、移動、方向，共 7 位元組 */
export function packInput(seq, mx, mz, yaw) { const w = new W(8); w.u8(1); w.u16(seq & 65535); w.i8(mx * 127); w.i8(mz * 127); w.i16(wrap(yaw) * ANG); return w.done(); }
export function unpackInput(b) { if (!(b instanceof ArrayBuffer) || b.byteLength !== 7) return null; const r = new R(b); if (r.u8() !== 1) return null; const o = { seq: r.u16(), mx: r.i8() / 127, mz: r.i8() / 127, yaw: r.i16() / ANG }; return abs(o.yaw) <= 3.1417 ? o : null; }
