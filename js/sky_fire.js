// 天空遠景煙火：從高地上放煙火的人那裡升空，純裝飾、沒有聲音（sound.js 會讀 u.t、u.at 配音）。只有一個點雲，位置全在著色器裡算。
import * as T from 'three';

const N = 150, MAX = 6, UP = 1.05, LIFE = 2.6, COL = [['#ff2a1a', '#ff8a3a'], ['#ffd870', '#fff4cc'], ['#22d06a', '#a8ffb0'], ['#3a7cff', '#a8d0ff'], ['#b04aff', '#f0b8ff'], ['#ff3a8a', '#ffc0dc'], ['#ff7a1a', '#ffe08a']];
// 自己的亂數：不動用 Math.random，測試固定種子時對局才不會被影響
let seed = Date.now() | 0; const rnd = () => { seed = seed + 0x6d2b79f5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const R = (a, b) => a + rnd() * (b - a);

export class SkyFire {
  /** from＝高地上放煙火的位置 */
  constructor(scene, from) {
    this.from = from; const n = N * MAX, dir = new Float32Array(n * 3), k = new Float32Array(n * 2), v = new T.Vector3();
    for (let i = 0; i < n; i++) { const j = i % N; v.randomDirection().multiplyScalar(j % 5 ? R(.86, 1) : R(.3, .55)).toArray(dir, i * 3); k[i * 2] = Math.floor(i / N); k[i * 2 + 1] = j / N; }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(dir, 3)); g.setAttribute('k', new T.BufferAttribute(k, 2)); const each = f => Array.from({ length: MAX }, f);
    this.u = { at: { value: each(() => new T.Vector4(0, 0, 0, 1)) }, src: { value: each(() => new T.Vector3()) }, t: { value: each(() => 99) }, a: { value: each(() => new T.Color()) }, b: { value: each(() => new T.Color()) }, px: { value: 1 } };
    this.m = new T.Points(g, new T.ShaderMaterial({ uniforms: this.u, transparent: true, depthWrite: false, fog: false, blending: T.AdditiveBlending,
      vertexShader: `uniform vec4 at[${MAX}];uniform vec3 src[${MAX}];uniform float t[${MAX}];uniform vec3 a[${MAX}],b[${MAX}];uniform float px;attribute vec2 k;varying vec4 c;
void main(){int i=int(k.x+.5);float s=t[i],r=k.y;vec3 p=at[i].xyz;float q,z;
if(s<0.){float l=clamp(1.+s/${UP.toFixed(2)}-r*.3,0.,1.);p=mix(src[i],p,1.-pow(1.-l,1.7));p.x+=sin(r*90.)*.12*r;q=step(r,.5)*(1.-r*2.);c.rgb=mix(vec3(1.,.9,.6),a[i],r);z=.55;}
else{p+=position*at[i].w*(1.-exp(-3.*s));p.y-=.7*s*s;float e=s/${LIFE.toFixed(1)};q=pow(max(0.,1.-e),1.3)*(1.-.6*step(.5,e)*step(.5,fract(r*37.+s*7.)));c.rgb=mix(b[i],a[i],smoothstep(0.,.3,e+r*.12));z=.95;}
c.a=min(1.,q*1.6)*(s<0.?1.:.3+.7*smoothstep(0.,.3,s));vec4 m=modelViewMatrix*vec4(p,1.);gl_Position=projectionMatrix*m;gl_PointSize=q>.01?max(2.,z*px/-m.z):0.;}`,
      fragmentShader: `varying vec4 c;void main(){float d=length(gl_PointCoord-.5)*2.,g=max(0.,1.-d);gl_FragColor=vec4((c.rgb*g*g*1.4+vec3(.35)*pow(g,7.))*c.a,1.);
#include <colorspace_fragment>
}` })); this.m.name = 'sky_fire'; this.m.frustumCulled = false; this.m.visible = false; this.m.renderOrder = -4; this.wait = .4; this.max = MAX; this.flash = new T.Color(0, 0, 0); scene.add(this.m);
  }
  /** 在鏡頭看得到的方向附近放一發 */
  fire(yaw) {
    const i = this.u.t.value.findIndex(t => t > LIFE); if (i < 0) return; const near = this.from.filter(p => Math.cos(Math.atan2(p.x, p.z) - yaw) > .45), L = near.length && rnd() < .85 ? near : this.from, p = L[rnd() * L.length | 0], c = COL[rnd() * COL.length | 0], out = R(1.15, 1.5);
    this.u.src.value[i].set(p.x, p.y + 1.6, p.z); this.u.at.value[i].set(p.x * out + R(-5, 5), R(15, 25), p.z * out + R(-5, 5), R(4.5, 7.5)); this.u.t.value[i] = -UP; this.u.a.value[i].set(c[0]); this.u.b.value[i].set(c[1]);
  }
  /** yaw＝鏡頭朝向；max＝同時最多幾發，0＝關掉 */
  update(dt, yaw, max, px) {
    this.u.px.value = px; const t = this.u.t.value; let on = 0; this.flash.setRGB(0, 0, 0); for (let i = 0; i < MAX; i++) if (t[i] <= LIFE) { t[i] += dt; on++; if (t[i] > 0) this.flash.lerp(this.u.a.value[i], .5 * Math.exp(-3 * t[i])); }
    if (max && (this.wait -= dt) <= 0) { this.wait = R(.35, 1.9); if (on < max) { this.fire(yaw); on++; } } this.m.visible = on > 0;
  }
}
