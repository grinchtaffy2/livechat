/* Grinchtaffy Livechat - browser side of the real-time database.
   Gives the website the same database commands it used with Firebase
   (ref, on, once, set, update, push, transaction, onDisconnect, orderByChild, limitToLast ...),
   but talks to your own server. */
(function (root) {
  'use strict';
  const TS = { '.sv': 'timestamp' };
  const ServerValue = { TIMESTAMP: TS, increment: n => ({ '.sv': { increment: n } }) };

  // ---------- helpers ----------
  const isInt = k => /^(0|-?[1-9]\d{0,9})$/.test(k) && Math.abs(Number(k)) <= 2147483647;
  const normPath = p => String(p == null ? '' : p).split('/').filter(Boolean).join('/');
  const joinPath = (a, b) => normPath(a + '/' + b);
  function toFirebaseValue(v) {          // objects with 0,1,2... keys become arrays, like Firebase
    if (v === null || typeof v !== 'object') return v;
    const keys = Object.keys(v);
    const out = {};
    for (const k of keys) out[k] = toFirebaseValue(v[k]);
    if (keys.length && keys.every(k => /^(0|[1-9]\d*)$/.test(k))) {
      const max = Math.max(...keys.map(Number));
      if (max < keys.length * 2) { const arr = []; for (let i = 0; i <= max; i++) arr.push(out[i] === undefined ? null : out[i]); return arr; }
    }
    return out;
  }
  const PUSH = '-0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ_abcdefghijklmnopqrstuvwxyz';
  let lastPushTime = 0, lastRand = [];
  function pushId(now) {
    const dup = now === lastPushTime; lastPushTime = now;
    let id = '', t = now;
    for (let i = 7; i >= 0; i--) { id = PUSH.charAt(t % 64) + id; t = Math.floor(t / 64); }
    if (!dup) { lastRand = []; for (let i = 0; i < 12; i++) lastRand.push(Math.floor(Math.random() * 64)); }
    else { let i; for (i = 11; i >= 0 && lastRand[i] === 63; i--) lastRand[i] = 0; if (i >= 0) lastRand[i]++; }
    for (let i = 0; i < 12; i++) id += PUSH.charAt(lastRand[i]);
    return id;
  }
  function fbError(code, extra) {
    const e = new Error(code + ': ' + (code === 'PERMISSION_DENIED' ? 'Permission denied' : (extra || code)));
    e.code = code; return e;
  }
  const safe = (fn, ...a) => { try { return fn(...a); } catch (e) { console.error(e); } };

  // ---------- snapshot ----------
  class DataSnapshot {
    constructor(ref, value, order) { this.ref = ref; this._v = value === undefined ? null : value; this._o = order; this.key = ref.key; }
    val() { return toFirebaseValue(this._v); }
    exportVal() { return this.val(); }
    toJSON() { return this.val(); }
    exists() { return this._v !== null; }
    hasChildren() { return this._v !== null && typeof this._v === 'object'; }
    numChildren() { return this.hasChildren() ? Object.keys(this._v).length : 0; }
    hasChild(p) { return this._child(p) !== null; }
    getPriority() { return null; }
    _child(p) {
      let o = this._v;
      for (const k of normPath(p).split('/').filter(Boolean)) { if (o && typeof o === 'object') o = o[k]; else return null; }
      return o === undefined ? null : o;
    }
    child(p) { return new DataSnapshot(this.ref.child(p), this._child(p)); }
    forEach(cb) {
      if (!this.hasChildren()) return false;
      const keys = this._o || Object.keys(this._v);
      for (const k of keys) { if (cb(new DataSnapshot(this.ref.child(k), this._v[k])) === true) return true; }
      return false;
    }
  }

  // ---------- connection ----------
  class Connection {
    constructor() {
      this.url = null; this.token = undefined; this.ws = null; this.ready = false; this.connected = false;
      this.queue = []; this.reqs = new Map(); this.subs = new Map(); this.nid = 1; this.rid = 1;
      this.offset = 0; this.infoCbs = new Set(); this.backoff = 1000; this.offline = false; this.timer = null;
    }
    configure(url) { this.url = url; this.connect(); }
    setToken(token) { this.token = token || null; this.retryDenied = true; this._drop(); this.connect(); }
    goOffline() { this.offline = true; this._drop(); }
    goOnline() { this.offline = false; this.connect(); }
    now() { return Date.now() + this.offset; }
    _drop() { clearTimeout(this.timer); if (this.ws) { const w = this.ws; this.ws = null; try { w.close(); } catch (e) {} this._closed(w); } }
    connect() {
      if (!this.url || this.token === undefined || this.offline || this.ws) return;
      let ws;
      try { ws = new (root.WebSocket || globalThis.WebSocket)(this.url); } catch (e) { return this._retry(); }
      this.ws = ws;
      ws.onopen = () => ws.send(JSON.stringify({ t: 'auth', token: this.token }));
      ws.onmessage = ev => { let m; try { m = JSON.parse(ev.data); } catch (e) { return; } this._msg(m); };
      ws.onclose = () => { if (this.ws === ws) { this.ws = null; this._closed(ws); this._retry(); } };
      ws.onerror = () => {};
    }
    _retry() {
      if (this.offline) return;
      clearTimeout(this.timer);
      this.timer = setTimeout(() => this.connect(), this.backoff);
      this.backoff = Math.min(this.backoff * 2, 30000);
    }
    _closed() {
      const was = this.connected;
      this.ready = false; this.connected = false;
      for (const [rid, r] of this.reqs) {
        if (r.retry) continue;                      // reads are sent again after reconnecting
        this.reqs.delete(rid); r.reject(fbError('DISCONNECTED', 'Connection lost'));
      }
      if (was) this._info();
    }
    _info() { for (const cb of this.infoCbs) safe(cb); }
    _msg(m) {
      switch (m.t) {
        case 'authed':
          this.offset = m.time - Date.now(); this.ready = true; this.connected = true; this.backoff = 1000;
          this._info();
          for (const r of this.reqs.values()) if (r.retry && r.sent) this._raw(r.msg);   // reads lost with the old connection
          for (const s of this.subs.values()) { if (s.denied && !this.retryDenied) continue; s.denied = false; s.start(); }
          this.retryDenied = false;
          for (const q of this.queue.splice(0)) { const r = this.reqs.get(q.rid); if (r) r.sent = true; this._raw(q); }
          break;
        case 'autherr': this.token = null; break;
        case 'v': case 'd': { const s = this.subs.get(m.id); if (s) s.apply(m); break; }
        case 'a': { const r = this.reqs.get(m.rid); if (r) { this.reqs.delete(m.rid); r.resolve(m); } break; }
        case 'e': {
          if (m.rid !== undefined) { const r = this.reqs.get(m.rid); if (r) { this.reqs.delete(m.rid); r.reject(fbError(m.code)); } }
          else { const s = this.subs.get(m.id); if (s) { s.denied = true; s.fail(fbError(m.code)); } }
          break;
        }
      }
    }
    _raw(o) { if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(o)); }
    request(msg, retry) {
      return new Promise((resolve, reject) => {
        msg.rid = this.rid++;
        this.reqs.set(msg.rid, { resolve, reject, retry: !!retry, msg, sent: false });
        if (this.ready) { this.reqs.get(msg.rid).sent = true; this._raw(msg); } else this.queue.push(msg);
      });
    }
  }
  const conn = new Connection();

  // ---------- one live listener ----------
  class Listener {
    constructor(query, event, cb, cancel, ctx) {
      this.query = query; this.event = event; this.cb = cb; this.cancel = cancel; this.ctx = ctx;
      this.id = conn.nid++; this.mode = null; this.kids = new Map(); this.order = []; this.leaf = null; this.first = true;
    }
    start() {
      this.mode = null; this.kids = new Map(); this.order = []; this.leaf = null; this.first = true;
      conn._raw({ t: 'sub', id: this.id, path: this.query.path, q: this.query.spec });
    }
    fail(err) { if (this.cancel) safe(this.cancel.bind(this.ctx), err); else console.error('Listener cancelled', this.query.path, err.message); }
    apply(m) {
      const oldKids = new Map(this.kids), oldOrder = this.order;
      if (m.t === 'v') {
        if (m.n) { this.mode = 'n'; this.kids = new Map(); this.order = []; this.leaf = null; }
        else if (m.l !== undefined) { this.mode = 'l'; this.leaf = m.l; this.kids = new Map(); this.order = []; }
        else { this.mode = 'e'; this.kids = new Map(m.e); this.order = m.e.map(e => e[0]); this.leaf = null; }
      } else {
        for (const k of Object.keys(m.c)) this.kids.set(k, m.c[k]);
        for (const k of [...this.kids.keys()]) if (!m.o.includes(k)) this.kids.delete(k);
        this.order = m.o;
      }
      this._fire(oldKids, oldOrder);
      this.first = false;
    }
    _snap() {
      const ref = this.query.ref;
      if (this.mode === 'l') return new DataSnapshot(ref, this.leaf);
      if (this.mode === 'e') { const o = {}; for (const k of this.order) o[k] = this.kids.get(k); return new DataSnapshot(ref, o, this.order); }
      return new DataSnapshot(ref, null);
    }
    _fire(oldKids, oldOrder) {
      const ev = this.event;
      if (ev === 'value') return this._call(this._snap());
      const ref = this.query.ref;
      if (ev === 'child_removed') {
        for (const k of oldOrder) if (!this.kids.has(k)) this._call(new DataSnapshot(ref.child(k), oldKids.get(k)));
      } else if (ev === 'child_added') {
        let prev = null;
        for (const k of this.order) { if (!oldKids.has(k)) this._call(new DataSnapshot(ref.child(k), this.kids.get(k)), prev); prev = k; }
      } else if (ev === 'child_changed') {
        let prev = null;
        for (const k of this.order) { if (oldKids.has(k) && JSON.stringify(oldKids.get(k)) !== JSON.stringify(this.kids.get(k))) this._call(new DataSnapshot(ref.child(k), this.kids.get(k)), prev); prev = k; }
      }
    }
    _call(...a) { safe(this.cb.bind(this.ctx), ...a); }
  }
  const listeners = [];
  const infoValue = path => (path === '.info/connected' ? conn.connected : path === '.info/serverTimeOffset' ? conn.offset : null);

  // ---------- Query / Reference ----------
  class Query {
    constructor(db, path, spec) { this.db = db; this.path = path; this.spec = spec || {}; }
    get ref() { return new Reference(this.db, this.path); }
    _with(patch) { return new Query(this.db, this.path, Object.assign({}, this.spec, patch)); }
    orderByChild(c) { return this._with({ o: 'child', c: normPath(c) }); }
    orderByKey() { return this._with({ o: 'key' }); }
    orderByValue() { return this._with({ o: 'value' }); }
    orderByPriority() { return this._with({ o: 'key' }); }
    limitToLast(n) { return this._with({ ll: n }); }
    limitToFirst(n) { return this._with({ lf: n }); }
    startAt(v, k) { return this._with({ s: { v: v === undefined ? null : v, k } }); }
    startAfter(v, k) { return this._with({ s: { v: v === undefined ? null : v, k } }); }
    endAt(v, k) { return this._with({ e: { v: v === undefined ? null : v, k } }); }
    endBefore(v, k) { return this._with({ e: { v: v === undefined ? null : v, k } }); }
    equalTo(v, k) { return this._with({ s: { v, k }, e: { v, k } }); }
    toString() { return 'lc://' + this.path; }
    isEqual(o) { return !!o && o.path === this.path && JSON.stringify(o.spec) === JSON.stringify(this.spec); }
    _qk() { return JSON.stringify(this.spec); }

    on(event, cb, cancelOrCtx, ctx) {
      let cancel = null;
      if (typeof cancelOrCtx === 'function') cancel = cancelOrCtx; else if (cancelOrCtx && typeof cancelOrCtx === 'object') ctx = cancelOrCtx;
      if (this.path.startsWith('.info')) {
        const fire = () => safe(cb.bind(ctx), new DataSnapshot(this.ref, infoValue(this.path)));
        const L = { query: this, event, cb, info: fire };
        conn.infoCbs.add(fire); listeners.push(L); setTimeout(fire, 0); return cb;
      }
      const L = new Listener(this, event, cb, cancel, ctx);
      listeners.push(L); conn.subs.set(L.id, L);
      if (conn.ready) L.start();
      return cb;
    }
    off(event, cb) {
      for (let i = listeners.length - 1; i >= 0; i--) {
        const L = listeners[i];
        if (L.query.path !== this.path) continue;
        if (Object.keys(this.spec).length && L.query._qk() !== this._qk()) continue;
        if (event && L.event !== event) continue;
        if (cb && L.cb !== cb) continue;
        listeners.splice(i, 1);
        if (L.info) { conn.infoCbs.delete(L.info); continue; }
        conn.subs.delete(L.id);
        conn._raw({ t: 'unsub', id: L.id });
      }
    }
    once(event, cb, failOrCtx, ctx) {
      event = event || 'value';
      let fail = null;
      if (typeof failOrCtx === 'function') fail = failOrCtx; else if (failOrCtx && typeof failOrCtx === 'object') ctx = failOrCtx;
      let p;
      if (this.path.startsWith('.info')) p = Promise.resolve(new DataSnapshot(this.ref, infoValue(this.path)));
      else p = conn.request({ t: 'once', path: this.path, q: this.spec }, true).then(m => {
        const r = m.r;
        if (r.n) return new DataSnapshot(this.ref, null);
        if (r.l !== undefined) return new DataSnapshot(this.ref, r.l);
        const o = {}; for (const [k, v] of r.e) o[k] = v;
        return new DataSnapshot(this.ref, o, r.e.map(e => e[0]));
      });
      if (event !== 'value') p = p.then(s => { let first = null; s.forEach(c => { first = c; return true; }); return first || new DataSnapshot(this.ref.child('_'), null); });
      if (cb) p.then(s => safe(cb.bind(ctx), s), e => { if (fail) safe(fail.bind(ctx), e); });
      return p;
    }
    get() { return this.once('value'); }
  }

  class Reference extends Query {
    constructor(db, path) { super(db, normPath(path), {}); }
    get key() { const p = this.path.split('/'); return this.path ? p[p.length - 1] : null; }
    get parent() { if (!this.path) return null; const p = this.path.split('/'); p.pop(); return new Reference(this.db, p.join('/')); }
    get root() { return new Reference(this.db, ''); }
    get ref() { return this; }
    child(p) { return new Reference(this.db, joinPath(this.path, p)); }
    _done(promise, cb) { if (cb) promise.then(() => safe(cb, null), e => safe(cb, e)); return promise; }
    set(v, cb) { return this._done(conn.request({ t: 'set', path: this.path, v: v === undefined ? null : v }), cb); }
    setWithPriority(v, pr, cb) { return this.set(v, cb); }
    update(v, cb) { return this._done(conn.request({ t: 'update', path: this.path, v }), cb); }
    remove(cb) { return this.set(null, cb); }
    push(v, cb) {
      const child = this.child(pushId(conn.now()));
      const p = v === undefined ? Promise.resolve() : child.set(v, cb);
      const t = Object.create(child);
      t.then = (a, b) => p.then(() => child).then(a, b);
      t.catch = b => p.then(() => child).catch(b);
      return t;
    }
    onDisconnect() {
      const path = this.path, send = (op, v) => conn.request({ t: 'od', op, path, v });
      return { set: v => send('set', v), setWithPriority: v => send('set', v), remove: () => send('remove'), update: v => send('update', v), cancel: () => send('cancel') };
    }
    async transaction(fn, onComplete, applyLocally) {
      try {
        let m = await conn.request({ t: 'once', path: this.path, raw: true }, true);
        for (let tries = 0; tries < 25; tries++) {
          const curRaw = m.raw;
          const cur = curRaw === 'null' || curRaw === undefined ? null : toFirebaseValue(JSON.parse(curRaw));
          const next = fn(cur);
          if (next === undefined) { const snap = new DataSnapshot(this, curRaw === 'null' ? null : JSON.parse(curRaw)); if (onComplete) safe(onComplete, null, false, snap); return { committed: false, snapshot: snap }; }
          const res = await conn.request({ t: 'txn', path: this.path, expect: curRaw, v: next === undefined ? null : next });
          if (res.committed) {
            const m2 = await conn.request({ t: 'once', path: this.path, raw: true }, true);
            const snap = new DataSnapshot(this, m2.raw === 'null' ? null : JSON.parse(m2.raw));
            if (onComplete) safe(onComplete, null, true, snap);
            return { committed: true, snapshot: snap };
          }
          m = { raw: res.cur };
        }
        throw fbError('MAXRETRIES', 'Too many retries');
      } catch (e) { if (onComplete) safe(onComplete, e, false, null); throw e; }
    }
  }

  class Database {
    constructor() { this.app = null; }
    ref(p) { return new Reference(this, typeof p === 'object' && p ? p.path : p); }
    goOffline() { conn.goOffline(); }
    goOnline() { conn.goOnline(); }
  }
  const database = new Database();

  const api = {
    configure: url => conn.configure(url),   // e.g. LCDB.configure('wss://chat.example.com/ws')
    setToken: t => conn.setToken(t),         // call with the login token, or null when signed out
    database: () => database,
    ServerValue, DataSnapshot, Reference, Query,
    _conn: conn,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.LCDB = api;
})(typeof self !== 'undefined' ? self : globalThis);
