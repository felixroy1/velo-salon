/* Outils d'affichage partagés : zones, temps, graphique de séance, décompte, bips, séance synchronisée. */
(function (root) {
  'use strict';
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* ignoré */ } },
    json(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } },
  };

  // Zones Coggan : Z1 ≤ 55 %, Z2 ≤ 75 %, Z3 ≤ 90 %, Z4 ≤ 105 %, Z5 ≤ 120 %, Z6 au-delà
  const ZONES = [
    { max: 0.555, n: 1, name: 'Récupération' }, { max: 0.755, n: 2, name: 'Endurance' },
    { max: 0.905, n: 3, name: 'Tempo' }, { max: 1.055, n: 4, name: 'Seuil' },
    { max: 1.205, n: 5, name: 'VO2max' }, { max: Infinity, n: 6, name: 'Anaérobie' },
  ];
  const zoneOf = (p) => (p == null ? null : ZONES.find((z) => p < z.max));
  const zVar = (z) => (z ? `var(--z${z.n})` : 'var(--line)');
  const segAvg = (s) => (s.p0 == null ? null : (s.p0 + s.p1) / 2);
  const segLabel = (s) => s.label || (zoneOf(segAvg(s)) || { name: 'Libre' }).name;
  const r100 = (p) => Math.round(p * 100);
  const escapeHtml = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  function fmt(sec) {
    sec = Math.max(0, Math.ceil(sec - 1e-6));
    const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
  }

  // Séance en % (p0/p1 = fraction de FTP), à partir d'un objet de workout.js
  function toPctWorkout(w, refFtp) {
    const c = (v) => Workout.toPct(w, v, refFtp);
    return {
      name: w.name, total: w.total,
      segments: w.segments.map((s) => ({ start: s.start, dur: s.dur, p0: c(s.p0), p1: c(s.p1), cad: s.cad || null, label: s.label || null })),
    };
  }
  function segIndexAt(w, t) {
    const s = w.segments;
    for (let i = 0; i < s.length; i++) if (t < s[i].start + s[i].dur) return i;
    return s.length - 1;
  }
  // Valeur cible (fraction de FTP) à l'instant t
  function pctAt(w, t) {
    const i = segIndexAt(w, t); const s = w.segments[i];
    if (s.p0 == null) return null;
    const k = Math.min(Math.max((t - s.start) / s.dur, 0), 1);
    return s.p0 + (s.p1 - s.p0) * k;
  }

  // État de séance partagé : { state: idle|running|paused|done, startAt (ms serveur), pausedElapsed (s) }
  function elapsedOf(sess, now, total) {
    if (!sess) return 0;
    if (sess.state === 'running') return Math.min(Math.max(0, (now - sess.startAt) / 1000), total ?? Infinity);
    if (sess.state === 'paused') return sess.pausedElapsed || 0;
    if (sess.state === 'done') return Math.min(sess.pausedElapsed ?? total ?? 0, total ?? Infinity); // terminée à la fin ou plus tôt par l'hôte
    return 0;
  }
  const countdownOf = (sess, now) => (sess && sess.state === 'running' ? (sess.startAt - now) / 1000 : null);

  // ---------- Son
  let ctx = null; let soundOn = store.get('sound') !== 'off';
  function unlockAudio() { if (!ctx) { try { ctx = new (root.AudioContext || root.webkitAudioContext)(); } catch (e) { ctx = null; } } if (ctx && ctx.resume) ctx.resume(); }
  function beep(freq, dur) {
    if (!soundOn || !ctx || root.__mute) return;
    const o = ctx.createOscillator(), g = ctx.createGain(); const t = ctx.currentTime;
    o.type = 'sine'; o.frequency.value = freq; g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.35, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + dur + 0.05);
  }
  const sound = {
    get on() { return soundOn; },
    set on(v) { soundOn = v; store.set('sound', v ? 'on' : 'off'); if (v) { unlockAudio(); beep(660, 0.1); } },
  };
  // bips 3-2-1 avant chaque changement d'intervalle, bip long au changement
  function makeIntervalBeeper() {
    let last = null;
    return function (i, rem, running, n) {
      if (!running) return;
      const sec = Math.ceil(rem); const key = `${i}:${sec}`;
      if (i < n - 1 && sec <= 3 && sec >= 1 && key !== last) { last = key; beep(660, 0.12); }
      if (last && last.startsWith(`${i - 1}:`)) { last = `${i}:start`; beep(990, 0.35); }
    };
  }

  // ---------- Décompte plein écran, piloté par l'heure de départ partagée
  function makeCountdown(overlay, numEl) {
    let shown = null;
    return function (sess, now) {
      const d = countdownOf(sess, now);
      let v = null;
      if (d != null && d > 0 && d <= 3.7) v = String(Math.ceil(d - 0.1) || 1);
      else if (d != null && d <= 0 && d > -0.9) v = 'GO';
      if (v === shown) return;
      shown = v;
      if (!v) { overlay.hidden = true; return; }
      overlay.hidden = false; numEl.textContent = v;
      numEl.className = ''; void numEl.offsetWidth; numEl.className = v === 'GO' ? 'go anim' : 'anim';
      if (v === 'GO') beep(990, 0.45); else beep(660, 0.15);
    };
  }

  // ---------- Écran toujours allumé
  let wake = null;
  async function keepAwake() { try { if (!wake && navigator.wakeLock) { wake = await navigator.wakeLock.request('screen'); wake.addEventListener('release', () => { wake = null; }); } } catch (e) { wake = null; } }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && root.__wantAwake) keepAwake(); });

  // ---------- Graphique du profil de séance (canvas)
  function Profile(canvas, opts) {
    this.cv = canvas; this.g = canvas.getContext('2d'); this.w = null; this.t = 0;
    this.yLabel = (opts && opts.yLabel) || ((p) => (Math.abs(p - 1) < 1e-6 ? 'FTP' : `${r100(p)}%`));
    const redraw = () => this.draw();
    new ResizeObserver(redraw).observe(canvas);
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', redraw);
    new MutationObserver(redraw).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    if (document.fonts) document.fonts.ready.then(redraw);
  }
  const css = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  Profile.prototype.set = function (w) { this.w = w; this.draw(); };
  Profile.prototype.draw = function () {
    const w = this.w; if (!w) return;
    const cv = this.cv; const dpr = root.devicePixelRatio || 1; const r = cv.getBoundingClientRect();
    const css = (n) => getComputedStyle(cv).getPropertyValue(n).trim(); // couleurs prises du conteneur (thème clair, sombre ou vue Course)
    if (!r.width) return;
    cv.width = Math.round(r.width * dpr); cv.height = Math.round(r.height * dpr);
    const L = 48, R = 8, T = 12, B = 24;
    const pmax = Math.max(1.3, ...w.segments.map((s) => (s.p0 == null ? 0 : Math.max(s.p0, s.p1) * 1.08)));
    const W = r.width - L - R, H = r.height - T - B;
    const x = (t) => L + (t / w.total) * W, y = (p) => T + H - (p / pmax) * H;
    this.geom = { L, T, W, H, dpr, x, y };
    const base = document.createElement('canvas'); base.width = cv.width; base.height = cv.height;
    const c = base.getContext('2d'); c.setTransform(dpr, 0, 0, dpr, 0, 0);
    const line = css('--line'), muted = css('--muted');
    c.font = '600 12px Barlow, system-ui, sans-serif'; c.textBaseline = 'middle';
    for (let p = 0.25; p < pmax; p += 0.25) {
      const ftp = Math.abs(p - 1) < 1e-6;
      c.strokeStyle = line; c.lineWidth = ftp ? 1.5 : 1; c.setLineDash(ftp ? [] : [3, 4]);
      c.beginPath(); c.moveTo(L, y(p)); c.lineTo(L + W, y(p)); c.stroke();
      c.fillStyle = muted; c.textAlign = 'right'; c.fillText(this.yLabel(p), L - 6, y(p));
    }
    c.setLineDash([]);
    const step = w.total > 5400 ? 1200 : w.total > 2400 ? 600 : 300;
    c.textAlign = 'center'; c.textBaseline = 'top';
    for (let t = step; t < w.total - step / 3; t += step) { c.fillStyle = muted; c.fillText(fmt(t).replace(/:00$/, ''), x(t), T + H + 6); }
    for (const s of w.segments) {
      const z = zoneOf(segAvg(s));
      c.fillStyle = z ? css(`--z${z.n}`) : css('--surface-2');
      const a = s.p0 == null ? 0.5 : s.p0, b = s.p0 == null ? 0.5 : s.p1;
      const x0 = x(s.start), x1 = x(s.start + s.dur);
      c.beginPath(); c.moveTo(x0, y(0)); c.lineTo(x0, y(a)); c.lineTo(x1, y(b)); c.lineTo(x1, y(0)); c.closePath(); c.fill();
      c.strokeStyle = css('--surface'); c.lineWidth = 1; c.beginPath(); c.moveTo(x1, y(0)); c.lineTo(x1, Math.min(y(b), y(0))); c.stroke();
    }
    this.base = base; this.cursor(this.t);
  };
  Profile.prototype.cursor = function (t) {
    this.t = t; if (!this.base || !this.geom) return;
    const { dpr, x, T, H, L } = this.geom; const g = this.g;
    const css = (n) => getComputedStyle(this.cv).getPropertyValue(n).trim();
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, this.cv.width, this.cv.height); g.drawImage(this.base, 0, 0);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (t <= 0) return;
    const cx = x(Math.min(t, this.w.total));
    g.fillStyle = css('--surface'); g.globalAlpha = 0.55; g.fillRect(L, T, cx - L, H); g.globalAlpha = 1;
    g.strokeStyle = css('--fg'); g.lineWidth = 2.5; g.beginPath(); g.moveTo(cx, T - 4); g.lineTo(cx, T + H); g.stroke();
    g.fillStyle = css('--fg'); g.beginPath(); g.moveTo(cx - 6, T - 8); g.lineTo(cx + 6, T - 8); g.lineTo(cx, T); g.closePath(); g.fill();
  };

  root.UI = {
    store, ZONES, zoneOf, zVar, segAvg, segLabel, r100, fmt, escapeHtml,
    toPctWorkout, segIndexAt, pctAt, elapsedOf, countdownOf,
    unlockAudio, beep, sound, makeIntervalBeeper, makeCountdown, keepAwake, Profile,
  };
})(window);
