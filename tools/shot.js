// 截圖用：#scen:phase  phase = title|plan|battle|debrief
(async function(){
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const [scen, phase, nt] = (location.hash.slice(1) || 'field:battle').split(':');
  await sleep(300);
  if (phase === 'title') { document.title='DONE'; return; }
  BF.UI.show('setup');
  document.querySelector(`[data-scen="${scen}"]`).click();
  document.getElementById('seed-input').value = '777';
  document.getElementById('btn-plan').click();
  await sleep(100);
  if (phase === 'plan') { document.title='DONE'; return; }
  for (let k = 0; k < 3; k++) document.querySelectorAll('#modal-card [data-card]')[k].click();
  document.getElementById('plan-go').click();
  BF.UI.endTurn();
  const st = BF.UI.st;
  const turns = phase === 'debrief' ? 40 : (+nt || 3);
  for (let t = 0; t < turns && !st.result; t++) {
    BF.AI.runTurn(st, 0); if (st.result) break;
    await BF.UI.endTurn();
    while (st.side === 1 && !st.result) await sleep(20);
  }
  if (phase === 'battle') {
    BF.UI.ui.showSupply = true;
    const u = st.units.find(x => x.side === 0 && x.str > 0 && x.type === 'cav') || st.units.find(x => x.side===0 && x.str>0);
    // 選一支部隊
    const cv = document.getElementById('map'); const r = cv.getBoundingClientRect();
    const [x, y] = BF.R.center(st, u.i);
    cv.dispatchEvent(new PointerEvent('pointerup', { clientX: r.left + x, clientY: r.top + y, bubbles: true, pointerType: 'mouse', button: 0 }));
    const foe = BF.visibleEnemies(st, 0).find(e => BF.UI.ui.attackSet && BF.UI.ui.attackSet.has(e.id));
    if (foe) { const [fx, fy] = BF.R.center(st, foe.i); cv.dispatchEvent(new PointerEvent('pointermove', { clientX: r.left + fx, clientY: r.top + fy, bubbles: true, pointerType: 'mouse' })); }
  }
  if (phase === 'debrief') await sleep(2600); else { await sleep(1500); BF.UI.ui.floats = []; }
  await sleep(400);
  document.title = 'DONE';
})();
