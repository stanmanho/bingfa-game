// 運籌帷幄 · 敵將 AI（不碰 DOM）
(function () {
  const G = (typeof window !== 'undefined' ? window : globalThis);
  const BF = G.BF;
  const U = BF.UNITS;
  const dist = BF.dist;

  function costField(st, goals, type) {
    // 從目標往外算移動成本（不看部隊）
    const N = st.tiles.length; const d = new Float32Array(N).fill(1e6);
    const fake = { type, side: 1 };
    const open = [];
    for (const g of goals) { d[g] = 0; open.push(g); }
    while (open.length) {
      let bi = 0; for (let k = 1; k < open.length; k++) if (d[open[k]] < d[open[bi]]) bi = k;
      const cur = open.splice(bi, 1)[0];
      for (const n of st.nb[cur]) {
        const c = BF.moveCost(st, fake, n, cur);
        if (c === Infinity) continue;
        const nd = d[cur] + c;
        if (nd < d[n]) { d[n] = nd; open.push(n); }
      }
    }
    return d;
  }

  function clsOf(type) { return type === 'cav' || type === 'wagon' ? 'cav' : 'inf'; }

  function knownEnemies(st, side) {
    const D = BF.DIFFICULTY[st.diff];
    const out = [];
    const seen = new Set();
    for (const u of st.units) {
      if (u.side === side || u.str <= 0) continue;
      if (BF.canSee(st, side, u)) {
        if (u.decoy && st.diff >= 4 && ((u.id * 7 + st.turn) % 2 === 0)) continue;
        out.push(u); seen.add(u.id);
      }
    }
    // 記憶中的（看不到但記得）
    const ghosts = [];
    for (const id in st.aiMem) {
      const m = st.aiMem[id];
      if (seen.has(+id)) continue;
      if (st.turn - m.turn > D.memory) continue;
      const real = st.units.find(u => u.id === +id);
      if (!real || real.str <= 0) continue;
      ghosts.push(Object.assign({}, real, { i: m.i, ghost: true }));
    }
    return { vis: out, ghosts, all: out.concat(ghosts) };
  }

  function threatMap(st, side, enemies) {
    const N = st.tiles.length; const th = new Float32Array(N);
    const mine = st.units.filter(u => u.side === side && u.str > 0 && !u.decoy);
    for (const p of enemies) {
      if (p.type === 'wagon' || p.str <= 0 || p.routed) continue;
      const pw = U[p.type].atk * (0.35 + 0.65 * p.str / p.max);
      const reach = BF.reachable(st, Object.assign({}, p, { mvUsed: 0, andu: false, jinchan: false }), mine, { mv: BF.unitMv(st, p) });
      const R = p.type === 'archer' ? 2 : 1;
      const hit = new Uint8Array(N);
      for (const h of reach.list) {
        hit[h] = 1;
        if (R >= 1) for (const n of st.nb[h]) hit[n] = 1;
        if (R >= 2) for (const n of st.nb[h]) for (const m of st.nb[n]) hit[m] = 1;
      }
      for (let i = 0; i < N; i++) if (hit[i]) th[i] += pw;
    }
    return th;
  }

  // 玩家補給動脈：每支玩家部隊沿補給樹回溯，數每格被用幾次
  function arteryMap(st, side) {
    const N = st.tiles.length; const a = new Float32Array(N);
    const sup = st.supply[side];
    for (const u of st.units) {
      if (u.side !== side || u.str <= 0 || u.decoy) continue;
      let cur = u.i, guard = 0;
      if (!sup.ok(cur)) continue;
      while (cur >= 0 && sup.from[cur] !== cur && guard++ < 40) { a[cur] += 1; cur = sup.from[cur]; }
    }
    return a;
  }

  function avg(arr) { return arr.reduce((s, x) => s + x, 0) / Math.max(1, arr.length); }

  BF.AI = {};

  BF.AI.plan = function (st, side) {
    const gen = st.enemyGen;
    const P = BF.PERSONA[gen.persona];
    let aggr = P.aggr, risk = P.risk;
    if (gen.weakness === '必死') { aggr *= 1.3; risk *= 0.4; }
    if (gen.weakness === '必生') { aggr *= 0.7; risk *= 1.6; }
    const K = knownEnemies(st, side);
    const mine = st.units.filter(u => u.side === side && u.str > 0 && !u.decoy);
    const myStr = mine.filter(u => u.type !== 'wagon').reduce((s, u) => s + u.str, 0);
    const enStr = st.units.filter(u => u.side !== side && u.str > 0 && !u.decoy && u.type !== 'wagon').reduce((s, u) => s + u.str, 0);
    const ratio = myStr / Math.max(1, enStr);
    let posture = 'attack';
    const sc = st.scenario;
    if (sc === 'siege') posture = 'defend';
    else if (sc === 'pass') posture = 'attack';
    else if (gen.persona === '穩' && st.turn < st.maxTurn - 4 && ratio < 2.2) posture = 'defend';
    else if (gen.persona === '詭' && st.turn < 7 && ratio < 2) posture = 'defend';
    else if (ratio < 0.75 && gen.weakness !== '必死') posture = 'defend';
    // 時間快到、比分落後就硬攻
    if (side === 0) posture = sc === 'pass' ? 'defend' : 'attack';
    if ((sc === 'field' || sc === 'raid') && st.turn >= st.maxTurn - 4) {
      const s1 = st.will[1] + BF.objectivesHeld(st, 1) * 10, s0 = st.will[0] + BF.objectivesHeld(st, 0) * 10;
      if (s1 <= s0) posture = 'attack';
    }
    const ctx = { side, K, aggr, risk, posture, ratio, done: new Set(), fields: {}, roles: {}, goals: {} };
    ctx.threat = threatMap(st, side, K.all.filter(u => !u.decoy || true));
    ctx.artery = arteryMap(st, 1 - side);
    ctx.noEnter = null;
    if (BF.fxOn(st, 1 - side, 'kongcheng')) {
      ctx.noEnter = new Uint8Array(st.tiles.length);
      for (const t of st.tiles) if (dist(st, t.i, st.bases[1 - side]) <= 2) ctx.noEnter[t.i] = 1;
    }
    assignRoles(st, ctx, mine);
    // 測試用：模擬「一路往前推、見敵就打」的玩家
    if (BF.AI.pushSide === side) {
      ctx.aggr = 1.6; ctx.risk = 0.25; ctx.posture = 'attack';
      for (const u of mine) if (u.type !== 'wagon') { ctx.roles[u.id] = 'main'; ctx.goals[u.id] = [st.bases[1 - side]]; }
    }
    useCards(st, ctx, mine);
    return ctx;
  };

  function assignRoles(st, ctx, mine) {
    const gen = st.enemyGen; const P = BF.PERSONA[gen.persona];
    const side = ctx.side, enemy = 1 - side;
    const sc = st.scenario;
    const roles = ctx.roles, goals = ctx.goals;
    // 守烏巢 / 守城
    let raidN = P.raid + (st.diff >= 3 ? 1 : 0);
    const fast = mine.filter(u => u.type === 'scout' || u.type === 'cav').sort((a, b) => (a.type === 'scout' ? -1 : 1));
    // 主攻目標
    let mainGoal = [st.bases[enemy]];
    if (sc === 'field') {
      const objs = st.tiles.filter(t => t.obj && !(t.feat ? t.owner === side : false)).map(t => t.i);
      if (objs.length && st.turn < st.maxTurn - 3) mainGoal = objs;
    }
    if (sc === 'siege') {
      // 援軍打玩家糧倉與後方
      const g = st.tiles.filter(t => t.feat && t.owner === enemy && t.feat !== 'city').map(t => t.i);
      mainGoal = g.length ? g : [st.bases[enemy]];
    }
    // 找已知敵軍重心，打擊目標
    const vis = ctx.K.vis.filter(u => !u.decoy || true);
    if (ctx.posture === 'attack' && vis.length && sc !== 'siege') {
      // 優先打看得到的敵軍，但仍朝主目標推進
      mainGoal = mainGoal.concat(vis.filter(u => u.type !== 'scout').map(u => u.i));
    }
    // 防守錨點
    let anchor = null;
    if (sc === 'siege' && side === 1) anchor = st.bases[side];
    else if (sc === 'pass' && side === 0) anchor = st.bases[side];
    else if (ctx.posture === 'defend' && sc === 'field') {
      // 會戰：守在要地附近（我方這一側）地形最好的地方，逼對方來攻
      const objs = st.tiles.filter(t => t.obj).map(t => t.i);
      const cand = st.tiles.filter(t => BF.passableFor('inf', t) && !BF.isRiver(t) && objs.some(o => dist(st, o, t.i) <= 2) &&
        dist(st, t.i, st.bases[side]) <= dist(st, t.i, st.bases[enemy]) + 1);
      const score = t => BF.terrainDef(st, t.i) + BF.TERRAIN[t.t].elev * 0.25 + (t.obj ? 0.3 : 0) + (gen.persona === '詭' && t.t === 'forest' ? 0.3 : 0);
      cand.sort((a, b) => score(b) - score(a));
      anchor = cand.length ? cand[0].i : st.bases[side];
    }
    else if (ctx.posture === 'defend') {
      // 自營與敵營之間、離自營 3~5 格、地形最好的一格
      const cand = st.tiles.filter(t => {
        const d = dist(st, t.i, st.bases[side]);
        return d >= 2 && d <= 5 && BF.passableFor('inf', t) && !BF.isRiver(t);
      });
      cand.sort((a, b) => (BF.terrainDef(st, b.i) + BF.TERRAIN[b.t].elev * 0.2 - dist(st, b.i, st.bases[enemy]) * 0.05) -
        (BF.terrainDef(st, a.i) + BF.TERRAIN[a.t].elev * 0.2 - dist(st, a.i, st.bases[enemy]) * 0.05));
      anchor = cand.length ? cand[0].i : st.bases[side];
    }
    ctx.anchor = anchor;
    const relief = sc === 'siege' && st.relief && st.relief.arrived;
    for (const u of mine) {
      let role = 'main';
      if (u.type === 'wagon') role = 'wagon';
      else if (sc === 'raid' && st.wuchao != null && st.tiles[st.wuchao].owner === side && dist(st, u.i, st.wuchao) <= 1 && u.type === 'spear') role = 'guard';
      else if (raidN > 0 && fast.includes(u) && !(u.general && u.general.commander)) { role = 'raider'; raidN--; }
      else if (ctx.posture === 'defend') role = 'hold';
      if (sc === 'siege' && side === 1 && !u.reliefFlag) {
        // 開局在城邊的是守軍
        if (u.id <= st.garrisonMaxId) role = role === 'raider' ? 'raider' : 'hold';
        else role = role === 'wagon' ? 'wagon' : 'main';
      }
      roles[u.id] = role;
    }
    // 城中至少留一支
    if ((sc === 'siege' && side === 1) || (sc === 'pass' && side === 0)) {
      const city = st.bases[side];
      const holders = mine.filter(u => roles[u.id] === 'hold' && (u.type === 'inf' || u.type === 'spear'));
      holders.sort((a, b) => dist(st, a.i, city) - dist(st, b.i, city));
      if (holders.length) roles[holders[0].id] = 'keep';
    }
    // 大營被衝進來：最近 3 部回防
    if (st.baseBreach && st.baseBreach.def === side) {
      const near = mine.filter(u => u.type !== 'wagon').sort((a, b) => dist(st, a.i, st.bases[side]) - dist(st, b.i, st.bases[side])).slice(0, 3);
      for (const u of near) { roles[u.id] = 'recall'; goals[u.id] = [st.bases[side]]; }
    }
    // 圍魏救趙：玩家佯攻我營 → 最近 3 部回防
    if (BF.fxOn(st, 1 - side, 'weiwei')) {
      const near = mine.filter(u => u.type !== 'wagon').sort((a, b) => dist(st, a.i, st.bases[side]) - dist(st, b.i, st.bases[side])).slice(0, 3);
      for (const u of near) { if (roles[u.id] !== 'recall') { roles[u.id] = 'recall'; u.recalled = true; } }
      if (side === 1 && near.length) BF.evOnce(st, 'decoy_work');
    }
    // 弱點行為
    const W = gen.weakness;
    if (W === '必生') for (const u of mine) if (u.str < u.max * 0.45 && u.type !== 'wagon' && roles[u.id] !== 'keep') { roles[u.id] = 'flee'; observe(st, '必生'); }
    if (W === '廉潔' && st.angerFeat && st.angerFeat.until >= st.turn && st.tiles[st.angerFeat.i].owner !== side) {
      const near = mine.filter(u => u.type !== 'wagon' && roles[u.id] !== 'keep').sort((a, b) => dist(st, a.i, st.angerFeat.i) - dist(st, b.i, st.angerFeat.i)).slice(0, 3);
      for (const u of near) { roles[u.id] = 'retake'; u.retaking = st.turn; }
      if (near.length) observe(st, '廉潔');
    }
    if (W === '愛民') {
      const threatened = st.tiles.filter(t => t.feat === 'village' && t.owner === side && st.units.some(p => p.side === enemy && p.str > 0 && !p.decoy && dist(st, p.i, t.i) <= 2 && BF.canSee(st, side, p)));
      for (const t of threatened) {
        const near = mine.filter(u => u.type !== 'wagon' && roles[u.id] !== 'keep' && roles[u.id] !== 'save').sort((a, b) => dist(st, a.i, t.i) - dist(st, b.i, t.i)).slice(0, 2);
        for (const u of near) { roles[u.id] = 'save'; goals[u.id] = [t.i]; u.saving = st.turn; }
        if (near.length) observe(st, '愛民');
      }
    }
    if (W === '忿速' && st.anger) {
      for (const id in st.anger) {
        if (st.anger[id] < st.turn) continue;
        const tgt = st.units.find(x => x.id === +id && x.str > 0);
        if (!tgt) continue;
        const near = mine.filter(u => u.type !== 'wagon' && roles[u.id] !== 'keep' && dist(st, u.i, tgt.i) <= 6);
        for (const u of near) { roles[u.id] = 'chase'; goals[u.id] = [tgt.i]; u.chasing = st.turn; }
        if (near.length) observe(st, '忿速');
      }
    }
    // 目標
    const enemyFeats = st.tiles.filter(t => t.feat && t.owner === enemy && t.i !== st.bases[enemy]).map(t => t.i);
    const enemyWagons = st.units.filter(p => p.side === enemy && p.type === 'wagon' && p.str > 0 && ctx.K.all.some(k => k.id === p.id)).map(p => (ctx.K.all.find(k => k.id === p.id)).i);
    for (const u of mine) {
      const role = roles[u.id];
      if (goals[u.id]) continue;
      if (role === 'main') goals[u.id] = mainGoal;
      else if (role === 'hold' || role === 'keep') goals[u.id] = role === 'keep' ? [st.bases[side]] : [anchor != null ? anchor : st.bases[side]];
      else if (role === 'guard') goals[u.id] = [st.wuchao];
      else if (role === 'recall' || role === 'flee') goals[u.id] = [st.bases[side]];
      else if (role === 'raider') {
        let tg = enemyWagons.concat(enemyFeats);
        // 動脈上最熱的幾格
        const hot = [];
        for (let i = 0; i < ctx.artery.length; i++) if (ctx.artery[i] >= 2) hot.push(i);
        tg = tg.concat(hot);
        goals[u.id] = tg.length ? tg : mainGoal;
      } else if (role === 'wagon') {
        const army = mine.filter(x => x.type !== 'wagon' && x.type !== 'scout');
        if (army.length) {
          // 軍隊重心往自家退 2 格
          let best = null, bs = 1e9;
          const cxs = army.map(a => a.i);
          for (const t of st.tiles) {
            if (!BF.passableFor('wagon', t)) continue;
            const s = avg(cxs.map(i => dist(st, i, t.i))) + Math.abs(dist(st, t.i, st.bases[side]) - (avg(cxs.map(i => dist(st, i, st.bases[side]))) - 2)) * 0.7;
            if (s < bs) { bs = s; best = t.i; }
          }
          goals[u.id] = [best];
        } else goals[u.id] = [st.bases[side]];
      } else goals[u.id] = mainGoal;
    }
  }

  function observe(st, weak) {
    st.intel.observed[weak] = (st.intel.observed[weak] || 0) + 1;
    if (st.intel.observed[weak] === 2 && !st.intel.weakness) {
      BF.logMsg(st, `斥候回報：${BF.WEAKNESS[weak].hint}（敵將似有一危，對照《九變篇》五危）`, 'intel');
      st.intel.hint = weak;
    }
  }

  function fieldFor(st, ctx, goals, type) {
    const key = clsOf(type) + ':' + goals.slice().sort((a, b) => a - b).join(',');
    if (!ctx.fields[key]) ctx.fields[key] = costField(st, goals, type);
    return ctx.fields[key];
  }

  // 對單一部隊找最佳行動
  function bestFor(st, ctx, u) {
    const side = ctx.side;
    const role = ctx.roles[u.id] || 'main';
    const goals = ctx.goals[u.id] || [st.bases[1 - side]];
    const field = fieldFor(st, ctx, goals, u.type);
    const known = ctx.K.all;
    const visT = ctx.K.vis;
    const reach = (u.mvUsed > 0 || u.acted) ? { list: [u.i], cost: null } : BF.reachable(st, u, known, { noEnter: ctx.noEnter });
    const sup = st.supply[side];
    const gen = st.enemyGen;
    let riskW = ctx.risk * (u.general && u.general.commander ? 1.6 : 1) * (u.type === 'archer' ? 1.3 : 1);
    if (role === 'chase') riskW *= 0.3;
    if (role === 'raider') riskW *= 0.8;
    if (role === 'flee') riskW *= 2;
    const uVal = BF.unitValue(u) / 8;
    let best = null;
    const goalW = role === 'hold' || role === 'keep' ? 2.0 : role === 'raider' ? 3.2 : role === 'recall' || role === 'retake' || role === 'save' || role === 'chase' ? 4.5 : role === 'flee' ? 3 : 2.6;
    const d0 = field[u.i];
    for (const h of reach.list) {
      if (h !== u.i && BF.unitAt(st, h)) continue;
      const t = st.tiles[h];
      let s = 0;
      // 朝目標推進
      const prog = d0 - field[h];
      s += prog * goalW;
      if (role === 'main' && ctx.front != null && u.type !== 'scout') {
        const ahead = ctx.front - field[h];
        if (ahead > 2.5) s -= (ahead - 2.5) * 4;
      }
      if ((role === 'hold' || role === 'keep' || role === 'guard') && field[h] <= 1.5) s += 6;
      if (role === 'keep' && h === st.bases[side]) s += 30;
      // 地形
      s += BF.terrainDef(st, h) * 10 * Math.min(1.5, riskW) + BF.TERRAIN[t.t].elev * 2;
      if (BF.isRiver(t)) s -= 12;
      if (t.t === 'forest' && gen.persona === '詭' && role !== 'wagon') s += 3;
      // 威脅
      s -= ctx.threat[h] * 0.35 * riskW * (u.type === 'wagon' ? 3 : 1);
      // 補給
      if (!sup.ok(h)) s -= role === 'raider' ? 4 : u.type === 'wagon' ? 40 : 14;
      // 互相支援
      let adjF = 0;
      for (const n of st.nb[h]) { const o = BF.realUnitAt(st, n); if (o && o.side === side && o !== u) adjF++; }
      s += Math.min(3, adjF) * (gen.persona === '穩' ? 3 : 1.6);
      // 奪點
      if (t.feat && t.owner !== side && u.type !== 'wagon') {
        if (h === st.bases[1 - side]) s += 500;
        else s += t.feat === 'granary' ? 35 : 14;
      }
      if (t.obj && st.scenario === 'field') s += (t.feat ? (t.owner !== side ? 10 : 2) : 6);
      // 兵種位置
      let minD = 99;
      for (const e of known) if (!e.decoy || true) minD = Math.min(minD, dist(st, e.i, h));
      if (u.type === 'archer') { if (minD === 1) s -= 14; else if (minD === 2) s += 4; }
      if (u.type === 'wagon') {
        let nf = 99;
        for (const o of st.units) if (o.side === side && o.str > 0 && o.type !== 'wagon' && !o.decoy) nf = Math.min(nf, dist(st, o.i, h));
        if (nf > 2) s -= (nf - 2) * 3;
        if (minD <= 2) s -= 20;
      }
      if (role === 'raider') {
        let art = ctx.artery[h] * 2;
        for (const n of st.nb[h]) art += ctx.artery[n] * 1.5;
        s += Math.min(18, art);
      }
      // 攻擊選項
      let bestAtk = null, bestAtkV = 0;
      if (!u.acted && u.type !== 'wagon') {
        const movedHexes = h === u.i ? u.movedHexes : u.movedHexes + Math.max(1, dist(st, u.i, h));
        for (const e of visT) {
          if (!BF.canAttackFrom(st, u, h, e)) continue;
          // 模擬站在 h
          const oldI = u.i; u.i = h;
          const f = BF.forecast(st, u, e, h, { movedHexes });
          u.i = oldI;
          const eVal = BF.unitValue(e) / 8;
          let v = f.dmgD * eVal - f.dmgA * uVal * Math.max(0.4, riskW * 0.9);
          if (f.dmgD >= e.str) v += 30 + BF.unitValue(e) * 2;
          else if (e.morale - f.dmgD * 0.9 < 20) v += 10;
          if (f.ratio < 0.6 && gen.weakness !== '必死') v -= 15;
          if (f.cornered) v -= 8;
          if (e.type === 'wagon') v += 12;
          if (st.anger && st.anger[e.id] >= st.turn) v += 25;
          v *= ctx.aggr;
          if (v > bestAtkV) { bestAtkV = v; bestAtk = e; }
        }
      }
      const total = s + bestAtkV;
      if (!best || total > best.score) best = { score: total, dest: h, target: bestAtk, atkV: bestAtkV, reach };
    }
    return best;
  }

  BF.AI.next = function (st, ctx) {
    const side = ctx.side;
    const mine = st.units.filter(u => u.side === side && u.str > 0 && !u.decoy && !ctx.done.has(u.id) && !u.acted);
    if (!mine.length) return null;
    // 威脅圖每一步重算（敵我位置變了）
    ctx.K = knownEnemies(st, side);
    ctx.threat = threatMap(st, side, ctx.K.all);
    // 主力的平均前沿（離目標的距離）
    const mains = st.units.filter(u => u.side === side && u.str > 0 && !u.decoy && (ctx.roles[u.id] || 'main') === 'main' && u.type !== 'scout' && u.type !== 'wagon');
    if (mains.length >= 3) {
      const ds = mains.map(u => fieldFor(st, ctx, ctx.goals[u.id] || [st.bases[1 - side]], u.type)[u.i]).sort((a, b) => a - b);
      ctx.front = ds[Math.floor(ds.length / 2)];
    } else ctx.front = null;
    let pickU = null, pickB = null, pickKey = -1e9;
    for (const u of mine) {
      const b = bestFor(st, ctx, u);
      if (!b) continue;
      // 有攻擊機會的先動；其次離前線近的
      const key = (b.atkV > 0 ? 1000 + b.atkV : 0) - (b.atkV > 0 ? 0 : (u.type === 'wagon' ? 500 : 0)) + (u.type === 'archer' && b.atkV > 0 ? 50 : 0);
      if (key > pickKey) { pickKey = key; pickU = u; pickB = b; }
    }
    if (!pickU) return null;
    const path = pickB.dest !== pickU.i && pickB.reach.prev ? BF.pathTo(pickB.reach, pickB.dest) : [pickU.i];
    return { u: pickU, path, target: pickB.target };
  };

  BF.AI.exec = function (st, ctx, act) {
    const u = act.u;
    ctx.done.add(u.id);
    let moved = null;
    if (act.path.length > 1) moved = BF.moveUnit(st, u, act.path);
    if (st.result) return moved;
    if (act.target && act.target.str > 0 && u.str > 0 && !u.acted && BF.canAttackFrom(st, u, u.i, act.target) && BF.canSee(st, side_(u), act.target)) {
      BF.attack(st, u, act.target);
    } else if (moved && moved.interrupted && u.str > 0 && !u.acted) {
      // 被伏兵攔下：看要不要就地打
      const adj = st.units.filter(e => e.side !== u.side && e.str > 0 && BF.canSee(st, u.side, e) && BF.canAttackFrom(st, u, u.i, e));
      if (adj.length) {
        adj.sort((a, b) => BF.forecast(st, u, b, u.i).ratio - BF.forecast(st, u, a, u.i).ratio);
        const f = BF.forecast(st, u, adj[0], u.i);
        if (f.ratio > 0.9) BF.attack(st, u, adj[0]);
      }
    }
    return moved;
  };
  function side_(u) { return u.side; }

  // AI 用計
  function useCards(st, ctx, mine) {
    const side = ctx.side; const cards = st.cards[side];
    const vis = ctx.K.vis.filter(u => !u.decoy);
    cards.forEach((c, k) => {
      if (c.used) return;
      const id = c.id;
      if (id === 'gufu') {
        const m = avg(mine.map(u => u.morale));
        if (m < 55 || (vis.length >= 3 && st.turn >= 4 && ctx.posture === 'attack')) BF.useCard(st, side, k, null);
      } else if (id === 'huogong') {
        const w = BF.weatherNow(st);
        if (w !== '燥' && w !== '風') return;
        let best = null, bv = 0;
        for (const t of BF.cardTargets(st, side, id)) {
          let v = 0;
          const tgt = BF.realUnitAt(st, t);
          if (tgt && tgt.side !== side && BF.canSee(st, side, tgt)) v += 25;
          if (st.tiles[t].feat === 'granary' && st.tiles[t].owner === 1 - side) v += 30;
          for (const n of st.nb[t]) if (st.tiles[n].t === 'forest') { const o = BF.realUnitAt(st, n); if (o) v += o.side !== side ? 15 : -20; }
          if (tgt && tgt.side === side) v -= 50;
          if (v > bv) { bv = v; best = t; }
        }
        if (best != null && bv >= 25) BF.useCard(st, side, k, best);
      } else if (id === 'dacao') {
        const total = st.units.filter(u => u.side !== side && u.str > 0 && !u.decoy).length;
        if (st.turn >= 3 && vis.length < total * 0.5) {
          const front = mine.filter(u => u.type !== 'wagon').sort((a, b) => dist(st, a.i, st.bases[1 - side]) - dist(st, b.i, st.bases[1 - side]))[0];
          if (front) BF.useCard(st, side, k, front.i);
        }
      } else if (id === 'qinwang') {
        const g = vis.find(u => u.general && mine.filter(m => dist(st, m.i, u.i) <= 3).length >= 2);
        if (g) BF.useCard(st, side, k, null);
      } else if (id === 'chenhuo') {
        const weak = vis.filter(u => (u.noSup > 0 || u.morale < 50) && mine.some(m => dist(st, m.i, u.i) <= 4));
        if (weak.length >= 2) BF.useCard(st, side, k, null);
      } else if (id === 'yiyi') {
        if (ctx.posture === 'defend' && vis.some(v => mine.some(m => dist(st, m.i, v.i) <= 3)) && !vis.some(v => mine.some(m => dist(st, m.i, v.i) <= 1))) BF.useCard(st, side, k, null);
      } else if (id === 'fudi') {
        const tg = BF.cardTargets(st, side, id);
        if (tg.length && st.turn >= 3) {
          // 優先輜重，其次糧倉
          const w = tg.find(i => { const o = BF.realUnitAt(st, i); return o && o.type === 'wagon'; });
          BF.useCard(st, side, k, w != null ? w : tg[0]);
        }
      } else if (id === 'pofu') {
        if (st.will[side] < st.will[1 - side] - 15 && st.turn >= 5) BF.useCard(st, side, k, null);
      }
    });
  }

  BF.AI.threatMap = threatMap;

  // 一口氣跑完 AI 回合（Node 測試與「略過動畫」用）
  BF.AI.runTurn = function (st, side) {
    const ctx = BF.AI.plan(st, side);
    let guard = 0;
    while (!st.result && guard++ < 60) {
      const a = BF.AI.next(st, ctx);
      if (!a) break;
      BF.AI.exec(st, ctx, a);
    }
    return ctx;
  };
})();
