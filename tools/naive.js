// 「一直走、然後打」的玩家：不看地形、不顧糧道，衝最近的敵人，能打就打（挑勝算最高的）。
// 用法：node tools/naive.js [場數] [難度] [mode]   mode: naive(預設) | greedy（只打勝算 >1）
globalThis.window = globalThis;
require('../js/data.js'); require('../js/core.js'); require('../js/ai.js');
const BF = globalThis.BF;
const N = +(process.argv[2] || 40), diff = +(process.argv[3] || 2), mode = process.argv[4] || 'naive';
// smart：像一個會「集中、夾擊、先打殘兵」但不懂兵法的人
function smartTurn(st) {
  const side = 0;
  const units = () => st.units.filter(u => u.side === side && u.str > 0 && !u.decoy);
  // 1. 打：每輪找出全軍最好的一擊（弓先、殘兵優先、可夾擊）
  for (let k = 0; k < 20 && !st.result; k++) {
    const foes = BF.visibleEnemies(st, side).filter(e => e.str > 0 && !e.decoy);
    let best = null;
    for (const u of units()) {
      if (u.acted || u.type === 'wagon') continue;
      const r = u.mvUsed > 0 ? { list: [u.i] } : BF.reachable(st, u, foes);
      for (const h of r.list) {
        if (h !== u.i && BF.unitAt(st, h)) continue;
        for (const e of foes) {
          if (!BF.canAttackFrom(st, u, h, e)) continue;
          const old = u.i; u.i = h; const f = BF.forecast(st, u, e, h); u.i = old;
          if (f.ratio < 1.05) continue;
          const kill = f.dmgD >= e.str ? 40 : 0;
          const v = f.dmgD * 1.5 - f.dmgA + kill + (f.ranged ? 10 : 0) + (e.general ? 8 : 0) - (100 - e.str) * -0.1;
          if (!best || v > best.v) best = { v, u, h, e, r };
        }
      }
    }
    if (!best) break;
    const { u, h, e, r } = best;
    if (h !== u.i) BF.moveUnit(st, u, BF.pathTo(r, h));
    if (!st.result && u.str > 0 && !u.acted && e.str > 0 && BF.canAttackFrom(st, u, u.i, e) && BF.canSee(st, 0, e)) BF.attack(st, u, e); else u.acted = true;
  }
  if (st.result) return;
  // 2. 走：一起推進，不超前主力
  const foes = BF.visibleEnemies(st, side).filter(e => e.str > 0);
  const goal = foes.length ? null : st.bases[1];
  const gd = (h) => goal != null ? BF.dist(st, h, goal) : Math.min(...foes.map(e => BF.dist(st, h, e.i)));
  const army = units().filter(u => u.type !== 'wagon' && u.type !== 'scout');
  const ds = army.map(u => gd(u.i)).sort((a, b) => a - b);
  const front = ds.length ? ds[Math.floor(ds.length / 2)] : 0;
  for (const u of units().sort((a, b) => gd(b.i) - gd(a.i))) {
    if (u.acted || u.mvUsed > 0) continue;
    const r = BF.reachable(st, u, foes);
    let b = u.i, bs = -1e9;
    for (const h of r.list) {
      if (h !== u.i && BF.unitAt(st, h)) continue;
      const d = gd(h);
      let sc = -d * 2;
      if (u.type !== 'scout' && d < front - 1) sc -= (front - 1 - d) * 5; // 不衝太前
      if (u.type === 'wagon') sc = -Math.abs(d - front - 2) * 2;
      sc += (BF.TERRAIN[st.tiles[h].t].def || 0) * 4;
      if (!st.supply[0].ok[h]) sc -= 6;
      if (sc > bs) { bs = sc; b = h; }
    }
    if (b !== u.i) BF.moveUnit(st, u, BF.pathTo(r, b));
  }
}
function naiveTurn(st) {
  if (mode === 'smart') return smartTurn(st);
  const side = 0;
  const units = st.units.filter(u => u.side === side && u.str > 0 && !u.decoy);
  for (let pass = 0; pass < 2; pass++) for (const u of units) {
    if (st.result || u.str <= 0 || u.acted) continue;
    const foes = BF.visibleEnemies(st, side).filter(e => e.str > 0);
    if (u.type === 'wagon') {
      // 跟著大軍中心
      const army = units.filter(x => x.str > 0 && x.type !== 'wagon');
      if (!army.length) continue;
      const tgt = army[Math.floor(army.length / 2)].i;
      const r = BF.reachable(st, u, foes);
      let b = u.i; for (const h of r.list) if (!BF.unitAt(st, h) && BF.dist(st, h, tgt) < BF.dist(st, b, tgt)) b = h;
      if (b !== u.i) BF.moveUnit(st, u, BF.pathTo(r, b));
      u.acted = true; continue;
    }
    const r = u.mvUsed > 0 ? { list: [u.i] } : BF.reachable(st, u, foes);
    let best = null;
    for (const h of r.list) {
      if (h !== u.i && BF.unitAt(st, h)) continue;
      for (const e of foes) {
        if (!BF.canAttackFrom(st, u, h, e)) continue;
        const old = u.i; u.i = h; const f = BF.forecast(st, u, e, h); u.i = old;
        const v = mode === 'greedy' ? f.ratio : f.dmgD - f.dmgA * 0.3;
        if (mode === 'greedy' && f.ratio < 1) continue;
        if (!best || v > best.v) best = { v, h, e };
      }
    }
    if (best) {
      if (best.h !== u.i) BF.moveUnit(st, u, BF.pathTo(r, best.h));
      if (!st.result && u.str > 0 && !u.acted && best.e.str > 0 && BF.canAttackFrom(st, u, u.i, best.e) && BF.canSee(st, 0, best.e)) BF.attack(st, u, best.e);
      continue;
    }
    if (pass === 1 || u.mvUsed > 0) continue;
    // 朝最近敵人（看不到就朝敵營）走
    const goal = foes.length ? foes.reduce((a, e) => BF.dist(st, u.i, e.i) < BF.dist(st, u.i, a.i) ? e : a).i : st.bases[1];
    let b = u.i; for (const h of r.list) if (!BF.unitAt(st, h) && BF.dist(st, h, goal) < BF.dist(st, b, goal)) b = h;
    if (b !== u.i) BF.moveUnit(st, u, BF.pathTo(r, b));
  }
}
const res = {}; let W = 0;
for (let g = 0; g < N; g++) {
  const scen = ['field', 'siege', 'pass', 'raid'][g % 4];
  const st = BF.newBattle({ seed: 5000 + g * 7919, scenario: scen, diff, pkg: BF.PACKAGES[g % 4].id, cards: ['huogong', 'gufu', 'dacao'] });
  BF.startBattle(st);
  let guard = 0;
  while (!st.result && guard++ < 100) {
    if (st.side === 0) { if (mode === 'push') { BF.AI.pushSide = 0; BF.AI.runTurn(st, 0); BF.AI.pushSide = null; } else naiveTurn(st); } else BF.AI.runTurn(st, 1);
    if (st.result) break;
    BF.endSide(st);
  }
  const r = res[scen] = res[scen] || { win: 0, n: 0, turns: 0 };
  r.n++; r.turns += st.result ? st.result.turn : 0;
  if (st.result && st.result.winner === 0) { r.win++; W++; }
  if (process.argv[5]) console.log(scen, st.result && st.result.reason);
}
for (const k in res) res[k].turns = +(res[k].turns / res[k].n).toFixed(1);
console.log('diff', diff, mode, 'player wins', W + '/' + N, JSON.stringify(res));
