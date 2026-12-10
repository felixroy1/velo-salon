/* Connexion Bluetooth au home trainer (Web Bluetooth) + simulateur.
   Lecture des watts et de la cadence, par ordre de préférence :
     FTMS « Indoor Bike Data » → « Cycling Power » → Tacx FE-C par Bluetooth.
   Pilotage (mode sans appli seulement), selon ce que le home trainer comprend :
     - FTMS (standard, la plupart des modèles récents)
     - Tacx FE-C par Bluetooth (anciens Tacx Neo/Flux/Flow/Vortex/Bushido et quelques autres marques)
     - Wahoo, ancien protocole (anciens Kickr, Snap, Core sans mise à jour)
   En mode lecture, on n'écrit JAMAIS sur le home trainer : l'appli (Zwift…) garde le contrôle. */
(function (root) {
  'use strict';
  // UUID complets (mieux acceptés que les nombres courts par certains navigateurs, dont Bluefy sur iPad)
  const u = (n) => `0000${n.toString(16)}-0000-1000-8000-00805f9b34fb`;
  const FTMS = u(0x1826), IBD = u(0x2ad2), CP = u(0x2ad9), FEATURES = u(0x2acc), CPS = u(0x1818), CPM = u(0x2a63);
  const TACX = '6e40fec1-b5a3-f393-e0a9-e50e24dcca9e', TACX_RX = '6e40fec2-b5a3-f393-e0a9-e50e24dcca9e', TACX_TX = '6e40fec3-b5a3-f393-e0a9-e50e24dcca9e';
  const WAHOO_CP = 'a026e005-0a7d-4ab3-97fa-f1500f9feb8b'; // dans le service Cycling Power des Kickr
  const KNOWN = { [FTMS]: 'FTMS', [CPS]: 'Cycling Power', [TACX]: 'Tacx FE-C', [u(0x1816)]: 'Vitesse/cadence', [u(0x180d)]: 'Cardio', [u(0x180a)]: 'Infos appareil' };
  const describe = (e) => (e ? `${e.name && e.name !== 'Error' ? e.name + ' : ' : ''}${e.message || e}` : 'erreur inconnue');

  class TrainerError extends Error { constructor(kind, msg) { super(msg); this.kind = kind; } }

  function Trainer() {
    this.power = null; this.cad = null; this.name = null; this.connected = false; this.canErg = false; this.control = null;
    this.onData = () => {}; this.onDisconnect = () => {};
    this._samples = []; this._q = Promise.resolve(); this._crank = null;
  }
  Trainer.supported = () => !!(navigator.bluetooth && navigator.bluetooth.requestDevice);

  // all = true : afficher tous les appareils Bluetooth
  Trainer.prototype.connect = async function (mode, all) {
    if (!Trainer.supported()) throw new TrainerError('unsupported', 'Bluetooth non disponible dans ce navigateur.');
    const optionalServices = Object.keys(KNOWN);
    let dev;
    try {
      dev = await navigator.bluetooth.requestDevice(all
        ? { acceptAllDevices: true, optionalServices }
        : { filters: [{ services: [FTMS] }, { services: [CPS] }, { services: [TACX] }], optionalServices });
    } catch (e) {
      if (e && e.name === 'NotFoundError') throw new TrainerError('cancel', 'Aucun appareil choisi.');
      throw new TrainerError('connect', describe(e));
    }
    return this.useDevice(dev, mode);
  };
  // Appareil déjà choisi (liste Bluetooth, ou mémorisé par le navigateur : reconnexion automatique)
  Trainer.prototype.useDevice = function (dev, mode) {
    this.dev = dev; this.name = dev.name || 'Home trainer';
    dev.addEventListener('gattserverdisconnected', () => {
      if (this.dev !== dev) return;
      this.connected = false; this.canErg = false; this._samples = []; this.power = null; this.cad = null; this.onDisconnect();
    });
    return this._setup(mode);
  };

  // Reconnexion au même appareil, sans repasser par la liste
  Trainer.prototype.reconnect = function (mode) {
    if (!this.dev) return Promise.reject(new TrainerError('connect', 'Aucun home trainer mémorisé.'));
    return this._setup(mode);
  };

  const svc = async (server, id) => { try { return await server.getPrimaryService(id); } catch (e) { return null; } };
  const chr = async (service, id) => { if (!service) return null; try { return await service.getCharacteristic(id); } catch (e) { return null; } };

  Trainer.prototype._setup = async function (mode) {
    const dev = this.dev; this._reading = null; this.canErg = false; this.control = null; this._crank = null;
    let server;
    try { server = await withTimeout(dev.gatt.connect(), 15000); }
    catch (e) { throw new TrainerError('connect', describe(e)); }
    const ftms = await svc(server, FTMS), cps = await svc(server, CPS), tacx = await svc(server, TACX);
    this.services = [ftms && 'FTMS', cps && 'Cycling Power', tacx && 'Tacx FE-C'].filter(Boolean);
    this.controlError = null; this.ergSupported = false; this.slopeSupported = false;

    // --- lecture des watts
    try {
      const ibd = await chr(ftms, IBD);
      if (ibd) { try { ibd.oncharacteristicvaluechanged = (ev) => this._ibd(ev.target.value); await ibd.startNotifications(); this._reading = 'ftms'; } catch (e) { /* essayer autre chose */ } }
      if (!this._reading) {
        const cpm = await chr(cps, CPM);
        if (cpm) { try { cpm.oncharacteristicvaluechanged = (ev) => this._cpm(ev.target.value); await cpm.startNotifications(); this._reading = 'cps'; } catch (e) { /* essayer autre chose */ } }
      }
      const rx = await chr(tacx, TACX_RX);
      if (rx) { // Tacx : on écoute toujours (sert aussi de source de watts si rien d'autre)
        try { rx.oncharacteristicvaluechanged = (ev) => this._fec(ev.target.value); await rx.startNotifications(); if (!this._reading) this._reading = 'fec'; } catch (e) { /* ignoré */ }
      }
      if (!this._reading) {
        let found = [];
        try { found = (await server.getPrimaryServices()).map((s) => KNOWN[s.uuid] || s.uuid.slice(0, 8)); } catch (e) { /* ignoré */ }
        throw new Error(`Cet appareil ne fournit pas de puissance, ce n’est peut-être pas un home trainer. Services trouvés : ${found.join(', ') || 'aucun'}.`);
      }
    } catch (e) {
      try { dev.gatt.disconnect(); } catch (x) { /* ignoré */ }
      throw new TrainerError('read', describe(e));
    }

    // --- pilotage (mode sans appli) : on essaie chaque protocole connu, l'un après l'autre
    this.connected = true;
    if (mode === 'erg') {
      const why = []; let busy = false;
      const cp = await chr(ftms, CP);
      if (cp) {
        const r = await this._tryFtms(cp, await chr(ftms, FEATURES));
        if (r === true) return this;
        if (r && r.busy) busy = true;
        why.push(r.msg);
      }
      const tx = await chr(tacx, TACX_TX);
      if (tx) { this._ctrl = tx; this.control = 'fec'; this.canErg = true; this.ergSupported = true; this.slopeSupported = true; return this; }
      const wc = await chr(cps, WAHOO_CP);
      if (wc) {
        this._ctrl = wc; this.control = 'wahoo';
        try { wc.oncharacteristicvaluechanged = () => {}; await wc.startNotifications(); } catch (e) { /* facultatif */ }
        try { await this._write([0x20, 0xee, 0xfc]); } catch (e) { /* déverrouillage facultatif selon les versions */ }
        this.canErg = true; this.ergSupported = true; this.slopeSupported = true; return this;
      }
      if (busy) {
        throw new TrainerError('busy', 'Le home trainer est déjà piloté par une autre appli (Zwift, appli du fabricant…).');
      }
      // Aucun pilotage possible : on reste connecté en lecture, la séance continue sans pilotage
      this._ctrl = null; this.control = null; this.canErg = false;
      this.controlError = why.length ? why.join(' ') : `Aucun protocole de pilotage reconnu (trouvé : ${this.services.join(', ') || 'rien'}).`;
    }
    return this;
  };

  // FTMS : demander le contrôle. Renvoie true, ou { msg, busy } en cas d'échec (sans se déconnecter)
  Trainer.prototype._tryFtms = async function (cp, feat) {
    // fonctions annoncées : bit 3 = consigne de puissance (ERG), bit 13 = simulation de pente
    this.ergSupported = true; this.slopeSupported = true;
    if (feat) {
      try {
        const v = await feat.readValue();
        if (v.byteLength >= 8) { const t = v.getUint32(4, true); if (t) { this.ergSupported = !!(t & (1 << 3)); this.slopeSupported = !!(t & (1 << 13)); } }
      } catch (e) { /* inconnu : on suppose que tout est possible */ }
    }
    try {
      this._ctrl = cp; this.control = 'ftms';
      // Réponses : [0x80, code demandé, résultat] (1 = accepté, 5 = contrôle refusé)
      cp.oncharacteristicvaluechanged = (ev) => {
        const v = ev.target.value;
        if (v.byteLength >= 3 && v.getUint8(0) === 0x80 && this._pending && this._pending.op === v.getUint8(1)) { this._pending.done(v.getUint8(2)); }
      };
      await cp.startNotifications();
    } catch (e) {
      this._ctrl = null; this.control = null;
      return { msg: 'FTMS : abonnement refusé (' + describe(e) + ').' };
    }
    let res;
    try { res = await this._request(0x00, [0x00]); } // demander le contrôle
    catch (e) { this._ctrl = null; this.control = null; return { msg: 'FTMS : écriture refusée (' + describe(e) + ').' }; }
    if (res !== null && res !== 1) {
      this._ctrl = null; this.control = null;
      return { busy: res === 5, msg: res === 5 ? 'FTMS : déjà piloté par une autre appli.' : `FTMS : demande de pilotage refusée (code ${res}).` };
    }
    try { await this._request(0x07, [0x07]); } catch (e) { /* « démarrer » est facultatif */ }
    if (!this.ergSupported && !this.slopeSupported) { this._ctrl = null; this.control = null; return { msg: 'FTMS : ni consigne de puissance ni pente disponibles.' }; }
    this.canErg = true;
    return true;
  };

  // Écrit une commande FTMS et attend la réponse (null si aucune réponse en 2 s)
  Trainer.prototype._request = async function (op, bytes) {
    const wait = new Promise((resolve) => {
      const t = setTimeout(() => { this._pending = null; resolve(null); }, 2000);
      this._pending = { op, done: (r) => { clearTimeout(t); this._pending = null; resolve(r); } };
    });
    try { await this._write(bytes); } catch (e) { if (this._pending) this._pending.done(null); throw e; }
    return wait;
  };
  Trainer.prototype._write = function (bytes) {
    const c = this._ctrl; const data = new Uint8Array(bytes);
    const p = this._q.then(() => (this.control === 'fec' && c.writeValueWithoutResponse
      ? c.writeValueWithoutResponse(data)
      : c.writeValueWithResponse ? c.writeValueWithResponse(data) : c.writeValue(data)));
    this._q = p.catch(() => {});
    return p;
  };
  // Message ANT (FE-C) encapsulé pour Tacx : [0xA4, 9, 0x4F, canal 5, page (8 octets), somme XOR]
  const fecMsg = (page) => { const m = [0xa4, 0x09, 0x4f, 0x05, ...page]; m.push(m.reduce((a, b) => a ^ b, 0)); return m; };
  const le16 = (v) => [v & 0xff, (v >> 8) & 0xff];

  // Mode libre : pente simulée, l'athlète gère l'effort avec ses vitesses
  Trainer.prototype.setSlope = function (pct) {
    if (!this.canErg || !this.connected) return Promise.resolve();
    let bytes;
    if (this.control === 'ftms') bytes = [0x11, 0x00, 0x00, ...le16(Math.max(-1000, Math.min(2000, Math.round(pct * 100))) & 0xffff), 40, 51];
    else if (this.control === 'fec') bytes = fecMsg([0x33, 0xff, 0xff, 0xff, 0xff, ...le16(Math.round((pct + 200) * 100)), 0xff]);
    else if (this.control === 'wahoo') {
      if (!this._wSim) { this._wSim = true; this._write([0x43, ...le16(8000), ...le16(4), ...le16(510)]).catch(() => {}); } // 80 kg, roulement 0,004, vent 0,51
      bytes = [0x46, ...le16(Math.round(((Math.max(-100, Math.min(100, pct)) / 100 + 1) * 65535) / 2))];
    }
    return bytes ? this._write(bytes).catch(() => {}) : Promise.resolve();
  };
  Trainer.prototype.setTarget = function (w) {
    if (!this.canErg || !this.connected) return Promise.resolve();
    w = Math.max(0, Math.min(2000, Math.round(w)));
    let bytes;
    if (this.control === 'ftms') bytes = [0x05, ...le16(w)];
    else if (this.control === 'fec') bytes = fecMsg([0x31, 0xff, 0xff, 0xff, 0xff, 0xff, ...le16(w * 4)]);
    else if (this.control === 'wahoo') { this._wSim = false; bytes = [0x42, ...le16(w)]; }
    return bytes ? this._write(bytes).catch(() => {}) : Promise.resolve();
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

  Trainer.prototype._fec = function (dv) {
    // [0xA4, longueur, type, canal, page, …]
    if (dv.byteLength < 13 || dv.getUint8(0) !== 0xa4) return;
    const page = dv.getUint8(4);
    if (page !== 0x19 || this._reading !== 'fec') return;
    const cad = dv.getUint8(6); const pw = dv.getUint8(9) | ((dv.getUint8(10) & 0x0f) << 8);
    this._push(pw === 0xfff ? null : pw, cad === 0xff ? null : cad);
  };

  function withTimeout(p, ms) {
    return Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('Délai de connexion dépassé.')), ms))]);
  }

  // ---------- Capteurs annexes : ceinture cardio, capteur de cadence (la plupart acceptent 2 connexions ou plus)
  const HRS = u(0x180d), HRM = u(0x2a37), CSC = u(0x1816), CSCM = u(0x2a5b);
  function Sensor(kind) { this.kind = kind; this.value = null; this.connected = false; this.name = null; this._lastAt = 0; this._crank = null; this.onDisconnect = () => {}; }
  Sensor.prototype.connect = async function () {
    if (!Trainer.supported()) throw new TrainerError('unsupported', 'Bluetooth non disponible dans ce navigateur.');
    const svcId = this.kind === 'hr' ? HRS : CSC;
    let dev;
    try { dev = await navigator.bluetooth.requestDevice({ filters: [{ services: [svcId] }], optionalServices: [svcId] }); }
    catch (e) {
      if (e && e.name === 'NotFoundError') throw new TrainerError('cancel', 'Aucun appareil choisi.');
      throw new TrainerError('connect', describe(e));
    }
    return this.useDevice(dev);
  };
  Sensor.prototype.useDevice = function (dev) {
    this.dev = dev; this.name = dev.name || (this.kind === 'hr' ? 'Ceinture cardio' : 'Capteur de cadence');
    dev.addEventListener('gattserverdisconnected', () => { this.connected = false; this.value = null; this.onDisconnect(); });
    return this.reconnect();
  };
  Sensor.prototype.reconnect = async function () {
    const svcId = this.kind === 'hr' ? HRS : CSC;
    try {
      const server = await withTimeout(this.dev.gatt.connect(), 15000);
      const c = await (await server.getPrimaryService(svcId)).getCharacteristic(this.kind === 'hr' ? HRM : CSCM);
      c.oncharacteristicvaluechanged = (ev) => this._parse(ev.target.value);
      await c.startNotifications();
    } catch (e) { try { this.dev.gatt.disconnect(); } catch (x) { /* ignoré */ } throw new TrainerError('connect', describe(e)); }
    this.connected = true; this._crank = null;
    return this;
  };
  Sensor.prototype.disconnect = async function () { try { if (this.dev && this.dev.gatt.connected) this.dev.gatt.disconnect(); } catch (e) { /* ignoré */ } this.connected = false; this.value = null; };
  Sensor.prototype.fresh = function () { return this.connected && this.value != null && Date.now() - this._lastAt < 5000; };
  Sensor.prototype._parse = function (dv) {
    const f = dv.getUint8(0); const now = Date.now();
    if (this.kind === 'hr') { this.value = f & 0x01 ? dv.getUint16(1, true) : dv.getUint8(1); this._lastAt = now; return; }
    let o = 1; if (f & 0x01) o += 6; // données de roue
    if (!(f & 0x02)) return;
    const revs = dv.getUint16(o, true), time = dv.getUint16(o + 2, true); const prev = this._crank;
    if (!prev) { this._crank = { revs, time, at: now }; return; }
    const dr = (revs - prev.revs + 65536) % 65536, dt = ((time - prev.time + 65536) % 65536) / 1024;
    if (dr > 0 && dt > 0) { this.value = Math.round((dr / dt) * 60); this._crank = { revs, time, at: now }; this._lastAt = now; }
    else if (now - prev.at > 2500) { this.value = 0; this._lastAt = now; }
  };
  // Simulateur de capteur (mode test)
  function SimSensor(kind) { Sensor.call(this, kind); this.name = 'Simulateur'; }
  SimSensor.prototype = Object.create(Sensor.prototype);
  SimSensor.prototype.connect = SimSensor.prototype.reconnect = async function () {
    this.connected = true; let v = this.kind === 'hr' ? 135 : 88;
    this._t = setInterval(() => { v += (Math.random() - 0.5) * 4; this.value = Math.round(v); this._lastAt = Date.now(); }, 500);
    return this;
  };
  SimSensor.prototype.disconnect = async function () { clearInterval(this._t); this.connected = false; this.value = null; };

  // ---------- Simulateur (tester sans vélo)
  function SimTrainer() { Trainer.call(this); this.name = 'Simulateur'; this.target = null; }
  SimTrainer.prototype = Object.create(Trainer.prototype);
  SimTrainer.prototype.connect = async function (mode) {
    await new Promise((r) => setTimeout(r, 600));
    this.connected = true; this.canErg = mode === 'erg'; this.ergSupported = true; this.slopeSupported = true; this.controlError = null;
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

  // ---------- Manette OpenBikeControl (https://github.com/OpenBikeControl/openbikecontrol-protocol)
  // Stages SB200, et via l'appli BikeControl : Zwift Click / Play / Ride, Shimano Di2, etc.
  // Notification « état des boutons » : [0x01, id, état, id, état…], état 0x01 = appuyé.
  const OBC = 'd273f680-d548-419d-b9d1-fa0472345229', OBC_BTN = 'd273f681-d548-419d-b9d1-fa0472345229',
    OBC_HAPTIC = 'd273f682-d548-419d-b9d1-fa0472345229', OBC_APP = 'd273f683-d548-419d-b9d1-fa0472345229';
  const OBC_IDS = [0x01, 0x02, 0x30, 0x31, 0x38]; // vitesse +/−, difficulté +/−, changer de mode
  // Zwift Click (1re version) : service Zwift, poignée de main « RideOn », boutons non chiffrés.
  // Message 0x37 + protobuf { 1: plus, 2: moins }, valeur 0 = appuyé.
  // Zwift Click v2 et Ride : service 0xFC82, mêmes caractéristiques, « RideOn » puis FF 04 00 ; chaque moitié de la Click v2
  // est un appareil Bluetooth à part. Message 0x23 + protobuf { 1: masque des boutons }, bit à 0 = appuyé.
  // La Click v2 n'envoie ses boutons que si elle a été déverrouillée par Zwift dans les dernières 24 h environ.
  const ZW2 = 0xfc82;
  const RIDE_MASK = { 0x01000: 0x01, 0x00200: 0x01, 0x00100: 0x02, 0x02000: 0x02, 0x00002: 0x30, 0x00008: 0x31 }; // shift + (droite) / − (gauche), haut / bas
  const ZW = '00000001-19ca-4651-86e5-fa29dcdd09d1', ZW_ASYNC = '00000002-19ca-4651-86e5-fa29dcdd09d1',
    ZW_RX = '00000003-19ca-4651-86e5-fa29dcdd09d1', ZW_TX = '00000004-19ca-4651-86e5-fa29dcdd09d1';
  function Controller() { this.connected = false; this.name = null; this.onButton = () => {}; this.onDisconnect = () => {}; this.onLocked = () => {}; this._down = {}; }
  // Les home trainers compatibles Zwift (KICKR CORE récent, Zwift Hub…) exposent le même service que la Click : on les refuse
  const TRAINER_NAME = /kickr|hub|tacx|neo|flux|wahoo|elite|direto|suito|saris|jetblack|wattbike|trainer/i;
  Controller.isTrainer = (dev, excludeIds) => !!dev && ((excludeIds || []).includes(dev.id) || TRAINER_NAME.test(dev.name || ''));
  Controller.prototype.connect = async function (excludeIds, takenIds) {
    if (!Trainer.supported()) throw new TrainerError('unsupported', 'Bluetooth non disponible dans ce navigateur.');
    let dev;
    try {
      dev = await navigator.bluetooth.requestDevice({
        filters: [{ services: [OBC] }, { services: [ZW] }, { services: [ZW2] }, { manufacturerData: [{ companyIdentifier: 0x094a }] }, { namePrefix: 'Zwift' }],
        optionalServices: [OBC, ZW, ZW2],
      });
    } catch (e) {
      if (e && e.name === 'NotFoundError') throw new TrainerError('cancel', 'Aucune manette choisie.');
      throw new TrainerError('connect', describe(e));
    }
    if ((takenIds || []).includes(dev.id)) throw new TrainerError('taken', `${dev.name || 'Cette manette'} est déjà connectée : choisis l’autre moitié dans la liste.`);
    return this.useDevice(dev, excludeIds);
  };
  Controller.prototype.useDevice = function (dev, excludeIds) {
    if (Controller.isTrainer(dev, excludeIds)) throw new TrainerError('trainer', `${dev.name || 'Cet appareil'} est un home trainer, pas une manette. Choisis ta Zwift Click.`);
    this.dev = dev; this.name = dev.name || 'Manette';
    dev.addEventListener('gattserverdisconnected', () => { this.connected = false; this.onDisconnect(); });
    return this.reconnect();
  };
  Controller.prototype.reconnect = async function () {
    try {
      const server = await withTimeout(this.dev.gatt.connect(), 15000);
      const zw2 = await svc(server, ZW2);
      if (zw2) { await this._zwift(zw2, true); this.connected = true; return this; }
      const zw = await svc(server, ZW);
      if (zw) { await this._zwift(zw); this.connected = true; return this; }
      const service = await server.getPrimaryService(OBC);
      const btn = await service.getCharacteristic(OBC_BTN);
      btn.oncharacteristicvaluechanged = (ev) => this._parse(ev.target.value);
      await btn.startNotifications();
      this._haptic = await chr(service, OBC_HAPTIC);
      const app = await chr(service, OBC_APP); // facultatif : dire à la manette quels boutons la page comprend
      if (app) {
        const id = new TextEncoder().encode('velo-salon'), ver = new TextEncoder().encode('1.0');
        const msg = Uint8Array.from([0x04, 0x01, id.length, ...id, ver.length, ...ver, OBC_IDS.length, ...OBC_IDS]);
        try { await (app.writeValueWithoutResponse ? app.writeValueWithoutResponse(msg) : app.writeValue(msg)); } catch (e) { /* facultatif */ }
      }
    } catch (e) { try { this.dev.gatt.disconnect(); } catch (x) { /* ignoré */ } throw new TrainerError('connect', describe(e)); }
    this.connected = true;
    return this;
  };
  Controller.prototype._zwift = async function (service, v2) {
    this.kind = v2 ? 'zwift2' : 'zwift'; this.locked = false;
    const onMsg = (ev) => this._zparse(ev.target.value);
    for (const id of [ZW_ASYNC, ZW_TX]) { const c = await chr(service, id); if (c) { c.oncharacteristicvaluechanged = onMsg; try { await c.startNotifications(); } catch (e) { /* facultatif */ } } }
    const rx = await service.getCharacteristic(ZW_RX);
    const hello = new TextEncoder().encode('RideOn');
    const send = (b) => (rx.writeValueWithoutResponse ? rx.writeValueWithoutResponse(b) : rx.writeValue(b));
    await send(hello);
    if (v2) { await new Promise((ok) => setTimeout(ok, 500)); await send(Uint8Array.from([0xff, 0x04, 0x00])); }
  };
  // protobuf : { numéro de champ: valeur } pour les entiers ; les autres champs sont sautés
  function protoInts(dv, o) {
    const st = {};
    const varint = () => { let v = 0, m = 1, b; do { if (o >= dv.byteLength) return v; b = dv.getUint8(o++); v += (b & 0x7f) * m; m *= 128; } while (b & 0x80 && o < dv.byteLength); return v; };
    while (o < dv.byteLength) {
      const key = varint(), f = Math.floor(key / 8), t = key & 7;
      if (t === 0) st[f] = varint();
      else if (t === 2) { const n = varint(); o += n; }
      else if (t === 1) o += 8;
      else if (t === 5) o += 4;
      else break;
    }
    return st;
  }
  Controller.prototype._zparse = function (dv) {
    if (dv.byteLength < 2) return;
    const op = dv.getUint8(0);
    if (op === 0xff && dv.getUint8(1) === 0x03) { if (!this.locked) { this.locked = true; this.onLocked(); } return; } // défi de déverrouillage (Click v2)
    if (op === 0x23) { // Click v2 / Ride
      const st = protoInts(dv, 1); if (!(1 in st)) return;
      this.locked = false;
      const down = {};
      for (const m of Object.keys(RIDE_MASK)) { const id = RIDE_MASK[m]; if (Math.floor(st[1] / m) % 2 === 0) down[id] = true; }
      for (const id of [0x01, 0x02, 0x30, 0x31]) { if (down[id] && !this._down[id]) this.onButton(id); this._down[id] = !!down[id]; }
      return;
    }
    if (op !== 0x37) return; // 0x37 = boutons du Click
    const st = protoInts(dv, 1);
    const map = { 1: 0x01, 2: 0x02 }; // plus → vitesse +, moins → vitesse −
    for (const f of [1, 2]) {
      if (!(f in st)) continue;
      const id = map[f], down = st[f] === 0; // 0 = appuyé
      if (down && !this._down[id]) this.onButton(id);
      this._down[id] = down;
    }
  };
  Controller.prototype._parse = function (dv) {
    if (dv.byteLength < 3 || dv.getUint8(0) !== 0x01) return;
    for (let o = 1; o + 1 < dv.byteLength; o += 2) {
      const id = dv.getUint8(o), st = dv.getUint8(o + 1);
      const down = st === 0x01;
      if (down && !this._down[id]) this.onButton(id); // une action par appui
      this._down[id] = down;
    }
  };
  Controller.prototype.buzz = function () { // petite vibration de confirmation, si la manette sait le faire
    const c = this._haptic; if (!c || !this.connected || this.kind === 'zwift') return;
    const msg = Uint8Array.from([0x03, 0x01, 0x00, 0x00]);
    (c.writeValueWithoutResponse ? c.writeValueWithoutResponse(msg) : c.writeValue(msg)).catch(() => {});
  };
  Controller.prototype.disconnect = async function () { try { if (this.dev && this.dev.gatt.connected) this.dev.gatt.disconnect(); } catch (e) { /* ignoré */ } this.connected = false; };
  Controller.ACTIONS = { 0x01: 'Vitesse +', 0x02: 'Vitesse −', 0x30: 'Plus dur', 0x31: 'Plus facile', 0x38: 'Changer de mode' };
  // Manette simulée (mode test) : simulate(id) déclenche un appui
  function SimController() { Controller.call(this); this.name = 'Manette simulée'; }
  SimController.prototype = Object.create(Controller.prototype);
  SimController.prototype.connect = SimController.prototype.reconnect = async function () { this.connected = true; return this; };
  SimController.prototype.simulate = function (id) { this._parse(new DataView(Uint8Array.from([0x01, id, 0x01]).buffer)); this._parse(new DataView(Uint8Array.from([0x01, id, 0x00]).buffer)); };
  SimController.prototype.disconnect = async function () { this.connected = false; };

  // Appareils que ce site a déjà le droit d'utiliser (Chrome) : permet de reconnecter sans la liste
  Trainer.known = async () => { try { return navigator.bluetooth && navigator.bluetooth.getDevices ? await navigator.bluetooth.getDevices() : []; } catch (e) { return []; } };
  // Essaie de se connecter ; si l'appareil dort, attend qu'il émette à nouveau (jusqu'à `ms`) puis réessaie
  Trainer.whenAwake = async (dev, fn, ms = 60000) => {
    try { return await fn(); } catch (e) {
      if (!dev.watchAdvertisements) throw e;
      await new Promise((ok, ko) => {
        const t = setTimeout(() => { dev.removeEventListener('advertisementreceived', on); ko(e); }, ms);
        const on = () => { clearTimeout(t); dev.removeEventListener('advertisementreceived', on); ok(); };
        dev.addEventListener('advertisementreceived', on);
        dev.watchAdvertisements().catch(() => { clearTimeout(t); ko(e); });
      });
      try { if (dev.watchingAdvertisements && dev.unwatchAdvertisements) dev.unwatchAdvertisements(); } catch (x) { /* ignoré */ }
      return fn();
    }
  };

  root.Trainer = Trainer; root.SimTrainer = SimTrainer; root.TrainerError = TrainerError; root.Sensor = Sensor; root.SimSensor = SimSensor;
  root.Controller = Controller; root.SimController = SimController;
})(window);
