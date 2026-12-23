globalThis.window = globalThis;
require('../js/data.js'); require('../js/core.js'); require('../js/ai.js');
const BF = globalThis.BF;
const [seed, scen, pkg, turns] = [+process.argv[2]||777, process.argv[3]||'field', process.argv[4]||'balanced', +process.argv[5]||4];
const st = BF.newBattle({ seed, scenario: scen, diff: 2, pkg, cards: ['huogong','gufu','dacao'] });
BF.startBattle(st);
while (!st.result && st.turn <= turns) { BF.AI.runTurn(st, st.side); if (st.result) break; BF.endSide(st); }
for (const l of st.log) console.log(l.turn, l.kind, l.text);
console.log('will', st.will, 'persona', st.enemyGen);
