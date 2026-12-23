// 運籌帷幄 · 畫面繪製（Canvas）
(function () {
  const BF = window.BF;
  const T = BF.TERRAIN, U = BF.UNITS;
  const SQ3 = Math.sqrt(3);
  const R = BF.R = {};

  const COL = {
    me: '#b3261e', meDark: '#6e120d', foe: '#22313f', foeDark: '#0c141b',
    gold: '#e0b04a', ink: '#1a1410', paper: '#f3e7c9',
  };
  R.COL = COL;

  R.init = function (canvas) {
    R.cv = canvas; R.ctx = canvas.getContext('2d');
    R.terrainCv = document.createElement('canvas');
    R.dirty = true;
  };

  R.layout = function (st) {
    const cv = R.cv; const dpr = window.devicePixelRatio || 1;
    const w = cv.clientWidth, h = cv.clientHeight;
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
      cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); R.dirty = true;
    }
    R.dpr = dpr;
    const s = Math.min(w / (SQ3 * (st.W + 0.5)), h / (1.5 * st.H + 0.5));
    if (s !== R.s) R.dirty = true;
    R.s = s;
    R.ox = (w - s * SQ3 * (st.W + 0.5)) / 2;
    R.oy = (h - s * (1.5 * st.H + 0.5)) / 2;
  };

  function center(st, i) {
    const c = i % st.W, r = Math.floor(i / st.W), s = R.s;
    return [R.ox + s * SQ3 * (c + 0.5 * (r & 1)) + s * SQ3 / 2, R.oy + s * 1.5 * r + s];
  }
  R.center = center;

  R.pick = function (st, px, py) {
    const s = R.s;
    const x = px - R.ox - s * SQ3 / 2, y = py - R.oy - s;
    const r = y / (1.5 * s); const q = x / (SQ3 * s) - r / 2;
    let rx = Math.round(q), rz = Math.round(r), ry = Math.round(-q - r);
    const dx = Math.abs(rx - q), dz = Math.abs(rz - r), dy = Math.abs(ry - (-q - r));
    if (dx > dy && dx > dz) rx = -ry - rz; else if (dz > dy) rz = -rx - ry;
    const row = rz, col = rx + (row - (row & 1)) / 2;
    if (row < 0 || row >= st.H || col < 0 || col >= st.W) return -1;
    return row * st.W + col;
  };

  function hexPath(ctx, x, y, s) {
    ctx.beginPath();
    for (let k = 0; k < 6; k++) {
      const a = Math.PI / 180 * (60 * k - 30);
      const px = x + s * Math.cos(a), py = y + s * Math.sin(a);
      if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
  }
  R.hexPath = hexPath;

  function shade(hex, amt) {
    const n = parseInt(hex.slice(1), 16);
    let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    r = Math.max(0, Math.min(255, r + amt)); g = Math.max(0, Math.min(255, g + amt)); b = Math.max(0, Math.min(255, b + amt));
    return `rgb(${r},${g},${b})`;
  }

  function hash(i, k) { let x = (i * 374761393 + k * 668265263) | 0; x = (x ^ (x >>> 13)) * 1274126177; return ((x ^ (x >>> 16)) >>> 0) / 4294967296; }

  function drawTree(ctx, x, y, s, i, k) {
    const h = s * (0.32 + hash(i, k) * 0.12);
    ctx.fillStyle = '#4a3523'; ctx.fillRect(x - s * 0.025, y, s * 0.05, h * 0.35);
    ctx.fillStyle = hash(i, k + 9) > 0.5 ? '#3f6a37' : '#35592f';
    ctx.beginPath(); ctx.moveTo(x, y - h); ctx.lineTo(x + h * 0.48, y + h * 0.12); ctx.lineTo(x - h * 0.48, y + h * 0.12); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,220,0.12)';
    ctx.beginPath(); ctx.moveTo(x, y - h); ctx.lineTo(x - h * 0.48, y + h * 0.12); ctx.lineTo(x - h * 0.1, y + h * 0.12); ctx.closePath(); ctx.fill();
  }

  function drawTerrainLayer(st) {
    const cv = R.terrainCv; const dpr = R.dpr;
    cv.width = R.cv.width; cv.height = R.cv.height;
    const ctx = cv.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const s = R.s;
    // 底
    ctx.fillStyle = '#2a2119'; ctx.fillRect(0, 0, cv.width, cv.height);
    for (const t of st.tiles) {
      const [x, y] = center(st, t.i);
      const base = T[t.t].color;
      const g = ctx.createLinearGradient(x - s, y - s, x + s, y + s);
      const v = Math.round((t.e - 0.5) * 30 + (hash(t.i, 1) - 0.5) * 10);
      g.addColorStop(0, shade(base, v + 10)); g.addColorStop(1, shade(base, v - 12));
      hexPath(ctx, x, y, s + 0.5); ctx.fillStyle = g; ctx.fill();
      ctx.strokeStyle = 'rgba(40,28,18,0.22)'; ctx.lineWidth = 1; ctx.stroke();
    }
    // 道路
    ctx.lineCap = 'round';
    for (const t of st.tiles) if (t.road) {
      const [x, y] = center(st, t.i);
      for (const n of st.nb[t.i]) if (n > t.i && st.tiles[n].road) {
        const [x2, y2] = center(st, n);
        ctx.strokeStyle = 'rgba(92,64,38,0.55)'; ctx.lineWidth = s * 0.22; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x2, y2); ctx.stroke();
        ctx.strokeStyle = 'rgba(214,186,140,0.7)'; ctx.lineWidth = s * 0.12; ctx.setLineDash([s * 0.18, s * 0.1]);
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x2, y2); ctx.stroke(); ctx.setLineDash([]);
      }
    }
    // 地形細節
    for (const t of st.tiles) {
      const [x, y] = center(st, t.i);
      if (t.t === 'forest') {
        const pts = [[-0.38, 0.05], [0.05, -0.28], [0.38, 0.12], [-0.05, 0.38], [0.3, -0.42]];
        pts.forEach(([dx, dy], k) => { if (k < 4 || hash(t.i, 7) > 0.5) drawTree(ctx, x + dx * s, y + dy * s, s, t.i, k); });
      } else if (t.t === 'hill') {
        ctx.strokeStyle = 'rgba(95,70,40,0.65)'; ctx.lineWidth = s * 0.07;
        for (const [dx, dy, w] of [[-0.3, 0.15, 0.36], [0.25, -0.1, 0.42]]) {
          ctx.beginPath(); ctx.arc(x + dx * s, y + dy * s + w * s * 0.6, w * s, Math.PI * 1.15, Math.PI * 1.85); ctx.stroke();
        }
      } else if (t.t === 'mountain') {
        const peaks = [[-0.3, 0.35, 0.5], [0.22, 0.4, 0.62], [0.02, 0.1, 0.45]];
        for (const [dx, dy, h] of peaks) {
          const bx = x + dx * s, by = y + dy * s, hh = h * s, ww = hh * 0.8;
          ctx.fillStyle = '#6b5c4c'; ctx.beginPath(); ctx.moveTo(bx - ww, by); ctx.lineTo(bx, by - hh); ctx.lineTo(bx + ww, by); ctx.closePath(); ctx.fill();
          ctx.fillStyle = '#504336'; ctx.beginPath(); ctx.moveTo(bx, by - hh); ctx.lineTo(bx + ww, by); ctx.lineTo(bx + ww * 0.2, by); ctx.closePath(); ctx.fill();
          ctx.fillStyle = '#efe9dc'; ctx.beginPath(); ctx.moveTo(bx, by - hh); ctx.lineTo(bx + ww * 0.28, by - hh * 0.66); ctx.lineTo(bx - ww * 0.28, by - hh * 0.66); ctx.closePath(); ctx.fill();
        }
      } else if (t.t === 'swamp') {
        ctx.strokeStyle = 'rgba(70,95,90,0.8)'; ctx.lineWidth = s * 0.05;
        for (let k = 0; k < 4; k++) { const dx = (hash(t.i, k) - 0.5) * s * 1.1, dy = (hash(t.i, k + 5) - 0.5) * s * 0.9; ctx.beginPath(); ctx.moveTo(x + dx - s * 0.12, y + dy); ctx.lineTo(x + dx + s * 0.12, y + dy); ctx.stroke(); }
        ctx.strokeStyle = 'rgba(60,80,40,0.9)';
        for (let k = 0; k < 5; k++) { const dx = (hash(t.i, k + 11) - 0.5) * s, dy = (hash(t.i, k + 17) - 0.5) * s * 0.8; ctx.beginPath(); ctx.moveTo(x + dx, y + dy); ctx.lineTo(x + dx + s * 0.04, y + dy - s * 0.22); ctx.stroke(); }
      } else if (t.t === 'river') {
        ctx.strokeStyle = 'rgba(230,245,255,0.5)'; ctx.lineWidth = s * 0.05;
        for (let k = -1; k <= 1; k++) {
          ctx.beginPath();
          for (let j = -4; j <= 4; j++) { const px = x + j * s * 0.12, py = y + k * s * 0.3 + Math.sin(j * 1.3 + t.i) * s * 0.06; if (j === -4) ctx.moveTo(px, py); else ctx.lineTo(px, py); }
          ctx.stroke();
        }
        if (t.bridge) {
          ctx.fillStyle = '#7a5532'; ctx.fillRect(x - s * 0.55, y - s * 0.2, s * 1.1, s * 0.4);
          ctx.strokeStyle = '#4a321c'; ctx.lineWidth = 1.2;
          for (let k = -4; k <= 4; k++) { ctx.beginPath(); ctx.moveTo(x + k * s * 0.12, y - s * 0.2); ctx.lineTo(x + k * s * 0.12, y + s * 0.2); ctx.stroke(); }
          ctx.strokeRect(x - s * 0.55, y - s * 0.2, s * 1.1, s * 0.4);
        }
      } else if (t.t === 'burnt') {
        ctx.fillStyle = 'rgba(30,20,12,0.35)';
        for (let k = 0; k < 7; k++) { ctx.beginPath(); ctx.arc(x + (hash(t.i, k) - 0.5) * s * 1.2, y + (hash(t.i, k + 3) - 0.5) * s, s * 0.05, 0, 7); ctx.fill(); }
        ctx.strokeStyle = 'rgba(40,25,15,0.6)'; ctx.lineWidth = s * 0.05;
        for (let k = 0; k < 3; k++) { const dx = (hash(t.i, k + 20) - 0.5) * s; ctx.beginPath(); ctx.moveTo(x + dx, y + s * 0.25); ctx.lineTo(x + dx + s * 0.05, y - s * 0.15); ctx.stroke(); }
      }
    }
    R.dirty = false;
  }

  function drawFeature(ctx, st, t, x, y, s) {
    if (!t.feat || (t.featHidden)) return;
    const own = t.owner === 0 ? COL.me : t.owner === 1 ? COL.foe : '#8a7a60';
    ctx.save();
    if (t.feat === 'city') {
      const w = s * 0.95, h = s * 0.62;
      ctx.fillStyle = '#9c8c74'; ctx.fillRect(x - w / 2, y - h / 2 + s * 0.08, w, h);
      ctx.fillStyle = '#7d6e58';
      for (let k = 0; k < 5; k++) ctx.fillRect(x - w / 2 + k * w / 4.6, y - h / 2 - s * 0.04, w / 8, s * 0.13);
      ctx.fillStyle = '#3a2e22'; ctx.beginPath(); ctx.arc(x, y + h / 2 + s * 0.08, s * 0.15, Math.PI, 0); ctx.fill();
      ctx.strokeStyle = '#3a2e22'; ctx.lineWidth = 1.2; ctx.strokeRect(x - w / 2, y - h / 2 + s * 0.08, w, h);
      // 旗
      ctx.strokeStyle = '#2a2018'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(x + w * 0.32, y - h / 2); ctx.lineTo(x + w * 0.32, y - h / 2 - s * 0.45); ctx.stroke();
      ctx.fillStyle = own; ctx.beginPath(); ctx.moveTo(x + w * 0.32, y - h / 2 - s * 0.45); ctx.lineTo(x + w * 0.32 + s * 0.3, y - h / 2 - s * 0.36); ctx.lineTo(x + w * 0.32, y - h / 2 - s * 0.26); ctx.fill();
    } else if (t.feat === 'village') {
      for (const [dx, dy] of [[-0.22, 0.05], [0.2, -0.1]]) {
        const bx = x + dx * s, by = y + dy * s;
        ctx.fillStyle = '#c9b38a'; ctx.fillRect(bx - s * 0.16, by - s * 0.05, s * 0.32, s * 0.24);
        ctx.fillStyle = '#7a4a2a'; ctx.beginPath(); ctx.moveTo(bx - s * 0.22, by - s * 0.03); ctx.lineTo(bx, by - s * 0.22); ctx.lineTo(bx + s * 0.22, by - s * 0.03); ctx.fill();
      }
      ctx.fillStyle = own; ctx.beginPath(); ctx.arc(x + s * 0.42, y + s * 0.3, s * 0.1, 0, 7); ctx.fill();
    } else if (t.feat === 'granary') {
      const big = t.big ? 1.25 : 1;
      ctx.fillStyle = '#d8b25e'; ctx.beginPath(); ctx.ellipse(x, y + s * 0.05, s * 0.32 * big, s * 0.26 * big, 0, 0, 7); ctx.fill();
      ctx.fillStyle = '#8a5a2a'; ctx.beginPath(); ctx.moveTo(x - s * 0.36 * big, y - s * 0.05); ctx.lineTo(x, y - s * 0.42 * big); ctx.lineTo(x + s * 0.36 * big, y - s * 0.05); ctx.fill();
      ctx.fillStyle = '#3a2410'; ctx.font = `bold ${s * 0.3 * big}px "LXGW WenKai TC", serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('糧', x, y + s * 0.1);
      ctx.fillStyle = own; ctx.beginPath(); ctx.arc(x + s * 0.42, y + s * 0.3, s * 0.1, 0, 7); ctx.fill();
    }
    ctx.restore();
  }

  function drawUnit(ctx, st, u, x, y, s, opt) {
    const me = u.side === 0;
    const r = s * 0.6;
    if (!isFinite(x) || !isFinite(y) || !(r > 0)) return;
    ctx.save();
    ctx.globalAlpha = opt.alpha != null ? opt.alpha : 1;
    // 影子
    ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.beginPath(); ctx.ellipse(x + 2, y + r * 0.85, r * 0.9, r * 0.28, 0, 0, 7); ctx.fill();
    // 身體：旗牌
    const g = ctx.createRadialGradient(x - r * 0.3, y - r * 0.4, r * 0.1, x, y, r * 1.1);
    g.addColorStop(0, me ? '#d9453b' : '#3f5468'); g.addColorStop(1, me ? COL.meDark : COL.foeDark);
    ctx.fillStyle = g;
    ctx.beginPath();
    const rr = r * 0.28;
    ctx.moveTo(x - r + rr, y - r); ctx.lineTo(x + r - rr, y - r); ctx.quadraticCurveTo(x + r, y - r, x + r, y - r + rr);
    ctx.lineTo(x + r, y + r * 0.7 - rr); ctx.quadraticCurveTo(x + r, y + r * 0.7, x + r - rr, y + r * 0.7);
    ctx.lineTo(x - r + rr, y + r * 0.7); ctx.quadraticCurveTo(x - r, y + r * 0.7, x - r, y + r * 0.7 - rr);
    ctx.lineTo(x - r, y - r + rr); ctx.quadraticCurveTo(x - r, y - r, x - r + rr, y - r); ctx.closePath();
    ctx.fill();
    if (u.general) { ctx.strokeStyle = COL.gold; ctx.lineWidth = u.general.commander ? 3 : 2; ctx.stroke(); }
    else { ctx.strokeStyle = me ? '#f0b9a8' : '#9fb3c4'; ctx.lineWidth = 1; ctx.stroke(); }
    if (opt.dashed) { ctx.setLineDash([3, 3]); ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.stroke(); ctx.setLineDash([]); }
    // 字
    ctx.fillStyle = '#fbf3e0';
    ctx.font = `bold ${s * 0.62}px "LXGW WenKai TC", "KaiTi", "DFKai-SB", serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(opt.glyph || U[u.type].ch, x, y - r * 0.12);
    // 兵力、士氣條
    const bw = r * 1.7, bx = x - bw / 2, by = y + r * 0.78;
    ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(bx - 1, by - 1, bw + 2, s * 0.24);
    const sp = Math.max(0, u.str / u.max);
    ctx.fillStyle = sp > 0.6 ? '#6fbf4a' : sp > 0.3 ? '#e1b23a' : '#e0453a'; ctx.fillRect(bx, by, bw * sp, s * 0.1);
    ctx.fillStyle = '#7fb6e6'; ctx.fillRect(bx, by + s * 0.12, bw * Math.max(0, Math.min(1, u.morale / 100)), s * 0.08);
    // 狀態角標
    const tags = [];
    if (u.noSup > 0) tags.push(['斷', '#c0271e']);
    if (u.routed) tags.push(['潰', '#7d3fa0']);
    if (u.fatigued) tags.push(['疲', '#6b6b6b']);
    if (me && (u.hidden > 0 || u.andu)) tags.push(['隱', '#2f6f5f']);
    if (u.confused >= st.turn) tags.push(['惑', '#8a6d1d']);
    if (u.yiyiDef >= st.turn) tags.push(['逸', '#2f6f5f']);
    tags.forEach(([ch, c], k) => {
      const tx = x + r * 0.95, ty = y - r * 0.85 + k * s * 0.34;
      ctx.fillStyle = c; ctx.beginPath(); ctx.arc(tx, ty, s * 0.17, 0, 7); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.font = `bold ${s * 0.22}px "LXGW WenKai TC", serif`; ctx.fillText(ch, tx, ty + 0.5);
    });
    if (u.general) {
      ctx.fillStyle = COL.gold; ctx.font = `bold ${s * 0.24}px "LXGW WenKai TC", serif`;
      ctx.beginPath(); ctx.arc(x - r * 0.95, y - r * 0.85, s * 0.17, 0, 7); ctx.fill();
      ctx.fillStyle = '#2a1a08'; ctx.fillText(u.general.commander ? '帥' : '將', x - r * 0.95, y - r * 0.85 + 0.5);
    }
    ctx.restore();
  }
  R.drawUnit = drawUnit;

  R.draw = function (st, ui, now) {
    if (!st || !R.cv) return;
    R.layout(st);
    if (!(R.s > 2) || !isFinite(R.s)) return;
    if (R.dirty || ui.terrainDirty) { drawTerrainLayer(st); ui.terrainDirty = false; }
    const ctx = R.ctx; const s = R.s; const dpr = R.dpr;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(R.terrainCv, 0, 0);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // 建築
    for (const t of st.tiles) if (t.feat) { const [x, y] = center(st, t.i); drawFeature(ctx, st, t, x, y, s); }
    // 要地
    for (const t of st.tiles) if (t.obj) {
      const [x, y] = center(st, t.i);
      ctx.strokeStyle = COL.gold; ctx.lineWidth = 2; ctx.setLineDash([4, 3]); hexPath(ctx, x, y, s * 0.88); ctx.stroke(); ctx.setLineDash([]);
    }
    // 補給覆蓋
    if (ui.showSupply) {
      const sup = st.supply[0];
      for (const t of st.tiles) {
        const [x, y] = center(st, t.i);
        if (sup.ok(t.i)) { hexPath(ctx, x, y, s * 0.96); ctx.fillStyle = 'rgba(90,200,90,0.22)'; ctx.fill(); }
        else if (st.vis[0][t.i] && st.supply[1].ok(t.i)) { hexPath(ctx, x, y, s * 0.96); ctx.fillStyle = 'rgba(80,120,220,0.16)'; ctx.fill(); }
      }
      // 補給樹：我方部隊往回連線
      ctx.strokeStyle = 'rgba(40,140,40,0.85)'; ctx.lineWidth = 2;
      for (const u of st.units) if (u.side === 0 && u.str > 0 && !u.decoy && sup.ok(u.i)) {
        let cur = u.i, g = 0; ctx.beginPath(); let [x0, y0] = center(st, cur); ctx.moveTo(x0, y0);
        while (sup.from[cur] !== cur && sup.from[cur] >= 0 && g++ < 30) { cur = sup.from[cur]; const [x1, y1] = center(st, cur); ctx.lineTo(x1, y1); }
        ctx.stroke();
      }
    }
    if (ui.showThreat && ui.threat) {
      let mx = 1; for (let i = 0; i < ui.threat.length; i++) mx = Math.max(mx, ui.threat[i]);
      for (const t of st.tiles) if (ui.threat[t.i] > 0) {
        const [x, y] = center(st, t.i);
        hexPath(ctx, x, y, s * 0.96); ctx.fillStyle = `rgba(220,40,30,${0.08 + 0.35 * ui.threat[t.i] / mx})`; ctx.fill();
      }
    }
    // 迷霧
    if (st.phase !== 'deploy' || true) {
      for (const t of st.tiles) if (!st.vis[0][t.i]) {
        const [x, y] = center(st, t.i);
        hexPath(ctx, x, y, s + 0.5); ctx.fillStyle = 'rgba(14,10,7,0.48)'; ctx.fill();
      }
    }
    // 布陣區
    if (st.phase === 'deploy' && ui.deployTiles) {
      for (const i of ui.deployTiles) { const [x, y] = center(st, i); hexPath(ctx, x, y, s * 0.92); ctx.fillStyle = 'rgba(255,240,200,0.18)'; ctx.fill(); }
    }
    // 可移動
    if (ui.reachSet) {
      for (const i of ui.reachSet) {
        const [x, y] = center(st, i);
        hexPath(ctx, x, y, s * 0.9);
        const okSup = st.supply[0].ok(i);
        ctx.fillStyle = okSup ? 'rgba(255,250,230,0.28)' : 'rgba(255,150,120,0.28)'; ctx.fill();
      }
    }
    if (ui.cardTargets) {
      for (const i of ui.cardTargets) { const [x, y] = center(st, i); hexPath(ctx, x, y, s * 0.9); ctx.strokeStyle = '#ffd36a'; ctx.lineWidth = 2.5; ctx.stroke(); }
    }
    // 路徑
    if (ui.path && ui.path.length > 1) {
      ctx.strokeStyle = ui.pathWarn ? '#ff7a5a' : '#fff4c8'; ctx.lineWidth = 3; ctx.setLineDash([6, 4]);
      ctx.beginPath(); ui.path.forEach((i, k) => { const [x, y] = center(st, i); if (k === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y); }); ctx.stroke(); ctx.setLineDash([]);
      const [ex, ey] = center(st, ui.path[ui.path.length - 1]); ctx.fillStyle = ui.pathWarn ? '#ff7a5a' : '#fff4c8'; ctx.beginPath(); ctx.arc(ex, ey, 4, 0, 7); ctx.fill();
    }
    // 懸停
    if (ui.hover >= 0) { const [x, y] = center(st, ui.hover); hexPath(ctx, x, y, s * 0.97); ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.lineWidth = 2; ctx.stroke(); }
    // 記憶中的敵軍（看不到）
    if (ui.ghosts) for (const id in ui.ghosts) {
      const g = ui.ghosts[id]; const real = st.units.find(u => u.id === +id);
      if (!real || real.str <= 0 || BF.canSee(st, 0, real)) continue;
      if (st.turn - g.turn > 2) continue;
      const [x, y] = center(st, g.i);
      drawUnit(ctx, st, { side: 1, type: g.type, str: g.str, max: real.max, morale: 50, noSup: 0, general: null }, x, y, s, { alpha: 0.28, glyph: '?' });
    }
    // 部隊
    const anim = ui.anim;
    for (const u of st.units) {
      if (u.str <= 0) continue;
      if (u.side === 1 && !BF.canSee(st, 0, u)) continue;
      let [x, y] = center(st, u.i);
      if (anim && anim.id === u.id) {
        const p = Math.min(1, (now - anim.t0) / anim.dur);
        const segs = anim.path.length - 1;
        if (segs > 0) {
          const f = p * segs; const k = Math.min(segs - 1, Math.floor(f)); const fr = f - k;
          const [x1, y1] = center(st, anim.path[k]), [x2, y2] = center(st, anim.path[k + 1]);
          x = x1 + (x2 - x1) * fr; y = y1 + (y2 - y1) * fr;
        }
      }
      const acted = u.side === 0 && st.side === 0 && st.phase === 'battle' && (u.acted || (u.mvUsed >= BF.unitMv(st, u) && !hasTarget(st, u)));
      if (u.decoy && u.side === 0) drawUnit(ctx, st, u, x, y, s, { alpha: 0.55, dashed: true, glyph: '疑' });
      else drawUnit(ctx, st, u, x, y, s, { alpha: acted ? 0.55 : 1, dashed: u.side === 0 && (u.hidden > 0 || u.andu) });
      if (ui.sel && ui.sel.id === u.id) {
        const pulse = 0.5 + 0.5 * Math.sin(now / 180);
        hexPath(ctx, x, y, s * 0.95); ctx.strokeStyle = `rgba(255,220,120,${0.6 + 0.4 * pulse})`; ctx.lineWidth = 3; ctx.stroke();
      }
      if (ui.attackSet && ui.attackSet.has(u.id)) {
        hexPath(ctx, x, y, s * 0.92); ctx.strokeStyle = '#ff4b3a'; ctx.lineWidth = 3; ctx.stroke();
      }
      if (ui.showSupply && u.side === 0 && u.noSup > 0) {
        const pulse = 0.5 + 0.5 * Math.sin(now / 150);
        ctx.strokeStyle = `rgba(255,60,40,${pulse})`; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(x, y, s * 0.85, 0, 7); ctx.stroke();
      }
    }
    // 火
    if (ui.fire && now - ui.fire.t0 < 1400) {
      const p = (now - ui.fire.t0) / 1400;
      for (const i of ui.fire.tiles) {
        const [x, y] = center(st, i);
        for (let k = 0; k < 6; k++) {
          const fx = x + (hash(i, k) - 0.5) * s, fy = y + (hash(i, k + 4) - 0.5) * s * 0.8 - p * s * 0.6;
          ctx.fillStyle = `rgba(255,${120 + k * 20},40,${(1 - p) * 0.8})`;
          ctx.beginPath(); ctx.arc(fx, fy, s * (0.25 + 0.2 * Math.sin(now / 60 + k)), 0, 7); ctx.fill();
        }
      }
    }
    // 攻擊線
    if (ui.strike && now - ui.strike.t0 < 500) {
      const p = (now - ui.strike.t0) / 500;
      const [x1, y1] = center(st, ui.strike.from), [x2, y2] = center(st, ui.strike.to);
      ctx.strokeStyle = `rgba(255,230,160,${1 - p})`; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x1 + (x2 - x1) * Math.min(1, p * 2), y1 + (y2 - y1) * Math.min(1, p * 2)); ctx.stroke();
    }
    // 飄字
    if (ui.floats) {
      ui.floats = ui.floats.filter(f => now - f.t0 < 1300);
      for (const f of ui.floats) {
        const p = (now - f.t0) / 1300;
        const [x, y] = center(st, f.i);
        ctx.globalAlpha = 1 - p;
        ctx.font = `bold ${s * 0.5}px "LXGW WenKai TC", serif`; ctx.textAlign = 'center';
        ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,0.8)'; ctx.strokeText(f.text, x, y - s * 0.6 - p * s * 0.8);
        ctx.fillStyle = f.color; ctx.fillText(f.text, x, y - s * 0.6 - p * s * 0.8);
        ctx.globalAlpha = 1;
      }
    }
  };

  function hasTarget(st, u) {
    if (u.acted || u.type === 'wagon') return false;
    for (const e of st.units) if (e.side !== u.side && e.str > 0 && BF.canSee(st, 0, e) && BF.canAttackFrom(st, u, u.i, e)) return true;
    return false;
  }
  R.hasTarget = hasTarget;
})();
