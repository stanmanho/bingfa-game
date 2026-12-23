// AI 對 AI 模擬：檢查錯誤與平衡。用法：node tools/sim.js [場數] [難度]
globalThis.window = globalThis;
require('../js/data.js'); require('../js/core.js'); require('../js/ai.js');
const BF = globalThis.BF;
const N = +(process.argv[2] || 20), diff = +(process.argv[3] || 2);
const res = {};
let totalMs = 0;
for (let g = 0; g < N; g++) {
  const scen = ['field', 'siege', 'pass', 'raid'][g % 4];
  const pkg = BF.PACKAGES[g % 4].id;
  const t0 = Date.now();
  const st = BF.newBattle({ seed: 1000 + g * 7919, scenario: scen, diff, pkg, cards: ['huogong', 'gufu', 'dacao'] });
  BF.startBattle(st);
  let guard = 0;
  while (!st.result && guard++ < 100) {
    BF.AI.runTurn(st, st.side);
    if (st.result) break;
    BF.endSide(st);
  }
  BF.finalEvents(st);
  totalMs += Date.now() - t0;
  const r = res[scen] = res[scen] || { w0: 0, w1: 0, d: 0, turns: 0, n: 0, reasons: {} };
  r.n++; r.turns += st.result ? st.result.turn : 99;
  if (!st.result) r.d++; else if (st.result.winner === 0) r.w0++; else if (st.result.winner === 1) r.w1++; else r.d++;
  const reason = st.result ? st.result.reason.slice(0, 14) : 'none';
  r.reasons[reason] = (r.reasons[reason] || 0) + 1;
  if (process.argv[4]) console.log(scen, pkg, st.result && st.result.reason, 'will', st.will.map(Math.round), 'units', BF.alive(st,0).filter(u=>!u.decoy).length, BF.alive(st,1).filter(u=>!u.decoy).length, 'events', st.events.length);
}
console.log(JSON.stringify(res, null, 1));
console.log('avg ms/game', Math.round(totalMs / N));
