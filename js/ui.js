// 運籌帷幄 · 介面
(function () {
  const BF = window.BF, R = BF.R, U = BF.UNITS, T = BF.TERRAIN;
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const nowStamp = () => { const d = new Date(); return `${today()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };

  // ---------- 存檔 ----------
  const SKEY = 'bingfa_v1';
  function loadSave() { try { return JSON.parse(localStorage.getItem(SKEY)) || {}; } catch (e) { return {}; } }
  const save = Object.assign({ codex: {}, journal: [], games: [], settings: { diff: 2, hints: null, fast: false } }, loadSave());
  save.settings = Object.assign({ diff: 2, hints: null, fast: false }, save.settings || {});
  function persist() { try { localStorage.setItem(SKEY, JSON.stringify(save)); } catch (e) { } }

  // ---------- 狀態 ----------
  let st = null, ui = null, cfg = { diff: save.settings.diff, scenario: 'random', seed: null, pkg: 'balanced', cards: [] };
  let offered = [];
  let screen = 'title';

  function freshUI() {
    return { sel: null, hover: -1, reach: null, reachSet: null, attackSet: null, path: null, pathWarn: false,
      showSupply: false, showThreat: false, threat: null, busy: false, anim: null, floats: [], ghosts: {}, strike: null, fire: null,
      cardArm: null, cardTargets: null, undo: null, pending: null, terrainDirty: true, deployTiles: null };
  }
  function hintsOn() { return save.settings.hints != null ? save.settings.hints : (st ? BF.DIFFICULTY[st.diff].hints : true); }

  // ---------- 畫面切換 ----------
  function show(name) {
    screen = name;
    document.querySelectorAll('.screen').forEach(s => s.classList.toggle('active', s.id === 'scr-' + name));
    if (name === 'title') renderTitle();
    if (name === 'setup') renderSetup();
    if (name === 'codex') renderCodex();
    if (name === 'journal') renderJournal();
    if (name === 'help') renderHelp();
    if (name === 'battle') { R.init($('map')); R.dirty = true; if (ui) ui.terrainDirty = true; }
  }
  document.addEventListener('click', e => {
    const g = e.target.closest('[data-go]');
    if (g) { e.preventDefault(); show(g.dataset.go); }
  });

  // ---------- 主選單 ----------
  function rankTitle() {
    const wins = save.games.filter(g => g.winner === 0);
    const pts = wins.reduce((s, g) => s + g.diff, 0);
    const ranks = [[0, '伍長'], [2, '什長'], [5, '百夫長'], [10, '校尉'], [18, '中郎將'], [28, '將軍'], [42, '大將軍'], [60, '大司馬'], [85, '兵聖']];
    let r = ranks[0][1]; for (const [p, n] of ranks) if (pts >= p) r = n;
    return { r, pts };
  }
  function renderTitle() {
    const total = Object.keys(BF.CODEX).length, got = Object.keys(save.codex).filter(k => BF.CODEX[k]).length;
    $('codex-progress').textContent = `${got}/${total}`;
    $('journal-count').textContent = save.journal.length ? `${save.journal.length} 篇` : '';
    const g = save.games, w = g.filter(x => x.winner === 0).length;
    const { r, pts } = rankTitle();
    const byD = [1, 2, 3, 4].map(d => { const a = g.filter(x => x.diff === d); return a.length ? `${BF.DIFFICULTY[d].name} ${a.filter(x => x.winner === 0).length}/${a.length}` : ''; }).filter(Boolean).join('　');
    $('career').innerHTML = g.length
      ? `官階 <b>${r}</b>（戰功 ${pts}）　出征 <b>${g.length}</b> 場、勝 <b>${w}</b> 場<br>${esc(byD)}`
      : '第一次出征？建議先讀「兵法須知」，再選「將軍」難度。';
    drawPoster();
  }
  function drawPoster() {
    const cv = $('title-cv'); if (!cv || !cv.clientWidth) return;
    const pst = BF.newBattle({ seed: (Math.random() * 1e9) >>> 0, scenario: 'field', diff: 2, pkg: 'balanced', cards: [] });
    pst.vis = [new Uint8Array(pst.tiles.length).fill(1), new Uint8Array(pst.tiles.length).fill(1)];
    for (const u of pst.units) u.hidden = 0;
    R.init(cv); R.draw(pst, { hover: -1, terrainDirty: true }, performance.now());
  }

  // ---------- 出征設定 ----------
  function renderSetup() {
    $('diff-list').innerHTML = [1, 2, 3, 4].map(d => `<button class="choice ${cfg.diff === d ? 'sel' : ''}" data-diff="${d}"><b>${BF.DIFFICULTY[d].name}</b><span>${esc(BF.DIFFICULTY[d].desc)}</span></button>`).join('');
    const sc = [['random', { name: '隨機', icon: '🎲', brief: '由天命決定——每次都不一樣。' }]].concat(Object.entries(BF.SCENARIOS));
    $('scen-list').innerHTML = sc.map(([k, v]) => `<button class="choice ${cfg.scenario === k ? 'sel' : ''}" data-scen="${k}"><b>${esc(v.name)}</b><span>${esc(v.brief)}</span></button>`).join('');
  }
  $('diff-list').addEventListener('click', e => { const b = e.target.closest('[data-diff]'); if (!b) return; cfg.diff = +b.dataset.diff; save.settings.diff = cfg.diff; persist(); renderSetup(); });
  $('scen-list').addEventListener('click', e => { const b = e.target.closest('[data-scen]'); if (!b) return; cfg.scenario = b.dataset.scen; renderSetup(); });
  $('btn-plan').addEventListener('click', () => {
    const v = $('seed-input').value.trim();
    cfg.seed = v && /^\d+$/.test(v) ? (+v >>> 0) : ((Math.random() * 1e9) >>> 0);
    cfg.realScenario = cfg.scenario === 'random' ? BF.pick(BF.mulberry32(cfg.seed ^ 0x1234), Object.keys(BF.SCENARIOS)) : cfg.scenario;
    cfg.pkg = 'balanced'; cfg.cards = [];
    startPlan();
  });

  // ---------- 廟算 ----------
  function buildBattle() {
    st = BF.newBattle({ seed: cfg.seed, scenario: cfg.realScenario, diff: cfg.diff, pkg: cfg.pkg, cards: [] });
    ui = freshUI();
    $('log').innerHTML = '';
  }
  function offerCards() {
    const rng = BF.mulberry32((cfg.seed ^ 0xabcdef) >>> 0);
    const pool = BF.shuffle(rng, Object.keys(BF.CARDS));
    const n = 5 + (st.units.some(u => u.side === 0 && u.general && u.general.trait === '智') ? 1 : 0);
    offered = pool.slice(0, n);
    cfg.cards = cfg.cards.filter(c => offered.includes(c));
  }
  function startPlan() {
    buildBattle(); offerCards();
    show('battle');
    renderAll();
    openPlan();
  }
  function estimate(n, rng) { const d = Math.floor(rng() * 3) - 1; return Math.max(1, n + d); }
  function openPlan() {
    const D = BF.DIFFICULTY[st.diff];
    const sc = BF.SCENARIOS[st.scenario];
    const rng = BF.mulberry32((cfg.seed ^ 0x777) >>> 0);
    const mine = st.units.filter(u => u.side === 0);
    const foes = st.units.filter(u => u.side === 1);
    const cnt = arr => { const m = {}; arr.forEach(u => m[u.type] = (m[u.type] || 0) + 1); return m; };
    const mc = cnt(mine), fc = cnt(foes);
    const order = ['inf', 'spear', 'archer', 'cav', 'scout', 'wagon'];
    const myComp = order.filter(t => mc[t]).map(t => `${U[t].name}${mc[t]}`).join('、');
    const foeComp = order.filter(t => fc[t]).map(t => `${U[t].name}約${estimate(fc[t], rng)}`).join('、');
    const wx = st.weatherSeq.slice(1, 6).map((w, k) => `<span class="wx">${k + 1}:${BF.WEATHER[w].icon}${w}</span>`).join(' ');
    const half = side => st.tiles.filter(t => side === 0 ? t.c < st.W / 2 : t.c >= st.W / 2);
    const rough = arr => arr.filter(t => t.t === 'hill' || t.t === 'mountain' || t.t === 'forest').length;
    const bridges = st.tiles.filter(t => t.bridge).length;
    const river = st.riverDir ? (st.riverDir === 'v' ? `一條河橫在兩軍之間，渡口 ${bridges} 處——渡河就是「半濟」` : '一條河在側翼流過') : '沒有大河';
    const gens = mine.filter(u => u.general).map(u => `<b>${esc(u.general.name)}</b>（${u.general.commander ? '主帥' : '副將'}・${U[u.type].name}）「${u.general.trait}」${esc(BF.TRAITS[u.general.trait])}`).join('<br>');
    const eg = st.enemyGen;
    let foeGen = st.intel.persona ? `敵將 <b>${esc(eg.name)}</b>，性格「${eg.persona}」：${esc(BF.PERSONA[eg.persona].desc)}（你有「智」將，看得出來）` : '敵將底細不明——派斥候靠近敵主帥，或用打草驚蛇、反間計。';
    if (st._rumor < 0.45) foeGen += `<br><span class="muted">細作傳聞：「${esc(BF.WEAKNESS[eg.weakness].hint)}」（可信度一半）</span>`;
    else if (st._rumor < 0.6) { const fake = BF.pick(rng, Object.keys(BF.WEAKNESS).filter(w => w !== eg.weakness)); foeGen += `<br><span class="muted">細作傳聞：「${esc(BF.WEAKNESS[fake].hint)}」（可信度一半）</span>`; }
    let extra = '';
    if (st.scenario === 'siege' && st.relief) extra = `<br>守城 ${foes.length} 部；另有援軍約 ${estimate(st.relief.types.length, rng)} 部，預計第 ${st.relief.turn}～${st.relief.turn + 1} 回合從${st.relief.edge === 'top' ? '北' : st.relief.edge === 'bottom' ? '南' : '東'}方來。`;
    if (st.scenario === 'raid') extra = '<br>敵軍大營離戰場很遠，靠一座藏在後方的大糧倉（烏巢）補給。';
    const pick = D.pick;
    $('modal-card').innerHTML = `
      <h2>廟算 · ${esc(sc.name)}</h2>
      <p class="muted">開戰前先把勝算算清楚，算得多的贏（孫子兵法·始計篇）。先把下面五件事看一遍。地圖編號 ${st.seed}</p>
      <p>${esc(sc.brief)}</p>
      ${missionsHTML(false)}
      <p class="muted">光是贏只拿得到 B。要拿 A、S，得用上面的招式贏——這就是在練兵法。</p>
      <details class="five-wrap"><summary>看敵情、天氣、地形（五事，想看再點開）</summary>
      <p class="muted">${esc(sc.lesson)}（${esc(sc.ref)}）</p>
      <table class="five">
        <tr><th>道</th><td>兩軍軍心各 100。我軍 ${mine.length} 部，敵軍約 ${estimate(foes.length, rng)} 部。${extra}</td></tr>
        <tr><th>天</th><td>${wx}<br><span class="muted">燥、風利火攻（像大家在怕的日子，適合出手）；雨天弓弱騎慢；霧天好埋伏。</span></td></tr>
        <tr><th>地</th><td>${esc(river)}。我方半邊險地 ${rough(half(0))} 格、敵方 ${rough(half(1))} 格。<span class="muted">金色虛線六角＝要地。</span></td></tr>
        <tr><th>將</th><td>${gens}<br>${foeGen}</td></tr>
        <tr><th>法</th><td>我軍：${esc(myComp)}<br>敵軍（斥候估計）：${esc(foeComp)}</td></tr>
      </table></details>
      <h3>選軍備（會重排我軍，地圖不變）</h3>
      <div class="pkg-row">${BF.PACKAGES.map(p => `<button class="pick ${cfg.pkg === p.id ? 'sel' : ''}" data-pkg="${p.id}"><b>${esc(p.name)}</b><span>${esc(p.desc)}</span></button>`).join('')}</div>
      <h3>選 ${pick} 條錦囊妙計 <small>（已選 ${cfg.cards.length}/${pick}）</small> <button class="btn small" id="plan-auto">幫我選</button></h3>
      <div class="card-pick">${offered.map(id => { const C = BF.CARDS[id]; return `<button class="pick ${cfg.cards.includes(id) ? 'sel' : ''}" data-card="${id}"><b>${esc(C.name)}</b>${C.no ? `<small>　三十六計第${C.no}計</small>` : ''}<span>${esc(C.effect)}</span></button>`; }).join('')}</div>
      <div class="actions">
        <button class="btn" id="plan-back">回到設定</button>
        <button class="btn" id="plan-reroll">換一張地圖</button>
        <button class="btn primary" id="plan-go" ${cfg.cards.length === pick ? '' : 'disabled'}>布陣</button>
      </div>`;
    $('modal').classList.remove('hidden');
  }
  $('modal-card').addEventListener('click', e => {
    if (e.target.id === 'plan-auto') { cfg.cards = BF.shuffle(BF.mulberry32(Date.now() >>> 0), offered.slice()).slice(0, BF.DIFFICULTY[st.diff].pick); openPlan(); return; }
    const p = e.target.closest('[data-pkg]');
    if (p) { cfg.pkg = p.dataset.pkg; buildBattle(); offerCards(); renderAll(); openPlan(); return; }
    const c = e.target.closest('[data-card]');
    if (c) {
      const id = c.dataset.card; const pick = BF.DIFFICULTY[st.diff].pick;
      if (cfg.cards.includes(id)) cfg.cards = cfg.cards.filter(x => x !== id);
      else if (cfg.cards.length < pick) cfg.cards.push(id);
      openPlan(); return;
    }
    if (e.target.id === 'plan-back') { closeModal(); show('setup'); return; }
    if (e.target.id === 'plan-reroll') { cfg.seed = (Math.random() * 1e9) >>> 0; if (cfg.scenario === 'random') cfg.realScenario = BF.pick(BF.mulberry32(cfg.seed ^ 0x1234), Object.keys(BF.SCENARIOS)); cfg.cards = []; startPlan(); return; }
    if (e.target.id === 'plan-go') {
      st.cards[0] = cfg.cards.map(id => ({ id, used: false }));
      unlock('s_miaosuan'); unlock('s_wude');
      closeModal(); enterDeploy(); return;
    }
    const ent = e.target.closest('[data-entry]');
    if (ent) { openEntry(ent.dataset.entry); return; }
    const mb = e.target.closest('[data-menu]');
    if (mb) menuAction(mb.dataset.menu);
  });
  function closeModal() { $('modal').classList.add('hidden'); }
  $('modal').addEventListener('click', e => { if (e.target.id === 'modal' && st && st.phase !== 'deploy' || (e.target.id === 'modal' && modalDismissable)) closeModal(); });
  let modalDismissable = false;

  // ---------- 布陣 ----------
  function enterDeploy() {
    st.phase = 'deploy';
    ui.deployTiles = st.tiles.filter(t => st.deployZone(t) && t.t !== 'river').map(t => t.i);
    $('btn-end').textContent = '開戰';
    advisor([['軍師', '布陣：點我軍部隊，再點亮起的格子調換位置。弓手放高處、槍兵擋騎兵的來路、輜重放後面。好了按「開戰」。']]);
    renderAll(); banner('布陣');
  }

  // ---------- 事件與兵書閣 ----------
  function unlock(codexId) {
    if (!BF.CODEX[codexId]) return false;
    const c = save.codex[codexId];
    const isNew = !c;
    save.codex[codexId] = { n: (c ? c.n : 0) + 1, first: c ? c.first : today() };
    persist();
    return isNew;
  }
  function toast(title, quote, src, bad, codexId, isNew) {
    const el = document.createElement('div');
    el.className = 'toast' + (bad ? ' bad' : '');
    el.innerHTML = `<b>${bad ? '忌 · ' : '妙招 · '}${esc(title)}</b>${isNew ? ' <small>【兵書閣新收錄】</small>' : ''}<q>${esc(quote)}</q><small>${esc(src)}　點我看全文</small>`;
    el.addEventListener('click', () => { el.remove(); openEntry(codexId); });
    const box = $('toasts'); box.prepend(el);
    while (box.children.length > 3) box.lastChild.remove();
    setTimeout(() => el.remove(), 8000);
  }
  function firstSentence(t) { const m = t.match(/^[^。！？；]*[。！？；]/); return (m ? m[0] : t).slice(0, 48); }
  BF.onEvent = function (s, id, E) {
    if (s !== st) return;
    const C = BF.CODEX[E.codex];
    const isNew = unlock(E.codex);
    ui.toasted = ui.toasted || {};
    if (ui.toasted[id]) return; ui.toasted[id] = 1;
    if (C) toast(E.name || C.title, E.msg, '兵法：' + C.title + '（' + C.src + '）', !E.good, E.codex, isNew);
  };
  BF.onBreach = function (s, def) {
    if (s !== st) return;
    const el = document.createElement('div');
    el.className = 'toast' + (def === 0 ? ' bad' : ' mission');
    el.innerHTML = def === 0 ? '<b>大營告急！</b><q>敵軍衝進你的大營了。這回合把他打退、打潰或打掉，不然下回合大營就丟了。</q><small>後方空虛，是兵家大忌。</small>' : '<b>衝進敵營！</b><q>守住這一格撐過敵人的回合，就攻破了。敵人一定會回來搶。</q><small>出其不意，攻其無備。</small>';
    $('toasts').prepend(el); setTimeout(() => el.remove(), 10000);
  };
  BF.onMission = function (s, m) {
    if (s !== st) return;
    const M = (m.kind === 'do' ? BF.MISSIONS : BF.AVOIDS)[m.id];
    const el = document.createElement('div');
    el.className = 'toast mission' + (m.failed ? ' bad' : '');
    el.innerHTML = m.failed ? `<b>軍令失敗</b><q>${esc(M.todo)}</q><small>${esc(BF.EVENTS[m.id].msg)}</small>` : `<b>軍令完成！（${st.missions.filter(x => x.kind === 'do' && x.done).length}/2）</b><q>${esc(M.todo)}</q><small>${esc(BF.EVENTS[m.id].msg)}</small>`;
    const box = $('toasts'); box.prepend(el);
    setTimeout(() => el.remove(), 9000);
    renderObjective();
  };
  BF.onCard = function (s, id) { if (s !== st) return; const C = BF.CARDS[id]; const isNew = unlock(C.codex); const X = BF.CODEX[C.codex]; if (X) toast('用計：' + C.name, firstSentence(X.plain), X.src, false, C.codex, isNew); };
  BF.onLog = function (s, text, kind) {
    if (s !== st) return;
    const p = document.createElement('p'); p.className = kind || ''; p.textContent = text;
    const log = $('log'); log.appendChild(p); log.scrollTop = log.scrollHeight;
    if (kind === 'intel') advisor([['斥候', text]], true);
  };
  BF.onEnd = function (s) {
    if (s !== st) return;
    ui.busy = true;
    setTimeout(() => { banner(s.result.winner === 0 ? '大捷' : s.result.winner === 1 ? '敗績' : '相持'); }, 300);
    setTimeout(() => { closeModal(); renderDebrief(); show('debrief'); }, 2200);
  };

  function entryHTML(id, locked) {
    const C = BF.CODEX[id];
    if (locked) return `<div class="entry"><h2>${esc(C.title)}</h2><p class="src">${esc(C.src)}</p><p>尚未在戰場上領悟。</p><p><b>觸發方式：</b>${esc(C.how)}</p></div>`;
    const c = save.codex[id];
    return `<div class="entry">
      <h2>${esc(C.title)}</h2><p class="src">${esc(C.src)}${c ? `　·　領悟 ${c.n} 次，首次 ${esc(c.first)}` : ''}</p>
      <blockquote>${esc(C.plain)}</blockquote>
      <dl><dt>戰例</dt><dd>${esc(C.story)}</dd>
      <dt>投資對照</dt><dd class="invest">${esc(C.invest)}</dd>
      <dt>想一想</dt><dd>${esc(C.q)}</dd>
      <dt>怎麼觸發</dt><dd class="muted">${esc(C.how)}</dd></dl>
      <details class="orig"><summary>看原文（想翻書時再看）</summary><p>${esc(C.text)}</p></details></div>`;
  }
  function openEntry(id) {
    if (!BF.CODEX[id]) return;
    const locked = !save.codex[id];
    modalDismissable = true;
    $('modal-card').innerHTML = entryHTML(id, locked) + `<div class="actions"><button class="btn" id="entry-close">關閉</button></div>`;
    $('modal').classList.remove('hidden');
    $('entry-close').onclick = () => { modalDismissable = false; closeModal(); if (st && st.phase === 'deploy' && !ui.deployTiles) openPlan(); };
  }

  // ---------- HUD ----------
  function banner(text) {
    const b = $('banner'); b.textContent = text; b.classList.add('show');
    clearTimeout(banner.t); banner.t = setTimeout(() => b.classList.remove('show'), 1300);
  }
  function advisor(lines, append) {
    const html = lines.map(([who, t]) => `<p><span class="who">${esc(who)}：</span>${esc(t)}</p>`).join('');
    const el = $('advisor');
    if (append && el.dataset.turn == st.turn) el.insertAdjacentHTML('beforeend', html);
    else { el.innerHTML = `<h4>軍帳</h4>` + html; el.dataset.turn = st.turn; }
  }
  function renderAll() { renderTop(); renderObjective(); renderInfo(); renderCards(); }
  function renderTop() {
    const D = BF.DIFFICULTY[st.diff], sc = BF.SCENARIOS[st.scenario];
    $('tb-turn').textContent = st.phase === 'deploy' ? '布陣' : `第 ${st.turn}/${st.maxTurn} 回合`;
    $('tb-scen').textContent = `${sc.name} · ${D.name}${st.side === 1 && st.phase === 'battle' ? ' · 敵軍行動中…' : ''}`;
    const t = Math.max(1, st.turn);
    $('tb-weather').innerHTML = [0, 1, 2, 3].map(k => {
      const w = st.weatherSeq[t + k]; if (!w) return '';
      return `<span class="wx ${k === 0 ? 'now' : ''}" title="${esc(BF.WEATHER[w].desc)}">${k === 0 ? '今' : '+' + k} ${BF.WEATHER[w].icon}${w}</span>`;
    }).join('');
    for (const s of [0, 1]) {
      const v = Math.max(0, st.will[s]);
      $('will' + s).style.width = Math.min(100, v) + '%';
      $('will' + s + 'n').textContent = Math.round(v);
    }
    $('btn-supply').classList.toggle('on', ui.showSupply);
    $('btn-threat').classList.toggle('on', ui.showThreat);
    $('btn-undo').disabled = !ui.undo;
    $('btn-end').disabled = ui.busy || (st.phase === 'battle' && st.side !== 0);
  }
  function renderObjective() {
    const sc = st.scenario; let s = '';
    if (sc === 'field') s = `<b>會戰</b>：衝進敵營並守住一回合、或打崩敵軍心。時限到比「軍心＋要地×10」。要地：我 ${BF.objectivesHeld(st, 0)}・敵 ${BF.objectivesHeld(st, 1)}`;
    if (sc === 'siege') s = `<b>攻城</b>：第 ${st.maxTurn} 回合前攻下城池（站進去即破）。${st.relief && !st.relief.arrived ? `敵援軍約第 ${st.relief.turn} 回合到。` : '敵援軍已到。'}`;
    if (sc === 'pass') s = `<b>守關</b>：守住關寨到第 ${st.maxTurn} 回合結束，或打崩敵軍心。敵人沿大路的糧倉是他的命門。`;
    if (sc === 'raid') { const t = st.tiles[st.wuchao]; s = `<b>劫糧</b>：烏巢${t.featHidden ? '位置不明（敵後方、不靠大路）' : t.owner === 0 ? '已被我軍奪下！' : t.feat ? '已找到！' : '已焚毀！'}。奪烏巢可重挫敵軍心並斷其糧。`; }
    const ec = st.cards[1].filter(c => !c.used).length;
    if (st.diff >= 2) s += `<br>敵將手上還有 ${ec} 條計策。`;
    s += missionsHTML(true);
    $('objective').innerHTML = s;
  }
  function missionsHTML(compact) {
    if (!st.missions) return '';
    const row = m => {
      const M = (m.kind === 'do' ? BF.MISSIONS : BF.AVOIDS)[m.id];
      const mark = m.kind === 'do' ? (m.done ? '✔' : '☐') : (m.failed ? '✘' : (st.result ? '✔' : '…'));
      const cls = m.kind === 'do' ? (m.done ? 'ok' : '') : (m.failed ? 'fail' : st.result ? 'ok' : '');
      return `<li class="${cls}"><i>${mark}</i><span>${m.kind === 'avoid' ? '<b>別犯：</b>' : ''}${esc(M.todo)}${m.turn ? `<small>（第 ${m.turn} 回合）</small>` : ''}${!compact && m.kind === 'do' ? `<small class="muted">　這招叫「${esc(BF.EVENTS[m.id].name)}」，出自${esc(BF.CODEX[BF.EVENTS[m.id].codex].src)}</small>` : ''}</span></li>`;
    };
    return `<div class="missions"><div class="mh">本場軍令 <small>完成越多，評等越高</small></div><ul>${st.missions.map(row).join('')}</ul></div>`;
  }
  function unitInfoHTML(u) {
    const me = u.side === 0;
    const t = st.tiles[u.i];
    const name = `${me ? '我軍' : '敵軍'}${U[u.type].name}`;
    let gen = '';
    if (u.general) {
      if (me) gen = `<div><span class="tag good">${u.general.commander ? '主帥' : '副將'}</span>${esc(u.general.name)}「${u.general.trait}」<small>${esc(BF.TRAITS[u.general.trait])}</small></div>`;
      else if (u.general.commander) {
        const eg = st.enemyGen;
        gen = `<div><span class="tag bad">敵主帥</span>${st.intel.name ? esc(eg.name) : '？？'}　性格：${st.intel.persona ? `「${eg.persona}」${esc(BF.PERSONA[eg.persona].desc)}` : '？'}　五危：${st.intel.weakness ? `「${eg.weakness}」${esc(BF.WEAKNESS[eg.weakness].line)}` : '？'}</div>`;
      } else gen = `<div><span class="tag bad">敵將</span>${esc(u.general.name)}</div>`;
    }
    const tags = [];
    if (u.decoy) tags.push(['疑兵', 'good']);
    if (u.noSup) tags.push([`斷糧 ${u.noSup} 回合`, 'bad']);
    if (u.routed) tags.push(['潰退', 'bad']);
    if (u.fatigued) tags.push(['疲憊', 'bad']);
    if (me && (u.hidden > 0 || u.andu)) tags.push(['隱身', 'good']);
    if (u.yiyiDef >= st.turn) tags.push(['以逸待勞', 'good']);
    if (u.rested && !u.fatigued) tags.push(['嚴陣以待', '']);
    if (u.confused >= st.turn) tags.push(['按兵不動', 'bad']);
    const sup = st.supply[u.side].ok(u.i);
    const mv = BF.unitMv(st, u);
    return `<h4>${name}<small>${esc(T[t.t].name)}${t.feat ? '・' + esc(BF.FEATURE[t.feat].name) : ''}・守 ${Math.round(BF.terrainDef(st, u.i) * 100)}%</small></h4>
      ${gen}
      <dl class="stat"><dt>兵力</dt><dd>${Math.round(u.str * 10)} / ${u.max * 10} 人</dd>
      <dt>士氣</dt><dd>${Math.round(u.morale)}${u.morale < 35 ? '（快潰了）' : ''}</dd>
      ${me ? `<dt>移動</dt><dd>${Math.max(0, mv - Math.min(mv, u.mvUsed)).toFixed(1).replace('.0', '')} / ${mv}${u.acted ? '・已行動' : ''}</dd>` : ''}
      <dt>攻／守</dt><dd>${U[u.type].atk} / ${U[u.type].def}${U[u.type].rng >= 2 ? `・射程 ${BF.attackRange(st, u, u.i)}` : ''}</dd>
      <dt>補給</dt><dd>${me || st.vis[0][u.i] ? (sup ? '有糧' : '<span style="color:#f08a7c">斷糧</span>') : '？'}</dd></dl>
      <div>${tags.map(([x, c]) => `<span class="tag ${c}">${esc(x)}</span>`).join('')}</div>
      <small>${esc(U[u.type].desc)}</small>`;
  }
  function renderInfo() {
    let html = '';
    const hu = ui.hover >= 0 ? BF.unitAt(st, ui.hover) : null;
    const u = (hu && (hu.side === 0 || BF.canSee(st, 0, hu))) ? hu : ui.sel;
    if (u && u.str > 0) html = unitInfoHTML(u);
    else if (ui.hover >= 0) {
      const t = st.tiles[ui.hover];
      const feat = t.feat && !t.featHidden ? `・${t.big ? '大糧倉（烏巢）' : BF.FEATURE[t.feat].name}（${t.owner === 0 ? '我方' : t.owner === 1 ? '敵方' : '無主'}）` : '';
      html = `<h4>${esc(T[t.t].name)}${t.bridge ? '・渡口' : ''}${t.road ? '・大路' : ''}${esc(feat)}</h4>
        <small>守方 ${Math.round(BF.terrainDef(st, t.i) * 100)}%・高度 ${T[t.t].elev}${t.t === 'river' && !t.bridge ? '・在河中挨打＝半濟' : ''}${T[t.t].hide ? '・可藏兵（敵人要貼身才看得到）' : ''}${t.obj ? '・要地' : ''}<br>
        補給：${st.supply[0].ok(t.i) ? '我方有糧' : '我方無糧'}</small>`;
    } else html = `<h4>戰況</h4><small>點我軍部隊下令。滑過敵軍看預估戰果與所有加減成——那就是兵法。</small>`;
    $('info').innerHTML = html;
  }
  function renderCards() {
    const cards = st.cards[0];
    $('cards').innerHTML = `<h4>錦囊<small>${cards.filter(c => !c.used).length} 條可用</small></h4><div class="card-list">` + cards.map((c, k) => {
      const C = BF.CARDS[c.id];
      const can = !c.used && st.phase === 'battle' && st.side === 0 && BF.canUseCard(st, 0, c.id);
      return `<button class="card ${c.used ? 'used' : ''} ${ui.cardArm === k ? 'arm' : ''}" data-ci="${k}" ${can ? '' : 'disabled'}><b>${esc(C.name)}</b><small>${esc(C.effect)}</small></button>`;
    }).join('') + '</div>';
  }
  $('cards').addEventListener('click', e => {
    const b = e.target.closest('[data-ci]'); if (!b || ui.busy) return;
    const k = +b.dataset.ci; const c = st.cards[0][k]; if (!c || c.used) return;
    if (ui.cardArm === k) { ui.cardArm = null; ui.cardTargets = null; renderCards(); return; }
    const C = BF.CARDS[c.id];
    if (C.target === 'none') {
      doCard(k, null);
    } else {
      deselect();
      ui.cardArm = k; ui.cardTargets = new Set(BF.cardTargets(st, 0, c.id));
      if (!ui.cardTargets.size) { ui.cardArm = null; ui.cardTargets = null; advisor([['軍師', `「${C.name}」現在沒有可用的目標。`]], true); }
      else advisor([['軍師', `「${C.name}」：點地圖上亮金框的目標。再點一次錦囊取消。`]], true);
      renderCards();
    }
  });
  function doCard(k, target) {
    const before = snapshot();
    const ok = BF.useCard(st, 0, k, target);
    ui.cardArm = null; ui.cardTargets = null; ui.undo = null;
    if (!ok) advisor([['軍師', '這一計用不成。']], true);
    if (st.fireFx && st.fireFx.turn === st.turn && !st.fireFx.shown) { st.fireFx.shown = true; ui.fire = { tiles: st.fireFx.tiles, t0: performance.now() }; ui.terrainDirty = true; }
    afterAction(before);
    if (ui.sel) select(ui.sel);
    renderAll();
  }

  // ---------- 選取與行動 ----------
  function visibleFoes() { return BF.visibleEnemies(st, 0); }
  function deselect() { ui.sel = null; ui.reach = null; ui.reachSet = null; ui.attackSet = null; ui.path = null; ui.pending = null; hideForecast(); }
  function select(u) {
    ui.sel = u; ui.pending = null;
    ui.reach = null; ui.reachSet = null; ui.attackSet = new Set();
    if (st.phase !== 'battle' || u.side !== 0 || u.decoy) { renderInfo(); return; }
    const mv = BF.unitMv(st, u);
    if (!u.acted && u.mvUsed < mv) {
      ui.reach = BF.reachable(st, u, visibleFoes());
      ui.reachSet = new Set(ui.reach.list.filter(i => i !== u.i && !BF.unitAt(st, i)));
    }
    if (!u.acted && u.type !== 'wagon') {
      for (const e of visibleFoes()) {
        if (BF.canAttackFrom(st, u, u.i, e)) { ui.attackSet.add(e.id); continue; }
        if (ui.reachSet) for (const h of ui.reachSet) if (BF.canAttackFrom(st, u, h, e)) { ui.attackSet.add(e.id); break; }
      }
    }
    renderInfo();
  }
  function bestFrom(u, e) {
    const cands = [];
    if (BF.canAttackFrom(st, u, u.i, e)) cands.push(u.i);
    if (ui.reachSet) for (const h of ui.reachSet) if (BF.canAttackFrom(st, u, h, e)) cands.push(h);
    let best = null, bs = -1e9;
    for (const h of cands) {
      const moved = h === u.i ? u.movedHexes : u.movedHexes + BF.pathTo(ui.reach, h).length - 1;
      const old = u.i; u.i = h;
      const f = BF.forecast(st, u, e, h, { movedHexes: moved, ambush: !BF.canSee(st, 1, u) && h === old });
      u.i = old;
      let sc = f.dmgD - f.dmgA * 1.1 + BF.terrainDef(st, h) * 6 + (BF.isRiver(st.tiles[h]) ? -6 : 0) + (st.supply[0].ok(h) ? 0 : -3) + (h === u.i ? 1.5 : 0);
      if (sc > bs) { bs = sc; best = { h, f, moved }; }
    }
    return best;
  }
  function hideForecast() { $('forecast').classList.add('hidden'); }
  function showForecast(u, e, b) {
    const f = b.f;
    const lo = x => Math.round(x * 0.85 * 10), hi = x => Math.round(x * 1.15 * 10);
    const kill = f.dmgD * 0.85 >= e.str, mayKill = f.dmgD * 1.15 >= e.str;
    const rout = !f.cornered && (e.morale - f.dmgD * 1.15) < BF.routThreshold(st, e);
    const r = f.ratio;
    const cls = r >= 1.5 ? 'hi' : r < 0.8 ? 'lo' : 'mid';
    const mods = f.mods.map(m => {
      const good = m.side === 'a' ? (m.mul ? m.v > 1 : m.v > 0) : (m.mul ? m.v < 1 : m.v < 0);
      const val = m.mul ? `×${m.v.toFixed(2).replace(/0$/, '')}` : `${m.v > 0 ? '+' : ''}${Math.round(m.v * 100)}%`;
      return `<li class="${good ? 'up' : 'down'}">${m.side === 'a' ? '攻' : '守'}・${esc(m.t)} ${val}</li>`;
    }).join('');
    const lamp = BF.lamp(f, e);
    const lampTxt = { green: ['燈亮', '勝算夠，可以出手——像攤位亮燈就買滿。'], yellow: ['半亮', '勝算普通，想清楚有沒有更好的位置或幫手（夾擊、高地、等敵人斷糧）。'], red: ['沒亮燈', '勝算不夠，先別出手——像沒亮燈就買。'] }[lamp];
    $('forecast').innerHTML = `<div class="lamp ${lamp}"><i></i><b>${lampTxt[0]}</b><span>${lampTxt[1]}</span></div><h4>預估戰果<small>${b.h !== u.i ? '先移動再出手' : '原地出手'}${f.ranged ? '・遠射無反擊' : ''}</small></h4>
      <div class="fc-big"><span>勝算比 <span class="odds ${cls}">${r.toFixed(2)}</span></span><span>${kill ? '<b style="color:#9ed67c">必殲</b>' : mayKill ? '<b style="color:#e9c35b">可能殲滅</b>' : rout ? '<b style="color:#e9c35b">可能潰退</b>' : ''}</span></div>
      <div class="fc-big"><span>敵損 <b>${lo(f.dmgD)}–${hi(f.dmgD)}</b> 人</span><span>我損 <b>${lo(f.dmgA)}–${hi(f.dmgA)}</b> 人</span></div>
      <ul class="mods">${mods || '<li>無特別加減</li>'}</ul>
      ${f.cornered ? '<small style="color:#f08a7c">敵軍四面被圍會死戰（窮寇勿迫）——留個缺口他就會潰。</small>' : ''}
      ${r < 0.7 ? '<small style="color:#f08a7c">勝算太低：先戰而後求勝？</small>' : ''}`;
    $('forecast').classList.remove('hidden');
  }

  function snapshot() { const m = new Map(); for (const u of st.units) m.set(u.id, { str: u.str, i: u.i, routed: u.routed }); return m; }
  function afterAction(before) {
    const now = performance.now();
    for (const u of st.units) {
      const b = before.get(u.id);
      if (!b) continue;
      const vis = u.side === 0 || BF.canSee(st, 0, u) || (u.str <= 0 && st.vis[0][b.i]);
      if (!vis) continue;
      const d = b.str - Math.max(0, u.str);
      if (u.str <= 0 && b.str > 0) ui.floats.push({ i: b.i, text: u.decoy ? '散' : '殲滅', color: u.side === 0 ? '#ff8a7a' : '#ffe08a', t0: now });
      else if (d >= 0.5) ui.floats.push({ i: u.i, text: `-${Math.round(d * 10)}`, color: u.side === 0 ? '#ff8a7a' : '#ffe08a', t0: now });
      if (u.routed && !b.routed && u.str > 0) ui.floats.push({ i: u.i, text: '潰', color: '#d9a0ff', t0: now + 200 });
    }
    // 記住看過的敵軍
    for (const u of st.units) if (u.side === 1 && u.str > 0 && BF.canSee(st, 0, u)) ui.ghosts[u.id] = { i: u.i, type: u.type, turn: st.turn, str: u.str };
    if (ui.showThreat) ui.threat = BF.AI.threatMap(st, 0, visibleFoes());
    renderAll();
  }
  function animate(u, path, dur) {
    return new Promise(res => {
      if (!path || path.length < 2) return res();
      const d = dur != null ? dur : Math.min(600, (save.settings.fast ? 45 : 90) * (path.length - 1));
      ui.anim = { id: u.id, path, t0: performance.now(), dur: d };
      setTimeout(() => { ui.anim = null; res(); }, d);
    });
  }
  function traveled(path, u) { const k = path.indexOf(u.i); return k >= 0 ? path.slice(0, k + 1) : [path[0]]; }

  async function doMove(u, dest) {
    const path = BF.pathTo(ui.reach, dest);
    const undo = { id: u.id, i: u.i, mvUsed: u.mvUsed, movedHexes: u.movedHexes, fatigued: u.fatigued, still: u.still, hidden: u.hidden };
    const before = snapshot();
    ui.busy = true; ui.path = null;
    const res = BF.moveUnit(st, u, path);
    await animate(u, traveled(path, u));
    ui.busy = false;
    ui.undo = (!res.interrupted && !res.captured.length && !res.revealed.length && u.leaveDecoyAt == null) ? undo : null;
    afterAction(before);
    if (st.result) return;
    select(u);
    tipsAfterMove(u);
  }
  async function doAttack(u, e) {
    const b = bestFrom(u, e); if (!b) return;
    ui.busy = true; ui.path = null; hideForecast();
    let before = snapshot();
    if (b.h !== u.i) {
      const path = BF.pathTo(ui.reach, b.h);
      const res = BF.moveUnit(st, u, path);
      await animate(u, traveled(path, u));
      if (u.i !== b.h || res.interrupted) {
        ui.busy = false; ui.undo = null; afterAction(before);
        advisor([['軍師', '行軍途中受阻，沒能接敵。'], ['軍師', '「途有所不由」——下次先派斥候探路。']], true);
        if (!st.result) select(u);
        return;
      }
      afterAction(before); before = snapshot();
    }
    if (e.str > 0 && BF.canAttackFrom(st, u, u.i, e)) {
      ui.strike = { from: u.i, to: e.i, t0: performance.now() };
      BF.attack(st, u, e);
      await new Promise(r => setTimeout(r, 120));
    }
    ui.busy = false; ui.undo = null;
    afterAction(before);
    if (st.result) return;
    deselect(); renderAll();
  }
  function tipsAfterMove(u) {
    if (!hintsOn()) return;
    const t = st.tiles[u.i];
    const out = [];
    if (!st.supply[0].ok(u.i)) out.push(['軍師', '這一格沒有補給——下回合開始就會斷糧（軍無輜重則亡）。']);
    if (BF.isRiver(t)) out.push(['軍師', '停在河中！敵人來打就是「半濟而擊」，守方 −35%。']);
    if (u.type === 'cav' && (t.t === 'forest' || t.t === 'swamp')) out.push(['軍師', '騎兵在林沼施展不開，攻擊 ×0.7。']);
    if (out.length) advisor(out, true);
  }

  // ---------- 地圖輸入 ----------
  const cv = $('map');
  function evIdx(e) { const r = cv.getBoundingClientRect(); return R.pick(st, e.clientX - r.left, e.clientY - r.top); }
  cv.addEventListener('pointermove', e => {
    if (!st || screen !== 'battle') return;
    const i = evIdx(e);
    if (i === ui.hover) return;
    ui.hover = i;
    hoverPreview();
    renderInfo();
  });
  cv.addEventListener('pointerleave', () => { if (!ui) return; ui.hover = -1; if (!ui.pending) { ui.path = null; hideForecast(); } renderInfo(); });
  cv.addEventListener('contextmenu', e => { e.preventDefault(); if (ui) { deselect(); ui.cardArm = null; ui.cardTargets = null; renderAll(); } });
  cv.addEventListener('pointerup', e => {
    if (!st || screen !== 'battle' || e.button === 2) return;
    const i = evIdx(e); if (i < 0) return;
    ui.hover = i;
    tap(i, e.pointerType === 'touch' || e.pointerType === 'pen');
  });
  function hoverPreview() {
    ui.path = null; ui.pathWarn = false;
    const u = ui.sel; const i = ui.hover;
    if (!u || i < 0 || st.phase !== 'battle' || u.side !== 0) { if (!ui.pending) hideForecast(); return; }
    const e = BF.unitAt(st, i);
    if (e && e.side === 1 && BF.canSee(st, 0, e) && ui.attackSet && ui.attackSet.has(e.id)) {
      const b = bestFrom(u, e);
      if (b) { showForecast(u, e, b); if (b.h !== u.i) ui.path = BF.pathTo(ui.reach, b.h); }
      return;
    }
    if (!ui.pending) hideForecast();
    if (ui.reachSet && ui.reachSet.has(i)) { ui.path = BF.pathTo(ui.reach, i); ui.pathWarn = !st.supply[0].ok(i) || BF.isRiver(st.tiles[i]); }
  }
  function tap(i, touch) {
    if (ui.busy) return;
    if (ui.cardArm != null) {
      if (ui.cardTargets && ui.cardTargets.has(i)) doCard(ui.cardArm, i);
      else { ui.cardArm = null; ui.cardTargets = null; renderCards(); }
      return;
    }
    const u = BF.unitAt(st, i);
    if (st.phase === 'deploy') return deployTap(i, u);
    if (st.phase !== 'battle' || st.side !== 0) return;
    if (u && u.side === 0 && !u.decoy) {
      if (ui.sel === u) { deselect(); renderInfo(); return; }
      select(u); hoverPreview(); return;
    }
    const sel = ui.sel;
    if (sel) {
      if (u && u.side === 1 && BF.canSee(st, 0, u) && ui.attackSet && ui.attackSet.has(u.id)) {
        if (touch && ui.pending !== i) { ui.pending = i; hoverPreview(); return; }
        doAttack(sel, u); return;
      }
      if (ui.reachSet && ui.reachSet.has(i)) {
        if (touch && ui.pending !== i) { ui.pending = i; hoverPreview(); return; }
        doMove(sel, i); return;
      }
      deselect(); renderInfo(); return;
    }
    renderInfo();
  }
  function deployTap(i, u) {
    const sel = ui.sel;
    if (u && u.side === 0) {
      if (sel && sel !== u && ui.deployTiles.includes(u.i)) {
        if (BF.passableFor(sel.type, st.tiles[u.i]) && BF.passableFor(u.type, st.tiles[sel.i])) { const a = sel.i; sel.i = u.i; u.i = a; BF.refresh(st); }
        ui.sel = null; renderInfo(); return;
      }
      ui.sel = sel === u ? null : u; renderInfo(); return;
    }
    if (sel && ui.deployTiles.includes(i) && !u && BF.passableFor(sel.type, st.tiles[i])) { sel.i = i; BF.refresh(st); ui.sel = null; renderInfo(); return; }
    ui.sel = null; renderInfo();
  }

  // ---------- 回合 ----------
  function startTurnUI() {
    banner(`第 ${st.turn} 回合 ${BF.WEATHER[BF.weatherNow(st)].icon}`);
    const tips = computeTips();
    const todo = (st.missions || []).find(m => m.kind === 'do' && !m.done);
    if (todo && st.turn % 2 === 1) tips.unshift(['軍令', BF.MISSIONS[todo.id].todo]);
    advisor(tips.length ? tips : [['軍師', '敵情未變。按兵不動也是一種選擇——但想清楚為什麼。']]);
    if (st.turn === 1 && !save.settings.seenIntro2) showIntro();
    for (const u of st.units) if (u.side === 1 && u.str > 0 && BF.canSee(st, 0, u)) ui.ghosts[u.id] = { i: u.i, type: u.type, turn: st.turn, str: u.str };
    if (ui.showThreat) ui.threat = BF.AI.threatMap(st, 0, visibleFoes());
    renderAll();
  }
  function showIntro() {
    save.settings.seenIntro2 = true; persist();
    modalDismissable = true;
    $('modal-card').innerHTML = `<h2>三步上手</h2>
      <ol class="intro">
        <li><b>點自己的紅色部隊</b>：亮起來的格子是它能走的地方。</li>
        <li><b>把滑鼠移到藍色敵軍上</b>：右邊會出現一盞燈。<b style="color:#9ed67c">綠燈</b>才打，<b style="color:#f08a7c">紅燈</b>先別打。點一下敵人就會走過去打。</li>
        <li><b>全部動完，按右上「結束回合」</b>，換敵人動。</li>
      </ol>
      <p>其他的都先不用管。只要記得兩件事：</p>
      <p class="big">① 看右邊的<b>「本場軍令」</b>，試著做到。<br>② <b>等綠燈再出手</b>。</p>
      <p class="muted">規則很簡單：<b>誰先動手不佔便宜，佔便宜的是站對位置的人。</b>正面打一樣的部隊是紅燈；敵人站在森林、山丘上，打下去更虧。要變綠燈，就得從兩三面一起夾、站上高地、偷襲、或先斷他的糧讓他變弱。敵人比你多，硬打一定輸。<br>敵將個性也不同：「猛」的會衝過來，你就守好地形等他撞；「穩」的會守著要地不動，你就得繞、斷糧、放火。</p>
      <div class="actions"><button class="btn primary" id="intro-ok">知道了，開打</button></div>`;
    $('modal').classList.remove('hidden');
    $('intro-ok').onclick = () => { modalDismissable = false; closeModal(); };
  }
  function computeTips() {
    const out = []; const H = hintsOn();
    const mine = st.units.filter(u => u.side === 0 && u.str > 0 && !u.decoy);
    const cut = mine.filter(u => u.noSup > 0);
    const w = BF.weatherNow(st), nxt = st.weatherSeq[st.turn + 1];
    const foes = visibleFoes().filter(e => !e.decoy);
    const eg = st.enemyGen;
    if (st.intel.weakness) out.push(['軍師', `敵將「${eg.weakness}」——${BF.WEAKNESS[eg.weakness].line}。${BF.WEAKNESS[eg.weakness].how}`]);
    else if (st.intel.hint) out.push(['斥候', `${BF.WEAKNESS[st.intel.hint].hint}——對照《九變篇》五危，他是哪一危？`]);
    if (!H) return out;
    if (cut.length) out.push(['軍師', `軍無輜重則亡：${cut.length} 部斷糧（紅「斷」）。開「補給線」看綠色範圍，撤回或打通糧道。`]);
    const hasFire = st.cards[0].some(c => c.id === 'huogong' && !c.used);
    if ((w === '燥' || w === '風') && hasFire) out.push(['軍師', `「發火有時，起火有日」——今天${w === '燥' ? '天乾物燥' : '起風'}，正是火攻時機。`]);
    else if (w === '霧') out.push(['軍師', '霧天視野縮短：伏擊加成更大，敵人也可能就藏在旁邊。']);
    else if (w === '雨') out.push(['軍師', '雨天弓弩弱、騎兵慢，不能火攻。']);
    else if (nxt === '燥' && hasFire) out.push(['軍師', '明日轉燥，火攻可以等一等。']);
    if (foes.some(e => BF.isRiver(st.tiles[e.i]))) out.push(['軍師', '敵軍正在渡河——「令半濟而擊之，利」。']);
    if (foes.some(e => e.noSup > 0)) out.push(['軍師', '敵軍有部隊斷糧（紅「斷」）——趁火打劫的時候。']);
    if (foes.some(e => e.routed)) out.push(['軍師', '有敵軍潰退中——擊其惰歸。']);
    const th = BF.AI.threatMap(st, 0, foes);
    if (mine.some(u => u.type === 'wagon' && th[u.i] > 0)) out.push(['軍師', '輜重在敵軍打擊範圍內——無恃其不來。']);
    if (!st.intel.persona && st.turn >= 2) out.push(['軍師', '還不知道敵將底細：派斥候到敵主帥（金框「帥」字）2 格內，或用打草驚蛇、反間計。']);
    if (st.scenario === 'raid' && st.tiles[st.wuchao].featHidden) out.push(['軍師', '烏巢還沒找到：多半藏在敵軍後方、不靠大路的林地或丘陵。派斥候去找。']);
    if (st.scenario === 'siege' && st.relief && !st.relief.arrived && st.turn >= st.relief.turn - 2) out.push(['軍師', `敵援軍第 ${st.relief.turn} 回合前後就到——圍城的部隊要防背後。`]);
    if (st.scenario === 'pass' && st.turn >= 4) out.push(['軍師', '守關不必死守——斷他沿大路的糧倉，他的大軍自己會餓垮。']);
    return out.slice(0, 4);
  }
  async function endTurn() {
    if (ui.busy || !st) return;
    if (st.phase === 'deploy') { BF.startBattle(st); ui.deployTiles = null; ui.sel = null; $('btn-end').textContent = '結束回合'; startTurnUI(); return; }
    if (st.phase !== 'battle' || st.side !== 0) return;
    deselect(); ui.undo = null; ui.cardArm = null; ui.cardTargets = null;
    BF.endSide(st);
    if (st.result) return;
    renderAll();
    await runAI();
  }
  async function runAI() {
    ui.busy = true; renderTop();
    const before0 = snapshot();
    const ctx = BF.AI.plan(st, 1);
    if (st.fireFx && st.fireFx.turn === st.turn && !st.fireFx.shown) { st.fireFx.shown = true; ui.fire = { tiles: st.fireFx.tiles, t0: performance.now() }; ui.terrainDirty = true; await sleep(700); }
    afterAction(before0);
    let guard = 0;
    while (!st.result && guard++ < 60) {
      const act = BF.AI.next(st, ctx);
      if (!act) break;
      const u = act.u;
      const wasVis = BF.canSee(st, 0, u);
      const before = snapshot();
      const tgt = act.target, tgtStr = tgt ? tgt.str : 0;
      BF.AI.exec(st, ctx, act);
      const nowVis = u.str > 0 && BF.canSee(st, 0, u);
      const path = traveled(act.path, u);
      if ((wasVis || nowVis) && path.length > 1) await animate(u, path);
      const hit = tgt && tgt.str !== tgtStr;
      if (hit) { ui.strike = { from: u.i, to: tgt.i, t0: performance.now() }; }
      afterAction(before);
      if (wasVis || nowVis || hit) await sleep(save.settings.fast ? 60 : (hit ? 380 : 160));
    }
    if (st.result) return;
    BF.endSide(st);
    ui.busy = false;
    if (st.result) return;
    startTurnUI();
  }
  const sleep = ms => new Promise(r => setTimeout(r, ms));

  $('btn-end').addEventListener('click', endTurn);
  $('btn-supply').addEventListener('click', () => { ui.showSupply = !ui.showSupply; renderTop(); });
  $('btn-threat').addEventListener('click', () => { ui.showThreat = !ui.showThreat; ui.threat = ui.showThreat ? BF.AI.threatMap(st, 0, visibleFoes()) : null; renderTop(); });
  $('btn-undo').addEventListener('click', undo);
  function undo() {
    const d = ui.undo; if (!d || ui.busy) return;
    const u = st.units.find(x => x.id === d.id); if (!u) return;
    Object.assign(u, { i: d.i, mvUsed: d.mvUsed, movedHexes: d.movedHexes, fatigued: d.fatigued, still: d.still, hidden: d.hidden });
    ui.undo = null; BF.refresh(st); select(u); renderAll();
  }
  $('btn-menu').addEventListener('click', openMenu);
  function openMenu() {
    modalDismissable = true;
    $('modal-card').innerHTML = `<h2>軍帳</h2>
      <div class="menu" style="max-width:none">
        <button class="btn" data-menu="resume">繼續作戰</button>
        <button class="btn" data-menu="hints">軍師提示：${hintsOn() ? '開' : '關'}</button>
        <button class="btn" data-menu="fast">敵軍動畫：${save.settings.fast ? '快' : '一般'}</button>
        <button class="btn" data-menu="help">兵法須知（玩法）</button>
        <button class="btn" data-menu="surrender">鳴金收兵（認輸，進入覆盤）</button>
        <button class="btn" data-menu="quit">放棄本局，回主選單</button>
      </div>`;
    $('modal').classList.remove('hidden');
  }
  function menuAction(a) {
    if (a === 'resume') { closeModal(); modalDismissable = false; }
    if (a === 'hints') { save.settings.hints = !hintsOn(); persist(); openMenu(); }
    if (a === 'fast') { save.settings.fast = !save.settings.fast; persist(); openMenu(); }
    if (a === 'help') { closeModal(); renderHelp(true); $('modal-card').innerHTML = $('help').innerHTML.replace(/data-go="title"/, 'data-menu="resume"'); $('modal').classList.remove('hidden'); }
    if (a === 'surrender') { closeModal(); if (st.phase === 'battle') BF.finish(st, 1, '鳴金收兵，全軍撤退。'); }
    if (a === 'quit') { closeModal(); st = null; show('title'); }
  }
  document.addEventListener('keydown', e => {
    if (screen !== 'battle' || !st) return;
    if (e.target.tagName === 'TEXTAREA' || e.target.tagName === 'INPUT') return;
    if (!$('modal').classList.contains('hidden')) { if (e.key === 'Escape' && modalDismissable) closeModal(); return; }
    if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); endTurn(); }
    else if (e.key === 'Escape') { deselect(); ui.cardArm = null; ui.cardTargets = null; renderAll(); }
    else if (e.key === 's' || e.key === 'S') $('btn-supply').click();
    else if (e.key === 't' || e.key === 'T') $('btn-threat').click();
    else if (e.key === 'z' || e.key === 'Z') undo();
    else if (e.key === 'Tab') {
      e.preventDefault();
      const mine = st.units.filter(u => u.side === 0 && u.str > 0 && !u.decoy && !u.acted && (u.mvUsed < BF.unitMv(st, u) || R.hasTarget(st, u)));
      if (!mine.length) return;
      const k = ui.sel ? (mine.indexOf(ui.sel) + 1) % mine.length : 0;
      select(mine[k]);
    }
  });

  // ---------- 覆盤 ----------
  function renderDebrief() {
    BF.finalEvents(st);
    const r = st.result; const grade = BF.grade(st);
    const scName = BF.SCENARIOS[st.scenario].name, D = BF.DIFFICULTY[st.diff];
    if (!st.recorded) {
      st.recorded = true;
      save.games.push({ date: today(), seed: st.seed, scen: st.scenario, diff: st.diff, winner: r.winner, grade, turns: r.turn });
      persist();
    }
    // 彙整事件
    const counts = {};
    for (const e of st.events) {
      if (e.id.startsWith('card:')) continue;
      counts[e.id] = (counts[e.id] || 0) + 1;
    }
    const ids = Object.keys(counts).filter(id => BF.EVENTS[id]);
    for (const id of ids) unlock(BF.EVENTS[id].codex);
    const goods = ids.filter(id => BF.EVENTS[id].good).sort((a, b) => counts[b] - counts[a]);
    const bads = ids.filter(id => !BF.EVENTS[id].good).sort((a, b) => counts[b] - counts[a]);
    // 關鍵一課：最常犯的忌；沒有就挑最難得的妙
    const priority = ['no_supply', 'isolated', 'uphill', 'in_river_hit', 'ambushed', 'bad_odds', 'cornered', 'lose_grain', 'lose_general', 'cav_terrain', 'blind_fight', 'hesitate', 'revenge', 'long_war', 'warmonger'];
    let key = bads.slice().sort((a, b) => (counts[b] - counts[a]) || (priority.indexOf(a) - priority.indexOf(b)))[0];
    if (!key) {
      const rare = ['no_fight_win', 'weakness_use', 'cut_supply', 'seize_grain', 'gap_rout', 'snake', 'patient', 'half_cross', 'decoy_work', 'zhengqi', 'rest_strike', 'kill_general'];
      key = rare.find(x => counts[x]) || goods[0];
    }
    const keyC = key ? BF.CODEX[BF.EVENTS[key].codex] : BF.CODEX.s_miaosuan;
    const keyId = key ? BF.EVENTS[key].codex : 's_miaosuan';
    const good2 = goods.find(g => BF.EVENTS[g].codex !== keyId);
    // 今晚翻書
    let reading = '';
    const m = keyC.src.match(/孫子兵法·(.+)$/);
    if (m) reading = `《孫子兵法·${m[1]}》全篇（十分鐘讀得完）。${BF.READING[m[1]] || ''}`;
    else if (keyC.cat === 'ji') reading = `《三十六計》「${keyC.title.replace(/第.+計 /, '')}」的原文與按語，再找出典故的出處原文讀一遍。`;
    else reading = `${keyC.src}——找出這句話的前後文。`;
    // 小考
    const quiz = makeQuiz(ids, counts);
    const wins = r.winner === 0 ? '勝' : r.winner === 1 ? '敗' : '平';
    const lessonsUsed = [keyId].concat(good2 ? [BF.EVENTS[good2].codex] : []);
    st._lessons = lessonsUsed;
    const evRow = (id, bad) => `<button class="ev ${bad ? 'bad' : ''}" data-entry="${BF.EVENTS[id].codex}"><span class="n">×${counts[id]}</span><b>${bad ? '忌' : '妙'}　${esc(BF.EVENTS[id].name)}</b>　${esc(BF.EVENTS[id].msg)}<br><small>兵法：${esc(BF.CODEX[BF.EVENTS[id].codex].title)} · ${esc(BF.CODEX[BF.EVENTS[id].codex].src)}</small></button>`;
    $('debrief').innerHTML = `
      <div class="result-head"><div class="grade">${grade}</div>
        <div><h2>${wins}　${esc(r.reason)}</h2><p class="muted">${esc(scName)} · ${esc(D.name)} · 第 ${r.turn} 回合 · 地圖 ${st.seed} · 敵將 ${esc(st.enemyGen.name)}（${st.enemyGen.persona}・五危「${st.enemyGen.weakness}」）</p></div></div>
      <div class="stats-row">
        <div><b>${st.stats.killed}</b><span>殲敵部隊</span></div>
        <div><b>${st.stats.lost}</b><span>我軍損失</span></div>
        <div><b>${Math.round(st.stats.dealt * 10)}</b><span>敵軍傷亡（人）</span></div>
        <div><b>${Math.round(st.stats.taken * 10)}</b><span>我軍傷亡（人）</span></div>
        <div><b>${st.stats.enemyCut}</b><span>斷敵糧道（部次）</span></div>
        <div><b>${st.stats.cardsUsed.length}</b><span>用計</span></div>
        <div><b>${goods.length}</b><span>妙</span></div>
        <div><b>${bads.length}</b><span>忌</span></div>
      </div>
      <h3>你這場怎麼打的</h3>
      <div class="lesson">${verdictHTML()}${missionsHTML(false)}</div>
      ${disciplineHTML()}
      <h3>這一場的關鍵一課</h3>
      <div class="lesson">${entryHTML(keyId, false)}</div>
      <h3>放到投資上</h3>
      <div class="lesson"><p>${esc(keyC.invest)}</p>
        ${good2 ? `<p class="muted">你這場做對的「${esc(BF.CODEX[BF.EVENTS[good2].codex].title)}」：${esc(BF.CODEX[BF.EVENTS[good2].codex].invest)}</p>` : ''}
        <p>明天說「今天怎麼樣」、看到一條街亮燈時，先用這一題問自己：<b>${esc(keyC.q)}</b></p></div>
      <h3>本場兵法</h3>
      <div class="ev-list">${goods.map(id => evRow(id, false)).join('')}${bads.map(id => evRow(id, true)).join('') || ''}${!ids.length ? '<p class="muted">這場沒有觸發任何兵法——試著用地形、夾擊、斷糧。</p>' : ''}</div>
      ${quiz.length ? `<h3>兵法小考</h3>${quiz.map((q, k) => `<div class="quiz" data-q="${k}"><p>${esc(q.q)}</p>${q.opts.map((o, j) => `<button class="opt" data-qa="${k}:${j}">${esc(o)}</button>`).join('')}<p class="muted qa-msg"></p></div>`).join('')}` : ''}
      <h3>今晚翻書</h3>
      <div class="reading"><p>${esc(reading)}</p><p class="muted">讀完回來，把答案寫進下面的心得——下次出征前再看一次。</p></div>
      <h3>心得</h3>
      <textarea id="journal-text" placeholder="這場我在哪裡贏、哪裡輸？&#10;放到投資上，這一條讓我想到……&#10;下次我要……"></textarea>
      <div class="actions left"><button class="btn primary" id="btn-save-journal">存進心得錄</button><span id="save-msg" class="muted"></span></div>
      <div class="actions">
        <button class="btn" id="btn-same">同一張圖再戰</button>
        <button class="btn" data-go="setup">新的戰役</button>
        <button class="btn" data-go="title">回主選單</button>
      </div>`;
    st._quiz = quiz;
  }
  function verdictHTML() {
    const r = st.result, n = BF.missionsDone(st), dos = st.missions.filter(m => m.kind === 'do' && m.done).length;
    const avoid = st.missions.find(m => m.kind === 'avoid');
    let t;
    if (r.winner === 0 && dos === 0) t = '你贏了，但兩道「去做」的軍令一條都沒完成——這是硬碰硬、拚人數的贏法。孫子說最好的仗是「先讓自己站在贏的位置，再開打」，不是打到對方先倒。下次試著用一招贏：高地、夾擊、斷糧、伏兵。';
    else if (r.winner === 0 && dos === 1) t = '你贏了，也用上了一招。再多用一招，就是用腦袋贏、不是用人數贏。';
    else if (r.winner === 0) t = '你用招式贏的——這才是兵法的贏法：先讓自己站在贏的位置，再開打。';
    else if (dos >= 1) t = `仗輸了，但你用出了 ${dos} 招。招式對了，輸的通常是「時機」或「人數」——看下面的出手紀律。`;
    else t = '仗輸了，也還沒用出招式。先別急著打：看清楚地形，找一個高地或森林站好，等敵人過來。';
    if (avoid && avoid.failed) t += `「別犯」那條沒守住（第 ${avoid.turn} 回合）：${BF.EVENTS[avoid.id].msg}`;
    return `<p><b>${esc(t)}</b></p>`;
  }
  function disciplineHTML() {
    const L = st.stats.lamps || { green: 0, yellow: 0, red: 0 };
    const tot = L.green + L.yellow + L.red;
    const missed = st.stats.missed || 0;
    const pct = tot ? Math.round(L.green / tot * 100) : 0;
    const fireGood = st.events.filter(e => e.id === 'weather_use').length, fireBad = st.events.filter(e => e.id === 'no_plan_fire').length;
    const score = BF.discipline(st);
    const tips = [];
    if (L.red) tips.push(`沒亮燈硬上 ${L.red} 次（第 ${[...new Set(st.stats.redTurns || [])].join('、')} 回合）——就像標價還沒跌到你的線就買。`);
    if (missed) tips.push(`燈亮卻沒出手 ${missed} 次（第 ${[...new Set(st.stats.missedTurns || [])].join('、')} 回合）——就像燈亮了卻猶豫沒買滿。有時是對的（怕被反包），但要說得出理由。`);
    if (L.yellow > L.green) tips.push('半亮就出手比燈亮出手還多——先找幫手（夾擊）、高地，或等敵人斷糧，把半亮變成全亮再打。');
    if (fireBad) tips.push(`火攻 ${fireBad} 次沒等到天乾（燥、風）——就像大家不怕的時候硬撿便宜。`);
    if (fireGood) tips.push(`火攻 ${fireGood} 次等到了天時——就像等到大家在怕才出手。`);
    if (!tips.length && tot) tips.push('每一次出手都是燈亮的時候，而且燈亮時沒有放過——這就是你的規矩：燈亮就買滿、沒亮不動。');
    if (!tot) tips.push('這場沒有出手。不出手可以是對的，但要確定不是「燈亮了卻猶豫」。');
    return `<h3>出手紀律 <small>對照你的規矩：燈亮就買滿、沒亮不動</small></h3>
      <div class="lesson"><div class="stats-row" style="margin-top:0">
        <div><b>${score}</b><span>紀律分（滿分 100）</span></div>
        <div><b style="color:#9ed67c">${L.green}</b><span>燈亮才出手（勝算比 ≥ 1.3）</span></div>
        <div><b style="color:#e9c35b">${L.yellow}</b><span>半亮就出手（0.9～1.3）</span></div>
        <div><b style="color:#f08a7c">${L.red}</b><span>沒亮燈硬上（&lt; 0.9）</span></div>
        <div><b>${missed}</b><span>燈很亮卻沒出手</span></div>
      </div>${tips.map(t => `<p>${esc(t)}</p>`).join('')}</div>`;
  }
  function makeQuiz(ids, counts) {
    const rng = Math.random;
    const qs = [];
    const all = Object.keys(BF.CODEX);
    const sunIds = ids.map(id => BF.EVENTS[id].codex).filter((c, k, a) => a.indexOf(c) === k && BF.CODEX[c].cat !== 'ji');
    if (sunIds.length) {
      const c = BF.pick(rng, sunIds);
      const ev = ids.find(id => BF.EVENTS[id].codex === c);
      const wrong = BF.shuffle(rng, all.filter(x => x !== c && BF.CODEX[x].cat !== 'ji')).slice(0, 2);
      const opts = BF.shuffle(rng, [c].concat(wrong));
      qs.push({ q: `你這場「${BF.EVENTS[ev].msg}」——兵書上講的是哪一個道理？`, opts: opts.map(x => firstSentence(BF.CODEX[x].plain)), ans: opts.indexOf(c), ref: c });
    }
    const jiIds = all.filter(x => BF.CODEX[x].cat === 'ji');
    const used = st.stats.cardsUsed.map(id => BF.CARDS[id].codex).filter(x => BF.CODEX[x] && BF.CODEX[x].cat === 'ji');
    const j = used.length ? BF.pick(rng, used) : BF.pick(rng, jiIds);
    const wrongJ = BF.shuffle(rng, jiIds.filter(x => x !== j)).slice(0, 3);
    const optsJ = BF.shuffle(rng, [j].concat(wrongJ));
    qs.push({ q: `「${BF.CODEX[j].plain}」——這是三十六計的哪一計？`, opts: optsJ.map(x => BF.CODEX[x].title), ans: optsJ.indexOf(j), ref: j });
    return qs;
  }
  $('debrief').addEventListener('click', e => {
    const ent = e.target.closest('[data-entry]'); if (ent) { openEntry(ent.dataset.entry); return; }
    const qa = e.target.closest('[data-qa]');
    if (qa) {
      const [k, j] = qa.dataset.qa.split(':').map(Number); const q = st._quiz[k]; const box = qa.closest('.quiz');
      if (box.dataset.done) return; box.dataset.done = 1;
      box.querySelectorAll('.opt').forEach((b, x) => { if (x === q.ans) b.classList.add('right'); else if (x === j) b.classList.add('wrong'); });
      const C = BF.CODEX[q.ref];
      box.querySelector('.qa-msg').textContent = (j === q.ans ? '答對了。' : '答錯了——') + `「${C.title}」，出自${C.src}：${C.plain}`;
      unlock(q.ref);
      return;
    }
    if (e.target.id === 'btn-save-journal') {
      const text = $('journal-text').value.trim();
      if (!text) { $('save-msg').textContent = '先寫一點再存。'; return; }
      const r = st.result;
      save.journal.unshift({ id: Date.now(), date: nowStamp(), scen: st.scenario, diff: st.diff, seed: st.seed, result: r.winner, reason: r.reason, grade: BF.grade(st), lessons: st._lessons || [], text });
      persist();
      $('save-msg').textContent = '已存進心得錄。';
      $('journal-text').value = '';
      return;
    }
    if (e.target.id === 'btn-same') { cfg.seed = st.seed; cfg.realScenario = st.scenario; cfg.diff = st.diff; cfg.cards = []; startPlan(); }
  });

  // ---------- 兵書閣 ----------
  let codexTab = 'sun';
  function renderCodex() {
    const tabs = [['sun', '孫子兵法'], ['ji', '三十六計'], ['other', '諸家兵書']];
    const all = Object.keys(BF.CODEX);
    $('codex-tabs').innerHTML = tabs.map(([k, n]) => {
      const ids = all.filter(x => BF.CODEX[x].cat === k); const got = ids.filter(x => save.codex[x]).length;
      return `<button class="btn sm ${codexTab === k ? 'on' : ''}" data-tab="${k}">${n} ${got}/${ids.length}</button>`;
    }).join('');
    const ids = all.filter(x => BF.CODEX[x].cat === codexTab);
    $('codex-grid').innerHTML = ids.map(id => {
      const C = BF.CODEX[id]; const c = save.codex[id];
      return `<button class="cx ${c ? '' : 'locked'}" data-entry="${id}">${c ? `<span class="cnt">×${c.n}</span>` : ''}<b>${esc(C.title)}</b><small>${esc(C.src)}</small>${c ? `<small>${esc(firstSentence(C.plain))}</small>` : `<small>觸發：${esc(C.how)}</small>`}</button>`;
    }).join('');
  }
  $('codex-tabs').addEventListener('click', e => { const b = e.target.closest('[data-tab]'); if (b) { codexTab = b.dataset.tab; renderCodex(); } });
  $('codex-grid').addEventListener('click', e => { const b = e.target.closest('[data-entry]'); if (b) openEntry(b.dataset.entry); });

  // ---------- 心得錄 ----------
  function journalMD() {
    return '# 運籌帷幄 · 心得錄\n\n' + save.journal.map(j => {
      const sc = BF.SCENARIOS[j.scen] ? BF.SCENARIOS[j.scen].name : j.scen;
      const lessons = (j.lessons || []).map(id => BF.CODEX[id] ? `${BF.CODEX[id].title}（${BF.CODEX[id].src}）` : id).join('、');
      return `## ${j.date} · ${sc} · ${BF.DIFFICULTY[j.diff].name} · ${j.result === 0 ? '勝' : j.result === 1 ? '敗' : '平'}（${j.grade}）\n\n- 地圖 ${j.seed}：${j.reason}\n- 本場兵法：${lessons}\n\n${j.text}\n`;
    }).join('\n');
  }
  function renderJournal() {
    $('journal-list').innerHTML = save.journal.length ? save.journal.map(j => {
      const sc = BF.SCENARIOS[j.scen] ? BF.SCENARIOS[j.scen].name : j.scen;
      const lessons = (j.lessons || []).map(id => BF.CODEX[id] ? `<button class="btn sm" data-entry="${id}">${esc(BF.CODEX[id].title)}</button>` : '').join(' ');
      return `<div class="jr"><h4><span>${esc(j.date)} · ${esc(sc)} · ${esc(BF.DIFFICULTY[j.diff].name)} · ${j.result === 0 ? '勝' : j.result === 1 ? '敗' : '平'}（${esc(j.grade)}）</span><button class="btn sm" data-del="${j.id}">刪除</button></h4>
        <small>${esc(j.reason)} · 地圖 ${j.seed}</small><div>${lessons}</div><p>${esc(j.text)}</p></div>`;
    }).join('') : '<p class="muted">還沒有心得。打完一場，在覆盤頁寫下來。</p>';
  }
  $('journal-list').addEventListener('click', e => {
    const d = e.target.closest('[data-del]');
    if (d) {
      if (d.dataset.armed) { save.journal = save.journal.filter(j => String(j.id) !== d.dataset.del); persist(); renderJournal(); }
      else { d.dataset.armed = 1; d.textContent = '再按一次確定刪除'; }
      return;
    }
    const ent = e.target.closest('[data-entry]'); if (ent) openEntry(ent.dataset.entry);
  });
  $('btn-copy-journal').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(journalMD()); $('copy-msg').textContent = '已複製。'; }
    catch (e) { $('copy-msg').textContent = '這裡不能自動複製——用「下載 .md」。'; }
  });
  $('btn-dl-journal').addEventListener('click', () => {
    try {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([journalMD()], { type: 'text/markdown' }));
      a.download = `運籌帷幄心得錄-${today()}.md`; document.body.appendChild(a); a.click(); a.remove();
      $('copy-msg').textContent = '已下載（若沒反應，請改用複製）。';
    } catch (e) { $('copy-msg').textContent = '這裡不能下載——請用複製。'; }
  });

  // ---------- 說明 ----------
  function renderHelp() {
    const units = Object.entries(U).map(([k, v]) => `<tr><td>${v.ch} ${v.name}</td><td>${v.atk}/${v.def}</td><td>${v.mv}</td><td>${v.vis}</td><td>${esc(v.desc)}</td></tr>`).join('');
    const terr = Object.entries(T).filter(([k]) => k !== 'burnt').map(([k, v]) => `<tr><td>${v.name}</td><td>${v.cost}</td><td>${v.def > 0 ? '+' : ''}${Math.round(v.def * 100)}%</td><td>${v.elev}</td><td>${k === 'river' ? '在河中挨打＝半濟；渡口只要 1 步、沒有懲罰' : k === 'forest' ? '可藏兵，要貼身才看得到；可以燒' : k === 'mountain' ? '騎兵、輜重不能進' : k === 'hill' ? '居高臨下 +15%，仰攻 −20%' : k === 'swamp' ? '可藏兵，難走' : ''}</td></tr>`).join('');
    $('help').innerHTML = `
      <h2>兵法須知</h2>
      <p class="muted">一局約 15 回合、20 分鐘。你不用管錢、蓋房子——只管「怎麼打」。每一個加成都是一句兵法。</p>
      <h3>一回合怎麼走</h3>
      <ul>
        <li>點我軍部隊 → 亮起的格子可移動，紅框的敵軍可攻擊。滑過敵軍，右邊會列出<b>勝算比、預估傷亡、每一項加減成</b>——讀那張表就是在讀兵法。</li>
        <li>每支部隊每回合可以移動、再攻擊一次（攻擊後就結束）。移動後還有剩的步數可以再走。</li>
        <li>「撤回」可以收回上一步移動（遇到伏兵、奪下據點就不行）。空白鍵＝結束回合、Tab＝下一支、S＝補給線、T＝威脅、Esc＝取消。</li>
        <li>手機／平板：點一次預覽，同一格再點一次確定。</li>
      </ul>
      <h3>糧道（這遊戲的核心）</h3>
      <ul>
        <li>補給從<b>大營、糧倉、村莊</b>沿地形往外送；<b>輜重</b>自己有糧時，周圍 4 格也有糧。大路送得遠，河、山送不遠。</li>
        <li>敵軍部隊與它周圍一圈（控制區）會<b>擋住糧道</b>。斷糧：士氣每回合掉，攻守 −15%，第二回合起 −30% 並開始逃兵。</li>
        <li>按「補給線」：綠色＝有糧，綠線＝每支部隊的糧從哪裡來。把敵人的綠線切斷，比打贏一仗更有用。</li>
      </ul>
      <h3>控制區、士氣、潰退</h3>
      <ul>
        <li>走進敵軍旁邊的格子就要停下（斥候例外）。看不見的伏兵也會把你攔下。</li>
        <li>士氣低於 20 會<b>潰退</b>、往後逃，旁邊的友軍士氣也跟著掉（兵敗如山倒）。四面被圍的部隊不會潰、會死戰——圍師必闕。</li>
        <li><b>軍心</b>是整支軍隊的意志：損兵、失將、丟糧倉、斷糧都會掉。歸零就全軍崩潰。</li>
      </ul>
      <h3>兵種</h3>
      <div class="scroll"><table><tr><th>兵種</th><th>攻/守</th><th>移動</th><th>視野</th><th>特點</th></tr>${units}</table></div>
      <h3>地形</h3>
      <div class="scroll"><table><tr><th>地形</th><th>步數</th><th>守方</th><th>高度</th><th>備註</th></tr>${terr}<tr><td>城寨／村莊／糧倉</td><td>—</td><td>+60% / +15% / +10%</td><td>—</td><td>站上去就奪下；也是補給點</td></tr></table></div>
      <h3>天氣（天時）</h3>
      <p>上方一排是今天和接下來三回合的天氣，每局都不一樣，會影響打法：</p>
      <ul>
        <li><b>晴</b>：平常的日子。</li>
        <li><b>燥</b>：火攻傷害 ×1.5。在園遊會，這就是「大家在怕的日子」——等到了才出手。</li>
        <li><b>風</b>：火會多燒一圈。</li>
        <li><b>雨</b>：弓手變弱、騎兵和輜重走得慢、不能放火。</li>
        <li><b>霧</b>：大家都看不遠，埋伏的加成更大——敵人也可能就躲在旁邊。</li>
      </ul>
      <p>重點：天氣看得到未來三回合，跟你看得到「今天大盤跌了幾 %」一樣。會不會等天時，覆盤的「出手紀律」會告訴你。</p>
      <h3>燈號（出手紀律）</h3>
      <p>點部隊、滑過敵人，預估戰果上面有一盞燈：<b>綠＝燈亮</b>（勝算比 ≥ 1.3，或一擊就能殲滅）、<b>黃＝半亮</b>、<b>紅＝沒亮燈</b>。就像你的攤位燈號：燈亮就買滿、沒亮不動。打完會算你這場「沒亮燈硬上」幾次、「燈亮卻沒出手」幾次。</p>
      <h3>將領：智信仁勇嚴</h3>
      <ul>${Object.entries(BF.TRAITS).map(([k, v]) => `<li><b>${k}</b>：${esc(v)}</li>`).join('')}</ul>
      <h3>敵將：性格與五危</h3>
      <p>每個敵將有一種看得到的<b>性格</b>（猛、穩、詭、疾），和一個藏起來的<b>五危</b>弱點（必死、必生、忿速、廉潔、愛民——孫子·九變篇）。斥候貼近、打草驚蛇看得出性格；反間計、或觀察他的行為才猜得出五危。利用它，就是「將有五危」。</p>
      <h3>每次都不一樣</h3>
      <p>地圖、河流、渡口、天候、敵將性格與弱點、可選的計策、援軍方向、烏巢位置都是隨機的。同一個地圖編號可以重打，檢討自己哪裡做錯。</p>
      <h3>跟投資的關係</h3>
      <p>每場結束的覆盤會挑出「關鍵一課」，連到你的投資系統：糧道＝老闆帶走的錢、地形＝護城河、半濟＝公司渡河的那一刻、以逸待勞＝平常拷問、恐懼時出手……並給你一題，明天看「今天怎麼樣」時拿來問自己。寫下心得，存進心得錄。</p>
      <div class="actions"><button class="btn" data-go="title">返回</button></div>`;
  }

  // ---------- 主迴圈 ----------
  function frame(now) {
    if (screen === 'battle' && st) R.draw(st, ui, now);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  window.addEventListener('resize', () => { R.dirty = true; if (screen === 'title') drawPoster(); });
  document.fonts && document.fonts.ready.then(() => { R.dirty = true; if (screen === 'title') drawPoster(); });

  BF.UI = { get st() { return st; }, get ui() { return ui; }, show, endTurn, cfg };
  show('title');
})();
