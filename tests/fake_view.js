// 測試用的最簡單畫面：俯視的 2D 圖，介面和 js/view.js 一樣。env.mjs 加 fake:true 時用它代替真的畫面，測介面、連線、操作時比較快。
import { ARENA, LOOK } from '../js/config.js';
export class View {
  constructor(c) { this.c = c; this.g = c.getContext('2d'); this.camYaw = 0; this.pitch = 0; this.snap = true; this.aimed = null; this.seen = []; this.fit(); addEventListener('resize', () => this.fit()); }
  fit() { this.c.width = innerWidth; this.c.height = innerHeight; this.k = Math.min(innerWidth / 36, innerHeight / 44); }
  async load(on) { on(.5); on(1); }
  update(dt, f, o) { if (this.snap && o.mode === 'follow') { const a = f.actors.find(a => a.id === o.me); if (a) this.camYaw = a.yaw; } this.snap = false; this.f = f; this.o = o; this.seen.push(...f.events); if (this.seen.length > 500) this.seen.splice(0, 200); }
  spin(x, y) { this.camYaw -= x * LOOK.turn; this.pitch += y * LOOK.turn; } aim(a) { this.aimed = a; } setLevel() { } shift() { }
  project(x, y, z) { return [innerWidth / 2 + x * this.k, innerHeight / 2 + (z - y) * this.k]; }
  render() {
    const g = this.g, P = (x, z) => this.project(x, 0, z), R = (b, c) => { const [x, y] = P(b.x, b.z); g.save(); g.translate(x, y); g.rotate(-(b.yaw || 0)); g.fillStyle = c; g.fillRect(-b.hx * this.k, -b.hz * this.k, b.hx * 2 * this.k, b.hz * 2 * this.k); g.restore(); }, C = (x, z, r, c) => { g.beginPath(); g.arc(...P(x, z), r * this.k, 0, 7); g.fillStyle = c; g.fill(); };
    g.fillStyle = '#2a1520'; g.fillRect(0, 0, innerWidth, innerHeight); R({ x: 0, z: 0, hx: 16.4, hz: 20.4 }, '#7a4a3a'); R({ x: 0, z: 0, hx: 16.4, hz: 3 }, '#1d5a80'); R({ x: 0, z: 0, hx: 2.5, hz: 3 }, '#a33'); for (const b of ARENA.blocks) R(b, '#b98a4a'); const f = this.f; if (!f) return;
    for (const b of f.boxes) R(b, b.color); for (const q of f.gifts) C(q.x, q.z, .5, '#ff2'); for (const a of f.actors) { C(a.x, a.z, .4, a.act === 'dead' ? '#555' : a.color); C(a.x + Math.sin(a.yaw) * .5, a.z + Math.cos(a.yaw) * .5, .15, '#fff'); } for (const q of f.rockets) C(q.x, q.z, q.big ? .6 : .3, '#fff');
  }
}
