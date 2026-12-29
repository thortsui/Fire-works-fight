// NPC 對打：很多局快轉，看會不會卡住、走進河裡、強度是否適中。約 20 秒。node tests/npc.mjs [局數]
import assert from 'node:assert/strict'; import { Sim, DT, isClear } from '../js/sim.js'; import { botThink } from '../js/bot.js'; import { ARENA, HUMAN, GAME } from '../js/config.js';
const N = +process.argv[2] || 12; let bad = 0;
function game(n, mode, seed) {
  const S = Sim.create(Array.from({ length: n }, (_, i) => ({ id: i + 1, team: i % 2, ci: i })), { mode, seed }), M = new Map(), o = { kills: 0, cross: 0, pick: 0, box: 0, breaks: 0, fire: 0, still: 0, live: 0, stuck: 0, ms: 0, score: null }, was = new Map(), t0 = performance.now();
  while (S.s.phase !== 'end') {
    for (const a of S.s.actors) { let m = M.get(a.id); if (!m) M.set(a.id, m = {}); botThink(S, a.id, m); } S.step(); for (const e of S.take()) { if (e.t === 'hit') o.kills++; if (e.t === 'pick') o.pick++; if (e.t === 'boxput') o.box++; if (e.t === 'boxbreak') o.breaks++; if (e.t === 'fire') o.fire++; }
    if (S.s.phase === 'play') for (const a of S.s.actors) if (a.act !== 'dead') {
      assert.ok(isClear(a.x, a.z, HUMAN.r - .05, S.s.boxes), `站在不該站的地方 ${a.x},${a.z}`); const w = was.get(a.id) || { x: a.x, z: a.z, n: 0, side: Math.sign(a.z) }; o.live++; if (Math.hypot(a.vx, a.vz) < .1) o.still++;
      if (Math.hypot(a.x - w.x, a.z - w.z) > 1) { w.x = a.x; w.z = a.z; w.n = 0; } else if (++w.n === 300) o.stuck++; if (Math.abs(a.z) > ARENA.river + .5 && Math.sign(a.z) !== w.side) { w.side = Math.sign(a.z); if (Math.hypot(a.x - w.x, a.z - w.z) < 2) o.cross++; } was.set(a.id, w);
    } else was.delete(a.id);
  }
  o.ms = performance.now() - t0; o.score = S.s.score; return o;
}
for (const [n, mode] of [[2, 'ffa'], [6, 'team'], [10, 'team'], [10, 'ffa'], [20, 'team'], [20, 'ffa']]) {
  const l = Array.from({ length: N }, (_, i) => game(n, mode, i * 77 + 5)), avg = k => l.reduce((s, o) => s + o[k], 0) / N; const kp = avg('kills') / n, r = l.reduce((s, o) => s + o.score[0], 0), b = l.reduce((s, o) => s + o.score[1], 0);
  console.log(`${n} 人 ${mode}：每人炸倒 ${kp.toFixed(1)}、每人放 ${(avg('fire') / n).toFixed(0)} 發、過橋 ${avg('cross').toFixed(0)} 次、撿紅包 ${avg('pick').toFixed(0)}、放箱子 ${avg('box').toFixed(0)}（壞 ${avg('breaks').toFixed(0)}）、站著不動 ${(avg('still') / avg('live') * 100).toFixed(0)}%、10 秒沒離開原地 ${avg('stuck').toFixed(1)} 次、每步 ${(avg('ms') / (GAME.time / DT)).toFixed(3)} 毫秒${mode === 'team' ? `、紅藍總分 ${r}：${b}` : ''}`);
  try { assert.ok(kp > .8 && kp < 25, '炸倒太少或太多'); assert.ok(n < 6 || avg('cross') > 2, '沒有人過橋'); assert.ok(avg('pick') > 3 && avg('box') > 1, '沒有撿紅包或放箱子'); assert.ok(avg('stuck') < n * .5, '常常卡住'); if (mode === 'team') assert.ok(r / b > .7 && r / b < 1.43, '兩邊不公平'); } catch (e) { bad++; console.log('✗ 失敗', e.message); }
}
console.log(bad ? 'NPC 測試失敗' : 'NPC 測試通過'); process.exit(bad ? 1 : 0);
