// 特效：全部是實例化或點雲，沒在用的不畫。不管幾個人、幾發煙火，繪製次數都固定。只讀 frame，不改規則。
import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MAT, tinted } from './view_assets.js';
import { crate, tint, reflect, EDGE } from './map.js';
import { ARENA, ROCKET, BOX, GIFT, HUMAN, colorOf, groundY } from './config.js';

const { sin, cos, PI, random, min, max, abs, exp } = Math, R = (a, b) => a + random() * (b - a), clamp = (v, a = 0, b = 1) => min(b, max(a, v));
const M = new T.Matrix4(), Q = new T.Quaternion(), V = new T.Vector3(), S = new T.Vector3(), C = new T.Color(), PC = new T.Color(), E = new T.Euler(), Y = new T.Vector3(0, 1, 0), WHITE = new T.Color('#fff6dc'), GOLD = new T.Color('#ffc040');
export const BUFF_COL = { big: '#ff9a1c', fast: '#2fe6ff', triple: '#d070ff' };
/** 加法混色疊很多層會變白，所以先把顏色調得更純；白、灰這種本來就沒顏色的不動 */
const pure = (o, c) => { o.set(c); const m = min(o.r, o.g, o.b), x = max(o.r, o.g, o.b); if (m < x * .7) { const k = m * .92; o.r -= k; o.g -= k; o.b -= k; const g = max(o.r, o.g, o.b); o.multiplyScalar(max(.75, x) / g); } return o; };
const OUT = '\n#include <colorspace_fragment>\n', GLOWY = { transparent: true, depthWrite: false, fog: false, blending: T.AdditiveBlending };

/** 每幀重新填的實例；extra＝每個實例多帶四個數值 k */
class Fill {
  constructor(scene, name, geo, mat, cap, { order = 0, color = true, extra = false, shadow = false } = {}) {
    if (extra) { this.k = new T.InstancedBufferAttribute(new Float32Array(cap * 4), 4).setUsage(T.DynamicDrawUsage); geo.setAttribute('k', this.k); }
    const m = this.m = new T.InstancedMesh(geo, mat, cap); m.name = name; m.frustumCulled = false; m.renderOrder = order; m.castShadow = shadow; m.instanceMatrix.setUsage(T.DynamicDrawUsage); if (color) { m.setColorAt(0, C.set('#fff')); m.instanceColor.setUsage(T.DynamicDrawUsage); } this.cap = cap; this.n = 0; m.count = 0; m.visible = false; scene.add(m);
  }
  begin() { this.n = 0; }
  put(m, c, a = 0, b = 0, d = 0, e = 0) { if (this.n >= this.cap) return; this.m.setMatrixAt(this.n, m); if (c) this.m.setColorAt(this.n, c); if (this.k) this.k.setXYZW(this.n, a, b, d, e); this.n++; }
  end() { const n = this.n; this.m.count = n; this.m.visible = n > 0; if (!n) return; this.m.instanceMatrix.needsUpdate = true; if (this.m.instanceColor) this.m.instanceColor.needsUpdate = true; if (this.k) this.k.needsUpdate = true; }
}
/** 發光的點：火花、煙火頭、槍口火光、強化的光點全部共用一個點雲 */
class Dots {
  constructor(scene, cap = 1400) {
    this.cap = cap; this.n = 0; this.L = []; this.pool = []; this.px = { value: 400 }; const g = new T.BufferGeometry(), at = n => new T.BufferAttribute(new Float32Array(cap * n), n).setUsage(T.DynamicDrawUsage); g.setAttribute('position', this.p = at(3)); g.setAttribute('size', this.s = at(1)); g.setAttribute('col', this.c = at(4));
    this.m = new T.Points(g, new T.ShaderMaterial({ ...GLOWY, uniforms: { px: this.px }, vertexShader: 'uniform float px;attribute float size;attribute vec4 col;varying vec4 c;void main(){c=col;vec4 m=modelViewMatrix*vec4(position,1.);gl_Position=projectionMatrix*m;gl_PointSize=clamp(size*px/-m.z,1.5,px*.7);}', fragmentShader: `varying vec4 c;void main(){float g=max(0.,1.-length(gl_PointCoord-.5)*2.);gl_FragColor=vec4(c.rgb*g*g*1.35+vec3(c.a)*pow(g,7.)*.75,1.);${OUT}}` }));
    this.m.name = 'fx_dots'; this.m.frustumCulled = false; this.m.renderOrder = 6; scene.add(this.m);
  }
  /** 這一幀畫一點；k＝亮度、w＝中心多白 */
  put(x, y, z, s, c, k = 1, w = .6) { const i = this.n; if (i >= this.cap) return; this.p.setXYZ(i, x, y, z); this.s.setX(i, s); this.c.setXYZW(i, c.r * k, c.g * k, c.b * k, w * k); this.n++; }
  /** 會自己飛的火花 */
  add(x, y, z, vx, vy, vz, life, s, c, g = 6, drag = 1.5) { if (this.L.length > this.cap * .7) return; const p = this.pool.pop() || { c: new T.Color() }; p.x = x; p.y = y; p.z = z; p.vx = vx; p.vy = vy; p.vz = vz; p.life = life; p.t = 0; p.s = s; p.c.copy(c); p.g = g; p.drag = drag; this.L.push(p); }
  step(dt) { const L = this.L; for (let i = L.length - 1; i >= 0; i--) { const p = L[i]; if ((p.t += dt) >= p.life) { this.pool.push(p); L[i] = L[L.length - 1]; L.pop(); continue; } const d = max(0, 1 - p.drag * dt); p.vx *= d; p.vz *= d; p.vy = p.vy * d - p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; if (p.y < .05) { p.y = .05; p.vy *= -.3; } const f = 1 - p.t / p.life; this.put(p.x, p.y, p.z, p.s * (.4 + .6 * f), p.c, f, .5); } }
  end() { this.m.geometry.setDrawRange(0, this.n); this.m.visible = this.n > 0; if (this.n) for (const [a, k] of [[this.p, 3], [this.s, 1], [this.c, 4]]) { a.clearUpdateRanges(); a.addUpdateRange(0, this.n * k); a.needsUpdate = true; } this.n = 0; }
}
/** 彩色拖尾：面向鏡頭的帶子，尾巴漸細漸淡；煙火沒了還會留一下 */
class Trails {
  constructor(scene, cap = 60, N = 22) {
    this.cap = cap; this.N = N; this.life = .42; this.L = Array.from({ length: cap }, () => ({ id: null, p: new Float32Array(N * 4), n: 0, k: 1, c: new T.Color(), live: false })); const g = this.g = new T.BufferGeometry(), I = []; for (let k = 0; k < cap; k++) for (let i = 0; i < N - 1; i++) { const a = (k * N + i) * 2; I.push(a, a + 1, a + 2, a + 2, a + 1, a + 3); }
    g.setIndex(I); const at = n => new T.BufferAttribute(new Float32Array(cap * N * 2 * n), n).setUsage(T.DynamicDrawUsage); g.setAttribute('position', this.pos = at(3)); g.setAttribute('uv', this.uv = at(2)); g.setAttribute('col', this.col = at(3)); this.a = new T.Vector3(); this.b = new T.Vector3();
    this.m = new T.Mesh(g, new T.ShaderMaterial({ ...GLOWY, side: T.DoubleSide, vertexShader: 'attribute vec3 col;varying vec3 c;varying vec2 u;void main(){u=uv;c=col;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: `varying vec3 c;varying vec2 u;void main(){float e=max(0.,1.-abs(u.x)),f=u.y;gl_FragColor=vec4(c*e*f*1.5+vec3(1.,.9,.7)*pow(e,3.)*f*f*.8,1.);${OUT}}` })); this.m.name = 'fx_trail'; this.m.frustumCulled = false; this.m.renderOrder = 3; this.m.visible = false; scene.add(this.m);
  }
  push(id, x, y, z, t, k, c) { let s = this.L.find(s => s.id === id); if (!s) { s = this.L.find(s => s.id === null); if (!s) return; s.id = id; s.n = 0; s.c.copy(c); } s.live = true; s.k = k; const p = s.p; if (s.n > 1 && t - p[(s.n - 2) * 4 + 3] < .02) s.n--; else if (s.n === this.N) { p.copyWithin(0, 4); s.n--; } p.set([x, y, z, t], s.n * 4); s.n++; }
  update(cam, t) {
    const P = this.pos.array, U = this.uv.array, K = this.col.array, N = this.N; let k = 0; for (const s of this.L) {
      if (s.id === null) continue; const p = s.p; let cut = 0; while (cut < s.n && t - p[cut * 4 + 3] > this.life) cut++; if (cut) { p.copyWithin(0, cut * 4, s.n * 4); s.n -= cut; } if (!s.live && s.n < 2) { s.id = null; continue; } s.live = false; if (s.n < 2) continue;
      for (let i = 0; i < N; i++) { const j = min(i, s.n - 1), o = j * 4, a = max(0, j - 1) * 4, b = min(s.n - 1, j + 1) * 4, f = max(0, 1 - (t - p[o + 3]) / this.life), w = (.05 + .2 * f) * s.k, q = (k * N + i) * 2; this.a.set(p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]); this.b.set(cam.position.x - p[o], cam.position.y - p[o + 1], cam.position.z - p[o + 2]); this.a.cross(this.b).normalize().multiplyScalar(w); for (let e = 0; e < 2; e++) { const d = e ? -1 : 1, v = (q + e) * 3; P[v] = p[o] + this.a.x * d; P[v + 1] = p[o + 1] + this.a.y * d; P[v + 2] = p[o + 2] + this.a.z * d; K[v] = s.c.r; K[v + 1] = s.c.g; K[v + 2] = s.c.b; U[(q + e) * 2] = d; U[(q + e) * 2 + 1] = f; } } k++;
    }
    this.m.visible = k > 0; this.g.setDrawRange(0, k * (N - 1) * 6); if (k) for (const [a, n] of [[this.pos, 6], [this.uv, 4], [this.col, 6]]) { a.clearUpdateRanges(); a.addUpdateRange(0, k * N * n); a.needsUpdate = true; }
  }
  clear() { for (const s of this.L) { s.id = null; s.n = 0; s.live = false; } this.m.visible = false; }
}
/* ---------- 爆炸：火花往外炸到半徑 r 為止，位置全在著色器裡算 ---------- */
const BN = 180, BM = 24, BLIFE = 1.05;
class Booms {
  constructor(scene) {
    const n = BN * BM, d = new Float32Array(n * 3), k = new Float32Array(n * 4), v = new T.Vector3(); for (let b = 0; b < BM; b++) for (let i = 0; i < BN; i++) { const j = b * BN + i, ray = i / 4 | 0; if (i % 4 === 0) { v.randomDirection(); v.y = v.y * .8 + .12; v.normalize().multiplyScalar(ray % 4 ? R(.9, 1) : R(.45, .75)); } v.toArray(d, j * 3); k.set([b, i % 4 / 4, random(), ray % 7 === 0 ? 1 : 0], j * 4); }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(d, 3)); g.setAttribute('k', new T.BufferAttribute(k, 4)); const each = f => Array.from({ length: BM }, f); this.u = { at: { value: each(() => new T.Vector4(0, -99, 0, 1)) }, col: { value: each(() => new T.Vector4(1, 1, 1, 99)) }, px: { value: 400 } }; this.i = 0; this.L = [];
    this.m = new T.Points(g, new T.ShaderMaterial({ ...GLOWY, uniforms: this.u,
      vertexShader: `uniform vec4 at[${BM}],col[${BM}];uniform float px;attribute vec4 k;varying vec4 c;
void main(){int i=int(k.x+.5);float s=col[i].w-k.y*.07,e=clamp(col[i].w/${BLIFE},0.,1.),r=at[i].w;if(s<0.||e>=1.){gl_Position=vec4(2.,2.,2.,1.);gl_PointSize=0.;c=vec4(0.);return;}
vec3 p=at[i].xyz+position*r*(1.-exp(-7.5*s));p.y-=1.6*s*s;p.y=max(p.y,.08);float q=(1.-e*e)*(1.-k.y*.65)*(1.-.75*step(.5,e)*step(.5,fract(k.z*19.+col[i].w*11.)));
c=vec4(mix(col[i].rgb,vec3(1.,.82,.4),k.w)*q,q*(.12+.88*exp(-11.*s)));vec4 m=modelViewMatrix*vec4(p,1.);gl_Position=projectionMatrix*m;gl_PointSize=max(2.,(.42-.22*k.y)*(.7+.3*sqrt(r/2.5))*px/-m.z);}`,
      fragmentShader: `varying vec4 c;void main(){float g=max(0.,1.-length(gl_PointCoord-.5)*2.);gl_FragColor=vec4(c.rgb*g*g*1.5+vec3(c.a)*pow(g,7.)*.7,1.);${OUT}}` })); this.m.name = 'fx_boom'; this.m.frustumCulled = false; this.m.renderOrder = 7; this.m.visible = false; scene.add(this.m);
    // 範圍：地上一圈，邊線正好在半徑 r；空中一層薄薄的球
    this.disc = new Fill(scene, 'fx_boom_disc', new T.PlaneGeometry(2, 2).rotateX(-PI / 2), new T.ShaderMaterial({ ...GLOWY, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, vertexShader: 'attribute vec4 k;varying float t;varying vec2 p;varying vec3 c;void main(){t=k.x;c=instanceColor;p=position.xz*1.08;gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(p.x,0.,p.y,1.);}', fragmentShader: `varying float t;varying vec2 p;varying vec3 c;void main(){float r=length(p),g=1.-exp(-14.*t),f=1.-t;float edge=smoothstep(.09,.0,abs(r-g*.97))*f,fill=step(r,g)*(.28+.5*r*r)*f*f;gl_FragColor=vec4(c*(edge*1.6+fill)+vec3(1.,.9,.7)*(edge*.12+exp(-r*r*7.)*.6*exp(-11.*t)),1.);${OUT}}` }), BM, { order: 2, extra: true });
    this.ball = new Fill(scene, 'fx_boom_ball', new T.IcosahedronGeometry(1, 3), new T.ShaderMaterial({ ...GLOWY, vertexShader: 'attribute vec4 k;varying float t,f;varying vec3 c;void main(){t=k.x;c=instanceColor;vec4 m=modelViewMatrix*instanceMatrix*vec4(position,1.);vec3 n=normalize((modelViewMatrix*instanceMatrix*vec4(position,0.)).xyz);f=1.-abs(dot(n,normalize(m.xyz)));gl_Position=projectionMatrix*m;}', fragmentShader: `varying float t,f;varying vec3 c;void main(){float a=max(0.,1.-t);gl_FragColor=vec4(c*(pow(f,2.5)*.9+.12)*a*a+vec3(1.,.9,.7)*exp(-18.*t)*.3,1.);${OUT}}` }), BM, { order: 5, extra: true });
  }
  add(x, y, z, r, color) { pure(C, color); const i = this.i++ % BM; this.u.at.value[i].set(x, y, z, r); this.u.col.value[i].set(C.r, C.g, C.b, 0); this.L.push({ x, y, z, r, t: 0, c: C.clone() }); if (this.L.length > BM) this.L.shift(); }
  update(dt, px) { this.u.px.value = px; let on = false; for (const c of this.u.col.value) if (c.w < BLIFE) { c.w += dt; on = true; } this.m.visible = on; this.disc.begin(); this.ball.begin(); Q.identity(); for (let i = this.L.length - 1; i >= 0; i--) if ((this.L[i].t += dt) > .8) this.L.splice(i, 1); for (const b of this.L) { if (b.y < 5) this.disc.put(M.compose(V.set(b.x, groundY(b.x, b.z) + .06, b.z), Q, S.setScalar(b.r)), b.c, b.t / .8); if (b.t < .4) this.ball.put(M.compose(V.set(b.x, b.y, b.z), Q, S.setScalar(b.r * (1 - exp(-16 * b.t)))), b.c, b.t / .4); } this.disc.end(); this.ball.end(); }
  clear() { this.L.length = 0; for (const c of this.u.col.value) c.w = 99; }
}
/* ---------- 形狀 ---------- */
const mark = (g, v) => g.setAttribute('tint', new T.BufferAttribute(new Float32Array(g.attributes.position.count).fill(v), 1)), join = L => mergeGeometries(L.map(g => g.index ? g.toNonIndexed() : g));
/** 手上的煙火筒：粗短的紅筒、金箍、寬寬一圈玩家的顏色。沿 +y，原點在握的地方 */
function tubeGeo() { const L = [], a = (r, h, y, c, t = 0, r2 = r) => L.push(mark(tint(new T.CylinderGeometry(r2, r, h, 12), c), t).translate(0, y, 0)); a(.1, .62, .12, '#d81a14'); a(.107, .2, .16, '#ffffff', 1); for (const y of [-.18, .03, .29]) a(.115, .035, y, '#ffc23c'); a(.115, .07, .42, '#ffc23c', 0, .125); a(.088, .02, .457, '#2a1010'); return join(L); }
/** 飛行中的煙火：頭朝 +z，圓錐頭和尾翼是玩家的顏色 */
function rocketGeo() { const L = [], a = (g, c, t = 0) => L.push(mark(tint(g, c), t)); a(new T.CylinderGeometry(.15, .15, .5, 12), '#e01c14'); a(new T.CylinderGeometry(.157, .157, .16, 12).translate(0, -.02, 0), '#ffffff', 1); for (const y of [-.23, .23]) a(new T.CylinderGeometry(.165, .165, .04, 12).translate(0, y, 0), '#ffc83c'); a(new T.ConeGeometry(.2, .34, 12).translate(0, .42, 0), '#ffffff', 1); for (let i = 0; i < 4; i++) a(new T.BoxGeometry(.17, .22, .03).translate(.2, -.2, 0).rotateY(i * PI / 2), '#ffffff', 1); return join(L).rotateX(PI / 2); }
/** 玩家放的箱子：淺木色，和地圖上深紅色的分得出來；中間一條緞帶是玩家的顏色 */
function boxGeos() { const w = BOX.hx * 2, d = BOX.hz * 2, h = BOX.h, L = crate(w, h, d, '#ffe2b0', '#b87a48'), wood = mergeGeometries(L.filter(q => q[0] === 'wood').map(q => q[1])), P = L.filter(q => q[0] === 'paint').map(q => mark(q[1], 0)); for (const [a, b, c] of [[w * .22, h + .015, d + .015], [w + .015, h * .2, d + .015]]) P.push(mark(tint(new T.BoxGeometry(a, b, c), '#ffffff'), 1).translate(0, h / 2, 0)); return [wood, join(P)]; }

export class Fx {
  constructor(scene, map) {
    this.map = map; this.t = 0; this.shake = 0; this.low = false; this.at = new T.Vector3(); this.dots = new Dots(scene); this.trails = new Trails(scene); this.booms = new Booms(scene); this.seen = new Map(); this.junk = []; this.warn = null;
    const lit = () => tinted(new T.MeshLambertMaterial({ vertexColors: true })), [wood, trim] = boxGeos(), I = 'gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);', VS = p => `attribute vec4 k;varying vec4 q;varying vec2 p;varying vec3 c;void main(){q=k;c=instanceColor;p=${p};${I}}`, HEAD = 'uniform float t;varying vec4 q;varying vec2 p;varying vec3 c;';
    this.tube = new Fill(scene, 'fx_tube', tubeGeo(), lit(), 64); this.rocket = new Fill(scene, 'fx_rocket', rocketGeo(), tinted(new T.MeshBasicMaterial({ vertexColors: true, toneMapped: false, fog: false })), 64);
    this.boxA = new Fill(scene, 'fx_box', wood, MAT.wood, 24, { color: false, shadow: true }); this.boxB = new Fill(scene, 'fx_box_trim', trim, lit(), 24, { shadow: true }); this.boxA.m.receiveShadow = this.boxB.m.receiveShadow = true; this.plank = new Fill(scene, 'fx_plank', tint(new T.BoxGeometry(.5, .07, .14), '#ffffff'), new T.MeshLambertMaterial(), 90);
    const po = { transparent: true, depthWrite: false, fog: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }, time = () => ({ t: { value: 0 } });
    // 腳下的圓圈。k＝(是不是自己, 強化剩餘比例, 強化種類)：自己多一圈白線和朝前的箭頭，外圈是強化倒數
    this.ring = new Fill(scene, 'fx_ring', new T.PlaneGeometry(1, 1).rotateX(-PI / 2), new T.ShaderMaterial({ ...po, uniforms: time(), vertexShader: VS('uv*2.-1.'), fragmentShader: `${HEAD}
void main(){float r=length(p),a=smoothstep(.055,.03,abs(r-.62)),al=max(smoothstep(.075,.05,abs(r-.62))*.95,.34*smoothstep(.66,.2,r));vec3 o=mix(vec3(.02,.01,.03),c*1.15,a);
if(q.x>.5){float s=smoothstep(.03,.0,abs(p.x)*.8-(.98-p.y)*.55)*step(.74,p.y)*step(p.y,.98),l=smoothstep(.03,.015,abs(r-.52)),m=max(s,l*.9);o=mix(o,vec3(1.,.96,.8),m);al=max(al,m);}
if(q.y>0.){vec3 e=q.z<1.5?vec3(1.,.55,.08):q.z<2.5?vec3(.1,.85,1.):vec3(.8,.35,1.);float n=fract(atan(p.x,p.y)/6.28318+.5),m=smoothstep(.06,.035,abs(r-.8))*step(n,q.y);o=mix(o,e*1.2,m);al=max(al,m);}
gl_FragColor=vec4(o,al);${OUT}}` }), 24, { order: 1, extra: true });
    this.blob = new Fill(scene, 'fx_blob', new T.PlaneGeometry(1, 1).rotateX(-PI / 2), new T.ShaderMaterial({ ...po, vertexShader: `varying vec2 p;void main(){p=uv*2.-1.;${I}}`, fragmentShader: 'varying vec2 p;void main(){float r=max(0.,1.-length(p));gl_FragColor=vec4(.02,.01,.03,.55*r*(2.-r));}' }), 96, { color: false });
    // 強化的光罩：貼身一圈往上飄的光；無敵是金白色的。k＝(種類, 亮度)
    this.aura = new Fill(scene, 'fx_aura', new T.CylinderGeometry(.62, .5, 1.7, 18, 1, true).translate(0, .85, 0), new T.ShaderMaterial({ ...GLOWY, side: T.DoubleSide, uniforms: time(), vertexShader: VS('uv'), fragmentShader: `${HEAD}void main(){float s=q.x>1.5&&q.x<2.5?3.2:1.1,w=.5+.5*sin(p.x*50.27+sin(p.y*5.+t*3.)*(q.x<1.5?1.3:.2)),b=pow(w,q.x<1.5?2.:6.),y=fract(p.y*1.5-t*s+floor(p.x*8.)*.37);float a=pow(1.-p.y,1.4)*(.18+.6*b*(.4+.6*y));gl_FragColor=vec4(c*a*q.y,1.);${OUT}}` }), 44, { order: 4, extra: true });
    // 瞄準：煙火是一條直線範圍、盡頭是爆炸圓；經過橋的那段跟著橋面拱起來。k＝(0 線 1 圓, 寬, 長)
    this.lane = new Fill(scene, 'fx_aim', new T.PlaneGeometry(1, 1, 4, 48).rotateX(-PI / 2), new T.ShaderMaterial({ ...po, polygonOffsetFactor: -5, polygonOffsetUnits: -5, uniforms: time(), vertexShader: VS('uv').replace(I, `vec4 w=modelMatrix*instanceMatrix*vec4(position,1.);if(abs(w.x)<${EDGE.deck.toFixed(2)}&&abs(w.z)<${ARENA.river.toFixed(1)})w.y+=${ARENA.arch.toFixed(2)}*cos(w.z/${ARENA.river.toFixed(1)}*1.5708)+.04;gl_Position=projectionMatrix*viewMatrix*w;`), fragmentShader: `${HEAD}void main(){float a;vec3 o=c;if(q.x<.5){float x=abs(p.x*2.-1.)*q.y*.5,l=p.y*q.z,e=smoothstep(.09,.045,q.y*.5-x),v=smoothstep(.12,.0,abs(fract((l+x*.7)*.5-t*1.6)-.5)-.09);a=max(max(.5,e*.95),v*.8)*smoothstep(0.,.8,l);o=mix(c*1.15,vec3(1.,.97,.9),e*.6+v*.2);}else{float r=length(p*2.-1.),e=smoothstep(.05,.02,abs(r-.965));if(r>1.)discard;a=max(.34,e*.95);o=mix(c*1.15,vec3(1.,.97,.9),e*.6);}gl_FragColor=vec4(o,a);${OUT}}` }), 8, { order: 2, extra: true });
    const g = new T.BoxGeometry(BOX.hx * 2, BOX.h, BOX.hz * 2).translate(0, BOX.h / 2, 0), gm = { transparent: true, depthWrite: false, fog: false, toneMapped: false }; this.ghost = new T.Group(); this.ghost.name = 'fx_ghost'; this.ghost.add(new T.Mesh(g, new T.MeshBasicMaterial({ ...gm, opacity: .42 })), new T.LineSegments(new T.EdgesGeometry(g), new T.LineBasicMaterial({ ...gm, opacity: .95 }))); this.ghost.visible = false; for (const m of this.ghost.children) m.renderOrder = 6; scene.add(this.ghost);
    this.fills = [this.tube, this.rocket, this.boxA, this.boxB, this.plank, this.ring, this.aura, this.lane];
  }
  aim(o) { this.warn = o || null; }
  clear() { this.trails.clear(); this.booms.clear(); this.dots.L.length = 0; this.junk.length = 0; this.seen.clear(); this.warn = this.show = null; this.shake = 0; }
  boom(x, y, z, r, color, near = 1) { this.booms.add(x, y, z, r, color); reflect(this.map, x, z, r, color); this.shake = max(this.shake, near * min(1.3, .55 + r * .12)); const c = pure(new T.Color(), color), n = this.low ? 5 : 12; for (let i = 0; i < n; i++) { const a = R(0, 2 * PI), v = R(.5, 1.6) * r; this.dots.add(x, y, z, cos(a) * v, R(1, 5), sin(a) * v, R(.5, 1), R(.1, .2), i % 3 ? c : GOLD, 8, 1.2); } }
  /** 結算時在場地上空連放幾發；bang(秒) 給音效用 */
  finale(n = 6, bang) { this.show = { n, t: 0, bang }; }
  burst(x, y, z, c, n, v, s = .16, g = 5) { for (let i = 0; i < (this.low ? n / 2 : n); i++) { V.randomDirection(); this.dots.add(x, y, z, V.x * v, abs(V.y) * v + .8, V.z * v, R(.35, .8), s * R(.6, 1.3), i % 4 ? c : WHITE, g); } }
  events(L, actors) {
    for (const e of L) {
      const o = e.id !== undefined ? actors.get(e.id) : null, p = o?.group.position, c = new T.Color(o?.a ? colorOf(o.a) : '#ffc040');
      if (e.t === 'boom') this.boom(e.x, e.y, e.z, e.r, e.color, clamp(1.25 - Math.hypot(e.x - this.at.x, e.z - this.at.z) / 14));
      else if (e.t === 'boxbreak') { for (let i = 0; i < 12; i++) this.junk.push({ x: e.x + R(-.5, .5), y: R(.2, 1.2), z: e.z + R(-.4, .4), vx: R(-3.4, 3.4), vy: R(2, 6), vz: R(-3.4, 3.4), rx: R(0, 6), ry: R(0, 6), wx: R(-12, 12), wy: R(-9, 9), t: 0, s: R(.7, 1.3), c: new T.Color(['#d9a066', '#b97a44', '#8a4a24'][i % 3]) }); this.burst(e.x, .7, e.z, GOLD, 18, 4); this.junk.splice(0, max(0, this.junk.length - 90)); }
      else if (e.t === 'boxput') for (let i = 0; i < 16; i++) { const a = i / 16 * 2 * PI; this.dots.add(e.x + cos(a) * .7, .12, e.z + sin(a) * .5, cos(a) * 2.2, .5, sin(a) * 2.2, .4, .22, GOLD, 1, 4); }
      else if (p && e.t === 'hit') this.burst(p.x, p.y + 1, p.z, GOLD, 26, 5, .2);
      else if (p && e.t === 'spawn') for (let i = 0; i < 34; i++) { const a = R(0, 2 * PI), r = R(.4, .7); this.dots.add(p.x + cos(a) * r, p.y + R(0, .4), p.z + sin(a) * r, 0, R(2, 5), 0, R(.4, .9), R(.12, .24), i % 3 ? c : WHITE, 0, .5); }
      else if (p && e.t === 'pick') this.burst(p.x, p.y + 1, p.z, c.set(BUFF_COL[e.buff] || '#ffc040'), 34, 4.5, .24, 3);
    }
  }
  /** actors＝View 的角色表；at＝鏡頭跟著的位置；shadow＝有沒有開即時陰影 */
  update(dt, cam, frame, actors, me, at, px, shadow) {
    this.t += dt; const t = this.t; this.at.copy(at); this.shake = max(0, this.shake - dt * 3); this.dots.px.value = px; for (const f of [this.ring, this.aura, this.lane]) f.m.material.uniforms.t.value = t; if (frame?.events) this.events(frame.events, actors);
    if (this.show && (this.show.t -= dt) <= 0) { const a = R(0, 6.3), d = R(4, 10); this.booms.add(at.x + cos(a) * d, R(6, 10), at.z + sin(a) * d, R(2.6, 4), ['#ff3b30', '#ffd21f', '#2f7bff', '#2ecc52', '#ff5fb0'][random() * 5 | 0]); this.show.bang?.(.3); this.show.t = R(.18, .5); if (--this.show.n <= 0) this.show = null; }
    for (const f of this.fills) f.begin(); this.blob.begin(); for (const o of actors.values()) this.person(o, me, t, shadow);
    this.fly(frame, t); this.crates(dt, frame); this.scrap(dt); this.dots.step(dt); this.target(actors.get(me)); for (const f of this.fills) f.end(); this.trails.update(cam, t); this.booms.update(dt, px); this.dots.end();
  }
  person(o, me, t, shadow) {
    const a = o.a, p = o.group.position; if (!a) return; const c = (o.tc ||= new T.Color()).set(colorOf(a)), dead = a.act === 'dead', kind = { big: 1, fast: 2, triple: 3 }[a.buff] || 0, g = groundY(p.x, p.z) + .035, mine = a.id === me, left = a.buffT ?? GIFT.time;
    if (!dead) { const s = mine ? 2.05 : 1.75, slope = abs(p.x) < 2.6 && abs(p.z) < 3 ? .06 : 0; Q.setFromAxisAngle(Y, mine ? o.group.rotation.y + PI : 0); this.ring.put(M.compose(V.set(p.x, g + slope, p.z), Q, S.set(s, 1, s)), c, mine ? 1 : 0, kind ? clamp(left / GIFT.time) : 0, kind); }
    if (!o.group.visible) return; if (!shadow || dead) this.blob.put(M.compose(V.set(p.x, g, p.z), Q.identity(), S.setScalar(dead ? 1.7 : 1.3))); if (dead) return;
    // 煙火筒：變大時整支變粗、三發時並排三支
    if (o.pivot.visible) {
      const h = o.hand, e = pure(PC, c), u = o.tube, k = o.k * (kind === 1 ? 1.65 : 1) * (kind === 3 ? .82 : 1), wy = o.group.rotation.y, sx = cos(wy), sz = -sin(wy); Q.setFromUnitVectors(Y, u); for (const i of kind === 3 ? [-1, 0, 1] : [0]) this.tube.put(M.compose(V.set(h.x + sx * i * .19, h.y, h.z + sz * i * .19), Q, S.setScalar(k)), c);
      const tip = (kind === 1 ? .8 : .5) * o.k, tx = h.x + u.x * tip, ty = h.y + u.y * tip, tz = h.z + u.z * tip;
      if (a.act === 'windup') { const q = clamp(a.actT / ROCKET.windup); this.dots.put(tx, ty, tz, (.35 + 1.1 * q + .12 * sin(t * 70)) * (kind === 1 ? 1.7 : 1), e, .7 + q * .6, .3 + q); for (let i = 0; i < (this.low ? 1 : 3); i++) { V.randomDirection(); this.dots.add(tx, ty, tz, V.x * 2.2 + u.x, V.y * 2.2 + 1.2, V.z * 2.2 + u.z, R(.15, .35), R(.07, .16), i % 2 ? c : GOLD, 5); } }
      if (a.act === 'fire') { if (!o.shot) for (let i = 0; i < 22; i++) { V.randomDirection().multiplyScalar(1.6); const v = R(2, 8); this.dots.add(tx, ty, tz, u.x * v + V.x, u.y * v + V.y + .6, u.z * v + V.z, R(.15, .4), R(.12, .3), i % 2 ? e : GOLD, 3, 3); } this.dots.put(tx, ty, tz, 1.7 * exp(-a.actT * 14), e, 1.2, 1); } o.shot = a.act === 'fire';
    }
    if (a.safe > 0) this.aura.put(M.compose(V.copy(p), Q.identity(), S.set(1.25, 1.15, 1.25)), WHITE, 1, .5 + .2 * sin(t * 14));
    if (kind) {
      const b = C.set(BUFF_COL[a.buff]), w = left < 2 ? (sin(t * 18) > 0 ? 1 : .45) : 1; this.aura.put(M.compose(V.copy(p), Q.identity(), S.setScalar(kind === 1 ? 1.2 : 1)), b, kind, .5 * w);
      if (kind === 1) for (let i = 0; i < 3; i++) { const q = t * 2 + i * 2.094; this.dots.put(p.x + cos(q) * .72, p.y + 1 + .18 * sin(t * 3 + i), p.z + sin(q) * .72, .55 + .1 * sin(t * 9 + i), b, w, .5); }   // 大：三團大光球慢慢繞
      else if (kind === 2) { for (let i = 0; i < 8; i++) for (const e of [0, PI]) { const q = -t * 9 + i * .16 + e, s = 1 - i / 8; this.dots.put(p.x + cos(q) * .7, p.y + (e ? .95 : .45), p.z + sin(q) * .7, .26 * s, b, w * s, .5); } }   // 快：兩道光繞得很快、拖著尾巴
      else for (let i = -1; i < 2; i++) { const r = o.group.rotation.y; this.dots.put(p.x + cos(r) * i * .34, p.y + 1.95 + .06 * sin(t * 5 + i), p.z - sin(r) * i * .34, .42, b, w, .7); }   // 三發：頭上並排三顆
    }
  }
  fly(frame, t) {
    for (const r of frame?.rockets || []) {
      const c = new T.Color(r.color), e = pure(PC, r.color), k = r.big ? GIFT.big : 1, dx = sin(r.yaw), dz = cos(r.yaw); this.rocket.put(M.compose(V.set(r.x, r.y, r.z), Q.setFromEuler(E.set(0, r.yaw, t * 9, 'YXZ')), S.setScalar(k)), c); this.trails.push(r.id, r.x - dx * .3 * k, r.y, r.z - dz * .3 * k, t, k * (r.fast ? 1.25 : 1), e);
      this.dots.put(r.x + dx * .1, r.y, r.z + dz * .1, 1.7 * k, e, .7, 0); this.dots.put(r.x - dx * .32 * k, r.y, r.z - dz * .32 * k, (.7 + .15 * sin(t * 60 + dx * 9)) * k, GOLD, 1, 1); if (!this.low || random() < .4) this.dots.add(r.x - dx * .4 * k, r.y, r.z - dz * .4 * k, R(-1, 1) - dx * 2, R(-.4, 1.2), R(-1, 1) - dz * 2, R(.25, .55), R(.1, .2) * k, random() < .4 ? GOLD : e, 3); this.blob.put(M.compose(V.set(r.x, groundY(r.x, r.z) + .04, r.z), Q.identity(), S.setScalar(.9 * k)));
    }
  }
  crates(dt, frame) {
    const live = new Set(); for (const b of frame?.boxes || []) { live.add(b.id); const q = (this.seen.get(b.id) || 0) + dt; this.seen.set(b.id, q); const k = min(1, q / .16), s = k < 1 ? .3 + .7 * k : 1 + .1 * exp(-(q - .16) * 9) * sin((q - .16) * 30), y = groundY(b.x, b.z) - (abs(b.z) < 3 && abs(b.x) < 2.6 ? .06 : 0); M.compose(V.set(b.x, y, b.z), Q.setFromAxisAngle(Y, b.yaw || 0), S.set(2 - s, s, 2 - s).multiplyScalar(.6 + .4 * k)); this.boxA.put(M); this.boxB.put(M, C.set(b.color)); } for (const id of this.seen.keys()) if (!live.has(id)) this.seen.delete(id);
  }
  scrap(dt) { for (let i = this.junk.length - 1; i >= 0; i--) { const p = this.junk[i]; if ((p.t += dt) > 1.3) { this.junk.splice(i, 1); continue; } p.vy -= 15 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; if (p.y < .06) { p.y = .06; p.vy *= -.3; p.vx *= .6; p.vz *= .6; p.wx *= .4; p.wy *= .4; } p.rx += p.wx * dt; p.ry += p.wy * dt; this.plank.put(M.compose(V.set(p.x, p.y, p.z), Q.setFromEuler(E.set(p.rx, p.ry, 0)), S.setScalar(p.s * min(1, (1.3 - p.t) * 4))), p.c); } }
  /** 瞄準指示：畫在自己前面。強化會一起反映在寬度、圓的大小、幾條線 */
  target(o) {
    const w = this.warn; this.ghost.visible = false; if (!w || !o?.a || o.a.act === 'dead') return; const p = o.group.position, a = o.a, dx = sin(w.yaw), dz = cos(w.yaw), bad = w.ok === false;
    if (w.kind === 'box') { const x = p.x + dx * BOX.dist, z = p.z + dz * BOX.dist; this.ghost.visible = true; this.ghost.position.set(x, groundY(x, z) + .02, z); this.ghost.rotation.y = w.yaw; for (const m of this.ghost.children) m.material.color.set(bad ? '#ff2010' : '#4dff9a'); return; }
    const c = C.set(bad ? '#ff2010' : colorOf(a)).lerp(WHITE, bad ? 0 : .06), big = a.buff === 'big', r = ROCKET.boom * (big ? GIFT.big : 1), n = a.buff === 'triple' ? [-1, 0, 1] : [0], W = (ROCKET.r + HUMAN.r) * 2 * (big ? 1.4 : n.length > 1 ? .75 : 1), L = ROCKET.range, st = ROCKET.start; Q.setFromAxisAngle(Y, w.yaw + PI);
    for (const i of n) { const x = p.x + cos(w.yaw) * i * GIFT.gap, z = p.z - sin(w.yaw) * i * GIFT.gap; this.lane.put(M.compose(V.set(x + dx * (st + L / 2), .075, z + dz * (st + L / 2)), Q, S.set(W, 1, L)), c, 0, W, L); this.lane.put(M.compose(V.set(x + dx * (st + L), .08, z + dz * (st + L)), Q, S.set(r * 2, 1, r * 2)), c, 1); }
  }
  /** 紅包的影子，最後一起送出 */
  shadows(list) { Q.identity(); for (const g of list) this.blob.put(M.compose(V.set(g.x, .04, g.z), Q, S.setScalar(g.r * max(.3, 1 - g.y * .06)))); this.blob.end(); }
}
