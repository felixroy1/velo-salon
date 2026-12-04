/* Lecture des fichiers de séance : .zwo .erg .mrc .fit
   Résultat commun : { name, refFtp, needsFtp, segments:[{start,dur,p0,p1,cad,label}] }
   p0/p1 = début/fin de l'intervalle en fraction de FTP (1 = 100 %), ou en watts si unit === 'W'. */
(function (root) {
  'use strict';

  function attrs(s) {
    const o = {}; const re = /(\w+)\s*=\s*"([^"]*)"/g; let m;
    while ((m = re.exec(s))) o[m[1]] = m[2];
    return o;
  }
  const num = (v) => (v === undefined || v === '' ? null : Number(v));

  function parseZwo(text) {
    const name = (text.match(/<name>([\s\S]*?)<\/name>/i) || [])[1];
    const body = (text.match(/<workout>([\s\S]*?)<\/workout>/i) || [])[1];
    if (!body) throw new Error('Fichier ZWO sans bloc <workout>.');
    const segs = []; const re = /<(\w+)([^>]*?)\/?>/g; let m;
    const push = (dur, p0, p1, cad, label) => { if (dur > 0) segs.push({ dur, p0, p1, cad: cad || null, label: label || null }); };
    while ((m = re.exec(body))) {
      const tag = m[1].toLowerCase(); const a = attrs(m[2]);
      const d = num(a.Duration); const cad = num(a.Cadence);
      switch (tag) {
        case 'warmup': case 'cooldown': case 'ramp': {
          const lo = num(a.PowerLow), hi = num(a.PowerHigh);
          push(d, lo, hi, cad, tag === 'warmup' ? 'Échauffement' : tag === 'cooldown' ? 'Retour au calme' : null);
          break;
        }
        case 'steadystate': {
          const p = num(a.Power) ?? ((num(a.PowerLow) + num(a.PowerHigh)) / 2);
          push(d, p, p, cad); break;
        }
        case 'intervalst': {
          const n = num(a.Repeat) || 1;
          const on = num(a.OnPower) ?? num(a.PowerOnHigh) ?? num(a.PowerOnLow);
          const off = num(a.OffPower) ?? num(a.PowerOffHigh) ?? num(a.PowerOffLow);
          for (let i = 0; i < n; i++) {
            push(num(a.OnDuration), on, on, num(a.Cadence), `Effort ${i + 1}/${n}`);
            push(num(a.OffDuration), off, off, num(a.CadenceResting), `Récup ${i + 1}/${n}`);
          }
          break;
        }
        case 'freeride': case 'maxeffort':
          push(d, null, null, cad, tag === 'maxeffort' ? 'Effort max' : 'Libre'); break;
      }
    }
    return { name: name ? name.trim() : null, unit: 'pct', segments: segs };
  }

  // .erg (MINUTES WATTS, avec FTP) et .mrc (MINUTES PERCENT)
  function parseErgMrc(text) {
    const head = (text.match(/\[COURSE HEADER\]([\s\S]*?)\[END COURSE HEADER\]/i) || [])[1] || '';
    const data = (text.match(/\[COURSE DATA\]([\s\S]*?)\[END COURSE DATA\]/i) || [])[1];
    if (!data) throw new Error('Fichier ERG/MRC sans [COURSE DATA].');
    const desc = (head.match(/DESCRIPTION\s*=\s*(.*)/i) || [])[1];
    const ftp = num((head.match(/FTP\s*=\s*([\d.]+)/i) || [])[1]);
    const pct = /PERCENT/i.test(head);
    const pts = data.trim().split(/\r?\n/).map((l) => l.trim().split(/\s+/).map(Number)).filter((p) => p.length >= 2 && !isNaN(p[0]) && !isNaN(p[1]));
    const segs = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const dur = (pts[i + 1][0] - pts[i][0]) * 60;
      if (dur <= 0.01) continue;
      const k = pct ? 0.01 : 1;
      segs.push({ dur: Math.round(dur), p0: pts[i][1] * k, p1: pts[i + 1][1] * k, cad: null, label: null });
    }
    return { name: desc ? desc.trim() : null, unit: pct ? 'pct' : 'W', refFtp: ftp, segments: segs };
  }

  // ---- FIT (séances structurées : messages workout 26 / workout_step 27)
  function fitMessages(bytes) {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (bytes.byteLength < 12 || String.fromCharCode(...bytes.slice(8, 12)) !== '.FIT') throw new Error('Ce fichier n’est pas un fichier FIT valide.');
    const hs = dv.getUint8(0); const end = Math.min(hs + dv.getUint32(4, true), bytes.byteLength);
    let p = hs; const defs = {}; const out = [];
    const sizes = { 0: 1, 1: 1, 2: 1, 3: 2, 4: 2, 5: 4, 6: 4, 8: 4, 10: 1, 11: 2, 12: 4, 13: 1 };
    while (p < end) {
      const h = dv.getUint8(p++); let local;
      if (h & 0x80) local = (h >> 5) & 3;
      else if (h & 0x40) {
        local = h & 0xf; p++; const le = dv.getUint8(p++) === 0;
        const g = dv.getUint16(p, le); p += 2; const n = dv.getUint8(p++); const fields = [];
        for (let i = 0; i < n; i++) { fields.push({ num: dv.getUint8(p), size: dv.getUint8(p + 1), type: dv.getUint8(p + 2) & 0x1f }); p += 3; }
        let dev = 0;
        if (h & 0x20) { const nd = dv.getUint8(p++); for (let i = 0; i < nd; i++) { dev += dv.getUint8(p + 1); p += 3; } }
        defs[local] = { g, le, fields, dev }; continue;
      } else local = h & 0xf;
      const d = defs[local]; if (!d) throw new Error('Fichier FIT illisible.');
      const m = { _g: d.g };
      for (const f of d.fields) {
        if (f.type === 7) {
          let s = ''; for (let i = 0; i < f.size; i++) { const c = dv.getUint8(p + i); if (!c) break; s += String.fromCharCode(c); }
          try { s = decodeURIComponent(escape(s)); } catch (e) { /* garder brut */ }
          m[f.num] = s || null;
        } else if (sizes[f.type] === f.size) {
          const t = f.type; let v, bad;
          if (t === 0 || t === 2 || t === 13) { v = dv.getUint8(p); bad = v === 0xff; }
          else if (t === 10) { v = dv.getUint8(p); bad = v === 0; }
          else if (t === 1) { v = dv.getInt8(p); bad = v === 0x7f; }
          else if (t === 3) { v = dv.getInt16(p, d.le); bad = v === 0x7fff; }
          else if (t === 4) { v = dv.getUint16(p, d.le); bad = v === 0xffff; }
          else if (t === 11) { v = dv.getUint16(p, d.le); bad = v === 0; }
          else if (t === 5) { v = dv.getInt32(p, d.le); bad = v === 0x7fffffff; }
          else if (t === 6) { v = dv.getUint32(p, d.le); bad = v === 0xffffffff; }
          else if (t === 12) { v = dv.getUint32(p, d.le); bad = v === 0; }
          else { v = dv.getFloat32(p, d.le); bad = isNaN(v); }
          m[f.num] = bad ? null : v;
        }
        p += f.size;
      }
      p += d.dev; out.push(m);
    }
    return out;
  }

  function parseFit(bytes) {
    const msgs = fitMessages(bytes);
    const wk = msgs.find((m) => m._g === 26);
    const steps = msgs.filter((m) => m._g === 27).sort((a, b) => (a[254] ?? 0) - (b[254] ?? 0));
    if (!steps.length) throw new Error('Ce fichier FIT ne contient pas de séance structurée.');
    let hasW = false, hasP = false;
    // Puissance FIT : 0–1000 = % FTP, >1000 = watts + 1000
    const conv = (v) => { if (v == null) return null; if (v > 1000) { hasW = true; return { w: v - 1000 }; } hasP = true; return { p: v / 100 }; };
    const toSeg = (s) => {
      const dur = s[1] === 0 && s[2] ? s[2] / 1000 : null; // duration_type 0 = temps (ms)
      if (!dur) return null;
      let lo = null, hi = null;
      if (s[3] === 4) { lo = conv(s[5]); hi = conv(s[6]); if (!lo && s[4]) lo = hi = { p: [0.5, 0.65, 0.82, 0.97, 1.12, 1.35, 1.6][s[4] - 1] || null }; }
      const val = (o) => (o ? (o.w ?? o.p) : null);
      const mid = lo && hi ? (val(lo) + val(hi)) / 2 : val(lo || hi);
      const cad = s[19] === 3 && s[21] && s[22] ? Math.round((s[21] + s[22]) / 2) : (s[3] === 3 && s[5] && s[6] ? Math.round((s[5] + s[6]) / 2) : null);
      const lbl = { 2: 'Échauffement', 3: 'Retour au calme' }[s[7]] || s[0] || null;
      return { dur: Math.round(dur), p0: mid, p1: mid, cad, label: lbl, _w: lo && lo.w != null };
    };
    // Dérouler les répétitions (duration_type 6 = répéter jusqu’à N fois depuis l’étape X)
    const out = [];
    const run = (from, to) => {
      for (let i = from; i < to; i++) {
        const s = steps[i];
        if (s[1] === 6) {
          const back = s[2] ?? 0, n = s[4] || 1;
          const block = out.splice(out.length - countFrom(back, i));
          for (let k = 0; k < n; k++) block.forEach((b) => out.push(Object.assign({}, b)));
        } else { const g = toSeg(s); if (g) out.push(g); }
      }
    };
    // nb de segments produits entre l’étape "back" et l’étape i (exclue)
    const produced = [];
    const countFrom = (back, i) => produced.slice(back, i).reduce((a, b) => a + b, 0);
    const rawRun = () => {
      for (let i = 0; i < steps.length; i++) {
        const before = out.length; run(i, i + 1);
        produced[i] = steps[i][1] === 6 ? 0 : out.length - before;
        if (steps[i][1] === 6) { // les étapes répétées valent désormais n fois plus
          const back = steps[i][2] ?? 0, n = steps[i][4] || 1;
          for (let j = back; j < i; j++) produced[j] *= n;
        }
      }
    };
    rawRun();
    if (hasW && hasP) throw new Error('Ce fichier FIT mélange watts et % de FTP : format non pris en charge.');
    return { name: (wk && wk[8]) || null, unit: hasW ? 'W' : 'pct', segments: out.map(({ _w, ...s }) => s) };
  }

  // Normalisation : fusion des segments identiques consécutifs, calcul des débuts, stats
  function finalize(w, fallbackName) {
    const segs = [];
    for (const s of w.segments) {
      const prev = segs[segs.length - 1];
      if (prev && prev.p0 === prev.p1 && s.p0 === s.p1 && prev.p0 === s.p0 && prev.cad === s.cad) {
        prev.dur += s.dur; if (prev.label !== s.label) prev.label = prev.label && /^Récup/.test(prev.label) ? 'Récupération' : prev.label;
      } else segs.push(Object.assign({}, s));
    }
    let t = 0; segs.forEach((s) => { s.start = t; t += s.dur; });
    return { name: w.name || fallbackName || 'Séance', unit: w.unit, refFtp: w.refFtp || null, segments: segs, total: t };
  }

  // Valeurs en fraction de FTP selon l’unité du fichier
  function toPct(w, v, ftp) { if (v == null) return null; return w.unit === 'W' ? v / (ftp || w.refFtp || 250) : v; }

  function stats(w, ftp) {
    let s4 = 0, s1 = 0, n = 0;
    for (const g of w.segments) for (let i = 0; i < g.dur; i++) {
      const a = toPct(w, g.p0, ftp), b = toPct(w, g.p1, ftp);
      if (a == null) continue; const p = a + (b - a) * ((i + 0.5) / g.dur);
      s4 += p ** 4; s1 += p; n++;
    }
    if (!n) return { IF: null, TSS: null };
    const IF = Math.pow(s4 / n, 0.25);
    return { IF, TSS: (w.total * IF * IF) / 36 };
  }

  function parseWorkout(fileName, data) {
    const ext = (fileName.split('.').pop() || '').toLowerCase();
    const base = fileName.replace(/\.[^.]+$/, '');
    let w;
    if (ext === 'fit') w = parseFit(data instanceof Uint8Array ? data : new Uint8Array(data));
    else {
      const text = typeof data === 'string' ? data : new TextDecoder().decode(data);
      if (ext === 'zwo' || /<workout_file/i.test(text)) w = parseZwo(text);
      else if (ext === 'erg' || ext === 'mrc' || /\[COURSE DATA\]/i.test(text)) w = parseErgMrc(text);
      else throw new Error('Format non reconnu. Exporte la séance en .zwo depuis TrainingPeaks, avec Exporter → ZWO.');
    }
    if (!w.segments.length) throw new Error('Aucun intervalle trouvé dans ce fichier.');
    return finalize(w, base);
  }

  const api = { parseWorkout, toPct, stats };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Workout = api;
})(this);
