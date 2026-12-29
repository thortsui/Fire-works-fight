// 角色：模型沒有動畫片段，全部用程式擺骨架。姿勢用「四肢要指的方向」描述，由靜止方向換算旋轉，四個人共用同一套動作。
import * as T from 'three';
import * as SK from 'three/addons/utils/SkeletonUtils.js';
import { get, human, setDetail } from './view_assets.js';
import { SKINS, ROCKET, BOX, HUMAN as RULE } from './config.js';

const { sin, cos, PI, min, max, abs } = Math, clamp = (v, a = 0, b = 1) => min(b, max(a, v)), ease = t => t * t * (3 - 2 * t);
const qa = new T.Quaternion(), qb = new T.Quaternion(), qc = new T.Quaternion(), qd = new T.Quaternion(), qe = new T.Quaternion(), QI = new T.Quaternion(), eu = new T.Euler(), va = new T.Vector3();
export const HUMAN_H = 1.55;
const LIMB = ['upperArmL', 'lowerArmL', 'handL', 'upperArmR', 'lowerArmR', 'handR', 'upperLegL', 'lowerLegL', 'footL', 'upperLegR', 'lowerLegR', 'footR'];
const CHAIN = [['upperArmL', 'lowerArmL', 'handL'], ['upperArmR', 'lowerArmR', 'handR'], ['upperLegL', 'lowerLegL', 'footL'], ['upperLegR', 'lowerLegR', 'footR']];

export class Human {
  /** skin：0～3 的編號，或模型檔名 */
  constructor(skin) {
    this.kind = 'human'; this.skin = typeof skin === 'string' ? skin : SKINS[((skin | 0) % SKINS.length + SKINS.length) % SKINS.length];
    const L = get(this.skin), F = get(this.skin + '_far'), root = SK.clone(L.scene), B = this.bones = {}, old = []; let sk = null; root.traverse(o => { if (o.isSkinnedMesh) { sk ||= o; old.push(o); } if (o.isBone) B[o.name] = o; });
    const parent = sk.parent, bm = sk.bindMatrix, skeleton = this.skeleton = sk.skeleton; old.forEach(m => m.removeFromParent());
    this.U = { rim: { value: new T.Color('#ffd9a0') }, glow: { value: 0 } }; this.mats = { body: human(null, this.U), face: human(L.face, this.U) }; this.lods = [[], []];
    [L, F].forEach((S, i) => { if (S) for (const k in S.geos) { const m = new T.SkinnedMesh(S.geos[k], this.mats[k]); m.bind(skeleton, bm); m.frustumCulled = false; m.castShadow = true; m.visible = !i; parent.add(m); this.lods[i].push(m); } }); this.lod = 0;
    this.group = new T.Group(); this.pivot = new T.Group(); this.group.add(this.pivot); this.pivot.add(root); this.rest = {}; this.len = {}; this.dir = {}; this.want = {};
    for (const n of LIMB) { const t = B[n].userData.tail; this.len[n] = Math.hypot(...t); this.rest[n] = new T.Vector3(...t).normalize(); this.dir[n] = new T.Vector3(0, -1, 0); this.want[n] = new T.Vector3(0, -1, 0); }
    this.legOff = abs(B.upperLegL.position.y); this.soft = Object.values(B).filter(o => o.userData.phys).map(o => ({ o, q: o.quaternion.clone(), k: /^(skirt|sh\d)/.test(o.name) ? .18 : .32 }));
    this.t = Math.random() * 9; this.ph = 0; this.sp = 0; this.lean = [0, 0, 0]; this.lw = [0, 0, 0]; this.head = [0, 0, 0]; this.hw = [0, 0, 0]; this.lift = 0; this.tilt = 0; this.first = true; this.height = HUMAN_H; this.aim = 0; this.kick = 0; this.k = 1;
    this.hand = new T.Vector3(); this.tube = new T.Vector3(0, 1, 0);   // 手的位置與煙火筒的方向（世界座標），筒子由 fx.js 統一畫
  }
  detail(on) { setDetail(on, Object.values(this.mats)); }
  color(c) { if (this.was !== c) { this.was = c; this.U.rim.value.set(c); } }
  far(on) { const i = on && this.lods[1].length ? 1 : 0; if (i !== this.lod) { this.lod = i; this.lods.forEach((L, j) => L.forEach(m => m.visible = j === i)); } }
  w(n, x, y, z) { this.want[n].set(x, y, z).normalize(); }
  arms(lu, ll, ru, rl) { this.w('upperArmL', ...lu); this.w('lowerArmL', ...ll); this.w('handL', ...ll); this.w('upperArmR', ...ru); this.w('lowerArmR', ...rl); this.w('handR', ...rl); }
  armR(u, l) { this.w('upperArmR', ...u); this.w('lowerArmR', ...l); this.w('handR', ...l); }
  leg(s, th, kn, out = .06) { const x = s === 'L' ? out : -out, a = th - kn; this.w('upperLeg' + s, x, -cos(th), sin(th)); this.w('lowerLeg' + s, x * .5, -cos(a), sin(a)); this.w('foot' + s, x, -.42 * cos(a) + sin(a) * .75 * (a > 0 ? 1 : .8), cos(a) * .9 + .1); }
  /** a＝frame() 的角色；mood＝結算時的 'cheer'／'sad' */
  update(dt, a, mood) {
    this.t += dt; const t = this.t, act = mood || a.act || 'idle', T0 = a.actT || 0; let sp = Math.hypot(a.vx || 0, a.vz || 0); if (mood || act === 'dead') sp = 0; this.sp += (sp - this.sp) * min(1, dt * 12);
    const L = this.lw, H = this.hw; L[0] = L[1] = L[2] = H[0] = H[1] = H[2] = 0; let lift = 0, tilt = 0, rate = 20, ground = true, aim = 0, kick = 0; const run = clamp(this.sp / 2.2), br = sin(t * 2.4) * .03;
    // 腳步方向：倒退走時步伐反過來
    const yaw = this.group.rotation.y, fwd = (a.vx || 0) * sin(yaw) + (a.vz || 0) * cos(yaw) < -.3 ? -1 : 1; this.ph += dt * fwd * (this.sp * 2.35 + (run > .05 ? 2 : 0)); const p = this.ph, s = sin(p), A = .85 * run;
    const kneeL = run * (.35 + 1.05 * max(0, cos(p + .5))), kneeR = run * (.35 + 1.05 * max(0, -cos(p + .5))); this.leg('L', s * A + .1 * run, kneeL); this.leg('R', -s * A + .1 * run, kneeR); const sw = s * .95 * run;
    // 底：左手自然擺，右手把煙火筒抱在胸前
    this.arms([.42 - .1 * run, -1, -sw - .05], [.12, -1 + .75 * run, .35 - sw * .5 + run * .75], [-.55, -1, .12 + sw * .25], [.12, -.12 + .1 * s * run, 1]);
    L[0] = .2 * run * fwd + br; L[1] = -s * .12 * run; H[0] = -.12 * run - br; H[1] = s * .08 * run + (1 - run) * sin(t * .7) * .18; lift = abs(cos(p)) * .06 * run;
    if (act === 'windup') { // 準備：蹲低、側身、右手把筒子平舉向前，越接近放出去抖得越厲害（強化兩倍快時 actT 本身就走兩倍快）
      const D = ROCKET.windup, k = ease(clamp(T0 / (D * .45))), j = sin(t * 60) * .035 * clamp(T0 / D); aim = k; L[0] += -.1 * k; L[1] = .38 * k; H[1] = -.36 * k; H[0] = .02; lift -= .05 * k;
      this.arms([.75, -.35, -.5], [.55, .25, -.45], [-.3, -.18 + j, 1], [.02, .06 + j, 1]); if (run < .3) { this.leg('L', .62, .8, .16); this.leg('R', -.42, .45, .16); } rate = a.buff === 'fast' ? 44 : 28; }
    else if (act === 'fire') { // 放出去：後座力把手和身體往後推
      const k = 1 - ease(clamp(T0 / ROCKET.fire)); aim = 1; kick = k; L[0] += -.34 * k; L[1] = .2; H[0] = .16 * k; this.arms([.85, -.1, -.6], [.7, .3, -.4], [-.3, -.1 + .55 * k, 1], [0, .15 + .75 * k, 1]); if (run < .3) { this.leg('L', .7, .7, .16); this.leg('R', -.55, .4, .16); } rate = 48; }
    else if (act === 'place') { // 放箱子：彎腰，兩手往前往下一放
      const k = sin(PI * clamp(T0 / BOX.act * .85 + .15)); L[0] = .75 * k; H[0] = -.45 * k; this.arms([.25, -.75, .8], [-.05, -.45, 1], [-.25, -.75, .8], [.05, -.45, 1]); if (run < .3) { this.leg('L', .75, 1.1, .16); this.leg('R', .1, .7, .16); } rate = 36; }
    else if (act === 'dead') { // 被炸倒：往後翻飛一小段再躺平，復活前縮小消失
      const k = clamp(T0 / .42), up = sin(PI * k), w = t * 17 * (1 - k); tilt = -PI / 2 * ease(clamp(T0 / .3)); ground = false; this.arms([1, -.2 + .6 * up, .15 + .3 * sin(w) * up], [.9, -.25 + up, .1], [-1, -.2 + .6 * up, .15 + .3 * cos(w) * up], [-.9, -.25 + up, .1]); this.leg('L', .16 + .8 * up, .22 + .9 * up, .24); this.leg('R', .1 + .6 * up, .12 + 1 * up, .24); H[0] = .15; H[1] = sin(t * 2.4) * .12; lift = 0; rate = 24; this.hop = up * .75; }
    else if (act === 'cheer') { const j = abs(sin(t * 5.2)); lift = j * .32; this.arms([.45, 1, .1], [.1 + .3 * sin(t * 10), 1, .1], [-.45, 1, .1], [-.1 + .3 * sin(t * 10), 1, .1]); this.leg('L', .15 + .3 * j, .3 + .5 * j, .14); this.leg('R', -.1 + .2 * j, .3 + .5 * j, .14); H[0] = -.25; }
    else if (act === 'sad') { L[0] = .42; H[0] = .45; H[1] = sin(t * 1.6) * .25; this.arms([.2, -1, .35], [.05, -1, .4], [-.2, -1, .35], [-.05, -1, .4]); this.leg('L', .2, .3); this.leg('R', .1, .25); }
    if (act !== 'dead') this.hop = 0;
    const k = this.first ? 1 : 1 - Math.exp(-rate * dt); for (const n of LIMB) this.dir[n].lerp(this.want[n], k).normalize(); for (let i = 0; i < 3; i++) { this.lean[i] += (L[i] - this.lean[i]) * k; this.head[i] += (H[i] - this.head[i]) * k; } this.lift += (lift - this.lift) * k; this.tilt += (tilt - this.tilt) * (this.first ? 1 : 1 - Math.exp(-(act === 'dead' ? 16 : 40) * dt)); this.aim += (aim - this.aim) * k; this.kick += (kick - this.kick) * k; this.first = false;
    this.pose(ground); const lie = clamp(-this.tilt / (PI / 2)); this.pivot.rotation.x = this.tilt; this.pivot.position.set(0, lie * .17 + this.hop, lie * .7);
    const gone = act === 'dead' ? 1 - ease(clamp((T0 - (RULE.dead - .35)) / .35)) : 1; this.pivot.scale.setScalar(max(.001, gone));
    const back = min(1.1, this.sp * .16) + lie * .2; for (const q of this.soft) q.o.quaternion.copy(q.q).multiply(qa.setFromEuler(eu.set(back * q.k + sin(t * 7 + q.k * 9) * .05 * (run + .3), 0, 0)));
    // 復活無敵：整個人發亮並閃爍
    const safe = a.safe > 0 && act !== 'dead' && !mood; this.U.glow.value = safe ? .55 + .45 * sin(t * 22) : 0; this.pivot.visible = gone > .01 && !(safe && (t * 8 % 1) < .28);
  }
  pose(ground) {
    const B = this.bones, l = this.lean, D = this.dir; B.spine.rotation.set(l[0] * .5, l[1] * .5, l[2] * .5); B.chest.rotation.set(l[0] * .5, l[1] * .5, l[2] * .5); B.head.rotation.set(...this.head);
    qb.setFromEuler(B.spine.rotation).multiply(qa.setFromEuler(B.chest.rotation)); CHAIN.forEach((names, i) => { const Q = i < 2 ? qb : QI; qc.copy(Q); for (const n of names) { qd.setFromUnitVectors(this.rest[n], D[n]).premultiply(Q); B[n].quaternion.copy(qe.copy(qc).invert()).multiply(qd); qc.copy(qd); } });
    const foot = s => this.len['upperLeg' + s] * D['upperLeg' + s].y + this.len['lowerLeg' + s] * D['lowerLeg' + s].y - .085, y = ground ? this.legOff - min(foot('L'), foot('R')) : this.legOff + .5; this.hy = this.hy === undefined ? y : this.hy + (y - this.hy) * .5; B.hips.position.set(0, this.hy + this.lift, 0);
  }
  /** 算出手的位置與筒子方向；要在 group 的位置設好之後呼叫 */
  grip() {
    this.group.updateMatrixWorld(true); const n = this.rest.handR, h = this.bones.handR; this.hand.set(n.x, n.y, n.z).multiplyScalar(this.len.handR * .55).applyMatrix4(h.matrixWorld);
    const e = 1.02 * (1 - this.aim) + this.kick * .7; va.set(-.12 * (1 - this.aim), sin(e), cos(e)).normalize(); this.tube.copy(va).transformDirection(this.pivot.matrixWorld); return this;
  }
  dispose() { this.skeleton.dispose(); for (const k in this.mats) this.mats[k].dispose(); }
}
/** 把擺好姿勢的角色壓成不會動的幾何（高地上的人群用） */
export function freeze(o) {
  o.group.updateMatrixWorld(true); const v = new T.Vector3(), out = {}; for (const m of o.lods[0]) { const s = m.geometry, g = new T.BufferGeometry(), P = s.attributes.position, a = new Float32Array(P.count * 3); m.skeleton.update(); for (let i = 0; i < P.count; i++) { v.fromBufferAttribute(P, i); m.applyBoneTransform(i, v); v.applyMatrix4(m.matrixWorld); v.toArray(a, i * 3); } g.setAttribute('position', new T.BufferAttribute(a, 3)); g.setAttribute('uv', s.attributes.uv.clone()); g.setAttribute('color', s.attributes.color.clone()); g.setIndex(s.index); g.computeVertexNormals(); out[m.material === o.mats.face ? 'face' : 'body'] = g; } return out;
}
