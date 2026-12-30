// 煙火大戰的聲音：煙火發射、爆炸、遠處煙火、點火、背景音樂、人群是 assets/audio 的真實錄音或演奏（來源與授權見 assets/audio/來源.md）；其他音效用 WebAudio 當場合成。
// 接法：fx 遊戲音效、duck（amb 人群、mus 音樂，大聲音效時讓開）→ 壓縮 → 限幅；shot 煙火和 sky 遠處煙火直接 → 限幅，才會比其他聲音大。
// 限幅 → out；spark 散花劈啪不經過限幅，直接 → out，才不會被爆炸壓小聲。out → 壓圓尖峰（最大 .97，再多發一起爆也不會破音）→ 喇叭。靜音只關 out，切到背景整個暫停。
const KEY = 'cnyfwMute', PAD = .25, SONG = 43.68, CROWD = 26, FAST = 1.2, LAUGH = [0, 3.2, 6.4], VOL = { fx: 1, amb: .3, mus: .42, sing: 1.1, shot: 1.75, sky: .6, spark: 1 };
let ac = null, out = null, fx = null, amb = null, mus = null, duck = null, shot = null, sky_ = null, spark = null, bus = null, noiseBuf = null, muted = false; try { muted = localStorage.getItem(KEY) === '1'; } catch { }
// 自己的亂數：不動用 Math.random，測試固定種子時對局才不會被聲音影響
let seed = Date.now() | 0; const rnd = () => { seed = seed + 0x6d2b79f5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }, R = (a, b) => a + rnd() * (b - a);
export const isMuted = () => muted;
export function setMuted(v) { muted = v; try { localStorage.setItem(KEY, v ? '1' : '0'); } catch { } if (out) out.gain.setTargetAtTime(v ? 0 : 1, ac.currentTime, .02); if (ac && !v) load(); }
const vol = (v, to) => { const g = ac.createGain(); g.gain.value = v; g.connect(to); return g; };
/** 要在使用者點擊後呼叫，手機才會出聲 */
export function unlock() {
  if (!ac) {
    const A = window.AudioContext || window.webkitAudioContext; if (!A) return; ac = new A(); const top = ac.createDynamicsCompressor(), clip = ac.createWaveShaper(), c = ac.createDynamicsCompressor(); for (const [k, v] of [['threshold', -6], ['knee', 3], ['ratio', 20], ['attack', .012], ['release', .1]]) top[k].value = v;
    clip.curve = Float32Array.from({ length: 4097 }, (_, i) => { const x = (i / 2048 - 1) * 4, a = Math.abs(x); return a < .75 ? x : Math.sign(x) * (.75 + .22 * Math.tanh((a - .75) / .22)); }); out = vol(muted ? 0 : 1, vol(.25, clip)); top.connect(out); clip.connect(ac.destination);
    c.connect(vol(.45, top)); const pre = vol(.7, c); fx = bus = vol(VOL.fx, pre); duck = vol(1, pre); shot = vol(VOL.shot, top); sky_ = vol(VOL.sky, top); spark = vol(VOL.spark, out); amb = vol(VOL.amb, duck); mus = vol(VOL.mus, duck);
    noiseBuf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = rnd() * 2 - 1;
    document.addEventListener('visibilitychange', awake); addEventListener('pagehide', () => ac.suspend().catch(() => { })); addEventListener('pageshow', awake); nextF = R(2, 5); nextL = R(10, 20); awake();
  }
  if (ac.state !== 'running' && !document.hidden) ac.resume().catch(() => { }); if (!muted) load();
}
/** 切到背景就整個暫停，回來從原處接著播；環境聲的時間照音訊時鐘算，暫停時不會走，所以不會一次補播一堆 */
let timer = null; function awake() { clearInterval(timer); timer = null; if (document.hidden) { ac.suspend().catch(() => { }); return; } ac.resume().catch(() => { }); timer = setInterval(around, 400); }
const env = (v, a, d, t) => { const g = ac.createGain(); g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(.0002, v), t + a); g.gain.exponentialRampToValueAtTime(.0001, t + a + d); g.connect(bus); return g; };
function tone(f0, f1, dur, v, type = 'sine', at = 0) { const t = ac.currentTime + at, o = ac.createOscillator(); o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur); o.connect(env(v, .006, dur, t)); o.start(t); o.stop(t + dur + .05); }
function noise(dur, v, f0, f1, q = .8, type = 'lowpass', at = 0) { const t = ac.currentTime + at, s = ac.createBufferSource(), f = ac.createBiquadFilter(); s.buffer = noiseBuf; s.loop = true; f.type = type; f.Q.value = q; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(40, f1), t + dur); s.connect(f).connect(env(v, .004, dur, t)); s.start(t, rnd() * .8); s.stop(t + dur + .05); }
const drum = (v, f, at) => { tone(f, f * .45, .22, v, 'sine', at); noise(.05, v * .4, 900, 300, 1, 'lowpass', at); };
const FX = {
  click: v => tone(700, 980, .07, .18 * v, 'triangle'), tick: v => { drum(.5 * v, 190, 0); tone(880, 880, .1, .16 * v, 'triangle'); }, go: v => { drum(.8 * v, 150, 0); for (const f of [523, 659, 784]) tone(f, f, .5, .12 * v, 'triangle', .02); noise(.8, .12 * v, 6000, 2500, .5, 'highpass'); },
  // 爆炸：啪的一下、短短的爆開、又細又密的劈啪，沒有低音。只在錄音還沒載好時用
  boom: v => { noise(.05, 1.2 * v, 14000, 6000, .5); noise(.32, 3.4 * v, 2600, 900, .7, 'bandpass'); for (let i = 0; i < 30; i++) noise(.016, 1.7 * v, 5500, 2600, 1, 'bandpass', .12 + rnd() * .8); }, big: v => { noise(.06, 1.3 * v, 13000, 5000, .5); noise(.05, 1.1 * v, 12000, 5000, .5, 'lowpass', .07); noise(.45, 4 * v, 2300, 800, .7, 'bandpass'); for (let i = 0; i < 44; i++) noise(.016, 1.9 * v, 5200, 2400, 1, 'bandpass', .15 + rnd()); }, hit: v => { tone(420, 210, .3, .3 * v, 'sawtooth'); tone(300, 480, .22, .22 * v, 'square', .08); }, knock: v => { drum(.8 * v, 230, 0); noise(.18, .35 * v, 1500, 300); tone(500, 1300, .35, .14 * v, 'sine', .04); }, reflect: v => { tone(300, 1200, .22, .35 * v, 'triangle'); tone(1500, 1500, .4, .14 * v, 'sine', .05); }, puff: v => { tone(120, 340, .3, .4 * v, 'triangle'); noise(.3, .15 * v, 400, 1600, 1, 'bandpass'); },
  // 箱子放下：木頭落地；箱子壞掉：木板碎裂；復活：往上的三個音；被炸倒
  put: v => { drum(.6 * v, 210, 0); noise(.07, .3 * v, 1800, 500, 1.5, 'bandpass'); tone(330, 180, .1, .2 * v, 'square', .01); }, crack: v => { noise(.22, .5 * v, 2400, 300, .9, 'bandpass'); for (let i = 0; i < 4; i++) drum(.35 * v, 260 - i * 30, i * .05); }, spawn: v => [523, 784, 1047].forEach((f, i) => tone(f, f, .2, .15 * v, 'triangle', i * .07)),
  gift: v => [784, 988, 1175, 1568, 2093].forEach((f, i) => { tone(f, f, .32, .17 * v, 'triangle', i * .055); tone(f * 2, f * 2, .2, .05 * v, 'sine', i * .055); }), giftdrop: v => { tone(1900, 900, .9, .05 * v, 'sine'); drum(.35 * v, 170, 1.16); tone(1568, 1568, .3, .07 * v, 'triangle', 1.18); },
  throw: v => { noise(.2, .1 * v, 7000, 8000, 1, 'bandpass'); noise(.35, .2 * v, 7500, 9000, 1, 'bandpass', .15); }, rocket: v => { noise(.4, .8 * v, 8000, 5500, .8, 'bandpass'); for (let i = 0; i < 6; i++) noise(.012, .35 * v, 8000, 6000, 1, 'bandpass', rnd() * .3); }, pickup: v => { tone(784, 784, .1, .16 * v, 'triangle'); tone(1175, 1175, .16, .16 * v, 'triangle', .08); }, dead: v => { tone(380, 70, .9, .4 * v, 'sawtooth'); drum(.9 * v, 110, .75); }, firework: () => firework({ far: .25 }), no: v => tone(220, 180, .08, .12 * v, 'square'),
  win: v => [523, 587, 659, 784, 1047].forEach((f, i) => { tone(f, f, i > 3 ? .8 : .2, .2 * v, 'triangle', i * .13); drum(.4 * v, 160, i * .13); }), lose: v => [440, 392, 330, 262].forEach((f, i) => tone(f, f, .32, .17 * v, 'triangle', i * .2)),
}, last = {};
/** 真實錄音（檔名 sk_名稱）和音量；還沒載好或抓不到就用上面同名的合成音。TAKE：同一種聲音有好幾段，輪流用 */
const SKILL = { throw: .6, rocket: .24, boom1: .95, boom2: 1, boom3: 1, big: 1.2 }, TAKE = { boom: ['boom1', 'boom2', 'boom3'] }, SKY = ['sky_boom1', 'sky_boom2'], CRACK = ['sk_crackle1', 'sk_crackle2', 'sk_crackle3'];
/** 同時最多幾聲。滿了就讓最小聲、快播完的那一聲停掉；新的更小聲就不播 */
const MOST = { shot: 5, rocket: 3, sky: 5, spark: 4 }, live = { shot: [], rocket: [], sky: [], spark: [] };
function room(k, v, t, dur) {
  const L = live[k] = live[k].filter(o => o.end > ac.currentTime); if (L.length >= MOST[k]) { const left = o => o.v * Math.min(1, (o.end - t) / (o.end - o.at)), q = L.reduce((a, b) => left(b) < left(a) ? b : a); if (left(q) >= v) return null; q.g.gain.setTargetAtTime(0, ac.currentTime, .012); q.s.stop(ac.currentTime + .08); L.splice(L.indexOf(q), 1); }
  const o = { v, at: t, end: t + dur }; L.push(o); return o;
}
/** 放一段錄音；cut＝高頻留到幾赫茲，越遠越悶（只悶一點點） */
function clipAt(b, v, to, cut, k, at = 0, pitch = R(.95, 1.06)) {
  const t = ac.currentTime + at, o = k && room(k, v, t, (b.duration - b.lead) / pitch); if (k && !o) return; const s = ac.createBufferSource(), g = vol(v, to); s.buffer = b; s.playbackRate.value = pitch; if (cut < 16000) { const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = .4; f.frequency.value = cut; s.connect(f).connect(g); } else s.connect(g); s.start(t, b.lead); if (o) { o.s = s; o.g = g; }
}
/** 有錄音就播並回傳 true。每次音高略有不同，連續用才不會一模一樣；跳過 mp3 開頭的編碼空白，按下就有聲 */
let took = ''; function sample(n, v) { const L = (TAKE[n] || [n]).filter(k => buf['sk_' + k]), P = L.length > 1 ? L.filter(k => k !== took) : L, k = P[rnd() * P.length | 0]; if (!k || !SKILL[k]) return false; if (TAKE[n]) took = k; const loud = LOUD.has(n); clipAt(buf['sk_' + k], (loud && n !== 'rocket' ? v ** 1.25 : v) * SKILL[k], loud ? shot : fx, loud ? 5000 + 13000 * v : 2e4, loud ? n === 'rocket' ? 'rocket' : 'shot' : null); if (n === 'boom') scatter(v, spark, .1, 'spark'); if (n === 'big') { scatter(v * 1.2, spark, .1, 'spark'); scatter(v * 1.1, spark, .4, 'spark'); } count.skill[n] = (count.skill[n] || 0) + 1; return true; }
/** 爆開之後的散花，嘩啦嘩啦約 1 秒；大顆連著兩次。cut 比爆炸高，遠的也聽得出是劈啪 */
function scatter(v, to, at, kind, cut = 7000 + 11000 * v) { const L = CRACK.filter(n => buf[n]); if (!L.length) return; count.spark++; if (kind) v /= 1 + .3 * live[kind].filter(o => o.end > ac.currentTime + .3).length;   // 混戰時後面的散花小聲一點，才聽得出一發一發
  clipAt(buf[L[rnd() * L.length | 0]], v, to, cut, kind, at, R(.95, 1.12)); }
/** 走 shot 的煙火聲 */
const LOUD = new Set(['boom', 'big', 'rocket']);
const lead = b => { const d = b.getChannelData(0); let i = 0; while (i < d.length && Math.abs(d[i]) < .01) i++; return i < d.length ? Math.max(0, i / b.sampleRate - .002) : 0; };
/** vol：0～1，依距離遞減；同一音效 45 毫秒內不重複（除非新的明顯更近），避免爆音 */
export function play(n, v = 1) { if (!ac || muted || ac.state !== 'running' || v < .02) return; const t = ac.currentTime, o = last[n]; if (o && t - o.t < .045 && v < o.v * 1.3) return; last[n] = { t, v }; if (!sample(n, v)) { const old = bus; if (LOUD.has(n)) bus = shot; try { FX[n]?.(LOUD.has(n) ? v * 1.7 : v); } finally { bus = old; } } const k = DUCK[n]; if (k) for (const [g, full] of [[duck.gain, 1], [sky_.gain, VOL.sky]]) { const l = full * (1 - k[0] * Math.min(1, v)); g.cancelScheduledValues(t); g.setTargetAtTime(l, t, .015); g.setTargetAtTime(full, t + k[1], .25); } }
/** 重要音效響的時候，音樂和環境聲先小聲：[降多少, 秒] */
const DUCK = { boom: [.75, .9], big: [.8, 1.2], hit: [.6, .4], knock: [.5, .3],  rocket: [.35, .4], dead: [.6, .9], win: [.75, 1.6], lose: [.75, 1.3], go: [.4, .6], tick: [.4, .2] };

/* 音檔：第一次點擊後才在背景下載，小的技能音效先一起抓，再依序抓大的；抓不到就安靜地略過，過一陣子再點擊會重試 */
const FILES = ['song', 'crowd', 'laugh', 'song_fast'], buf = {}; let busy = false, retry = 0;
const decode = b => new Promise((ok, no) => { const p = ac.decodeAudioData(b, ok, no); p?.catch?.(no); });
async function load() {
  if (busy || performance.now() < retry) return; busy = true;
  const get = async (n, then) => { if (!buf[n]) try { const r = await fetch(new URL(`../assets/audio/${n}.mp3`, import.meta.url)); if (!r.ok) throw 0; const b = await decode(await r.arrayBuffer()); then?.(b); buf[n] = b; return true; } catch { retry = performance.now() + 30000; } };
  await Promise.all(Object.keys(SKILL).map(n => get('sk_' + n, b => { b.lead = lead(b); }))); await Promise.all([...CRACK, ...SKY].map(n => get(n, b => { b.lead = lead(b); })));
  for (const n of FILES) if (await get(n)) { if (n === 'crowd') crowd(); else if (n !== 'laugh') tune(); }
  busy = false;
}
/** 循環播放：檔案前後各多放 PAD 秒的循環內容，解碼時開頭差幾十毫秒也不會有空隙 */
function loop(b, len, to, at, from = 0) { const s = ac.createBufferSource(); s.buffer = b; s.loop = true; s.loopStart = PAD; s.loopEnd = PAD + len; s.connect(to); s.start(at, PAD + from); return s; }

/* 人群聊天、笑聲、遠處煙火 */
let people = null, nextF = 0, nextL = 0, skyAt = -9; const count = { firework: 0, laugh: 0, spark: 0, skill: {} };
function crowd() { if (people) return; const t = ac.currentTime, g = vol(0, amb); g.gain.setTargetAtTime(1, t, 1); people = loop(buf.crowd, CROWD, g, t, R(0, CROWD)); }
const side = (p, to) => { if (!ac.createStereoPanner) return to; const n = ac.createStereoPanner(); n.pan.value = Math.max(-1, Math.min(1, p)); n.connect(to); return n; };
/** 一發遠處煙火：升空、爆開、散花，用錄音；抓不到抓不到就用合成的嘶嘶聲、爆開、劈啪。at＝幾秒後升空，rise＝升空秒數，pan＝左右，far＝0 近～1 遠 */
function firework({ at = 0, rise = R(.7, 1.2), pan = R(-.9, .9), far = rnd() } = {}) {
  if (!ac || muted || ac.state !== 'running') return; count.firework++; const f = ac.createBiquadFilter(), v = 1.2 - far * .7, b = at + rise + .02 + far * .08, old = bus; f.type = 'lowpass'; f.frequency.value = 11000 - far * 5000; f.connect(side(pan, sky_)); bus = f;
  const have = SKY.filter(n => buf[n]); if (have.length) { bus = old; const g = 1.15 - far * .6; if (buf.sk_rocket && rnd() < .8) clipAt(buf.sk_rocket, g * .25, f, 2e4, null, Math.max(at, at + rise - .4), R(.9, 1.05));   // 升空最後那一下嘶嘶，接到爆開
    scatter(g * .75, f, b + .12, null, 2e4); return clipAt(buf[have[rnd() * have.length | 0]], g, f, 2e4, 'sky', b, R(.85, 1.08)); }
  try {
    noise(.4, .12 * v, 7000, 9000, 1, 'bandpass', Math.max(at, at + rise - .4)); noise(.05, 1.2 * v, 12000, 5000, .5, 'lowpass', b); noise(.35, 1.3 * v, 2400, 900, .7, 'bandpass', b);
    for (let i = 0, n = R(14, 24) | 0; i < n; i++) { const x = rnd(); noise(.018, .9 * v * (1 - x * .6), R(4000, 7000), 3000, 1.4, 'bandpass', b + .12 + x * .8); }
  } finally { bus = old; }
}
/** 天空畫面剛升空的煙火配上聲音（只讀 sky_fire.js 的時間和位置，讀不到就略過） */
const skyT = []; export function sky(view) { const u = view.fire?.u, t = u?.t?.value, at = u?.at?.value; if (!t || !at) return; const y = Math.atan2(view.look.x - view.camPos.x, view.look.z - view.camPos.z); for (let i = 0; i < t.length; i++) { if (t[i] < 0 && !(skyT[i] < 0) && ac) { const p = at[i], d = Math.hypot(p.x, p.z); skyAt = ac.currentTime; firework({ rise: -t[i], pan: Math.sin(y - Math.atan2(p.x, p.z)) * 1.3, far: Math.max(.35, Math.min(1, (d - 30) / 40)) }); } skyT[i] = t[i]; } }
function around() {
  if (ac.state !== 'running') return; const t = ac.currentTime;
  if (t >= nextF) { nextF = t + R(8, 18); if (t - skyAt < 3) nextF = t + R(3, 7); else if (rnd() < .25) { const p = R(-.8, .8), far = rnd(); for (let i = 0, n = R(2, 4.99) | 0, at = 0; i < n; i++, at += R(.25, .7)) firework({ at, pan: p + R(-.25, .25), far }); } else firework(); }
  if (t >= nextL) { nextL = t + R(13, 30); if (buf.laugh && !muted) { count.laugh++; const s = ac.createBufferSource(); s.buffer = buf.laugh; s.connect(vol(R(.5, 1), side(R(-.8, .8), amb))); s.start(t, LAUGH[rnd() * 3 | 0], 3.1); } }
}

/* 背景音樂〈恭喜恭喜〉：song 是純音樂，song_fast 是同一份譜用 1.2 倍速重新演奏（音不會變高，還沒載好就先用變速代替）；vocal 是同長度、對齊的人聲；沒有人聲檔時只播純音樂 */
let want = false, rate = 1, song = null, sing = null, voice = null, t0 = 0, p0 = 0; const where = t => (p0 + (t - t0) * rate) % SONG;
/** 從目前的樂句位置開始播；位置一律用原速的秒數算 */
function put(t, soft) { const f = rate !== 1 && buf.song_fast, g = vol(0, mus), s = loop(f || buf.song, f ? SONG / FAST : SONG, g, t, where(t) / (f ? FAST : 1)); g.gain.setTargetAtTime(1, t, soft); s.playbackRate.value = f ? 1 : rate; s.vol = g; return s; }
/** on＝要不要播；fast＝最後 10 秒加快（只播純音樂，人聲淡出才不會變尖） */
export function music(on, fast = false) { want = on; const r = fast ? FAST : 1; if (song && on && r !== rate) { const t = ac.currentTime + .03, old = song; p0 = where(t); t0 = t; rate = r; song = put(t, .015); old.vol.gain.setTargetAtTime(0, t, .015); old.stop(t + .12); sing?.playbackRate.setValueAtTime(r, t); voice?.gain.setTargetAtTime(fast ? 0 : 1, t, fast ? .06 : .5); } else if (!song) rate = r; if (ac && !!song !== on || on && song && buf.vocal && !sing) tune(); }
function tune() {
  if (!want) { if (song) { const t = ac.currentTime; for (const s of [song, sing]) s?.stop(t + .05); song = sing = voice = null; } return; }
  const t = ac.currentTime + .03; if (!song && buf.song) { t0 = t; p0 = 0; song = put(t, .08); }
  if (song && !sing && buf.vocal) { voice = vol(0, vol(VOL.sing, mus)); sing = loop(buf.vocal, SONG, voice, t, where(t)); sing.playbackRate.value = rate; if (rate === 1) voice.gain.setTargetAtTime(1, t, .4); }
}
/** 測試用 */
export const debug = () => ({ ac, out, fx, amb, mus, duck, shot, sky: sky_, spark, live, buf, count, people, song, sing, voice, rate, want, timer, pos: song ? where(ac.currentTime) : null, firework });
