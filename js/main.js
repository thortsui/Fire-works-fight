// 進入點：把 session（遊戲與連線）、view（3D）、hud、ui、輸入、聲音接起來。
import { GAME, MATCH, TEAM_NAMES, FFA_COLORS, TEAM_COLORS } from './config.js';
import { nearestFoe, boxSpot, canAct } from './sim.js';
import { createSession, loadName, saveName, blankName, codeFromUrl, linkFor, cleanName, okCode, loadSkin, saveSkin } from './session.js';
import { View } from './view.js';
import { Hud, BUFF } from './hud.js';
import { Device } from './device.js';
import { Ui } from './ui.js';
import { Guide } from './guide.js';
import { Input } from './input.js';
import * as snd from './sound.js';
import { hex } from './net.js';

const q = new URLSearchParams(location.search), $ = i => document.getElementById(i), T = window.FW_TEST || null, OK = 'cnyfwMatchOk';
const view = new View($('gl')), hud = new Hud(), secret = hex(16); let face = 0, s = null, frame = null, mig = null, mode = 'home', tipT = 0, fireT = 0, seq = 0, ready = false, skin = loadSkin(), agreed = false, alive = false, fresh = true, queue = [], rushed = false; try { agreed = localStorage.getItem(OK) === '1'; } catch { }
const room = () => s?.room || null, meP = () => room()?.players.find(p => p.id === s.me), who = id => room()?.players.find(p => p.id === id) || room()?.result?.stats.find(p => p.id === id), nameOf = id => who(id)?.name || '玩家', mine = () => frame?.actors.find(a => a.id === s?.me), skinOf = id => frame?.actors.find(a => a.id === id)?.skin ?? 0;

/* 首頁與等待室的展示角色 */
const man = (id, x, z, yaw, color, team) => ({ id, x, y: 0, z, yaw, vx: 0, vz: 0, act: 'idle', actT: 0, buff: null, buffT: 0, safe: 0, team, color, skin: id - 901, k: 0, d: 0 });
const menu = { mode: 'team', phase: null, left: GAME.time, pre: 0, score: [0, 0], rockets: [], boxes: [], gifts: [], events: [], actors: [man(901, -1.1, 9, .15, TEAM_COLORS[0], 0), man(902, 1.1, 9, -.15, TEAM_COLORS[1], 1), man(903, -3, 8.2, .35, TEAM_COLORS[0], 0), man(904, 3, 8.2, -.35, TEAM_COLORS[1], 1)] };

const act = {
  click() { snd.unlock(); snd.play('click'); }, mute() { snd.unlock(); snd.setMuted(!snd.isMuted()); return snd.isMuted(); },
  /** 沒填回傳 ''（房主會自動取名）；太長回傳 null */
  name(v) { const n = saveName(v) || (blankName(v) ? '' : null); if (n === null) { ui.err('名字最多 8 個字'); $('name').focus(); return null; } $('name').value = n; return n; },
  host(v) { const n = this.name(v); if (n !== null) this.enter(n, x => x.host(), '正在開房間'); },
  join(v, c) { const n = this.name(v); if (n === null) return; if (!okCode(c)) { ui.err('房號是 6 位數字'); return; } this.enter(n, x => x.join(c), '正在加入房間 ' + c); },
  async enter(name, go, text, offline = false) {
    const my = ++seq; ui.err(''); ui.busy(text, null, true); this.drop(); if (s) s.leave(); const x = this.pend = make(name, offline);
    try { await go(x); if (my !== seq) { x.leave(); return; } this.pend = null; s = x; mig = null; ui.busy(null); if (!offline) try { history.replaceState(null, '', linkFor(x.code).replace(location.origin, '') + (q.has('debug') ? '&debug' : '')); } catch { } phase(room().phase); refresh(); teach(); }
    catch (e) { if (my !== seq) return; this.pend = null; ui.busy(null); ui.err(e.message || '連線失敗，請再試一次'); if (e.code === undefined) console.error(e); }
  },
  /** 選造型：記在這台裝置，連線中就告訴大家 */
  skin(v) { if (s && room() && s.setSkin(v) === false) return; if (s) s.skin = v; skin = v; saveSkin(v); ui.skin(v); },
  /** 自由配對：第一次先看提醒，同意才連線。名字不會交給配對的房間 */
  match() {
    if (!agreed) return ui.consent(true); seq++; ui.err(''); saveName($('name').value); this.drop(); if (s) s.leave(); this.clearLink(); const x = s = make('', false, true); mig = null; seeking();
    x.match().catch(e => { if (s !== x) return; s = null; home(); ui.err(e.code ? e.message : '連線失敗，請再試一次'); if (!e.code) console.error(e); });
  },
  agreed: () => agreed, agree() { if (agreed) return; agreed = true; try { localStorage.setItem(OK, '1'); } catch { } this.match(); }, matching: () => !!s?.mt, waiting: () => !!s?.mt && room()?.phase === 'lobby',
  /** 等太久，改玩別的 */
  instead(to) { s?.leave(); if (to === 'solo') this.soloMenu($('name').value); else this.host($('name').value); },
  /** 電腦模式：先選設定，按開始才建立離線房 */
  soloMenu(v) { if (this.name(v) !== null) soloScreen(); }, home() { home(); }, offline: () => !!s?.offline,
  solo(o) { const n = this.name($('name').value); if (n !== null) this.enter(n, x => x.solo(o), '準備中', true); else home(); },
  bots(d) { const r = room(); if (s?.isHost && r) s.setBots(Math.max(0, r.players.filter(p => p.bot).length + d)); }, mode(m) { if (s?.isHost) s.setMode(m); }, swap() { s?.swapTeam(); },
  /** 正在連的那一個馬上停掉，不然會在背景連上，房主那邊多出一個人 */
  drop() { const x = this.pend; this.pend = null; x?.leave(); }, cancel() { seq++; this.drop(); ui.busy(null); }, clearLink() { const u = new URLSearchParams(location.search); u.delete('room'); try { history.replaceState(null, '', location.pathname + (u.size ? '?' + u : '')); } catch { } },
  start() { s?.start(); }, restart() { s?.restart(); }, toLobby() { if (s?.mt) s.leave(); else if (s?.offline) { s.leave(); soloScreen(); } else s?.toLobby(); }, kick(id) { s?.kick(id); }, leave() { s?.leave(); },
};
const guide = new Guide(act); for (const i of ['bguide', 'mguide']) $(i).addEventListener('click', () => { act.click(); guide.show(); });
/** 朋友加入後自動跳一次玩法；同一間房只跳一次。房主不跳，因為要給人掃 QR Code */
function teach() { const r = room(); if (!r || s.isHost || s.offline || s.mt || r.phase !== 'lobby') return; const k = 'cnyfw-taught-' + r.code; try { if (sessionStorage.getItem(k)) return; sessionStorage.setItem(k, '1'); } catch { if (teach.last === r.code) return; } teach.last = r.code; guide.show(); }
const ui = new Ui(act), device = new Device(view, d => ui.device(d)); ui.mute(snd.isMuted());

/* ---------- 操作 ---------- */
const canAim = () => { const a = mine(); return !!s && !!a && !mig && room()?.phase === 'play' && a.act !== 'dead'; };
const input = new Input({ zone: $('zone'), stick: $('stick'), knob: $('knob'), look: $('look'), onLook: (x, y) => view.spin(x, y), buttons: hud.btn, aim: {
  /** 放煙火冷卻只有 1.5 秒，可以先按住瞄準；放箱子要冷卻好才能按 */
  start: i => { snd.unlock(); if (!canAim()) return false; const c = mine().cd[i]; if (i === 1 && c > .2) { deny(i, '冷卻中'); return false; } return true; },
  show: A => { hud.aim(A); if (!A) view.aim(null); }, inCancel: (x, y) => hud.inCancel(x, y),
  fire: A => {
    if (!canAim()) return; const a = mine(), y = A.drag ? aimYaw(A) : undefined; if (a.cd[A.i] > .2) return deny(A.i, '冷卻中'); sendInput(); if (A.i === 1 && a.act !== 'windup' && !boxSpot(frame, a, y ?? face).ok) return deny(1, '這裡不能放');
    s.skill(A.i, y ?? (A.i === 1 ? face : undefined)); if (y !== undefined) face = y; hud.press(A.i); if (A.i === 0 && canAct(a.act)) snd.play('throw', .6); navigator.vibrate?.(12);
  } } });
function deny(i, t) { hud.deny(i); hud.say(t); snd.play('no', .5); }
/** 系統訊息：遊戲中和其他提示共用畫面中間那一格，才不會疊在排名、強化上；其他畫面用上方的小條 */
function note(t, sub = '') { if (mode === 'game') hud.say(t, sub, true); else ui.toast(sub ? t + '：' + sub : t); }
/** 拖曳方向以鏡頭為準換成世界方向 */
const aimYaw = A => view.camYaw - Math.atan2(A.dx, -A.dy);
/** 瞄準線現在指哪裡：拖曳的方向；沒拖就是放開後會發生的事（煙火朝最近的敵人，箱子朝正前方） */
function preview(A) { const a = mine(), f = !A.drag && A.i === 0 ? nearestFoe(frame.actors, a) : null, yaw = A.drag ? aimYaw(A) : f ? Math.atan2(f.x - a.x, f.z - a.z) : face; return A.i === 0 ? { kind: 'fire', yaw, ok: !A.out } : { kind: 'box', yaw, ok: !A.out && boxSpot(frame, a, yaw).ok }; }
/** 螢幕方向換成世界方向；沒推搖桿時維持原本面向 */
function sendInput() { const i = input.read(), l = Math.min(1, Math.hypot(i.x, i.y)); let mx = 0, mz = 0; if (l > .05) { const a = view.camYaw - Math.atan2(i.x, i.y); mx = Math.sin(a) * l; mz = Math.cos(a) * l; face = a; } s.input({ mx, mz, yaw: face }); }

/* ---------- 換畫面 ---------- */
function make(name, offline, match) {
  const o = { name, skin }; if (match) Object.assign(o, { match, secret, slotPrefix: T?.slotPrefix }); if (offline) o.offline = true; else if (T?.transport) o.transport = T.transport;
  const x = createSession(o), my = f => (...a) => { if (s === x) f(...a); };
  x.on('change', my(refresh)); x.on('phase', my(phase)); x.on('event', my(event)); x.on('migrate', my(m => { mig = m.state === 'waiting' || m.state === 'chosen' ? m : null; ui.migrate(m, nameOf, x.me); gate(); if (m.state === 'resumed' && m.newHostId) m.newHostId === x.me ? note('你是新的房主') : note('新房主', nameOf(m.newHostId)); }));
  x.on('seek', my(seeking)); x.on('error', my(e => note(e.msg || e.message || '發生錯誤'))); x.on('end', my(e => { s = null; mig = null; ui.migrate(null); ui.ask(false); if (['left', 'kicked'].includes(e.why)) act.clearLink(); home(); if (e.why !== 'left') ui.err(e.msg); })); return x;
}
const playing = () => !!s && !mig && ['countdown', 'play'].includes(room()?.phase) && !!mine() && mine().act !== 'dead';
/** 能不能操作。被炸倒、換房主、換畫面時關掉，搖桿、視角、瞄準一起歸零 */
const gate = () => input.enable(playing());
const still = () => { view.aim(null); view.snap = true; };
function home() { mode = 'home'; frame = menu; ui.consent(false); guide.hide(); snd.music(true); still(); view.shift(1, .7); hud.show(false); gate(); document.body.dataset.at = 'home'; ui.screen('home'); ui.home(loadName(), codeFromUrl()); try { if (!codeFromUrl()) history.replaceState(null, '', location.pathname + (q.has('debug') ? '?debug' : '')); } catch { } }
/** 配對畫面：還在找房間或在等人 */
function seeking() { mode = 'match'; snd.music(true); still(); view.shift(0, 0); hud.show(false); gate(); document.body.dataset.at = 'match'; ui.screen('match'); waiting(); }
function waiting() { if (mode !== 'match' || !s) return; const r = room(), n = r ? r.players.filter(p => p.on).length : 0; ui.match(r, s.me, s.isHost, s.since ? Date.now() - s.since : 0); guide.status(r?.count > 0 ? `${r.count} 秒後開始` : r ? `目前 ${n}／${MATCH.need} 人` : '正在找人'); }
setInterval(waiting, 500);
function soloScreen() { home(); mode = 'solo'; document.body.dataset.at = 'solo'; ui.screen('solo'); ui.solo(); }
function intro() { const p = meP(), t = room().mode === 'team'; if (p) hud.tip(t ? `你是${TEAM_NAMES[p.team]}` : '自由對戰', t ? `全隊炸倒最多人就贏，${GAME.time}\u00a0秒` : `每個人都是敵人，炸倒最多人就贏，${GAME.time}\u00a0秒`); $('role').style.setProperty('--c', p ? t ? TEAM_COLORS[p.team] : FFA_COLORS[p.ci % FFA_COLORS.length] : ''); tipT = 3.6; }
function phase(p) {
  if (p !== 'lobby') guide.hide(); if (p === 'lobby') frame = menu; if (p === 'lobby' || p === 'countdown') view.fx?.clear?.();
  if (p === 'lobby' && s.mt) seeking();
  else if (p === 'lobby') { mode = 'lobby'; snd.music(true); still(); view.shift(0, 0); hud.show(false); document.body.dataset.at = 'lobby'; ui.screen('lobby'); }
  else if (p === 'countdown' || p === 'play') {
    if (mode !== 'game' || p === 'countdown') { mode = 'game'; still(); view.shift(0, 0); fresh = true; queue = []; hud.show(false); hud.show(true); hud.setMode(room().mode); document.body.dataset.at = 'game'; ui.screen(null); intro(); } if (p === 'play') { hud.count('開始！'); snd.play('go'); setTimeout(() => hud.count(''), 700); }
  } else if (p === 'result') { const R = room().result, w = R?.winner, me = R?.stats.find(o => o.id === s.me), won = me && w >= 0 && (R.mode === 'team' ? me.team === w : me.id === w); mode = 'result'; snd.music(true); hud.show(false); document.body.dataset.at = 'result'; ui.screen('result'); snd.play(w < 0 || won || !me ? 'win' : 'lose'); view.fx?.finale?.(12, v => snd.play('boom', v)); fireT = 6; still(); view.shift(1, 1); }
  gate(); refresh();
}
function refresh() { const r = room(); if (!r) return; if (s.mt && r.phase === 'lobby') return waiting(); if (r.phase === 'lobby') { guide.status(`目前 ${r.players.filter(p => p.on).length} 人` + (s.isHost ? '' : '，等房主開始')); ui.lobby(r, s.me, s.isHost, s.link); } else if (r.phase === 'result') ui.result(r, s.me, s.isHost); }

/* ---------- 遊戲裡發生的事：聲音和文字（爆炸等畫面效果由 view 讀 frame.events） ---------- */
const vol = e => { const a = mine() || { x: 0, z: 0 }, o = e.x === undefined ? frame?.actors.find(b => b.id === e.id) || a : e; return 1 / (1 + Math.hypot(o.x - a.x, o.z - a.z) * .08); };
function event(e) {
  const me = s.me, v = vol(e), tag = id => ({ name: nameOf(id), color: frame?.actors.find(a => a.id === id)?.color || '#fff' });
  if (e.t === 'boom') snd.play(e.r > 3 ? 'big' : 'boom', Math.min(1, v * (e.r > 3 ? 1.3 : 1.1))); else if (e.t === 'fire') snd.play('rocket', v * .9); else if (e.t === 'boxput') snd.play('put', v); else if (e.t === 'boxbreak') snd.play('crack', v);
  else if (e.t === 'hit') { hud.kill(tag(e.by), tag(e.id), e.by === me || e.id === me); if (e.id === me) { hud.flash(); hud.say('被炸倒了！', `${nameOf(e.by)} 炸到你`); snd.play('knock'); navigator.vibrate?.(90); } else if (e.by === me) { hud.say('炸倒了！', nameOf(e.id)); snd.play('hit', .8); } }
  else if (e.t === 'spawn') { if (e.id === me) snd.play('spawn', .8); } else if (e.t === 'pick') { snd.play('gift', e.id === me ? 1 : v * .4); if (e.id === me) { hud.say(BUFF[e.buff]?.[1] || '撿到紅包！'); navigator.vibrate?.(30); } }
}

/** 進入最後 30 秒：提示一次加音效。太晚才加入、或剛從背景回來就不提示 */
function rush(left) { const on = left <= GAME.rush; if (on && !rushed && left > GAME.rush - 3) { if (hud.busy()) return; /* 等「新房主」之類的訊息收掉再說，免得疊在一起 */ hud.say(`最後 ${GAME.rush} 秒！`, '冷卻減半', true); snd.play('go'); } rushed = on || rushed && left < GAME.rush + 5; }
let last = performance.now(), perfT = 0, sumMs = 0, nMs = 0;
function loop(now) {
  requestAnimationFrame(loop); const ms = Math.max(0, now - last); last = now; if (document.hidden) return; const dt = Math.min(.05, ms / 1000); view.measure?.(ms); if (ms < 500) { sumMs += ms; nMs++; } if ((perfT += dt) > 1 && nMs) { perfT = 0; s?.reportPerf({ frameMs: sumMs / nMs }); sumMs = nMs = 0; }
  const live0 = !!s && !!room() && room().phase !== 'lobby'; if (live0 && !fresh && playing()) sendInput(); const f = s ? s.frame(now) : null, r = room(), live = !!s && !!r && r.phase !== 'lobby';   // frame() 裡可能剛好開局或結束，所以之後再看一次
  if (live && f?.actors.length) frame = f; else if (!live) frame = menu; const a = live ? mine() : null, up = !!a && a.act !== 'dead';
  if (a) { if (fresh || (up && !alive)) { face = a.yaw; if (fresh) view.snap = true; fresh = false; } if (up && ['windup', 'fire', 'place'].includes(a.act) && Math.hypot(input.x, input.y) < .05 && !input.keys.size) face = a.yaw; } alive = up; if (input.on !== playing()) gate();
  const R = r?.result, res = live && r.phase === 'result' && R, best = res ? R.winner < 0 ? s.me : R.mode === 'ffa' ? R.winner : a?.team === R.winner ? s.me : [...frame.actors].sort((p, q) => q.k - p.k).find(p => p.team === R.winner)?.id ?? s.me : s?.me;
  if (input.aim) { input.aimKeys(); if (!canAim()) input.aimEnd(false); } if (input.aim) view.aim(preview(input.aim));
  view.update(mig ? 0 : dt, frame, { me: best, skinOf, mode: !live ? 'menu' : res ? 'result' : a ? 'follow' : 'watch', mood: res ? b => R.winner < 0 ? null : (R.mode === 'ffa' ? b.id : b.team) === R.winner ? 'cheer' : 'sad' : null });
  if (live && r.phase !== 'result' && f?.actors.length) { hud.update(f, s.me, nameOf); if (r.phase === 'countdown' && f.pre > 0 && hud.count('' + Math.ceil(f.pre))) snd.play('tick'); if (r.phase === 'play') { snd.music(true, !mig && f.left <= 10); if (!mig) rush(f.left); } if (tipT > 0 && (tipT -= dt) <= 0) hud.tip(); }
  if (mode === 'result' && (fireT -= dt) <= 0) { fireT = 1.4; snd.play('firework', .4); }
  device.step(dt, !live && !input.on && $('busy').hidden && ['home', 'solo', 'lobby'].includes(mode)); snd.sky(view); hud.names(view, live ? frame.phase === 'countdown' ? frame.actors.filter(a => a.id !== s.me) : frame.actors : [], s?.me, nameOf); view.render();
}
document.addEventListener('pointerdown', () => snd.unlock(), { passive: true });
(async () => {
  ui.busy('載入中', 0); try { await view.load(p => ui.busy('載入中', p)); } catch (e) { console.error(e); ui.busy('載入失敗，請重新整理網頁', null); return; }
  ui.skins(skin); if (q.has('q')) { view.lock = true; view.setLevel(+q.get('q') || 0); } ui.busy(null); home(); ready = true; last = performance.now(); requestAnimationFrame(loop);
})();
if (q.has('debug')) window.fw = { view, hud, ui, act, input, get s() { return s; }, get frame() { return frame; }, get ready() { return ready; }, menu, cleanName, device, guide };
