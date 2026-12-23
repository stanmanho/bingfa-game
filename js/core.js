// 運籌帷幄 · 核心規則（不碰 DOM，Node 也能跑）
(function () {
  const G = (typeof window !== 'undefined' ? window : globalThis);
  const BF = G.BF = G.BF || {};
  const T = BF.TERRAIN, U = BF.UNITS, F = BF.FEATURE;

  // ---------- 亂數 ----------
  function mulberry32(a) {
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      let t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  BF.mulberry32 = mulberry32;
  function pick(rng, arr) { return arr[Math.floor(rng() * arr.length)]; }
  function shuffle(rng, arr) { for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; } return arr; }
  BF.pick = pick; BF.shuffle = shuffle;

  // ---------- 六角格（尖頂、奇數列右移） ----------
  function cube(c, r) { const x = c - (r - (r & 1)) / 2; const z = r; return [x, -x - z, z]; }
  const NB_EVEN = [[1, 0], [0, -1], [-1, -1], [-1, 0], [-1, 1], [0, 1]];
  const NB_ODD = [[1, 0], [1, -1], [0, -1], [-1, 0], [0, 1], [1, 1]];

  function buildGrid(st) {
    const { W, H } = st;
    st.cx = new Int16Array(W * H); st.cy = new Int16Array(W * H); st.cz = new Int16Array(W * H);
    st.nb = [];
    for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) {
      const i = r * W + c; const [x, y, z] = cube(c, r);
      st.cx[i] = x; st.cy[i] = y; st.cz[i] = z;
      const list = [];
      for (const [dc, dr] of (r & 1 ? NB_ODD : NB_EVEN)) {
        const nc = c + dc, nr = r + dr;
        if (nc >= 0 && nc < W && nr >= 0 && nr < H) list.push(nr * W + nc);
      }
      st.nb.push(list);
    }
  }
  function dist(st, a, b) {
    return Math.max(Math.abs(st.cx[a] - st.cx[b]), Math.abs(st.cy[a] - st.cy[b]), Math.abs(st.cz[a] - st.cz[b]));
  }
  BF.dist = dist;
  function idx(st, c, r) { return r * st.W + c; }
  function col(st, i) { return i % st.W; }
  function row(st, i) { return Math.floor(i / st.W); }
  BF.col = col; BF.row = row; BF.idx = idx;

  // ---------- 雜訊 ----------
  function makeNoise(rng, gw, gh) {
    const g = []; for (let i = 0; i < (gw + 2) * (gh + 2); i++) g.push(rng());
    const at = (x, y) => g[y * (gw + 2) + x];
    const sm = t => t * t * (3 - 2 * t);
    return function (x, y) {
      const x0 = Math.floor(x), y0 = Math.floor(y); const fx = sm(x - x0), fy = sm(y - y0);
      const a = at(x0, y0), b = at(x0 + 1, y0), c = at(x0, y0 + 1), d = at(x0 + 1, y0 + 1);
      return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
    };
  }

  // ---------- 地圖生成 ----------
  function terrainOf(st, i) { return st.tiles[i].t; }
  function isRiver(t) { return t.t === 'river' && !t.bridge; }
  BF.isRiver = isRiver;

  function genMap(st) {
    const { W, H, rng } = st;
    const n1 = makeNoise(rng, 8, 8), n2 = makeNoise(rng, 8, 8), n3 = makeNoise(rng, 16, 16);
    const tiles = [];
    const es = [], ms = [];
    for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) {
      const e = n1(c * 0.32 + 0.5, r * 0.36 + 0.5) * 0.7 + n3(c * 0.7 + 0.3, r * 0.7 + 0.3) * 0.3;
      const m = n2(c * 0.34 + 0.5, r * 0.38 + 0.5) * 0.75 + n3(c * 0.9 + 3.1, r * 0.9 + 1.7) * 0.25;
      tiles.push({ i: r * W + c, c, r, t: 'plain', road: false, bridge: false, feat: null, owner: -1, obj: false, e, m, seen: false, featHidden: false });
      es.push(e); ms.push(m);
    }
    st.tiles = tiles;
    const q = (arr, p) => { const s = [...arr].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
    const eM = q(es, 0.92), eH = q(es, 0.78), mF = q(ms, 0.74), eLow = q(es, 0.3), mS = q(ms, 0.9);
    for (const t of tiles) {
      if (t.e >= eM) t.t = 'mountain';
      else if (t.e >= eH) t.t = 'hill';
      else if (t.m >= mS && t.e <= eLow) t.t = 'swamp';
      else if (t.m >= mF) t.t = 'forest';
    }
    // 河
    const riverRoll = rng();
    const riverP = st.scenario === 'pass' ? 0.45 : 0.85;
    st.riverDir = null;
    if (riverRoll < riverP) {
      if (rng() < 0.72) {
        st.riverDir = 'v';
        let c = Math.round(W * (0.42 + rng() * 0.16));
        for (let r = 0; r < H; r++) {
          tiles[idx(st, c, r)].t = 'river';
          const drift = rng();
          if (drift < 0.3 && c > W * 0.32) c--; else if (drift > 0.7 && c < W * 0.68) c++;
        }
      } else {
        st.riverDir = 'h';
        let r = Math.round(H * (0.3 + rng() * 0.4));
        const c0 = Math.floor(W * 0.2), c1 = Math.ceil(W * 0.8);
        for (let c = c0; c <= c1; c++) {
          tiles[idx(st, c, r)].t = 'river';
          const drift = rng();
          if (drift < 0.25 && r > 2) { r--; tiles[idx(st, c, r)].t = 'river'; }
          else if (drift > 0.75 && r < H - 3) { r++; tiles[idx(st, c, r)].t = 'river'; }
        }
      }
    }
  }

  function clearAround(st, i, rad) {
    for (const t of st.tiles) if (dist(st, t.i, i) <= rad && (t.t === 'mountain' || t.t === 'swamp' || t.t === 'river')) t.t = 'plain';
  }

  function roadCost(t) {
    if (t.road) return 0.4;
    return { plain: 1, forest: 2, hill: 2.2, mountain: 7, swamp: 5, river: 4, burnt: 1 }[t.t];
  }
  function buildRoad(st, a, b) {
    const N = st.tiles.length; const d = new Float64Array(N).fill(Infinity); const prev = new Int32Array(N).fill(-1);
    d[a] = 0; const open = [a];
    while (open.length) {
      let bi = 0; for (let k = 1; k < open.length; k++) if (d[open[k]] < d[open[bi]]) bi = k;
      const cur = open.splice(bi, 1)[0]; if (cur === b) break;
      for (const n of st.nb[cur]) {
        const nd = d[cur] + roadCost(st.tiles[n]) + st.rng() * 0.15;
        if (nd < d[n]) { if (d[n] === Infinity) open.push(n); d[n] = nd; prev[n] = cur; }
      }
    }
    let cur = b; const path = [];
    while (cur !== -1) { path.push(cur); cur = prev[cur]; }
    for (const i of path) {
      const t = st.tiles[i]; t.road = true;
      if (t.t === 'river') t.bridge = true;
      if (t.t === 'mountain') t.t = 'hill';
      if (t.t === 'swamp') t.t = 'plain';
    }
    return path.reverse();
  }

  function placeFeature(st, i, feat, owner) {
    const t = st.tiles[i]; t.feat = feat; t.owner = owner;
    if (t.t === 'river' || t.t === 'swamp' || t.t === 'mountain') t.t = 'plain';
  }

  function findSpot(st, filter, tries = 400) {
    for (let k = 0; k < tries; k++) {
      const i = Math.floor(st.rng() * st.tiles.length);
      if (filter(st.tiles[i])) return i;
    }
    return -1;
  }

  // ---------- 戰役建立 ----------
  function newGeneral(rng, used) {
    let name; do { name = pick(rng, BF.SURNAMES) + pick(rng, BF.GIVEN); } while (used.has(name));
    used.add(name); return name;
  }

  function makeUnit(st, side, type, i, extra) {
    const u = Object.assign({
      id: st.nextId++, side, type, i,
      str: U[type].max, max: U[type].max, morale: 85,
      general: null, mvUsed: 0, movedHexes: 0, acted: false, fatigued: false, rested: true,
      routed: false, noSup: 0, hidden: 0, still: 0, decoy: false, decoyTurns: 0, confused: false,
      andu: false, yiyiDef: 0, yiyiAtk: 0, foughtRound: -1, history: [],
    }, extra || {});
    st.units.push(u); return u;
  }
  BF.makeUnit = makeUnit;

  function deploySpots(st, side, zoneFn) {
    return st.tiles.filter(t => zoneFn(t) && passableFor('inf', t) && !unitAt(st, t.i)).map(t => t.i);
  }

  // 依兵種排位置：前排步槍、弓在後、騎在兩翼、輜重靠營
  function placeArmy(st, side, types, zoneFn, frontDir, anchor) {
    const sup = BF.computeSupply(st, side);
    let spots = deploySpots(st, side, t => zoneFn(t) && sup.ok(t.i));
    const placed = [];
    const front = i => frontDir * (col(st, i) - col(st, anchor));
    const lateral = i => Math.abs(row(st, i) - row(st, anchor));
    for (const type of types) {
      spots = spots.filter(i => !unitAt(st, i));
      if (!spots.length) break;
      let score;
      if (type === 'inf' || type === 'spear') score = i => front(i) * 2 - lateral(i) * 0.8 + st.rng() * 1.5;
      else if (type === 'archer') score = i => front(i) * 1.0 - lateral(i) * 0.8 + (st.tiles[i].t === 'hill' ? 2 : 0) + st.rng() * 1.5;
      else if (type === 'cav' || type === 'scout') score = i => front(i) * 1.2 + Math.min(lateral(i), 4) * 0.8 + st.rng() * 2;
      else if (type === 'wagon') score = i => -front(i) * 1.5 - lateral(i) * 0.5 - dist(st, i, anchor) * 0.5 + st.rng();
      else score = i => st.rng();
      if (type === 'cav' || type === 'wagon') spots = spots.filter(i => passableFor(type, st.tiles[i])).concat([]);
      const cand = spots.filter(i => passableFor(type, st.tiles[i]));
      if (!cand.length) continue;
      cand.sort((a, b) => score(b) - score(a));
      placed.push(makeUnit(st, side, type, cand[0]));
    }
    return placed;
  }

  function assignGenerals(st, side, units, count, rng, used) {
    const traits = shuffle(rng, Object.keys(BF.TRAITS));
    const order = units.filter(u => u.type === 'inf').concat(units.filter(u => u.type === 'spear'), units.filter(u => u.type === 'cav'), units.filter(u => u.type === 'archer'));
    const out = [];
    for (let k = 0; k < count && k < order.length; k++) {
      const u = order[k];
      u.general = { name: newGeneral(rng, used), trait: traits[k], commander: k === 0 };
      if (u.general.trait === '勇') u.morale = 95;
      out.push(u.general);
    }
    return out;
  }

  function genWeather(st) {
    const rng = st.rng; const w = ['晴'];
    const trans = {
      晴: [['晴', 0.5], ['燥', 0.17], ['風', 0.13], ['霧', 0.1], ['雨', 0.1]],
      燥: [['燥', 0.45], ['晴', 0.3], ['風', 0.2], ['雨', 0.05]],
      風: [['晴', 0.35], ['風', 0.3], ['燥', 0.15], ['雨', 0.2]],
      霧: [['霧', 0.4], ['晴', 0.4], ['雨', 0.2]],
      雨: [['雨', 0.45], ['晴', 0.3], ['霧', 0.25]],
    };
    let cur = pick(rng, ['晴', '晴', '燥', '霧', '風']);
    for (let t = 1; t <= st.maxTurn + 1; t++) {
      w.push(cur);
      const opts = trans[cur]; let x = rng(), acc = 0;
      for (const [k, p] of opts) { acc += p; if (x <= acc) { cur = k; break; } }
    }
    st.weatherSeq = w;
  }

  // opts: { seed, scenario, diff, pkg, cards:[ids] }
  function pickMissions(st) {
    const mr = mulberry32((st.seed ^ 0x2545f491) >>> 0);
    const hasCav = st.units.some(u => u.side === 0 && u.type === 'cav');
    const ok = m => !m.need || (m.need === 'river' ? !!st.riverDir : m.need === 'cav' ? hasCav : st.scenario === m.need);
    const dos = shuffle(mr, Object.keys(BF.MISSIONS).filter(k => ok(BF.MISSIONS[k])));
    const avs = shuffle(mr, Object.keys(BF.AVOIDS).filter(k => ok(BF.AVOIDS[k]) && (BF.AVOIDS[k].minDiff || 0) <= st.diff));
    st.missions = [dos[0], dos[1]].map(id => ({ id, kind: 'do', done: false, turn: 0 }))
      .concat([{ id: avs[0], kind: 'avoid', done: true, failed: false, turn: 0 }]);
  }
  BF.missionsDone = st => (st.missions || []).filter(m => m.done && !m.failed).length;

  BF.newBattle = function (opts) {
    const seed = opts.seed >>> 0;
    const rng = mulberry32(seed);
    const scenario = opts.scenario;
    const diff = opts.diff;
    const D = BF.DIFFICULTY[diff];
    const st = {
      seed, rng, W: 16, H: 12, scenario, diff, turn: 0, maxTurn: scenario === 'pass' ? 15 : 16, side: 0,
      phase: 'deploy', units: [], nextId: 1, will: [100, 100], log: [], events: [], evOnce: {}, evTurn: {},
      fx: [{}, {}], fudi: [], result: null, stats: newStats(), relief: null,
      enemyGen: null, intel: { persona: false, weakness: false, name: false, observed: {} },
      aiMem: {}, firstContact: false, lastAttackers: {}, deadThisTurn: [], pkg: opts.pkg,
    };
    buildGrid(st);
    // 敵將性格與弱點用獨立亂數：換軍備不會換掉敵將
    const prng = mulberry32((seed ^ 0x5bd1e995) >>> 0);
    st._persona = pick(prng, Object.keys(BF.PERSONA));
    st._weak = pick(prng, Object.keys(BF.WEAKNESS));
    st._rumor = prng();
    // 地圖：最多試 6 次直到合理
    for (let attempt = 0; attempt < 6; attempt++) {
      st.units = []; st.nextId = 1;
      genMap(st);
      if (setupScenario(st, opts)) break;
    }
    genWeather(st);
    pickMissions(st);
    // 敵將
    const used = new Set(st.units.filter(u => u.general).map(u => u.general.name));
    const commander = st.units.find(u => u.side === 1 && u.general && u.general.commander);
    const persona = st._persona;
    const weakness = st._weak;
    st.enemyGen = { name: commander ? commander.general.name : newGeneral(rng, used), persona, weakness };
    if (st.units.some(u => u.side === 0 && u.general && u.general.trait === '智')) st.intel.persona = true;
    // 計策
    st.cards = [opts.cards.map(id => ({ id, used: false })), []];
    const aiPool = shuffle(rng, ['huogong', 'gufu', 'dacao', 'qinwang', 'chenhuo', 'yiyi', 'fudi', 'pofu']);
    st.cards[1] = aiPool.slice(0, D.aiCards).map(id => ({ id, used: false }));
    BF.refresh(st);
    return st;
  };

  function newStats() {
    return { attacks: 0, dealt: 0, taken: 0, killed: 0, lost: 0, badOdds: 0, goodOdds: 0, noAttackStreak: 0, maxNoAttack: 0,
      supplyLost: 0, enemyStarved: 0, enemyCut: 0, cardsUsed: [], idleTurn: false, enemyAttacks: 0, battleKills: 0, starveKills: 0 };
  }

  BF.ENEMY_PKG = {
    猛: ['inf', 'inf', 'inf', 'spear', 'archer', 'archer', 'cav', 'cav', 'scout', 'wagon'],
    穩: ['inf', 'inf', 'spear', 'spear', 'archer', 'archer', 'archer', 'cav', 'scout', 'wagon'],
    詭: ['inf', 'inf', 'spear', 'archer', 'archer', 'cav', 'cav', 'scout', 'scout', 'wagon'],
    疾: ['inf', 'spear', 'archer', 'archer', 'cav', 'cav', 'cav', 'scout', 'scout', 'wagon'],
  };

  function setupScenario(st, opts) {
    const { W, H, rng } = st;
    const D = BF.DIFFICULTY[st.diff];
    const sc = st.scenario;
    const used = new Set();
    // 先決定敵將性格，影響兵種
    const personaPre = st._persona;
    const pkg = (BF.PACKAGES.find(p => p.id === opts.pkg) || BF.PACKAGES[0]).units.slice();
    const enemyTypes = BF.ENEMY_PKG[personaPre].slice();
    const extras = ['inf', 'archer', 'cav', 'spear', 'inf', 'archer'];
    for (let k = 0; k < D.extra; k++) enemyTypes.splice(3, 0, extras[k]);
    const playerTypes = ['inf'].concat(pkg); // 第一支步兵是主帥本隊
    st.objectives = [];

    if (sc === 'pass') {
      // 關隘：一道山脊，中間一個關口
      const fx = Math.round(W * 0.36), pr = 3 + Math.floor(rng() * (H - 6));
      for (const t of st.tiles) {
        const dc = Math.abs(t.c - fx);
        if (dc <= 1 && Math.abs(t.r - pr) > 1) t.t = rng() < 0.82 ? 'mountain' : 'hill';
        if (t.t === 'river' && dc <= 1) t.t = 'mountain';
      }
      // 一條難走的小徑（途有所不由）
      const sr = pr + (rng() < 0.5 ? -4 : 4);
      if (sr >= 0 && sr < H) for (let c = fx - 1; c <= fx + 1; c++) st.tiles[idx(st, c, sr)].t = 'forest';
      const fort = idx(st, fx, pr);
      placeFeature(st, fort, 'city', 0); clearAround(st, fort, 1);
      for (const n of st.nb[fort]) if (st.tiles[n].t === 'mountain') st.tiles[n].t = 'hill';
      const ebase = idx(st, W - 1, 2 + Math.floor(rng() * (H - 4)));
      placeFeature(st, ebase, 'city', 1); clearAround(st, ebase, 1);
      const path = buildRoad(st, idx(st, 0, pr), ebase);
      st.tiles[fort].road = true;
      st.bases = [fort, ebase];
      st.baseSupply = [7, 3];
      // 後方糧倉
      const rear = findSpot(st, t => t.c <= 1 && t.t !== 'mountain' && t.t !== 'river');
      if (rear >= 0) placeFeature(st, rear, 'granary', 0);
      // 敵方兩座前進糧倉沿路
      const along = path.filter(i => col(st, i) >= W * 0.55 && col(st, i) <= W - 3);
      if (along.length) {
        const g1 = along[Math.floor(along.length * 0.25)], g2 = along[Math.floor(along.length * 0.8)];
        placeFeature(st, g1, 'granary', 1); if (g2 !== g1) placeFeature(st, g2, 'granary', 1);
      }
      addVillages(st, 4, i => col(st, i) > fx + 1);
      const pUnits = placeArmy(st, 0, playerTypes, t => dist(st, t.i, fort) <= 3 && t.c <= fx + 2, 1, fort);
      assignGenerals(st, 0, pUnits, st.diff === 1 ? 3 : 2, rng, used);
      const eTypes = enemyTypes.concat(['inf', 'wagon']);
      const eAnchor = idx(st, W - 3, row(st, ebase));
      const eUnits = placeArmy(st, 1, eTypes, t => t.c >= W - 5 && t.t !== 'river', -1, eAnchor);
      assignGenerals(st, 1, eUnits, 1 + Math.min(2, st.diff), rng, used);
      st.deployZone = t => dist(st, t.i, fort) <= 3 && t.c <= fx + 2;
      return pUnits.length >= 8 && eUnits.length >= 9;
    }

    // 共用：雙方大營
    const pr = 2 + Math.floor(rng() * (H - 4));
    const pbase = idx(st, 0, pr);
    placeFeature(st, pbase, 'city', 0); clearAround(st, pbase, 1);
    if (sc === 'siege') {
      const ec = Math.round(W * 0.72), er = 3 + Math.floor(rng() * (H - 6));
      const city = idx(st, ec, er);
      placeFeature(st, city, 'city', 1); clearAround(st, city, 1);
      const path = buildRoad(st, pbase, city);
      buildRoad(st, city, idx(st, W - 1, Math.floor(rng() * H)));
      st.bases = [pbase, city];
      st.baseSupply = [6, 7];
      const mid = path.filter(i => col(st, i) >= 4 && col(st, i) <= 6);
      if (mid.length) placeFeature(st, mid[Math.floor(mid.length / 2)], 'granary', 0);
      addVillages(st, 5, i => true);
      const pUnits = placeArmy(st, 0, playerTypes.concat(['inf']), t => t.c <= 3, 1, idx(st, 2, pr));
      assignGenerals(st, 0, pUnits, st.diff === 1 ? 3 : 2, rng, used);
      // 守城軍：少一點，援軍第 5 回合到
      const garrison = enemyTypes.filter(t => t !== 'wagon').slice(0, 6);
      const relief = enemyTypes.filter((t, k) => k >= 6 || t === 'wagon').slice(0, 5);
      const eUnits = placeArmy(st, 1, garrison, t => dist(st, t.i, city) <= 2, -1, city);
      assignGenerals(st, 1, eUnits, 1 + Math.min(2, st.diff), rng, used);
      st.garrisonMaxId = Math.max(...eUnits.map(u => u.id));
      const reliefEdge = rng() < 0.5 ? 'top' : (rng() < 0.5 ? 'bottom' : 'right');
      st.relief = { turn: 5 + Math.floor(rng() * 2), types: relief, edge: reliefEdge, arrived: false };
      st.deployZone = t => t.c <= 3;
      return pUnits.length >= 9 && eUnits.length >= 5;
    }

    // field / raid
    const er = 2 + Math.floor(rng() * (H - 4));
    const ebase = idx(st, W - 1, er);
    placeFeature(st, ebase, 'city', 1); clearAround(st, ebase, 1);
    const path = buildRoad(st, pbase, ebase);
    st.bases = [pbase, ebase];
    st.baseSupply = sc === 'raid' ? [7, 3] : [7, 7];
    // 額外渡口
    const riverTiles = st.tiles.filter(t => t.t === 'river' && !t.bridge && t.c > 1 && t.c < W - 2);
    shuffle(rng, riverTiles);
    for (let k = 0; k < Math.min(2, riverTiles.length); k++) {
      const t = riverTiles[k];
      if (!st.nb[t.i].some(n => st.tiles[n].bridge)) t.bridge = true;
    }
    // 糧倉：我方一座
    const pg = path.filter(i => col(st, i) >= 3 && col(st, i) <= 5);
    if (pg.length) placeFeature(st, pg[Math.floor(pg.length / 2)], 'granary', 0);
    if (sc === 'field') {
      const eg = path.filter(i => col(st, i) >= W - 6 && col(st, i) <= W - 4);
      if (eg.length) placeFeature(st, eg[Math.floor(eg.length / 2)], 'granary', 1);
      addVillages(st, 6, i => true);
      // 中央要地
      const mids = st.tiles.filter(t => t.feat === 'village' && t.c >= W * 0.3 && t.c <= W * 0.7);
      shuffle(rng, mids).slice(0, 3).forEach(t => { t.obj = true; t.owner = -1; });
      if (st.tiles.filter(t => t.obj).length < 2) {
        const hills = shuffle(rng, st.tiles.filter(t => (t.t === 'hill' || t.t === 'plain') && !t.feat && t.c >= W * 0.35 && t.c <= W * 0.65));
        hills.slice(0, 2).forEach(t => { t.obj = true; });
      }
    } else {
      // 劫糧：一座藏起來的大糧倉（烏巢）
      const gi = findSpot(st, t => t.c >= W * 0.58 && t.c <= W - 3 && !t.road && !t.feat && (t.t === 'forest' || t.t === 'hill' || t.t === 'plain')
        && st.nb[t.i].every(n => !st.tiles[n].road) && Math.abs(t.r - er) >= 2);
      const g = gi >= 0 ? gi : findSpot(st, t => t.c >= W * 0.6 && !t.feat && t.t !== 'river');
      placeFeature(st, g, 'granary', 1);
      st.tiles[g].big = true; st.tiles[g].featHidden = true;
      if (st.tiles[g].t === 'plain' && rng() < 0.6) st.tiles[g].t = 'forest';
      st.wuchao = g;
      addVillages(st, 5, i => col(st, i) < W * 0.6);
    }
    const pUnits = placeArmy(st, 0, playerTypes, t => t.c <= 3, 1, idx(st, 2, pr));
    assignGenerals(st, 0, pUnits, st.diff === 1 ? 3 : 2, rng, used);
    let eTypes = enemyTypes.slice();
    if (sc === 'raid') eTypes = eTypes.concat(['archer', 'wagon']);
    const eUnits = placeArmy(st, 1, eTypes, t => t.c >= W - 4 && t.t !== 'river', -1, idx(st, W - 3, er));
    assignGenerals(st, 1, eUnits, 1 + Math.min(2, st.diff), rng, used);
    if (sc === 'raid' && st.wuchao != null) {
      // 一支守糧部隊
      const near = st.nb[st.wuchao].find(n => passableFor('inf', st.tiles[n]) && !unitAt(st, n));
      if (near != null) makeUnit(st, 1, 'spear', near);
    }
    st.deployZone = t => t.c <= 3;
    return pUnits.length >= 9 && eUnits.length >= 9;
  }

  function addVillages(st, n, filt) {
    const { W, rng } = st;
    let placed = 0, guard = 0;
    while (placed < n && guard++ < 600) {
      const i = Math.floor(rng() * st.tiles.length); const t = st.tiles[i];
      if (t.feat || t.t === 'mountain' || t.t === 'river' || t.t === 'swamp' || !filt(i)) continue;
      if (st.tiles.some(o => o.feat && dist(st, o.i, i) <= 2)) continue;
      if (t.c <= 0 || t.c >= W - 1) continue;
      const owner = t.c < W * 0.34 ? 0 : t.c > W * 0.66 ? 1 : -1;
      placeFeature(st, i, 'village', owner); placed++;
    }
  }

  // ---------- 查詢 ----------
  function unitAt(st, i) { for (const u of st.units) if (u.i === i && u.str > 0) return u; return null; }
  BF.unitAt = unitAt;
  function realUnitAt(st, i) { for (const u of st.units) if (u.i === i && u.str > 0 && !u.decoy) return u; return null; }
  BF.realUnitAt = realUnitAt;
  BF.alive = (st, side) => st.units.filter(u => u.str > 0 && (side == null || u.side === side));
  function combatUnits(st, side) { return st.units.filter(u => u.str > 0 && u.side === side && !u.decoy && u.type !== 'wagon'); }
  BF.combatUnits = combatUnits;

  function passableFor(type, t) {
    if (t.t === 'mountain' && (type === 'cav' || type === 'wagon')) return false;
    return true;
  }
  BF.passableFor = passableFor;

  function moveCost(st, u, from, to) {
    const t = st.tiles[to]; const f = st.tiles[from];
    if (!passableFor(u.type, t)) return Infinity;
    if (t.road && f.road) return 0.5;
    if (t.t === 'river') return t.bridge ? 1 : 3;
    let c = T[t.t].cost;
    if (u.type === 'cav' || u.type === 'wagon') { if (t.t === 'forest') c = 3; if (t.t === 'swamp') c = 4; if (t.t === 'hill') c = 2; }
    return c;
  }
  BF.moveCost = moveCost;

  function unitMv(st, u) {
    let mv = U[u.type].mv;
    const w = weatherNow(st);
    if (w === '雨' && (u.type === 'cav' || u.type === 'wagon')) mv -= 1;
    if (u.general && u.general.trait === '疾') mv += 1;
    if (u.andu) mv += 3;
    if (u.jinchan) mv += 2;
    if (u.routed) mv = Math.max(2, mv - 1);
    return mv;
  }
  BF.unitMv = unitMv;
  function weatherNow(st) { return st.weatherSeq ? st.weatherSeq[Math.max(1, Math.min(st.turn, st.maxTurn + 1))] : '晴'; }
  BF.weatherNow = weatherNow;

  // ZOC：side 方的敵人（對 side 而言）所控制的格
  function zocMap(st, side, enemies) {
    const z = new Uint8Array(st.tiles.length);
    for (const e of enemies) {
      if (e.side === side || e.str <= 0 || e.routed || !U[e.type].zoc) continue;
      for (const n of st.nb[e.i]) z[n] = 1;
    }
    return z;
  }
  BF.zocMap = zocMap;

  // 可移動範圍。knownEnemies：移動方認知到的敵軍（含疑兵）
  BF.reachable = function (st, u, knownEnemies, opts) {
    opts = opts || {};
    const N = st.tiles.length;
    const cost = new Float32Array(N).fill(Infinity); const prev = new Int32Array(N).fill(-1);
    const stop = new Uint8Array(N);
    const mv = opts.mv != null ? opts.mv : unitMv(st, u) - u.mvUsed;
    if (mv <= 0) return { cost, prev, list: [u.i], mv: 0 };
    const ignoreZoc = u.type === 'scout' || u.andu || u.jinchan || opts.ignoreZoc;
    const occ = new Map();
    for (const o of st.units) if (o.str > 0) {
      if (o.side === u.side) { if (!o.decoy || o.side === u.side) occ.set(o.i, 'f'); }
    }
    for (const e of knownEnemies) if (e.str > 0) occ.set(e.i, 'e');
    const z = ignoreZoc ? new Uint8Array(N) : zocMap(st, u.side, knownEnemies);
    const noEnter = opts.noEnter;
    cost[u.i] = 0; const open = [u.i];
    const startInZoc = z[u.i] === 1;
    while (open.length) {
      let bi = 0; for (let k = 1; k < open.length; k++) if (cost[open[k]] < cost[open[bi]]) bi = k;
      const cur = open.splice(bi, 1)[0];
      if (stop[cur] && cur !== u.i) continue;
      for (const n of st.nb[cur]) {
        if (occ.get(n) === 'e') continue;
        if (noEnter && noEnter[n]) continue;
        let c = moveCost(st, u, cur, n);
        if (c === Infinity) continue;
        if (cur === u.i && startInZoc && !ignoreZoc) c += 1;
        let nc = cost[cur] + c;
        // 至少能走一格
        if (nc > mv + 1e-6) { if (cur === u.i && u.mvUsed === 0 && cost[n] === Infinity) nc = mv; else continue; }
        if (nc < cost[n] - 1e-6) {
          cost[n] = nc; prev[n] = cur; stop[n] = z[n] ? 1 : 0; open.push(n);
        }
      }
    }
    const list = [];
    for (let i = 0; i < N; i++) if (cost[i] < Infinity && (i === u.i || !occ.has(i) || occ.get(i) !== 'f')) list.push(i);
    return { cost, prev, list, mv };
  };

  BF.pathTo = function (reach, to) {
    const p = []; let cur = to;
    while (cur !== -1) { p.push(cur); cur = reach.prev[cur]; }
    return p.reverse();
  };

  // ---------- 視野 ----------
  function visionRange(st, u) {
    let v = U[u.type].vis;
    const t = st.tiles[u.i];
    v += T[t.t].elev;
    if (t.feat === 'city') v += 1;
    if (u.general && u.general.trait === '智') v += 1;
    if (weatherNow(st) === '霧') v -= 1;
    return Math.max(1, v);
  }
  BF.computeVision = function (st, side) {
    const N = st.tiles.length; const vis = new Uint8Array(N);
    const obs = st.units.filter(u => u.side === side && u.str > 0 && !u.decoy);
    for (const u of obs) {
      const R = visionRange(st, u);
      for (let i = 0; i < N; i++) if (dist(st, u.i, i) <= R) vis[i] = 1;
    }
    for (const t of st.tiles) if (t.feat && t.owner === side) {
      const R = F[t.feat].vision;
      for (let i = 0; i < N; i++) if (dist(st, t.i, i) <= R) vis[i] = 1;
    }
    return vis;
  };
  // side 這一方看不看得到 unit
  function canSee(st, side, u) {
    if (u.side === side) return true;
    if (u.str <= 0) return false;
    if (u.revealUntil != null && u.revealUntil >= st.turn && u.revealSide === side) return true;
    const vis = st.vis[side];
    if (!vis[u.i]) return false;
    const concealed = u.hidden > 0 || u.andu || T[st.tiles[u.i].t].hide;
    if (!concealed) return true;
    for (const o of st.units) if (o.side === side && o.str > 0 && !o.decoy && dist(st, o.i, u.i) <= 1) return true;
    return false;
  }
  BF.canSee = canSee;
  BF.visibleEnemies = function (st, side) { return st.units.filter(u => u.side !== side && canSee(st, side, u)); };

  // ---------- 補給 ----------
  function supplyCost(st, from, to) {
    const t = st.tiles[to], f = st.tiles[from];
    if (t.road && f.road) return 0.5;
    if (t.t === 'river') return t.bridge ? 0.7 : 2;
    return { plain: 1, forest: 1.5, hill: 1.5, mountain: 2.5, swamp: 2, burnt: 1 }[t.t] || 1;
  }
  function fudiBlocked(st, kind, ref) {
    return st.fudi.some(f => f.kind === kind && f.ref === ref && f.until >= st.turn);
  }
  BF.computeSupply = function (st, side) {
    const N = st.tiles.length;
    const rem = new Float32Array(N).fill(-1);
    const from = new Int32Array(N).fill(-1);
    const blocked = new Uint8Array(N);
    const enemies = st.units.filter(u => u.side !== side && u.str > 0 && !u.decoy);
    const z = zocMap(st, side, enemies);
    const friendAt = new Uint8Array(N);
    for (const u of st.units) if (u.side === side && u.str > 0 && !u.decoy) friendAt[u.i] = 1;
    for (const e of enemies) blocked[e.i] = 1;
    for (let i = 0; i < N; i++) if (z[i] && !friendAt[i]) blocked[i] = 2;
    const sources = [];
    for (const t of st.tiles) if (t.feat && t.owner === side && !blocked[t.i] && !fudiBlocked(st, 'tile', t.i)) {
      let R = F[t.feat].supply;
      if (t.feat === 'city' && st.bases[side] === t.i) R = st.baseSupply[side];
      if (t.big) R = 7;
      sources.push([t.i, R, 'feat']);
    }
    const run = (srcs) => {
      const open = [];
      for (const [i, R] of srcs) if (R > rem[i]) { rem[i] = R; from[i] = i; open.push(i); }
      while (open.length) {
        let bi = 0; for (let k = 1; k < open.length; k++) if (rem[open[k]] > rem[open[bi]]) bi = k;
        const cur = open.splice(bi, 1)[0];
        for (const n of st.nb[cur]) {
          if (blocked[n] === 1) continue;
          const r = rem[cur] - supplyCost(st, cur, n);
          if (r < 0) continue;
          if (r > rem[n] + 1e-6) { rem[n] = blocked[n] === 2 ? Math.min(r, 0) : r; from[n] = cur; if (blocked[n] !== 2) open.push(n); }
        }
      }
    };
    run(sources);
    // 輜重接力
    const wagons = st.units.filter(u => u.side === side && u.type === 'wagon' && u.str > 0 && !fudiBlocked(st, 'unit', u.id));
    const done = new Set();
    let changed = true;
    while (changed) {
      changed = false;
      for (const w of wagons) if (!done.has(w.id) && rem[w.i] >= 0) { done.add(w.id); run([[w.i, 4]]); changed = true; }
    }
    return { rem, from, ok: i => rem[i] >= 0 };
  };

  // ---------- 刷新衍生狀態 ----------
  BF.refresh = function (st) {
    st.vis = [BF.computeVision(st, 0), BF.computeVision(st, 1)];
    st.supply = [BF.computeSupply(st, 0), BF.computeSupply(st, 1)];
    for (const t of st.tiles) if (st.vis[0][t.i]) { t.seen = true; if (t.featHidden) { t.featHidden = false; t.justFound = true; } }
    // 偵察敵將：我方部隊 2 格內看到敵主帥
    const cmd = st.units.find(u => u.side === 1 && u.general && u.general.commander && u.str > 0);
    if (cmd && canSee(st, 0, cmd) && st.units.some(u => u.side === 0 && u.str > 0 && !u.decoy && dist(st, u.i, cmd.i) <= 2)) {
      if (!st.intel.name || !st.intel.persona) {
        st.intel.name = true; st.intel.persona = true;
        if (!st.firstContact) ev(st, 'scout_first');
        logMsg(st, `偵知敵將：${st.enemyGen.name}，性格「${st.enemyGen.persona}」——${BF.PERSONA[st.enemyGen.persona].desc}`, 'intel');
      }
    }
    // AI 記憶
    for (const u of st.units) if (u.side === 0 && u.str > 0 && canSee(st, 1, u)) st.aiMem[u.id] = { i: u.i, turn: st.turn, type: u.type, decoy: u.decoy };
  };

  // ---------- 記錄與事件 ----------
  function logMsg(st, text, kind) { st.log.push({ turn: st.turn, text, kind: kind || 'info' }); if (BF.onLog) BF.onLog(st, text, kind); }
  BF.logMsg = logMsg;
  // id 一律以「玩家觀點」命名
  function ev(st, id, extra) {
    const E = BF.EVENTS[id]; if (!E) return;
    const key = id + '@' + st.turn;
    st.events.push({ id, turn: st.turn, extra: extra || '' });
    for (const m of st.missions || []) {
      if (m.id !== id) continue;
      if (m.kind === 'do' && !m.done) { m.done = true; m.turn = st.turn; if (BF.onMission) BF.onMission(st, m); }
      if (m.kind === 'avoid' && !m.failed) { m.failed = true; m.done = false; m.turn = st.turn; if (BF.onMission) BF.onMission(st, m); }
    }
    if (st.evTurn[key]) return; st.evTurn[key] = 1;
    if (BF.onEvent) BF.onEvent(st, id, E, extra);
  }
  BF.ev = ev;
  function evOnce(st, id, extra) { if (st.evOnce[id]) return; st.evOnce[id] = 1; ev(st, id, extra); }
  BF.evOnce = evOnce;

  // ---------- 戰鬥 ----------
  function strF(u) { return 0.35 + 0.65 * Math.max(0, u.str) / u.max; }
  function moraleF(u) { return 0.6 + 0.4 * Math.max(0, u.morale) / 100; }
  function elevOf(st, i) { const t = st.tiles[i]; return T[t.t].elev; }
  function terrainDef(st, i) {
    const t = st.tiles[i];
    let d = T[t.t].def;
    if (t.t === 'river' && t.bridge) d = 0;
    if (t.feat) d += F[t.feat].def;
    return d;
  }
  BF.terrainDef = terrainDef;
  function blockedForSide(st, side, i, z) {
    const o = realUnitAt(st, i);
    if (o && o.side !== side) return true;
    if (z[i] && !(o && o.side === side)) return true;
    return false;
  }
  function surroundCount(st, u) {
    const enemies = st.units.filter(e => e.side !== u.side && e.str > 0 && !e.decoy);
    const z = zocMap(st, u.side, enemies);
    let n = 6 - st.nb[u.i].length; // 地圖邊緣算堵住
    let zocOnly = 0;
    for (const nb of st.nb[u.i]) {
      const o = realUnitAt(st, nb);
      if ((o && o.side !== u.side) || !passableFor(u.type, st.tiles[nb])) n++;
      else if (z[nb] && !(o && o.side === u.side)) zocOnly++;
    }
    // 只被控制區罩住的空格算半格：三面夾擊不會把敵人逼成死戰，要真的圍死才算
    return n + Math.ceil(zocOnly / 2);
  }
  BF.surroundCount = surroundCount;
  function hasTraitNear(st, u, trait) {
    for (const o of st.units) if (o.side === u.side && o.str > 0 && o.general && o.general.trait === trait && dist(st, o.i, u.i) <= 1) return true;
    return false;
  }
  function fxOn(st, side, key) { const v = st.fx[side][key]; return v != null && v >= st.turn; }
  BF.fxOn = fxOn;

  // 預估戰果。fromIdx 為攻方出手位置（可以是移動後的位置）
  BF.forecast = function (st, att, def, fromIdx, opt) {
    opt = opt || {};
    const A = U[att.type], Dd = U[def.type];
    const d = dist(st, fromIdx, def.i);
    const ranged = att.type === 'archer' && d >= 2;
    const mods = [];
    let aMul = 1, dMul = 1;
    const add = (txt, v, side) => { mods.push({ t: txt, v, side }); if (side === 'a') aMul += v; else dMul += v; };
    const mul = (txt, f, side) => { mods.push({ t: txt, v: f, side, mul: true }); if (side === 'a') aMul *= f; else dMul *= f; };
    const ct = (BF.COUNTER[att.type] || {})[def.type];
    if (ct) mul(`${A.name}對${Dd.name}`, ct, 'a');
    if (att.general) add(att.general.commander ? '主帥親征' : '將領統率', 0.15, 'a');
    if (att.general && att.general.trait === '勇') add('將勇', 0.15, 'a');
    const fromT = st.tiles[fromIdx], defT = st.tiles[def.i];
    const flatFrom = fromT.t === 'plain' || fromT.t === 'burnt' || fromT.road;
    const flatTo = (defT.t === 'plain' || defT.t === 'burnt') && !defT.feat;
    const moved = opt.movedHexes != null ? opt.movedHexes : att.movedHexes;
    const charge = att.type === 'cav' && moved >= 3 && !ranged && flatFrom && flatTo && def.type !== 'spear';
    if (charge) add('騎兵衝鋒', 0.3, 'a');
    const rough = (defT.t === 'forest' || defT.t === 'swamp' || defT.t === 'mountain' || defT.feat === 'city');
    if (att.type === 'cav' && rough) mul('騎入險地', 0.7, 'a');
    const de = elevOf(st, fromIdx) - elevOf(st, def.i);
    if (de > 0) add('居高臨下', 0.25, 'a');
    if (de < 0) add('高陵勿向', ranged ? -0.15 : -0.3, 'a');
    if (isRiver(fromT)) add('自河中出擊', -0.3, 'a');
    if (att.noSup === 1) add('斷糧', -0.15, 'a'); else if (att.noSup >= 2) add('久斷糧', -0.3, 'a');
    if (att.fatigued) add('疲憊', -0.1, 'a');
    const restStrike = att.rested && moved <= 1 && def.fatigued;
    if (restStrike) add('以佚待勞', 0.2, 'a');
    if (att.yiyiAtk >= st.turn) add('養精蓄銳', 0.2, 'a');
    // 夾擊
    let flank = 0;
    for (const n of st.nb[def.i]) {
      const o = realUnitAt(st, n);
      if (o && o.side === att.side && o !== att && !o.routed && o.type !== 'wagon') flank++;
    }
    if (opt.extraFlank) flank += opt.extraFlank;
    flank = Math.min(3, flank);
    if (flank > 0) add(`夾擊 ×${flank}`, 0.2 * flank, 'a');
    const ambush = opt.ambush != null ? opt.ambush : !canSee(st, def.side, att);
    if (ambush) add(weatherNow(st) === '霧' ? '霧中伏擊' : '伏擊', weatherNow(st) === '霧' ? 0.65 : 0.5, 'a');
    if (def.routed) add('擊其惰歸', 0.3, 'a');
    if (fxOn(st, att.side, 'chenhuo') && (def.noSup > 0 || def.morale < 50)) add('趁火打劫', 0.4, 'a');
    if (fxOn(st, att.side, 'qinwang') && def.general) add('擒賊擒王', 0.4, 'a');
    if (fxOn(st, att.side, 'pofu')) add('破釜沉舟', 0.25, 'a');
    if (fxOn(st, att.side, 'gufu')) add('一鼓作氣', 0.1, 'a');
    const w = weatherNow(st);
    if (att.type === 'archer' && w === '雨') mul('雨天弓弱', 0.7, 'a');
    if (att.type === 'archer' && w === '霧') mul('霧中難射', 0.85, 'a');
    if (att.type === 'archer' && !ranged) mul('弓手近戰', 0.7, 'a');
    // 守方
    const td = terrainDef(st, def.i);
    if (td !== 0) add(isRiver(defT) ? '半渡' : (defT.feat ? BF.FEATURE[defT.feat].name : T[defT.t].name), td, 'd');
    if (def.general) add('將領坐鎮', 0.15, 'd');
    if (def.type === 'spear' && att.type === 'cav') mul('長槍拒馬', 1.6, 'd');
    const sc = surroundCount(st, def);
    const cornered = sc >= 6;
    if (cornered) add('死戰', 0.3, 'd');
    if (def.fatigued) add('疲憊', -0.15, 'd');
    if (def.rested && !def.fatigued) add('嚴陣以待', 0.1, 'd');
    if (def.yiyiDef >= st.turn) add('以逸待勞', 0.25, 'd');
    if (def.noSup === 1) add('斷糧', -0.15, 'd'); else if (def.noSup >= 2) add('久斷糧', -0.3, 'd');
    aMul = Math.max(0.15, aMul); dMul = Math.max(0.2, dMul);
    const aP = A.atk * strF(att) * moraleF(att) * aMul;
    const dP = Dd.def * strF(def) * moraleF(def) * dMul;
    const ratio = aP / Math.max(0.01, dP);
    let dmgD = Math.max(2, Math.min(40, 10 * Math.pow(ratio, 1.15) * (ranged ? 0.8 : 1)));
    // 反擊
    let dmgA = 0;
    if (!ranged && Dd.atk > 0) {
      let rMul = 1;
      if (def.general) rMul += 0.1;
      const rct = (BF.COUNTER[def.type] || {})[att.type]; if (rct) rMul *= rct;
      if (def.noSup >= 2) rMul -= 0.3; else if (def.noSup === 1) rMul -= 0.15;
      if (def.type === 'archer') rMul *= 0.7;
      if (cornered) rMul += 0.3;
      if (def.routed) rMul *= 0.3;
      if (ambush) rMul *= 0.6;
      if (charge) rMul *= 0.8;
      if (de < 0) rMul += 0.25;              // 守方站得高，反擊也重
      rMul *= 1 + Math.max(0, td) * 0.5;      // 守方佔險地
      const rP = Dd.atk * strF(def) * moraleF(def) * Math.max(0.1, rMul);
      const aD = A.def * strF(att) * moraleF(att) * (1 + Math.max(0, terrainDef(st, fromIdx)) * 0.5) * (att.type === 'spear' && def.type === 'cav' ? 1.6 : 1);
      dmgA = Math.max(1, Math.min(32, 10 * Math.pow(rP / Math.max(0.01, aD), 1.15)));
    }
    return { ratio, dmgD, dmgA, mods, ranged, charge, ambush, flank, cornered, restStrike, surround: sc, elevDiff: de, inRiver: isRiver(defT), aMul, dMul };
  };

  // 燈號：綠＝勝算比 ≥ 1.3 或一擊可殲；黃＝0.9～1.3；紅＝< 0.9
  BF.lamp = function (f, def) {
    if (f.ratio >= 1.3 || f.dmgD * 0.85 >= def.str) return 'green';
    if (f.ratio >= 0.9) return 'yellow';
    return 'red';
  };
  // 回合結束時：還有沒出手、而且燈很亮（勝算比 ≥ 1.8、自己損失小）的機會
  BF.countMissed = function (st) {
    let n = 0;
    const foes = BF.visibleEnemies(st, 0).filter(e => !e.decoy);
    if (!foes.length) return 0;
    for (const u of st.units) {
      if (u.side !== 0 || u.str <= 0 || u.decoy || u.acted || u.type === 'wagon' || u.routed) continue;
      const reach = u.mvUsed < unitMv(st, u) ? BF.reachable(st, u, foes) : { list: [u.i] };
      let found = false;
      for (const h of reach.list) {
        if (h !== u.i && unitAt(st, h)) continue;
        for (const e of foes) {
          if (!BF.canAttackFrom(st, u, h, e)) continue;
          const old = u.i; u.i = h;
          const f = BF.forecast(st, u, e, h, { movedHexes: h === old ? u.movedHexes : u.movedHexes + dist(st, old, h), ambush: false });
          u.i = old;
          if (f.ratio >= 1.8 && f.dmgA < 8) { found = true; break; }
        }
        if (found) break;
      }
      if (found) n++;
    }
    return n;
  };

  function routThreshold(st, u) {
    if (u.side === 1 && st.enemyGen) {
      if (st.enemyGen.weakness === '必死') return 10;
      if (st.enemyGen.weakness === '必生') return 30;
    }
    return 20;
  }
  BF.routThreshold = routThreshold;

  function moraleFloor(st, u) {
    if (u.noSup >= 2) return 0;
    if ((u.general && u.general.trait === '信') || hasTraitNear(st, u, '信')) return 25;
    return 0;
  }

  BF.unitValue = function (u) {
    let v = { inf: 8, spear: 8, archer: 8, cav: 9, scout: 5, wagon: 7 }[u.type];
    if (u.general) v += u.general.commander ? 20 : 10;
    return v;
  };

  function destroyUnit(st, u, by) {
    u.str = 0;
    const side = u.side, other = 1 - side;
    if (u.decoy) return;
    let loss = { inf: 6, spear: 6, archer: 6, cav: 7, scout: 4, wagon: 7 }[u.type];
    if (u.general) {
      loss += u.general.commander ? 22 : 12;
      for (const o of st.units) if (o.side === side && o.str > 0) o.morale = Math.max(0, o.morale - (u.general.commander ? 15 : 8));
      if (side === 1) ev(st, 'kill_general', u.general.name); else ev(st, 'lose_general', u.general.name);
      logMsg(st, `${side === 0 ? '我方' : '敵方'}${u.general.commander ? '主帥' : '將領'}${u.general.name}陣亡！`, side === 0 ? 'bad' : 'good');
    }
    if (u.type === 'wagon' && side === 0) ev(st, 'lose_grain');
    st.will[side] -= loss; st.will[other] = Math.min(120, st.will[other] + 3);
    if (side === 1) st.stats.killed++; else st.stats.lost++;
    st.deadThisTurn.push(u.id);
  }
  BF.destroyUnit = destroyUnit;

  function retreat(st, u, awayFrom) {
    // 往遠離敵人的方向撤 2 格；撤不了就被重創
    const enemies = st.units.filter(e => e.side !== u.side && e.str > 0 && !e.decoy);
    const z = zocMap(st, u.side, enemies);
    const home = st.bases[u.side];
    let best = null, bestS = -1e9;
    const seen = new Set([u.i]); let frontier = [u.i];
    for (let step = 0; step < 2; step++) {
      const next = [];
      for (const c of frontier) for (const n of st.nb[c]) {
        if (seen.has(n)) continue; seen.add(n);
        if (unitAt(st, n) || !passableFor(u.type, st.tiles[n])) continue;
        if (z[n] && step === 0 && enemies.some(e => dist(st, e.i, n) <= 1 && e !== awayFrom) && !st.nb[n].every(x => !z[x])) {
          // 可以進 ZOC 但停住
        }
        next.push(n);
        let s = 0;
        for (const e of enemies) s += Math.min(4, dist(st, e.i, n));
        s -= dist(st, home, n) * 0.6;
        if (z[n]) s -= 6;
        if (isRiver(st.tiles[n])) s -= 4;
        if (s > bestS) { bestS = s; best = n; }
      }
      frontier = next.filter(n => !z[n]);
    }
    if (best == null) {
      u.str -= 15;
      logMsg(st, `${sideName(u)}${U[u.type].name}無路可退，死傷慘重。`, u.side === 0 ? 'bad' : 'good');
      if (u.str <= 0) destroyUnit(st, u, awayFrom);
      return false;
    }
    u.i = best; return true;
  }
  function sideName(u) { return u.side === 0 ? '我軍' : '敵軍'; }
  BF.sideName = sideName;

  function rout(st, u, by, depth) {
    if (u.routed || u.str <= 0 || u.decoy) return;
    if (fxOn(st, u.side, 'pofu')) return;
    const sc = surroundCount(st, u);
    if (sc >= 6) return; // 死戰不潰
    if (sc === 5 && by && by.side !== u.side) { if (u.side === 1) ev(st, 'gap_rout'); }
    u.routed = true;
    logMsg(st, `${sideName(u)}${U[u.type].name}${u.general ? '（' + u.general.name + '）' : ''}潰退！`, u.side === 0 ? 'bad' : 'good');
    st.will[u.side] -= 3;
    retreat(st, u, by);
    // 潰敗連鎖
    if ((depth || 0) < 2) {
      for (const o of st.units) {
        if (o === u || o.side !== u.side || o.str <= 0 || o.routed || o.decoy) continue;
        if (dist(st, o.i, u.i) > 1) continue;
        if ((o.general && o.general.trait === '嚴') || hasTraitNear(st, o, '嚴')) continue;
        o.morale = Math.max(moraleFloor(st, o), o.morale - 10);
        if (o.morale < routThreshold(st, o)) { if (o.side === 1) ev(st, 'cascade'); rout(st, o, by, (depth || 0) + 1); }
      }
    }
  }
  BF.rout = rout;

  // 執行攻擊。回傳 { dmgD, dmgA, killed, routed }
  BF.attack = function (st, att, def) {
    st.firstContactPending = !st.firstContact;
    if (def.decoy) {
      // 打到疑兵
      def.str = 0;
      logMsg(st, `${sideName(att)}${U[att.type].name}撲了個空——那是疑兵！`, att.side === 1 ? 'good' : 'info');
      if (att.side === 1) ev(st, 'decoy_work');
      att.acted = true; att.mvUsed = 99; att.hidden = 0; att.andu = false;
      return { decoy: true, dmgD: 0, dmgA: 0 };
    }
    const f = BF.forecast(st, att, def, att.i);
    const roll = () => 0.85 + st.rng() * 0.3;
    let dmgD = f.dmgD * roll(), dmgA = f.dmgA * roll();
    const attName = sideName(att) + U[att.type].name, defName = sideName(def) + U[def.type].name;
    // 玩家觀點的事件
    const P = att.side === 0;
    if (!st.firstContact) {
      st.firstContact = true;
      if (P && !st.intel.persona) ev(st, 'blind_fight');
    }
    if (f.inRiver) ev(st, P ? 'half_cross' : 'in_river_hit');
    if (f.elevDiff > 0 && P) ev(st, 'high_ground');
    if (f.elevDiff < 0 && P && !f.ranged) ev(st, 'uphill');
    if (f.ambush) {
      ev(st, P ? 'ambush' : 'ambushed');
      if (P && weatherNow(st) === '霧') ev(st, 'fog_ambush');
      if (P && att.still >= 3) ev(st, 'patient');
    }
    if (f.flank >= 2 && P) ev(st, 'flank');
    if (f.charge && P) ev(st, 'charge');
    if (att.type === 'cav' && f.mods.some(m => m.t === '騎入險地') && P) ev(st, 'cav_terrain');
    if (f.restStrike && P) ev(st, 'rest_strike');
    if (def.routed && P) ev(st, 'strike_routed');
    if (f.cornered && P) ev(st, 'cornered');
    if (P && (def.type === 'wagon' || !st.units.some(o => o.side === def.side && o !== def && o.str > 0 && !o.decoy && dist(st, o.i, def.i) <= 2))) ev(st, 'weak_target');
    if (!P && !st.units.some(o => o.side === 0 && o !== def && o.str > 0 && !o.decoy && dist(st, o.i, def.i) <= 2)) ev(st, 'isolated');
    // 忿速：被打就記仇
    if (P && st.enemyGen.weakness === '忿速') { st.anger = st.anger || {}; st.anger[att.id] = st.turn + 1; }
    // 利用了敵將弱點？
    if (P) {
      const W = st.enemyGen.weakness;
      const trick = f.ambush || f.inRiver || f.elevDiff > 0 || f.flank >= 2 || f.restStrike;
      if ((W === '忿速' && def.chasing >= st.turn - 1 && trick) ||
          (W === '廉潔' && def.retaking >= st.turn - 1 && trick) ||
          (W === '愛民' && def.saving >= st.turn - 1 && (def.fatigued || trick)) ||
          (W === '必死' && terrainDef(st, def.i) <= 0 && terrainDef(st, att.i) >= 0.25 && f.ratio >= 1.3) ||
          (W === '必生' && def.morale < 45 && f.dmgD < 18)) ev(st, 'weakness_use', W);
    }
    // 以正合以奇勝：騎兵打一個正被我方步槍貼住的目標
    if (P && (att.type === 'cav') && st.nb[def.i].some(n => { const o = realUnitAt(st, n); return o && o.side === 0 && (o.type === 'inf' || o.type === 'spear'); })) ev(st, 'zhengqi');
    if (P) {
      st.stats.attacks++;
      const lamp = BF.lamp(f, def);
      st.stats.lamps = st.stats.lamps || { green: 0, yellow: 0, red: 0 };
      st.stats.lamps[lamp]++;
      if (lamp === 'red') (st.stats.redTurns = st.stats.redTurns || []).push(st.turn);
      if (BF.lamp(f, def) === 'red') { st.stats.badOdds++; ev(st, 'bad_odds'); if (st.deadThisTurn.length && st.lastLossTurn === st.turn) ev(st, 'revenge'); }
      if (f.ratio >= 1.8) { st.stats.goodOdds++; if (st.stats.goodOdds === 4) ev(st, 'good_odds'); }
    } else st.stats.enemyAttacks++;
    // 常山之蛇
    if (P) {
      const rec = st.snake && st.snake[def.id];
      if (rec && rec.turn === st.turn) { rec.n++; if (rec.n === 2) ev(st, 'snake'); }
    }
    // 套用
    const defStrBefore = def.str;
    def.str -= dmgD; att.str -= dmgA;
    if (P) { st.stats.dealt += Math.min(dmgD, defStrBefore); st.stats.taken += dmgA; }
    else { st.stats.taken += Math.min(dmgD, defStrBefore); st.stats.dealt += dmgA; }
    let mLoss = dmgD * 1.0 + (f.flank >= 2 ? 10 : 0) + (f.ambush ? 15 : 0) + (f.charge ? 10 : 0);
    if (fxOn(st, att.side, 'chenhuo') && (def.noSup > 0 || def.morale < 50)) mLoss *= 2;
    def.morale = Math.max(moraleFloor(st, def), def.morale - mLoss);
    att.morale = Math.max(moraleFloor(st, att), att.morale - dmgA * 1.0 + (dmgD > dmgA * 1.5 ? 4 : 0));
    att.morale = Math.min(100, att.morale);
    att.acted = true; att.mvUsed = 99; att.hidden = 0; att.andu = false; att.still = 0;
    att.foughtRound = st.turn; def.foughtRound = st.turn;
    if (def.side === 0) {
      st.lastAttackers[def.id] = { turn: st.turn, by: att.id };
      st.snake = st.snake || {};
      st.snake[att.id] = { turn: st.turn + 1, n: 0 };
    }
    const res = { dmgD, dmgA, killed: false, routed: false, f };
    logMsg(st, `${attName}${f.ranged ? '放箭射擊' : '攻擊'}${defName}：敵損 ${Math.round(dmgD * 10)} 人、我損 ${Math.round(dmgA * 10)} 人`.replace('敵損', att.side === 0 ? '敵損' : '我損').replace('、我損', att.side === 0 ? '、我損' : '、敵損'), att.side === 0 ? 'act' : 'enemy');
    if (def.str <= 0.5) {
      const surrounded = f.surround >= 6;
      destroyUnit(st, def, att); res.killed = true;
      if (P) {
        st.stats.battleKills++;
        if (surrounded) ev(st, 'trap_kill');
        if (att.type === 'cav' && f.charge) ev(st, 'thunder');
      } else st.lastLossTurn = st.turn;
      logMsg(st, `${defName}${def.general ? '（' + def.general.name + '）' : ''}全軍覆沒。`, def.side === 0 ? 'bad' : 'good');
    } else if (def.morale < routThreshold(st, def) && !f.cornered) {
      rout(st, def, att, 0); res.routed = true;
    }
    if (att.str <= 0.5) { destroyUnit(st, att, def); if (att.side === 0) st.lastLossTurn = st.turn; }
    else if (att.morale < routThreshold(st, att) && !fxOn(st, att.side, 'pofu')) rout(st, att, def, 0);
    if (f.cornered && def.str > 0 && def.side === 0) ev(st, 'last_stand');
    BF.refresh(st);
    BF.checkVictory(st);
    return res;
  };

  // 攻擊範圍
  BF.attackRange = function (st, u, fromIdx) {
    if (u.type === 'wagon') return 0;
    if (u.type === 'archer') return 2 + (elevOf(st, fromIdx != null ? fromIdx : u.i) >= 1 ? 1 : 0);
    return 1;
  };
  BF.canAttackFrom = function (st, u, fromIdx, target) {
    const R = BF.attackRange(st, u, fromIdx); if (!R) return false;
    const d = dist(st, fromIdx, target.i);
    return d >= 1 && d <= R;
  };

  // ---------- 移動執行 ----------
  // 回傳 { stoppedAt, interrupted, revealed:[units], captured }
  BF.moveUnit = function (st, u, path) {
    const out = { interrupted: false, revealed: [], captured: [] };
    if (path.length < 2) return out;
    const startI = u.i;
    let spent = 0, hexes = 0, lastFree = startI, freeSpent = 0, freeHexes = 0;
    const ignoreZoc = u.type === 'scout' || u.andu || u.jinchan;
    for (let k = 1; k < path.length; k++) {
      const nxt = path[k];
      const occ = unitAt(st, nxt);
      if (occ && occ.side !== u.side) {
        out.interrupted = true;
        if (occ.decoy) {
          occ.str = 0;
          logMsg(st, `${sideName(u)}${U[u.type].name}衝上去才發現——那是疑兵！`, u.side === 1 ? 'good' : 'info');
          if (u.side === 1) ev(st, 'decoy_work');
        } else { out.revealed.push(occ); occ.hidden = 0; }
        break;
      }
      spent += moveCost(st, u, path[k - 1], nxt);
      u.i = nxt; hexes++;
      if (!occ) { lastFree = nxt; freeSpent = spent; freeHexes = hexes; captureAt(st, u, out); }
      // 進入敵控制區（真實）就停
      const adjEnemies = st.units.filter(e => e.side !== u.side && e.str > 0 && !e.decoy && !e.routed && U[e.type].zoc && dist(st, e.i, nxt) === 1);
      if (adjEnemies.length && !ignoreZoc && k < path.length - 1) {
        out.interrupted = true; out.revealed.push(...adjEnemies.filter(e => !canSee(st, u.side, e)));
        break;
      }
    }
    // 不能停在友軍格上
    if (u.i !== lastFree) { u.i = lastFree; spent = freeSpent; hexes = freeHexes; }
    u.mvUsed += spent; u.movedHexes += hexes;
    BF.afterMoveHooks(st, u);
    if (hexes > 0) u.still = 0;
    if (u.mvUsed >= unitMv(st, u) * 0.67 && hexes >= 2) u.fatigued = true;
    if (out.interrupted) u.mvUsed = Math.max(u.mvUsed, unitMv(st, u));
    if (out.revealed.length) {
      for (const r of out.revealed) if (!r.decoy) r.hidden = 0;
      if (u.side === 0 && out.revealed.some(r => !r.decoy)) logMsg(st, '前方發現伏兵！行軍被迫停下。', 'bad');
    }
    BF.refresh(st);
    BF.checkVictory(st);
    return out;
  };

  function captureAt(st, u, out) {
    const t = st.tiles[u.i];
    if (!t.feat || t.owner === u.side || u.decoy) return;
    if (u.type === 'wagon') return;
    const prev = t.owner;
    const isBase = t.feat === 'city' && st.bases[prev] === t.i;
    // 大營要「守住一回合」才算攻破（攻城戰的城池例外：站進去就破）
    if (isBase && !(st.scenario === 'siege' && prev === 1)) {
      if (st.baseBreach && st.baseBreach.by === u.id) return;
      st.baseBreach = { def: prev, by: u.id, turn: st.turn };
      out.captured.push(t.i);
      const nm = st.scenario === 'pass' && prev === 0 ? '關寨' : '大營';
      logMsg(st, prev === 0 ? `敵軍衝進我方${nm}！在他下回合開始前把他打退、打潰或打掉，不然${nm}失守！` : `我軍衝進敵方${nm}！撐過敵人這一回合就攻破了！`, prev === 0 ? 'bad' : 'good');
      if (BF.onBreach) BF.onBreach(st, prev);
      return;
    }
    t.owner = u.side;
    out.captured.push(t.i);
    const fname = t.big ? '大糧倉' : F[t.feat].name;
    if (isBase) {
      logMsg(st, `${sideName(u)}攻破${prev === 0 ? '我方' : '敵方'}${st.scenario === 'pass' && prev === 0 ? '關寨' : '大營'}！`, u.side === 0 ? 'good' : 'bad');
      // 調虎離山
      if (u.side === 0 && st.cityLeftTurn != null && st.turn - st.cityLeftTurn <= 3) ev(st, 'lure_city');
      return;
    }
    if (prev === 1 - u.side) {
      st.will[prev] -= t.big ? 30 : t.feat === 'granary' ? 12 : 4;
      st.will[u.side] = Math.min(120, st.will[u.side] + (t.feat === 'granary' ? 5 : 2));
      if (u.side === 0) {
        ev(st, 'seize_grain', fname);
        const guarded = st.units.some(e => e.side === 1 && e.str > 0 && !e.decoy && dist(st, e.i, t.i) <= 2);
        if (!guarded) ev(st, 'easy_grab');
        if (t.big) ev(st, 'seize_grain', '烏巢');
        if (st.enemyGen && st.enemyGen.weakness === '廉潔') st.angerFeat = { i: t.i, until: st.turn + 3 };
      } else {
        st.stats.supplyLost++; ev(st, 'lose_grain', fname);
      }
      logMsg(st, `${sideName(u)}奪下${prev === 0 ? '我方' : '敵方'}${fname}！`, u.side === 0 ? 'good' : 'bad');
      if (t.big) logMsg(st, '烏巢已破！敵軍主要糧源斷絕。', 'good');
    } else {
      logMsg(st, `${sideName(u)}佔領${fname}。`, u.side === 0 ? 'good' : 'enemy');
    }
  }

  // ---------- 計策 ----------
  BF.cardTargets = function (st, side, id) {
    const C = BF.CARDS[id]; const out = [];
    if (C.target === 'own') {
      for (const u of st.units) if (u.side === side && u.str > 0 && !u.decoy) {
        if (id === 'andu' && (u.acted || u.mvUsed > 0)) continue;
        if (id === 'jinchan' && u.acted) continue;
        out.push(u.i);
      }
    } else if (C.target === 'hex') {
      const own = st.units.filter(u => u.side === side && u.str > 0 && !u.decoy);
      const R = id === 'huogong' ? 2 : 3;
      for (const t of st.tiles) {
        if (!own.some(u => dist(st, u.i, t.i) <= R)) continue;
        if (id === 'shengdong') { if (unitAt(st, t.i) || t.t === 'river' || t.t === 'mountain') continue; }
        if (id === 'huogong' && (t.t === 'river' || st.units.some(u => u.i === t.i && u.side === side && u.str > 0))) continue;
        out.push(t.i);
      }
    } else if (C.target === 'enemyFeature') {
      for (const t of st.tiles) if (t.feat && t.owner === 1 - side && st.vis[side][t.i] && !t.featHidden && st.bases[1 - side] !== t.i) out.push(t.i);
      for (const u of st.units) if (u.side !== side && u.type === 'wagon' && canSee(st, side, u)) out.push(u.i);
    }
    return out;
  };

  BF.canUseCard = function (st, side, id) {
    if (id === 'huogong' && weatherNow(st) === '雨') return false;
    return true;
  };

  BF.useCard = function (st, side, cardIdx, target) {
    const card = st.cards[side][cardIdx]; if (!card || card.used) return false;
    const id = card.id; const C = BF.CARDS[id];
    if (!BF.canUseCard(st, side, id)) return false;
    const P = side === 0;
    const who = P ? '我軍' : '敵軍';
    const fx = st.fx[side];
    const tu = target != null ? st.units.find(u => u.i === target && u.str > 0 && (C.target !== 'own' || u.side === side)) : null;
    switch (id) {
      case 'mantian':
        if (!tu) return false;
        for (const u of st.units) if (u.side === side && u.str > 0 && dist(st, u.i, tu.i) <= 1) u.hidden = 2;
        break;
      case 'weiwei': fx.weiwei = st.turn + 2; break;
      case 'yiyi': {
        let n = 0;
        for (const u of st.units) if (u.side === side && u.str > 0 && !u.decoy && u.mvUsed === 0 && !u.acted) {
          u.yiyiDef = st.turn + 1; u.yiyiAtk = st.turn + 1; u.morale = Math.min(100, u.morale + 15); u.fatigued = false; u.acted = true; u.mvUsed = 99; n++;
        }
        if (P && n >= 3) ev(st, 'rest_strike');
        break;
      }
      case 'chenhuo': fx.chenhuo = st.turn; break;
      case 'shengdong': {
        if (target == null || unitAt(st, target)) return false;
        makeUnit(st, side, 'cav', target, { decoy: true, decoyTurns: 3, str: 90, morale: 90 });
        break;
      }
      case 'andu':
        if (!tu) return false;
        tu.andu = true; tu.hidden = Math.max(tu.hidden, 1); break;
      case 'dacao': {
        if (!tu) return false;
        for (const e of st.units) if (e.side !== side && e.str > 0 && dist(st, e.i, tu.i) <= 5) { e.hidden = 0; e.revealUntil = st.turn; e.revealSide = side; if (e.decoy && P) e.str = 0; }
        if (P) { st.intel.persona = true; st.intel.name = true; }
        break;
      }
      case 'qinwang':
        fx.qinwang = st.turn;
        for (const e of st.units) if (e.side !== side && e.general) { e.hidden = 0; e.revealUntil = st.turn; e.revealSide = side; }
        break;
      case 'fudi': {
        if (target == null) return false;
        const wag = st.units.find(u => u.i === target && u.type === 'wagon' && u.side !== side && u.str > 0);
        if (wag) st.fudi.push({ kind: 'unit', ref: wag.id, until: st.turn + 3 });
        else st.fudi.push({ kind: 'tile', ref: target, until: st.turn + 3 });
        break;
      }
      case 'jinchan': {
        if (!tu) return false;
        const old = tu.i;
        tu.jinchan = true; tu.routed = false; tu.mvUsed = 0; tu.acted = false;
        // 先暫移一下讓疑兵落在原地：疑兵在主隊離開後生成
        tu.leaveDecoyAt = old;
        break;
      }
      case 'kongcheng': fx.kongcheng = st.turn + 2; break;
      case 'fanjian': {
        if (P) { st.intel.weakness = true; st.intel.persona = true; st.intel.name = true; }
        const vis = st.units.filter(e => e.side !== side && e.str > 0 && !e.decoy && canSee(st, side, e));
        if (vis.length) { const v = pick(st.rng, vis); v.confused = st.turn + 1; logMsg(st, `${BF.sideName(v)}${U[v.type].name}軍心生疑，按兵不動。`, P ? 'good' : 'bad'); }
        if (P) logMsg(st, `反間得報：敵將${st.enemyGen.name}「${st.enemyGen.weakness}」——${BF.WEAKNESS[st.enemyGen.weakness].line}。${BF.WEAKNESS[st.enemyGen.weakness].how}`, 'intel');
        break;
      }
      case 'zouwei': {
        if (!tu) return false;
        const sup = st.supply[side];
        const cand = st.tiles.filter(t => dist(st, t.i, tu.i) <= 6 && !unitAt(st, t.i) && sup.ok(t.i) && passableFor(tu.type, t)
          && !st.units.some(e => e.side !== side && e.str > 0 && !e.decoy && dist(st, e.i, t.i) <= 1));
        if (!cand.length) return false;
        const srcs = st.tiles.filter(t => t.feat && t.owner === side);
        cand.sort((a, b) => Math.min(...srcs.map(s => dist(st, s.i, a.i))) - Math.min(...srcs.map(s => dist(st, s.i, b.i))));
        tu.i = cand[0].i; tu.morale = Math.max(tu.morale, 70); tu.routed = false; tu.acted = true; tu.mvUsed = 99;
        break;
      }
      case 'huogong': {
        if (target == null) return false;
        const w = weatherNow(st);
        const mult = w === '燥' ? 1.5 : 1;
        if (P && (w === '燥' || w === '風')) ev(st, 'weather_use');
        if (P && w !== '燥' && w !== '風') ev(st, 'no_plan_fire');
        const burn = new Set([target]);
        let ring = [target];
        const rounds = w === '風' ? 2 : 1;
        for (let k = 0; k < rounds; k++) {
          const nxt = [];
          for (const c of ring) for (const n of st.nb[c]) if (!burn.has(n) && st.tiles[n].t === 'forest') { burn.add(n); nxt.push(n); }
          ring = nxt;
        }
        for (const i of burn) {
          const t = st.tiles[i];
          const victim = st.units.find(u => u.i === i && u.str > 0);
          if (victim) {
            if (victim.decoy) { victim.str = 0; continue; }
            const dmg = (i === target ? 25 : 15) * mult;
            victim.str -= dmg; victim.morale = Math.max(0, victim.morale - dmg);
            logMsg(st, `火攻燒到${BF.sideName(victim)}${U[victim.type].name}，損 ${Math.round(dmg * 10)} 人`, victim.side === 0 ? 'bad' : 'good');
            if (victim.str <= 0.5) destroyUnit(st, victim, null);
            else if (victim.morale < routThreshold(st, victim)) rout(st, victim, null, 0);
          }
          if (t.t === 'forest') t.t = 'burnt';
          if (t.feat === 'granary' && t.owner !== side) {
            const prev = t.owner; t.feat = null; t.owner = -1;
            st.will[prev] -= t.big ? 30 : 12;
            logMsg(st, `${prev === 1 ? '敵方' : '我方'}糧倉被燒毀！`, prev === 1 ? 'good' : 'bad');
            if (prev === 1 && P) ev(st, 'seize_grain', '火積');
            if (prev === 0) { st.stats.supplyLost++; ev(st, 'lose_grain'); }
          }
        }
        st.fireFx = { tiles: [...burn], turn: st.turn };
        break;
      }
      case 'gufu':
        fx.gufu = st.turn;
        for (const u of st.units) if (u.side === side && u.str > 0) u.morale = Math.min(100, u.morale + 25);
        break;
      case 'pofu':
        fx.pofu = st.turn + 1; fx.pofuEnd = st.turn + 2;
        if (P) ev(st, 'last_stand');
        break;
    }
    card.used = true;
    if (P) st.stats.cardsUsed.push(id);
    const codex = C.codex;
    if (P) { st.events.push({ id: 'card:' + id, turn: st.turn, codex }); if (BF.onCard) BF.onCard(st, id); }
    logMsg(st, `${who}用計：「${C.name}」`, P ? 'card' : 'enemycard');
    BF.refresh(st);
    BF.checkVictory(st);
    return true;
  };

  BF.afterMoveHooks = function (st, u) {
    if (u.leaveDecoyAt != null && u.i !== u.leaveDecoyAt && !unitAt(st, u.leaveDecoyAt)) {
      makeUnit(st, u.side, u.type, u.leaveDecoyAt, { decoy: true, decoyTurns: 2, str: u.str, morale: u.morale });
      u.leaveDecoyAt = null;
    }
  };

  // ---------- 回合 ----------
  BF.startBattle = function (st) {
    st.phase = 'battle'; st.turn = 1; st.side = 0;
    logMsg(st, `第 1 回合 · ${weatherNow(st)}`, 'turn');
    BF.beginSide(st, 0);
  };

  function reliefArrive(st) {
    const R = st.relief; if (!R || R.arrived || st.turn < R.turn) return;
    R.arrived = true;
    const { W, H } = st;
    let edge;
    if (R.edge === 'top') edge = st.tiles.filter(t => t.r === 0 && t.c >= W * 0.55);
    else if (R.edge === 'bottom') edge = st.tiles.filter(t => t.r === H - 1 && t.c >= W * 0.55);
    else edge = st.tiles.filter(t => t.c === W - 1);
    edge = edge.filter(t => !unitAt(st, t.i) && t.t !== 'river' && t.t !== 'mountain');
    shuffle(st.rng, edge);
    const near = [];
    for (const t of edge) { near.push(t.i); for (const n of st.nb[t.i]) if (!near.includes(n)) near.push(n); }
    let k = 0;
    for (const type of R.types) {
      while (k < near.length && (unitAt(st, near[k]) || !passableFor(type, st.tiles[near[k]]) || st.tiles[near[k]].t === 'river')) k++;
      if (k >= near.length) break;
      const u = makeUnit(st, 1, type, near[k], { reliefFlag: true });
      if (type === 'cav' && !st.units.some(o => o.side === 1 && o.general && !o.general.commander && o.str > 0)) {
        u.general = { name: newGeneral(st.rng, new Set(st.units.filter(x => x.general).map(x => x.general.name))), trait: pick(st.rng, Object.keys(BF.TRAITS)), commander: false };
      }
      k++;
    }
    logMsg(st, `敵軍援兵從${R.edge === 'top' ? '北' : R.edge === 'bottom' ? '南' : '東'}方殺到！`, 'bad');
  }

  function resolveBreach(st, side) {
    const b = st.baseBreach; if (!b) return;
    const u = st.units.find(x => x.id === b.by);
    const bi = st.bases[b.def];
    const nm = st.scenario === 'pass' && b.def === 0 ? '關寨' : '大營';
    if (!u || u.str <= 0 || u.i !== bi || u.routed) {
      st.baseBreach = null;
      logMsg(st, b.def === 0 ? `${nm}守住了，敵軍被趕出去！` : `我軍被趕出敵營，攻破失敗。`, b.def === 0 ? 'good' : 'bad');
      return;
    }
    if (u.side !== side) return; // 等攻方自己的回合開始才結算
    st.baseBreach = null;
    st.tiles[bi].owner = u.side;
    logMsg(st, `${sideName(u)}攻破${b.def === 0 ? '我方' : '敵方'}${nm}！`, u.side === 0 ? 'good' : 'bad');
    if (u.side === 0 && st.cityLeftTurn != null && st.turn - st.cityLeftTurn <= 4) ev(st, 'lure_city');
  }
  BF.resolveBreach = resolveBreach;

  BF.beginSide = function (st, side) {
    st.side = side;
    st.deadThisTurn = [];
    resolveBreach(st, side);
    BF.checkVictory(st);
    if (st.result) return;
    if (side === 1) reliefArrive(st);
    // 疑兵、隱身計時
    for (const u of st.units) {
      if (u.str <= 0) continue;
      if (u.side === side) {
        u.mvUsed = 0; u.movedHexes = 0; u.acted = false; u.fatigued = false; u.andu = false; u.jinchan = false;
        if (u.confused && u.confused >= st.turn) { u.acted = true; u.mvUsed = 99; }
        if (u.decoy) { u.decoyTurns--; if (u.decoyTurns <= 0) u.str = 0; }
      } else {
        if (u.hidden > 0) u.hidden--;
      }
    }
    BF.refresh(st);
    // 補給結算
    const sup = st.supply[side];
    let cutNow = 0, starving = 0;
    for (const u of st.units) {
      if (u.side !== side || u.str <= 0 || u.decoy) continue;
      const near = st.units.some(e => e.side !== side && e.str > 0 && !e.decoy && dist(st, e.i, u.i) <= 1);
      if (sup.ok(u.i)) {
        u.noSup = 0;
        let mg = 6 + (near ? 0 : 4);
        if (hasTraitNear(st, u, '仁')) mg += 8;
        u.morale = Math.min(100, u.morale + mg);
        if (!near && u.foughtRound < st.turn - 1) {
          const t = st.tiles[u.i];
          u.str = Math.min(u.max, u.str + (t.feat ? 5 : 3));
        }
      } else {
        u.noSup++;
        if (u.noSup === 1) cutNow++;
        u.morale = Math.max(moraleFloor(st, u), u.morale - (u.noSup === 1 ? 8 : 12));
        if (u.noSup >= 2) { u.str -= 6; starving++; }
        st.will[side] -= 1;
        if (u.str <= 0.5) {
          logMsg(st, `${sideName(u)}${U[u.type].name}斷糧多日，兵卒散盡。`, side === 0 ? 'bad' : 'good');
          destroyUnit(st, u, null);
          if (side === 1) st.stats.starveKills++;
        }
      }
      // 潰兵收攏
      if (u.routed && u.str > 0) {
        u.morale = Math.min(100, u.morale + 10 + (hasTraitNear(st, u, '信') ? 8 : 0));
        if (u.morale >= 35) { u.routed = false; logMsg(st, `${sideName(u)}${U[u.type].name}重整旗鼓。`, side === 0 ? 'info' : 'enemy'); }
      }
    }
    if (cutNow) {
      if (side === 0) { ev(st, 'no_supply'); logMsg(st, `我軍 ${cutNow} 部斷糧！（點「補給線」看斷在哪裡）`, 'bad'); }
      else { ev(st, 'cut_supply'); st.stats.enemyCut += cutNow; logMsg(st, `敵軍 ${cutNow} 部糧道被斷。`, 'good'); }
    }
    if (side === 1) st.stats.enemyStarved += starving;
    // 破釜沉舟結束
    const fx = st.fx[side];
    if (fx.pofuEnd && st.turn >= fx.pofuEnd && !fx.pofuDone && side === side) {
      if (st.turn > fx.pofu) { fx.pofuDone = true; for (const u of st.units) if (u.side === side && u.str > 0) u.morale = Math.max(0, u.morale - 20); }
    }
    BF.refresh(st);
    BF.checkVictory(st);
  };

  BF.endSide = function (st) {
    const side = st.side;
    for (const u of st.units) if (u.side === side && u.str > 0) {
      u.rested = u.movedHexes === 0;
      if (u.movedHexes === 0 && !u.acted) u.still++; else if (u.movedHexes > 0) u.still = 0;
    }
    if (side === 0) {
      const missed = BF.countMissed(st);
      if (missed) { st.stats.missed = (st.stats.missed || 0) + missed; (st.stats.missedTurns = st.stats.missedTurns || []).push(st.turn); }
      // 猶豫偵測
      const attackedThisTurn = st.log.some(l => l.turn === st.turn && l.kind === 'act');
      const seeEnemy = BF.visibleEnemies(st, 0).some(e => !e.decoy);
      if (!attackedThisTurn && seeEnemy) st.stats.noAttackStreak++; else st.stats.noAttackStreak = 0;
      st.stats.maxNoAttack = Math.max(st.stats.maxNoAttack, st.stats.noAttackStreak);
      if (st.stats.noAttackStreak === 3 && st.scenario !== 'pass') ev(st, 'hesitate');
      const moved = st.units.some(u => u.side === 0 && u.str > 0 && !u.decoy && u.movedHexes > 0);
      if (!moved) st.stats.idleTurn = true;
      // 敵將離城（調虎離山追蹤）
    }
    if (side === 1) {
      const city = st.bases[1];
      const occ = realUnitAt(st, city);
      if (!occ || occ.side !== 1) { if (st.cityLeftTurn == null) st.cityLeftTurn = st.turn; } else st.cityLeftTurn = null;
    }
    BF.checkVictory(st);
    if (st.result) return;
    if (side === 0) {
      BF.beginSide(st, 1);
    } else {
      st.turn++;
      if (st.turn > st.maxTurn) { BF.timeUp(st); return; }
      logMsg(st, `第 ${st.turn} 回合 · ${weatherNow(st)}`, 'turn');
      BF.beginSide(st, 0);
    }
  };

  // ---------- 勝負 ----------
  function objectivesHeld(st, side) {
    return st.tiles.filter(t => t.obj && (t.feat ? t.owner === side : (realUnitAt(st, t.i) || {}).side === side)).length;
  }
  BF.objectivesHeld = objectivesHeld;

  function finish(st, winner, reason) {
    if (st.result) return;
    st.result = { winner, reason, turn: st.turn };
    st.phase = 'over';
    logMsg(st, reason, winner === 0 ? 'good' : 'bad');
    if (BF.onEnd) BF.onEnd(st);
  }
  BF.finish = finish;

  BF.checkVictory = function (st) {
    if (st.result || st.phase !== 'battle') return;
    for (const side of [0, 1]) {
      const base = st.tiles[st.bases[side]];
      if (base.owner !== side) {
        const name = side === 0 ? (st.scenario === 'pass' ? '關寨' : '大營') : (st.scenario === 'siege' ? '城池' : '敵營');
        return finish(st, 1 - side, side === 0 ? `${name}失守，全軍敗退。` : `攻破${name}！`);
      }
    }
    for (const side of [0, 1]) {
      if (st.will[side] <= 0) return finish(st, 1 - side, side === 0 ? '我軍軍心崩潰，四散奔逃。' : '敵軍軍心崩潰，全線潰逃！');
      if (!combatUnits(st, side).length) return finish(st, 1 - side, side === 0 ? '我軍全軍覆沒。' : '敵軍全軍覆沒！');
    }
  };

  BF.timeUp = function (st) {
    st.turn = st.maxTurn;
    const sc = st.scenario;
    if (sc === 'pass') return finish(st, 0, '時限已到，關寨屹立不搖——守住了！');
    if (sc === 'siege') return finish(st, 1, '時限已到，城池未下，糧盡退兵。');
    const s0 = st.will[0] + objectivesHeld(st, 0) * 10;
    const s1 = st.will[1] + objectivesHeld(st, 1) * 10;
    if (Math.abs(s0 - s1) < 5) return finish(st, -1, `時限已到，兩軍相持不下（${Math.round(s0)} : ${Math.round(s1)}）——平手。`);
    return finish(st, s0 > s1 ? 0 : 1, `時限已到，比軍心與要地 ${Math.round(s0)} : ${Math.round(s1)}——${s0 > s1 ? '我軍佔優，敵軍退兵！' : '敵軍佔優，我軍退兵。'}`);
  };

  // 戰後：補上整場才看得出來的事件
  BF.finalEvents = function (st) {
    const r = st.result; if (!r) return;
    if (r.winner === 0) {
      if (st.turn <= 10) ev(st, 'fast_win');
      if (st.stats.starveKills + st.stats.enemyCut >= 3 && st.stats.battleKills <= 3) ev(st, 'no_fight_win');
      if (st.scenario === 'pass') ev(st, 'hold_pass');
      if (st.stats.idleTurn && (st.scenario === 'pass' || st.scenario === 'field')) ev(st, 'calm_win');
    }
    if (st.turn >= st.maxTurn - 1 && r.winner !== 0) ev(st, 'long_war');
    if (st.stats.supplyLost === 0 && st.turn >= 8) ev(st, 'clean_supply');
    if (st.stats.attacks >= 25 && st.stats.dealt < st.stats.taken) ev(st, 'warmonger');
  };

  // 出手紀律分 0–100
  BF.discipline = function (st) {
    const L = st.stats.lamps || { green: 0, yellow: 0, red: 0 };
    const tot = L.green + L.yellow + L.red;
    if (!tot) return 0;
    return Math.max(0, Math.min(100, Math.round(L.green / tot * 100 - L.red * 8 - (st.stats.missed || 0) * 4)));
  };
  BF.grade = function (st) {
    const r = st.result; if (!r) return 'D';
    let s = 0;
    if (r.winner === 0) s += 40; else if (r.winner === -1) s += 18;
    const dos = (st.missions || []).filter(m => m.kind === 'do' && m.done).length;
    const avoidOk = (st.missions || []).some(m => m.kind === 'avoid' && !m.failed);
    s += dos * 15 + (avoidOk ? 6 : 0);
    s += BF.discipline(st) * 0.12;
    s += Math.min(8, Math.max(0, (st.will[0] - st.will[1]) * 0.1));
    if (r.winner === 0) s += Math.max(0, st.maxTurn - st.turn) * 0.5;
    s += (st.diff - 2) * 5;
    // 沒用招只拿得到 B；只用一招最多 A；兩招都做到、別犯也守住才有 S
    if (dos === 0) s = Math.min(s, 69); else if (dos === 1 || !avoidOk) s = Math.min(s, 84);
    if (s >= 85) return 'S'; if (s >= 70) return 'A'; if (s >= 55) return 'B'; if (s >= 40) return 'C'; return 'D';
  };
})();
