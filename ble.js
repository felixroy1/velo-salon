/* Connexion Bluetooth au home trainer (Web Bluetooth) + simulateur.
   - Lecture : FTMS « Indoor Bike Data » (watts + cadence) ou, à défaut, « Cycling Power » (watts + cadence calculée).
   - Pilotage ERG (mode sans appli seulement) : FTMS Control Point, consigne de puissance.
   En mode lecture, on n'écrit JAMAIS sur le home trainer : l'appli (Zwift…) garde le contrôle. */
(function (root) {
  'use strict';
  // UUID complets (mieux acceptés que les nombres courts par certains navigateurs, dont Bluefy sur iPad)
  const u = (n) => `0000${n.toString(16)}-0000-1000-8000-00805f9b34fb`;
  const FTMS = u(0x1826), IBD = u(0x2ad2), CP = u(0x2ad9), CPS = u(0x1818), CPM = u(0x2a63);
  const describe = (e) => (e ? `${e.name && e.name !== 'Error' ? e.name + ' : ' : ''}${e.message || e}` : 'erreur inconnue');

  class TrainerError extends Error { constructor(kind, msg) { super(msg); this.kind = kind; } }

  function Trainer() {
    this.power = null; this.cad = null; this.name = null; this.connected = false; this.canErg = false;
    this.onData = () => {}; this.onDisconnect = () => {};
    this._samples = []; this._q = Promise.resolve(); this._crank = null;
  }
  Trainer.supported = () => !!(navigator.bluetooth && navigator.bluetooth.requestDevice);

  // all = true : afficher tous les appareils Bluetooth (si le home trainer n'apparaît pas avec le filtre)
  Trainer.prototype.connect = async function (mode, all) {
    if (!Trainer.supported()) throw new TrainerError('unsupported', 'Bluetooth non disponible dans ce navigateur.');
    let dev;
    try {
      dev = await navigator.bluetooth.requestDevice(all
        ? { acceptAllDevices: true, optionalServices: [FTMS, CPS] }
        : { filters: [{ services: [FTMS] }, { services: [CPS] }], optionalServices: [FTMS, CPS] });
    } catch (e) {
      if (e && e.name === 'NotFoundError') throw new TrainerError('cancel', 'Aucun appareil choisi.');
      throw new TrainerError('connect', describe(e));
    }
    this.dev = dev; this.name = dev.name || 'Home trainer';
    dev.addEventListener('gattserverdisconnected', () => {
      this.connected = false; this.canErg = false; this._samples = []; this.power = null; this.cad = null; this.onDisconnect();
    });
    return this._setup(mode);
  };

  // Reconnexion au même appareil, sans repasser par la liste
  Trainer.prototype.reconnect = function (mode) {
    if (!this.dev) return Promise.reject(new TrainerError('connect', 'Aucun home trainer mémorisé.'));
    return this._setup(mode);
  };

  Trainer.prototype._setup = async function (mode) {
    const dev = this.dev; this._reading = null; this.canErg = false; this._crank = null;
    let server;
    try { server = await withTimeout(dev.gatt.connect(), 15000); }
    catch (e) { throw new TrainerError('connect', describe(e)); }
    let ftms = null, cps = null;
    try { ftms = await server.getPrimaryService(FTMS); } catch (e) { /* absent */ }
    try { cps = await server.getPrimaryService(CPS); } catch (e) { /* absent */ }
    try {
      if (ftms) {
        try {
          const ch = await ftms.getCharacteristic(IBD);
          ch.oncharacteristicvaluechanged = (ev) => this._ibd(ev.target.value);
          await ch.startNotifications(); this._reading = 'ftms';
        } catch (e) { if (!cps) throw e; }
      }
      if (!this._reading && cps) {
        const ch = await cps.getCharacteristic(CPM);
        ch.oncharacteristicvaluechanged = (ev) => this._cpm(ev.target.value);
        await ch.startNotifications(); this._reading = 'cps';
      }
      if (!this._reading) throw new Error('Cet appareil ne fournit pas de puissance (ce n’est peut-être pas un home trainer).');
    } catch (e) {
      try { dev.gatt.disconnect(); } catch (x) { /* ignoré */ }
      throw new TrainerError('read', describe(e));
    }
    if (mode === 'erg') {
      if (!ftms) { dev.gatt.disconnect(); throw new TrainerError('noerg', 'Ce home trainer ne peut pas être piloté (FTMS absent).'); }
      try {
        this._cp = await ftms.getCharacteristic(CP);
        // Réponses du home trainer : [0x80, code demandé, résultat] (1 = accepté, 5 = contrôle refusé)
        this._cp.oncharacteristicvaluechanged = (ev) => {
          const v = ev.target.value;
          if (v.byteLength >= 3 && v.getUint8(0) === 0x80 && this._pending && this._pending.op === v.getUint8(1)) { this._pending.done(v.getUint8(2)); }
        };
        await this._cp.startNotifications();
      } catch (e) {
        dev.gatt.disconnect();
        throw new TrainerError('noerg', 'Le home trainer refuse le pilotage. ' + describe(e));
      }
      const res = await this._request(0x00, [0x00]); // demander le contrôle
      if (res !== null && res !== 1) {
        dev.gatt.disconnect();
        throw new TrainerError('busy', res === 5
          ? 'Le home trainer est déjà piloté par une autre appli (Zwift, appli du fabricant…).'
          : `Le home trainer a refusé la demande de pilotage (code ${res}).`);
      }
      try { await this._request(0x07, [0x07]); } catch (e) { /* « démarrer » est facultatif */ }
      this.canErg = true;
    }
    this.connected = true;
    return this;
  };

  // Écrit une commande et attend la réponse du home trainer (null si aucune réponse en 2 s)
  Trainer.prototype._request = async function (op, bytes) {
    const wait = new Promise((resolve) => {
      const t = setTimeout(() => { this._pending = null; resolve(null); }, 2000);
      this._pending = { op, done: (r) => { clearTimeout(t); this._pending = null; resolve(r); } };
    });
    try { await this._write(bytes); } catch (e) { if (this._pending) this._pending.done(null); throw e; }
    return wait;
  };
  Trainer.prototype._write = function (bytes) {
    const p = this._q.then(() => this._cp.writeValueWithResponse
      ? this._cp.writeValueWithResponse(new Uint8Array(bytes))
      : this._cp.writeValue(new Uint8Array(bytes)));
    this._q = p.catch(() => {});
    return p;
  };
  // Mode libre : pente simulée (FTMS « Indoor Bike Simulation »), l'athlète gère l'effort avec ses vitesses
  Trainer.prototype.setSlope = function (pct) {
    if (!this.canErg || !this.connected) return Promise.resolve();
    const g = Math.max(-1000, Math.min(2000, Math.round(pct * 100))) & 0xffff;
    return this._write([0x11, 0x00, 0x00, g & 0xff, (g >> 8) & 0xff, 40, 51]).catch(() => {});
  };
  Trainer.prototype.setTarget = function (w) {
    if (!this.canErg || !this.connected) return Promise.resolve();
    w = Math.max(0, Math.min(2000, Math.round(w)));
    return this._write([0x05, w & 0xff, (w >> 8) & 0xff]).catch(() => {});
  };
  // lowW : en mode ERG, consigne basse envoyée juste avant de se déconnecter
  Trainer.prototype.disconnect = async function (lowW) {
    if (this.canErg && this.connected && lowW) { try { await Promise.race([this.setTarget(lowW), new Promise((r) => setTimeout(r, 400))]); } catch (e) { /* ignoré */ } }
    try { if (this.dev && this.dev.gatt.connected) this.dev.gatt.disconnect(); } catch (e) { /* ignoré */ }
    this.connected = false; this.canErg = false;
  };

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
  SimTrainer.prototype.setSlope = function () { this.target = null; return Promise.resolve(); };
  SimTrainer.prototype.disconnect = async function () { clearInterval(this._timer); this.connected = false; this.canErg = false; this.power = null; this.cad = null; this._samples = []; this.onDisconnect(); };
  SimTrainer.prototype.reconnect = function (mode) { return this.connect(mode); };

  root.Trainer = Trainer; root.SimTrainer = SimTrainer; root.TrainerError = TrainerError;
})(window);
