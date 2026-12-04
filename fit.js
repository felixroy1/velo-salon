/* Écriture d'une sortie au format .FIT (activité vélo), lisible par Strava, Garmin Connect, TrainingPeaks…
   Fit.encode({ samples: [{ t: ms, pw, cad, hr, dist: m, spd: km/h, alt: m }], name }) → Uint8Array
   Les échantillons sont pris 1 fois par seconde pendant que la séance tourne ; un trou de plus de 3 s = pause. */
(function (root) {
  'use strict';
  const FIT_EPOCH = 631065600; // 1989-12-31T00:00:00Z en secondes Unix
  const ts = (ms) => Math.round(ms / 1000) - FIT_EPOCH;
  // types de base : [code, taille, valeur invalide]
  const T = { enum: [0x00, 1, 0xff], u8: [0x02, 1, 0xff], u16: [0x84, 2, 0xffff], u32: [0x86, 4, 0xffffffff], u32z: [0x8c, 4, 0] };

  function crc16(bytes, crc = 0) {
    const tbl = [0x0000, 0xcc01, 0xd801, 0x1400, 0xf001, 0x3c00, 0x2800, 0xe401, 0xa001, 0x6c00, 0x7800, 0xb401, 0x5000, 0x9c01, 0x8801, 0x4400];
    for (const b of bytes) {
      let tmp = tbl[crc & 0xf]; crc = (crc >> 4) & 0x0fff; crc = crc ^ tmp ^ tbl[b & 0xf];
      tmp = tbl[crc & 0xf]; crc = (crc >> 4) & 0x0fff; crc = crc ^ tmp ^ tbl[(b >> 4) & 0xf];
    }
    return crc;
  }

  // Messages utilisés : numéro global et champs [numéro, type]
  const MSG = {
    file_id: [0, { type: [0, 'enum'], manufacturer: [1, 'u16'], product: [2, 'u16'], serial: [3, 'u32z'], time_created: [4, 'u32'] }],
    event: [21, { timestamp: [253, 'u32'], event: [0, 'enum'], event_type: [1, 'enum'] }],
    record: [20, { timestamp: [253, 'u32'], distance: [5, 'u32'], speed: [6, 'u16'], altitude: [2, 'u16'], power: [7, 'u16'], heart_rate: [3, 'u8'], cadence: [4, 'u8'] }],
    lap: [19, {
      timestamp: [253, 'u32'], start_time: [2, 'u32'], total_elapsed_time: [7, 'u32'], total_timer_time: [8, 'u32'], total_distance: [9, 'u32'],
      avg_speed: [13, 'u16'], max_speed: [14, 'u16'], avg_power: [19, 'u16'], max_power: [20, 'u16'], avg_heart_rate: [15, 'u8'], max_heart_rate: [16, 'u8'],
      avg_cadence: [17, 'u8'], event: [0, 'enum'], event_type: [1, 'enum'], sport: [25, 'enum'], sub_sport: [39, 'enum'],
    }],
    session: [18, {
      timestamp: [253, 'u32'], start_time: [2, 'u32'], total_elapsed_time: [7, 'u32'], total_timer_time: [8, 'u32'], total_distance: [9, 'u32'],
      avg_speed: [14, 'u16'], max_speed: [15, 'u16'], avg_power: [20, 'u16'], max_power: [21, 'u16'], avg_heart_rate: [16, 'u8'], max_heart_rate: [17, 'u8'],
      avg_cadence: [18, 'u8'], total_ascent: [22, 'u16'], first_lap_index: [25, 'u16'], num_laps: [26, 'u16'],
      event: [0, 'enum'], event_type: [1, 'enum'], sport: [5, 'enum'], sub_sport: [6, 'enum'], trigger: [28, 'enum'],
    }],
    activity: [34, { timestamp: [253, 'u32'], total_timer_time: [0, 'u32'], num_sessions: [1, 'u16'], type: [2, 'enum'], event: [3, 'enum'], event_type: [4, 'enum'], local_timestamp: [5, 'u32'] }],
  };

  function Writer() { this.parts = []; this.local = {}; this.nextLocal = 0; }
  Writer.prototype.push = function (arr) { this.parts.push(Uint8Array.from(arr)); };
  Writer.prototype.write = function (name, values) {
    const [gnum, fields] = MSG[name];
    const keys = Object.keys(fields);
    if (!(name in this.local)) { // message de définition, une fois par type
      const l = this.nextLocal++; this.local[name] = l;
      const def = [0x40 | l, 0, 0, gnum & 0xff, gnum >> 8, keys.length];
      for (const k of keys) { const [num, ty] = fields[k]; def.push(num, T[ty][1], T[ty][0]); }
      this.push(def);
    }
    const out = [this.local[name]];
    for (const k of keys) {
      const [, ty] = fields[k]; const [, size, inv] = T[ty];
      let v = values[k]; v = v == null || !isFinite(v) ? inv : Math.max(0, Math.min(inv === 0 ? 0xffffffff : inv - 1, Math.round(v)));
      for (let b = 0; b < size; b++) out.push((v / 2 ** (8 * b)) & 0xff);
    }
    this.push(out);
  };
  Writer.prototype.bytes = function () {
    const size = this.parts.reduce((a, p) => a + p.length, 0);
    const out = new Uint8Array(14 + size + 2); const dv = new DataView(out.buffer);
    out[0] = 14; out[1] = 0x20; dv.setUint16(2, 2132, true); dv.setUint32(4, size, true); out.set([46, 70, 73, 84], 8); // ".FIT"
    dv.setUint16(12, crc16(out.subarray(0, 12)), true);
    let o = 14; for (const p of this.parts) { out.set(p, o); o += p.length; }
    dv.setUint16(o, crc16(out.subarray(0, o)), true);
    return out;
  };

  const avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
  const max = (a) => (a.length ? Math.max(...a) : null);

  function summary(samples) {
    const s = samples || [];
    const vals = (k, keepZero) => s.map((x) => x[k]).filter((v) => v != null && isFinite(v) && (keepZero || v > 0));
    const pw = vals('pw', true), hr = vals('hr'), cad = vals('cad'), spd = vals('spd', true);
    let ascent = 0; for (let i = 1; i < s.length; i++) { const d = (s[i].alt ?? 0) - (s[i - 1].alt ?? 0); if (s[i].alt != null && s[i - 1].alt != null && d > 0) ascent += d; }
    const last = s[s.length - 1] || {};
    return {
      start: s.length ? s[0].t : null, end: s.length ? last.t : null, moving: s.length, // 1 échantillon = 1 s
      dist: last.dist || 0, avgPw: avg(pw), maxPw: max(pw), avgHr: avg(hr), maxHr: max(hr), avgCad: avg(cad),
      avgSpd: avg(spd), maxSpd: max(spd), ascent, hasDist: (last.dist || 0) > 0,
    };
  }

  function encode(opts) {
    const s = (opts.samples || []).slice().sort((a, b) => a.t - b.t);
    if (!s.length) throw new Error('Aucune donnée enregistrée.');
    const sum = summary(s);
    const sub = sum.hasDist ? 58 : 6; // 58 = virtual_activity (parcours virtuel), 6 = indoor_cycling
    const w = new Writer();
    const t0 = ts(sum.start), t1 = ts(sum.end);
    w.write('file_id', { type: 4, manufacturer: 255, product: 0, serial: (opts.serial || Math.floor(Math.random() * 0xfffffff0)) + 1, time_created: t0 });
    w.write('event', { timestamp: t0, event: 0, event_type: 0 }); // timer start
    for (let i = 0; i < s.length; i++) {
      const x = s[i];
      if (i > 0 && x.t - s[i - 1].t > 3000) { // pause de l'hôte
        w.write('event', { timestamp: ts(s[i - 1].t), event: 0, event_type: 4 });
        w.write('event', { timestamp: ts(x.t), event: 0, event_type: 0 });
      }
      w.write('record', {
        timestamp: ts(x.t), power: x.pw, cadence: x.cad, heart_rate: x.hr,
        distance: sum.hasDist && x.dist != null ? x.dist * 100 : null,
        speed: sum.hasDist && x.spd != null ? (x.spd / 3.6) * 1000 : null,
        altitude: x.alt != null ? (x.alt + 500) * 5 : null,
      });
    }
    w.write('event', { timestamp: t1, event: 0, event_type: 4 }); // timer stop_all
    const elapsed = (sum.end - sum.start) / 1000, timer = Math.min(sum.moving, elapsed + 1);
    const common = {
      timestamp: t1, start_time: t0, total_elapsed_time: elapsed * 1000, total_timer_time: timer * 1000,
      total_distance: sum.hasDist ? sum.dist * 100 : null,
      avg_speed: sum.hasDist && sum.avgSpd != null ? (sum.avgSpd / 3.6) * 1000 : null, max_speed: sum.hasDist && sum.maxSpd != null ? (sum.maxSpd / 3.6) * 1000 : null,
      avg_power: sum.avgPw, max_power: sum.maxPw, avg_heart_rate: sum.avgHr, max_heart_rate: sum.maxHr, avg_cadence: sum.avgCad, sport: 2, sub_sport: sub,
    };
    w.write('lap', Object.assign({ event: 9, event_type: 1 }, common));
    w.write('session', Object.assign({ event: 8, event_type: 1, trigger: 0, first_lap_index: 0, num_laps: 1, total_ascent: sum.hasDist ? sum.ascent : null }, common));
    const tz = -new Date(sum.start).getTimezoneOffset() * 60;
    w.write('activity', { timestamp: t1, total_timer_time: timer * 1000, num_sessions: 1, type: 0, event: 26, event_type: 1, local_timestamp: t1 + tz });
    return w.bytes();
  }

  const api = { encode, summary, crc16 };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Fit = api;
})(typeof self !== 'undefined' ? self : this);
