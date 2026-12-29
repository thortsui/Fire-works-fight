// 選單畫面：首頁、等待室、結算、換房主、各種提示。只負責 DOM，動作交給 main.js 的 act。
import { drawQR } from './qr.js';
import { GAME, BOT, MATCH, SKIN_NAMES, TEAM_NAMES, colorOf } from './config.js';
import { picker, face } from './skins.js';
import { grade } from './device.js';

const $ = i => document.getElementById(i), el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x !== undefined) e.textContent = x; return e; };
const S = d => `<svg viewBox="0 0 24 24" fill="none" stroke="#ffe2b0" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const I = { on: S('<path d="M4 9v6h4l5 4V5L8 9zM17 9a4 4 0 0 1 0 6M19.5 6.5a8 8 0 0 1 0 11"/>'), off: S('<path d="M4 9v6h4l5 4V5L8 9zM17 9l5 6M22 9l-5 6"/>'), full: S('<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>'), exit: S('<path d="M10 4H5v16h5M14 8l5 4-5 4M19 12H9"/>') };
/** 房號：全形轉半形，去掉空白、橫線等其他字（從聊天貼上時常有） */
const MODES = [['team', '兩隊對戰', '紅隊打藍隊，比全隊總分'], ['ffa', '自由對戰', '各打各的，比誰炸最多']];
const digits = v => v.normalize('NFKC').replace(/\D/g, '').slice(0, 6);
export class Ui {
  constructor(act) {
    this.act = act; this.qr = ''; this.room = null; const on = (i, f) => $(i).addEventListener('click', () => { act.click(); f(); });
    const nm = () => $('name').value, go = () => { if (!$('hlink').hidden) act.join(nm(), this.linkCode); };
    $('hform').addEventListener('submit', e => { e.preventDefault(); document.activeElement?.blur(); go(); }); on('bhost', () => act.host(nm())); on('bjoin', () => act.join(nm(), digits($('code').value))); on('bother', () => { this.linkCode = null; $('hlink').hidden = true; $('hnew').hidden = false; act.clearLink(); });
    $('name').addEventListener('input', () => this.err('')); const fix = e => { if (e.isComposing) return; const t = e.target, v = digits(t.value); if (t.value !== v) t.value = v; }; $('code').addEventListener('input', fix); $('code').addEventListener('compositionend', fix); $('code').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); act.join(nm(), digits(e.target.value)); } });
    on('bswap', () => act.swap()); on('bstart', () => act.start()); on('bexit', () => this.ask(true)); on('bagain', () => act.restart()); on('bback', () => act.toLobby()); on('bcancel', () => act.cancel()); on('ano', () => this.ask(false)); on('ayes', () => { this.ask(false); act.leave(); }); on('bmenu', () => this.ask(true)); on('bmatch', () => act.match()); on('mcancel', () => act.leave()); on('msafe', () => this.consent(true)); on('mpc', () => act.instead('solo')); on('mroom', () => act.instead('host')); on('cono', () => this.consent(false)); on('cook', () => { this.consent(false); act.agree(); }); on('bcopy', () => this.copy());
    this.modes('lmodes', m => act.mode(m)); this.modes('smodes', m => { this.so.mode = m; this.solo(); });
    this.so = { mode: 'team', bots: BOT.solo, team: null }; on('bsolo', () => act.soloMenu(nm())); on('sback', () => act.home()); on('sstart', () => act.solo({ ...this.so })); for (const b of $('steams').children) b.addEventListener('click', () => { act.click(); this.so.team = b.dataset.t === '' ? null : +b.dataset.t; this.solo(); });
    const step = (i, f) => { on(i, f); this.hold($(i), f); }; step('sminus', () => { this.so.bots--; this.solo(); }); step('splus', () => { this.so.bots++; this.solo(); }); step('nminus', () => act.bots(-1)); step('nplus', () => act.bots(1));
    $('bmenu').innerHTML = I.exit; $('bfull').innerHTML = I.full; $('bmute').addEventListener('click', () => this.mute(act.mute())); $('bfull').hidden = !document.fullscreenEnabled; $('bfull').addEventListener('click', () => { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen({ navigationUI: 'hide' }).then(() => screen.orientation?.lock?.('landscape')).catch(() => { }); });
  }
  /** 兩張模式卡 */
  modes(id, set) { $(id).append(...MODES.map(([m, n, d]) => { const b = el('button'); b.type = 'button'; b.dataset.m = m; b.append(el('b', '', n), el('span', '', d)); b.addEventListener('click', () => { this.act.click(); set(m); }); return b; })); }
  showMode(id, m, lock) { for (const b of $(id).children) { const v = b.dataset.m === m; b.classList.toggle('on', v); b.setAttribute('aria-pressed', v); b.disabled = !!lock; } }
  /** 加減鈕按住會連續加減。放開、滑出去、切到背景都會停 */
  hold(b, f) {
    let t = 0, ran = false; const stop = () => { clearTimeout(t); t = 0; }, go = () => { if (b.disabled || !b.offsetWidth) return stop(); ran = true; f(); t = setTimeout(go, 110); };
    b.addEventListener('pointerdown', () => { stop(); ran = false; t = setTimeout(go, 450); }); for (const n of ['pointerup', 'pointercancel', 'blur', 'pagehide']) addEventListener(n, stop); b.addEventListener('pointerleave', stop); document.addEventListener('visibilitychange', stop); addEventListener('touchend', e => { if (!e.touches.length) stop(); }, { passive: true });
    b.addEventListener('click', e => { if (ran) { ran = false; e.stopImmediatePropagation(); } }, true);
  }
  /** 這台裝置建議幾人：只提醒，不擋人。d＝device.js 的結果，null＝還沒量好 */
  device(d) { this.dev = d; if (!$('solo').hidden) this.advice('sdev', this.so.bots + 1); if (!$('lobby').hidden) this.advice('ldev', this.all || 1); }
  advice(id, all) {
    const e = $(id), n = this.dev?.n, over = n > 0 && all > n; e.classList.toggle('over', over); if (!this.dev) { e.textContent = '這台裝置的效能：檢測中…'; return; } if (!n) { e.textContent = '這台裝置的效能：無法判斷。會卡的話請減少人數。'; return; }
    e.replaceChildren(el('b', 'g' + grade(n), grade(n)), el('span', '', `這台裝置的效能（估計）：${grade(n)}。` + (n >= GAME.maxPlayers ? `${n} 人應該也跑得動。` : `建議 ${n} 人以下，會卡請減少人數。`)));
  }
  /** 選造型的三個地方，等模型載入、拍好圖才做 */
  skins(v) { this.sk = ['sskin', 'lskin', 'mskin'].map(i => picker($(i), v => { this.act.click(); this.act.skin(v); })); this.skin(v); }
  skin(v) { for (const f of this.sk || []) f(v); $('lsk').textContent = SKIN_NAMES[v] || '隨機'; }
  /** 配對前的提醒。read＝已經同意過，只是再看一次 */
  consent(on, read = this.act.agreed()) { $('consent').hidden = !on; $('match').inert = $('home').inert = on; if (!on) return; $('cono').hidden = read; $('cook').textContent = read ? '知道了' : '同意並配對'; $(read ? 'cook' : 'cono').focus({ preventScroll: true }); }
  /** 配對等待。r 是 null 代表還在找；wait＝已經等了幾毫秒 */
  match(r, me, isHost, wait) {
    const on = r ? r.players.filter(p => p.on).length : 0, w = Math.floor(wait / 1000), full = r?.count > 0; $('mnum').replaceChildren(...(full ? [el('b', '', r.count), ' 秒後開始'] : r ? [el('b', '', `${on}／${MATCH.need}`), ' 人'] : ['正在找人…']));
    $('mstat').textContent = full ? '人到齊了，準備開打！' : `已等 ${w < 60 ? w + ' 秒' : Math.floor(w / 60) + ' 分 ' + w % 60 + ' 秒'}，滿 ${MATCH.need} 人自動開始`; $('mslow').hidden = full || wait < MATCH.slow;
    const sig = JSON.stringify([r?.players.map(p => [p.id, p.name, p.on, p.own, p.skin]), me, isHost]); if (sig === this.msig) return; this.msig = sig;
    $('mlist').replaceChildren(...Array.from({ length: MATCH.need }, (_, i) => { const p = r?.players[i], li = el('li', p ? p.id === me ? 'me' : p.on ? '' : 'off' : 'none'); if (!p) { li.append(el('span', '', '等人中')); return li; } li.append(face(p.own ? p.skin : null), el('span', '', p.name)); if (p.id === me) li.append(el('em', '', '你')); if (isHost && p.id !== me) { const b = el('button', 'x', '✕'); b.type = 'button'; b.setAttribute('aria-label', '請離 ' + p.name); b.addEventListener('click', () => this.act.kick(p.id)); li.append(b); } return li; }));
  }
  mute(v) { $('bmute').innerHTML = v ? I.off : I.on; $('bmute').setAttribute('aria-label', v ? '打開聲音' : '靜音'); }
  screen(n) { for (const i of ['home', 'solo', 'lobby', 'match', 'result']) $(i).hidden = i !== n; $('bmenu').hidden = n !== null; if (n !== 'home') $('herr').textContent = ''; }
  home(name, code) { if (name && !$('name').value) $('name').value = name; this.linkCode = code || null; $('lcode').textContent = code || ''; $('hlink').hidden = !code; $('hnew').hidden = !!code; }
  /** 電腦模式的設定：模式、哪一隊、幾個 NPC */
  solo() {
    const o = this.so; o.bots = Math.max(1, Math.min(GAME.maxPlayers - 1, o.bots)); const all = o.bots + 1, team = o.mode === 'team'; this.showMode('smodes', o.mode); $('steams').hidden = $('steamh').hidden = !team;
    for (const b of $('steams').children) { const v = b.dataset.t === (o.team === null ? '' : '' + o.team); b.classList.toggle('on', v); b.setAttribute('aria-pressed', v); } $('snum').textContent = o.bots; $('sminus').disabled = o.bots <= 1; $('splus').disabled = all >= GAME.maxPlayers; this.advice('sdev', all);
    const a = Math.ceil(all / 2), b = all - a; $('stip').textContent = team ? `${a} 對 ${b}，${GAME.time / 60} 分鐘內全隊炸倒最多人的贏。` : `${all} 個人互打，${GAME.time / 60} 分鐘內炸倒最多人的贏。`;
  }
  err(t) { $('herr').textContent = t || ''; }
  busy(t, p, cancel) { $('busy').hidden = !t; if (t) { $('btext').textContent = t; $('bcancel').hidden = !cancel; const b = $('bbar'); b.parentNode.hidden = p == null; if (p != null) b.style.transform = `scaleX(${p})`; } }
  ask(v) { $('asktext').textContent = this.act.offline() || this.act.matching() ? '要離開這一局嗎？' : '要離開房間嗎？'; $('ask').hidden = !v; }
  toast(t) { const e = $('toast'); e.textContent = t; e.classList.add('on'); clearTimeout(this.tt); this.tt = setTimeout(() => e.classList.remove('on'), 2600); }
  async copy() { const t = this.link; let ok = false; try { await navigator.clipboard.writeText(t); ok = true; } catch { const a = el('textarea'); a.value = t; a.style.cssText = 'position:fixed;opacity:0'; document.body.append(a); a.select(); try { ok = document.execCommand('copy'); } catch { } a.remove(); } this.toast(ok ? '連結已複製，傳給朋友就能加入' : '複製失敗，請直接告訴朋友房號'); }

  lobby(r, me, isHost, link) {
    this.link = link; if (this.qr !== link) { this.qr = link; drawQR($('qr'), link, { size: 720, dark: '#4a1008' }); $('rcode').textContent = r.code; }
    const on = r.players.filter(p => p.on), mine = r.players.find(p => p.id === me), team = r.mode === 'team', npc = r.players.filter(p => p.bot).length; $('pn').textContent = `${on.length}／${GAME.maxPlayers}`;
    $('npc').hidden = !isHost; $('nnum').textContent = npc; $('nminus').disabled = !npc; $('nplus').disabled = r.players.length >= GAME.maxPlayers; this.all = r.players.length; $('ldev').hidden = !isHost; if (isHost) this.advice('ldev', this.all);
    const sig = JSON.stringify([r.players.map(p => [p.id, p.name, p.on, p.want, p.team, p.ci, p.own, p.skin]), r.mode, isHost, r.hostId, me]); if (sig === this.sig) return; this.sig = sig;
    const row = p => { const li = el('li', [p.id === me && 'me', !p.on && 'off', p.bot && 'bot'].filter(Boolean).join(' ')), d = el('i', 'dot'); d.style.background = colorOf(team ? p : { team: -1, ci: p.ci }); li.append(d); if (!p.bot && p.own) li.append(face(p.skin)); li.append(el('span', '', p.name)); if (p.bot) li.append(el('em', 'npc', 'NPC')); if (p.id === r.hostId) li.append(el('em', '', '房主')); if (p.want) li.append(el('em', 'v', '想換隊')); if (!p.on) li.append(el('em', 'v', '斷線'));
      if (isHost && p.id !== me) { const b = el('button', p.bot ? 'x' : '', p.bot ? '✕' : '請離'); b.type = 'button'; b.setAttribute('aria-label', '請離 ' + p.name); b.addEventListener('click', () => this.act.kick(p.id)); li.append(b); } return li; };
    const list = (c, l, t) => { const s = el('div', 'side ' + c), u = el('ul'); if (t) s.append(el('h3', '', `${t}　${l.length} 人`)); u.append(...l.map(row)); s.append(u); return s; }; $('plist').className = team ? 'duo' : ''; $('plist').replaceChildren(...(team ? [0, 1].map(t => list('t' + t, r.players.filter(p => p.team === t), TEAM_NAMES[t])) : [list('', r.players)]));
    const b = $('bswap'); b.hidden = !team; b.textContent = mine?.want ? '取消換隊' : '換隊'; b.classList.toggle('on', !!mine?.want); this.showMode('lmodes', r.mode, !isHost);
    const ok = on.length >= GAME.minPlayers; $('ptip').textContent = !ok ? '至少要 2 個人。請朋友掃 QR Code 或輸入房號加入，也可以加 NPC。' : mine?.want ? '兩隊人數要差不多。對面也有人想換隊時，會自動對調。' : team ? '按「換隊」可以換到另一隊，兩隊最多差 1 人。' : '自由對戰：每個人一種顏色，復活位置隨機。'; const s = $('bstart'); s.textContent = isHost ? '開始遊戲' : '等房主開始'; s.disabled = !isHost || !ok;
  }
  result(r, me, isHost) {
    const R = r.result; if (!R) return; const w = R.winner, team = R.mode === 'team', mine = R.stats.find(p => p.id === me); $('rtitle').textContent = w < 0 ? '平手！' : team ? TEAM_NAMES[w] + '獲勝！' : (R.stats.find(p => p.id === w)?.name || '') + ' 獲勝！'; $('rtitle').style.color = w < 0 ? '' : team ? ['#ff8d7c', '#8fbcff'][w] : '';
    $('rsub').textContent = (team ? `紅隊 ${R.score[0]}：${R.score[1]} 藍隊` : mine ? `你炸倒 ${mine.k} 人` : '') + (!mine || w < 0 ? '' : (team ? mine.team === w : me === w) ? '，你贏了！' : '，再來一局');
    const L = [...R.stats].sort((a, b) => b.k - a.k || a.d - b.d || a.id - b.id), sig = JSON.stringify([L, me]); if (sig !== this.rsig) { this.rsig = sig; $('rrows').replaceChildren(...L.map(s => { const t = el('tr', s.id === me ? 'me' : ''), n = el('td'), d = el('i', 'dot'); d.style.background = colorOf(s); n.append(d, s.name); if (s.bot) n.append(el('em', 'npc', 'NPC')); t.append(el('td', '', L.filter(o => o.k > s.k).length + 1), n, el('td', '', s.k), el('td', '', s.d), el('td', '', s.g)); return t; })); }
    const me_ = r.players.find(p => p.id === me); if (r.match) { const l = r.players.filter(p => p.on), n = l.filter(p => p.ready).length; $('rwait').textContent = me_?.ready ? `等其他人（${n}／${l.length} 人要再玩）` : `${n}／${l.length} 人要再玩。${MATCH.again / 1000} 秒內沒按會離開配對。`; $('bagain').textContent = me_?.ready ? '取消' : '再玩一局'; $('bback').hidden = false; $('bback').textContent = '離開'; return; }
    const on = r.players.filter(p => p.on && !p.bot && p.id !== r.hostId), rd = on.filter(p => p.ready).length; $('rwait').textContent = on.length ? isHost ? `${rd}／${on.length} 位玩家準備好了` : me_?.ready ? `準備好了（${rd}／${on.length}），等房主或其他人` : `按「再玩一局」表示準備好（${rd}／${on.length}）` : ''; $('bagain').textContent = !isHost && me_?.ready ? '取消準備' : '再玩一局'; $('bback').hidden = !isHost; $('bback').textContent = this.act.offline() ? '改設定' : '回等待室';
  }
  /** 換房主的暫停畫面 */
  migrate(m, nameOf, me) {
    const on = m && (m.state === 'waiting' || m.state === 'chosen'); $('migrate').hidden = !on; if (!on) return; this.ask(false); $('mleft').textContent = m.left > 0 ? m.left : '…'; const t = $('mtext'), gone = m.why === 'left' || m.why === 'hidden'; t.textContent = '';
    // 只有確定是房主離開才這樣寫；lost 也可能是自己斷線
    $('mhead').textContent = gone ? '房主離開，正在選擇新的房主' : m.why === 'moved' ? '正在換新的房主' : '房主離開或斷線，正在選擇新的房主';
    if (m.state === 'chosen') { t.append('新房主是 ', el('b', '', nameOf(m.newHostId)), m.newHostId === me ? '（你）' : ''); if (m.left <= 0) t.append(el('br'), '正在連線，請稍等…'); else t.append(el('br'), this.act.waiting() ? '馬上繼續等人' : '倒數結束後從剛才的進度繼續'); } else t.append(m.left <= 0 || m.late ? '還沒接上，再等一下…' : m.why === 'lost' ? '可能是房主離開了，也可能是你的網路斷了' : this.act.waiting() ? '配對會繼續，請稍等' : '遊戲暫停中，正在找手機效能最好的人');
  }
}
