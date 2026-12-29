// 把模型庫的原始 glb 減面、合併材質，做成遊戲真正載入的輕量版（做法沿用 Sheep year game/tools/view/bake.mjs）。
// 用法：在裝有 @gltf-transform/*、meshoptimizer、draco3dgltf、sharp 的資料夾執行：
//   node "<專案>/tools/models/bake.mjs" <專案根目錄> <模型庫 glb 資料夾> [只做名稱含此字的]
// 貼圖都拿掉（只留人臉），執行時依材質名稱套用 assets/models/lite/tex/ 的共用貼圖，才能合併繪製。
import fs from 'fs';import path from 'path';import{createRequire}from'module';import{pathToFileURL}from'url';
const req=createRequire(path.join(process.cwd(),'x.js')),imp=async n=>import(pathToFileURL(req.resolve(n)).href);
const{NodeIO}=await imp('@gltf-transform/core'),{ALL_EXTENSIONS}=await imp('@gltf-transform/extensions'),F=await imp('@gltf-transform/functions'),{MeshoptSimplifier}=await imp('meshoptimizer'),draco=(await imp('draco3dgltf')).default;
const[,,ROOT,LIB,ONLY='']=process.argv,A=path.join(ROOT,'assets/models');await MeshoptSimplifier.ready;
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'draco3d.decoder':await draco.createDecoderModule(),'draco3d.encoder':await draco.createEncoderModule()});
const L=(c,id)=>path.join(LIB,c,id+'.glb');
// 玩家四個人物：近的一份、遠的一份（同一副骨架，遠處切換）。drop＝丟掉的手上道具，右手要空出來拿煙火筒
const body={skin:'face','*':'body'},who=[['lion_drum','hero_class','hero_class_lion_1',/^(prop|rb)/],['granny','newyear_tw','newyear_tw_hongbao',/^prop2$/],['lantern_kid','newyear_tw','newyear_tw_milkcan',null],['baoma','newyear_tw','newyear_tw_baoma',/^(prop$|leg_|chive_)/]];
// 高地上放煙火的人（裝飾）
const crowd=[['crowd_fire','people_villager','people_villager_firework',null],['crowd_rocket','hero_class','hero_class_rocket_1',null],['crowd_bee','newyear_tw','newyear_tw_beehiveman',null]];
const far={glow:'glow','*':'paint'},house=[['old_street','arch_taiwan',3600],['mazu_temple','arch_taiwan',3800],['merchant_tower','arch_taiwan',2600],['inn','arch_eastasia',3200],['lantern_gate','arch_eastasia',3000],['wood_pagoda','arch_eastasia',3000],['he_san','house_tw',2800],['st_wood','house_tw',2400],['chalou','arch_song_ming',3400],['shizi','arch_song_ming',3000]];
const jobs=[
 ...who.flatMap(([o,c,i,d])=>[{src:L(c,i),out:'lite/'+o,tris:6800,skin:1,face:1,mats:body,dropBones:d},{src:L(c,i),out:'lite/'+o+'_far',tris:2000,err:.02,skin:1,face:1,mats:body,dropBones:d}]),
 ...crowd.map(([o,c,i])=>({src:L(c,i),out:'lite/'+o,tris:1500,err:.02,skin:1,face:1,mats:body})),
 ...house.map(([i,c,t])=>({src:L(c,c+'_'+i),out:'map/bg_'+i,tris:t,err:.03,mats:far})),
 {src:L('fest_asia','fa_lantern_round'),out:'map/lantern_round',tris:300,cut:(m,v)=>m=='gold'&&v[1]>.2&&v[1]<.4,mats:{paper:'lamp','*':'gold'}},
 {src:L('fest_asia','fa_lantern_palace'),out:'map/lantern_palace',tris:900,mats:{glow:'lamp','*':'paint'}},
 {src:L('fest_asia','fa_stone_lion'),out:'map/stone_lion',tris:1100,mats:{'*':'paint'}},{src:L('fest_asia','fa_kumquat'),out:'map/kumquat',tris:650,err:.03,mats:{'*':'paint'}},
 {src:L('fest_asia','fa_firework_box'),out:'map/firework_box',tris:900,err:.02,mats:{'*':'paint'}},{src:L('fest_asia','fa_firecracker_string'),out:'map/cracker_string',tris:900,err:.02,mats:{'*':'paint'}},
];
for(const j of jobs){
 if(ONLY&&!j.out.includes(ONLY))continue;
 const doc=await io.read(j.src),R=doc.getRoot(),buf=R.listBuffers()[0],M={},acc=(t,a)=>doc.createAccessor().setType(t).setArray(a).setBuffer(buf);
 let faceTex=null;if(j.face)faceTex=R.listMaterials().find(m=>m.getName()=='skin').getBaseColorTexture();
 const mat=n=>M[n]||=doc.createMaterial(n).setRoughnessFactor(.85).setMetallicFactor(0);
 if(!j.skin)for(const n of R.listNodes())n.setSkin(null);
 for(const mesh of R.listMeshes())for(const p of mesh.listPrimitives()){
  const n=p.getMaterial().getName(),t=n in j.mats?j.mats[n]:j.mats['*'];if(t==null){p.dispose();continue}
  // 丟掉手上道具（權重主要在道具骨頭的三角形）
  if(j.dropBones){const jt=R.listSkins()[0].listJoints(),J=p.getAttribute('JOINTS_0'),W=p.getAttribute('WEIGHTS_0'),I=p.getIndices().getArray(),bad=new Uint8Array(J.getCount()),a=[],b=[];
   for(let i=0;i<bad.length;i++){J.getElement(i,a);W.getElement(i,b);let k=0;for(let q=1;q<4;q++)if(b[q]>b[k])k=q;bad[i]=j.dropBones.test(jt[a[k]].getName())?1:0}
   const o=[];for(let i=0;i<I.length;i+=3)if(!bad[I[i]]&&!bad[I[i+1]]&&!bad[I[i+2]])o.push(I[i],I[i+1],I[i+2]);if(!o.length){p.dispose();continue}p.setIndices(acc('SCALAR',new Uint32Array(o)))}
  if(j.cut){const V=p.getAttribute('POSITION'),I=p.getIndices().getArray(),o=[],v=[];for(let i=0;i<I.length;i+=3){V.getElement(I[i],v);if(!j.cut(n,v))o.push(I[i],I[i+1],I[i+2])}p.setIndices(acc('SCALAR',new Uint32Array(o)))}
  if(!j.skin){p.setAttribute('JOINTS_0',null);p.setAttribute('WEIGHTS_0',null);p.setAttribute('TEXCOORD_0',null)}
  // 頂點色統一成三個分量，並乘上材質的底色
  const C=p.getAttribute('COLOR_0'),f=p.getMaterial().getBaseColorFactor(),N=p.getAttribute('POSITION').getCount(),o=new Float32Array(N*3),c=[1,1,1];for(let i=0;i<N;i++){C?.getElement(i,c);o.set([c[0]*f[0],c[1]*f[1],c[2]*f[2]],i*3)}p.setAttribute('COLOR_0',acc('VEC3',o));
  p.setMaterial(mat(t));
 }
 for(const m of R.listMaterials())if(!Object.values(M).includes(m))m.dispose();
 if(faceTex&&M.face)M.face.setBaseColorTexture(faceTex);
 doc.setLogger({debug(){},info(){},warn(){},error:console.error});await doc.transform(F.prune({keepLeaves:true,keepAttributes:true}),F.weld(),F.join());
 const prims=()=>R.listMeshes().flatMap(m=>m.listPrimitives()),cnt=()=>prims().reduce((s,p)=>s+p.getIndices().getCount()/3,0),n0=cnt();
 for(let k=0,err=j.err||.006;k<8&&cnt()>j.tris*1.05;k++,err*=1.8){const r=j.tris/cnt();
  for(const p of prims()){const I=new Uint32Array(p.getIndices().getArray()),V=new Float32Array(p.getAttribute('POSITION').getArray());
   if(I.length<90)continue;const[o]=MeshoptSimplifier.simplify(I,V,3,Math.max(30,Math.round(I.length/3*r)*3),err,['Permissive','Prune']);if(o.length)p.setIndices(acc('SCALAR',new Uint32Array(o)));F.compactPrimitive(p)}}
 await doc.transform(F.prune({keepLeaves:true,keepAttributes:true}),F.dedup({keepUniqueNames:true}),F.draco({quantizePosition:13,quantizeNormal:9,quantizeColor:9,quantizeTexcoord:12}));
 const out=path.join(A,j.out+'.glb');fs.mkdirSync(path.dirname(out),{recursive:true});await io.write(out,doc);
 console.log(j.out.padEnd(26),String(n0).padStart(6),'→',String(cnt()).padStart(5),(fs.statSync(out).size/1024|0)+'KB',prims().map(p=>p.getMaterial().getName()).join());
}
