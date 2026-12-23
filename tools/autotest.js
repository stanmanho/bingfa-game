// 自動測試：用 AI 幫玩家打，檢查介面每一步不會壞
window.__errors = window.__errors || [];
window.addEventListener('error', e => window.__errors.push(String(e.message) + ' @' + (e.filename||'').split('/').pop() + ':' + e.lineno));
window.addEventListener('unhandledrejection', e => window.__errors.push('rej ' + String(e.reason && e.reason.stack || e.reason)));
(async function () {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const out = document.createElement('pre'); out.id = 'autotest-out';
  const log = m => { out.textContent += m + '\n'; };
  const scen = (location.hash || '#field').slice(1);
  try {
    await sleep(200);
    BF.UI.show('setup');
    document.querySelector(`[data-scen="${scen}"]`).click();
    document.getElementById('seed-input').value = '4242';
    document.getElementById('btn-plan').click();
    await sleep(100);
    const picks = document.querySelectorAll('#modal-card [data-card]');
    for (let k = 0; k < 3; k++) { document.querySelectorAll('#modal-card [data-card]')[k].click(); }
    document.querySelector('#modal-card [data-pkg="cavalry"]').click();
    for (let k = 0; k < 3; k++) { document.querySelectorAll('#modal-card [data-card]')[k].click(); }
    document.getElementById('plan-go').click();
    log('deploy ok, phase=' + BF.UI.st.phase);
    BF.UI.endTurn();
    log('battle started turn=' + BF.UI.st.turn);
    // 玩家用卡、用 AI 打幾回合
    const st = BF.UI.st;
    for (let t = 0; t < 30 && !st.result; t++) {
      if (st.side !== 0) { await sleep(50); continue; }
      // 試一張卡
      const ci = st.cards[0].findIndex(c => !c.used);
      if (ci >= 0 && t % 3 === 1) {
        const C = BF.CARDS[st.cards[0][ci].id];
        const tg = C.target === 'none' ? null : BF.cardTargets(st, 0, st.cards[0][ci].id)[0];
        if (C.target === 'none' || tg != null) BF.useCard(st, 0, ci, tg);
      }
      BF.AI.runTurn(st, 0);
      if (st.result) break;
      await BF.UI.endTurn();
      while (st.side === 1 && !st.result) await sleep(30);
    }
    log('result: ' + (st.result && st.result.reason) + ' turn ' + st.turn + ' events ' + st.events.length);
    await sleep(2600);
    log('screen debrief: ' + document.getElementById('scr-debrief').classList.contains('active'));
    log('debrief len: ' + document.getElementById('debrief').innerHTML.length);
    BF.UI.show('codex'); BF.UI.show('journal'); BF.UI.show('help'); BF.UI.show('title');
  } catch (e) { window.__errors.push('test: ' + e.stack); }
  log('ERRORS: ' + JSON.stringify(window.__errors));
  document.body.appendChild(out);
  document.title = 'DONE';
})();
