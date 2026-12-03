/* Communication entre l'hôte et les athlètes.
   - En production : Firebase Realtime Database + connexion anonyme.
   - Avec ?test dans l'adresse : simulation locale entre onglets du même navigateur (aucun réseau).
   Structure : rooms/{clé}/meta {host}, rooms/{clé}/session {workout, state, startAt, pausedElapsed},
               rooms/{clé}/riders/{uid} {name, mode, ftp, power, cad, target, status, t}
   La clé de salle est dérivée du code ET du PIN : sans le PIN, impossible de trouver la salle. */
(function (root) {
  'use strict';
  const TEST = new URLSearchParams(location.search).has('test');

  async function roomKey(code, pin) {
    const s = `velo-salon|${String(code).toUpperCase().trim()}|${String(pin).trim()}`;
    const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
    return Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, '0')).join('').slice(0, 32);
  }
  const ALPHA = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const rand = (n, chars) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (x) => chars[x % chars.length]).join('');
  const newCode = () => rand(5, ALPHA);
  const newPin = () => rand(4, '0123456789');
  // Code hôte secret (ex. K7QM-2PXA) : permet de reprendre la salle depuis un autre appareil
  const normHostCode = (c) => { const x = String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); return x.length === 8 ? `${x.slice(0, 4)}-${x.slice(4)}` : x; };
  const newHostCode = () => normHostCode(rand(8, ALPHA));
  async function hostLinkId(hostCode) {
    const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`velo-salon-hote|${normHostCode(hostCode)}`));
    return Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, '0')).join('').slice(0, 32);
  }

  // ---------- Firebase
  function FirebaseNet() { this.offset = 0; this.uid = null; this.TS = null; }
  FirebaseNet.prototype.init = async function () {
    if (!root.firebase) throw new Error('Firebase n’a pas pu être chargé (vérifiez la connexion Internet).');
    // Page athlète : identité propre à chaque onglet (application Firebase séparée, mémorisée seulement pour l'onglet).
    // Sinon, plusieurs onglets du même navigateur partageraient la même identité et s'écraseraient.
    const perTab = /athlete/.test(location.pathname);
    let app;
    if (perTab) app = firebase.apps.find((a) => a.name === 'athlete') || firebase.initializeApp(root.FIREBASE_CONFIG, 'athlete');
    else app = firebase.apps.find((a) => a.name === '[DEFAULT]') || firebase.initializeApp(root.FIREBASE_CONFIG);
    const auth = app.auth();
    if (perTab) { try { await auth.setPersistence(firebase.auth.Auth.Persistence.SESSION); } catch (e) { /* ignoré */ } }
    this.db = app.database();
    this.TS = firebase.database.ServerValue.TIMESTAMP;
    this.db.ref('.info/serverTimeOffset').on('value', (s) => { this.offset = s.val() || 0; });
    const cred = await auth.signInAnonymously();
    this.uid = cred.user.uid;
    return this.uid;
  };
  FirebaseNet.prototype.now = function () { return Date.now() + this.offset; };
  FirebaseNet.prototype.get = async function (p) { return (await this.db.ref(p).get()).val(); };
  FirebaseNet.prototype.set = function (p, v) { return this.db.ref(p).set(v); };
  FirebaseNet.prototype.update = function (p, v) { return this.db.ref(p).update(v); };
  FirebaseNet.prototype.remove = function (p) { return this.db.ref(p).remove(); };
  FirebaseNet.prototype.on = function (p, cb) {
    const r = this.db.ref(p); const h = (s) => cb(s.val());
    r.on('value', h, () => cb(null)); return () => r.off('value', h);
  };
  FirebaseNet.prototype.transaction = function (p, fn) { return this.db.ref(p).transaction(fn); };
  FirebaseNet.prototype.removeOnDisconnect = function (p) { return this.db.ref(p).onDisconnect().remove(); };
  FirebaseNet.prototype.onConnected = function (cb) { this.db.ref('.info/connected').on('value', (s) => cb(!!s.val())); };

  // ---------- Simulation locale (tests sans réseau)
  function MockNet() {
    this.tree = {}; this.subs = []; this.TS = { '.sv': 'timestamp' };
    // comme Firebase : l'hôte et son tableau (même navigateur) partagent la même identité ; chaque page athlète a la sienne
    const rnd = 'u' + Math.random().toString(36).slice(2, 10);
    if (/athlete/.test(location.pathname)) this.uid = rnd;
    else { try { this.uid = localStorage.getItem('mockUid') || rnd; localStorage.setItem('mockUid', this.uid); } catch (e) { this.uid = rnd; } }
    this.bc = new BroadcastChannel('velo-salon-test');
    this.bc.onmessage = (e) => {
      const m = e.data;
      if (m.op === 'hello') this.bc.postMessage({ op: 'snap', tree: this.tree });
      else if (m.op === 'snap') { if (!Object.keys(this.tree).length) { this.tree = m.tree; this._emit(); } }
      else if (m.op === 'set') { this._apply(m.path, m.value); this._emit(); }
    };
    this._leave = [];
    addEventListener('pagehide', () => this._leave.forEach((p) => this.set(p, null)));
  }
  const parts = (p) => p.split('/').filter(Boolean);
  MockNet.prototype.init = async function () { this.bc.postMessage({ op: 'hello' }); await new Promise((r) => setTimeout(r, 150)); return this.uid; };
  MockNet.prototype.now = () => Date.now();
  MockNet.prototype._read = function (p) { let o = this.tree; for (const k of parts(p)) { if (o == null || typeof o !== 'object') return null; o = o[k]; } return o === undefined ? null : JSON.parse(JSON.stringify(o)); };
  MockNet.prototype._apply = function (p, v) {
    const ks = parts(p); let o = this.tree;
    for (let i = 0; i < ks.length - 1; i++) { if (typeof o[ks[i]] !== 'object' || o[ks[i]] === null) o[ks[i]] = {}; o = o[ks[i]]; }
    if (v === null || v === undefined) delete o[ks[ks.length - 1]]; else o[ks[ks.length - 1]] = v;
  };
  const resolveTS = (v) => JSON.parse(JSON.stringify(v ?? null), (k, x) => (x && x['.sv'] === 'timestamp' ? Date.now() : x));
  MockNet.prototype._emit = function () { this.subs.forEach((s) => s.cb(this._read(s.p))); };
  MockNet.prototype.get = async function (p) { return this._read(p); };
  MockNet.prototype.set = async function (p, v) {
    // imite la règle Firebase : une demande de reprise n'est acceptée qu'avec le bon code hôte
    const m = p.match(/^rooms\/([^/]+)\/claims\//);
    if (m && v !== null && v !== this._read(`rooms/${m[1]}/secret/hostCode`)) throw new Error('PERMISSION_DENIED');
    v = resolveTS(v); this._apply(p, v); this.bc.postMessage({ op: 'set', path: p, value: v }); this._emit(); };
  MockNet.prototype.update = async function (p, v) { for (const k of Object.keys(v)) await this.set(`${p}/${k}`, v[k]); };
  MockNet.prototype.remove = function (p) { return this.set(p, null); };
  MockNet.prototype.on = function (p, cb) { const s = { p, cb }; this.subs.push(s); cb(this._read(p)); return () => { this.subs = this.subs.filter((x) => x !== s); }; };
  MockNet.prototype.transaction = async function (p, fn) { const v = fn(this._read(p)); if (v === undefined) return v; await this.set(p, v); return v; };
  MockNet.prototype.removeOnDisconnect = function (p) { this._leave.push(p); };
  MockNet.prototype.onConnected = function (cb) { cb(true); };

  const net = TEST ? new MockNet() : new FirebaseNet();
  net.TEST = TEST;
  net.roomKey = roomKey; net.newCode = newCode; net.newPin = newPin;
  net.newHostCode = newHostCode; net.normHostCode = normHostCode; net.hostLinkId = hostLinkId;
  net.room = (key) => `rooms/${key}`;
  // Classement : clé = prénom normalisé (même prénom écrit pareil = même athlète)
  net.nameKey = (name) => String(name || '').trim().toLowerCase().replace(/\s+/g, ' ').replace(/[.#$\[\]\/]/g, '_').slice(0, 40) || 'anonyme';
  net.monthKey = (d) => { d = d || new Date(); return `m${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}`; };
  root.Net = net;
})(window);
