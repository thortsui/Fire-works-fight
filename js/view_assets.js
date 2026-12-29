// 模型與共用材質。glb 是 tools/models/bake.mjs 做的輕量版，只帶頂點色；細節貼圖全部共用，才能合併繪製。
import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { SKINS } from './config.js';

const BASE = new URL('../', import.meta.url).href;
export const url = p => BASE + p;
/** 高地上放煙火的人（裝飾） */
export const CROWD = ['crowd_fire', 'crowd_rocket', 'crowd_bee'];
export const HOUSES = ['old_street', 'mazu_temple', 'merchant_tower', 'inn', 'lantern_gate', 'wood_pagoda', 'he_san', 'st_wood', 'chalou', 'shizi'];
const LITE = [...SKINS, ...SKINS.map(n => n + '_far'), ...CROWD];
const MAP = [...HOUSES.map(n => 'bg_' + n), 'lantern_round', 'lantern_palace', 'stone_lion', 'kumquat', 'firework_box', 'cracker_string'];
const lib = new Map(); export const MAT = {}, TEX = {};

function materials() {
  const S = (n, c, ns = .5, o = {}) => { const m = new T.MeshLambertMaterial({ vertexColors: true, ...o }); if (n) { m.normalMap = m.nmap = TEX[n]; m.normalScale.set(ns, ns); } if (c) m.map = TEX[c]; return m; };
  MAT.stone = S('stone', 'stonec', .45); MAT.wood = S('wood', 'woodc', .6); MAT.paint = S('clay', null, .4); MAT.body = S('cloth', null, .5);
  MAT.glow = new T.MeshBasicMaterial({ vertexColors: true, color: new T.Color(1.9, 1.35, .75) }); MAT.lamp = new T.MeshBasicMaterial({ vertexColors: true, color: new T.Color(1.9, 1.05, .7) }); MAT.flat = new T.MeshBasicMaterial({ vertexColors: true });
}
/** 實例可以各自上色的材質：幾何要帶 tint 屬性，1 的地方換成實例的顏色，0 的地方維持頂點色 */
export function tinted(m) { m.onBeforeCompile = s => { s.vertexShader = 'attribute float tint;\n' + s.vertexShader.replace('#include <color_vertex>', '#include <color_vertex>\nvColor.rgb=mix(color.rgb,instanceColor.rgb,tint);'); }; m.customProgramCacheKey = () => 'tinted'; return m; }
/** 角色材質：輪廓加一圈自己顏色的邊光，夜裡看得清楚、紅藍也好分。U＝{ rim, glow } 每個角色一份 */
export function human(map, U) {
  const m = map ? new T.MeshLambertMaterial({ vertexColors: true, map }) : MAT.body.clone(); m.nmap = map ? null : MAT.body.nmap;
  m.onBeforeCompile = s => { s.uniforms.rim = U.rim; s.uniforms.glow = U.glow; s.fragmentShader = 'uniform vec3 rim;uniform float glow;\n' + s.fragmentShader.replace('#include <opaque_fragment>', 'float rk=1.-clamp(abs(dot(normalize(vNormal),normalize(vViewPosition))),0.,1.);outgoingLight=outgoingLight*1.4+rim*(smoothstep(.45,1.,rk)*.8+glow*.5);\n#include <opaque_fragment>'); };
  m.customProgramCacheKey = () => 'human' + (map ? 1 : 0); return m;
}
/** 低畫質時拿掉法線貼圖 */
export function setDetail(on, list = Object.values(MAT)) { for (const m of list) if (m.nmap) { const v = on ? m.nmap : null; if (m.normalMap !== v) { m.normalMap = v; m.needsUpdate = true; } } }

const F32 = (a, n) => { const o = new Float32Array(a.count * n); for (let i = 0; i < a.count; i++) for (let k = 0; k < n; k++) o[i * n + k] = a.getComponent(i, k); return new T.BufferAttribute(o, n); };
/** 同材質名稱的幾何合成一塊，屬性型別統一 */
function collect(gltf) {
  const by = {}; gltf.scene.updateMatrixWorld(true); let face = null, skinned = null;
  gltf.scene.traverse(o => {
    if (!o.isMesh) return; const g = new T.BufferGeometry(), s = o.geometry, n = o.material.name, N = s.attributes.position.count;
    g.setAttribute('position', F32(s.attributes.position, 3)); g.setAttribute('normal', F32(s.attributes.normal, 3));
    g.setAttribute('uv', s.attributes.uv ? F32(s.attributes.uv, 2) : new T.BufferAttribute(new Float32Array(N * 2), 2));
    g.setAttribute('color', s.attributes.color ? F32(s.attributes.color, 3) : new T.BufferAttribute(new Float32Array(N * 3).fill(1), 3));
    if (o.isSkinnedMesh) { g.setAttribute('skinIndex', new T.BufferAttribute(new Uint16Array(F32(s.attributes.skinIndex, 4).array), 4)); g.setAttribute('skinWeight', F32(s.attributes.skinWeight, 4)); skinned = o; } else g.applyMatrix4(o.matrixWorld);
    g.setIndex(s.index); if (o.material.map) face = o.material.map; (by[n] ||= []).push(g);
  });
  const geos = {}; for (const n in by) geos[n] = by[n].length > 1 ? mergeGeometries(by[n]) : by[n][0]; return { geos, scene: gltf.scene, skinned, face };
}
export async function loadAll(onProgress = () => { }) {
  const draco = new DRACOLoader().setDecoderPath(url('vendor/three/draco/')), gl = new GLTFLoader().setDRACOLoader(draco), tl = new T.TextureLoader();
  const names = [...LITE.map(n => ['assets/models/lite/', n]), ...MAP.map(n => ['assets/models/map/', n])], tn = ['stone', 'stonec', 'wood', 'woodc', 'clay', 'cloth']; let done = 0; const total = names.length + tn.length, tick = () => onProgress(++done / total);
  await Promise.all([
    ...tn.map(async n => { const t = await tl.loadAsync(url('assets/models/lite/tex/' + n + '.webp')); t.wrapS = t.wrapT = T.RepeatWrapping; t.flipY = false; if (n.endsWith('c')) t.colorSpace = T.SRGBColorSpace; TEX[n] = t; tick(); }),
    ...names.map(async ([d, n]) => { lib.set(n, collect(await gl.loadAsync(url(d + n + '.glb')))); tick(); })]);
  draco.dispose(); materials();
}
export const get = n => lib.get(n);
