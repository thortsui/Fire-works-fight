// 畫面主體：場景、角色、鏡頭、自動畫質。只讀 session 給的狀態，不改遊戲規則。
import * as T from 'three';
import { loadAll, setDetail, MAT } from './view_assets.js';
import { buildMap, animate, LIGHT, EDGE, TOP } from './map.js';
import { Human } from './view_actors.js';
import { Fx } from './fx.js';
import { SkyFire } from './sky_fire.js';
import { Gifts } from './gift.js';
import { ARENA, BOX, LOOK, SKINS, colorOf, groundY } from './config.js';

const { sin, cos, PI, min, max, abs, atan2, hypot, exp } = Math, clamp = (v, a, b) => min(b, max(a, v)), wrap = a => atan2(sin(a), cos(a));
/* 由低到高：像素比上限、陰影、法線貼圖、天空煙火同時幾發、幾公尺外換成簡化的人物 */
const LEVELS = [{ dpr: .75, shadow: 0, detail: false, fire: 2, far: 7 }, { dpr: 1, shadow: 0, detail: true, fire: 3, far: 10 }, { dpr: 1.35, shadow: 1024, detail: true, fire: 5, far: 13 }, { dpr: 1.8, shadow: 1024, detail: true, fire: 6, far: 18 }];
const SH = 15;   // 陰影範圍的一半（公尺），跟著鏡頭看的地方走
/** 鏡頭最遠退到看台的哪裡：房子從 7.6 公尺外才開始，所以碰不到 */
const LIMX = EDGE.x + 4.4, LIMZ = EDGE.z + 4.4;

export class View {
  constructor(canvas) {
    this.canvas = canvas; this.r = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' }); this.r.toneMapping = T.ACESFilmicToneMapping; this.r.toneMappingExposure = 1.25; this.r.shadowMap.type = T.PCFShadowMap; this.r.shadowMap.enabled = true; this.r.info.autoReset = false;
    const s = this.scene = new T.Scene(); s.fog = new T.Fog('#2a0f22', 38, 118); s.background = new T.Color('#14081c'); this.cam = new T.PerspectiveCamera(56, 1, .2, 200);
    s.add(new T.HemisphereLight(LIGHT.sky, LIGHT.ground, LIGHT.hemi)); const d = this.sun = new T.DirectionalLight(LIGHT.sun, LIGHT.power), c = d.shadow.camera; d.shadow.mapSize.set(1024, 1024); c.left = c.bottom = -SH; c.right = c.top = SH; c.near = 4; c.far = 60; d.shadow.normalBias = .04; d.shadow.bias = -.0008; d.position.copy(LIGHT.dir).multiplyScalar(30); s.add(d, d.target);
    this.actors = new Map(); this.camYaw = 0; this.pitch = 0; this.camPos = new T.Vector3(0, 6, 12); this.look = new T.Vector3(0, 1, 0); this.piv = new T.Vector3(); this.snap = true; this.level = 2; this.lock = false; this.ms = 16.7; this.n = 0; this.sum = 0; this.good = 0; this.cap = 3; this.orbit = 0; this.lift = 0; this.near = 1; this.v = new T.Vector3(); this.fr = new T.Frustum(); this.pm = new T.Matrix4(); this.sp = new T.Sphere(new T.Vector3(), 1.6); this.boxes = []; this.px = 400;
    canvas.addEventListener('webglcontextlost', e => e.preventDefault()); addEventListener('resize', () => this.resize()); addEventListener('orientationchange', () => setTimeout(() => this.resize(), 200));
  }
  async load(on) { await loadAll(on); this.map = buildMap(); this.scene.add(this.map); this.map.updateMatrixWorld(true); this.fx = new Fx(this.scene, this.map); this.fire = new SkyFire(this.scene, this.map.userData.launch); this.gifts = new Gifts(this.scene); const m = navigator.deviceMemory || 4, c = navigator.hardwareConcurrency || 4; this.setLevel(m <= 2 || c <= 4 ? 1 : 2); this.resize(); this.r.compile(this.scene, this.cam); }
  setLevel(i) { i = clamp(i | 0, 0, 3); this.level = i; const L = LEVELS[i], sh = !!L.shadow; if (this.sun.castShadow !== sh) this.sun.castShadow = sh; setDetail(L.detail); if (this.fx) this.fx.low = i < 1; for (const a of this.actors.values()) a.detail(L.detail); this.resize(); }
  resize() { const w = this.w = innerWidth, h = this.h = innerHeight; this.r.setPixelRatio(min(devicePixelRatio || 1, LEVELS[this.level].dpr)); this.r.setSize(w, h, false); this.cam.aspect = w / h; this.tall = h > w; this.cam.fov = this.tall ? 66 : 54; this.cam.updateProjectionMatrix(); this.offset(); this.px = this.r.domElement.height * this.cam.projectionMatrix.elements[5] / 2; }
  /** 結算時把主角移到面板以外的空白處（x、y 是要不要移） */
  shift(x = 0, y = 0) { this.sh = [x, y]; this.offset(); }
  offset() { const w = innerWidth, h = innerHeight, [x, y] = this.sh || [0, 0]; if (x || y) this.cam.setViewOffset(w, h, this.tall ? 0 : x * w * .2, this.tall ? y * h * .2 : 0, w, h); else this.cam.clearViewOffset(); }
  /** 依實測幀時間調整畫質；分頁切走的長幀不算 */
  measure(ms) {
    if (ms > 250) return; this.ms += (ms - this.ms) * .05; this.sum += ms; if (++this.n < 60) return; const avg = this.sum / this.n; this.n = this.sum = 0; if (this.lock) return;
    if (avg > 27 && this.level > 0) { this.cap = this.level - 1; this.setLevel(this.level - 1); this.good = 0; } else if (avg < 18.5) { if (++this.good >= 8 && this.level < this.cap) { this.good = 0; this.setLevel(this.level + 1); } } else this.good = 0;
  }
  /** 讓角色和名單一致；造型變了就換模型。skinOf(id) 可以回傳編號或 SKINS 的名稱，沒有就用 actor.skin */
  sync(list, skinOf) {
    const seen = new Set(); for (const a of list) {
      seen.add(a.id); let k = skinOf?.(a.id, a) ?? a.skin ?? 0; if (typeof k === 'string') k = max(0, SKINS.indexOf(k)); let o = this.actors.get(a.id); if (o && o.key !== k) { this.drop(a.id); o = null; }
      if (!o) { o = new Human(k); o.key = k; o.id = a.id; o.yaw = a.yaw; o.detail(LEVELS[this.level].detail); this.scene.add(o.group); this.actors.set(a.id, o); }
    }
    for (const id of [...this.actors.keys()]) if (!seen.has(id)) this.drop(id);
  }
  drop(id) { const o = this.actors.get(id); if (!o) return; this.scene.remove(o.group); o.dispose(); this.actors.delete(id); }
  /** 鏡頭到場上某一點的水平距離（名牌大小用） */
  distTo(x, z) { return hypot(this.cam.position.x - x, this.cam.position.z - z); }
  at(id) { const o = this.actors.get(id); return o ? { x: o.group.position.x, y: o.group.position.y, z: o.group.position.z, yaw: o.group.rotation.y } : null; }

  /** frame＝session.frame()；me＝跟誰；mood(a)＝結算表情 'cheer'／'sad'；mode＝follow 跟著 me、watch 俯瞰、result 繞著 me、menu 場景環繞 */
  update(dt, frame, { me, skinOf, mood, mode } = {}) {
    const L = frame?.actors || []; this.sync(L, skinOf); this.boxes = frame?.boxes || []; const Q = LEVELS[this.level]; if (frame?.events) for (const e of frame.events) if (e.t === 'spawn' && e.id === me) this.snap = true;
    for (const a of L) { const o = this.actors.get(a.id); o.a = a; o.group.position.set(a.x, a.y ?? groundY(a.x, a.z), a.z); const f = a.act === 'windup' || a.act === 'fire' ? 30 : 18; o.yaw += wrap(a.yaw - o.yaw) * (1 - exp(-f * dt)); o.group.rotation.y = o.yaw; o.color(colorOf(a)); o.update(dt, a, mood?.(a)); }
    if (!mode) mode = this.actors.has(me) ? 'follow' : 'menu'; if (mode !== this.mode) { this.mode = mode; this.snap = true; } if (mode === 'follow' && this.actors.has(me)) this.chase(dt, this.actors.get(me)); else this.circle(dt, mode, me);
    // 看不到的人不畫；遠的人換簡化模型
    this.cam.updateMatrixWorld(); this.fr.setFromProjectionMatrix(this.pm.multiplyMatrices(this.cam.projectionMatrix, this.cam.matrixWorldInverse)); for (const o of this.actors.values()) { const p = o.group.position; this.sp.center.set(p.x, p.y + .8, p.z); o.group.visible = this.fr.intersectsSphere(this.sp); const d = p.distanceTo(this.cam.position); o.far(d > Q.far + (o.lod ? -1 : 1)); if (o.group.visible) o.grip(); }
    this.fx.update(dt, this.cam, frame, this.actors, me, this.actors.get(me)?.group.position || this.look, this.px, this.sun.castShadow); this.fx.shadows(this.gifts.update(dt, frame?.gifts, this.px));
    this.map.userData.halo.px.value = this.px; animate(this.map, dt, this.cam.position, frame ? frame.mode !== 'ffa' : false); this.fire.update(dt, atan2(this.look.x - this.camPos.x, this.look.z - this.camPos.z), Q.fire, this.px); const f = this.fire.flash; MAT.flat.color.setRGB(1 + f.r * .35, 1 + f.g * .35, 1 + f.b * .35);
    // 陰影範圍對齊到陰影圖的格子，移動時邊緣才不會抖
    if (this.sun.castShadow) { const q = SH * 2 / 1024, fx = sin(atan2(this.look.x - this.camPos.x, this.look.z - this.camPos.z)), fz = cos(atan2(this.look.x - this.camPos.x, this.look.z - this.camPos.z)), x = Math.round((this.look.x + fx * 4) / q) * q, z = Math.round((this.look.z + fz * 4) / q) * q; this.sun.target.position.set(x, 0, z); this.sun.position.copy(LIGHT.dir).multiplyScalar(30).add(this.sun.target.position); }
  }
  /** 滑畫面轉視角（單位：像素）。左右轉方向、上下調俯角；放開就停在那裡 */
  spin(dx, dy = 0) { this.camYaw = wrap(this.camYaw - dx * LOOK.turn); this.pitch = clamp(this.pitch + dy * LOOK.turn * .45, -.2, .42); }
  aim(o) { this.fx?.aim(o); }
  /** 第三人稱：在自己背後，方向只由 camYaw 決定，不會自己轉回去 */
  chase(dt, o) {
    const p = o.group.position, a = o.a, snap = this.snap || p.distanceTo(this.piv) > 4, ease = r => snap ? 1 : 1 - exp(-r * dt); if (this.snap) this.camYaw = a.yaw; this.snap = false; this.piv.lerp(p, ease(20));
    const q = this.piv, sx = sin(this.camYaw), cz = cos(this.camYaw), R = this.tall ? 7.4 : 6.3, by = q.y + 1.25;
    // 背後有箱子擋住時抬高一點
    let hit = 0; for (const b of ARENA.blocks) hit = max(hit, this.block(q, -sx, -cz, b, 0)); for (const b of this.boxes) hit = max(hit, this.block(q, -sx, -cz, { x: b.x, z: b.z, hx: b.hx ?? BOX.hx, hz: b.hz ?? BOX.hz, h: BOX.h }, b.yaw || 0)); this.lift += (hit * .3 - this.lift) * ease(7);
    let el = clamp((this.tall ? .5 : .43) + this.pitch + this.lift, .22, 1.15), D = cos(el) * R, H = sin(el) * R;
    // 貼著場邊時鏡頭不能無限往後退：縮短距離，把縮掉的換成高度
    let t = 1; const bx = -sx * D, bz = -cz * D; if (abs(bx) > .01) t = min(t, ((bx > 0 ? LIMX : -LIMX) - q.x) / bx); if (abs(bz) > .01) t = min(t, ((bz > 0 ? LIMZ : -LIMZ) - q.z) / bz); t = clamp(t, .3, 1); this.near += (t - this.near) * ease(t < this.near ? 18 : 5); const k = min(t, this.near), x = q.x + bx * k, z = q.z + bz * k; let y = by + H + (1 - k) * 1.6;
    // 看台上方至少留 1.2 公尺
    const out = max(abs(x) - EDGE.x, abs(z) - EDGE.z); if (out > 0) y = max(y, min(TOP, .45 + out * .4) + 1.2); this.camPos.set(x, y, z); const ah = 3.4; this.look.set(q.x + sx * ah, by - (this.tall ? .15 : .05) - this.pitch * 1.2, q.z + cz * ah); this.apply();
  }
  /** 從 p 往 (dx,dz) 3 公尺內有沒有箱子；越近越接近 1 */
  block(p, dx, dz, b, yaw) { const c = cos(yaw), s = sin(yaw); for (let d = .5; d <= 3; d += .5) { const x = p.x + dx * d - b.x, z = p.z + dz * d - b.z; if (abs(x * c - z * s) < b.hx + .1 && abs(x * s + z * c) < b.hz + .1 && 1.25 + d * .45 < b.h + .9) return 1; } return 0; }
  apply() { const s = this.fx.shake ** 2 * .16; this.cam.position.copy(this.camPos); if (s > .0005) { const t = this.fx.t * 60; this.cam.position.x += sin(t * 1.3) * s; this.cam.position.y += sin(t * 1.7) * s; } this.cam.lookAt(this.look); }
  /** 選單、旁觀、結算用的環繞鏡頭 */
  circle(dt, mode, me) {
    this.orbit += dt * (mode === 'result' ? .16 : .05); let cx = 0, cz = 0, r = 12, h = 4.4, ly = 2.6, a = .62 + sin(this.orbit * 1.4) * .45; const f = this.actors.get(me), k = this.snap ? 1 : 1 - exp(-3.5 * dt);
    if (mode === 'result' && f) { cx = f.group.position.x; cz = f.group.position.z; a = f.group.rotation.y + sin(this.orbit * 2) * .7; r = this.tall ? 5.4 : 4.4; h = 1.7; ly = this.tall ? 1.7 : 1.5; } else if (mode === 'watch') { r = this.tall ? 23 : 19; h = this.tall ? 19 : 14; ly = 0; a = this.orbit; } else if (this.tall) { r = 13.5; h = 5; ly = 3.4; }
    this.v.set(clamp(cx + sin(a) * r, -LIMX, LIMX), h + (mode === 'result' ? groundY(cx, cz) : 0), clamp(cz + cos(a) * r, -LIMZ, LIMZ)); const out = max(abs(this.v.x) - EDGE.x, abs(this.v.z) - EDGE.z); if (out > 0) this.v.y = max(this.v.y, min(TOP, .45 + out * .4) + 1); this.camPos.lerp(this.v, k); this.look.lerp(this.v.set(cx, ly, cz), k); this.snap = false; this.apply();
  }
  render() { this.r.info.reset(); this.r.render(this.scene, this.cam); }
  /** 世界座標 → 螢幕像素 [x, y]；在鏡頭後面回傳 null */
  project(x, y, z) { this.v.set(x, y, z).project(this.cam); return this.v.z > 1 ? null : [(this.v.x * .5 + .5) * this.w, (-this.v.y * .5 + .5) * this.h]; }
}
