/* Vue « Course » : boucle virtuelle de 5 km (Val-des-Pins), caméra qui suit un coureur, minicarte.
   Rendu canvas optimisé :
   - le décor est calculé une seule fois (chemins SVG → Path2D) ;
   - la grande carte est dessinée par tuiles mises en cache (au plus une tuile nouvelle par image) ;
   - les arbres sont rangés par cases pour ne dessiner que ceux de la tuile ;
   - les coureurs sont redessinés à chaque image (requestAnimationFrame), leur position est extrapolée entre deux mises à jour.
   Vitesse virtuelle : modèle physique sur le plat à partir des watts. */
(function (root) {
  'use strict';
  const LAP = 5000; // mètres par tour

  // ---------------------------------------------------------------- monde
  function buildValDesPins() {
    const r1 = (n) => Math.round(n * 10) / 10;
    let seed = 11;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
    const cr = (pts, closed, per) => { // spline Catmull-Rom
      const n = pts.length, out = []; const cnt = closed ? n : n - 1;
      for (let i = 0; i < cnt; i++) {
        const p1 = pts[i], p0 = closed ? pts[(i - 1 + n) % n] : pts[Math.max(i - 1, 0)];
        const p2 = closed ? pts[(i + 1) % n] : pts[i + 1], p3 = closed ? pts[(i + 2) % n] : pts[Math.min(i + 2, n - 1)];
        for (let k = 0; k < per; k++) {
          const t = k / per, t2 = t * t, t3 = t2 * t;
          out.push([
            0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
            0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
          ]);
        }
      }
      if (!closed) out.push(pts[n - 1]);
      return out;
    };
    const poly = (pts, close) => 'M' + pts.map((p) => r1(p[0]) + ' ' + r1(p[1])).join('L') + (close ? 'Z' : '');
    const circ = (x, y, r) => 'M' + r1(x - r) + ' ' + r1(y) + 'a' + r1(r) + ' ' + r1(r) + ' 0 1 0 ' + r1(2 * r) + ' 0a' + r1(r) + ' ' + r1(r) + ' 0 1 0 ' + r1(-2 * r) + ' 0';
    const rect = (x, y, w, h) => 'M' + x + ' ' + y + 'h' + w + 'v' + h + 'h' + (-w) + 'Z';
    const blobFs = (n) => { const a = []; for (let i = 0; i < n; i++) a.push(0.86 + rnd() * 0.28); return a; };
    const blob = (cx, cy, rx, ry, fs, sc) => poly(cr(fs.map((f, i) => { const a = (i / fs.length) * Math.PI * 2; return [cx + Math.cos(a) * rx * f * sc, cy + Math.sin(a) * ry * f * sc]; }), true, 6), true);

    // tracé
    const ctrl = [[700,1250],[1000,1270],[1350,1230],[1650,1100],[1750,850],[1620,650],[1400,720],[1250,900],[1100,780],[1150,560],[1400,420],[1350,200],[1050,130],[800,250],[900,430],[700,560],[450,430],[300,250],[180,420],[250,700],[180,950],[300,1150],[500,1260]];
    const R = cr(ctrl, true, 24); const N = R.length; const cum = [0];
    for (let i = 1; i <= N; i++) { const a = R[i - 1], b = R[i % N]; cum.push(cum[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1])); }
    const mpu = LAP / cum[N];
    const posAt = (m) => {
      const u = ((((m % LAP) + LAP) % LAP) / mpu);
      let lo = 0, hi = N;
      while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (cum[mid] <= u) lo = mid; else hi = mid; }
      const a = R[lo], b = R[(lo + 1) % N]; const f = (u - cum[lo]) / ((cum[lo + 1] - cum[lo]) || 1);
      return { x: a[0] + (b[0] - a[0]) * f, y: a[1] + (b[1] - a[1]) * f, ang: Math.atan2(b[1] - a[1], b[0] - a[0]) };
    };

    // rivière, ponts
    const RP = cr([[1010,-60],[1000,100],[960,230],[990,330],[1060,470],[1040,620],[1010,760],[1010,900],[960,1030],[870,1140],[830,1260],[850,1400],[880,1560]], false, 24);
    const dRiver = (x, y) => { let m = 1e9; for (let i = 0; i < RP.length; i++) { const d = Math.hypot(RP[i][0] - x, RP[i][1] - y); if (d < m) m = d; } return m; };
    const dRoute = (x, y) => { let m = 1e9; for (let i = 0; i < N; i++) { const d = Math.hypot(R[i][0] - x, R[i][1] - y); if (d < m) m = d; } return m; };
    const flag = R.map((p) => dRiver(p[0], p[1]) < 24);
    let bridgeD = '';
    for (let i = 0; i < N; i++) {
      if (flag[i] && !flag[(i - 1 + N) % N]) {
        let j = i; while (flag[(j + 1) % N] && j - i < N) j++;
        const seq = []; for (let k = i - 3; k <= j + 3; k++) seq.push(R[((k % N) + N) % N]);
        bridgeD += poly(seq, false);
      }
    }

    // lac, champ, prés
    const lakeF = blobFs(14);
    const L = {};
    L.lakeShoreD = blob(1200, 330, 130, 75, lakeF, 1.1); L.lakeD = blob(1200, 330, 130, 75, lakeF, 1.0); L.lakeDeepD = blob(1180, 322, 130, 75, lakeF, 0.55);
    L.fieldD = poly(cr([[1380,860],[1500,820],[1600,860],[1620,960],[1560,1040],[1430,1050],[1360,980]], true, 8), true);
    const meadows = [[420,720,300,230],[1480,960,230,170],[1250,1330,330,140],[1180,300,270,170],[620,950,320,230],[960,1400,200,110],[700,1330,300,130]];
    L.meadowD = ''; meadows.forEach((m) => { L.meadowD += blob(m[0], m[1], m[2], m[3], blobFs(10), 1); });
    L.floorD = ''; [[1500,1300,260,150],[300,1350,220,120],[1700,300,200,170],[200,200,160,130]].forEach((m) => { L.floorD += blob(m[0], m[1], m[2], m[3], blobFs(9), 1); });

    // maisons
    const houses = [];
    [570, 635, 745, 810].forEach((x) => { [820, 880, 940, 1000].forEach((y) => { if (rnd() > 0.18) houses.push([x, y, 34, 26]); }); });
    [[645,1090,30,24],[648,1150,30,24],[728,1110,30,24],[730,1178,30,24],[480,1335,34,26],[545,1378,32,24],[615,1330,34,26],[690,1356,32,24],[760,1332,34,26],[520,1425,34,26]].forEach((h) => houses.push(h));
    L.houseShadowD = ''; L.ridgeD = ''; const roofs = ['', '', '', ''];
    houses.forEach((h, i) => { L.houseShadowD += rect(h[0] + 5, h[1] + 6, h[2], h[3]); roofs[i % 4] += rect(h[0], h[1], h[2], h[3]); L.ridgeD += 'M' + r1(h[0] + h[2] / 2) + ' ' + (h[1] + 2) + 'v' + (h[3] - 4); });
    [L.roofAD, L.roofBD, L.roofCD, L.roofDD] = roofs;
    L.lanesD = 'M700 790L700 1252'; [860, 920, 980, 1040].forEach((y) => { L.lanesD += 'M540 ' + y + 'L860 ' + y; }); L.lanesD += 'M470 1300L800 1300';
    L.tentBlueD = ''; L.tentWhiteD = ''; L.tentShadowD = '';
    for (let i = 0; i < 6; i++) { const x = 650 + i * 22; L.tentShadowD += rect(x + 3, 1281, 20, 18); if (i % 2 === 0) L.tentBlueD += rect(x, 1276, 20, 18); else L.tentWhiteD += rect(x, 1276, 20, 18); }

    // ligne de départ
    const A = R[0], B = R[1]; const ta = Math.atan2(B[1] - A[1], B[0] - A[0]);
    const tx = Math.cos(ta), ty = Math.sin(ta), nx = -ty, ny = tx;
    const P = (u, v) => [A[0] + tx * u + nx * v, A[1] + ty * u + ny * v];
    const quad = (u0, u1, v0, v1) => poly([P(u0, v0), P(u1, v0), P(u1, v1), P(u0, v1)], true);
    L.startWhiteD = quad(-3.5, 3.5, -10.5, 10.5); L.startBlackD = '';
    for (let ci = 0; ci < 2; ci++) for (let cj = 0; cj < 6; cj++) if ((ci + cj) % 2 === 0) L.startBlackD += quad(-3.5 + ci * 3.5, -3.5 + (ci + 1) * 3.5, -10.5 + cj * 3.5, -10.5 + (cj + 1) * 3.5);
    const pl = P(0, -16), pr = P(0, 16);
    L.postsD = circ(pl[0], pl[1], 4) + circ(pr[0], pr[1], 4);
    L.pennantD = poly([P(-2, -19), P(-2, -27), P(8, -23)], true) + poly([P(-2, 19), P(-2, 27), P(8, 23)], true);

    // arbres (gardés en liste pour être rangés par cases)
    const inE = (x, y, cx, cy, rx, ry) => ((x - cx) * (x - cx)) / (rx * rx) + ((y - cy) * (y - cy)) / (ry * ry) < 1;
    const blocked = (x, y, r) => {
      if (inE(x, y, 1200, 330, 130 + r + 24, 75 + r + 24)) return true;
      if (inE(x, y, 1490, 940, 160 + r, 125 + r)) return true;
      if (x > 520 - r && x < 880 + r && y > 780 - r && y < 1060 + r) return true;
      if (x > 462 - r && x < 745 + r && y > 185 - r && y < 405 + r) return true;
      if (x > 670 - r && x < 730 + r && y > 1040 && y < 1255) return true;
      if (x > 440 - r && x < 830 + r && y > 1295 - r && y < 1455 + r) return true;
      if (x > 620 - r && x < 800 + r && y > 1255 && y < 1310) return true;
      for (let i = 0; i < houses.length; i++) { const h = houses[i]; if (x > h[0] - r - 6 && x < h[0] + h[2] + r + 6 && y > h[1] - r - 6 && y < h[1] + h[3] + r + 6) return true; }
      if (dRoute(x, y) < r + 17) return true;
      if (dRiver(x, y) < r + 28) return true;
      return false;
    };
    const trees = [];
    for (let k = 0; k < 7500 && trees.length < 2100; k++) {
      const x = rnd() * 2000, y = rnd() * 1560;
      const dens = Math.sin(x / 240 + 1.3) * Math.cos(y / 210 + 0.4) + 0.55 * Math.sin((x + y) / 150) + 0.35 * Math.cos((x - 1.3 * y) / 120);
      if (dens < -0.5 && rnd() > 0.07) continue;
      let inM = false; for (let i = 0; i < meadows.length; i++) if (inE(x, y, meadows[i][0], meadows[i][1], meadows[i][2], meadows[i][3])) inM = true;
      if (inM && rnd() < 0.9) continue;
      const pine = rnd() < 0.4; const r = pine ? 6 + rnd() * 3 : 7.5 + rnd() * 5;
      if (blocked(x, y, r)) continue;
      trees.push({ x, y, r, pine });
    }

    // ville
    let cs = 7; const crnd = () => { cs = (cs * 16807) % 2147483647; return (cs - 1) / 2147483646; };
    const CX0 = 490, CY0 = 232, CW = 57, CH = 58, BW = 34, BD = 30;
    L.cityGroundD = 'M492 224H696Q706 224 706 234V382Q706 392 696 392H492Q482 392 482 382V234Q482 224 492 224Z';
    L.cityStreetsD = ''; [535, 592, 649].forEach((x) => { L.cityStreetsD += 'M' + x + ' 224V392'; }); [276, 334].forEach((y) => { L.cityStreetsD += 'M482 ' + y + 'H706'; });
    L.cityShadowD = '';
    for (let j = 0; j < 3; j++) {
      let fs = '', fe = '', fr = '', fi = '', fw = '';
      for (let i = 0; i < 4; i++) {
        const x = CX0 + i * CW + Math.round(crnd() * 4), y = CY0 + j * CH + Math.round(crnd() * 4);
        const w = BW - Math.round(crnd() * 6), d = BD - Math.round(crnd() * 4);
        const dx = i - 1.5, dy = j - 1; const h = Math.round(34 + 78 * Math.exp(-(dx * dx * 0.55 + dy * dy * 0.9)) + crnd() * 14);
        const ox = -0.15 * h, oy = -0.28 * h, sx = 0.35 * h, sy = 0.25 * h;
        L.cityShadowD += poly([[x, y], [x + w, y], [x + w + sx, y + sy], [x + w + sx, y + d + sy], [x + sx, y + d + sy], [x, y + d]], true);
        fs += poly([[x, y + d], [x + w, y + d], [x + w + ox, y + d + oy], [x + ox, y + d + oy]], true);
        fe += poly([[x + w, y], [x + w, y + d], [x + w + ox, y + d + oy], [x + w + ox, y + oy]], true);
        fr += rect(r1(x + ox), r1(y + oy), w, d);
        if (h > 70) fi += rect(r1(x + ox + 7), r1(y + oy + 7), w - 14, d - 14);
        const n = Math.max(2, Math.floor(h / 13));
        for (let k = 1; k < n; k++) {
          const t = k / n;
          fw += 'M' + r1(x + ox * t + 2) + ' ' + r1(y + d + oy * t) + 'H' + r1(x + w + ox * t - 2);
          fw += 'M' + r1(x + w + ox * t) + ' ' + r1(y + oy * t + 2) + 'V' + r1(y + d + oy * t - 2);
        }
      }
      L['cs' + j] = fs; L['ce' + j] = fe; L['cr' + j] = fr; L['ci' + j] = fi; L['cw' + j] = fw;
    }
    L.riverD = poly(RP, false); L.roadD = poly(R, true); L.bridgeD = bridgeD;

    return { L, trees, posAt, mpu, lap: LAP };
  }


  // Commun à tous les parcours : chemins → Path2D (une seule fois), arbres rangés par cases
  function finalizeWorld(raw) {
    const { L, trees, posAt } = raw;
    const r1 = (n) => Math.round(n * 10) / 10;
    const circ = (x, y, r) => 'M' + r1(x - r) + ' ' + r1(y) + 'a' + r1(r) + ' ' + r1(r) + ' 0 1 0 ' + r1(2 * r) + ' 0a' + r1(r) + ' ' + r1(r) + ' 0 1 0 ' + r1(-2 * r) + ' 0';
    // chemins → Path2D (une seule fois)
    const P2 = {}; for (const k of Object.keys(L)) P2[k] = new Path2D(L[k] || 'M0 0');
    // arbres rangés par cases de 200 unités
    const CELL = 200, cells = new Map();
    trees.forEach((t) => {
      const key = Math.floor(t.x / CELL) + ',' + Math.floor(t.y / CELL);
      let c = cells.get(key);
      if (!c) { c = { shadow: '', pine: '', leaf: '', pineHi: '', leafHi: '' }; cells.set(key, c); }
      c.shadow += circ(t.x + 3, t.y + 4, t.r);
      if (t.pine) { c.pine += circ(t.x, t.y, t.r); c.pineHi += circ(t.x - t.r * 0.2, t.y - t.r * 0.25, t.r * 0.55); }
      else { c.leaf += circ(t.x, t.y, t.r); c.leafHi += circ(t.x - t.r * 0.25, t.y - t.r * 0.3, t.r * 0.6); }
    });
    const treeCells = new Map();
    cells.forEach((c, k) => { const o = {}; for (const n of Object.keys(c)) o[n] = new Path2D(c[n] || 'M0 0'); treeCells.set(k, o); });
    // arbres de la minicarte : un seul chemin par couleur
    let mPine = '', mLeaf = '', mLeafHi = '';
    trees.forEach((t) => { if (t.pine) mPine += circ(t.x, t.y, t.r); else { mLeaf += circ(t.x, t.y, t.r); mLeafHi += circ(t.x - t.r * 0.25, t.y - t.r * 0.3, t.r * 0.6); } });
    P2.mPine = new Path2D(mPine); P2.mLeaf = new Path2D(mLeaf); P2.mLeafHi = new Path2D(mLeafHi);

    return Object.assign({}, raw, { P: P2, treeCells, CELL, start: posAt(0) });
  }
  // Boucle Lac-Royal (10 km) : grand lac, rivière, ville, massif montagneux, dénivelé
  function buildLacRoyal() {
    const LAPM = 10000;
    const r1 = (n) => Math.round(n * 10) / 10;
    let seed = 11;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
    const cr = (pts, closed, per) => {
      const n = pts.length, out = []; const cnt = closed ? n : n - 1;
      for (let i = 0; i < cnt; i++) {
        const p1 = pts[i], p0 = closed ? pts[(i - 1 + n) % n] : pts[Math.max(i - 1, 0)];
        const p2 = closed ? pts[(i + 1) % n] : pts[i + 1], p3 = closed ? pts[(i + 2) % n] : pts[Math.min(i + 2, n - 1)];
        for (let k = 0; k < per; k++) {
          const t = k / per, t2 = t * t, t3 = t2 * t;
          out.push([
            0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
            0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
          ]);
        }
      }
      if (!closed) out.push(pts[n - 1]);
      return out;
    };
    const poly = (pts, close) => 'M' + pts.map((p) => r1(p[0]) + ' ' + r1(p[1])).join('L') + (close ? 'Z' : '');
    const circ = (x, y, r) => 'M' + r1(x - r) + ' ' + r1(y) + 'a' + r1(r) + ' ' + r1(r) + ' 0 1 0 ' + r1(2 * r) + ' 0a' + r1(r) + ' ' + r1(r) + ' 0 1 0 ' + r1(-2 * r) + ' 0';
    const rect = (x, y, w, h) => 'M' + x + ' ' + y + 'h' + w + 'v' + h + 'h' + (-w) + 'Z';
    const blobFs = (n) => { const a = []; for (let i = 0; i < n; i++) a.push(0.86 + rnd() * 0.28); return a; };
    const blob = (cx, cy, rx, ry, fs, sc) => poly(cr(fs.map((f, i) => { const a = (i / fs.length) * Math.PI * 2; return [cx + Math.cos(a) * rx * f * sc, cy + Math.sin(a) * ry * f * sc]; }), true, 6), true);
    const L = {};

    // tracé
    const ctrl = [[520,1640],[900,1700],[1300,1640],[1650,1720],[2050,1660],[2420,1520],[2560,1220],[2330,1000],[1980,1080],[1790,900],[1980,640],[2350,520],[2300,260],[1900,190],[1520,320],[1560,600],[1260,790],[900,620],[640,360],[330,300],[190,560],[380,800],[660,930],[470,1150],[260,1330],[300,1560]];
    const R = cr(ctrl, true, 24); const N = R.length; const cum = [0];
    for (let i = 1; i <= N; i++) { const a = R[i - 1], b = R[i % N]; cum.push(cum[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1])); }
    const mpu = LAPM / cum[N];
    const posAt = (m) => {
      const u = ((((m % LAPM) + LAPM) % LAPM) / mpu);
      let lo = 0, hi = N;
      while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (cum[mid] <= u) lo = mid; else hi = mid; }
      const a = R[lo], b = R[(lo + 1) % N]; const f = (u - cum[lo]) / ((cum[lo + 1] - cum[lo]) || 1);
      return { x: a[0] + (b[0] - a[0]) * f, y: a[1] + (b[1] - a[1]) * f, ang: Math.atan2(b[1] - a[1], b[0] - a[0]) };
    };

    // rivière, ponts
    const RP = cr([[1740,-90],[1730,100],[1700,255],[1735,420],[1690,600],[1640,760],[1560,900],[1500,1030],[1470,1150]], false, 24);
    const dRiver = (x, y) => { let m = 1e9; for (let i = 0; i < RP.length; i++) { const d = Math.hypot(RP[i][0] - x, RP[i][1] - y); if (d < m) m = d; } return m; };
    const dRoute = (x, y) => { let m = 1e9; for (let i = 0; i < N; i++) { const d = Math.hypot(R[i][0] - x, R[i][1] - y); if (d < m) m = d; } return m; };
    const flag = R.map((p) => dRiver(p[0], p[1]) < 24);
    let bridgeD = '';
    for (let i = 0; i < N; i++) {
      if (flag[i] && !flag[(i - 1 + N) % N]) {
        let j = i; while (flag[(j + 1) % N] && j - i < N) j++;
        const seq = []; for (let k = i - 3; k <= j + 3; k++) seq.push(R[((k % N) + N) % N]);
        bridgeD += poly(seq, false);
      }
    }

    // lac (berges qui frôlent la route aux km 1 ; 3,5 et 6,5)
    blobFs(14); // garde la même suite aléatoire que la maquette
    const LK = [[1270,860],[1400,900],[1540,950],[1680,1010],[1800,1070],[1830,1130],[1790,1200],[1700,1260],[1640,1360],[1580,1470],[1520,1550],[1400,1585],[1290,1575],[1230,1480],[1185,1370],[1190,1260],[1170,1150],[1190,1040],[1220,940]];
    const LP = cr(LK, true, 10);
    const sm = (t) => t * t * (3 - 2 * t);
    const inPoly = (Pp, x, y) => { let c = false; for (let i = 0, n = Pp.length; i < n; i++) { const a = Pp[i], b = Pp[(i + 1) % n]; if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
    [1000, 3500, 6500].forEach((mm) => {
      const Pq = posAt(mm); let k = 0, bd = 1e9;
      LP.forEach((q, i) => { const d = Math.hypot(q[0] - Pq.x, q[1] - Pq.y); if (d < bd) { bd = d; k = i; } });
      const q = [LP[k][0], LP[k][1]], mv = (bd - 14) - 20, ux = (Pq.x - q[0]) / bd, uy = (Pq.y - q[1]) / bd;
      LP.forEach((p) => { const dd = Math.hypot(p[0] - q[0], p[1] - q[1]); if (dd < 190) { const w = sm(1 - dd / 190); p[0] += ux * mv * w; p[1] += uy * mv * w; } });
    });
    const lkc = [LP.reduce((a, q) => a + q[0], 0) / LP.length, LP.reduce((a, q) => a + q[1], 0) / LP.length];
    for (let it = 0; it < 4; it++) {
      LP.forEach((p) => {
        const dx = p[0] - lkc[0], dy = p[1] - lkc[1], l = Math.hypot(dx, dy) || 1;
        const sx = p[0] + 14 * dx / l, sy = p[1] + 14 * dy / l;
        let bj = 0, bdd = 1e9;
        for (let j = 0; j < N; j++) { const d = Math.hypot(R[j][0] - sx, R[j][1] - sy); if (d < bdd) { bdd = d; bj = j; } }
        if (bdd < 19) { const ax = (sx - R[bj][0]) / (bdd || 1), ay = (sy - R[bj][1]) / (bdd || 1); p[0] += ax * (19 - bdd); p[1] += ay * (19 - bdd); }
      });
    }
    let mouth = RP[RP.length - 1];
    for (let i = 0; i < RP.length; i++) { if (inPoly(LP, RP[i][0], RP[i][1])) { mouth = RP[i]; break; } }
    const LSH = LP.map((q) => {
      const dx = q[0] - lkc[0], dy = q[1] - lkc[1], l = Math.hypot(dx, dy) || 1;
      const off = 14 * sm(Math.min(1, Math.hypot(q[0] - mouth[0], q[1] - mouth[1]) / 110));
      return [q[0] + off * dx / l, q[1] + off * dy / l];
    });
    L.lakeShoreD = poly(LSH, true); L.lakeD = poly(LP, true);
    L.lakeDeepD = poly(LP.map((q) => [lkc[0] + (q[0] - lkc[0]) * 0.62 - 20, lkc[1] + (q[1] - lkc[1]) * 0.62 - 10]), true);
    const nearPoly = (Pp, x, y, m) => { for (let i = 0; i < Pp.length; i++) { if (Math.hypot(Pp[i][0] - x, Pp[i][1] - y) < m) return true; } return false; };
    L.fieldD = poly(cr([[780,1070],[900,1030],[1030,1070],[1060,1180],[1000,1280],[860,1290],[760,1210]], true, 8), true);
    const meadows = [[1000,1100,330,230],[1700,1250,250,170],[2250,800,300,180],[800,1500,300,130],[1500,400,260,150],[400,1000,200,140],[2000,1600,260,100],[1200,100,300,120]];
    L.meadowD = ''; meadows.forEach((m) => { L.meadowD += blob(m[0], m[1], m[2], m[3], blobFs(10), 1); });
    L.floorD = ''; [[200,1800,250,140],[2600,1800,260,150],[2650,300,220,170],[1000,250,200,130],[300,700,150,120]].forEach((m) => { L.floorD += blob(m[0], m[1], m[2], m[3], blobFs(9), 1); });

    // maisons
    const houses = [];
    [575, 640, 715, 780].forEach((x) => { [1330, 1390, 1450, 1510].forEach((y) => { if (rnd() > 0.18) houses.push([x, y, 34, 26]); }); });
    [[860,960,34,26],[905,962,30,24],[950,975,30,24]].forEach((h) => houses.push(h));
    L.houseShadowD = ''; L.ridgeD = ''; const roofs = ['', '', '', ''];
    houses.forEach((h, i) => { L.houseShadowD += rect(h[0] + 5, h[1] + 6, h[2], h[3]); roofs[i % 4] += rect(h[0], h[1], h[2], h[3]); L.ridgeD += 'M' + r1(h[0] + h[2] / 2) + ' ' + (h[1] + 2) + 'v' + (h[3] - 4); });
    [L.roofAD, L.roofBD, L.roofCD, L.roofDD] = roofs;
    L.lanesD = 'M695 1330L695 1662'; [1343, 1403, 1463, 1523].forEach((y) => { L.lanesD += 'M565 ' + y + 'L830 ' + y; }); L.lanesD += 'M905 990L905 1030';
    L.tentBlueD = ''; L.tentWhiteD = ''; L.tentShadowD = '';
    for (let i = 0; i < 6; i++) { const x = 570 + i * 22; L.tentShadowD += rect(x + 3, 1696, 20, 18); if (i % 2 === 0) L.tentBlueD += rect(x, 1690, 20, 18); else L.tentWhiteD += rect(x, 1690, 20, 18); }

    // ligne de départ
    const A = R[0], B = R[1]; const ta = Math.atan2(B[1] - A[1], B[0] - A[0]);
    const tx = Math.cos(ta), ty = Math.sin(ta), nx = -ty, ny = tx;
    const P = (u, v) => [A[0] + tx * u + nx * v, A[1] + ty * u + ny * v];
    const quad = (u0, u1, v0, v1) => poly([P(u0, v0), P(u1, v0), P(u1, v1), P(u0, v1)], true);
    L.startWhiteD = quad(-3.5, 3.5, -10.5, 10.5); L.startBlackD = '';
    for (let ci = 0; ci < 2; ci++) for (let cj = 0; cj < 6; cj++) if ((ci + cj) % 2 === 0) L.startBlackD += quad(-3.5 + ci * 3.5, -3.5 + (ci + 1) * 3.5, -10.5 + cj * 3.5, -10.5 + (cj + 1) * 3.5);
    const pl = P(0, -16), pr = P(0, 16);
    L.postsD = circ(pl[0], pl[1], 4) + circ(pr[0], pr[1], 4);
    L.pennantD = poly([P(-2, -19), P(-2, -27), P(8, -23)], true) + poly([P(-2, 19), P(-2, 27), P(8, 23)], true);

    // arbres
    const inE = (x, y, cx, cy, rx, ry) => ((x - cx) * (x - cx)) / (rx * rx) + ((y - cy) * (y - cy)) / (ry * ry) < 1;
    const blocked = (x, y, r) => {
      if (x > 1100 && x < 1920 && y > 780 && y < 1660 && (inPoly(LSH, x, y) || nearPoly(LSH, x, y, r + 20))) return true;
      if (inE(x, y, 2250, 815, 220 + r, 165 + r)) return true;
      if (x > 740 - r && x < 1100 + r && y > 1000 - r && y < 1320 + r) return true;
      if (x > 540 - r && x < 840 + r && y > 1310 - r && y < 1560 + r) return true;
      if (x > 670 - r && x < 720 + r && y > 1540 && y < 1665) return true;
      if (x > 560 - r && x < 710 + r && y > 1680 - r && y < 1720 + r) return true;
      if (x > 2000 - r && x < 2300 + r && y > 1170 - r && y < 1420 + r) return true;
      for (let i = 0; i < houses.length; i++) { const h = houses[i]; if (x > h[0] - r - 6 && x < h[0] + h[2] + r + 6 && y > h[1] - r - 6 && y < h[1] + h[3] + r + 6) return true; }
      if (dRoute(x, y) < r + 17) return true;
      if (dRiver(x, y) < r + 28) return true;
      return false;
    };
    const trees = [];
    for (let k = 0; k < 24000 && trees.length < 3800; k++) {
      const x = -120 + rnd() * 3040, y = -120 + rnd() * 2240;
      const dens = Math.sin(x / 240 + 1.3) * Math.cos(y / 210 + 0.4) + 0.55 * Math.sin((x + y) / 150) + 0.35 * Math.cos((x - 1.3 * y) / 120);
      if (dens < -0.5 && rnd() > 0.07) continue;
      let inM = false; for (let i = 0; i < meadows.length; i++) if (inE(x, y, meadows[i][0], meadows[i][1], meadows[i][2], meadows[i][3])) inM = true;
      if (inM && rnd() < 0.9) continue;
      const pine = rnd() < 0.4; const r = pine ? 6 + rnd() * 3 : 7.5 + rnd() * 5;
      if (blocked(x, y, r)) continue;
      trees.push({ x, y, r, pine });
    }

    // ville (poche intérieure, vers le km 3)
    let cs = 7; const crnd = () => { cs = (cs * 16807) % 2147483647; return (cs - 1) / 2147483646; };
    const COX = 1535, COY = 1000, CX0 = 490 + COX, CY0 = 232 + COY, CW = 57, CH = 58, BW = 34, BD = 30;
    const cx0 = 482 + COX, cx1 = 706 + COX, cy0 = 224 + COY, cy1 = 392 + COY;
    L.cityGroundD = 'M' + (cx0 + 10) + ' ' + cy0 + 'H' + (cx1 - 10) + 'Q' + cx1 + ' ' + cy0 + ' ' + cx1 + ' ' + (cy0 + 10) + 'V' + (cy1 - 10) + 'Q' + cx1 + ' ' + cy1 + ' ' + (cx1 - 10) + ' ' + cy1 + 'H' + (cx0 + 10) + 'Q' + cx0 + ' ' + cy1 + ' ' + cx0 + ' ' + (cy1 - 10) + 'V' + (cy0 + 10) + 'Q' + cx0 + ' ' + cy0 + ' ' + (cx0 + 10) + ' ' + cy0 + 'Z';
    L.cityStreetsD = ''; [535, 592, 649].forEach((x) => { L.cityStreetsD += 'M' + (x + COX) + ' ' + cy0 + 'V' + cy1; }); [276, 334].forEach((y) => { L.cityStreetsD += 'M' + cx0 + ' ' + (y + COY) + 'H' + cx1; });
    L.cityShadowD = '';
    for (let j = 0; j < 3; j++) {
      let fs = '', fe = '', fr = '', fi = '', fw = '';
      for (let i = 0; i < 4; i++) {
        const x = CX0 + i * CW + Math.round(crnd() * 4), y = CY0 + j * CH + Math.round(crnd() * 4);
        const w = BW - Math.round(crnd() * 6), d = BD - Math.round(crnd() * 4);
        const dx = i - 1.5, dy = j - 1; const h = Math.round(34 + 78 * Math.exp(-(dx * dx * 0.55 + dy * dy * 0.9)) + crnd() * 14);
        const ox = -0.15 * h, oy = -0.28 * h, sx = 0.35 * h, sy = 0.25 * h;
        L.cityShadowD += poly([[x, y], [x + w, y], [x + w + sx, y + sy], [x + w + sx, y + d + sy], [x + sx, y + d + sy], [x, y + d]], true);
        fs += poly([[x, y + d], [x + w, y + d], [x + w + ox, y + d + oy], [x + ox, y + d + oy]], true);
        fe += poly([[x + w, y], [x + w, y + d], [x + w + ox, y + d + oy], [x + w + ox, y + oy]], true);
        fr += rect(r1(x + ox), r1(y + oy), w, d);
        if (h > 70) fi += rect(r1(x + ox + 7), r1(y + oy + 7), w - 14, d - 14);
        const n = Math.max(2, Math.floor(h / 13));
        for (let k = 1; k < n; k++) {
          const t = k / n;
          fw += 'M' + r1(x + ox * t + 2) + ' ' + r1(y + d + oy * t) + 'H' + r1(x + w + ox * t - 2);
          fw += 'M' + r1(x + w + ox * t) + ' ' + r1(y + oy * t + 2) + 'V' + r1(y + d + oy * t - 2);
        }
      }
      L['cs' + j] = fs; L['ce' + j] = fe; L['cr' + j] = fr; L['ci' + j] = fi; L['cw' + j] = fw;
    }

    // montagnes
    const MT = [[2170,790,55,80],[2260,785,62,92],[2350,800,52,74],[2120,850,58,78],[2215,845,70,100],[2315,855,60,84],[2395,860,45,62],[2160,910,52,64],[2255,905,60,74],[2345,915,52,60]];
    const hull = (pts) => {
      const q = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
      const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
      const lo = []; q.forEach((t) => { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], t) <= 0) lo.pop(); lo.push(t); });
      const up = []; for (let i = q.length - 1; i >= 0; i--) { const t = q[i]; while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], t) <= 0) up.pop(); up.push(t); }
      lo.pop(); up.pop(); return lo.concat(up);
    };
    const mtBasePts = [];
    for (let a = 0; a < 12; a++) { const an = a / 12 * Math.PI * 2, f = 1 + 0.08 * Math.sin(3 * an + 0.7); mtBasePts.push([2250 + Math.cos(an) * 200 * f, 845 + Math.sin(an) * 100 * f]); }
    L.mtBase = poly(cr(mtBasePts, true, 6), true); L.mtShadow = '';
    for (let r = 0; r < 3; r++) { L['ml' + r] = ''; L['md' + r] = ''; L['ms' + r] = ''; }
    MT.forEach((m) => {
      const cx = m[0], cy = m[1], w = m[2], h = m[3] * 1.3; const row = cy < 820 ? 0 : cy < 880 ? 1 : 2;
      const S = [[cx - w, cy], [cx - 0.55 * w, cy - 0.42 * h], [cx - 0.3 * w, cy - 0.5 * h], [cx, cy - h], [cx + 0.28 * w, cy - 0.55 * h], [cx + 0.5 * w, cy - 0.5 * h], [cx + w, cy], [cx + 0.6 * w, cy + 0.12 * w], [cx, cy + 0.18 * w], [cx - 0.6 * w, cy + 0.12 * w]];
      const rg = [cx - 0.04 * w, cy - 0.4 * h];
      L.mtShadow += poly(hull(S.concat(S.map((t) => [t[0] + 0.5 * h, t[1] + 0.2 * h]))), true);
      L['ml' + row] += poly([S[0], S[1], S[2], S[3], rg, S[8], S[9]], true);
      L['md' + row] += poly([S[3], S[4], S[5], S[6], S[7], S[8], rg], true);
      L['ms' + row] += poly([[cx, cy - h], [cx + 0.174 * w, cy - 0.72 * h], [cx + 0.07 * w, cy - 0.76 * h], [cx - 0.02 * w, cy - 0.67 * h], [cx - 0.1 * w, cy - 0.75 * h], [cx - 0.168 * w, cy - 0.72 * h]], true);
    });

    // dénivelé (m) selon la fraction du tour
    const EPX = [[124,53],[130,49.6],[165,49.6],[210,47],[260,43],[300,39],[320,38.6],[348,29],[400,27.6],[450,24],[515,18],[640,18],[668,24],[685,20.5],[705,18],[733,13.4],[805,15.7],[815,13.4],[830,15],[850,14],[862,12.6],[880,12.6],[900,16.5],[927,19.7],[947,24],[975,18],[1115,18],[1160,22],[1240,28],[1287,28.5],[1316,38.6],[1342,40],[1375,43.3],[1470,49.6],[1500,48.8],[1510.7,53],[1582,53]];
    const EP = EPX.map((q) => [(q[0] - 124) / 1458, q[1]]);
    const elev = (f) => {
      const ff = Math.min(1, Math.max(0, f));
      for (let i = 1; i < EP.length; i++) if (ff <= EP[i][0]) { const a = EP[i - 1], b = EP[i]; return a[1] + (b[1] - a[1]) * ((ff - a[0]) / ((b[0] - a[0]) || 1)); }
      return EP[EP.length - 1][1];
    };

    L.riverD = poly(RP, false); L.roadD = poly(R, true); L.bridgeD = bridgeD;
    return { L, trees, posAt, mpu, lap: LAPM, elev };
  }

  // ---------------------------------------------------------------- parcours disponibles
  const COURSES = {
    valdespins: {
      id: 'valdespins', name: 'Boucle Val-des-Pins', km: 5, lap: 5000, build: buildValDesPins,
      bg: [-300, -300, 2600, 2200], vb: { x: -77.5, y: 28, w: 2075, h: 1504 },
      labels: [['VAL-DES-PINS', 711, 946], ['VILLE-HAUTE', 581, 147]], kms: [1, 2, 3, 4],
      mini: { river: [52, 40], road: [38, 26], bridge: [40, 26] },
    },
    lacroyal: {
      id: 'lacroyal', name: 'Boucle Lac-Royal', km: 10, lap: 10000, build: buildLacRoyal,
      bg: [-600, -600, 4000, 3200], vb: { x: 60, y: 130, w: 2640, h: 1650 },
      labels: [['VAL-DES-PINS', 680, 1245], ['VILLE-HAUTE', 2132, 1047]], kms: [2, 4, 6, 8],
      mini: { river: [64, 50], road: [46, 32], bridge: [50, 32] },
    },
  };
  const getCourse = (id) => COURSES[id] || COURSES.valdespins;
  const WORLDS = {};
  const world = (id) => { const c = getCourse(id); return WORLDS[c.id] || (WORLDS[c.id] = finalizeWorld(Object.assign({ course: c }, c.build()))); };
  // altitude (m) et pente (%) à une distance donnée, si le parcours a du dénivelé
  function elevAt(id, dist) {
    const c = getCourse(id), W = world(id); if (!W.elev) return null;
    const f = (((dist % c.lap) + c.lap) % c.lap) / c.lap;
    const f0 = Math.max(0, f - 0.01), f1 = Math.min(1, f + 0.01);
    return { alt: W.elev(f), grade: ((W.elev(f1) - W.elev(f0)) / ((f1 - f0) * c.lap)) * 100, frac: f };
  }

  // motif « champ de maïs »
  let cornPat = null;
  function corn(ctx) {
    if (cornPat) return cornPat;
    const c = document.createElement('canvas'); c.width = c.height = 14;
    const g = c.getContext('2d'); g.fillStyle = '#86ad55'; g.fillRect(0, 0, 14, 14); g.fillStyle = '#c1664a'; g.fillRect(0, 0, 14, 5.5);
    cornPat = ctx.createPattern(c, 'repeat');
    try { cornPat.setTransform(new DOMMatrix().rotate(32)); } catch (e) { /* ancien navigateur : motif droit */ }
    return cornPat;
  }

  // ---------------------------------------------------------------- dessin du décor
  function fill(ctx, p, color, alpha) { ctx.globalAlpha = alpha == null ? 1 : alpha; ctx.fillStyle = color; ctx.fill(p); }
  function stroke(ctx, p, color, w, opts) {
    opts = opts || {}; ctx.globalAlpha = opts.a == null ? 1 : opts.a; ctx.strokeStyle = color; ctx.lineWidth = w;
    ctx.lineCap = opts.cap || 'round'; ctx.lineJoin = 'round'; ctx.setLineDash(opts.dash || []); ctx.stroke(p);
  }
  // décor de la grande carte ; bounds = zone du monde à dessiner (pour les arbres)
  function drawMountains(ctx, P) {
    if (!P.mtBase) return;
    fill(ctx, P.mtBase, '#7e8667', 0.85); fill(ctx, P.mtShadow, '#0e1a1a', 0.28);
    for (let r = 0; r < 3; r++) { fill(ctx, P['ml' + r], '#a3a28a'); fill(ctx, P['md' + r], '#68695a'); fill(ctx, P['ms' + r], '#f4f7f9'); }
    ctx.globalAlpha = 1;
  }
  function drawMain(ctx, bounds, W) {
    const P = W.P, bg = W.course.bg;
    ctx.fillStyle = '#7fa55a'; ctx.globalAlpha = 1; ctx.fillRect(bg[0], bg[1], bg[2], bg[3]);
    fill(ctx, P.meadowD, '#8fb766'); fill(ctx, P.floorD, '#6c944c', 0.5);
    ctx.globalAlpha = 1; ctx.fillStyle = corn(ctx); ctx.fill(P.fieldD); stroke(ctx, P.fieldD, '#a9c27a', 3);
    stroke(ctx, P.lanesD, '#d9c9a0', 7);
    stroke(ctx, P.riverD, '#d6c08f', 48); stroke(ctx, P.riverD, '#5b94c8', 36); stroke(ctx, P.riverD, '#7fb0da', 16, { a: 0.5 });
    fill(ctx, P.lakeShoreD, '#d6c08f'); fill(ctx, P.lakeD, '#5b94c8'); fill(ctx, P.lakeDeepD, '#3f78b0', 0.5);
    stroke(ctx, P.roadD, '#f1ece0', 25); stroke(ctx, P.roadD, '#4b4843', 21);
    stroke(ctx, P.bridgeD, '#8d8374', 30, { cap: 'butt' }); stroke(ctx, P.bridgeD, '#55514a', 21, { cap: 'butt' });
    stroke(ctx, P.roadD, '#e6b83f', 1.8, { cap: 'butt', dash: [9, 8] });
    fill(ctx, P.startWhiteD, '#ffffff'); fill(ctx, P.startBlackD, '#14171c'); fill(ctx, P.postsD, '#14171c'); fill(ctx, P.pennantD, '#1d6abf');
    fill(ctx, P.tentShadowD, '#10200f', 0.28); fill(ctx, P.tentBlueD, '#1d6abf'); fill(ctx, P.tentWhiteD, '#f4f1ea');
    // arbres des cases visibles seulement
    const cellsIn = [];
    const c0 = Math.floor((bounds.x0 - 20) / W.CELL), c1 = Math.floor((bounds.x1 + 20) / W.CELL);
    const r0 = Math.floor((bounds.y0 - 20) / W.CELL), rr1 = Math.floor((bounds.y1 + 20) / W.CELL);
    for (let cx = c0; cx <= c1; cx++) for (let cy = r0; cy <= rr1; cy++) { const c = W.treeCells.get(cx + ',' + cy); if (c) cellsIn.push(c); }
    cellsIn.forEach((c) => fill(ctx, c.shadow, '#12260f', 0.3));
    cellsIn.forEach((c) => { fill(ctx, c.pine, '#2f5a2d'); stroke(ctx, c.pine, '#21431f', 0.9); });
    cellsIn.forEach((c) => { fill(ctx, c.leaf, '#5f8f3d'); stroke(ctx, c.leaf, '#3d6a28', 0.9); });
    cellsIn.forEach((c) => fill(ctx, c.pineHi, '#47793a'));
    cellsIn.forEach((c) => fill(ctx, c.leafHi, '#86b556'));
    fill(ctx, P.houseShadowD, '#10200f', 0.28);
    fill(ctx, P.roofAD, '#b5523b'); fill(ctx, P.roofBD, '#43556b'); fill(ctx, P.roofCD, '#c9953d'); fill(ctx, P.roofDD, '#1d6abf');
    stroke(ctx, P.ridgeD, '#ffffff', 1.6, { a: 0.35, cap: 'butt' });
    fill(ctx, P.cityGroundD, '#d3cfc3'); stroke(ctx, P.cityGroundD, '#b8b3a5', 3);
    stroke(ctx, P.cityStreetsD, '#8d897f', 9, { cap: 'butt' }); stroke(ctx, P.cityStreetsD, '#f1ece0', 1.2, { a: 0.7, cap: 'butt', dash: [6, 6] });
    fill(ctx, P.cityShadowD, '#0e1a24', 0.3);
    for (let j = 0; j < 3; j++) {
      fill(ctx, P['cs' + j], '#5f6b79'); fill(ctx, P['ce' + j], '#8896a6');
      stroke(ctx, P['cw' + j], '#ffffff', 1.4, { a: 0.3, cap: 'butt', dash: [3, 2.5] });
      fill(ctx, P['cr' + j], '#c9d2dc'); fill(ctx, P['ci' + j], '#97a4b3');
    }
    drawMountains(ctx, P);
    ctx.globalAlpha = 1; ctx.setLineDash([]);
  }
  function drawMini(ctx, W) {
    const P = W.P, c = W.course, bg = c.bg;
    ctx.fillStyle = '#7fa55a'; ctx.fillRect(bg[0], bg[1], bg[2], bg[3]);
    fill(ctx, P.meadowD, '#8fb766'); fill(ctx, P.floorD, '#6c944c', 0.5);
    ctx.globalAlpha = 1; ctx.fillStyle = corn(ctx); ctx.fill(P.fieldD); stroke(ctx, P.fieldD, '#a9c27a', 5);
    stroke(ctx, P.lanesD, '#d9c9a0', 9);
    stroke(ctx, P.riverD, '#d6c08f', c.mini.river[0]); stroke(ctx, P.riverD, '#5b94c8', c.mini.river[1]);
    fill(ctx, P.lakeShoreD, '#d6c08f'); fill(ctx, P.lakeD, '#5b94c8'); fill(ctx, P.lakeDeepD, '#3f78b0', 0.5);
    fill(ctx, P.mPine, '#2f5a2d'); fill(ctx, P.mLeaf, '#5f8f3d'); fill(ctx, P.mLeafHi, '#86b556');
    fill(ctx, P.houseShadowD, '#10200f', 0.28);
    fill(ctx, P.roofAD, '#b5523b'); fill(ctx, P.roofBD, '#43556b'); fill(ctx, P.roofCD, '#c9953d'); fill(ctx, P.roofDD, '#1d6abf');
    fill(ctx, P.cityGroundD, '#d3cfc3'); stroke(ctx, P.cityStreetsD, '#8d897f', 9, { cap: 'butt' }); fill(ctx, P.cityShadowD, '#0e1a24', 0.3);
    for (let j = 0; j < 3; j++) { fill(ctx, P['cs' + j], '#5f6b79'); fill(ctx, P['ce' + j], '#8896a6'); fill(ctx, P['cr' + j], '#c9d2dc'); fill(ctx, P['ci' + j], '#97a4b3'); }
    drawMountains(ctx, P);
    stroke(ctx, P.roadD, '#ffffff', c.mini.road[0]); stroke(ctx, P.roadD, '#2b2f36', c.mini.road[1]);
    stroke(ctx, P.bridgeD, '#8d8374', c.mini.bridge[0], { cap: 'butt' }); stroke(ctx, P.bridgeD, '#2b2f36', c.mini.bridge[1], { cap: 'butt' });
    ctx.globalAlpha = 1;
  }

  // ---------------------------------------------------------------- coureurs
  function hashStr(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  function colorFor(name) { let h = hashStr(String(name)) % 360; if (h > 190 && h < 240) h = (h + 60) % 360; return `hsl(${h}, 62%, 40%)`; }
  const laneFor = (id) => [0, -6.5, 6.5][hashStr(String(id)) % 3];
  const initials = (name) => { const p = String(name || '?').trim().split(/\s+/); return ((p[0] || '?').charAt(0) + (p[1] ? p[1].charAt(0) : '')).toUpperCase(); };

  // Vitesse sur le plat (km/h) : P = (Crr·m·g + ½·ρ·CdA·v²)·v, résolu par Newton
  function speedFromPower(P, mass, gradePct) {
    const m = mass || 83, g = 9.81, crr = 0.004, rho = 1.2, cda = 0.32;
    const th = Math.atan((gradePct || 0) / 100);
    const a = 0.5 * rho * cda, b = crr * m * g * Math.cos(th) + m * g * Math.sin(th);
    if (!(P > 0)) return b < 0 ? Math.min(Math.sqrt(-b / a), 22) * 3.6 : 0; // roue libre en descente
    // une seule vitesse positive solution (f(0) = -P < 0) : recherche par dichotomie, robuste en montée comme en descente
    let lo = 0, hi = 40;
    for (let i = 0; i < 40; i++) { const v = (lo + hi) / 2; if (a * v * v * v + b * v - P > 0) hi = v; else lo = v; }
    return Math.min((lo + hi) / 2, 25) * 3.6;
  }

  // Position affichée lissée : on extrapole avec la vitesse entre deux mises à jour
  function Smoother() { this.map = new Map(); }
  Smoother.prototype.update = function (list, moving, now) {
    const seen = new Set();
    list.forEach((r) => {
      seen.add(r.id);
      const age = Math.min(Math.max((now - r.at) / 1000, 0), 2.5);
      const target = r.dist + (moving ? (r.speed / 3.6) * age : 0);
      let s = this.map.get(r.id);
      if (!s || Math.abs(target - s.d) > 80) { s = { d: target }; this.map.set(r.id, s); }
      s.target = target; s.r = r;
    });
    for (const k of this.map.keys()) if (!seen.has(k)) this.map.delete(k);
  };
  Smoother.prototype.step = function (dt) {
    this.map.forEach((s) => { s.d += (s.target - s.d) * Math.min(1, dt * 6); });
  };

  // ---------------------------------------------------------------- grande carte
  const TILE = 512;
  function CourseView(canvas, opts) {
    opts = opts || {};
    this.cv = canvas; this.ctx = canvas.getContext('2d', { alpha: false });
    this.baseZoom = opts.zoom || 2.2; this.labels = opts.labels || 'me';
    this.tiles = new Map(); this.queue = [];
    this.smooth = new Smoother(); this.riders = []; this.moving = false; this.follow = null;
    this.cam = null; this.last = 0; this.running = false; this.course = opts.course || 'valdespins';
    this._ro = new ResizeObserver(() => this.resize()); this._ro.observe(canvas);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) this.last = 0; });
  }
  CourseView.prototype.resize = function () {
    const r = this.cv.getBoundingClientRect(); if (!r.width || !r.height) return;
    this.dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    this.w = r.width; this.h = r.height;
    this.cv.width = Math.round(r.width * this.dpr); this.cv.height = Math.round(r.height * this.dpr);
    const z = this.baseZoom * Math.min(1.2, Math.max(0.55, Math.min(r.width / 1200, r.height / 900) * 1.05));
    if (z !== this.z) { this.z = z; this.tiles.clear(); this.queue = []; }
  };
  CourseView.prototype.setCourse = function (id) {
    if (getCourse(id).id === this.course) return;
    this.course = getCourse(id).id; this.tiles.clear(); this.cam = null; this.smooth = new Smoother();
  };
  CourseView.prototype.setRiders = function (list, moving, follow) {
    this.riders = list; this.moving = !!moving; if (follow !== undefined) this.follow = follow;
    this.smooth.update(list, this.moving, performance.now());
  };
  CourseView.prototype.start = function () {
    if (this.running) return; this.running = true;
    const loop = (t) => { if (!this.running) return; this.frame(t); this._raf = requestAnimationFrame(loop); };
    this._raf = requestAnimationFrame(loop);
  };
  CourseView.prototype.stop = function () { this.running = false; cancelAnimationFrame(this._raf); };
  CourseView.prototype._tile = function (tx, ty, allowRender) {
    const key = tx + ',' + ty; let t = this.tiles.get(key);
    if (t) { this.tiles.delete(key); this.tiles.set(key, t); return t; } // LRU
    if (!allowRender) return null;
    const px = Math.round(TILE * this.dpr);
    const c = document.createElement('canvas'); c.width = c.height = px;
    const g = c.getContext('2d', { alpha: false });
    const s = this.z * this.dpr, ox = tx * TILE / this.z, oy = ty * TILE / this.z;
    g.setTransform(s, 0, 0, s, -ox * s, -oy * s);
    drawMain(g, { x0: ox, y0: oy, x1: ox + TILE / this.z, y1: oy + TILE / this.z }, world(this.course));
    this.tiles.set(key, c);
    while (this.tiles.size > 24) this.tiles.delete(this.tiles.keys().next().value);
    return c;
  };
  CourseView.prototype.frame = function (t) {
    if (!this.w) this.resize(); if (!this.w) return;
    const dt = this.last ? Math.min((t - this.last) / 1000, 0.1) : 0; this.last = t;
    const W = world(this.course); this.smooth.step(dt);
    // caméra : coureur suivi, sinon tête de course, sinon la ligne de départ
    let target = null, lead = null;
    this.smooth.map.forEach((s) => { if (!lead || s.d > lead.d) lead = s; if (s.r.id === this.follow) target = s; });
    const fd = (target || lead || { d: 0 }).d;
    const p = W.posAt(fd);
    if (!this.cam) this.cam = { x: p.x, y: p.y };
    this.cam.x += (p.x - this.cam.x) * Math.min(1, dt * 5); this.cam.y += (p.y - this.cam.y) * Math.min(1, dt * 5);
    if (Math.hypot(p.x - this.cam.x, p.y - this.cam.y) > 300) { this.cam.x = p.x; this.cam.y = p.y; }
    const z = this.z, ctx = this.ctx, dpr = this.dpr;
    const ox = this.cam.x * z - this.w / 2, oy = this.cam.y * z - this.h / 2; // décalage écran du coin haut gauche (px CSS)
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = '#7fa55a'; ctx.fillRect(0, 0, this.cv.width, this.cv.height);
    // tuiles visibles (au plus une nouvelle par image : pas de saccade)
    let budget = this.tiles.size < 4 ? 6 : 1; // au démarrage on remplit l'écran plus vite
    const tx0 = Math.floor(ox / TILE), tx1 = Math.floor((ox + this.w) / TILE), ty0 = Math.floor(oy / TILE), ty1 = Math.floor((oy + this.h) / TILE);
    for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) {
      let tile = this.tiles.has(tx + ',' + ty) ? this._tile(tx, ty, false) : null;
      if (!tile && budget > 0) { tile = this._tile(tx, ty, true); budget--; }
      if (!tile) continue;
      ctx.drawImage(tile, Math.round((tx * TILE - ox) * dpr), Math.round((ty * TILE - oy) * dpr), Math.round(TILE * dpr), Math.round(TILE * dpr));
    }
    // coureurs
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const toScr = (x, y) => [x * z - ox, y * z - oy];
    const sc = Math.min(1.3, Math.max(0.8, z / 2.2));
    const list = [...this.smooth.map.values()].sort((a, b) => (a.r.isMe ? 1 : 0) - (b.r.isMe ? 1 : 0));
    const tags = [];
    list.forEach((s) => {
      const r = s.r, q = W.posAt(s.d); const lane = r.lane != null ? r.lane : laneFor(r.id);
      const [x, y] = toScr(q.x - Math.sin(q.ang) * lane, q.y + Math.cos(q.ang) * lane);
      if (x < -40 || x > this.w + 40 || y < -40 || y > this.h + 40) return;
      const k = (r.isMe || r.id === this.follow ? 1.3 : 1) * sc;
      if (r.isMe) { ctx.beginPath(); ctx.arc(x, y, 30, 0, Math.PI * 2); ctx.fillStyle = 'rgba(29,106,191,.22)'; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.stroke(); }
      ctx.save(); ctx.translate(x, y); ctx.rotate(q.ang); ctx.scale(k, k);
      ctx.fillStyle = '#12151a'; ctx.shadowColor = 'rgba(0,0,0,.45)'; ctx.shadowBlur = 3; ctx.shadowOffsetY = 1;
      ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(-16, -3, 32, 6, 3); else ctx.rect(-16, -3, 32, 6); ctx.fill();
      ctx.shadowColor = 'transparent';
      ctx.beginPath(); ctx.ellipse(-0.5, 0, 6.5, 8, 0, 0, Math.PI * 2); ctx.fillStyle = r.color; ctx.fill(); ctx.lineWidth = 1.5; ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.stroke();
      ctx.beginPath(); ctx.arc(5, 0, 4, 0, Math.PI * 2); ctx.fillStyle = '#f4f1ea'; ctx.fill(); ctx.strokeStyle = r.color; ctx.stroke();
      ctx.restore();
      if (r.isMe) tags.push({ x, y, txt: 'VOUS', me: true });
      else if (this.labels === 'all' || r.id === this.follow) tags.push({ x, y, txt: r.name, me: false });
    });
    // ligne de départ
    const [sx, sy] = toScr(W.start.x, W.start.y);
    if (sx > 60 && sx < this.w - 60 && sy > 80 && sy < this.h - 40) tags.push({ x: sx, y: sy - 36, txt: 'DÉPART · ARRIVÉE', start: true });
    ctx.font = '700 14px "Barlow Condensed", "Arial Narrow", sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    tags.forEach((g) => {
      const w = ctx.measureText(g.txt).width + 18, h = 22, x = g.x, y = g.start ? g.y : g.y - (g.me ? 44 : 30);
      ctx.fillStyle = g.me ? '#1d6abf' : '#14171c'; ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.5;
      ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(x - w / 2, y - h / 2, w, h, 11); else ctx.rect(x - w / 2, y - h / 2, w, h); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#ffffff'; ctx.fillText(g.txt, x, y + 1);
      if (!g.start) { ctx.beginPath(); ctx.moveTo(x - 6, y + h / 2); ctx.lineTo(x + 6, y + h / 2); ctx.lineTo(x, y + h / 2 + 7); ctx.closePath(); ctx.fill(); }
    });
    // précharger les tuiles autour (sans dépasser le budget)
    if (budget > 0) for (let ty = ty0 - 1; ty <= ty1 + 1 && budget > 0; ty++) for (let tx = tx0 - 1; tx <= tx1 + 1 && budget > 0; tx++) if (!this.tiles.has(tx + ',' + ty)) { this._tile(tx, ty, true); budget--; }
  };

  // ---------------------------------------------------------------- minicarte
  function MiniMap(canvas, logoSrc) {
    this.cv = canvas; this.ctx = canvas.getContext('2d'); this.riders = []; this.follow = null; this.course = 'valdespins';
    this.logo = null; if (logoSrc) { const im = new Image(); im.onload = () => { this.logo = im; this.base = null; }; im.src = logoSrc; }
    new ResizeObserver(() => { this.base = null; }).observe(canvas);
  }
  MiniMap.prototype.setCourse = function (id) {
    if (getCourse(id).id === this.course) return;
    this.course = getCourse(id).id; this.base = null;
  };
  MiniMap.prototype._prepare = function () {
    const r = this.cv.getBoundingClientRect(); if (!r.width) return false;
    const C = getCourse(this.course), VB = C.vb;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.cv.width = Math.round(r.width * dpr); this.cv.height = Math.round(r.height * dpr);
    this.s = Math.max(r.width / VB.w, r.height / VB.h); this.dpr = dpr; this.w = r.width; this.h = r.height;
    this.ox = (r.width - VB.w * this.s) / 2 - VB.x * this.s; this.oy = (r.height - VB.h * this.s) / 2 - VB.y * this.s;
    const b = document.createElement('canvas'); b.width = this.cv.width; b.height = this.cv.height;
    const g = b.getContext('2d'); const k = this.s * dpr;
    const W = world(this.course);
    g.setTransform(k, 0, 0, k, this.ox * dpr, this.oy * dpr); drawMini(g, W);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const lbl = (txt, wx, wy) => { const x = wx * this.s + this.ox, y = wy * this.s + this.oy; g.font = '700 12px "Barlow Condensed", "Arial Narrow", sans-serif'; const w = g.measureText(txt).width + 14; g.fillStyle = 'rgba(255,255,255,.92)'; g.beginPath(); if (g.roundRect) g.roundRect(x - w / 2, y - 9, w, 18, 5); else g.rect(x - w / 2, y - 9, w, 18); g.fill(); g.fillStyle = '#1b2430'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(txt, x, y + 1); };
    C.labels.forEach((l) => lbl(l[0], l[1], l[2]));
    C.kms.forEach((n) => { const p = W.posAt(n * 1000); const x = p.x * this.s + this.ox, y = p.y * this.s + this.oy; g.beginPath(); g.arc(x, y, 8, 0, Math.PI * 2); g.fillStyle = '#14171c'; g.fill(); g.lineWidth = 1.5; g.strokeStyle = '#fff'; g.stroke(); g.fillStyle = '#fff'; g.font = '700 11px "Barlow Condensed", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(n), x, y + 0.5); });
    const sp = W.start; const sx = sp.x * this.s + this.ox, sy = sp.y * this.s + this.oy;
    for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) { g.fillStyle = (i + j) % 2 ? '#fff' : '#14171c'; g.fillRect(sx - 8 + i * 8, sy - 8 + j * 8, 8, 8); }
    g.strokeStyle = '#fff'; g.lineWidth = 1.5; g.strokeRect(sx - 8, sy - 8, 16, 16);
    if (this.logo) g.drawImage(this.logo, this.w - 58, 8, 50, 50 * this.logo.height / this.logo.width);
    this.base = b; return true;
  };
  MiniMap.prototype.draw = function (list, followId) {
    if (!this.base && !this._prepare()) return;
    const ctx = this.ctx, W = world(this.course);
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(this.base, 0, 0);
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const me = list.filter((r) => r.isMe || r.id === followId);
    list.filter((r) => !(r.isMe || r.id === followId)).concat(me).forEach((r) => {
      const p = W.posAt(r.dist); const x = p.x * this.s + this.ox, y = p.y * this.s + this.oy;
      const big = r.isMe || r.id === followId;
      ctx.beginPath(); ctx.arc(x, y, big ? 7 : 3.5, 0, Math.PI * 2);
      ctx.fillStyle = big ? '#1d6abf' : r.color; ctx.fill(); ctx.lineWidth = big ? 3 : 1; ctx.strokeStyle = '#fff'; ctx.stroke();
      if (big) { ctx.beginPath(); ctx.arc(x, y, 11, 0, Math.PI * 2); ctx.strokeStyle = 'rgba(29,106,191,.45)'; ctx.lineWidth = 4; ctx.stroke(); }
    });
  };

  // Mode « Groupe » : tout le monde roule ensemble, en peloton, au rythme moyen du groupe.
  // Chaque coureur garde une place fixe dans le peloton (3 de front, rangées de 3 m).
  function groupFormation(list, moving, nowP) {
    if (!list.length) return { list, groupD: 0 };
    const proj = list.map((r) => r.dist + (moving ? (r.speed / 3.6) * Math.min(Math.max((nowP - r.at) / 1000, 0), 2.5) : 0));
    const groupD = proj.reduce((a, b) => a + b, 0) / proj.length;
    const gSpeed = list.reduce((a, r) => a + (r.speed || 0), 0) / list.length;
    const order = list.slice().sort((a, b) => String(a.id).localeCompare(String(b.id)));
    const out = order.map((r, k) => Object.assign({}, r, {
      dist: groupD - Math.floor(k / 3) * 3, lane: [0, -6.5, 6.5][k % 3], speed: gSpeed, at: nowP, ownDist: r.dist,
    }));
    return { list: out, groupD, gSpeed };
  }

  // ---------------------------------------------------------------- profil de dénivelé
  function ElevChart(canvas) { this.cv = canvas; this.ctx = canvas.getContext('2d'); this.course = null; }
  ElevChart.prototype.draw = function (courseId, dist) {
    const W = world(courseId); if (!W.elev) return;
    const r = this.cv.getBoundingClientRect(); if (!r.width) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (this.cv.width !== Math.round(r.width * dpr)) { this.cv.width = Math.round(r.width * dpr); this.cv.height = Math.round(r.height * dpr); }
    const g = this.ctx, w = r.width, h = r.height, X0 = 30, X1 = w - 18, YB = h - 18, YT = 8;
    const lap = W.course.lap, maxE = 100, ys = (YB - YT) / maxE;
    const X = (f) => X0 + f * (X1 - X0), Y = (e) => YB - e * ys;
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
    g.font = '500 10.5px Barlow, system-ui, sans-serif'; g.fillStyle = '#9fb0c0'; g.textAlign = 'right'; g.textBaseline = 'middle';
    [25, 50, 75, 100].forEach((e) => { g.strokeStyle = 'rgba(255,255,255,0.16)'; g.setLineDash([2, 4]); g.beginPath(); g.moveTo(X0, Y(e)); g.lineTo(X1, Y(e)); g.stroke(); g.fillText(String(e), X0 - 5, Y(e)); });
    g.setLineDash([]); g.fillText('0', X0 - 5, YB);
    const f = (((dist % lap) + lap) % lap) / lap, cx = X(f);
    const area = new Path2D(); area.moveTo(X0, YB);
    for (let i = 0; i <= 120; i++) { const t = i / 120; area.lineTo(X(t), Y(W.elev(t))); }
    area.lineTo(X1, YB); area.closePath();
    g.save(); g.beginPath(); g.rect(cx, 0, w, h); g.clip(); g.fillStyle = '#2c4d78'; g.fill(area); g.restore();
    g.save(); g.beginPath(); g.rect(0, 0, cx, h); g.clip(); g.fillStyle = '#4a97ec'; g.fill(area); g.restore();
    g.strokeStyle = 'rgba(255,255,255,0.45)'; g.lineWidth = 1.2; g.beginPath(); g.moveTo(X0, YB); g.lineTo(X1, YB); g.stroke();
    const cy = Y(W.elev(f));
    g.strokeStyle = '#fff'; g.lineWidth = 1.6; g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx, YB); g.stroke();
    g.beginPath(); g.arc(cx, cy, 4.5, 0, Math.PI * 2); g.fillStyle = '#fff'; g.fill(); g.strokeStyle = '#1d6abf'; g.lineWidth = 2; g.stroke();
    g.fillStyle = '#9fb0c0'; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
    const km = lap / 1000; for (let k = 0; k <= km; k += km / 5) g.fillText(k === km ? km + ' km' : String(k), X(k / km), h - 4);
  };

  const list = () => Object.values(COURSES).map((c) => ({ id: c.id, name: c.name, km: c.km }));
  root.Course = { LAP, world, get: getCourse, list, elevAt, speedFromPower, colorFor, initials, groupFormation, CourseView, MiniMap, ElevChart };
})(window);
