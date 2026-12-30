// NPC 的腦袋：純邏輯，只在房主執行，每個模擬步呼叫一次 botThink()。難度只有一種（普通），數值在 config.js 的 BOT。
// 只用真人看得到的東西：人的位置和動作、飛行中的煙火、箱子、地上的紅包、自己的冷卻。操作也和真人一樣只有 sim.input() 和 sim.skill()。
// 記憶 mem 不進快照：換房主後新房主用空的記憶接著想。
import { ARENA, HUMAN, ROCKET, BOT, GIFT, coolRate } from './config.js';
import { DT, wrap, foes, isClear, blocked, boxSpot, rocketSpeed } from './sim.js';

const hyp = Math.hypot, rnd = (a, b) => a + Math.random() * (b - a), chance = p => Math.random() < p, bell = s => (Math.random() + Math.random() + Math.random() - 1.5) * s, yawTo = (a, b) => Math.atan2(b.x - a.x, b.z - a.z);
const DIRS = 16, STEP = Math.PI * 2 / DIRS, LOOK = [[.5, 1.4], [1.1, .9], [2, .4]], side = z => z < 0 ? -1 : 1, onBridge = a => Math.abs(a.z) < ARENA.river + .5;
const open = (s, x, z) => isClear(x, z, HUMAN.r + .05, s.boxes);

/** 要去的地方在對岸就先走到橋頭，再過橋 */
function route(a, to) {
  const E = ARENA.river + 1.4; if (onBridge(a)) return { x: 0, z: side(onBridge(to) ? to.z - a.z : to.z) * E }; if (side(a.z) === side(to.z) && !onBridge(to)) return to;
  return Math.abs(a.x) > ARENA.bridge - .9 && Math.abs(a.z) < E + 4 || Math.abs(a.x) > ARENA.bridge ? { x: 0, z: side(a.z) * E } : { x: 0, z: -side(a.z) * E };
}
/** 往 want 走，但避開箱子、河、場外；被擋住時選定一邊繞過去，不會左右搖擺 */
function steer(s, a, m, want) {
  const shut = y => !open(s, a.x + Math.sin(y) * .5, a.z + Math.cos(y) * .5) || !open(s, a.x + Math.sin(y) * 1.1, a.z + Math.cos(y) * 1.1);
  if (shut(want)) {
    const turn = d => { for (let i = 1; i <= DIRS * .6; i++) if (!shut(want + d * i * STEP)) return i; return 99; }; if (!m.around) { const l = turn(1), q = turn(-1); m.around = l < q ? 1 : q < l ? -1 : chance(.5) ? 1 : -1; } let i = turn(m.around); if (i > 90) i = turn(m.around = -m.around); want += m.around * Math.min(i, DIRS / 2) * STEP;
  } else m.around = 0;
  let best = want, top = -1e9; for (let i = 0; i < DIRS; i++) { const d = want + i * STEP; let v = Math.cos(d - want) + Math.cos(d - m.dir) * .1; for (const [l, k] of LOOK) if (!open(s, a.x + Math.sin(d) * l, a.z + Math.cos(d) * l)) v -= 2 * k; if (v > top) { top = v; best = d; } } return wrap(best);
}

export function botThink(sim, id, m) {
  const s = sim.s, a = sim.actor(id); if (!a || s.phase !== 'play') return; if (a.act === 'dead') { m.goal = null; m.danger = null; return; }
  if (m.t === undefined) Object.assign(m, { t: 0, next: rnd(0, BOT.think), dir: a.yaw, go: a.yaw, sp: 0, ready: rnd(.4, 2), boxAt: rnd(3, 9), mood: 0, goal: null, seen: new Map(), x: a.x, z: a.z, still: 0, free: 0 });
  m.t += DT; if ((m.next -= DT) <= 0) { m.next = BOT.think * rnd(.8, 1.25); decide(sim, s, a, m); }
  const d = wrap(m.go - m.dir), k = BOT.turn * DT; m.dir = wrap(m.dir + Math.max(-k, Math.min(k, d))); sim.input(id, Math.sin(m.dir) * m.sp, Math.cos(m.dir) * m.sp, m.dir);
}

/** 飛過來會炸到我的煙火：要過一下才反應，有時完全沒注意到。回傳要閃的方向 */
function dodge(s, a, m) {
  const now = new Map(); let out = null, soon = 9; for (const q of s.rockets) {
    if (!foes({ id: q.owner, team: q.team }, a)) continue; const fx = Math.sin(q.yaw), fz = Math.cos(q.yaw), dx = a.x - q.x, dz = a.z - q.z, along = dx * fx + dz * fz, off = dx * fz - dz * fx, r = ROCKET.boom * (q.big ? GIFT.big : 1) + .4; if (along < -1 || Math.abs(off) > r) continue;
    const o = m.seen.get(q.id) || { at: m.t + rnd(...BOT.react), on: chance(BOT.dodge) }; now.set(q.id, o); const t = along / rocketSpeed(q); if (!o.on || m.t < o.at || t > 1.1 || t >= soon) continue; soon = t; out = q.yaw + (off >= 0 ? 1 : -1) * Math.PI / 2;
  } m.seen = now; return out;
}

function decide(sim, s, a, m) {
  const quick = coolRate(s.left);   // 最後 30 秒冷卻減半，等待的時間也同比例縮短
  const L = s.actors.filter(o => o.act !== 'dead' && foes(a, o)); let t = null, d = 1e9; for (const o of L) { const e = hyp(o.x - a.x, o.z - a.z) + (o.safe > .4 ? 8 : 0) + (o.id === m.last ? -1.5 : 0); if (e < d) { d = e; t = o; } } m.last = t?.id; d = t ? hyp(t.x - a.x, t.z - a.z) : 1e9;
  // 每隔幾秒換個心情：想守在哪裡、要不要過橋、想不想撿紅包
  if ((m.mood -= BOT.think) <= 0 || !m.goal) { m.mood = rnd(2, 5); m.gift = chance(BOT.gift); m.pref = rnd(...BOT.range); const over = chance(BOT.cross), z = (over ? -1 : 1) * side(a.z) * rnd(5, 13); m.goal = { x: rnd(-ARENA.hx + 1.5, ARENA.hx - 1.5), z }; m.turn = chance(.5) ? 1 : -1; }
  let to = m.goal, sp = 1; const g = m.gift && s.gifts.filter(g => g.t > GIFT.fall - .8 && (side(g.z) === side(a.z) || Math.abs(a.x) < 4)).map(g => [hyp(g.x - a.x, g.z - a.z), g]).sort((p, q) => p[0] - q[0])[0];
  if (g && g[0] < BOT.giftFar && !(a.buff && a.buffT > 5)) to = g[1];
  else if (t && d < m.pref + 4 && side(t.z) === side(a.z)) {   // 同一岸：保持距離繞著走
    const y = yawTo(a, t) + (d < m.pref - 1 ? Math.PI + m.turn * .6 : m.turn * 1.5); to = { x: a.x + Math.sin(y) * 4, z: a.z + Math.cos(y) * 4 }; if (side(to.z) !== side(a.z) || Math.abs(to.z) < ARENA.river + .6) to.z = side(a.z) * (ARENA.river + 1.2);
  } else if (t && a.cd[0] > .5 * quick && d < 15) {   // 冷卻時躲到最近的箱子後面
    if (m.hide === undefined || m.t > m.hide.until) m.hide = { until: m.t + 2.5, on: chance(.5) }; if (m.hide.on) { let b = null, e = 6; for (const o of ARENA.blocks) { const l = hyp(o.x - a.x, o.z - a.z); if (l < e && side(o.z) === side(a.z)) { e = l; b = o; } } if (b) { const y = yawTo(t, b), p = { x: b.x + Math.sin(y) * 1.7, z: b.z + Math.cos(y) * 1.7 }; if (open(s, p.x, p.z)) to = p; } }
  }
  if (hyp(to.x - a.x, to.z - a.z) < .5) { sp = 0; if (to === m.goal) m.mood = Math.min(m.mood, .6); }
  const w = route(a, to), run = dodge(s, a, m); m.sp = run !== null ? 1 : sp; m.go = steer(s, a, m, run !== null ? run : yawTo(a, w));
  // 想走卻一直在原地：換個方向走一下；前面是別人放的箱子就開一發
  if (m.sp < .3 || hyp(a.x - m.x, a.z - m.z) > .3) { m.x = a.x; m.z = a.z; m.still = m.t; } const jam = m.t - m.still > .6; if (jam) { m.still = m.t; m.free = m.t + .6; m.esc = rnd(-Math.PI, Math.PI); m.around = 0; m.mood = Math.min(m.mood, 1); }
  if (m.t < m.free) { m.go = steer(s, a, m, m.esc); m.sp = 1; }
  if (a.act === 'windup') return;
  if (a.cd[0] > 0) m.cool = true; else if (m.cool) { m.cool = false; m.ready = m.t + rnd(...BOT.wait) * quick; }
  if (a.cd[0] <= 0 && m.t >= m.ready) {
    const wall = s.boxes.find(b => hyp(b.x - a.x, b.z - a.z) < 2.6 && Math.abs(wrap(yawTo(a, b) - yawTo(a, w))) < .7); if ((jam || onBridge(a)) && wall) { sim.skill(a.id, 0, yawTo(a, wall)); return; }
    if (t && a.safe <= .3 && d < Math.min(BOT.see, ROCKET.range)) {
      const fly = (a.buff === 'fast' ? .5 : 1) * (ROCKET.windup + d / ROCKET.speed), k = rnd(...BOT.lead) * fly, p = { x: t.x + t.vx * k, z: t.z + t.vz * k }, near = blocked(a.x, a.z, p.x, p.z, []); if (!near && (!blocked(a.x, a.z, p.x, p.z, s.boxes) || chance(.5))) sim.skill(a.id, 0, yawTo(a, p) + bell(BOT.miss));
      else if (chance(.04)) sim.skill(a.id, 0, yawTo(a, p) + bell(.5));
    }
  }
  if (t && a.cd[1] <= 0 && a.act !== 'windup' && m.t > m.boxAt && d > 4 && d < 14 && a.safe <= 0) { m.boxAt = m.t + rnd(4, 9) * quick; const y = yawTo(a, t) + bell(.3); if (chance(BOT.box) && !(onBridge(a) && chance(.7)) && boxSpot(s, a, y).ok) sim.skill(a.id, 1, y); }
}
