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
  // Boucle du Mont (18 km) : relief ombré, montée de 8,5 km jusqu'à 630 m, descente qui repasse au-dessus
  // de la montée (pont + tunnel), arches début de montée / sommet. Rendu propre à ce parcours (drawBase / drawOverlay / drawMini).
  function buildMont() {
    const S = 2, LEN = 18000, r1 = (n) => Math.round(n * 10) / 10;
    let seed = 11; const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
    const cr = (pts, closed, per) => { const n = pts.length, out = [], cnt = closed ? n : n - 1; for (let i = 0; i < cnt; i++) { const p1 = pts[i], p0 = closed ? pts[(i - 1 + n) % n] : pts[Math.max(i - 1, 0)], p2 = closed ? pts[(i + 1) % n] : pts[i + 1], p3 = closed ? pts[(i + 2) % n] : pts[Math.min(i + 2, n - 1)]; for (let k = 0; k < per; k++) { const t = k / per, t2 = t * t, t3 = t2 * t; out.push([0, 1].map((a) => 0.5 * (2 * p1[a] + (-p0[a] + p2[a]) * t + (2 * p0[a] - 5 * p1[a] + 4 * p2[a] - p3[a]) * t2 + (-p0[a] + 3 * p1[a] - 3 * p2[a] + p3[a]) * t3))); } } if (!closed) out.push(pts[n - 1]); return out; };
    const poly = (p, c) => 'M' + p.map((q) => r1(q[0]) + ' ' + r1(q[1])).join('L') + (c ? 'Z' : '');
    const sc = (a) => a.map((p) => [p[0] * S, p[1] * S]);

    // tracé
    const ctrl = sc([[975,450],[955,410],[900,380],[830,350],[770,300],[715,235],[670,180],[615,130],[560,100],[510,95],[460,115],[420,165],[402,250],[400,350],[402,450],[425,545],[465,630],[515,705],[550,770],[565,825],[545,880],[495,912],[430,925],[365,915],[300,895],[240,878],[195,885],[140,905],[100,890],[78,840],[72,770],[78,700],[70,620],[45,560],[28,480],[22,400],[30,330],[55,298],[78,312],[80,350],[62,385],[60,420],[85,445],[125,470],[140,500],[125,545],[112,600],[125,655],[160,690],[195,690],[215,660],[205,620],[172,590],[150,555],[150,520],[165,480],[205,445],[222,410],[215,370],[180,340],[147,300],[135,245],[150,198],[185,175],[228,185],[248,225],[250,280],[240,330],[235,380],[235,470],[215,520],[212,570],[228,610],[265,640],[330,665],[395,715],[445,765],[458,805],[440,832],[395,842],[320,845],[255,858],[210,880],[205,905],[215,930],[250,955],[330,972],[450,975],[600,968],[750,945],[870,912],[945,875],[985,820],[1003,740],[1002,650],[995,560],[985,490]]);
    const R = cr(ctrl, true, 14), N = R.length, cum = [0];
    for (let i = 1; i <= N; i++) { const a = R[i - 1], b = R[i % N]; cum.push(cum[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1])); }
    const KA = [[1,[805,345]],[2,[690,195]],[3,[455,117]],[4,[402,340]],[5,[478,625]],[6,[565,820]],[7,[300,893]],[8,[68,720]],[9,[24,450]],[10,[112,600]],[11,[205,445]],[12,[237,360]],[12.5,[215,520]],[13,[330,665]],[14,[255,858]],[15,[500,973]],[16,[870,912]],[17,[1003,720]]];
    const AI = [[0, 0]]; let prev = 0;
    KA.forEach(([k, p]) => { let b = -1, bd = 1e9; for (let i = prev + 1; i < Math.min(N - 1, prev + N * 0.15); i++) { const d = Math.hypot(R[i][0] - p[0] * S, R[i][1] - p[1] * S); if (d < bd) { bd = d; b = i; } } AI.push([k * 1000, b]); prev = b; });
    AI.push([LEN, N]);
    const Mpt = new Array(N + 1);
    for (let a = 0; a < AI.length - 1; a++) { const [m0, i0] = AI[a], [m1, i1] = AI[a + 1]; for (let i = i0; i <= i1; i++) Mpt[i] = m0 + (m1 - m0) * (cum[i] - cum[i0]) / ((cum[i1] - cum[i0]) || 1); }
    const posAt = (m) => { m = ((m % LEN) + LEN) % LEN; let lo = 0, hi = N; while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (Mpt[mid] <= m) lo = mid; else hi = mid; } const a = R[lo], b = R[(lo + 1) % N], f = (m - Mpt[lo]) / ((Mpt[lo + 1] - Mpt[lo]) || 1); return { x: a[0] + (b[0] - a[0]) * f, y: a[1] + (b[1] - a[1]) * f, ang: Math.atan2(b[1] - a[1], b[0] - a[0]) }; };

    // altitude : montée km 4 → 12,5 (286 → 630 m), descente jusqu'au km 16, vallonné ailleurs
    const CH = [286,293,315,337,366,427,482,530,583,630], DG = [6,8.5,10.5,11.5,11.5,10.5,10.3];
    const roll = (() => { const g = []; for (let i = 0; i < 24; i++) g.push(i % 7 === 6 ? 0 : 0.85 * Math.sin(i * 0.9) + 0.1 * Math.cos(i * 2.1)); const mean = g.reduce((a, b) => a + b, 0) / 24; let h = g.map((v) => Math.max(-1, Math.min(1, v - mean))); const res = h.reduce((a, b) => a + b, 0) / 24; h = h.map((v) => v - res); const alt = [286]; h.forEach((v) => alt.push(alt[alt.length - 1] + v * 2.5)); return alt; })();
    const alt = (m) => { m = ((m % LEN) + LEN) % LEN;
      if (m >= 4000 && m <= 12500) { const s = (m - 4000) / 8500 * 9, i = Math.min(8, Math.floor(s)); return CH[i] + (CH[i + 1] - CH[i]) * (s - i); }
      if (m > 12500 && m <= 16000) { const s = (m - 12500) / 500, i = Math.min(6, Math.floor(s)); let a = 630; for (let k = 0; k < i; k++) a -= DG[k] * 5; return a - DG[i] * 5 * (s - i); }
      const u = m >= 16000 ? m - 16000 : m + 2000, s = u / 250, i = Math.min(23, Math.floor(s)); return roll[i] + (roll[i + 1] - roll[i]) * (s - i); };
    const grad = (m) => (alt(m + 60) - alt(m - 60)) / 120 * 100;

    // eau
    const dR = (x, y, A) => { let m = 1e9; for (let i = 0; i < A.length; i++) { const d = Math.hypot(A[i][0] - x, A[i][1] - y); if (d < m) m = d; } return m; };
    const RIV = cr(sc([[490,-300],[497,-150],[500,-10],[512,60],[525,120],[560,175],[600,240],[640,310],[665,375]]), false, 14);
    const OUT = cr(sc([[860,725],[895,790],[945,860],[968,930],[965,1010],[962,1150],[960,1300]]), false, 14);
    const lakeC = sc([[690,430],[760,480],[820,545],[850,640],[858,705]]), lakeR = [95,105,95,62,42].map((r) => r * S);
    const lakeBlob = (k) => { const pts = sc([[650,385],[695,368],[745,395],[795,450],[860,500],[908,532],[880,562],[822,585],[850,650],[866,718],[832,728],[790,640],[732,592],[672,545],[625,470]]); const cx = pts.reduce((a, p) => a + p[0], 0) / pts.length, cy = pts.reduce((a, p) => a + p[1], 0) / pts.length; return poly(cr(pts.map((p) => [cx + (p[0] - cx) * k, cy + (p[1] - cy) * k]), true, 8), true); };
    const inLake = (x, y, m) => lakeC.some((c, i) => Math.hypot(x - c[0], y - c[1]) < lakeR[i] + m);
    const dRoute = (x, y) => { let m = 1e9; for (let i = 0; i < N; i++) { const d = Math.hypot(R[i][0] - x, R[i][1] - y); if (d < m) m = d; } return m; };
    const dRiv = (x, y) => Math.min(dR(x, y, RIV), dR(x, y, OUT));

    // ponts sur la rivière, et passage de la descente au-dessus de la montée (pont + tunnel)
    const bridges = [], bridgeR = [], flag = R.map((p) => dRiv(p[0], p[1]) < 30);
    for (let i = 0; i < N; i++) if (flag[i] && !flag[(i - 1 + N) % N]) { let j = i; while (flag[(j + 1) % N]) j++; const sq = []; for (let k = i - 3; k <= j + 3; k++) sq.push(R[(k + N) % N]); bridges.push(sq); bridgeR.push([Mpt[(i - 3 + N) % N], Mpt[(j + 3) % N]]); }
    const seg = (p, q, r, s) => { const d = (q[0] - p[0]) * (s[1] - r[1]) - (q[1] - p[1]) * (s[0] - r[0]); if (!d) return null; const t = ((r[0] - p[0]) * (s[1] - r[1]) - (r[1] - p[1]) * (s[0] - r[0])) / d, u = ((r[0] - p[0]) * (q[1] - p[1]) - (r[1] - p[1]) * (q[0] - p[0])) / d; return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? t : null; };
    let xj = null, xi = 0;
    for (let i = 0; i < N && xj === null; i++) { if (Mpt[i] < 6000 || Mpt[i] > 8200) continue; for (let j = 0; j < N; j++) { if (Mpt[j] < 13000 || Mpt[j] > 16000) continue; if (seg(R[i], R[i + 1], R[j], R[(j + 1) % N]) !== null) { xj = j; xi = i; break; } } }
    const deck = [], tun = []; let deckMin = 0, deckMax = 0, tm0 = 0, tm1 = 0, dOff = 0;
    const cAt = (c) => { let lo = 0, hi = N; while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (cum[mid] <= c) lo = mid; else hi = mid; } const a = R[lo], b = R[(lo + 1) % N], f = (c - cum[lo]) / ((cum[lo + 1] - cum[lo]) || 1); return { p: [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f], m: Mpt[lo] + (Mpt[lo + 1] - Mpt[lo]) * f, i: lo }; };
    if (xj !== null) {
      const t1 = [R[xi + 1][0] - R[xi][0], R[xi + 1][1] - R[xi][1]], t2 = [R[xj + 1][0] - R[xj][0], R[xj + 1][1] - R[xj][1]], l1 = Math.hypot(t1[0], t1[1]), sn = Math.abs(t1[0] * t2[1] - t1[1] * t2[0]) / (l1 * Math.hypot(t2[0], t2[1])), u0 = [t1[0] / l1, t1[1] / l1], up = [];
      for (let j = 0; j < N; j++) if (Mpt[j] >= 13000 && Mpt[j] <= 16000) up.push(R[j]);
      const okW = (h) => [-1, 1].every((e) => { const P = cAt(cum[xi] + e * h).p, u = [u0[0] * -e, u0[1] * -e], v = [-u[1], u[0]]; for (let s = -1; s <= 1; s += 2) for (let k = 0; k <= 6; k++) { const pts = [[-10 * k / 6, (15 + 10 * k / 6) * s], [-4, (10.5 + 5.5 * k / 6) * s]]; for (const q of pts) { const x = P[0] + u[0] * q[0] + v[0] * q[1], y = P[1] + u[1] * q[0] + v[1] * q[1]; for (const w of up) if (Math.hypot(w[0] - x, w[1] - y) < 14) return false; } } return true; });
      let h = Math.min(30, Math.max(13, 19 / Math.max(0.35, sn) / 2)); while (h < 110 && !okW(h)) h += 3;
      const A0 = cAt(cum[xi] - h), A1 = cAt(cum[xi] + h);
      tun.push(A0.p); for (let i = A0.i + 1; i <= A1.i; i++) tun.push(R[i]); tun.push(A1.p); tm0 = A0.m; tm1 = A1.m;
      let a = 1e9, b = -1; for (let j = 0; j < N; j++) { if (Mpt[j] < 13000 || Mpt[j] > 16000) continue; let dm = 1e9; for (let k = 0; k < tun.length; k++) { const d = Math.hypot(R[j][0] - tun[k][0], R[j][1] - tun[k][1]); if (d < dm) dm = d; } if (dm < 28) { if (j < a) a = j; if (j > b) b = j; } }
      for (let j = a - 5; j <= b + 5; j++) deck.push(R[(j + N) % N]); deckMin = Mpt[(a - 5 + N) % N]; deckMax = Mpt[(b + 5) % N]; dOff = cum[a - 5];
    }

    // relief : hauteur du terrain déduite de l'altitude de la route
    const OX = -400, OY = -400, GW = 401, GH = 353, CS = 8, Hg = new Float32Array(GW * GH);
    const hh_ = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
    const vn = (x, y) => { const xi2 = Math.floor(x), yi = Math.floor(y), xf = x - xi2, yf = y - yi, u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf); return (hh_(xi2, yi) * (1 - u) + hh_(xi2 + 1, yi) * u) * (1 - v) + (hh_(xi2, yi + 1) * (1 - u) + hh_(xi2 + 1, yi + 1) * u) * v; };
    const hp = []; for (let i = 0; i < N; i += 5) hp.push([R[i][0], R[i][1], alt(Mpt[i]) - 286]);
    for (let k = 0; k <= 8; k++) { const u = k / 8; hp.push([240 - 640 * u, 1880 + 536 * u, 120 + 60 * u]); if (k <= 6) hp.push([340 - 440 * u, 2010 + 406 * u, 95 + 55 * u]); }
    if (xj !== null) { const q = R[(xj - 22 + N) % N]; hp.push([q[0] + 70, q[1] - 60, 150], [q[0] + 20, q[1] - 90, 120]); }
    const HX = new Float64Array(hp.length), HY = new Float64Array(hp.length), HZ = new Float64Array(hp.length);
    hp.forEach((q, k) => { HX[k] = q[0]; HY[k] = q[1]; HZ[k] = q[2]; });
    // terme lointain (très lisse) calculé une case sur 4 puis interpolé ; terme proche avec les seuls points voisins
    const FS = 4, FW = Math.ceil(GW / FS) + 1, FH = Math.ceil(GH / FS) + 1, FSs = new Float32Array(FW * FH), FWw = new Float32Array(FW * FH);
    for (let fy = 0; fy < FH; fy++) for (let fx = 0; fx < FW; fx++) {
      const x = fx * FS * CS + OX, y = fy * FS * CS + OY; let s = 0, w = 0;
      for (let k = 0; k < hp.length; k += 2) { const dx = x - HX[k], dy = y - HY[k], d2 = dx * dx + dy * dy; if (d2 < 1600000) { const e = 0.12 * Math.exp(-d2 / 405000); s += e * HZ[k]; w += e; } }
      FSs[fy * FW + fx] = s; FWw[fy * FW + fx] = w;
    }
    const BK = 300, bk = new Map();
    for (let k = 0; k < hp.length; k++) { const key = Math.floor(HX[k] / BK) + ',' + Math.floor(HY[k] / BK); let a = bk.get(key); if (!a) { a = []; bk.set(key, a); } a.push(k); }
    for (let gy = 0; gy < GH; gy++) for (let gx = 0; gx < GW; gx++) {
      const x = gx * CS + OX, y = gy * CS + OY; let s = 0, w = 0;
      const bx = Math.floor(x / BK), by = Math.floor(y / BK);
      for (let ox2 = -1; ox2 <= 1; ox2++) for (let oy2 = -1; oy2 <= 1; oy2++) { const a = bk.get((bx + ox2) + ',' + (by + oy2)); if (!a) continue; for (let j = 0; j < a.length; j++) { const k = a[j], dx = x - HX[k], dy = y - HY[k], d2 = dx * dx + dy * dy; if (d2 < 90000) { const e = Math.exp(-d2 / 18000); s += e * HZ[k]; w += e; } } }
      const fx = gx / FS, fy = gy / FS, fx0 = Math.min(FW - 2, fx | 0), fy0 = Math.min(FH - 2, fy | 0), tx = fx - fx0, ty = fy - fy0, i0 = fy0 * FW + fx0;
      s += (FSs[i0] * (1 - tx) + FSs[i0 + 1] * tx) * (1 - ty) + (FSs[i0 + FW] * (1 - tx) + FSs[i0 + FW + 1] * tx) * ty;
      w += (FWw[i0] * (1 - tx) + FWw[i0 + 1] * tx) * (1 - ty) + (FWw[i0 + FW] * (1 - tx) + FWw[i0 + FW + 1] * tx) * ty;
      let h = s / (w + 0.12); const f = Math.min(1, h / 60);
      h += ((vn((gx - 50) * 0.2, (gy - 50) * 0.2) - 0.5) * 20 + (vn((gx - 50) * 0.55, (gy - 50) * 0.55) - 0.5) * 7) * f;
      Hg[gy * GW + gx] = h;
    }
    const Hs = (x, y) => { const gx = Math.min(GW - 1.001, Math.max(0, (x - OX) / CS)), gy = Math.min(GH - 1.001, Math.max(0, (y - OY) / CS)), x0 = gx | 0, y0 = gy | 0, fx = gx - x0, fy = gy - y0, i = y0 * GW + x0; return (Hg[i] * (1 - fx) + Hg[i + 1] * fx) * (1 - fy) + (Hg[i + GW] * (1 - fx) + Hg[i + GW + 1] * fx) * fy; };
    const slopeAt = (x, y) => Math.hypot(Hs(x + 8, y) - Hs(x - 8, y), Hs(x, y + 8) - Hs(x, y - 8)) / 16;
    const smo = (a, b, x) => { const q = Math.max(0, Math.min(1, (x - a) / (b - a))); return q * q * (3 - 2 * q); };
    // image du relief ombré (1 pixel = 2 unités de carte)
    const terrain = document.createElement('canvas'); terrain.width = 1600; terrain.height = 1408;
    { const c2 = terrain.getContext('2d'), im = c2.createImageData(1600, 1408), D = im.data, Lv = [-0.55, -0.6, 0.58], ln = Math.hypot(Lv[0], Lv[1], Lv[2]), flat = Lv[2] / ln, K = 2.8;
      const IW = 1600, IH = 1408, HP = new Float32Array(IW * IH);
      for (let py = 0; py < IH; py++) for (let px = 0; px < IW; px++) HP[py * IW + px] = Hs(px * 2 + OX, py * 2 + OY);
      const hA = (px, py) => HP[(py < 0 ? 0 : py >= IH ? IH - 1 : py) * IW + (px < 0 ? 0 : px >= IW ? IW - 1 : px)];
      // bruit de valeur : valeurs aux nœuds précalculées (mêmes résultats que vn)
      const mkNoise = (k) => { const x0 = Math.floor(-200 * k) - 1, y0 = x0, w = Math.ceil(1399 * k) - x0 + 3, hgt = Math.ceil(1207 * k) - y0 + 3, T = new Float32Array(w * hgt);
        for (let j = 0; j < hgt; j++) for (let i = 0; i < w; i++) T[j * w + i] = hh_(i + x0, j + y0);
        return (x, y) => { const xi2 = Math.floor(x), yi = Math.floor(y), xf = x - xi2, yf = y - yi, u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), o = (yi - y0) * w + (xi2 - x0); return (T[o] * (1 - u) + T[o + 1] * u) * (1 - v) + (T[o + w] * (1 - u) + T[o + w + 1] * u) * v; }; };
      const vnA = mkNoise(0.35), vnB = mkNoise(1.1);
      for (let py = 0; py < IH; py++) for (let px = 0; px < IW; px++) {
        const h = HP[py * IW + px], dx = (hA(px + 3, py) - hA(px - 3, py)) / 12, dy = (hA(px, py + 3) - hA(px, py - 3)) / 12, nx = -dx * K, ny = -dy * K, nl = Math.sqrt(nx * nx + ny * ny + 1), sh = ((nx * Lv[0] + ny * Lv[1] + Lv[2]) / (nl * ln)) / flat, sl = Math.sqrt(dx * dx + dy * dy), rk = smo(0.25, 0.75, sl), hf = Math.min(1, h / 300), nz = vnA((px - 200) * 0.35, (py - 200) * 0.35) * 0.6 + vnB((px - 200) * 1.1, (py - 200) * 1.1) * 0.4, mx = Math.min(1, rk * 0.95 + hf * 0.4), band = rk > 0.15 ? 0.09 * Math.sin(h * 0.6 + nz * 6) : 0, rm = 0.82 + nz * 0.34 + band;
        let m = Math.max(0.3, Math.min(1.6, sh)); const fr = (h / 20) % 1; if (fr < 0.06 && h > 6) m *= 0.88;
        const gk = 1 - hf * 0.2, o = (py * 1600 + px) * 4;
        D[o] = Math.min(255, (127 * gk * (1 - mx) + 152 * rm * mx) * m); D[o + 1] = Math.min(255, (165 * gk * (1 - mx) + 144 * rm * mx) * m); D[o + 2] = Math.min(255, (90 * gk * (1 - mx) + 124 * rm * mx) * m); D[o + 3] = 255;
      }
      c2.putImageData(im, 0, 0); }

    // arbres (sans tronc ni contour sur ce parcours)
    const trees = [];
    const RB = 60, rbk = new Map();
    R.forEach((p) => { const key = Math.floor(p[0] / RB) + ',' + Math.floor(p[1] / RB); let a = rbk.get(key); if (!a) { a = []; rbk.set(key, a); } a.push(p); });
    const nearRoad = (x, y, lim) => { const bx = Math.floor(x / RB), by = Math.floor(y / RB); for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const a = rbk.get((bx + i) + ',' + (by + j)); if (a) for (let k = 0; k < a.length; k++) if (Math.hypot(a[k][0] - x, a[k][1] - y) < lim) return true; } return false; };
    const genTrees = (Kk, C, old) => { let c = 0; for (let k = 0; k < Kk && c < C; k++) { const x = old ? rnd() * 2400 : rnd() * 3200 - 400, y = old ? rnd() * 2016 : rnd() * 2816 - 400, pn = rnd() < 0.45, r = (pn ? 6 + rnd() * 3 : 7.5 + rnd() * 5) * 1.2; if (!old && x >= 0 && x <= 2400 && y >= 0 && y <= 2016) continue; if (inLake(x, y, r + 26) || nearRoad(x, y, r + 18) || dRiv(x, y) < r + 26) continue; const sl = slopeAt(x, y); if (sl > 0.5 || (Hs(x, y) > 300 && rnd() < 0.7)) continue; trees.push({ x, y, r, pine: pn }); c++; } };
    genTrees(12000, 2600, true); genTrees(14000, 1700, false);

    // chemins (Path2D)
    const P = {
      road: new Path2D(poly(R, true)), climb: new Path2D(poly(R.filter((_, i) => Mpt[i] >= 4000 && Mpt[i] <= 12500), false)),
      rivA: new Path2D(poly(RIV.slice(0, -14), false)), outA: new Path2D(poly(OUT.slice(14), false)),
      riv: new Path2D(poly(RIV, false)), out: new Path2D(poly(OUT, false)),
      lakeShore: new Path2D(lakeBlob(1.1)), lake: new Path2D(lakeBlob(1)), lakeDeep: new Path2D(lakeBlob(0.55)),
      bridges: bridges.map((b) => new Path2D(poly(b, false))), deck: deck.length ? new Path2D(poly(deck, false)) : null,
    };
    const junctions = [RIV[RIV.length - 1], OUT[0]];
    // bande du tunnel (zone où la montée passe sous la descente)
    if (tun.length) {
      const off = (s) => tun.map((p, i) => { const a = tun[Math.max(0, i - 1)], b = tun[Math.min(tun.length - 1, i + 1)], an = Math.atan2(b[1] - a[1], b[0] - a[0]); return [p[0] - Math.sin(an) * 15 * s, p[1] + Math.cos(an) * 15 * s]; });
      P.tunnelBand = new Path2D(poly(off(1).concat(off(-1).reverse()), true));
    }
    // damier de la ligne d'arrivée
    { const p = posAt(0), tx = Math.cos(p.ang), ty = Math.sin(p.ang), nx = -ty, ny = tx, Q = (u, v) => [p.x + tx * u + nx * v, p.y + ty * u + ny * v]; let wd = '', bd = '';
      for (let c = 0; c < 2; c++) for (let j = 0; j < 8; j++) { const q = poly([Q(-4 + c * 4, -8 + j * 2), Q(c * 4, -8 + j * 2), Q(c * 4, -6 + j * 2), Q(-4 + c * 4, -6 + j * 2)], true); if ((c + j) % 2) wd += q; else bd += q; }
      P.checkW = new Path2D(wd); P.checkB = new Path2D(bd); }

    const xs = R.map((p) => p[0]), ys = R.map((p) => p[1]), bx0 = Math.min(...xs) - 90, by0 = Math.min(...ys) - 90;
    const vb = { x: bx0, y: by0, w: Math.max(...xs) + 90 - bx0, h: Math.max(...ys) + 90 - by0 };

    // ---- dessin
    const junction = (ctx, p, r) => { const g = ctx.createRadialGradient(p[0], p[1], 0, p[0], p[1], r); g.addColorStop(0, 'rgba(127,165,90,1)'); g.addColorStop(0.65, 'rgba(127,165,90,0.95)'); g.addColorStop(1, 'rgba(127,165,90,0)'); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(p[0], p[1], r, 0, Math.PI * 2); ctx.fill(); };
    const strokeP = (ctx, p, col, w, o) => { o = o || {}; ctx.globalAlpha = o.a == null ? 1 : o.a; ctx.strokeStyle = col; ctx.lineWidth = w; ctx.lineCap = o.cap || 'round'; ctx.lineJoin = 'round'; ctx.setLineDash(o.dash || []); ctx.lineDashOffset = o.off || 0; ctx.stroke(p); ctx.globalAlpha = 1; ctx.setLineDash([]); ctx.lineDashOffset = 0; };
    const fillP = (ctx, p, col, a) => { ctx.globalAlpha = a == null ? 1 : a; ctx.fillStyle = col; ctx.fill(p); ctx.globalAlpha = 1; };
    function water(ctx, k) {
      strokeP(ctx, P.rivA, '#d6c08f', 36 * k); strokeP(ctx, P.outA, '#d6c08f', 36 * k);
      fillP(ctx, P.lakeShore, '#d6c08f');
      junctions.forEach((p) => junction(ctx, p, 58 * k));
      strokeP(ctx, P.riv, '#5b94c8', 26 * k); strokeP(ctx, P.out, '#5b94c8', 26 * k);
      fillP(ctx, P.lake, '#5b94c8'); fillP(ctx, P.lakeDeep, '#3f78b0', 0.5);
    }
    function drawRoad(ctx, path, dashOff) {
      ctx.save(); ctx.translate(2.5, 4.5); strokeP(ctx, path, '#10200f', 19, { a: 0.28 }); ctx.restore();
      strokeP(ctx, path, '#f1ece0', 19); strokeP(ctx, path, '#4b4843', 16);
      if (dashOff != null) strokeP(ctx, path, '#e6b83f', 1.4, { cap: 'butt', dash: [8, 7], off: dashOff });
    }
    function drawBase(ctx, bounds, Wd) {
      ctx.fillStyle = '#7fa55a'; ctx.fillRect(-1000, -1000, 5000, 4600);
      ctx.imageSmoothingEnabled = true; ctx.drawImage(terrain, -400, -400, 3200, 2816);
      water(ctx, 1);
      drawRoad(ctx, P.road, null);
      const cells = []; const c0 = Math.floor((bounds.x0 - 20) / Wd.CELL), c1 = Math.floor((bounds.x1 + 20) / Wd.CELL), rr0 = Math.floor((bounds.y0 - 20) / Wd.CELL), rr1 = Math.floor((bounds.y1 + 20) / Wd.CELL);
      for (let cx = c0; cx <= c1; cx++) for (let cy = rr0; cy <= rr1; cy++) { const c = Wd.treeCells.get(cx + ',' + cy); if (c) cells.push(c); }
      cells.forEach((c) => fillP(ctx, c.shadow, '#12260f', 0.3)); cells.forEach((c) => fillP(ctx, c.pine, '#2f5a2d')); cells.forEach((c) => fillP(ctx, c.leaf, '#5f8f3d'));
      cells.forEach((c) => fillP(ctx, c.pineHi, '#47793a')); cells.forEach((c) => fillP(ctx, c.leafHi, '#86b556'));
      strokeP(ctx, P.road, '#e6b83f', 1.4, { cap: 'butt', dash: [8, 7] });
      fillP(ctx, P.checkW, '#ffffff'); fillP(ctx, P.checkB, '#14171c');
    }
    function portal(ctx, p, an) {
      ctx.save(); ctx.translate(p[0], p[1]); ctx.rotate(an);
      ctx.globalAlpha = 0.3; ctx.fillStyle = '#10200f'; ctx.fillRect(-3, -16, 6, 32); ctx.globalAlpha = 1;
      [-1, 1].forEach((s) => {
        ctx.beginPath(); ctx.moveTo(0, 15 * s); ctx.lineTo(-10, 25 * s); ctx.lineTo(-10, 21 * s); ctx.lineTo(0, 11 * s); ctx.closePath();
        ctx.fillStyle = '#9b998f'; ctx.fill(); ctx.lineWidth = 0.8; ctx.strokeStyle = '#6d6a62'; ctx.stroke();
        ctx.fillStyle = '#c2c0b6'; ctx.fillRect(-4, s < 0 ? -16 : 10.5, 4, 5.5); ctx.lineWidth = 0.9; ctx.strokeStyle = '#7d7a70'; ctx.strokeRect(-4, s < 0 ? -16 : 10.5, 4, 5.5);
      });
      ctx.fillStyle = '#d2d0c6'; ctx.fillRect(-5, -17, 6, 34); ctx.lineWidth = 1; ctx.strokeStyle = '#7d7a70'; ctx.strokeRect(-5, -17, 6, 34);
      ctx.beginPath(); ctx.moveTo(-2, -16); ctx.lineTo(-2, 16); ctx.lineWidth = 0.8; ctx.strokeStyle = '#a9a69b'; ctx.stroke();
      ctx.restore();
    }
    function archLabel(ctx, x, y, txt, col, w) {
      ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(x - w / 2, y - 48, w, 23, 6); else ctx.rect(x - w / 2, y - 48, w, 23);
      ctx.fillStyle = '#14171c'; ctx.fill(); ctx.lineWidth = 1.6; ctx.strokeStyle = col; ctx.stroke();
      ctx.font = '700 13px "Barlow Condensed", "Arial Narrow", sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#fff'; ctx.fillText(txt, x, y - 36.5);
      ctx.beginPath(); ctx.moveTo(x, y - 26); ctx.lineTo(x, y - 18); ctx.lineWidth = 1.2; ctx.strokeStyle = '#fff'; ctx.stroke();
    }
    function arch(ctx, m, col, txt, sub) {
      const p = posAt(m);
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.ang);
      ctx.globalAlpha = 0.3; ctx.fillStyle = '#10200f'; ctx.fillRect(2.5, -7, 7, 28); ctx.globalAlpha = 1;
      ctx.fillStyle = '#14171c'; ctx.beginPath(); ctx.arc(0, -14, 3.2, 0, Math.PI * 2); ctx.arc(0, 14, 3.2, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = col; ctx.fillRect(-2.5, -13, 5, 26); ctx.lineWidth = 0.8; ctx.strokeStyle = '#fff'; ctx.strokeRect(-2.5, -13, 5, 26);
      ctx.restore();
      archLabel(ctx, p.x, p.y, txt, col, txt.length * 5.3 + 22);
      if (sub) { ctx.font = '600 10px "Barlow Condensed", sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic'; ctx.lineWidth = 2.5; ctx.strokeStyle = '#10200f'; ctx.strokeText(sub, p.x, p.y - 14); ctx.fillStyle = '#fff'; ctx.fillText(sub, p.x, p.y - 14); }
    }
    function startArch(ctx) {
      const p = posAt(0);
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.ang);
      ctx.globalAlpha = 0.3; ctx.fillStyle = '#10200f'; ctx.fillRect(2.5, -7, 7, 28); ctx.globalAlpha = 1;
      ctx.fillStyle = '#14171c'; ctx.beginPath(); ctx.arc(0, -15, 3.4, 0, Math.PI * 2); ctx.arc(0, 15, 3.4, 0, Math.PI * 2); ctx.fill();
      ctx.fillRect(-3.5, -14, 7, 28); ctx.lineWidth = 0.8; ctx.strokeStyle = '#fff'; ctx.strokeRect(-3.5, -14, 7, 28);
      for (let i = 0; i < 2; i++) for (let j = 0; j < 9; j++) { ctx.fillStyle = (i + j) % 2 ? '#14171c' : '#fff'; ctx.fillRect(-3 + i * 3, -13 + j * 3, 3, Math.min(3, 13 - (-13 + j * 3))); }
      ctx.restore();
      archLabel(ctx, p.x, p.y, 'DÉPART · ARRIVÉE', '#fff', 124);
    }
    function drawOverlay(ctx) {
      P.bridges.forEach((b) => {
        ctx.save(); ctx.translate(5, 7); strokeP(ctx, b, '#10200f', 22, { a: 0.35, cap: 'butt' }); ctx.restore();
        strokeP(ctx, b, '#8d8374', 22, { cap: 'butt' }); strokeP(ctx, b, '#55514a', 16, { cap: 'butt' });
        strokeP(ctx, b, '#e6e0d0', 1.4, { a: 0.8, cap: 'butt', dash: [6, 6] });
      });
      if (P.tunnelBand) {
        ctx.save(); ctx.clip(P.tunnelBand);
        ctx.drawImage(terrain, -400, -400, 3200, 2816);
        if (P.deck) drawRoad(ctx, P.deck, r1(dOff));
        ctx.restore();
        const n = tun.length, a0 = Math.atan2(tun[1][1] - tun[0][1], tun[1][0] - tun[0][0]), a1 = Math.atan2(tun[n - 1][1] - tun[n - 2][1], tun[n - 1][0] - tun[n - 2][0]);
        portal(ctx, tun[0], a0); portal(ctx, tun[n - 1], a1 + Math.PI);
      }
      startArch(ctx);
      arch(ctx, 4000, '#ff9f1c', 'DÉBUT DE LA MONTÉE · KM 4', '');
      arch(ctx, 12500, '#e0524a', 'SOMMET · FIN DE LA MONTÉE · KM 12,5', '630 m');
    }
    function drawMiniMont(ctx, Wd) {
      ctx.fillStyle = '#7fa55a'; ctx.fillRect(-1000, -1000, 5000, 4600);
      ctx.drawImage(terrain, -400, -400, 3200, 2816);
      water(ctx, 1.7);
      fillP(ctx, Wd.P.mPine, '#2f5a2d'); fillP(ctx, Wd.P.mLeaf, '#5f8f3d'); fillP(ctx, Wd.P.mLeafHi, '#86b556');
      strokeP(ctx, P.road, '#ffffff', 34); strokeP(ctx, P.road, '#2b2f36', 22); strokeP(ctx, P.climb, '#ff9f1c', 12);
      P.bridges.forEach((b) => { strokeP(ctx, b, '#8d8374', 30, { cap: 'butt' }); strokeP(ctx, b, '#55514a', 22, { cap: 'butt' }); });
    }
    // couche du coureur : dessus (pont, descente au-dessus du tunnel), tunnel (caché), ou normale
    const riderLayer = (d) => {
      const q = ((d % LEN) + LEN) % LEN;
      if (tun.length && q >= tm0 && q <= tm1) return 'tunnel';
      if (deck.length && q >= deckMin && q <= deckMax) return 'top';
      if (bridgeR.some((b) => (b[0] <= b[1] ? (q >= b[0] && q <= b[1]) : (q >= b[0] || q <= b[1])))) return 'top';
      return 'base';
    };
    const section = (d) => { const m = ((d % LEN) + LEN) % LEN, g = grad(m), nf = (v) => v.toFixed(1).replace('.', ',');
      if (m >= 4000 && m < 12500) return ['MONTÉE · ' + nf(g) + ' %', '#ff9f1c'];
      if (m >= 12500 && m < 16000) return ['DESCENTE · ' + nf(Math.abs(g)) + ' %', '#5aa9e6'];
      return ['VALLONNÉ · ' + (g >= 0 ? '+' : '−') + nf(Math.abs(g)) + ' %', '#3ddc84']; };

    return {
      L: {}, trees, posAt, mpu: LEN / cum[N], lap: LEN, vb,
      elev: (f) => alt(f * LEN), altM: alt, gradeM: grad,
      drawBase, drawOverlay, drawMini: drawMiniMont, riderLayer, section,
    };
  }

  // Boucle de Calpe (31 km) : tracé côtier Calpe → Benissa → Moraira, mer, villages, vignes, palmiers, point culminant
  function buildCalpe() {
    const S = 5, LEN = 31000, r1 = (n) => Math.round(n * 10) / 10;
    let seed = 23; const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
    const cr = (pts, closed, per) => { const n = pts.length, out = [], cnt = closed ? n : n - 1; for (let i = 0; i < cnt; i++) { const p1 = pts[i], p0 = closed ? pts[(i - 1 + n) % n] : pts[Math.max(i - 1, 0)], p2 = closed ? pts[(i + 1) % n] : pts[i + 1], p3 = closed ? pts[(i + 2) % n] : pts[Math.min(i + 2, n - 1)]; for (let k = 0; k < per; k++) { const t = k / per, t2 = t * t, t3 = t2 * t; out.push([0, 1].map((a) => 0.5 * (2 * p1[a] + (-p0[a] + p2[a]) * t + (2 * p0[a] - 5 * p1[a] + 4 * p2[a] - p3[a]) * t2 + (-p0[a] + 3 * p1[a] - 3 * p2[a] + p3[a]) * t3))); } } if (!closed) out.push(pts[n - 1]); return out; };
    const poly = (p, c) => 'M' + p.map((q) => r1(q[0]) + ' ' + r1(q[1])).join('L') + (c ? 'Z' : '');
    const circ = (x, y, r) => 'M' + r1(x - r) + ' ' + r1(y) + 'a' + r1(r) + ' ' + r1(r) + ' 0 1 0 ' + r1(2 * r) + ' 0a' + r1(r) + ' ' + r1(r) + ' 0 1 0 ' + r1(-2 * r) + ' 0';
    const hh_ = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
    const vn = (x, y) => { const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf); return (hh_(xi, yi) * (1 - u) + hh_(xi + 1, yi) * u) * (1 - v) + (hh_(xi, yi + 1) * (1 - u) + hh_(xi + 1, yi + 1) * u) * v; };
    // bruit identique à vn, avec les valeurs des nœuds précalculées sur une zone donnée (beaucoup plus rapide)
    const vnTable = (xa, xb, ya, yb) => { const x0 = Math.floor(Math.min(xa, xb)) - 1, y0 = Math.floor(Math.min(ya, yb)) - 1, w = Math.ceil(Math.max(xa, xb)) - x0 + 3, h = Math.ceil(Math.max(ya, yb)) - y0 + 3, T = new Float32Array(w * h);
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) T[j * w + i] = hh_(i + x0, j + y0);
      return (x, y) => { const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), o = (yi - y0) * w + (xi - x0); return (T[o] * (1 - u) + T[o + 1] * u) * (1 - v) + (T[o + w] * (1 - u) + T[o + w + 1] * u) * v; }; };
    const smo = (a, b, x) => { const q = Math.max(0, Math.min(1, (x - a) / (b - a))); return q * q * (3 - 2 * q); };
    const P = (x, y) => [(x - 840) * S, (y - 20) * S];

    // tracé GPS
    const RT = [[1097,432],[1093,452],[1085,461],[1060,459],[1040,458],[1022,455],[1012,444],[996,425],[988,410],[980,395],[975,380],[968,365],[960,352],[948,338],[930,327],[915,318],[902,308],[893,298],[889,288],[893,278],[889,268],[895,258],[903,245],[910,232],[912,220],[918,210],[925,190],[930,175],[935,160],[950,150],[960,138],[975,130],[990,122],[1000,118],[1012,122],[1030,115],[1050,105],[1075,95],[1090,88],[1105,75],[1115,73],[1125,85],[1140,100],[1160,107],[1185,113],[1200,117],[1202,135],[1203,150],[1195,165],[1185,175],[1178,185],[1195,195],[1215,202],[1228,212],[1232,225],[1230,240],[1238,255],[1248,270],[1257,284],[1251,298],[1240,308],[1222,310],[1215,320],[1200,322],[1197,335],[1212,345],[1198,355],[1183,358],[1186,370],[1172,382],[1155,392],[1147,406],[1128,420],[1110,430]];
    const R = cr(RT.map((p) => P(p[0], p[1])), true, 10), N = R.length, cum = [0];
    for (let i = 1; i <= N; i++) { const a = R[i - 1], b = R[i % N]; cum.push(cum[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1])); }
    const Mpt = cum.map((c) => c / cum[N] * LEN);
    const posAt = (m) => { m = ((m % LEN) + LEN) % LEN; let lo = 0, hi = N; while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (Mpt[mid] <= m) lo = mid; else hi = mid; } const a = R[lo], b = R[(lo + 1) % N], f = (m - Mpt[lo]) / ((Mpt[lo + 1] - Mpt[lo]) || 1); return { x: a[0] + (b[0] - a[0]) * f, y: a[1] + (b[1] - a[1]) * f, ang: Math.atan2(b[1] - a[1], b[0] - a[0]) }; };

    // profil d'altitude
    const TB = [[0,18],[.5,15],[1,9],[1.5,10],[2,28],[2.5,40],[3,63],[3.5,60],[4,55],[4.5,58],[5,70],[5.5,73],[6,97],[6.5,119],[7,122],[7.3,112],[7.6,140],[8,142],[8.2,133],[8.6,165],[9,215],[9.3,237],[9.6,233],[10,240],[10.5,235],[11,258],[11.5,259],[12,262],[12.4,274],[12.8,268],[13.5,250],[14,230],[14.5,240],[15,228],[15.5,205],[16,190],[16.4,215],[17,187],[17.5,193],[18,205],[18.6,230],[19,224],[19.5,200],[20,195],[20.5,150],[21,110],[21.5,80],[22,35],[22.1,20],[22.7,38],[23.3,35],[23.6,55],[24,70],[24.5,52],[25,48],[25.5,40],[26,25],[26.2,15],[26.6,25],[27,32],[27.5,30],[27.8,42],[28.2,35],[28.7,12],[29,8],[30,10],[30.5,8],[31,20]];
    const lin = (k) => { let i = 0; while (i < TB.length - 2 && TB[i + 1][0] <= k) i++; const a = TB[i], b = TB[i + 1]; return a[1] + (b[1] - a[1]) * Math.max(0, Math.min(1, (k - a[0]) / (b[0] - a[0]))); };
    let AS = []; for (let i = 0; i <= 620; i++) AS.push(lin(i * 0.05));
    for (let p = 0; p < 2; p++) { const B = AS; AS = B.map((v, i) => { let s = 0, c = 0; for (let k = -2; k <= 2; k++) { const j = i + k; if (j >= 0 && j <= 620) { s += B[j]; c++; } } return s / c; }); }
    let pk = 0; AS.forEach((v, i) => { if (v > AS[pk]) pk = i; }); const mPeak = pk * 50, aPeak = AS[pk];
    const alt = (m) => { m = ((m % LEN) + LEN) % LEN; const s = m / 50, i = Math.floor(s); return AS[i] + (AS[Math.min(i + 1, 620)] - AS[i]) * (s - i); };
    const grad = (m) => (alt(m + 80) - alt(m - 80)) / 160 * 100;

    // côte (mer au sud et à l'est)
    const SP = [[1450,90],[1300,120],[1290,130],[1280,200],[1275,260],[1274,300],[1268,330],[1250,345],[1236,350],[1232,362],[1222,372],[1208,380],[1196,394],[1180,408],[1168,422],[1160,436],[1150,448],[1142,462],[1141,480],[1140,500],[1132,520],[1122,527],[1110,515],[1104,495],[1100,478],[1092,472],[1070,474],[1045,473],[1022,470],[1002,462],[985,470],[960,492],[930,515],[880,545],[820,580],[800,640],[800,700],[1450,700]];
    const SPs = cr(SP.map((p) => P(p[0], p[1])), true, 6);
    // distance à la route par cases (même résultat qu'en parcourant tout le tracé, pour les tests de proximité)
    const RB = 60, rbk = new Map();
    R.forEach((p) => { const key = Math.floor(p[0] / RB) + ',' + Math.floor(p[1] / RB); let a = rbk.get(key); if (!a) { a = []; rbk.set(key, a); } a.push(p); });
    const nearRoad = (x, y, lim) => { const bx = Math.floor(x / RB), by = Math.floor(y / RB); for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const a = rbk.get((bx + i) + ',' + (by + j)); if (a) for (let k = 0; k < a.length; k++) if (Math.hypot(a[k][0] - x, a[k][1] - y) < lim) return true; } return false; };

    // relief
    const OX = -400, OY = -300, GW = 401, GH = 401, CS = 8, Hg = new Float32Array(GW * GH), SDg = new Float32Array(GW * GH);
    const hp = []; for (let i = 0; i < N; i += 4) hp.push([R[i][0], R[i][1], alt(Mpt[i]), 130]);
    [[1040,250,230,260],[1010,170,200,200],[1100,200,170,200],[930,260,190,220],[800,250,200,300],[1100,300,120,200],[1122,500,300,55]].forEach((q) => { const p = P(q[0], q[1]); hp.push([p[0], p[1], q[2], q[3]]); });
    const vnG1 = vnTable(0, GW * 0.2, 0, GH * 0.2), vnG2 = vnTable(0, GW * 0.55, 0, GH * 0.55);
    // distance signée à la côte, accélérée : segments rangés par cases (distance plafonnée à SDMAX, suffisant pour le dégradé de la mer),
    // et intérieur/extérieur calculé une fois par rangée (mêmes croisements que sdAt)
    const SDMAX = 420, SB = 210, segB = new Map(), NS = SPs.length;
    for (let i = 0, j = NS - 1; i < NS; j = i++) { const a = SPs[i], b = SPs[j], x0 = Math.floor((Math.min(a[0], b[0]) - SDMAX) / SB), x1 = Math.floor((Math.max(a[0], b[0]) + SDMAX) / SB), y0 = Math.floor((Math.min(a[1], b[1]) - SDMAX) / SB), y1 = Math.floor((Math.max(a[1], b[1]) + SDMAX) / SB); for (let bx = x0; bx <= x1; bx++) for (let by = y0; by <= y1; by++) { const k = bx + ',' + by; let l = segB.get(k); if (!l) { l = []; segB.set(k, l); } l.push(i); } }
    const sdRow = (y) => { const xs = []; for (let i = 0, j = NS - 1; i < NS; j = i++) { const a = SPs[i], b = SPs[j]; if ((a[1] > y) !== (b[1] > y)) xs.push((b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]); } return xs; };
    const sdFast = (x, y, xs) => { let c = 0; for (let k = 0; k < xs.length; k++) if (x < xs[k]) c++; let md = SDMAX; const l = segB.get(Math.floor(x / SB) + ',' + Math.floor(y / SB));
      if (l) for (let q = 0; q < l.length; q++) { const i = l[q], a = SPs[i], b = SPs[(i - 1 + NS) % NS], dx = b[0] - a[0], dy = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1))), ex = x - a[0] - t * dx, ey = y - a[1] - t * dy, d2 = ex * ex + ey * ey; if (d2 < md * md) md = Math.sqrt(d2); }
      return c & 1 ? md : -md; };
    for (let gy = 0; gy < GH; gy++) { const rowX = sdRow(gy * CS + OY); for (let gx = 0; gx < GW; gx++) {
      const x = gx * CS + OX, y = gy * CS + OY, sd = sdFast(x, y, rowX); SDg[gy * GW + gx] = sd;
      if (sd > 0) { Hg[gy * GW + gx] = 0; continue; }
      let s = 0, w = 0; for (let k = 0; k < hp.length; k++) { const q = hp[k], dx = x - q[0], dy = y - q[1], d2 = dx * dx + dy * dy, r3 = 3 * q[3]; if (d2 > r3 * r3) continue; const e = Math.exp(-d2 / (2 * q[3] * q[3])); s += e * q[2]; w += e; }
      let h = s / (w + 0.12); const f = Math.min(1, h / 60); h += ((vnG1(gx * 0.2, gy * 0.2) - 0.5) * 14 + (vnG2(gx * 0.55, gy * 0.55) - 0.5) * 5) * f; Hg[gy * GW + gx] = h * smo(0, 30, -sd);
    } }
    const bil = (A, x, y) => { const gx = Math.min(GW - 1.001, Math.max(0, (x - OX) / CS)), gy = Math.min(GH - 1.001, Math.max(0, (y - OY) / CS)), x0 = gx | 0, y0 = gy | 0, fx = gx - x0, fy = gy - y0, i = y0 * GW + x0; return (A[i] * (1 - fx) + A[i + 1] * fx) * (1 - fy) + (A[i + GW] * (1 - fx) + A[i + GW + 1] * fx) * fy; };
    const Hs = (x, y) => bil(Hg, x, y), SDs = (x, y) => bil(SDg, x, y);
    const slopeAt = (x, y) => Math.hypot(Hs(x + 8, y) - Hs(x - 8, y), Hs(x, y + 8) - Hs(x, y - 8)) / 16;
    const landU = (x, y) => vn(x * 0.0016, y * 0.0016) * 0.65 + vn(x * 0.005 + 7, y * 0.005) * 0.35;
    const ZN = [[1030,452,38,.35],[1120,436,30,.3],[1240,300,34,.5],[1215,215,26,.2],[1070,95,36,.1],[960,380,13,.4]].map((z) => { const p = P(z[0], z[1]); return [p[0], p[1], z[2] * S, z[3]]; });
    const inZone = (x, y, k) => ZN.some((z) => Math.hypot(x - z[0], y - z[1]) < z[2] * (k || 1.05));

    // image du terrain (1 pixel = 2,5 unités)
    const IW = 1280, PXU = 3200 / IW, terrain = document.createElement('canvas'); terrain.width = IW; terrain.height = IW;
    { const c2 = terrain.getContext('2d'), im = c2.createImageData(IW, IW), D = im.data, L = [-0.55, -0.6, 0.58], ln = Math.hypot(L[0], L[1], L[2]), flat = L[2] / ln, K = 3;
      const FOR = [88,116,66], DRY = [170,166,104], TER = [188,121,79], VIN = [126,160,78], VIN2 = [172,180,104], ROCK = [162,153,132], URB = [214,205,186], PEB = [234,228,214], SHA = [96,196,184], DEP = [22,90,150];
      const HP = new Float32Array(IW * IW), SDP = new Float32Array(IW * IW);
      for (let py = 0; py < IW; py++) for (let px = 0; px < IW; px++) { const x = px * PXU + OX, y = py * PXU + OY; HP[py * IW + px] = Hs(x, y); SDP[py * IW + px] = SDs(x, y); }
      const hA = (px, py) => HP[(py < 0 ? 0 : py >= IW ? IW - 1 : py) * IW + (px < 0 ? 0 : px >= IW ? IW - 1 : px)];
      const xMin = OX, xMax = OX + 3200, yMin = OY, yMax = OY + 3200;
      const nS1 = vnTable(xMin * 0.04, xMax * 0.04, yMin * 0.04, yMax * 0.04), nS2 = vnTable(xMin * 0.14, xMax * 0.14, yMin * 0.14, yMax * 0.14);
      const nP1 = vnTable(0, IW * 0.3, 0, IW * 0.3), nP2 = vnTable(0, IW, 0, IW);
      const nU1 = vnTable(xMin * 0.0016, xMax * 0.0016, yMin * 0.0016, yMax * 0.0016), nU2 = vnTable(xMin * 0.005 + 7, xMax * 0.005 + 7, yMin * 0.005, yMax * 0.005);
      let c0 = 0, c1 = 0, c2v = 0;
      const set = (a) => { c0 = a[0]; c1 = a[1]; c2v = a[2]; };
      const mix = (b0, b1, b2, t) => { c0 += (b0 - c0) * t; c1 += (b1 - c1) * t; c2v += (b2 - c2v) * t; };
      for (let py = 0; py < IW; py++) for (let px = 0; px < IW; px++) {
        const x = px * PXU + OX, y = py * PXU + OY, sd = SDP[py * IW + px], o = (py * IW + px) * 4;
        if (sd > 0) {
          const n = nS1(x * 0.04, y * 0.04) * 0.5 + nS2(x * 0.14, y * 0.14) * 0.3; set(SHA); mix(DEP[0], DEP[1], DEP[2], smo(0, 300, sd));
          const k = 0.9 + n * 0.2; c0 *= k; c1 *= k; c2v *= k;
          if (sd < 14) mix(238, 247, 242, (1 - sd / 14) * 0.75);
        } else {
          const h = HP[py * IW + px], dx = (hA(px + 3, py) - hA(px - 3, py)) / (6 * PXU), dy = (hA(px, py + 3) - hA(px, py - 3)) / (6 * PXU), nx = -dx * K, ny = -dy * K, nl = Math.sqrt(nx * nx + ny * ny + 1), sh = ((nx * L[0] + ny * L[1] + L[2]) / (nl * ln)) / flat, sl = Math.sqrt(dx * dx + dy * dy), rk = smo(0.22, 0.7, sl), hf = Math.min(1, h / 260), nz = nP1(px * 0.3, py * 0.3) * 0.6 + nP2(px, py) * 0.4, u = nU1(x * 0.0016, y * 0.0016) * 0.65 + nU2(x * 0.005 + 7, y * 0.005) * 0.35;
          let uw = 0; for (let zi = 0; zi < ZN.length; zi++) { const z = ZN[zi], ddx = x - z[0], ddy = y - z[1], d2 = ddx * ddx + ddy * ddy; if (d2 < z[2] * z[2]) uw = Math.max(uw, smo(1, 0.7, Math.sqrt(d2) / z[2])); }
          const st = 0.5 + 0.5 * Math.sin((x * 0.94 + y * 0.34) * 0.62);
          set(FOR); mix(DRY[0], DRY[1], DRY[2], smo(0.38, 0.42, u));
          const tk = 0.95 + 0.1 * st; mix(TER[0] * tk, TER[1] * tk, TER[2] * tk, smo(0.48, 0.52, u));
          mix(VIN[0] + (VIN2[0] - VIN[0]) * st, VIN[1] + (VIN2[1] - VIN[1]) * st, VIN[2] + (VIN2[2] - VIN[2]) * st, smo(0.6, 0.64, u));
          const nk = 0.9 + nz * 0.2; c0 *= nk; c1 *= nk; c2v *= nk;
          const mxr = Math.min(1, rk * 0.95 + hf * 0.3) * (1 - uw), band = rk > 0.15 ? 0.08 * Math.sin(h * 0.6 + nz * 6) : 0, rkk = 0.84 + nz * 0.3 + band;
          mix(ROCK[0] * rkk, ROCK[1] * rkk, ROCK[2] * rkk, mxr);
          const uk = 0.94 + nz * 0.1; mix(URB[0] * uk, URB[1] * uk, URB[2] * uk, uw * 0.9);
          if (sd > -18) mix(PEB[0], PEB[1], PEB[2], smo(-18, -5, sd));
          if (sd <= -6) { const m = Math.max(0.35, Math.min(1.55, sh)); c0 *= m; c1 *= m; c2v *= m; }
        }
        D[o] = Math.min(255, c0); D[o + 1] = Math.min(255, c1); D[o + 2] = Math.min(255, c2v); D[o + 3] = 255;
      }
      c2.putImageData(im, 0, 0); }

    // pins (rangés par cases), oliviers, maisons, palmiers
    const trees = [];
    for (let k = 0, cnt = 0; k < 40000 && cnt < 3600; k++) { const b = R[(rnd() * N) | 0], a = rnd() * 6.283, d = 22 + rnd() * 420, x = b[0] + Math.cos(a) * d, y = b[1] + Math.sin(a) * d, r = (6 + rnd() * 3.5) * 1.25; if (x < OX || y < OY || x > OX + 3200 || y > OY + 3200 || SDs(x, y) > -22 || inZone(x, y) || nearRoad(x, y, r + 16)) continue; const u = landU(x, y); if (rnd() > (u < 0.42 ? 1 : 0.18)) continue; if (slopeAt(x, y) > 0.5 || (Hs(x, y) > 230 && rnd() < 0.5)) continue; trees.push({ x, y, r, pine: true }); cnt++; }
    let olS = '', oliv = '', olivH = '';
    for (let k = 0, cnt = 0; k < 40000 && cnt < 1900; k++) { const b = R[(rnd() * N) | 0], a = rnd() * 6.283, d = 30 + rnd() * 380; const x = Math.round((b[0] + Math.cos(a) * d) / 20) * 20 + (rnd() - 0.5) * 3, y = Math.round((b[1] + Math.sin(a) * d) / 20) * 20 + (rnd() - 0.5) * 3; const u = landU(x, y); if (u < 0.52 || u > 0.61 || SDs(x, y) > -24 || inZone(x, y, 1.1) || nearRoad(x, y, 24) || slopeAt(x, y) > 0.25) continue; olS += circ(x + 2, y + 3, 5.2); oliv += circ(x, y, 5); olivH += circ(x - 1.3, y - 1.6, 2.8); cnt++; }
    let hSh = '', hWl = '', hRi = ''; const hRs = ['', '', '', '']; const occ = new Set(), palmD = []; let hc = 0;
    const addH = (x, y, w, h, an) => { const c = Math.cos(an), s = Math.sin(an), q = (dx, dy, ox, oy) => [x + dx * c - dy * s + ox, y + dx * s + dy * c + oy], cs = [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]]; hSh += poly(cs.map((p) => q(p[0], p[1], 3, 4)), true); hWl += poly(cs.map((p) => q(p[0], p[1], 0, 3)), true); hRs[(rnd() * 4) | 0] += poly(cs.map((p) => q(p[0], p[1], 0, 0)), true); hRi += poly([q(-w / 2, 0, 0, 0), q(w / 2, 0, 0, 0)], false); hc++; };
    ZN.forEach((z, zi) => { const [zx, zy, zr, za] = z, c = Math.cos(za), s = Math.sin(za); for (let k = 0; k < 5000; k++) { const a = rnd() * 6.283, d = Math.sqrt(rnd()) * zr * (0.85 + 0.3 * vn(a * 2, zi)), px = Math.cos(a) * d, py = Math.sin(a) * d, ux = Math.round((px * c + py * s) / 26) * 26, vy = Math.round((-px * s + py * c) / 24) * 24, key = zi * 1e8 + ux * 1e4 + vy; if (occ.has(key)) continue; const x = zx + ux * c - vy * s + (rnd() - 0.5) * 3, y = zy + ux * s + vy * c + (rnd() - 0.5) * 3; if (Math.hypot(x - zx, y - zy) > zr || SDs(x, y) > -30 || nearRoad(x, y, 26) || slopeAt(x, y) > 0.4) continue; occ.add(key); addH(x, y, 15 + rnd() * 8, 12 + rnd() * 6, za + (rnd() - 0.5) * 0.06); if (rnd() < 0.3) palmD.push([x + (rnd() < 0.5 ? -1 : 1) * (13 + rnd() * 3), y + 10 + rnd() * 4]); } });
    for (let k = 0; k < 4000 && hc < 520; k++) { const b = R[(rnd() * N) | 0], a = rnd() * 6.283, d = 45 + rnd() * 230, x = b[0] + Math.cos(a) * d, y = b[1] + Math.sin(a) * d, u = landU(x, y); if (SDs(x, y) > -30 || inZone(x, y, 1.15) || nearRoad(x, y, 30) || u < 0.42 || slopeAt(x, y) > 0.3 || rnd() < 0.5) continue; addH(x, y, 13 + rnd() * 6, 11 + rnd() * 5, rnd() * 0.5 - 0.2); if (rnd() < 0.6) palmD.push([x + 14, y + 10]); }
    let pfr = '', pfl = '', pst = '', ptr = '';
    palmD.forEach(([x, y]) => { pst += circ(x + 3, y + 4, 9); ptr += circ(x, y, 2.3); const a0 = rnd() * 6; for (let k = 0; k < 9; k++) { const a = a0 + k * 0.698, Lf = 9 + (k % 2) * 2.5; pfr += 'M' + r1(x) + ' ' + r1(y) + 'L' + r1(x + Math.cos(a) * Lf) + ' ' + r1(y + Math.sin(a) * Lf); pfl += 'M' + r1(x) + ' ' + r1(y) + 'L' + r1(x + Math.cos(a) * Lf * 0.7) + ' ' + r1(y + Math.sin(a) * Lf * 0.7); } });
    // trottoirs en brique dans les villages, bornes en béton dans les montées
    const urbF = R.map((p) => inZone(p[0], p[1], 0.95)); let walks = '';
    for (let i = 0; i < N; i++) if (urbF[i] && !urbF[(i - 1 + N) % N]) { let j = i; while (urbF[(j + 1) % N] && j < i + N) j++; const sq = []; for (let k = i - 2; k <= j + 2; k++) sq.push(R[(k + N) % N]); walks += poly(sq, false); }
    let bol = '', bolS = '';
    for (let i = 4; i < N - 4; i += 7) { const m = Mpt[i]; if (urbF[i] || Math.abs(grad(m)) < 3.5 || SDs(R[i][0], R[i][1]) > -60) continue; const a = R[i - 1], b = R[i + 1], an = Math.atan2(b[1] - a[1], b[0] - a[0]), x = R[i][0] - Math.sin(an) * 12.5, y = R[i][1] + Math.cos(an) * 12.5; bol += poly([[x - 2.8, y - 2.8], [x + 2.8, y - 2.8], [x + 2.8, y + 2.8], [x - 2.8, y + 2.8]], true); bolS += poly([[x, y], [x + 5, y + 1.5], [x + 5, y + 6.5], [x, y + 5]], true); }
    const Pp = {
      road: new Path2D(poly(R, true)), olS: new Path2D(olS), oliv: new Path2D(oliv), olivH: new Path2D(olivH),
      hSh: new Path2D(hSh), hWl: new Path2D(hWl), hRi: new Path2D(hRi), hRs: hRs.map((d) => new Path2D(d || 'M0 0')),
      pst: new Path2D(pst), pfr: new Path2D(pfr), pfl: new Path2D(pfl), ptr: new Path2D(ptr),
      walks: new Path2D(walks || 'M0 0'), bol: new Path2D(bol || 'M0 0'), bolS: new Path2D(bolS || 'M0 0'),
    };
    { const p = posAt(0), tx = Math.cos(p.ang), ty = Math.sin(p.ang), nx = -ty, ny = tx, Q = (u, v) => [p.x + tx * u + nx * v, p.y + ty * u + ny * v]; let wd = '', bd = '';
      for (let c = 0; c < 2; c++) for (let j = 0; j < 8; j++) { const q = poly([Q(-4 + c * 4, -8 + j * 2), Q(c * 4, -8 + j * 2), Q(c * 4, -6 + j * 2), Q(-4 + c * 4, -6 + j * 2)], true); if ((c + j) % 2) wd += q; else bd += q; }
      Pp.checkW = new Path2D(wd); Pp.checkB = new Path2D(bd); }
    // vue de la minicarte (comme la maquette : marge, puis léger zoom)
    const xs = R.map((p) => p[0]), ys = R.map((p) => p[1]), bx0 = Math.min(...xs) - 220, by0 = Math.min(...ys) - 200, bw = Math.max(...xs) + 220 - bx0, bh = Math.max(...ys) + 260 - by0, zm = 1.1;
    const vb = { x: bx0 + (bw - bw / zm) / 2, y: by0 + (bh - bh / zm) / 2, w: bw / zm, h: bh / zm };

    const strokeP = (ctx, p, col, w, o) => { o = o || {}; ctx.globalAlpha = o.a == null ? 1 : o.a; ctx.strokeStyle = col; ctx.lineWidth = w; ctx.lineCap = o.cap || 'round'; ctx.lineJoin = 'round'; ctx.setLineDash(o.dash || []); ctx.stroke(p); ctx.globalAlpha = 1; ctx.setLineDash([]); };
    const fillP = (ctx, p, col, a) => { ctx.globalAlpha = a == null ? 1 : a; ctx.fillStyle = col; ctx.fill(p); ctx.globalAlpha = 1; };
    function houses(ctx) {
      fillP(ctx, Pp.hSh, '#2a2418', 0.28); fillP(ctx, Pp.hWl, '#f5f0e4'); strokeP(ctx, Pp.hWl, '#cfc6b2', 0.5);
      ['#c1603c', '#cf7248', '#b45532', '#da8650'].forEach((c, i) => { fillP(ctx, Pp.hRs[i], c); strokeP(ctx, Pp.hRs[i], '#f2ead8', 0.7); });
      strokeP(ctx, Pp.hRi, '#8a3f24', 0.9, { cap: 'butt' });
    }
    function drawBase(ctx, bounds, Wd) {
      ctx.fillStyle = '#c9b98a'; ctx.fillRect(-3000, -3000, 9000, 9000);
      ctx.imageSmoothingEnabled = true; ctx.drawImage(terrain, OX, OY, 3200, 3200);
      const cells = []; const c0 = Math.floor((bounds.x0 - 20) / Wd.CELL), c1 = Math.floor((bounds.x1 + 20) / Wd.CELL), rr0 = Math.floor((bounds.y0 - 20) / Wd.CELL), rr1 = Math.floor((bounds.y1 + 20) / Wd.CELL);
      for (let cx = c0; cx <= c1; cx++) for (let cy = rr0; cy <= rr1; cy++) { const c = Wd.treeCells.get(cx + ',' + cy); if (c) cells.push(c); }
      cells.forEach((c) => fillP(ctx, c.shadow, '#14230f', 0.3)); fillP(ctx, Pp.olS, '#14230f', 0.3);
      fillP(ctx, Pp.oliv, '#8d9b63'); fillP(ctx, Pp.olivH, '#b8c48b');
      cells.forEach((c) => fillP(ctx, c.pine, '#2f5b2e')); cells.forEach((c) => fillP(ctx, c.pineHi, '#4e7f3a'));
      houses(ctx);
      fillP(ctx, Pp.pst, '#1b2a12', 0.25); strokeP(ctx, Pp.pfr, '#3d7a35', 3); strokeP(ctx, Pp.pfl, '#8fb84a', 1.5); fillP(ctx, Pp.ptr, '#54402a');
      strokeP(ctx, Pp.walks, '#a9a396', 35); strokeP(ctx, Pp.walks, '#c98a6c', 31);
      ctx.save(); ctx.translate(2.5, 4.5); strokeP(ctx, Pp.road, '#10200f', 19, { a: 0.28 }); ctx.restore();
      strokeP(ctx, Pp.road, '#f4f1e8', 19); strokeP(ctx, Pp.road, '#585b61', 16);
      strokeP(ctx, Pp.road, '#f1eee6', 1.4, { a: 0.92, cap: 'butt', dash: [8, 7] });
      fillP(ctx, Pp.bolS, '#10200f', 0.3); fillP(ctx, Pp.bol, '#d6caa6'); strokeP(ctx, Pp.bol, '#9d9170', 0.7);
      fillP(ctx, Pp.checkW, '#ffffff'); fillP(ctx, Pp.checkB, '#14171c');
    }
    function archLabel(ctx, x, y, txt, col) {
      ctx.font = '700 13px "Barlow Condensed", "Arial Narrow", sans-serif'; const w = ctx.measureText(txt).width + 22;
      ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(x - w / 2, y - 48, w, 23, 6); else ctx.rect(x - w / 2, y - 48, w, 23);
      ctx.fillStyle = '#14171c'; ctx.fill(); ctx.lineWidth = 1.6; ctx.strokeStyle = col; ctx.stroke();
      ctx.font = '700 13px "Barlow Condensed", "Arial Narrow", sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#fff'; ctx.fillText(txt, x, y - 36.5);
      ctx.beginPath(); ctx.moveTo(x, y - 26); ctx.lineTo(x, y - 18); ctx.lineWidth = 1.2; ctx.strokeStyle = '#fff'; ctx.stroke();
    }
    function drawOverlay(ctx) {
      { const p = posAt(mPeak), txt = 'POINT CULMINANT · ' + Math.round(aPeak) + ' M · KM ' + (mPeak / 1000).toFixed(1).replace('.', ',');
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.ang);
        ctx.globalAlpha = 0.3; ctx.fillStyle = '#10200f'; ctx.fillRect(2.5, -7, 7, 28); ctx.globalAlpha = 1;
        ctx.fillStyle = '#14171c'; ctx.beginPath(); ctx.arc(0, -14, 3.2, 0, Math.PI * 2); ctx.arc(0, 14, 3.2, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#e0524a'; ctx.fillRect(-2.5, -13, 5, 26); ctx.lineWidth = 0.8; ctx.strokeStyle = '#fff'; ctx.strokeRect(-2.5, -13, 5, 26);
        ctx.restore(); archLabel(ctx, p.x, p.y, txt, '#e0524a'); }
      { const p = posAt(0);
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.ang);
        ctx.globalAlpha = 0.3; ctx.fillStyle = '#10200f'; ctx.fillRect(2.5, -7, 7, 28); ctx.globalAlpha = 1;
        ctx.fillStyle = '#14171c'; ctx.beginPath(); ctx.arc(0, -15, 3.4, 0, Math.PI * 2); ctx.arc(0, 15, 3.4, 0, Math.PI * 2); ctx.fill();
        ctx.fillRect(-3.5, -14, 7, 28); ctx.lineWidth = 0.8; ctx.strokeStyle = '#fff'; ctx.strokeRect(-3.5, -14, 7, 28);
        for (let i = 0; i < 2; i++) for (let j = 0; j < 9; j++) { ctx.fillStyle = (i + j) % 2 ? '#14171c' : '#fff'; ctx.fillRect(-3 + i * 3, -13 + j * 3, 3, Math.min(3, 13 - (-13 + j * 3))); }
        ctx.restore(); archLabel(ctx, p.x, p.y, 'DÉPART · ARRIVÉE', '#fff'); }
    }
    function drawMiniCalpe(ctx) {
      ctx.fillStyle = '#c9b98a'; ctx.fillRect(-3000, -3000, 9000, 9000);
      ctx.drawImage(terrain, OX, OY, 3200, 3200);
      houses(ctx);
      strokeP(ctx, Pp.road, '#ffffff', 36); strokeP(ctx, Pp.road, '#2b2f36', 24);
    }
    const section = (d) => { const m = ((d % LEN) + LEN) % LEN, g = grad(m), gs = (alt(m + 300) - alt(m - 300)) / 6, nf = (v) => v.toFixed(1).replace('.', ',');
      if (gs > 2.2) return ['MONTÉE · ' + nf(Math.abs(g)) + ' %', '#ff9f1c'];
      if (gs < -2.2) return ['DESCENTE · ' + nf(Math.abs(g)) + ' %', '#5aa9e6'];
      return ['ROULANT · ' + (g >= 0 ? '+' : '−') + nf(Math.abs(g)) + ' %', '#3ddc84']; };

    return {
      L: {}, trees, posAt, mpu: LEN / cum[N], lap: LEN, vb,
      elev: (f) => alt(f * LEN), altM: alt, gradeM: grad,
      drawBase, drawOverlay, drawMini: drawMiniCalpe, section,
      markers: [[mPeak, '#e0524a']], elevMarkers: [[mPeak, '#e0524a', 'Sommet ' + Math.round(aPeak) + ' m']],
    };
  }

  // Circuit Gilles-Villeneuve (4,36 km) : île entourée d'eau, parc boisé, quasi plat
  function buildGV() {
    const LEN = 4361, r1 = (n) => Math.round(n * 10) / 10;
    let seed = 23; const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
    const cr = (pts, closed, per) => { const n = pts.length, out = [], cnt = closed ? n : n - 1; for (let i = 0; i < cnt; i++) { const p1 = pts[i], p0 = closed ? pts[(i - 1 + n) % n] : pts[Math.max(i - 1, 0)], p2 = closed ? pts[(i + 1) % n] : pts[i + 1], p3 = closed ? pts[(i + 2) % n] : pts[Math.min(i + 2, n - 1)]; for (let k = 0; k < per; k++) { const t = k / per, t2 = t * t, t3 = t2 * t; out.push([0, 1].map((a) => 0.5 * (2 * p1[a] + (-p0[a] + p2[a]) * t + (2 * p0[a] - 5 * p1[a] + 4 * p2[a] - p3[a]) * t2 + (-p0[a] + 3 * p1[a] - 3 * p2[a] + p3[a]) * t3))); } } if (!closed) out.push(pts[n - 1]); return out; };
    const poly = (p, c) => 'M' + p.map((q) => r1(q[0]) + ' ' + r1(q[1])).join('L') + (c ? 'Z' : '');
    const hh_ = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
    const vn = (x, y) => { const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf); return (hh_(xi, yi) * (1 - u) + hh_(xi + 1, yi) * u) * (1 - v) + (hh_(xi, yi + 1) * (1 - u) + hh_(xi + 1, yi + 1) * u) * v; };
    const vnTable = (xa, xb, ya, yb) => { const x0 = Math.floor(Math.min(xa, xb)) - 1, y0 = Math.floor(Math.min(ya, yb)) - 1, w = Math.ceil(Math.max(xa, xb)) - x0 + 3, h = Math.ceil(Math.max(ya, yb)) - y0 + 3, T = new Float32Array(w * h);
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) T[j * w + i] = hh_(i + x0, j + y0);
      return (x, y) => { const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), o = (yi - y0) * w + (xi - x0); return (T[o] * (1 - u) + T[o + 1] * u) * (1 - v) + (T[o + w] * (1 - u) + T[o + w + 1] * u) * v; }; };
    const smo = (a, b, x) => { const q = Math.max(0, Math.min(1, (x - a) / (b - a))); return q * q * (3 - 2 * q); };
    const P = (x, y) => [(x - 30) * 3.7, (y - 30) * 3.7];
    const RT = [[684.3,283.8],[693.4,288.0],[702.5,292.2],[711.3,296.9],[719.8,302.2],[727.9,308.0],[735.7,314.2],[743.3,320.7],[750.8,327.4],[758.2,334.1],[766.8,339.0],[776.7,340.2],[786.4,338.0],[795.7,334.3],[804.8,330.2],[814.2,326.7],[824.0,325.0],[833.9,326.0],[842.6,330.8],[846.7,339.7],[846.8,349.6],[842.4,358.5],[835.1,365.3],[827.0,371.2],[818.3,376.1],[809.3,380.5],[800.4,385.0],[791.7,389.1],[782.5,393.0],[773.2,396.8],[763.9,400.5],[754.5,404.0],[745.2,407.5],[735.8,410.9],[726.0,413.0],[716.0,412.7],[706.6,409.7],[697.6,405.3],[688.1,402.2],[678.1,401.7],[668.3,403.4],[658.7,406.1],[649.2,409.5],[639.5,411.9],[629.6,413.2],[619.6,413.5],[609.7,412.7],[599.8,411.0],[590.2,408.5],[580.7,405.2],[571.6,401.2],[562.7,396.5],[554.2,391.3],[545.9,385.6],[538.1,379.5],[530.5,372.9],[522.9,366.5],[513.7,362.6],[504.9,366.2],[500.9,375.3],[497.4,384.6],[492.0,393.0],[484.1,398.9],[474.2,399.5],[464.8,396.2],[456.0,391.4],[447.3,386.6],[438.6,381.7],[429.9,376.6],[421.3,371.6],[412.7,366.5],[404.1,361.4],[395.5,356.3],[386.9,351.2],[378.3,346.0],[369.7,340.9],[361.2,335.7],[352.8,330.3],[345.0,324.0],[337.3,317.6],[329.6,311.2],[322.0,304.8],[314.3,298.4],[306.6,292.0],[298.8,285.7],[290.9,279.6],[283.3,273.2],[275.9,266.4],[270.1,258.3],[269.4,248.5],[270.1,238.5],[269.3,228.5],[266.0,219.2],[259.7,211.5],[252.4,204.6],[245.1,197.8],[237.8,191.0],[230.4,184.2],[223.1,177.4],[215.8,170.6],[208.4,163.8],[201.1,157.0],[193.7,150.2],[186.4,143.5],[179.0,136.7],[171.6,129.9],[164.3,123.1],[156.9,116.4],[149.5,109.6],[142.1,103.0],[133.4,98.0],[124.2,94.1],[114.9,90.4],[105.7,86.5],[96.4,82.8],[87.1,79.1],[77.9,75.4],[68.6,71.6],[59.4,67.6],[50.3,63.6],[43.9,56.2],[45.4,46.5],[53.0,40.5],[62.9,40.7],[72.4,43.8],[81.9,46.8],[91.3,50.1],[100.7,53.5],[110.1,56.9],[119.6,60.2],[129.1,63.4],[138.7,66.2],[148.5,68.1],[158.3,70.1],[168.0,72.2],[177.8,74.3],[187.6,76.5],[197.3,78.7],[207.1,80.8],[216.9,83.0],[226.6,85.2],[236.4,87.3],[246.0,90.0],[255.5,93.0],[265.0,96.2],[274.5,99.4],[284.0,102.6],[293.4,105.9],[302.9,109.2],[312.3,112.5],[321.8,115.8],[331.2,119.1],[340.6,122.5],[350.0,125.8],[359.4,129.3],[368.7,132.8],[378.1,136.3],[387.4,140.0],[396.7,143.7],[406.0,147.5],[415.2,151.3],[424.4,155.1],[433.7,159.0],[442.9,162.8],[452.1,166.7],[461.3,170.6],[470.6,174.4],[479.8,178.3],[489.0,182.2],[498.2,186.1],[507.4,189.9],[516.6,193.8],[525.9,197.7],[535.1,201.6],[544.3,205.5],[553.5,209.3],[562.6,213.6],[566.9,221.9],[567.7,231.7],[576.1,236.7],[585.4,240.4],[594.7,244.3],[603.9,248.2],[613.0,252.1],[622.2,256.1],[631.4,260.1],[640.5,264.2],[649.6,268.2],[658.8,272.3],[667.9,276.4],[677.0,280.5]];
    const R = cr(RT.map((p) => P(p[0], p[1])), true, 4), N = R.length, cum = [0];
    for (let i = 1; i <= N; i++) { const a = R[i - 1], b = R[i % N]; cum.push(cum[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1])); }
    const Mpt = cum.map((c) => c / cum[N] * LEN);
    const posAt = (m) => { m = ((m % LEN) + LEN) % LEN; let lo = 0, hi = N; while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (Mpt[mid] <= m) lo = mid; else hi = mid; } const a = R[lo], b = R[(lo + 1) % N], f = (m - Mpt[lo]) / ((Mpt[lo + 1] - Mpt[lo]) || 1); return { x: a[0] + (b[0] - a[0]) * f, y: a[1] + (b[1] - a[1]) * f, ang: Math.atan2(b[1] - a[1], b[0] - a[0]) }; };

    // profil d'altitude (relevé du graphique fourni)
    const EL = [[38,655.5],[40,656.3],[42,657.6],[44,657.0],[46,656.4],[48,656.7],[50,657.0],[52,657.1],[54,656.8],[56,656.4],[58,655.9],[60,655.5],[62,655.0],[64,654.5],[66,654.1],[68,653.6],[70,653.2],[72,652.7],[74,652.2],[76,651.7],[78,651.2],[80,650.8],[82,650.4],[84,650.2],[86,650.1],[88,650.1],[90,650.1],[92,650.1],[94,650.1],[96,650.1],[98,650.0],[100,649.9],[102,649.5],[104,648.8],[106,646.6],[108,644.7],[110,643.9],[112,641.1],[114,637.1],[116,637.1],[118,633.0],[120,631.4],[122,627.4],[124,623.3],[126,623.3],[128,619.3],[130,616.5],[132,615.7],[134,612.7],[136,611.5],[138,610.9],[140,610.5],[142,610.4],[144,610.7],[146,611.1],[148,612.3],[150,611.9],[152,612.1],[154,612.3],[156,612.4],[158,612.4],[160,612.5],[162,612.5],[164,612.5],[166,612.6],[168,612.8],[170,613.2],[172,613.8],[174,614.4],[176,615.2],[178,616.4],[180,617.8],[182,620.3],[184,622.3],[186,623.3],[188,625.5],[190,628.3],[192,632.2],[194,635.2],[196,638.0],[198,641.6],[200,645.0],[202,648.4],[204,649.4],[206,652.2],[208,653.4],[210,654.3],[212,654.9],[214,655.3],[216,655.5],[218,655.5],[220,655.5],[222,655.5],[224,655.5],[226,655.4],[228,653.9],[230,653.7],[232,653.6],[234,651.6],[236,651.9],[238,652.2],[240,654.3],[242,654.9],[244,654.8],[246,654.5],[248,654.1],[250,653.8],[252,653.5],[254,653.2],[256,653.1],[258,653.1],[260,652.9],[262,651.4],[264,651.2],[266,648.7],[268,648.3],[270,645.6],[272,645.2],[274,642.6],[276,642.2],[278,640.3],[280,639.1],[282,637.3],[284,636.1],[286,634.2],[288,633.8],[290,631.2],[292,630.8],[294,628.1],[296,627.8],[298,625.3],[300,624.3],[302,623.3],[304,622.6],[306,622.1],[308,621.8],[310,621.6],[312,621.6],[314,621.6],[316,621.5],[318,621.4],[320,621.1],[322,620.7],[324,620.0],[326,619.3],[328,619.2],[330,619.7],[332,621.4],[334,621.2],[336,621.5],[338,621.6],[340,621.6],[342,621.6],[344,621.6],[346,621.6],[348,621.6],[350,621.6],[352,621.6],[354,621.6],[356,621.6],[358,621.6],[360,621.6],[362,621.6],[364,621.6],[366,621.6],[368,621.6],[370,621.6],[372,621.6],[374,621.6],[376,621.6],[378,621.6],[380,621.6],[382,621.6],[384,621.6],[386,621.6],[388,621.6],[390,621.6],[392,621.6],[394,621.6],[396,621.6],[398,621.6],[400,621.6],[402,621.6],[404,621.6],[406,621.6],[408,621.6],[410,621.6],[412,621.6],[414,621.6],[416,621.5],[418,621.4],[420,621.1],[422,620.6],[424,620.0],[426,619.5],[428,619.6],[430,620.4],[432,620.9],[434,624.5],[436,625.2],[438,626.3],[440,628.5],[442,628.5],[444,629.0],[446,629.4],[448,629.5],[450,629.5],[452,629.3],[454,629.1],[456,629.0],[458,628.8],[460,628.6],[462,628.4],[464,628.2],[466,628.0],[468,627.8],[470,627.7],[472,627.6],[474,627.6],[476,627.7],[478,627.7],[480,627.8],[482,627.9],[484,627.9],[486,628.0],[488,628.1],[490,628.1],[492,628.2],[494,628.3],[496,628.3],[498,628.4],[500,628.5],[502,628.5],[504,628.6],[506,628.6],[508,628.7],[510,628.8],[512,628.8],[514,628.9],[516,629.0],[518,629.0],[520,629.1],[522,629.2],[524,629.2],[526,629.3],[528,629.4],[530,629.4],[532,629.5],[534,629.6],[536,629.6],[538,629.7],[540,629.8],[542,629.8],[544,629.9],[546,630.0],[548,630.0],[550,630.1],[552,630.2],[554,630.2],[556,630.3],[558,630.3],[560,630.3],[562,630.3],[564,630.3],[566,630.3],[568,630.3],[570,630.3],[572,630.4],[574,630.6],[576,630.9],[578,631.3],[580,631.8],[582,632.4],[584,633.1],[586,635.1],[588,635.2],[590,636.2],[592,637.1],[594,638.1],[596,638.8],[598,639.5],[600,640.0],[602,640.4],[604,640.7],[606,640.9],[608,641.1],[610,641.1],[612,641.1],[614,641.3],[616,641.5],[618,641.8],[620,642.1],[622,642.6],[624,643.1],[626,643.7],[628,644.5],[630,645.5],[632,646.6],[634,647.6],[636,648.6],[638,649.7],[640,650.6],[642,651.3],[644,651.8],[646,652.2],[648,652.6],[650,652.8],[652,653.0],[654,653.0],[656,653.0],[658,653.0],[660,653.0],[662,653.1],[664,653.2],[666,653.4],[668,653.7],[670,653.9],[672,654.2],[674,654.5],[676,654.8],[678,655.1],[680,655.4],[682,655.7],[684,656.1],[686,656.4],[688,656.7],[690,657.0],[692,656.5],[694,657.6],[696,657.9],[698,658.2],[700,658.5],[702,658.7],[704,658.8],[706,658.9],[708,658.9],[710,658.8],[712,658.7],[714,658.5],[716,658.3],[718,658.1],[720,657.8],[722,657.6],[724,657.3],[726,657.1],[728,656.8],[730,656.6],[732,656.3],[734,656.1],[736,655.9],[738,655.6],[740,655.4],[742,655.1],[744,654.8],[746,654.6],[748,654.3],[750,654.1],[752,653.8],[754,653.6],[756,653.3],[758,653.1],[760,652.9],[762,652.6],[764,652.4],[766,652.1],[768,651.9],[770,651.6],[772,651.4],[774,651.2],[776,651.1],[778,651.0],[780,651.0],[782,651.1],[784,651.3],[786,651.5],[788,651.8],[790,652.2],[792,652.6],[794,653.1],[796,653.7],[798,654.3],[800,654.1],[802,655.6],[804,656.2],[806,656.6],[808,657.0],[810,657.2],[812,657.3],[814,657.4],[816,657.4],[818,657.3],[820,657.3],[822,657.2],[824,657.2],[826,657.1],[828,657.0],[830,656.9],[832,656.9],[834,656.8],[836,656.7],[838,656.6],[840,656.6],[842,656.5],[844,656.4],[846,656.3],[848,656.3],[850,656.2],[852,656.1],[854,656.0],[856,656.0],[858,655.9],[860,655.8],[862,655.7],[864,655.7],[866,655.6],[868,655.5],[870,655.4],[872,655.4],[874,655.2],[874,655.2444051106771]];
    const elY = (x) => { let i = 0; while (i < EL.length - 2 && EL[i + 1][0] <= x) i++; const a = EL[i], c = EL[i + 1]; return a[1] + (c[1] - a[1]) * Math.max(0, Math.min(1, (x - a[0]) / ((c[0] - a[0]) || 1))); };
    const NA = 436; let AS = []; for (let i = 0; i <= NA; i++) AS.push(17.8 - (elY(38 + i / NA * 832) - 610.5) * 0.10744);
    { const B = AS; AS = B.map((v, i) => { let s = 0, c = 0; for (let k = -2; k <= 2; k++) { const j = i + k; if (j >= 0 && j <= NA) { s += B[j]; c++; } } return s / c; }); }
    const alt = (m) => { m = ((m % LEN) + LEN) % LEN; const s = m / 10, i = Math.min(NA - 1, Math.floor(s)); return AS[i] + (AS[i + 1] - AS[i]) * (s - i); };
    const grad = (m) => (alt(m + 60) - alt(m - 60)) / 120 * 100;

    // l'île : rive à 170–350 unités du circuit (contour irrégulier), entourée d'eau
    const Rs = R.filter((_, i) => i % 3 === 0), NR = Rs.length;
    const OX = -800, OY = -700, GW = 588, GH = 375, CS = 8, SDg = new Float32Array(GW * GH);
    const vnM = vnTable(OX * 0.0035, (OX + GW * CS) * 0.0035, OY * 0.0035, (OY + GH * CS) * 0.0035);
    for (let gy = 0; gy < GH; gy++) {
      const y = gy * CS + OY, xs = []; // croisements de la rangée (intérieur/extérieur du circuit), comme le test point-dans-polygone d'origine
      for (let i = 0, j = NR - 1; i < NR; j = i++) { const a = Rs[i], c = Rs[j]; if ((a[1] > y) !== (c[1] > y)) xs.push((c[0] - a[0]) * (y - a[1]) / (c[1] - a[1]) + a[0]); }
      for (let gx = 0; gx < GW; gx++) {
        const x = gx * CS + OX; let ins = false; for (let k = 0; k < xs.length; k++) if (x < xs[k]) ins = !ins;
        let m2 = 1e18; for (let i = 0; i < NR; i++) { const dx = Rs[i][0] - x, dy = Rs[i][1] - y, d2 = dx * dx + dy * dy; if (d2 < m2) m2 = d2; }
        const M = 260 + 90 * (vnM(x * 0.0035, y * 0.0035) * 2 - 1), d = Math.sqrt(m2);
        SDg[gy * GW + gx] = ins ? -(M + d) : d - M;
      }
    }
    const SDs = (x, y) => { const gx = Math.min(GW - 1.001, Math.max(0, (x - OX) / CS)), gy = Math.min(GH - 1.001, Math.max(0, (y - OY) / CS)), x0 = gx | 0, y0 = gy | 0, fx = gx - x0, fy = gy - y0, i = y0 * GW + x0; return (SDg[i] * (1 - fx) + SDg[i + 1] * fx) * (1 - fy) + (SDg[i + GW] * (1 - fx) + SDg[i + GW + 1] * fx) * fy; };
    // distance à la route par cases (même résultat qu'en parcourant tout le tracé)
    const RB = 60, rbk = new Map();
    R.forEach((p) => { const key = Math.floor(p[0] / RB) + ',' + Math.floor(p[1] / RB); let a = rbk.get(key); if (!a) { a = []; rbk.set(key, a); } a.push(p); });
    const nearRoad = (x, y, lim) => { const bx = Math.floor(x / RB), by = Math.floor(y / RB), rr = Math.ceil(lim / RB); for (let i = -rr; i <= rr; i++) for (let j = -rr; j <= rr; j++) { const a = rbk.get((bx + i) + ',' + (by + j)); if (a) for (let k = 0; k < a.length; k++) { const dx = a[k][0] - x, dy = a[k][1] - y; if (dx * dx + dy * dy < lim * lim) return true; } } return false; };

    // image du terrain (1 pixel = 2,5 unités)
    const TW = 4700, TH = 3000, PXU = 2.5, IW = TW / PXU, IH = TH / PXU, terrain = document.createElement('canvas'); terrain.width = IW; terrain.height = IH;
    { const c2 = terrain.getContext('2d'), im = c2.createImageData(IW, IH), D = im.data;
      const L1 = [112, 156, 80], L2 = [134, 174, 92], BANK = [96, 134, 70], STO = [178, 168, 136], WETC = [118, 110, 92], SH = [112, 172, 164], DEP = [34, 84, 116];
      const xa = OX, xb = OX + TW, ya = OY, yb = OY + TH;
      const nW1 = vnTable(xa * 0.03, xb * 0.03, ya * 0.012, yb * 0.012), nW2 = vnTable(xa * 0.1, xb * 0.1, ya * 0.05, yb * 0.05);
      const nP1 = vnTable(0, IW * 0.3, 0, IH * 0.3), nP2 = vnTable(0, IW, 0, IH);
      const nG1 = vnTable(xa * 0.006, xb * 0.006, ya * 0.006, yb * 0.006), nG2 = vnTable(xa * 0.02, xb * 0.02, ya * 0.02, yb * 0.02);
      let c0 = 0, c1 = 0, c2v = 0;
      const mix = (b0, b1, b2, t) => { c0 += (b0 - c0) * t; c1 += (b1 - c1) * t; c2v += (b2 - c2v) * t; };
      for (let py = 0; py < IH; py++) for (let px = 0; px < IW; px++) {
        const x = px * PXU + OX, y = py * PXU + OY, sd = SDs(x, y), o = (py * IW + px) * 4;
        if (sd > 0) {
          const n = nW1(x * 0.03, y * 0.012) * 0.5 + nW2(x * 0.1, y * 0.05) * 0.3, t = smo(0, 240, sd), k = 0.9 + n * 0.22;
          c0 = (SH[0] + (DEP[0] - SH[0]) * t) * k; c1 = (SH[1] + (DEP[1] - SH[1]) * t) * k; c2v = (SH[2] + (DEP[2] - SH[2]) * t) * k;
          if (sd < 9) mix(226, 238, 236, (1 - sd / 9) * 0.6);
        } else {
          const d = -sd, nz = nP1(px * 0.3, py * 0.3) * 0.6 + nP2(px, py) * 0.4, t = smo(0.35, 0.65, nG1(x * 0.006, y * 0.006) * 0.7 + nG2(x * 0.02, y * 0.02) * 0.3);
          const k = (0.93 + nz * 0.14) * (0.97 + 0.03 * Math.sin(y * 0.12 + x * 0.05));
          c0 = (L1[0] + (L2[0] - L1[0]) * t) * k; c1 = (L1[1] + (L2[1] - L1[1]) * t) * k; c2v = (L1[2] + (L2[2] - L1[2]) * t) * k;
          if (d < 30) mix(BANK[0], BANK[1], BANK[2], smo(30, 8, d) * 0.7);
          if (d < 12) { const ks = 0.92 + nz * 0.16; mix(STO[0] * ks, STO[1] * ks, STO[2] * ks, smo(12, 4, d)); }
          if (d < 3) mix(WETC[0], WETC[1], WETC[2], smo(3, 0, d));
        }
        D[o] = Math.min(255, c0); D[o + 1] = Math.min(255, c1); D[o + 2] = Math.min(255, c2v); D[o + 3] = 255;
      }
      c2.putImageData(im, 0, 0); }

    // arbres du parc (feuillus et pins, rangés par cases)
    const trees = [];
    for (let k = 0, cnt = 0; k < 90000 && cnt < 5000; k++) {
      const x = rnd() * 3300 - 100, y = rnd() * 1600 - 50, pn = rnd() < 0.25, r = (pn ? 6 + rnd() * 3 : 8 + rnd() * 5) * 1.25;
      if (SDs(x, y) > -16 || nearRoad(x, y, r + 16)) continue;
      const g = vn(x * 0.0045, y * 0.0045) * 0.7 + vn(x * 0.015, y * 0.015) * 0.3; if (rnd() > (g > 0.52 ? 1 : 0.14)) continue;
      trees.push({ x, y, r, pine: pn }); cnt++;
    }
    const road = new Path2D(poly(R, true));
    let checkW, checkB;
    { const p = posAt(0), tx = Math.cos(p.ang), ty = Math.sin(p.ang), nx = -ty, ny = tx, Q = (u, v) => [p.x + tx * u + nx * v, p.y + ty * u + ny * v]; let wd = '', bd = '';
      for (let c = 0; c < 2; c++) for (let j = 0; j < 8; j++) { const q = poly([Q(-4 + c * 4, -8 + j * 2), Q(c * 4, -8 + j * 2), Q(c * 4, -6 + j * 2), Q(-4 + c * 4, -6 + j * 2)], true); if ((c + j) % 2) wd += q; else bd += q; }
      checkW = new Path2D(wd); checkB = new Path2D(bd); }
    const xs = R.map((p) => p[0]), ys = R.map((p) => p[1]), mg = 230, bx0 = Math.min(...xs) - mg, by0 = Math.min(...ys) - mg;
    const vb = { x: bx0, y: by0, w: Math.max(...xs) + mg - bx0, h: Math.max(...ys) + mg + 200 - by0 }; // marge du bas : la borne 1 reste visible au-dessus de l'étiquette « CIRCUIT »

    const strokeP = (ctx, p, col, w, o) => { o = o || {}; ctx.globalAlpha = o.a == null ? 1 : o.a; ctx.strokeStyle = col; ctx.lineWidth = w; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.setLineDash([]); ctx.stroke(p); ctx.globalAlpha = 1; };
    const fillP = (ctx, p, col, a) => { ctx.globalAlpha = a == null ? 1 : a; ctx.fillStyle = col; ctx.fill(p); ctx.globalAlpha = 1; };
    function drawBase(ctx, bounds, Wd) {
      ctx.fillStyle = '#2d6a86'; ctx.fillRect(-4000, -4000, 9000, 12000);
      ctx.imageSmoothingEnabled = true; ctx.drawImage(terrain, OX, OY, TW, TH);
      const cells = []; const c0 = Math.floor((bounds.x0 - 20) / Wd.CELL), c1 = Math.floor((bounds.x1 + 20) / Wd.CELL), rr0 = Math.floor((bounds.y0 - 20) / Wd.CELL), rr1 = Math.floor((bounds.y1 + 20) / Wd.CELL);
      for (let cx = c0; cx <= c1; cx++) for (let cy = rr0; cy <= rr1; cy++) { const c = Wd.treeCells.get(cx + ',' + cy); if (c) cells.push(c); }
      cells.forEach((c) => fillP(ctx, c.shadow, '#14230f', 0.3));
      cells.forEach((c) => fillP(ctx, c.leaf, '#4d8a3a')); cells.forEach((c) => fillP(ctx, c.leafHi, '#7db854'));
      cells.forEach((c) => fillP(ctx, c.pine, '#2f5a35')); cells.forEach((c) => fillP(ctx, c.pineHi, '#4a7d45'));
      ctx.save(); ctx.translate(2.5, 4.5); strokeP(ctx, road, '#10200f', 19, { a: 0.28 }); ctx.restore();
      strokeP(ctx, road, '#f4f1e8', 19); strokeP(ctx, road, '#4a4d53', 16);
      fillP(ctx, checkW, '#ffffff'); fillP(ctx, checkB, '#14171c');
    }
    function drawOverlay(ctx) {
      const p = posAt(0);
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.ang);
      ctx.globalAlpha = 0.3; ctx.fillStyle = '#10200f'; ctx.fillRect(2.5, -7, 7, 28); ctx.globalAlpha = 1;
      ctx.fillStyle = '#14171c'; ctx.beginPath(); ctx.arc(0, -15, 3.4, 0, Math.PI * 2); ctx.arc(0, 15, 3.4, 0, Math.PI * 2); ctx.fill();
      ctx.fillRect(-3.5, -14, 7, 28); ctx.lineWidth = 0.8; ctx.strokeStyle = '#fff'; ctx.strokeRect(-3.5, -14, 7, 28);
      for (let i = 0; i < 2; i++) for (let j = 0; j < 9; j++) { ctx.fillStyle = (i + j) % 2 ? '#14171c' : '#fff'; ctx.fillRect(-3 + i * 3, -13 + j * 3, 3, Math.min(3, 13 - (-13 + j * 3))); }
      ctx.restore();
      const txt = 'DÉPART · ARRIVÉE'; ctx.font = '700 13px "Barlow Condensed", "Arial Narrow", sans-serif'; const w = ctx.measureText(txt).width + 22;
      ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(p.x - w / 2, p.y - 48, w, 23, 6); else ctx.rect(p.x - w / 2, p.y - 48, w, 23);
      ctx.fillStyle = '#14171c'; ctx.fill(); ctx.lineWidth = 1.6; ctx.strokeStyle = '#fff'; ctx.stroke();
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#fff'; ctx.fillText(txt, p.x, p.y - 36.5);
      ctx.beginPath(); ctx.moveTo(p.x, p.y - 26); ctx.lineTo(p.x, p.y - 18); ctx.lineWidth = 1.2; ctx.strokeStyle = '#fff'; ctx.stroke();
    }
    function drawMiniGV(ctx) {
      ctx.fillStyle = '#2d6a86'; ctx.fillRect(-4000, -4000, 9000, 12000);
      ctx.drawImage(terrain, OX, OY, TW, TH);
      strokeP(ctx, road, '#ffffff', 44); strokeP(ctx, road, '#2b2f36', 30);
    }
    const section = (d) => { const m = ((d % LEN) + LEN) % LEN, g = grad(m), gs = (alt(m + 150) - alt(m - 150)) / 3, nf = (v) => v.toFixed(1).replace('.', ',');
      if (gs > 0.5) return ['MONTÉE · ' + nf(Math.abs(g)) + ' %', '#ff9f1c'];
      if (gs < -0.5) return ['DESCENTE · ' + nf(Math.abs(g)) + ' %', '#5aa9e6'];
      return ['PLAT · ' + nf(Math.abs(g)) + ' %', '#3ddc84']; };

    return {
      L: {}, trees, posAt, mpu: LEN / cum[N], lap: LEN, vb,
      elev: (f) => alt(f * LEN), altM: alt, gradeM: grad,
      drawBase, drawOverlay, drawMini: drawMiniGV, section,
    };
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
    mont: {
      id: 'mont', name: 'Boucle du Mont', km: 18, lap: 18000, build: buildMont,
      bg: [-1000, -1000, 5000, 4600], vb: { x: -40, y: 100, w: 2140, h: 1900 }, labels: [],
      kms: [1, 2, 3, 5, 6, 7, 8, 9, 10, 11, 13, 14, 15, 16, 17], markers: [[4000, '#ff9f1c'], [12500, '#e0524a']],
      elevStyle: { min: 250, max: 650, ticks: [300, 400, 500, 600], grade: true, step: 2, markers: [[4000, '#ff9f1c', 'Début montée'], [12500, '#e0524a', 'Sommet']] },
    },
    calpe: {
      id: 'calpe', name: 'Boucle de Calpe', km: 31, lap: 31000, build: buildCalpe,
      bg: [-3000, -3000, 9000, 9000], vb: { x: 0, y: 0, w: 3200, h: 3200 },
      labels: [['CALPE', 950, 2250], ['BENISSA', 1150, 260], ['MORAIRA', 1990, 1210]],
      kms: [5, 10, 15, 20, 25, 30],
      elevStyle: { min: 0, max: 300, ticks: [100, 200, 300], grade: true, step: 5 },
    },
    gv: {
      id: 'gv', name: 'Circuit Gilles-Villeneuve', km: 4.36, lap: 4361, build: buildGV,
      bg: [-4000, -4000, 9000, 12000], vb: { x: 0, y: 0, w: 3200, h: 1500 },
      labels: [['ÎLE NOTRE-DAME', 1620, 980]], kms: [1, 2, 3, 4],
      elevStyle: { min: 12, max: 18, ticks: [14, 16, 18], grade: true, step: 1 },
    },
  };
  // distance d'un parcours pour l'affichage : 5 → « 5,0 », 4.36 → « 4,36 »
  const kmText = (km) => (Number.isInteger(km) ? km + ',0' : String(km).replace('.', ','));
  const vbOf = (id) => world(id).vb || getCourse(id).vb;
  const getCourse = (id) => COURSES[id] || COURSES.valdespins;
  const WORLDS = {};
  const world = (id) => { const c = getCourse(id); return WORLDS[c.id] || (WORLDS[c.id] = finalizeWorld(Object.assign({ course: c }, c.build()))); };
  // altitude (m) et pente (%) à une distance donnée, si le parcours a du dénivelé
  function elevAt(id, dist) {
    const c = getCourse(id), W = world(id); if (!W.elev) return null;
    const f = (((dist % c.lap) + c.lap) % c.lap) / c.lap;
    if (W.altM) return { alt: W.altM(dist), grade: W.gradeM(dist), frac: f };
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
  const initials = (name) => { const p = String(name || '?').trim().split(/\s+/).map((w) => w.replace(/[^\p{L}\p{N}]/gu, '')).filter(Boolean); return ((p[0] || '?').charAt(0) + (p[1] ? p[1].charAt(0) : '')).toUpperCase(); };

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
    this.tiles = new Map(); this.otiles = new Map(); this.queue = [];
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
    if (z !== this.z) { this.z = z; this.tiles.clear(); this.otiles.clear(); this.queue = []; }
  };
  CourseView.prototype.setCourse = function (id) {
    if (getCourse(id).id === this.course) return;
    this.course = getCourse(id).id; this.tiles.clear(); this.otiles.clear(); this.cam = null; this.smooth = new Smoother();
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
    const Wd = world(this.course);
    (Wd.drawBase || drawMain)(g, { x0: ox, y0: oy, x1: ox + TILE / this.z, y1: oy + TILE / this.z }, Wd);
    this.tiles.set(key, c);
    while (this.tiles.size > 24) this.tiles.delete(this.tiles.keys().next().value);
    return c;
  };
  // couche du dessus (ponts, tunnel, arches) : tuiles transparentes, dessinées par-dessus les coureurs « du dessous »
  CourseView.prototype._otile = function (tx, ty, allowRender) {
    const key = tx + ',' + ty; let t = this.otiles.get(key);
    if (t) { this.otiles.delete(key); this.otiles.set(key, t); return t; }
    if (!allowRender) return null;
    const px = Math.round(TILE * this.dpr); const c = document.createElement('canvas'); c.width = c.height = px;
    const g = c.getContext('2d'); const s = this.z * this.dpr, ox = tx * TILE / this.z, oy = ty * TILE / this.z;
    g.setTransform(s, 0, 0, s, -ox * s, -oy * s); world(this.course).drawOverlay(g);
    this.otiles.set(key, c); while (this.otiles.size > 24) this.otiles.delete(this.otiles.keys().next().value);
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
    // couches : « base » sous les ponts, « top » sur le pont / la descente au-dessus du tunnel, « tunnel » caché (soi-même en transparence)
    const layerOf = (s) => (W.riderLayer ? W.riderLayer(s.d) : 'base');
    const drawRider = (s) => {
      const r = s.r, q = W.posAt(s.d); const lane = r.lane != null ? r.lane : laneFor(r.id);
      const [x, y] = toScr(q.x - Math.sin(q.ang) * lane, q.y + Math.cos(q.ang) * lane);
      if (x < -40 || x > this.w + 40 || y < -40 || y > this.h + 40) return;
      const ly = layerOf(s); if (ly === 'tunnel' && !r.isMe) return;
      ctx.globalAlpha = ly === 'tunnel' ? 0.55 : 1;
      const k = (r.isMe || r.id === this.follow ? 1.3 : 1) * sc;
      if (r.isMe) { ctx.beginPath(); ctx.arc(x, y, 30, 0, Math.PI * 2); ctx.fillStyle = 'rgba(29,106,191,.22)'; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.stroke(); }
      ctx.save(); ctx.translate(x, y); ctx.rotate(q.ang); ctx.scale(k, k);
      ctx.fillStyle = '#12151a'; ctx.shadowColor = 'rgba(0,0,0,.45)'; ctx.shadowBlur = 3; ctx.shadowOffsetY = 1;
      ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(-16, -3, 32, 6, 3); else ctx.rect(-16, -3, 32, 6); ctx.fill();
      ctx.shadowColor = 'transparent';
      ctx.beginPath(); ctx.ellipse(-0.5, 0, 6.5, 8, 0, 0, Math.PI * 2); ctx.fillStyle = r.color; ctx.fill(); ctx.lineWidth = 1.5; ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.stroke();
      ctx.beginPath(); ctx.arc(5, 0, 4, 0, Math.PI * 2); ctx.fillStyle = '#f4f1ea'; ctx.fill(); ctx.strokeStyle = r.color; ctx.stroke();
      ctx.restore();
      ctx.globalAlpha = 1;
      if (r.isMe) tags.push({ x, y, txt: 'VOUS', me: true });
      else if (this.labels === 'all' || r.id === this.follow) tags.push({ x, y, txt: r.name, me: false });
    };
    list.filter((s) => layerOf(s) === 'base').forEach(drawRider);
    if (W.drawOverlay) { // ponts, tunnel et arches par-dessus
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) {
        let ot = this.otiles.has(tx + ',' + ty) ? this._otile(tx, ty, false) : null;
        if (!ot && budget > 0) { ot = this._otile(tx, ty, true); budget--; }
        if (ot) ctx.drawImage(ot, Math.round((tx * TILE - ox) * dpr), Math.round((ty * TILE - oy) * dpr), Math.round(TILE * dpr), Math.round(TILE * dpr));
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    list.filter((s) => layerOf(s) !== 'base').forEach(drawRider);
    // ligne de départ (les parcours avec arches la dessinent déjà)
    const [sx, sy] = toScr(W.start.x, W.start.y);
    if (!W.drawOverlay && sx > 60 && sx < this.w - 60 && sy > 80 && sy < this.h - 40) tags.push({ x: sx, y: sy - 36, txt: 'DÉPART · ARRIVÉE', start: true });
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
    const C = getCourse(this.course), VB = vbOf(this.course);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.cv.width = Math.round(r.width * dpr); this.cv.height = Math.round(r.height * dpr);
    this.s = Math.max(r.width / VB.w, r.height / VB.h); this.dpr = dpr; this.w = r.width; this.h = r.height;
    this.ox = (r.width - VB.w * this.s) / 2 - VB.x * this.s; this.oy = (r.height - VB.h * this.s) / 2 - VB.y * this.s;
    const b = document.createElement('canvas'); b.width = this.cv.width; b.height = this.cv.height;
    const g = b.getContext('2d'); const k = this.s * dpr;
    const W = world(this.course);
    g.setTransform(k, 0, 0, k, this.ox * dpr, this.oy * dpr); (W.drawMini || drawMini)(g, W);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const lbl = (txt, wx, wy) => { const x = wx * this.s + this.ox, y = wy * this.s + this.oy; g.font = '700 12px "Barlow Condensed", "Arial Narrow", sans-serif'; const w = g.measureText(txt).width + 14; g.fillStyle = 'rgba(255,255,255,.92)'; g.beginPath(); if (g.roundRect) g.roundRect(x - w / 2, y - 9, w, 18, 5); else g.rect(x - w / 2, y - 9, w, 18); g.fill(); g.fillStyle = '#1b2430'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(txt, x, y + 1); };
    C.labels.forEach((l) => lbl(l[0], l[1], l[2]));
    C.kms.forEach((n) => { const p = W.posAt(n * 1000); const x = p.x * this.s + this.ox, y = p.y * this.s + this.oy; g.beginPath(); g.arc(x, y, 8, 0, Math.PI * 2); g.fillStyle = '#14171c'; g.fill(); g.lineWidth = 1.5; g.strokeStyle = '#fff'; g.stroke(); g.fillStyle = '#fff'; g.font = '700 11px "Barlow Condensed", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(n), x, y + 0.5); });
    (W.markers || C.markers || []).forEach(([m, col]) => { const p = W.posAt(m); const x = p.x * this.s + this.ox, y = p.y * this.s + this.oy; g.beginPath(); g.arc(x, y, 6, 0, Math.PI * 2); g.fillStyle = col; g.fill(); g.lineWidth = 2; g.strokeStyle = '#fff'; g.stroke(); });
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
  // fixed = { d, v } : position et vitesse du peloton calculées par l'hôte (watts moyens du groupe + pente au peloton)
  function groupFormation(list, moving, nowP, fixed) {
    if (!list.length) return { list, groupD: fixed ? fixed.d : 0, gSpeed: fixed ? fixed.v : 0 };
    let groupD, gSpeed;
    if (fixed) { groupD = fixed.d; gSpeed = fixed.v; }
    else {
      const proj = list.map((r) => r.dist + (moving ? (r.speed / 3.6) * Math.min(Math.max((nowP - r.at) / 1000, 0), 2.5) : 0));
      groupD = proj.reduce((a, b) => a + b, 0) / proj.length;
      gSpeed = list.reduce((a, r) => a + (r.speed || 0), 0) / list.length;
    }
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
    const st = W.course.elevStyle || { min: 0, max: 100, ticks: [25, 50, 75, 100], step: W.course.km / 5 };
    const lap = W.course.lap, ys = (YB - YT) / (st.max - st.min);
    const X = (f) => X0 + f * (X1 - X0), Y = (e) => YB - (e - st.min) * ys;
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
    g.font = '500 10.5px Barlow, system-ui, sans-serif'; g.fillStyle = '#9fb0c0'; g.textAlign = 'right'; g.textBaseline = 'middle';
    st.ticks.forEach((e) => { g.strokeStyle = 'rgba(255,255,255,0.16)'; g.setLineDash([2, 4]); g.beginPath(); g.moveTo(X0, Y(e)); g.lineTo(X1, Y(e)); g.stroke(); g.fillText(String(e), X0 - 5, Y(e)); });
    g.setLineDash([]); if (st.ticks[0] - st.min > (st.max - st.min) * 0.2) g.fillText(String(st.min), X0 - 5, YB); // pas de chevauchement avec la 1re graduation
    const f = (((dist % lap) + lap) % lap) / lap, cx = X(f);
    const area = new Path2D(); area.moveTo(X0, YB);
    for (let i = 0; i <= 120; i++) { const t = i / 120; area.lineTo(X(t), Y(W.elev(t))); }
    area.lineTo(X1, YB); area.closePath();
    if (st.grade && W.gradeM) { // barres colorées selon la pente
      const gc = (gr) => (gr < -0.5 ? (gr > -5 ? '#5aa9e6' : gr > -10 ? '#3a7bd5' : '#2b4fa8') : gr <= 3 ? '#2e8b2e' : gr <= 5 ? '#3ddc4a' : gr <= 7 ? '#ffee33' : gr <= 9 ? '#ff9f1c' : gr <= 11 ? '#e0501c' : '#8b0f1e');
      const n = 180, cw = (X1 - X0) / n;
      for (let c = 0; c < n; c++) { const m = (c + 0.5) * lap / n, a = W.altM(m); g.fillStyle = gc(W.gradeM(m)); g.fillRect(X0 + c * cw, Y(a), cw + 0.4, YB - Y(a)); }
      (W.elevMarkers || st.markers || []).forEach(([m, col, txt]) => { const x = X(m / lap); g.strokeStyle = col; g.lineWidth = 1.4; g.setLineDash([3, 3]); g.beginPath(); g.moveTo(x, Y(W.altM(m)) - 3); g.lineTo(x, YT); g.stroke(); g.setLineDash([]); g.fillStyle = col; g.font = '700 10.5px Barlow, sans-serif'; g.textAlign = m > lap / 2 ? 'right' : 'left'; g.textBaseline = 'top'; g.fillText(txt, m > lap / 2 ? x - 4 : x + 4, YT); });
      g.font = '500 10.5px Barlow, system-ui, sans-serif';
    } else {
      g.save(); g.beginPath(); g.rect(cx, 0, w, h); g.clip(); g.fillStyle = '#2c4d78'; g.fill(area); g.restore();
      g.save(); g.beginPath(); g.rect(0, 0, cx, h); g.clip(); g.fillStyle = '#4a97ec'; g.fill(area); g.restore();
    }
    g.strokeStyle = 'rgba(255,255,255,0.45)'; g.lineWidth = 1.2; g.beginPath(); g.moveTo(X0, YB); g.lineTo(X1, YB); g.stroke();
    const cy = Y(W.elev(f));
    g.strokeStyle = '#fff'; g.lineWidth = 1.6; g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx, YB); g.stroke();
    g.beginPath(); g.arc(cx, cy, 4.5, 0, Math.PI * 2); g.fillStyle = '#fff'; g.fill(); g.strokeStyle = '#1d6abf'; g.lineWidth = 2; g.stroke();
    g.fillStyle = '#9fb0c0'; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
    const km = lap / 1000, stp = st.step || km / 5; for (let k = 0; k <= km + 1e-6; k += stp) g.fillText(k === km ? km + ' km' : String(k), X(k / km), h - 4);
  };

  const list = () => Object.values(COURSES).map((c) => ({ id: c.id, name: c.name, km: c.km }));
  const section = (id, dist) => { const W = world(id); return W.section ? W.section(dist) : null; };
  root.Course = { LAP, kmText, world, get: getCourse, list, elevAt, vbOf, section, speedFromPower, colorFor, initials, groupFormation, CourseView, MiniMap, ElevChart };
})(window);
