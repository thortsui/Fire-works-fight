// 場地：中間低低的河、一座拱橋、兩岸、階梯看台，最高處是一圈房子和放煙火的人。靜態物件依材質合併；遠景的光直接烤進頂點色，不必每格算光。
import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { get, MAT, CROWD } from './view_assets.js';
import { Human, freeze } from './view_actors.js';
import { ARENA, TEAM_COLORS, groundY } from './config.js';

const { sin, cos, PI, min, max, abs, hypot } = Math;
/** 看得到的邊：角色中心走到 hx、hz 為止，身體半徑 .4，所以牆面再往外一點；河岸同理往河裡縮 */
export const EDGE = { x: ARENA.hx + .45, z: ARENA.hz + .45, bank: ARENA.river - .3, deck: ARENA.bridge + .42 };
/** 看台：每階往外 1.3、往上 .5；最上面是平台，房子再往後退，鏡頭退到看台上方也碰不到 */
const STEP = [0, 1.3, 2.6, 3.9, 5.2], RISE = i => .45 + i * .5; export const TOP = RISE(4), HOUSE = 7.6, WATER = -1.15;
/** 夜晚的光：天空偏藍紫、地面被燈籠照得偏暖、主光是暖白，從左前上方來 */
export const LIGHT = { sky: '#c3c4ff', ground: '#c2683c', hemi: 1.6, sun: '#ffe0b4', power: 2.3, dir: new T.Vector3(-.42, .8, .43).normalize() };
const rnd = (s => () => (s = Math.imul(s ^ s >>> 15, 0x2c1b3c6d) + 0x9e3779b9 | 0, (s >>> 0) / 4294967296))(20277);
const M4 = (x, y, z, ry = 0, s = 1) => new T.Matrix4().compose(new T.Vector3(x, y, z), new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), ry), typeof s === 'number' ? new T.Vector3(s, s, s) : new T.Vector3(...s));
const WHITE = new T.Color(1, 1, 1);
export const tint = (g, col) => { const n = g.attributes.position.count, c = new T.Color(col), a = new Float32Array(n * 3); for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3); g.setAttribute('color', new T.BufferAttribute(a, 3)); return g; };
/** 貼圖座標照實際大小鋪，磚塊和木紋才不會被拉長 */
export function boxGeo(w, h, d, col) { const g = new T.BoxGeometry(w, h, d), uv = g.attributes.uv, p = g.attributes.position, n = g.attributes.normal; for (let i = 0; i < p.count; i++) { const y = abs(n.getY(i)) > .5; uv.setXY(i, (abs(n.getX(i)) > .5 ? p.getZ(i) : p.getX(i)) * .5, (y ? p.getZ(i) : p.getY(i)) * .5); } return tint(g, col); }

/** 春聯、福字、匾額共用一張圖。格子：0 福、1 春、2 爆竹、3 上聯、4 下聯、5 橫匾 */
const CELL = [[0, 0, 256, 256], [256, 0, 256, 256], [512, 0, 256, 256], [768, 0, 128, 512], [896, 0, 128, 512], [0, 256, 768, 192]];
function signTex() {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 512; const g = c.getContext('2d'), F = '"Noto Serif TC","PMingLiU","Songti TC",serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  const paper = (x, y, w, h) => { g.fillStyle = '#c4121a'; g.fillRect(x, y, w, h); g.strokeStyle = '#ffc94a'; g.lineWidth = 7; g.strokeRect(x + 11, y + 11, w - 22, h - 22); g.lineWidth = 2; g.strokeRect(x + 20, y + 20, w - 40, h - 40); g.fillStyle = '#ffd766'; };
  ['福', '春', '炮'].forEach((s, i) => { paper(i * 256, 0, 256, 256); g.font = `900 168px ${F}`; g.fillText(s, i * 256 + 128, 134); });
  [['爆竹一聲除舊歲', 768], ['煙火滿天迎新春', 896]].forEach(([s, x]) => { paper(x, 0, 128, 512); g.font = `900 62px ${F}`; [...s].forEach((k, i) => g.fillText(k, x + 64, 58 + i * 66)); });
  paper(0, 256, 768, 192); g.font = `900 122px ${F}`; [...'恭賀新禧'].forEach((k, i) => g.fillText(k, 120 + i * 176, 356)); const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4; return t;
}

export function buildMap() {
  const root = new T.Group(), by = {}, lamps = [], signs = [], U = root.userData = { halo: { px: { value: 1 } }, water: null, gates: [], team: [], bob: [], launch: [], t: 0 };
  const add = (k, g, m) => { if (m) g.applyMatrix4(m); (by[k] ||= []).push(g); }, box = (k, col, w, h, d, m) => add(k, boxGeo(w, h, d, col), m), cyl = (k, col, a, b, h, m, n = 8) => add(k, tint(new T.CylinderGeometry(a, b, h, n), col), m);
  const put = (name, m, grp, mul) => { const L = get(name); for (const k in L.geos) { const g = L.geos[k].clone().applyMatrix4(m); if (mul) { const c = g.attributes.color; for (let i = 0; i < c.count; i++) c.setXYZ(i, c.getX(i) * mul, c.getY(i) * mul, c.getZ(i) * mul); } add(grp + '|' + k, g); } };
  const lantern = (m, grp = 'near') => { put('lantern_round', m, grp); lamps.push(new T.Vector3(0, .2, 0).applyMatrix4(m)); };
  const sign = (i, w, h, m, list = signs) => { const g = new T.PlaneGeometry(w, h), [x, y, a, b] = CELL[i], uv = g.attributes.uv; for (let k = 0; k < 4; k++) uv.setXY(k, (x + uv.getX(k) * a) / 1024, 1 - (y + (1 - uv.getY(k)) * b) / 512); list.push(g.applyMatrix4(m)); };
  const X = EDGE.x, Z = EDGE.z, B = EDGE.bank, D = EDGE.deck;

  /* ---- 看台與平台 ---- */
  const COL = ['#a08a78', '#93807a', '#8a7876', '#817072', '#786a6e'];
  for (let i = 0; i < 5; i++) {
    const a = STEP[i], b = i < 4 ? STEP[i + 1] : 44, w = b - a, h = RISE(i), H = h - WATER + .6, k = i < 4 ? 'near|stone' : 'far|stone', y = h - H / 2;
    for (const s of [-1, 1]) {
      box(k, COL[i], (X + b) * 2, H, w, M4(0, y, s * (Z + a + w / 2)));
      for (const r of [-1, 1]) box(k, COL[i], w, H, Z + a - B, M4(s * (X + a + w / 2), y, r * (B + (Z + a - B) / 2)));
      // 每一階邊緣鑲一條紅、金
      if (i < 5) { const c = i % 2 ? '#d99a3a' : '#b3261c'; box('near|paint', c, (X + a) * 2, .09, .1, M4(0, h - .03, s * (Z + a + .03))); for (const r of [-1, 1]) box('near|paint', c, .1, .09, Z + a - B, M4(s * (X + a + .03), h - .03, r * (B + (Z + a - B) / 2))); }
    }
  }
  /* ---- 河岸的牆與紅欄杆（橋的位置留空） ---- */
  for (const s of [-1, 1]) {
    box('near|stone', '#6f5f5a', X * 2, 1.7, .3, M4(0, -.87, s * (B + .15))); box('near|stone', '#b39c84', X * 2, .12, .5, M4(0, 0, s * (B + .2)));
    for (const r of [-1, 1]) {
      const n = 9, x0 = D + .2, L = X - x0; for (let i = 0; i <= n; i++) { const x = r * (x0 + L * i / n); box('near|paint', '#b8241a', .13, .66, .13, M4(x, .36, s * B)); add('near|paint', tint(new T.SphereGeometry(.1, 7, 5), '#f0b440'), M4(x, .74, s * B)); }
      for (const y of [.3, .56]) box('near|paint', '#cc3324', L, .07, .07, M4(r * (x0 + L / 2), y, s * B));
      // 河面往外延伸的部分也有欄杆
      box('far|paint', '#b8241a', 26, .1, .1, M4(r * (X + 13), TOP + .5, s * B)); for (let i = 0; i < 9; i++) box('far|paint', '#b8241a', .14, .6, .14, M4(r * (X + 5.4 + i * 2.6), TOP + .25, s * B));
    }
  }
  /* ---- 橋：橋面高度直接用規則的 groundY，走起來不會懸空 ---- */
  {
    const N = 18, L = ARENA.river + .02, P = [], K = [], UV = [], I = [], c = new T.Color(), y = z => groundY(0, max(-ARENA.river + .001, min(ARENA.river - .001, z))) + .025;
    const quad = (a, b, d, e, col) => { const o = P.length / 3; for (const v of [a, b, d, e]) { P.push(...v); c.set(col); K.push(c.r, c.g, c.b); UV.push((v[0] + v[1]) * .5, v[2] * .5); } I.push(o, o + 1, o + 2, o, o + 2, o + 3); };
    for (let i = 0; i < N; i++) {
      const a = -L + 2 * L * i / N, b = -L + 2 * L * (i + 1) / N, col = i % 2 ? '#b0653a' : '#c27545', u = z => -.95 + .75 * cos(z / L * PI / 2); quad([-D, y(b), b], [D, y(b), b], [D, y(a), a], [-D, y(a), a], col);
      for (const s of [-1, 1]) { const q = [[s * D, y(a), a], [s * D, u(a), a], [s * D, u(b), b], [s * D, y(b), b]]; quad(...(s > 0 ? q.reverse() : q), '#8f3122'); }
    }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(P, 3)); g.setAttribute('color', new T.Float32BufferAttribute(K, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(UV, 2)); g.setIndex(I); g.computeVertexNormals(); add('near|wood', g);
    for (const s of [-1, 1]) {
      for (let i = 0; i <= 6; i++) { const z = -2.7 + i * .9, h = y(z); box('near|paint', '#c02a1e', .14, .92, .14, M4(s * (D - .07), h + .44, z)); add('near|paint', tint(new T.SphereGeometry(.11, 7, 5), '#f0b440'), M4(s * (D - .07), h + .96, z)); }
      for (let i = 0; i < 6; i++) { const a = -2.7 + i * .9, b = a + .9, dy = y(b) - y(a), m = new T.Matrix4().makeTranslation(s * (D - .07), (y(a) + y(b)) / 2, (a + b) / 2).multiply(new T.Matrix4().makeRotationX(-Math.atan2(dy, .9))); for (const h of [.3, .74]) box('near|paint', '#d63a28', .08, .08, .92, m.clone().multiply(M4(0, h, 0))); }
    }
  }
  /* ---- 橋頭的牌樓：柱子站在河邊、不佔走道；鏡頭靠近時整座隱藏 ---- */
  for (const s of [-1, 1]) {
    const L = by, S = [], z = s * 2.55; const keep = Object.fromEntries(Object.entries(L).map(([k, v]) => [k, v.length]));
    for (const r of [-1, 1]) { const x = r * (D + .32); cyl('near|paint', '#b81f16', .2, .22, 5.6, M4(x, 1.9, z), 10); box('near|stone', '#9c8a7a', .62, .5, .62, M4(x, .05, z)); for (const [y, h] of [[4.55, .12], [.45, .12]]) cyl('near|paint', '#f0b440', .25, .25, h, M4(x, y, z), 10); for (const f of [0, PI]) sign(r * (f ? -1 : 1) < 0 ? 3 : 4, .46, 2.5, M4(x, 2.35, z + (f ? -.235 : .235), f), S); lantern(M4(r * 1.95, 3.72, z, .4, 2)); }
    box('near|paint', '#a81c14', D * 2 + 1.6, .3, .3, M4(0, 4.75, z)); box('near|paint', '#1f7a6c', D * 2 + .7, .5, .16, M4(0, 5.15, z)); box('near|paint', '#f0b440', D * 2 + 1.7, .08, .36, M4(0, 4.93, z));
    for (const r of [-1, 1]) { const g = new T.BoxGeometry(D * 2 + 2.6, .12, .95, 14, 1, 1), p = g.attributes.position; for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) + .55 * (abs(p.getX(i)) / (D + 1.3)) ** 3); g.computeVertexNormals(); add('near|paint', tint(g, '#5a6470'), M4(0, 5.72, z + r * .36).multiply(new T.Matrix4().makeRotationX(r * .5))); } box('near|paint', '#f0b440', D * 2 + 1.4, .14, .16, M4(0, 5.97, z)); for (const f of [0, PI]) sign(5, 2.5, .62, M4(0, 5.02, z + (f ? -.19 : .19), f), S);
    const grp = new T.Group(); for (const k in by) { const from = keep[k] || 0, part = by[k].splice(from); if (!by[k].length) delete by[k]; if (part.length) grp.add(mesh(part, k.split('|')[1])); } grp.add(new T.Mesh(mergeGeometries(S), new T.MeshLambertMaterial({ map: null }))); grp.children.at(-1).name = 'sign'; grp.userData.z = z; U.gates.push(grp); root.add(grp);
  }
  /* ---- 河邊的箱子：位置與大小完全照 ARENA.blocks ---- */
  ARENA.blocks.forEach((b, i) => {
    const nx = max(1, Math.round(b.hx * 2 / 1.4)), nz = max(1, Math.round(b.hz * 2 / 1.4)), w = b.hx * 2 / nx, d = b.hz * 2 / nz, h = b.h || 1.3;
    for (let q = 0; q < nx; q++) for (let r = 0; r < nz; r++) { const m = M4(b.x - b.hx + w * (q + .5), 0, b.z - b.hz + d * (r + .5)); for (const [k, g] of crate(w, h, d)) add('near|' + k, g.applyMatrix4(m)); for (let f = 0; f < 4; f++) sign((i + q + r) % 3, .56, .56, m.clone().multiply(M4(0, h / 2, 0, f * PI / 2)).multiply(M4(0, 0, (f % 2 ? w : d) / 2 + .012))); }
    if (i % 3 === 0) put('firework_box', M4(b.x + .1, h, b.z, i, 2), 'near');
  });

  /* ---- 看台上的擺設：燈柱、燈籠串、金桔、石獅、煙火盒 ---- */
  const side = [[0, Z, X], [PI, Z, X], [PI / 2, X, Z], [-PI / 2, X, Z]];
  side.forEach(([ry, off, half], s) => {
    const F = new T.Matrix4().makeRotationY(ry), at = (x, y, z, r = 0, k = 1) => F.clone().multiply(M4(x, y, -(off + z), r, k)), gap = s > 1;   // 本地 x 沿著邊、z 往外；ry=0 是北邊（z<0）
    const n = gap ? 6 : 5, P = []; for (let i = 0; i <= n; i++) P.push(-half + 2 * half * i / n);
    if (gap) { P.length = 0; for (const r of [-1, 1]) for (const x of [3.4, 11.4, 19.6]) P.push(r * x); P.sort((a, b) => a - b); }
    P.forEach((x, i) => {
      cyl('far|paint', '#a81c14', .11, .14, 4.7, at(x, TOP + 2.1, 5), 7); box('far|paint', '#f0b440', .3, .16, .3, at(x, TOP + 4.5, 5)); box('far|stone', '#8c7c78', .5, .4, .5, at(x, TOP + .1, 5));
      if (i < P.length - 1) { const L = P[i + 1] - x, K = 5; for (let j = 0; j < K; j++) { const y = t => TOP + 4.35 - sin(t * PI) * .7, a = j / K, b = (j + 1) / K; wire(at(x + L * a, y(a), 5), at(x + L * b, y(b), 5)); if (j) lantern(at(x + L * a, y(a) - .98, 5, i + j, 2.05), 'far'); } }
    });
    for (let x = -half + 1.6; x < half; x += 3.55) { if (gap && abs(x) < 4) continue; const i = Math.round(x * 7), k = ((i % 4) + 4) % 4; if (k === 0) put('kumquat', at(x, RISE(1), 1.95, i, 1.3), 'far'); else if (k === 1) put('firework_box', at(x, RISE(2), 3.2, i, 2.3), 'far'); else if (k === 2) put('stone_lion', at(x, RISE(1), 1.95, 0, .66), 'far', 1.3); else { put('firework_box', at(x, RISE(3), 4.5, i, 2.4), 'far'); put('kumquat', at(x + .9, RISE(3), 4.5, i, 1.5), 'far'); } lampPost(at(x + 1.75, RISE(0), .65)); }
  });
  // 橫跨場地上空的燈籠串，比鏡頭高很多，只出現在畫面上緣
  for (const z of [-15, -7.6, 7.6, 15]) for (let i = 0; i < 16; i++) { const a = i / 16, b = (i + 1) / 16, y = t => 10.4 - sin(t * PI) * 1.7, x = t => (t - .5) * 2 * (X + 5); wire(M4(x(a), y(a), z), M4(x(b), y(b), z)); if (i && i % 2 === 0) lantern(M4(x(a), y(a) - 1.02, z, i, 2.1), 'far'); if (i % 2) for (const o of [.25, .75]) flag(x(a) + (x(b) - x(a)) * o, y(a) + (y(b) - y(a)) * o, z, i + o * 4 | 0); }

  /* ---- 高地上的房子 ---- */
  const N = Z + HOUSE, W = X + HOUSE, hs = [
    ['inn', -21, -N - 5.5, 0, 'n'], ['mazu_temple', -5.4, -N - 6.3, 0, 'n'], ['old_street', 10.6, -N - 4.8, 0, 'n'], ['wood_pagoda', 24, -N - 6, 0, 'n'],
    ['chalou', 21, N + 6.6, PI, 's'], ['lantern_gate', 7.6, N + 4.1, PI, 's'], ['he_san', -7.4, N + 8.2, PI, 's'], ['shizi', -23.5, N + 7.1, PI, 's'],
    ['merchant_tower', -W - 4.6, -8.2, PI / 2, 'w'], ['shizi', -W - 7.2, -21.5, PI / 2, 'w'], ['st_wood', -W - 7.8, 10.8, PI / 2, 'w'], ['inn', -W - 5.6, 25, PI / 2, 'w'],
    ['old_street', W + 4.8, 10.8, -PI / 2, 'e'], ['chalou', W + 6.6, -10.6, -PI / 2, 'e'], ['merchant_tower', W + 4.6, -22.5, -PI / 2, 'e'], ['he_san', W + 8.2, 27, -PI / 2, 'e'],
    ['wood_pagoda', -56, -11, PI / 2, 'w', 1.5], ['lantern_gate', -50, 10, PI / 2, 'w', 1.4], ['wood_pagoda', 58, 11, -PI / 2, 'e', 1.5], ['mazu_temple', 54, -11, -PI / 2, 'e', 1.2]];
  for (const [n, x, z, r, g, k = 1.12] of hs) put('bg_' + n, M4(x, TOP + .01, z, r, k), 'house' + g);

  /* ---- 兩隊的大旗：只在兩隊模式出現 ---- */
  for (const s of [0, 1]) { const L = [], z = s ? 1 : -1, c = new T.Color(TEAM_COLORS[s]).multiplyScalar(.5), pole = (x, zz, ry) => { const m = M4(x, TOP, zz, ry); L.push(boxGeo(.12, 5.6, .12, '#6a2a1c').applyMatrix4(m.clone().multiply(M4(0, 2.6, 0)))); const f = new T.PlaneGeometry(1.3, 3.2, 1, 4).translate(.75, 3.6, 0); L.push(tint(f.clone().rotateY(PI).translate(1.5, 0, 0), c).applyMatrix4(m)); L.push(tint(f, c).applyMatrix4(m)); L.push(boxGeo(1.36, .14, .05, '#ffd24a').applyMatrix4(m.clone().multiply(M4(.75, 2, 0)))); }; for (const x of [-13, -6.5, 0, 6.5, 13]) pole(x, z * (Z + 5.6), s ? PI : 0); for (const x of [-1, 1]) for (const q of [6.5, 15]) pole(x * (X + 5.6), z * q, -x * PI / 2); const m = new T.Mesh(mergeGeometries(L.map(plain)), MAT.flat); m.name = 'map_team' + s; m.matrixAutoUpdate = false; U.team.push(m); root.add(m); }

  /* ---- 放煙火的人：用人物模型擺好姿勢後壓成靜態，輕輕跳動 ---- */
  crowd();
  /* ---- 水燈 ---- */
  { const L = []; for (let i = 0; i < 14; i++) { const x = -30 + i * 4.7 + rnd() * 2, z = (rnd() - .5) * 3.6, m = M4(x, WATER + .05, z, rnd() * 6, 1.1); if (abs(x) < 3.4) continue; L.push(tint(new T.CylinderGeometry(.34, .22, .1, 8), '#ff5a8a').applyMatrix4(m)); L.push(tint(new T.CylinderGeometry(.13, .13, .26, 7), '#ffd98a').applyMatrix4(m.clone().multiply(M4(0, .16, 0)))); lamps.push(new T.Vector3(x, WATER + .4, z)); } const m = new T.Mesh(mergeGeometries(L.map(plain)), MAT.lamp); m.name = 'map_boats'; U.bob.push([m, .05, 1.3]); root.add(m); }

  /* ---- 合併 ---- */
  const near = lamps.filter(p => p.y < 5.2), pools = lamps.filter(p => p.y < 2.4 && p.y > 0), far = {}, v = new T.Vector3();
  const glow = (g, k) => { const p = g.attributes.position, c = g.attributes.color; for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); let e = 0; for (const L of near) { const d = (v.x - L.x) ** 2 + (v.z - L.z) ** 2 + (v.y - L.y) ** 2; if (d < 12) e += 1 / (1 + d * 1.3); } e = min(1.6, e * 1.1); c.setXYZ(i, c.getX(i) * (1 + e * 1.1), c.getY(i) * (1 + e * .55), c.getZ(i) * (1 + e * .22)); } };
  // 看台與裝飾依東西南北切開，鏡頭看不到的那幾邊就不用畫
  for (const key of Object.keys(by).filter(k => k.startsWith('far|'))) { for (const g of by[key]) { g.computeBoundingBox(); g.boundingBox.getCenter(v); const q = abs(v.x) / X > abs(v.z) / Z ? (v.x > 0 ? 'e' : 'w') : v.z > 0 ? 's' : 'n'; (by['far' + q + '|' + key.split('|')[1]] ||= []).push(g); } delete by[key]; }
  for (const key in by) { const [grp, k] = key.split('|'); if (grp === 'near') { const m = mesh(by[key], k); root.add(m); continue; } const g = mergeGeometries(by[key].map(q => q)); if (k !== 'glow' && k !== 'lamp') { glow(g, k); bake(g, k, grp.startsWith('house')); } else { const s = MAT[k].color; scale(g, s); } (far[grp] ||= []).push(plain(g)); }
  for (const grp in far) { const m = new T.Mesh(mergeGeometries(far[grp]), MAT.flat); m.name = 'map_' + grp; m.matrixAutoUpdate = false; root.add(m); }
  const tex = signTex(), sm = new T.Mesh(mergeGeometries(signs), new T.MeshLambertMaterial({ map: tex, emissive: '#ffffff', emissiveMap: tex, emissiveIntensity: .35 })); sm.name = 'map_sign'; sm.matrixAutoUpdate = false; root.add(sm); for (const g of U.gates) for (const m of g.children) if (m.name === 'sign') m.material = sm.material;
  root.add(...ground(pools), U.water = water(), sky(), halos()); return root;

  function mesh(list, k) { const g = mergeGeometries(list); if (k !== 'lamp' && k !== 'glow') glow2(g); const m = new T.Mesh(g, MAT[k]); m.name = 'map_near_' + k; m.matrixAutoUpdate = false; m.receiveShadow = k !== 'lamp'; m.castShadow = k === 'paint' || k === 'wood'; return m; }
  /** 靠近地面的地方暗一點，箱子和欄杆才有重量 */
  function glow2(g) { const p = g.attributes.position, c = g.attributes.color; for (let i = 0; i < p.count; i++) { const k = .66 + .34 * min(1, max(0, p.getY(i)) / .9); c.setXYZ(i, c.getX(i) * k, c.getY(i) * k, c.getZ(i) * k); } }
  function wire(a, b) { const p = new T.Vector3().setFromMatrixPosition(a), q = new T.Vector3().setFromMatrixPosition(b), d = q.clone().sub(p), l = d.length(), m = new T.Matrix4().compose(p.clone().add(q).multiplyScalar(.5), new T.Quaternion().setFromUnitVectors(new T.Vector3(1, 0, 0), d.normalize()), new T.Vector3(1, 1, 1)); box('far|paint', '#4a1a14', l, .035, .035, m); }
  function flag(x, y, z, i) { for (const s of [1, -1]) { const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(s > 0 ? [-.24, 0, 0, 0, -.62, 0, .24, 0, 0] : [.24, 0, 0, 0, -.62, 0, -.24, 0, 0], 3)); g.setAttribute('normal', new T.Float32BufferAttribute([0, .5, s, 0, .5, s, 0, .5, s], 3)); g.setAttribute('uv', new T.Float32BufferAttribute(6, 2)); g.setIndex([0, 1, 2]); add('far|paint', tint(g, ['#e02618', '#ffc23c', '#ff6a2a'][i % 3]), M4(x, y, z)); } }
  /** 看台第一階的矮燈座 */
  function lampPost(m) { box('far|stone', '#a08a78', .34, .16, .34, m.clone().multiply(M4(0, .08, 0))); box('far|lamp', '#ff8a3a', .22, .3, .22, m.clone().multiply(M4(0, .31, 0))); box('far|paint', '#a81c14', .36, .08, .36, m.clone().multiply(M4(0, .5, 0))); lamps.push(new T.Vector3(0, .32, 0).applyMatrix4(m)); }
  function crowd() {
    const spots = []; for (const s of [-1, 1]) { for (const x of [-15.5, -10.2, -3.4, 3.6, 9.8, 15.8]) spots.push([x, s * (Z + 6.5 + rnd() * .5), s > 0 ? PI : 0]); for (const z of [-17, -9.6, 9, 16.5]) spots.push([s * (X + 6.5 + rnd() * .5), z, -s * PI / 2]); }
    const parts = {}, faces = {}; spots.forEach(([x, z, ry], i) => {
      const name = CROWD[i % CROWD.length], o = new Human(name), act = ['cheer', 'windup', 'cheer', 'idle'][i % 4]; o.t = i * .37; o.group.position.set(x, TOP, z); o.group.rotation.y = ry + (rnd() - .5) * .7; o.group.scale.setScalar(1.08); for (let k = 0; k < 6; k++) o.update(.06, { act, actT: .4, vx: 0, vz: 0 });
      const g = freeze(o); bake(g.body, 'body'); (parts[abs(x) > X + 5 ? (x > 0 ? 'e' : 'w') : z > 0 ? 's' : 'n'] ||= []).push(plain(g.body)); bake(tint(g.face, '#ffffff'), 'body'); g.face.deleteAttribute('normal'); (faces[name] ||= []).push(g.face); if (!i || i % 2) U.launch.push(new T.Vector3(x + (rnd() - .5), TOP, z + Math.sign(z) * .4)); o.dispose();
    });
    // 臉有貼圖，三種人各一個物件；身體依方位分四個，全部用同一個節奏輕輕跳，臉和身體才不會分開
    const all = [...Object.values(parts).map(l => new T.Mesh(mergeGeometries(l), MAT.flat)), ...Object.entries(faces).map(([n, l]) => new T.Mesh(mergeGeometries(l), new T.MeshBasicMaterial({ vertexColors: true, map: get(n).face })))]; for (const m of all) { m.name = 'map_crowd'; root.add(m); U.bob.push([m, .16, 5.2, 1]); }
  }
  /** 燈籠光暈：全部一次畫完 */
  function halos() {
    const g = new T.BufferGeometry().setFromPoints(lamps), o = new T.Points(g, new T.ShaderMaterial({ uniforms: { px: U.halo.px }, transparent: true, depthWrite: false, fog: false, blending: T.AdditiveBlending, vertexShader: 'uniform float px;varying float f;void main(){vec4 m=modelViewMatrix*vec4(position,1.);gl_Position=projectionMatrix*m;f=smoothstep(1.5,5.,-m.z);gl_PointSize=min(2.1*px/-m.z,px*.35);}', fragmentShader: 'varying float f;void main(){float d=1.-min(1.,length(gl_PointCoord-.5)*2.);gl_FragColor=vec4(vec3(1.,.3,.09)*d*d*.3*f,1.);\n#include <colorspace_fragment>\n}' })); o.name = 'map_halo'; o.frustumCulled = false; o.renderOrder = 1; return o;
  }
}
/** 一個木箱：深紅漆面、金色包角。原點在底部中央，大小就是給的寬高深 */
export function crate(w, h, d, wood = '#9c2f1c', edge = '#e0a03a') {
  const e = .11, i = .035, L = [['wood', boxGeo(w - i * 2, h - i * 2, d - i * 2, wood).translate(0, h / 2, 0)]], b = (a, c, f, x, y, z) => L.push(['paint', boxGeo(a, c, f, edge).translate(x, y, z)]);
  for (const x of [-1, 1]) for (const z of [-1, 1]) b(e, h, e, x * (w - e) / 2, h / 2, z * (d - e) / 2); for (const y of [e / 2, h - e / 2]) { for (const z of [-1, 1]) b(w - e * 2, e, e, 0, y, z * (d - e) / 2); for (const x of [-1, 1]) b(e, e, d - e * 2, x * (w - e) / 2, y, 0); } return L;
}
/** 只留位置、顏色 */
function plain(g) { const o = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(o.attributes)) if (k !== 'position' && k !== 'color') o.deleteAttribute(k); return o; }
function scale(g, s) { const c = g.attributes.color; for (let i = 0; i < c.count; i++) c.setXYZ(i, c.getX(i) * s.r, c.getY(i) * s.g, c.getZ(i) * s.b); }
/** 把夜晚的光算進頂點色，之後用 MAT.flat 畫。房子底部被街上的燈籠照亮，越高越暗、越偏藍 */
export function bake(g, k, house = false) {
  const c = g.attributes.color, n = g.attributes.normal, p = g.attributes.position, sky = new T.Color(LIGHT.sky), gnd = new T.Color(LIGHT.ground), sun = new T.Color(LIGHT.sun), l = new T.Color(), D = LIGHT.dir, kk = k === 'stone' ? .72 : 1;
  for (let i = 0; i < c.count; i++) { const y = n.getY(i), s = max(0, n.getX(i) * D.x + y * D.y + n.getZ(i) * D.z) * LIGHT.power / PI; l.copy(gnd).lerp(sky, .5 + .5 * y).multiplyScalar(LIGHT.hemi / PI); l.r += sun.r * s; l.g += sun.g * s; l.b += sun.b * s; if (house) { const h = max(0, p.getY(i) - TOP), w = Math.exp(-h / 3.4), q = .5 + .28 * w; l.r = l.r * q + .34 * w; l.g = l.g * q + .14 * w; l.b = l.b * q * 1.06 + .05 * w; } c.setXYZ(i, c.getX(i) * l.r * kk, c.getY(i) * l.g * kk, c.getZ(i) * l.b * kk); } return g;
}

function ground(pools) {
  // 石磚：一張可重複的貼圖；燈光另外用低解析的光照貼圖
  const c = document.createElement('canvas'); c.width = c.height = 512; const g = c.getContext('2d'); g.fillStyle = '#4c3834'; g.fillRect(0, 0, 512, 512); const n = 4, s = 128, cols = ['#8f7466', '#866b5e', '#997d6d', '#7f665b', '#937768', '#9f8372'];
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { g.fillStyle = cols[(x * 7 + y * 5 + x * y * 3) % 6]; g.fillRect(x * s + 3, y * s + 3, s - 6, s - 6); g.fillStyle = 'rgba(255,215,170,.12)'; g.fillRect(x * s + 3, y * s + 3, s - 6, 5); g.fillStyle = 'rgba(30,20,20,.18)'; g.fillRect(x * s + 3, y * s + s - 9, s - 6, 6); for (let k = 0; k < 26; k++) { g.fillStyle = k % 2 ? 'rgba(255,200,160,.08)' : 'rgba(40,28,26,.12)'; g.beginPath(); g.arc(x * s + 8 + rnd() * 112, y * s + 8 + rnd() * 112, 1 + rnd() * 5, 0, 7); g.fill(); } }
  // 零星的紅色鞭炮屑
  for (let k = 0; k < 46; k++) { g.save(); g.translate(rnd() * 512, rnd() * 512); g.rotate(rnd() * 6); g.fillStyle = k % 4 ? '#b3231a' : '#d99a3a'; g.fillRect(-4, -2, 7, 4); g.restore(); }
  const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.wrapS = t.wrapT = T.RepeatWrapping; t.anisotropy = 4;
  const N = 256, k = document.createElement('canvas'); k.width = k.height = N; const q = k.getContext('2d'), W = EDGE.x * 2, H = EDGE.z * 2; q.fillStyle = '#000'; q.fillRect(0, 0, N, N); q.globalCompositeOperation = 'lighter'; for (const p of pools) { const x = (p.x / W + .5) * N, y = (p.z / H + .5) * N, r = 3.8 / W * N, d = q.createRadialGradient(x, y, 0, x, y, r); d.addColorStop(0, 'rgba(255,120,50,.5)'); d.addColorStop(1, 'rgba(255,90,30,0)'); q.fillStyle = d; q.fillRect(0, 0, N, N); }
  const lm = new T.CanvasTexture(k); lm.channel = 1; lm.flipY = false; lm.colorSpace = T.SRGBColorSpace; const mat = new T.MeshLambertMaterial({ map: t, lightMap: lm, lightMapIntensity: 1.5 }), out = [];
  const L = [], D = EDGE.z - EDGE.bank; for (const s of [-1, 1]) { const a = new T.PlaneGeometry(W, D).rotateX(-PI / 2).translate(0, 0, s * (EDGE.bank + D / 2)), p = a.attributes.position, u = a.attributes.uv, u1 = new Float32Array(8); for (let i = 0; i < 4; i++) { const x = p.getX(i), z = p.getZ(i); u.setXY(i, x * .2, z * .2); u1.set([x / W + .5, z / H + .5], i * 2); } a.setAttribute('uv1', new T.BufferAttribute(u1, 2)); L.push(a); }
  const m = new T.Mesh(mergeGeometries(L), mat); m.name = 'map_ground'; m.receiveShadow = true; m.matrixAutoUpdate = false; out.push(m);
  // 每岸一個大團花，和通往橋的紅地毯
  const dc = document.createElement('canvas'); dc.width = dc.height = 512; const d = dc.getContext('2d'); d.translate(256, 256); d.lineWidth = 8; d.strokeStyle = 'rgba(255,196,96,.75)'; for (const r of [244, 222, 118]) { d.beginPath(); d.arc(0, 0, r, 0, 7); d.stroke(); } d.fillStyle = 'rgba(150,26,22,.6)'; d.beginPath(); d.arc(0, 0, 218, 0, 7); d.arc(0, 0, 122, 0, 7, true); d.fill(); d.fillStyle = 'rgba(255,196,96,.75)'; for (let i = 0; i < 12; i++) { d.save(); d.rotate(i * PI / 6); d.beginPath(); d.ellipse(0, -170, 18, 38, 0, 0, 7); d.fill(); d.restore(); } d.font = '900 150px "Noto Serif TC","PMingLiU",serif'; d.textAlign = 'center'; d.textBaseline = 'middle'; d.fillText('春', 0, 8);
  const dt = new T.CanvasTexture(dc); dt.colorSpace = T.SRGBColorSpace; dt.anisotropy = 4; const po = { transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }, dg = [-1, 1].map(s => new T.PlaneGeometry(6.4, 6.4).rotateX(-PI / 2).rotateY(s > 0 ? 0 : PI).translate(0, .014, s * 16)), dm = new T.Mesh(mergeGeometries(dg), new T.MeshLambertMaterial({ map: dt, ...po })); dm.receiveShadow = true; dm.renderOrder = -5; dm.name = 'map_deco'; dm.matrixAutoUpdate = false; out.push(dm);
  const rug = []; for (const s of [-1, 1]) for (const [w, col, y] of [[3.4, '#c08a34', .008], [3.1, '#8a1218', .011]]) rug.push(tint(new T.PlaneGeometry(w, 6.8).rotateX(-PI / 2).translate(0, y, s * (3.02 + 3.4)), col)); const rm = new T.Mesh(mergeGeometries(rug), new T.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 })); rm.receiveShadow = true; rm.name = 'map_rug'; rm.matrixAutoUpdate = false; out.push(rm); return out;
}
/** 河面：深藍，倒映燈籠的紅橘和最近幾發爆炸的顏色 */
function water() {
  const m = new T.Mesh(new T.PlaneGeometry(190, EDGE.bank * 2 + .2).rotateX(-PI / 2).translate(0, WATER, 0), new T.ShaderMaterial({ uniforms: { t: { value: 0 }, at: { value: [0, 1, 2].map(() => new T.Vector4(0, 0, 0, 0)) }, col: { value: [0, 1, 2].map(() => new T.Color()) } }, vertexShader: 'varying vec3 p;varying float d;void main(){p=position;vec4 m=modelViewMatrix*vec4(position,1.);d=-m.z;gl_Position=projectionMatrix*m;}',
    fragmentShader: `uniform float t;uniform vec4 at[3];uniform vec3 col[3];varying vec3 p;varying float d;
void main(){float w=sin(p.x*1.7+t*1.1+sin(p.z*2.3+t*.7)*1.2)*.5+sin(p.x*3.9-t*1.6+p.z*2.1)*.3+sin(p.z*6.3+t*2.2+p.x*.8)*.2;
vec3 c=mix(vec3(.012,.03,.10),vec3(.05,.09,.24),.5+.5*w);
float e=1.-smoothstep(.2,1.9,${EDGE.bank.toFixed(2)}-abs(p.z)+w*.35),k=pow(.5+.5*sin(p.x*1.75+w*.9),5.);c+=vec3(1.,.26,.06)*e*(.12+.6*k);
c+=vec3(1.,.72,.42)*smoothstep(.72,.95,w)*.22;
for(int i=0;i<3;i++){float r=length(p.xz-at[i].xy);c+=col[i]*at[i].w*(.25+.75*smoothstep(-.2,.7,w))*exp(-r*r/max(.1,at[i].z));}
c=mix(c,vec3(.10,.035,.10),smoothstep(35.,95.,d));gl_FragColor=vec4(c,1.);
#include <colorspace_fragment>
}` })); m.name = 'map_water'; m.matrixAutoUpdate = false; return m;
}
/** 除夕夜空：地平線被燈火映成紅紫色，往上深藍，有星星（除夕是新月，所以沒有月亮） */
function sky() {
  const m = new T.ShaderMaterial({ side: T.BackSide, depthWrite: false, fog: false, vertexShader: 'varying vec3 d;void main(){d=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `varying vec3 d;float h(vec3 p){return fract(sin(dot(p,vec3(12.99,78.23,37.72)))*43758.5);}
void main(){vec3 n=normalize(d);float y=max(0.,n.y);vec3 c=mix(vec3(.34,.07,.09),vec3(.15,.035,.14),smoothstep(0.,.2,y));c=mix(c,vec3(.035,.03,.13),smoothstep(.14,.5,y));c=mix(c,vec3(.012,.016,.07),smoothstep(.45,1.,y));
float s=sin(n.x*7.+sin(n.z*5.)*1.4)*.5+sin(n.z*11.+n.x*4.)*.3;c+=vec3(.12,.04,.05)*smoothstep(.1,.8,s)*smoothstep(.02,.16,y)*smoothstep(.5,.2,y);
vec3 g=floor(n*70.);float q=h(g);vec3 f=fract(n*70.)-.5;c+=vec3(.9,.85,1.)*step(.985,q)*smoothstep(.28,.05,length(f))*smoothstep(.12,.4,y)*.8;gl_FragColor=vec4(c,1.);
#include <colorspace_fragment>
}` }), s = new T.Mesh(new T.SphereGeometry(120, 24, 16), m); s.name = 'map_sky'; s.renderOrder = -10; s.frustumCulled = false; return s;
}
/** 每幀：河水、水燈與人群的動作、牌樓靠近時隱藏、隊旗 */
export function animate(root, dt, cam, team) {
  const U = root.userData, t = U.t += dt; U.water.material.uniforms.t.value = t; for (const v of U.water.material.uniforms.at.value) v.w *= Math.exp(-3.2 * dt); for (const [m, a, w, hop] of U.bob) m.position.y = a * (hop ? abs(sin(t * w)) : sin(t * w));
  for (const g of U.gates) g.visible = !(abs(cam.z - g.userData.z) < 3.4 && abs(cam.x) < 5.5 && cam.y > 2.6); for (const m of U.team) m.visible = team;
}
/** 爆炸映在河面上 */
export function reflect(root, x, z, r, color) { if (abs(z) > r + 3.5) return; const u = root.userData.water.material.uniforms, i = u.at.value.reduce((b, v, k, L) => v.w < L[b].w ? k : b, 0); u.at.value[i].set(x, z, r * r, 1.4); u.col.value[i].set(color); }
