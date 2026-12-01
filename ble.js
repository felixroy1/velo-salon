/* Connexion Bluetooth au home trainer (Web Bluetooth) + simulateur.
   - Lecture : FTMS « Indoor Bike Data » (watts + cadence) ou, à défaut, « Cycling Power » (watts + cadence calculée).
   - Pilotage ERG (mode sans appli seulement) : FTMS Control Point, consigne de puissance.
   En mode lecture, on n'écrit JAMAIS sur le home trainer : l'appli (Zwift…) garde le contrôle. */
(function (root) {
  'use strict';
  const FTMS = 0x1826, IBD = 0x2ad2, CP = 0x2ad9, CPS = 0x1818, CPM = 0x2a63;

  class TrainerError extends Error { constructor(kind, msg) { super(msg); this.kind = kind; } }

  function Trainer() {
    this.power = null; this.cad = null; this.name = null; this.connected = false; this.canErg = false;
    this.onData = () => {}; this.onDisconnect = () => {};
    this._samples = []; this._q = Promise.resolve(); this._crank = null;
  }
  Trainer.supported = () => !!(navigator.bluetooth && navigator.bluetooth.requestDevice);

  Trainer.prototype.connect = async function (mode) {
    if (!Trainer.supported()) throw new TrainerError('unsupported', 'Bluetooth non disponible dans ce navigateur.');
    let dev;
    try {
      dev = await navigator.bluetooth.requestDevice({ filters: [{ services: [FTMS] }, { services: [CPS] }], optionalServices: [FTMS, CPS] });
    } catch (e) {
      if (e && e.name === 'NotFoundError') throw new TrainerError('cancel', 'Aucun appareil choisi.');
      throw new TrainerError('connect', e.message || String(e));
    }
    this.dev = dev; this.name = dev.name || 'Home trainer';
    dev.addEventListener('gattserverdisconnected', () => { this.connected = false; this.onDisconnect(); });
    let server;
    try { server = await withTimeout(dev.gatt.connect(), 12000); }
    catch (e) { throw new TrainerError('connect', e.message || String(e)); }
    let ftms = null, cps = null;
    try { ftms = await server.getPrimaryService(FTMS); } catch (e) { /* absent */ }
    try { cps = await server.getPrimaryService(CPS); } catch (e) { /* absent */ }
    try {
      if (ftms) {
        try {
          const ch = await ftms.getCharacteristic(IBD);
          ch.addEventListener('characteristicvaluechanged', (ev) => this._ibd(ev.target.value));
          await ch.startNotifications(); this._reading = 'ftms';
        } catch (e) { if (!cps) throw e; }
      }
      if (!this._reading && cps) {
        const ch = await cps.getCharacteristic(CPM);
        ch.addEventListener('characteristicvaluechanged', (ev) => this._cpm(ev.target.value));
        await ch.startNotifications(); this._reading = 'cps';
      }
      if (!this._reading) throw new Error('Aucune donnée de puissance disponible.');
    } catch (e) {
      try { dev.gatt.disconnect(); } catch (x) { /* ignoré */ }
      throw new TrainerError('read', e.message || String(e));
    }
    if (mode === 'erg') {
      if (!ftms) { dev.gatt.disconnect(); throw new TrainerError('noerg', 'Ce home trainer ne peut pas être piloté (FTMS absent).'); }
      try {
        this._cp = await ftms.getCharacteristic(CP);
        this._cp.addEventListener('characteristicvaluechanged', () => {});
        await this._cp.startNotifications();
        await this._write([0x00]); // demander le contrôle
        try { await this._write([0x07]); } catch (e) { /* « démarrer » est facultatif */ }
        this.canErg = true;
      } catch (e) {
        dev.gatt.disconnect();
        throw new TrainerError('noerg', 'Le home trainer refuse le pilotage : une autre appli le contrôle peut-être déjà.');
      }
    }
    this.connected = true;
    return this;
  };

  Trainer.prototype._write = function (bytes) {
    const p = this._q.then(() => this._cp.writeValueWithResponse
      ? this._cp.writeValueWithResponse(new Uint8Array(bytes))
      : this._cp.writeValue(new Uint8Array(bytes)));
    this._q = p.catch(() => {});
    return p;
  };
  Trainer.prototype.setTarget = function (w) {
    if (!this.canErg || !this.connected) return Promise.resolve();
    w = Math.max(0, Math.min(2000, Math.round(w)));
    return this._write([0x05, w & 0xff, (w >> 8) & 0xff]).catch(() => {});
  };
  Trainer.prototype.disconnect = function () { try { this.dev && this.dev.gatt.disconnect(); } catch (e) { /* ignoré */ } };

  Trainer.prototype._push = function (power, cad) {
    const now = Date.now();
    if (power != null) { this._samples.push([now, power]); }
    this._samples = this._samples.filter((s) => now - s[0] <= 3000);
    if (this._samples.length) this.power = Math.round(this._samples.reduce((a, s) => a + s[1], 0) / this._samples.length);
    if (cad != null) this.cad = Math.round(cad);
    this._lastAt = now;
    this.onData(this.power, this.cad);
  };
  Trainer.prototype._ibd = function (dv) {
    const f = dv.getUint16(0, true); let o = 2; let cad = null, pw = null;
    if (!(f & 0x01)) o += 2;           // vitesse instantanée
    if (f & 0x02) o += 2;              // vitesse moyenne
    if (f & 0x04) { cad = dv.getUint16(o, true) / 2; o += 2; }
    if (f & 0x08) o += 2;              // cadence moyenne
    if (f & 0x10) o += 3;              // distance
    if (f & 0x20) o += 2;              // résistance
    if (f & 0x40) { pw = dv.getInt16(o, true); o += 2; }
    if (pw == null && cad == null) return;
    this._push(pw, cad);
  };
  Trainer.prototype._cpm = function (dv) {
    const f = dv.getUint16(0, true); const pw = dv.getInt16(2, true); let o = 4; let cad = null;
    if (f & 0x01) o += 1; if (f & 0x04) o += 2; if (f & 0x10) o += 6;
    if (f & 0x20) {
      const revs = dv.getUint16(o, true), time = dv.getUint16(o + 2, true);
      const now = Date.now(); const prev = this._crank;
      if (!prev) this._crank = { revs, time, at: now };
      else {
        const dr = (revs - prev.revs + 65536) % 65536, dt = ((time - prev.time + 65536) % 65536) / 1024;
        if (dr > 0 && dt > 0) { cad = (dr / dt) * 60; this._crank = { revs, time, at: now }; }
        else if (now - prev.at > 2500) cad = 0; // plus de tour de pédalier depuis 2,5 s
      }
    }
    this._push(pw, cad);
  };

  function withTimeout(p, ms) {
    return Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('Délai de connexion dépassé.')), ms))]);
  }

  // ---------- Simulateur (tester sans vélo)
  function SimTrainer() { Trainer.call(this); this.name = 'Simulateur'; this.target = null; }
  SimTrainer.prototype = Object.create(Trainer.prototype);
  SimTrainer.prototype.connect = async function (mode) {
    await new Promise((r) => setTimeout(r, 600));
    this.connected = true; this.canErg = mode === 'erg';
    let base = 190;
    this._timer = setInterval(() => {
      base += (Math.random() - 0.5) * 12; base = Math.min(260, Math.max(140, base));
      const goal = this.canErg && this.target ? this.target : base;
      const pw = goal * (0.96 + Math.random() * 0.08);
      this._push(pw, 86 + Math.random() * 8);
    }, 500);
    return this;
  };
  SimTrainer.prototype.setTarget = function (w) { this.target = w; return Promise.resolve(); };
  SimTrainer.prototype.disconnect = function () { clearInterval(this._timer); this.connected = false; this.onDisconnect(); };

  root.Trainer = Trainer; root.SimTrainer = SimTrainer; root.TrainerError = TrainerError;
})(window);
