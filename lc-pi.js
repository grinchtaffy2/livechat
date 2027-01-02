/* Grinchtaffy LiveChat - connects the website to your own server (replaces Firebase).
   Provides the same "firebase" commands the site already uses, backed by your Pi. */
(function () {
  'use strict';
  const SERVER = String(window.LC_SERVER || '').replace(/\/+$/, '');
  const KEY = 'lc.session.v1', OWNER_KEY = 'lc.owner.v1';
  let token = null, user = null, inited = false, netDown = false;
  const listeners = new Set();
  // "Remember me" unticked: the login lasts only while this tab is open.
  let keep = true;
  const store = t => { try { localStorage.removeItem(KEY); sessionStorage.removeItem(KEY); if (t) (keep ? localStorage : sessionStorage).setItem(KEY, t); } catch (e) {} };
  const load = () => { try { const s = sessionStorage.getItem(KEY); if (s) { keep = false; return s; } return localStorage.getItem(KEY); } catch (e) { return null; } };
  const readRemember = () => { const box = document.getElementById('lc-remember'); keep = box ? box.checked : true; };

  // The site checks "is this the owner?" while it loads, so remember the owner's id from last time.
  try { window.LC_OWNER_UID = localStorage.getItem(OWNER_KEY) || ''; } catch (e) { window.LC_OWNER_UID = ''; }

  function deviceId() {
    const k = 'chatapp.deviceId.v1';
    try {
      let v = localStorage.getItem(k);
      if (!v) { v = (crypto && crypto.randomUUID) ? crypto.randomUUID() : 'dev_' + Date.now().toString(36) + Math.random().toString(36).slice(2); localStorage.setItem(k, v); }
      return v;
    } catch (e) { return 'dev_unknown'; }
  }
  async function api(path, body) {
    const r = await fetch(SERVER + path, {
      method: body !== undefined ? 'POST' : 'GET',
      headers: Object.assign({ 'Content-Type': 'application/json' }, token ? { Authorization: 'Bearer ' + token } : {}),
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    let j = {}; try { j = await r.json(); } catch (e) {}
    if (!r.ok) { const e = new Error(j.error || ('Server error ' + r.status)); e.status = r.status; e.code = 'lc/' + r.status; throw e; }
    return j;
  }
  const emit = () => { for (const cb of [...listeners]) setTimeout(() => { if (listeners.has(cb)) { try { cb(user); } catch (e) { console.error(e); } } }, 0); };
  const noSupport = what => () => Promise.reject(Object.assign(new Error(what + ' is not available yet.'), { code: 'auth/operation-not-allowed' }));

  class LCUser {
    constructor(u) { this._set(u); }
    _set(u) {
      this.uid = u.uid; this.email = u.email; this.emailVerified = !!u.emailVerified; this.displayName = u.username;
      this.isAnonymous = false; this.isOwner = !!u.isOwner; this.providerData = [{ providerId: 'password' }]; this.phoneNumber = null; this.photoURL = null;
    }
    // The site hands this value to some third-party helper services. Never give them the real login token.
    getIdToken() { return Promise.resolve('lc-not-a-real-token'); }
    getIdTokenResult() { return Promise.resolve({ token: 'lc-not-a-real-token', claims: {} }); }
    reload() { return api('/api/me').then(j => { this._set(j.user); }); }
    updateProfile() { return Promise.resolve(); }
    sendEmailVerification() { return api('/api/resend', {}); }
    delete() { return noSupport('Deleting an account here')(); }
    verifyBeforeUpdateEmail() { return noSupport('Changing email')(); }
    updatePassword() { return noSupport('Changing password')(); }
    reauthenticateWithCredential() { return noSupport('Re-checking your password')(); }
    unlink() { return noSupport('Linked accounts')(); }
    linkWithPopup() { return noSupport('Linked accounts')(); }
  }

  function setSession(j) {
    token = j.token; store(token);
    user = new LCUser(j.user);
    if (j.user.isOwner) { try { if (localStorage.getItem(OWNER_KEY) !== j.user.uid) { localStorage.setItem(OWNER_KEY, j.user.uid); window.__lcNeedReload = true; } } catch (e) {} }
    window.LCDB.setToken(token);
    emit();
    return { user };
  }
  function clearSession(message) {
    token = null; user = null; store(null);
    window.LCDB.setToken(null);
    if (message) window.__lcAuthNotice = message;
    emit();
  }

  // Shown only when one email and password fit more than one account.
  function pickAccount(names) {
    return new Promise((resolve, reject) => {
      const back = document.createElement('div');
      back.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:rgba(0,0,0,.65);display:flex;align-items:center;justify-content:center;padding:16px';
      const card = back.appendChild(document.createElement('div'));
      card.style.cssText = 'background:#fff;color:#16181d;border-radius:14px;padding:18px;width:280px;max-height:80vh;overflow:auto;text-align:center';
      card.appendChild(document.createElement('b')).textContent = 'Which account?';
      const add = (label, fn) => { const b = card.appendChild(document.createElement('button')); b.type = 'button'; b.textContent = label; b.style.cssText = 'display:block;width:100%;margin:10px 0 0;padding:10px;border-radius:10px;border:1px solid #c9ced8;background:#f3f5f9;color:#16181d;cursor:pointer'; b.onclick = () => { back.remove(); fn(); }; };
      names.forEach(n => add(n, () => resolve(n)));
      add('Cancel', () => reject(new Error('Login cancelled.')));
      document.body.appendChild(back);
    });
  }

  function forgotPassword() {
    const back = document.body.appendChild(document.createElement('div'));
    back.style.cssText = 'position:fixed;inset:0;z-index:2147483646;background:rgba(0,0,0,.65);display:flex;align-items:center;justify-content:center;padding:16px';
    const card = back.appendChild(document.createElement('div'));
    card.style.cssText = 'background:#fff;color:#16181d;border-radius:14px;padding:18px;width:290px;max-height:85vh;overflow:auto;text-align:center';
    const add = (tag, props, css) => { const el = card.appendChild(Object.assign(document.createElement(tag), props)); el.style.cssText = 'display:block;width:100%;box-sizing:border-box;margin:10px 0 0;' + (css || ''); return el; };
    const look = 'padding:10px;border-radius:10px;border:1px solid #c9ced8;background:#fff;color:#16181d';
    add('b', { textContent: 'Reset your password' });
    const email = add('input', { type: 'text', placeholder: 'School email' }, look);
    const send = add('button', { type: 'button', textContent: 'Email me a code' }, look + ';cursor:pointer');
    const code = add('input', { type: 'text', placeholder: '6-digit code', autocomplete: 'one-time-code' }, look);
    const pass = add('input', { type: 'password', placeholder: 'New password (8+ characters)', autocomplete: 'new-password' }, look);
    const save = add('button', { type: 'button', textContent: 'Change password' }, look + ';cursor:pointer');
    const note = add('div', {}, 'font-size:13px');
    add('button', { type: 'button', textContent: 'Close', onclick: () => back.remove() }, look + ';cursor:pointer');
    send.onclick = () => api('/api/forgot', { email: email.value }).then(() => { note.textContent = 'If that email has an account, a code is on its way. It works for 15 minutes.'; }).catch(e => { note.textContent = e.message; });
    const reset = username => api('/api/reset', { email: email.value, code: code.value, password: pass.value, username });
    save.onclick = () => reset().then(j => j.choose ? pickAccount(j.choose).then(reset) : j)
      .then(j => { note.textContent = 'Password changed. Log in as ' + j.username + '.'; code.value = pass.value = ''; })
      .catch(e => { note.textContent = e.message; });
  }
  document.addEventListener('DOMContentLoaded', addLoginExtras);
  function addLoginExtras() {
    const show = document.getElementById('lc-show-pw');
    if (!show || document.getElementById('lc-remember')) return;
    const label = document.createElement('label'); label.className = 'lc-show-pw';
    const box = document.createElement('input'); box.type = 'checkbox'; box.id = 'lc-remember';
    label.append(box, ' Remember me');
    const link = document.createElement('a'); link.href = '#'; link.textContent = 'Forgot password?';
    link.style.cssText = 'display:block;font-size:13px;margin:0 0 10px';
    link.onclick = e => { e.preventDefault(); forgotPassword(); };
    show.closest('label').after(label, link);
  }
  if (document.readyState !== 'loading') addLoginExtras();

  const auth = {
    get currentUser() { return user; },
    languageCode: null, useDeviceLanguage() {},
    setPersistence() { return Promise.resolve(); },
    onAuthStateChanged(cb) { listeners.add(cb); if (inited) setTimeout(() => { if (listeners.has(cb)) cb(user); }, 0); return () => listeners.delete(cb); },
    onIdTokenChanged(cb) { return auth.onAuthStateChanged(cb); },
    signInWithEmailAndPassword(identity, password) {
      readRemember();
      const login = name => api('/api/login', { username: name, password, deviceId: deviceId() });
      return login(identity).then(j => j.choose ? pickAccount(j.choose).then(login) : j).then(setSession);
    },
    signUpWithDetails(username, email, password) {
      readRemember();
      return api('/api/signup', { username, email, password, deviceId: deviceId() }).then(setSession);
    },
    createUserWithEmailAndPassword: noSupport('Creating accounts this way'),
    signOut() {
      const had = token;
      const p = had ? api('/api/logout', {}).catch(() => {}) : Promise.resolve();
      return p.then(() => clearSession());
    },
    sendPasswordResetEmail: noSupport('Password reset'), confirmPasswordReset: noSupport('Password reset'),
    verifyPasswordResetCode: noSupport('Password reset'), applyActionCode: noSupport('That link'),
    signInWithPopup: noSupport('Google sign-in'), signInWithCustomToken: noSupport('Sign-in as another user'),
    verifyCode(code) { return api('/api/verify', { code }).then(() => { if (user) user.emailVerified = true; }); },
    _api: api, _deviceId: deviceId,
  };

  const db = window.LCDB.database();
  const fb = {
    initializeApp() { return {}; }, apps: [{}], app() { return { database: () => db, auth: () => auth }; },
    auth: Object.assign(() => auth, { EmailAuthProvider: { credential: (e, p) => ({ email: e, password: p }) }, GoogleAuthProvider: function () {} }),
    database: Object.assign(() => db, { ServerValue: window.LCDB.ServerValue }),
    appCheck: Object.assign(() => ({ activate() {} }), { ReCaptchaEnterpriseProvider: function () {} }),
    messaging: Object.assign(() => ({ getToken: () => Promise.reject(new Error('Push notifications are not available.')), deleteToken: () => Promise.resolve() }), { isSupported: () => false }),
  };
  window.firebase = fb;
  window.LCAuth = auth;
  window.LCApi = api;

  window.LCDB.configure(SERVER.replace(/^http/, 'ws') + '/ws');
  async function init() {
    token = load();
    if (token) {
      try { const j = await api('/api/me'); user = new LCUser(j.user); window.LCDB.setToken(token); }
      catch (e) {
        if (e.status === 401 || e.status === 403) { token = null; store(null); if (e.status === 403) window.__lcAuthNotice = 'This account has been banned.'; }
        else { netDown = true; }
        user = null; window.LCDB.setToken(null);
      }
    } else window.LCDB.setToken(null);
    inited = true; emit();
    if (netDown) { const retry = setInterval(async () => { try { const j = await api('/api/me'); user = new LCUser(j.user); netDown = false; clearInterval(retry); window.LCDB.setToken(token); emit(); } catch (e) { if (e.status) { clearInterval(retry); } } }, 5000); }
    // Keep the owner id fresh for next time, and notice bans quickly.
    api('/api/config').then(c => { try { if (c.ownerUid) window.LC_OWNER_UID = c.ownerUid; if (c.ownerUid) localStorage.setItem(OWNER_KEY, c.ownerUid); } catch (e) {} }).catch(() => {});
    setInterval(() => {
      if (!token || !user) return;
      api('/api/me').then(j => user && user._set(j.user)).catch(e => { if (e.status === 401 || e.status === 403) clearSession(e.status === 403 ? 'This account has been banned.' : 'You were signed out.'); });
    }, 30000);
  }
  init();
})();
