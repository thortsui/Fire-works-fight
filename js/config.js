// 煙火大戰的設定。
// 所有可調的數值都在這裡。距離公尺、時間秒（NET、MATCH 是毫秒）。
// 【定】＝使用者決定，不可自行更改；其餘是建議值，可以調。規則說明見 docs/遊戲規格.md

export const VERSION = '3';            // 連線版本：協定或規則改了就加一，兩邊不同會請玩家重新整理

/** 場地：河沿 x 軸，紅隊在 z<0，藍隊在 z>0。角色中心可走 |x|≤hx、|z|≤hz；|z|<river 是河，|x|≤bridge 是橋。
 *  blocks 是地圖上原本的箱子（打不壞）：x,z 是中心，hx,hz 是半寬，h 是高度。兩岸對稱，橋頭前後（|x|<4、|z|<9）淨空 */
const side = [
  { x: -6.0, z: 4.9, hx: .75, hz: .75, h: 1.4 }, { x: 6.0, z: 4.9, hx: .75, hz: .75, h: 1.4 },        // 河邊第一排
  { x: -10.2, z: 5.1, hx: 1.3, hz: .7, h: 1.4 }, { x: 10.2, z: 5.1, hx: 1.3, hz: .7, h: 1.4 },
  { x: -14.0, z: 5.6, hx: .75, hz: .75, h: 1.4 }, { x: 14.0, z: 5.6, hx: .75, hz: .75, h: 1.4 },
  { x: -7.6, z: 9.8, hx: .75, hz: .75, h: 1.4 }, { x: 7.6, z: 9.8, hx: .75, hz: .75, h: 1.4 },        // 往後一點的掩護
  { x: 0, z: 11.8, hx: 1.3, hz: .7, h: 1.4 },
  { x: -12.2, z: 14.0, hx: .7, hz: 1.3, h: 1.4 }, { x: 12.2, z: 14.0, hx: .7, hz: 1.3, h: 1.4 },
];
export const ARENA = {
  hx: 16, hz: 20, river: 3, bridge: 2.5, arch: .5,
  blocks: [...side, ...side.map(b => ({ ...b, z: -b.z }))].map(b => ({ ...b, kind: 'crate' })),
};
/** 腳下的高度：橋面微拱，其他地方是 0 */
export const groundY = (x, z) => Math.abs(x) <= ARENA.bridge && Math.abs(z) < ARENA.river ? ARENA.arch * Math.cos(z / ARENA.river * Math.PI / 2) : 0;

/** 【定】四個人物；player.skin 是這裡的索引 */
export const SKINS = ['lion_drum', 'granny', 'lantern_kid', 'baoma'];
export const SKIN_NAMES = ['獅鼓小徒', '紅包阿嬤', '提燈孩子', '報馬仔'];
export const TEAM_COLORS = ['#e5352b', '#2f7bff'];
export const TEAM_NAMES = ['紅隊', '藍隊'];
/** FFA 每人一色；前面的先用，彼此差比較多 */
export const FFA_COLORS = ['#ff2a22', '#2464ff', '#ffe014', '#1fae46', '#a03cff', '#ff8c1a', '#2ae4f2', '#ff7ccb', '#ffffff', '#7a4420', '#0c5f66', '#a8085c', '#b4ff4a', '#ffc29a', '#5b6478', '#b9b4ff', '#6b7a12', '#3a2f9c', '#8fe0b8', '#b88a2e'];   // 前 12 色特別拉開差距
/** 玩家的顏色：兩隊模式（team 是 0 或 1）用隊伍色，FFA（team 是 -1）用自己的顏色（ci 是 FFA_COLORS 的索引） */
export const colorOf = p => p && (p.team === 0 || p.team === 1) ? TEAM_COLORS[p.team] : FFA_COLORS[((p && p.ci) || 0) % FFA_COLORS.length];

export const GAME = {
  tick: 30,          // 房主模擬頻率
  time: 100,         // 【定】一局 100 秒
  rush: 30, rushCool: .5,   // 【定】剩最後 30 秒時，放煙火和放箱子的冷卻都砍半（所有人，含電腦玩家）
  countdown: 3,
  minPlayers: 2,
  maxPlayers: 20,    // 【定】含 NPC
  modes: ['team', 'ffa'],
};
/** 剩 left 秒時冷卻要乘多少。只看剩餘時間，不另存狀態，換房主、中途加入才不會錯；先取到毫秒，和快照的精度一致 */
export const coolRate = left => Math.round(left * 1000) <= GAME.rush * 1000 ? GAME.rushCool : 1;
export const HUMAN = {
  r: .4, speed: 5,
  dead: 3,           // 【定】復活要等幾秒
  safe: 2,           // 【定】復活後無敵幾秒，自己一出手就取消
};
export const ROCKET = {
  cool: 1.5,         // 【定】幾秒一發（從按下開始算）；最後 30 秒減半，見 GAME.rush
  windup: .5, fire: .2,   // 準備動畫、放出去之後的收招動作
  speed: 16, range: 24, boom: 2.5,   // 飛行速度、射程、爆炸半徑
  r: .3, wall: .12,  // 碰到人、碰到箱子時煙火自己的半徑
  y: 1, start: .45,  // 飛行高度、從身體前方多遠出發
};
export const BOX = {
  cool: 5,           // 【定】
  dist: 1.8, hx: .75, hz: .45, h: 1.3, act: .3,   // 放在前方多遠、半寬（面向放的人那面比較寬）、半厚、高度、放的動作幾秒
};
/** n 個人時每 10 秒掉幾個紅包、隔幾秒掉一個、場上最多留幾個 */
export const giftRate = n => GIFT.base + Math.floor(n / GIFT.each), giftEvery = n => GIFT.per / giftRate(n), giftMax = n => giftRate(n) * GIFT.stay;
export const BUFFS = ['big', 'fast', 'triple'];
export const GIFT = {
  per: 10, base: 2, each: 5,   // 【定】每 10 秒掉 2 個，場上每多 5 個人（含電腦玩家）再多 1 個；平均分散，不會一次全掉
  stay: 3,           // 場上最多留幾倍：上限＝每 10 秒掉的數量 × 3（10 個人 12 個、20 個人 18 個）
  fall: 1.2, r: .6,  // 落地要幾秒（落地前撿不到）；紅包半徑，加上角色半徑是觸碰距離
  time: 10,          // 【定】強化幾秒
  big: 2, fast: 2, gap: 1.2,   // 【定】兩倍；並排三顆的間隔
};

/** NPC：只有一種普通難度，強弱只調這裡 */
export const BOT = {
  solo: 9,                      // 電腦模式預設幾個 NPC
  think: .15,                   // 幾秒想一次（每個 NPC 錯開）
  see: 20,                      // 看得到多遠的敵人
  range: [5, 13],               // 想和敵人保持的距離
  wait: [.5, 2.4],              // 冷卻好了之後再等幾秒才放；最後 30 秒和冷卻一樣減半
  miss: .2,  lead: [.1, .9],    // 瞄準的角度誤差（弧度）、提前量（1＝完全照對方現在的速度）
  dodge: .5, react: [.2, .5],   // 看到煙火飛來會閃的機率、反應時間
  gift: .75, giftFar: 11,       // 想撿紅包的機率、多遠以內才去撿
  box: .3, cross: .4,           // 每次有機會時放箱子的機率、想過橋去對岸的機率
  turn: 10,                     // 轉身速度（弧度／秒）
};
/** 自動取的名字，後面接號碼：沒填名字的真人、NPC */
export const AUTO = { human: '玩家', npc: '電腦' };
/** 滑螢幕轉視角：手指每滑 1 像素轉幾弧度。.0095＝滑 330 像素轉半圈 */
export const LOOK = { turn: .0095 };

export const NET = {
  proto: 1, prefix: 'thortsui-cnyfireworksfight-',
  snap: 66, input: 50, ping: 1000, tick: 100,   // 快照、輸入、心跳、內部檢查的間隔
  quiet: 4000,       // 多久沒消息算離開
  grace: 10000,      // 非房主斷線保留多久
  hold: 10000, choose: 5000,   // 換房主：總共 10 秒，第 5 秒公布人選
  giveUp: 60000,     // 換房主最久等多久
  hidden: 2500,      // 房主切到背景多久就主動交棒
  dial: 9000, redial: 3500, candDial: 3500, hello: 6000, pending: 30,   // pending 是同時等報到的連線數，要大於 maxPlayers，換房主時大家會一起連過來
  guest: { msg: 2048, cast: 32, rate: 20, burst: 50, castRate: 35, castBurst: 70, strikes: 20, flood: 200 }, // 訪客資料上限
};
/** 自由配對（js/match.js）：打兩隊模式 */
export const MATCH = {
  prefix: NET.prefix + 'm', slots: 8,   // 公開槽位的名稱：字首＋版本＋號碼。同時在「等人」的房間最多這麼多，開局就讓出來
  need: 6,             // 滿幾個真人自動開始，不補電腦
  count: 5000,         // 滿了之後倒數多久
  slow: 30000,         // 等多久提示可以改玩別的
  again: 30000,        // 打完多久沒按「再玩一局」就請出去
  hold: 4000, choose: 2000, lost: 4000,   // 等人時換房主、斷線保留都比遊戲中短
  dial: 5000, claim: 6000, stale: 20000,  // 連線、登記的時限；沒回應的槽多久內不再試
  tend: [5000, 20000], verify: 45000,     // 往前面的槽合併、確認槽位的間隔
};
