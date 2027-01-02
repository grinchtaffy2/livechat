// Text on the page, skipping code blocks, so restyling stays quick.
window.lcTexts = root => document.createTreeWalker(root, 5, { acceptNode: n => n.nodeType === 1 ? (/^(SCRIPT|STYLE|TEMPLATE|TEXTAREA)$/.test(n.nodeName) || n.id === 'messages' && !n.querySelector('.msg-system') ? 2 : 3) : 1 });
// Page watchers used by the extras below. They are slowed on purpose so they can never freeze a slow computer.
// Add ?safe to the end of the address to switch the watchers off when looking for a problem.
let lastPick = 0;
addEventListener('input', e => { if (e.target.type === 'color') lastPick = Date.now(); }, true);
window.LcWatch = window.LcWatch || class {
  constructor(callback, instant) {
    let waiting = false, records = [], runs = 0, since = Date.now(), quick = 0, quickSince = Date.now();
    let ranAt = 0;
    this.native = new MutationObserver(list => {
      if (/[?&]safe\b/.test(location.search)) return;
      if (instant) {
        if (Date.now() - quickSince > 3000) { quickSince = Date.now(); quick = 0; }
        // Run at once the first time, then at most about 3 times a second, and wait while a colour is being picked.
        const picking = document.activeElement && document.activeElement.type === 'color';
        if (++quick <= 600 && !picking) { ranAt = Date.now(); callback(list, this); this.native.takeRecords(); return; }
      }
      records.push(...list.slice(0, 200));
      if (waiting) return;
      waiting = true;
      if (Date.now() - since > 10000) { since = Date.now(); runs = 0; }
      const run = () => {
        if (document.activeElement && document.activeElement.type === 'color' && Date.now() - lastPick < 600) return setTimeout(run, 600);
        waiting = false; const batch = records; records = []; runs++; ranAt = Date.now(); callback(batch, this);
        if (instant) this.native.takeRecords();
      };
      setTimeout(run, runs > 30 ? 2000 : instant ? 350 : 120);
    });
  }
  observe(target, options) { this.native.observe(target, options); }
  disconnect() { this.native.disconnect(); }
};
/* Grinchtaffy LiveChat - sign-up, log-in and email-code screens that talk to your own server.
   Loaded at the very end of the page, so it replaces the old Firebase versions of these functions. */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const DOMAIN = '@pleasantonusd.net';
  let mode = 'login', busy = false;
  const showErr = t => { const e = $('auth-error'); if (e) e.textContent = t || ''; };

  // Bans are handled by the server now (a banned account is deleted), so the old ban lookups are not needed.
  window.checkBanned = async () => ({ bannedUsername: false, bannedIp: false, bannedDevice: false });

  window.lcAuthMode = function (m) {
    if (busy) return;
    mode = m === 'signup' ? 'signup' : 'login';
    const s = mode === 'signup';
    $('lc-auth-heading').textContent = s ? 'Create your account' : 'Welcome back';
    $('lc-auth-login-tab').setAttribute('aria-pressed', String(!s));
    $('lc-auth-signup-tab').setAttribute('aria-pressed', String(s));
    $('lc-auth-intro').textContent = s ? 'Use your school email. We will send you a 6-digit code to verify it.' : 'Already have an account? Log in below. New here? Choose Create account.';
    $('lc-auth-user-label').textContent = s ? 'Username' : 'Username or email';
    $('auth-username').placeholder = s ? 'Username' : 'Username or email';
    $('lc-email-row').classList.toggle('hidden', !s);
    $('lc-confirm-row').classList.toggle('hidden', !s);
    $('auth-password2').required = s;
    $('auth-password').autocomplete = s ? 'new-password' : 'current-password';
    $('lc-auth-signup-hint').classList.toggle('hidden', !s);
    $('lc-auth-submit').textContent = s ? 'Create account' : 'Log in';
    const sw = $('lc-auth-switch-text');
    sw.replaceChildren(document.createTextNode(s ? 'Already have an account? ' : 'New to LiveChat? '));
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'lc-auth-link'; b.textContent = s ? 'Log in' : 'Create a free account';
    b.onclick = () => window.lcAuthMode(s ? 'login' : 'signup');
    sw.append(b);
    showErr('');
  };

  window.login = async function () {
    const id = $('auth-username').value.trim().toLowerCase(), pw = $('auth-password').value;
    showErr('');
    if (!id || !pw) return showErr('Enter a username or email and password.');
    try { await window.LCAuth.signInWithEmailAndPassword(id, pw); }
    catch (e) {
      showErr(e.status === 429 ? 'Too many attempts. Wait a few minutes and try again.'
        : e.status === 403 ? 'This account has been banned.'
        : e.status ? 'Incorrect username/email or password. New here? Choose Create account instead.'
        : 'Could not reach the server. Check your connection and try again.');
    }
  };

  window.signUp = async function () {
    const username = $('auth-username').value.trim();
    let prefix = $('auth-email-prefix').value.trim().toLowerCase();
    const pw = $('auth-password').value, pw2 = $('auth-password2').value;
    showErr('');
    if (prefix.includes('@')) {                         // they typed the whole address: keep just the first part
      const [a, b] = prefix.split('@');
      if ('@' + b !== DOMAIN) return showErr('Your email must end with ' + DOMAIN);
      prefix = a;
    }
    if (!/^[A-Za-z0-9_-]{2,32}$/.test(username)) return showErr('Username must be 2-32 letters, numbers, _ or -.');
    if (!/^[a-z0-9._+-]{1,64}$/.test(prefix)) return showErr('Type only the first part of your school email, like xx####.');
    if (pw.length < 8) return showErr('Password must be at least 8 characters.');
    if (pw !== pw2) return showErr('The two passwords do not match.');
    try { await window.LCAuth.signUpWithDetails(username, prefix + DOMAIN, pw); }
    catch (e) {
      showErr(e.status ? e.message : 'Could not reach the server. Check your connection and try again.');
    }
  };

  window.lcSubmitAuth = async function () {
    if (busy) return;
    busy = true;
    const btn = $('lc-auth-submit'); btn.disabled = true;
    try { await (mode === 'signup' ? window.signUp() : window.login()); }
    finally { busy = false; btn.disabled = false; }
  };

  // ----- email code screen -----
  let cooldownTimer = null;
  function cooldown() {   // 60 seconds before "Send a new code" works again
    const b = document.querySelector('[onclick="livechatResendVerification()"]');
    if (!b) return;
    let left = 60; clearInterval(cooldownTimer);
    const tick = () => {
      b.disabled = left > 0; b.textContent = left > 0 ? 'Send a new code (' + left + 's)' : 'Send a new code';
      if (left-- <= 0) clearInterval(cooldownTimer);
    };
    tick(); cooldownTimer = setInterval(tick, 1000);
  }
  window.livechatShowEmailVerification = function (user, message) {
    $('livechat-email-hint').textContent = 'We sent a 6-digit code to ' + (user && user.email || 'your school email') + '. Type it below.';
    $('livechat-email-error').textContent = message || '';
    $('livechat-email-modal').classList.remove('hidden');
    cooldown();
    $('auth-screen') && $('auth-screen').classList.add('hidden');
    $('app-screen') && $('app-screen').classList.add('hidden');
    setTimeout(() => { const i = $('lc-verify-code'); if (i) i.focus(); }, 50);
  };
  window.livechatCheckEmailVerification = async function (quiet) {
    if (quiet === true) return;
    const out = $('livechat-email-error'), code = $('lc-verify-code').value.replace(/\D/g, '');
    if (code.length !== 6) { out.style.color = '#dc2626'; out.textContent = 'Type the 6 digits from the email.'; return; }
    try { await window.LCAuth.verifyCode(code); location.reload(); }
    catch (e) { out.style.color = '#dc2626'; out.textContent = e.status ? e.message : 'Could not reach the server. Try again.'; }
  };
  window.livechatResendVerification = async function () {
    const out = $('livechat-email-error');
    try { await window.LCAuth._api('/api/resend', {}); out.style.color = '#15803d'; out.textContent = 'A new code was sent.'; cooldown(); }
    catch (e) { out.style.color = '#dc2626'; out.textContent = e.status ? e.message : 'Could not reach the server.'; }
  };

  // ----- show password checkbox -----
  document.addEventListener('change', ev => {
    if (ev.target && ev.target.id === 'lc-show-pw') {
      const t = ev.target.checked ? 'text' : 'password';
      $('auth-password').type = t; $('auth-password2').type = t;
    }
  });
  window.LCAuth.onAuthStateChanged(u => {
    if (window.__lcNeedReload) { window.__lcNeedReload = false; location.reload(); return; }
    if (!u && window.__lcAuthNotice) { const n = window.__lcAuthNotice; window.__lcAuthNotice = ''; setTimeout(() => showErr(n), 700); }
  });
  window.lcAuthMode('login');
})();

// ----- Owner's ban and mute box -----
window.promptTimedBan = function (uid, username) {
  const toast = m => window.showToast ? window.showToast(m) : alert(m);
  if (!uid) return toast('No account called ' + username + '.');
  const old = document.getElementById('lc-punish'); if (old) old.remove();
  const box = document.createElement('div'); box.id = 'lc-punish';
  box.style.cssText = 'position:fixed;inset:0;z-index:2147483600;background:rgba(0,0,0,.75);display:flex;align-items:center;justify-content:center';
  const radio = (v, t) => '<label style="display:block;margin:4px 0"><input type="radio" name="lcp-kind" value="' + v + '" style="width:auto"> ' + t + '</label>';
  const check = (v, t, on) => '<label style="display:block;margin:4px 0"><input type="checkbox" value="' + v + '" style="width:auto"' + (on ? ' checked' : '') + '> ' + t + '</label>';
  box.innerHTML = '<div style="background:#1e2235;color:#fff;border-radius:12px;padding:18px;width:min(320px,92vw);max-height:92vh;overflow:auto">'
    + '<h3 id="lcp-title" style="margin:0 0 8px"></h3>'
    + radio('ban', 'Ban') + radio('mute', 'Mute') + radio('permban', 'Perm ban') + radio('permmute', 'Perm mute')
    + '<div id="lcp-timer" style="margin:8px 0">Timer: <input id="lcp-num" type="number" min="1" value="60" style="width:80px"> <select id="lcp-unit" style="width:auto"><option value="1">minutes</option><option value="60">hours</option><option value="1440">days</option></select></div>'
    + '<hr>' + check('user', 'User', true) + check('email', 'Email') + check('device', 'Device') + check('ip', 'IP (can block a whole school network)')
    + '<div style="display:flex;justify-content:flex-end;gap:8px;margin-top:12px"><button id="lcp-lift" type="button" style="display:none;margin-right:auto">Unmute</button><button id="lcp-no" type="button">Cancel</button><button id="lcp-go" type="button"></button></div></div>';
  document.body.appendChild(box);
  const q = s => box.querySelector(s), kind = () => q('input[name=lcp-kind]:checked').value;
  q('#lcp-title').textContent = username;
  const show = () => { q('#lcp-timer').style.display = kind().startsWith('perm') ? 'none' : 'block'; q('#lcp-go').textContent = { ban: 'Ban', mute: 'Mute', permban: 'Perm ban', permmute: 'Perm mute' }[kind()]; };
  q('input[value=ban]').checked = true; show();
  box.querySelectorAll('input[name=lcp-kind]').forEach(r => r.onchange = show);
  q('#lcp-no').onclick = () => box.remove();
  q('#lcp-lift').onclick = async () => { try { await window.LCApi('/api/admin/unpunish', { uid }); box.remove(); toast('Bans and mutes removed.'); } catch (e) { toast(e.message); } };
  q('#lcp-go').onclick = async () => {
    const data = { uid, kind: kind(), minutes: Number(q('#lcp-num').value) * Number(q('#lcp-unit').value), types: [...box.querySelectorAll('input[type=checkbox]:checked')].map(c => c.value) };
    const btn = q('#lcp-go'); btn.disabled = true;
    try {
      const p = await window.LCApi('/api/admin/punish', Object.assign({ preview: true }, data));
      if (data.kind === 'permban' && !confirm('Are you sure? This deletes ' + p.names.length + ' account(s): ' + p.names.join(', ') + ', with their messages and servers. This cannot be undone.')) { btn.disabled = false; return; }
      if (data.kind !== 'permban' && p.names.length > 1 && !confirm('This also affects: ' + p.names.join(', ') + '. Continue?')) { btn.disabled = false; return; }
      await window.LCApi('/api/admin/punish', data);
      box.remove(); toast(btn.textContent + ' done.');
    } catch (e) { btn.disabled = false; toast(e.message); }
  };
};

// ----- Server owners and mods: same box, no checkboxes, only this server -----
(function () {
  const originalKick = window.kickMember;
  window.kickMember = function (groupId, uid, ban) {
    if (!ban) return originalKick(groupId, uid, ban);
    const sd = serverData[groupId] || {}, m = (sd.members || {})[uid] || {}, name = m.username || 'this member', role = getMyRole(groupId);
    const isStaff = isAdminAccount();
    if (isStaff && currentUser.uid === window.LC_OWNER_UID) return window.promptTimedBan(uid, name);   // only the site owner gets the checkboxes
    if (isUserAdmin(uid)) return showToast('You cannot ban a Site Admin or the Site Owner.');
    if (!isStaff && !canServerModerate(groupId)) return alert('No permission.');
    if ((!isStaff && sd.owner === uid) || uid === currentUser.uid || uid === window.LC_OWNER_UID) return alert("You can't ban that person.");
    if (!isStaff && role !== 'owner' && role !== 'admin' && (m.role === 'admin' || livechatRoleForMember(groupId, uid)?.canModerate)) return showToast('You cannot ban admins or other moderators.');
    if (!isStaff && role !== 'owner' && m.role === 'admin') return showToast('You cannot ban someone of your own rank.');
    window.promptTimedBan(uid, name);
    const box = document.getElementById('lc-punish'), q = s => box.querySelector(s);
    box.querySelectorAll('input[type=checkbox]').forEach(c => c.parentNode.remove()); q('hr').remove();
    const base = 'groups/' + groupId + '/';
    q('#lcp-lift').style.display = '';
    q('#lcp-lift').onclick = async () => { try { await db.ref(base + 'members/' + uid + '/mutedUntil').remove(); box.remove(); showToast('Unmuted.'); } catch (e) { showToast(e.message); } };
    q('#lcp-go').onclick = async () => {
      const kind = q('input[name=lcp-kind]:checked').value, perm = kind.startsWith('perm');
      const ms = Number(q('#lcp-num').value) * Number(q('#lcp-unit').value) * 60000;
      if (!perm && !(ms > 0)) return showToast('Set the timer.');
      if (perm && !confirm('Are you sure? ' + q('#lcp-go').textContent + ' ' + name + ' in this server?')) return;
      try {
        if (kind.endsWith('mute')) await db.ref(base + 'members/' + uid + '/mutedUntil').set(Date.now() + (perm ? 100 * 365 * 86400000 : ms));
        else {
          await db.ref(base + 'banned/' + uid).set({ username: name, at: Date.now(), until: perm ? null : Date.now() + ms });
          await db.ref(base + 'members/' + uid).remove();
          await Promise.allSettled([db.ref('userGroups/' + uid + '/' + groupId).remove(), db.ref('groupInvites/' + uid + '/' + groupId).remove()]);
        }
        box.remove(); showToast('Done.');
      } catch (e) { showToast('Could not do that: ' + e.message); }
    };
  };
})();

// ----- Login boxes: clicking back into a box puts the cursor after what you typed -----
(function () {
  let fresh = null;   // the box being clicked into (not one you are already typing in)
  const isLogin = el => el && el.tagName === 'INPUT' && (/^auth-/.test(el.id) || el.closest('.lc-email-box'));
  document.addEventListener('pointerdown', e => { fresh = isLogin(e.target) && document.activeElement !== e.target ? e.target : null; }, true);
  document.addEventListener('click', e => {
    const el = e.target;
    if (el !== fresh) return;
    fresh = null;
    if (el.selectionStart !== el.selectionEnd) return;   // you highlighted something, leave it
    // Only jump to the end when the click is in the empty space after the text; otherwise stay where you clicked.
    const c = getComputedStyle(el), pen = document.createElement('canvas').getContext('2d');
    pen.font = c.fontStyle + ' ' + c.fontWeight + ' ' + c.fontSize + ' ' + c.fontFamily;
    const shown = el.type === 'password' ? '\u2022'.repeat(el.value.length) : el.value;
    const textEnd = el.getBoundingClientRect().left + parseFloat(c.borderLeftWidth) + parseFloat(c.paddingLeft) + pen.measureText(shown).width;
    if (e.clientX <= textEnd) return;
    try { el.setSelectionRange(el.value.length, el.value.length); }
    catch (x) { const v = el.value; el.value = ''; el.value = v; }
  }, true);
})();

// ----- Keep saved-password (autofill) boxes the same colour as the others -----
(function () {
  const st = document.createElement('style');
  // Stops the browser's white autofill paint from ever fading in, whatever the theme is.
  st.textContent = 'input:-webkit-autofill,input:-webkit-autofill:hover,input:-webkit-autofill:focus,input:-webkit-autofill:active'
    + '{transition:background-color 600000s 0s,color 600000s 0s!important}';
  document.head.appendChild(st);
})();

// ----- Owner: announce inside every server's chat, with or without your name -----
(function () {
  const first = document.querySelector('.lc-global-announcement-card');
  if (!first) return;
  const card = document.createElement('div');
  card.style.cssText = 'border:1px solid var(--line,#ccc);border-radius:12px;padding:12px;margin-bottom:12px';
  card.innerHTML = '<div style="font-weight:800;margin-bottom:6px">📢 Announce in all servers</div>'
    + '<textarea id="lc-all-text" rows="3" maxlength="1000" placeholder="Type your announcement…" style="display:block;width:100%;box-sizing:border-box"></textarea>'
    + '<label style="display:block;margin:8px 0"><input type="checkbox" id="lc-all-anon" style="width:auto" checked> Anonymous (hide my name)</label>'
    + '<button type="button" id="lc-all-send" class="btn-small" style="width:auto;margin:0;background:#6d28d9;color:#fff">Post in all servers</button>';
  first.insertAdjacentElement('afterend', card);
  const q = id => card.querySelector('#' + id);
  q('lc-all-send').onclick = async () => {
    const text = q('lc-all-text').value.trim(), anon = q('lc-all-anon').checked;
    if (!isAdminAccount() || !text) return;
    const btn = q('lc-all-send'); btn.disabled = true;
    try {
      const ids = Object.keys((await db.ref('groups').once('value')).val() || {});
      if (!ids.length) return showToast('There are no servers yet.');
      if (!confirm('Post this in ' + ids.length + ' server(s)?')) return;
      const results = await Promise.allSettled(ids.map(id => pushChatMessage(id, {
        type: 'system', sysKind: 'announce', text: '📢 ' + text + (anon ? '' : ' — ' + myUsername),
        sender: anon ? 'system' : currentUser.uid, senderName: anon ? 'Grinchtaffy' : myUsername,
        timestamp: firebase.database.ServerValue.TIMESTAMP
      })));
      const failed = results.filter(r => r.status === 'rejected').length;
      if (!failed) q('lc-all-text').value = '';
      showToast(failed ? 'Failed in ' + failed + ' server(s).' : 'Posted in ' + ids.length + ' server(s).');
    } catch (e) { showToast('Could not post: ' + e.message); }
    finally { btn.disabled = false; }
  };
})();

// ----- No background blur: it is heavy for slower Chromebooks -----
(function () {
  const st = document.createElement('style');
  st.textContent = '*,*::before,*::after,*::backdrop{-webkit-backdrop-filter:none!important;backdrop-filter:none!important}';
  document.head.appendChild(st);
})();

// ----- Looks: tour and pop-ups match the theme, Discord-style scroll bars, bottom bars line up -----
(function () {
  const st = document.createElement('style');
  st.textContent = [
    // setup tour: same font and dark colours as the rest
    'body.dark ~ #lc-welcome-tour .lc-tour-card,:root:has(body.dark) #lc-welcome-tour .lc-tour-card{background:#1e2235!important;color:#e7e9f0!important;border-color:#333a55!important}',
    '#lc-welcome-tour,#lc-welcome-tour *{font-family:Inter,system-ui,sans-serif!important}',
    ':root:has(body.dark) #lc-welcome-tour .lc-tour-card :is(h2,p,.lc-tour-topline){color:#e7e9f0!important}',
    ':root:has(body.dark) #lc-welcome-tour :is(.lc-tour-skip,.lc-tour-back){background:#2b3048!important;color:#e7e9f0!important}',
    '#lc-members-toggle{width:auto!important;min-width:0!important;height:36px!important;border-radius:999px!important;padding:0 14px!important;white-space:nowrap}',
    'body.dark #lc-members-toggle{color:#e7e9f0!important}',
    // status window: readable in dark mode
    'body.dark #status-modal .status-choice{background:#232735!important;border-color:#333a55!important}',
    'body.dark #status-modal .status-choice.sel{border-color:#6366f1!important;background:#2d3152!important}',
    'body.dark #status-modal :is(.sc-title,h3,.pe-label){color:#e7e9f0!important}',
    'body.dark #status-modal :is(.sc-sub,p){color:#a7aec2!important}',
    // scroll bars like Discord: thin, rounded, no track
    '*::-webkit-scrollbar{width:8px!important;height:8px!important}',
    '*::-webkit-scrollbar-track,*::-webkit-scrollbar-corner{background:transparent!important}',
    '*::-webkit-scrollbar-thumb{background:#1a1b1e!important;border-radius:8px!important}',
    'body:not(.dark) *::-webkit-scrollbar-thumb{background:#c4c9d4!important}',
    'body.dark *::-webkit-scrollbar-thumb{background:#3a3f55!important}',
    // typing bar and name bar: the same height
    '@media(min-width:769px){#chat-input-area,#lc-account-dock{height:58px!important;min-height:58px!important;box-sizing:border-box!important}',
    '#chat-input-area{padding-top:5px!important;padding-bottom:5px!important}#lc-account-dock{padding-top:7px!important;padding-bottom:7px!important}',
    '#chat-input-area>button{height:38px!important;min-height:0!important}#chat-input-area #message-input{height:40px!important;min-height:0!important;padding-top:0!important;padding-bottom:0!important}}'
  ].join('\n');
  document.head.appendChild(st);
  // Stop "save password?" popping up later: empty the password boxes once you are logged in.
  const app = document.getElementById('app-screen');
  if (app) new LcWatch(() => {
    if (!app.classList.contains('hidden')) setTimeout(() => document.querySelectorAll('#auth-screen input[id*="password"]').forEach(i => { i.value = ''; }), 1500);
  }).observe(app, { attributes: true, attributeFilter: ['class'] });
})();

// ----- Looks pass 2: one-colour sidebar, round buttons, centred gear, dark tour and admin bar -----
(function () {
  const st = document.createElement('style');
  const S = '#sidebar#sidebar';
  st.textContent = [
    'body.dark ' + S + '{background:#1c203a!important}',
    // scrolling part only: no divider lines, no extra colours (the name / My profile dock is not touched)
    S + ' #lc-sidebar-scroll,' + S + ' #lc-sidebar-scroll>:not(button),' + S + ' #lc-classic-widgets,' + S + ' #lc-classic-widgets>div,' + S + ' #admin-server-sidebar-section{background:transparent!important;border-top:0!important;border-bottom:0!important;box-shadow:none!important}',
    // four round buttons left of the typing bar
    '#chat-input-area>button.icon-btn{width:38px!important;min-width:38px!important;height:38px!important;flex:0 0 38px!important;padding:0!important;border-radius:50%!important}',
    '#lc-dock-settings svg{display:block;margin:0}',
    // "skip the tour?" box
    '#lc-welcome-tour .lc-tour-confirm{background:#f4f5ff!important;border-color:#c7cbf5!important}',
    '#lc-welcome-tour .lc-tour-confirm :is(p,strong){color:#1d2454!important}',
    ':root:has(body.dark) #lc-welcome-tour .lc-tour-confirm{background:#262b44!important;border-color:#3a4166!important}',
    ':root:has(body.dark) #lc-welcome-tour .lc-tour-confirm :is(p,strong){color:#e7e9f0!important}',
    ':root:has(body.dark) #lc-welcome-tour .lc-tour-confirm .lc-tour-no{background:#353b5c!important;color:#e7e9f0!important}',
    // admin server top bar in dark mode
    'body.dark #admin-server-mode-bar{background:#141721!important;color:#e7e9f0!important;border-bottom:1px solid #23283a!important}',
    'body.dark #admin-server-mode-bar :is(button:not(.danger),select){background:#2b3048!important;color:#e7e9f0!important;border:1px solid #3a3f55!important}'
  ].join('\n');
  document.head.appendChild(st);
  // A gear that is the same on every side, so the circle sits in the middle.
  const gear = document.querySelector('#lc-dock-settings svg');
  if (gear) gear.innerHTML = '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>';
})();

// ----- Owner screens: centred icons, wider admin panel you can scroll, admin bar follows the theme -----
(function () {
  const st = document.createElement('style');
  st.textContent = [
    '#admin-servers-btn:not(.hidden),#admin-hub-btn:not(.hidden){display:inline-flex!important;align-items:center!important;justify-content:center!important;width:32px!important;height:32px!important;padding:0!important;line-height:1!important;flex:0 0 32px!important}',
    '#admin-modal#admin-modal{align-items:flex-start!important;overflow-y:auto!important}',
    '#admin-modal#admin-modal .choice-card{width:min(960px,96vw)!important;max-width:96vw!important;max-height:none!important;overflow:visible!important;margin:auto!important;flex:0 0 auto}',
    'body:not(.dark) #admin-server-mode-bar{background:#fff!important;color:#1c2030!important;border-bottom:1px solid #dfe3ec!important}',
    'body:not(.dark) #admin-server-mode-bar :is(button:not(.danger),select){background:#eef0f6!important;color:#1c2030!important}'
  ].join('\n');
  document.head.appendChild(st);
})();

// Admin server bar copies the top bar's colours, so it matches every theme. Call icons stay side by side.
(function () {
  const bar = document.getElementById('admin-server-mode-bar'), head = document.getElementById('chat-header');
  const st = document.createElement('style');
  st.textContent = '#chat-header button{white-space:nowrap!important;font-size:13px}';
  document.head.appendChild(st);
  if (!bar || !head) return;
  const match = () => {
    const c = getComputedStyle(head);
    bar.style.setProperty('background', c.backgroundColor, 'important');
    bar.style.setProperty('color', c.color, 'important');
    bar.style.setProperty('border-bottom', c.borderBottomWidth + ' solid ' + c.borderBottomColor, 'important');
  };
  new LcWatch(match).observe(document.body, { attributes: true, attributeFilter: ['class', 'style'] });
  new LcWatch(match).observe(bar, { attributes: true, attributeFilter: ['class'] });
  match();
})();

// ----- Menu stays on screen, profile effects stay in the card, matching gears, simple admin user list -----
(function () {
  const st = document.createElement('style');
  st.textContent = [
    '#lc-dock-settings svg{width:18px!important;height:18px!important;stroke-width:1.6!important}',
    '.server-gear svg{width:18px;height:18px;display:block;margin:auto;stroke-width:1.6}',
    'svg.lc-gear{width:18px;height:18px;display:inline-block;vertical-align:-4px;stroke-width:1.6}',
    '#admin-list .admin-row{cursor:pointer}',
    '#admin-list .admin-row:not(.lc-more)>:not(.admin-av):not(.admin-info){display:none!important}',
    '#admin-list .admin-row:not(.lc-more) .admin-info>:not(.admin-uname){display:none!important}',
    '#lc-user-card{position:fixed;inset:0;z-index:2147483000;background:rgba(0,0,0,.7);display:flex;align-items:center;justify-content:center}',
    '#lc-user-card>div{background:#1e2235;color:#fff;border-radius:12px;padding:18px;width:min(360px,92vw);max-height:92vh;overflow:auto;overflow-wrap:anywhere}',
    '#lc-user-card button{display:block;width:100%;margin:8px 0 0}'
  ].join('\n');
  document.head.appendChild(st);

  const menu = document.getElementById('reaction-menu');   // right-click menu: flip to the other side when there is no room
  if (menu) {
    let mouse = null;
    document.addEventListener('contextmenu', e => { mouse = { x: e.clientX, y: e.clientY }; }, true);
    const fit = () => {
      if (!mouse || menu.classList.contains('hidden')) return;
      const r = menu.getBoundingClientRect(), pad = 8;
      const zoom = r.width / menu.offsetWidth || 1;
      let left = mouse.x + r.width + pad > innerWidth ? mouse.x - r.width : mouse.x;
      let top = mouse.y + r.height + pad > innerHeight ? mouse.y - r.height : mouse.y;
      left = Math.max(pad, left); top = Math.max(pad, top);
      if (Math.abs(left - r.left) > 1) menu.style.left = (parseFloat(menu.style.left || 0) + (left - r.left) / zoom) + 'px';
      if (Math.abs(top - r.top) > 1) menu.style.top = (parseFloat(menu.style.top || 0) + (top - r.top) / zoom) + 'px';
    };
    new LcWatch(fit, true).observe(menu, { attributes: true, attributeFilter: ['class', 'style'] });
  }

  const icon = document.querySelector('#lc-dock-settings svg');   // same gear for server settings
  const gears = () => document.querySelectorAll('.server-gear').forEach(g => {
    if (!icon || g.querySelector('svg')) return;
    const c = icon.cloneNode(true); c.removeAttribute('style'); g.textContent = ''; g.appendChild(c);
  });
  new LcWatch(gears, true).observe(document.body, { childList: true, subtree: true });
  gears();

  const list = document.getElementById('admin-list');   // Admin Hub: click a name to see who it is
  if (list) list.addEventListener('click', async e => {
    const row = e.target.closest('.admin-row');
    if (!row || e.target.closest('button,select,input,a')) return;
    const tag = row.querySelector('[data-site-role-uid]'); if (!tag) return;
    const uid = tag.dataset.siteRoleUid;
    let info; try { info = await window.LCApi('/api/admin/user', { uid }); } catch (x) { return window.showToast(x.message); }
    const old = document.getElementById('lc-user-card'); if (old) old.click();
    const card = document.createElement('div'); card.id = 'lc-user-card';
    const box = card.appendChild(document.createElement('div'));
    const line = (t, strong) => { const p = box.appendChild(document.createElement(strong ? 'h3' : 'p')); p.textContent = t; p.style.margin = '4px 0'; };
    line(info.username, true); line('Email: ' + info.email); line('IP: ' + (info.ip || 'not known'));
    if (info.sameIp.length) line('⚠ Same IP as: ' + info.sameIp.join(', ') + '. An IP ban would affect them too.');
    line('Possible alt accounts (same device):', false);
    line(info.sameDevice.length ? info.sameDevice.join(', ') : 'none found', false);
    const button = (t, fn) => { const b = box.appendChild(document.createElement('button')); b.type = 'button'; b.textContent = t; b.onclick = () => { card.remove(); fn(); }; };
    button('View profile', () => { window.closeAdminHub(); window.openPublicProfile(uid, info.username); });
    // every tool for this person is right here; they go back to the list when the card closes
    const tools = [...row.children].filter(c => !c.matches('.admin-av,.admin-info'));
    const extra = box.appendChild(document.createElement('div')); extra.className = 'lc-tools'; extra.append(...tools);
    extra.querySelectorAll('button').forEach(b => { if (/Delete/.test(b.textContent)) b.classList.add('lc-danger'); });
    const close = () => { row.append(...tools); card.remove(); };
    button('Close', () => {}); box.lastChild.onclick = close;
    box.querySelectorAll('button').forEach(b => { if (b.textContent === 'View profile') b.onclick = () => { close(); window.closeAdminHub(); window.openPublicProfile(uid, info.username); }; });
    card.onclick = ev => { if (ev.target === card) close(); };
    extra.addEventListener('click', ev => { if (ev.target.closest('button')) setTimeout(close, 0); });
    document.body.appendChild(card);
  });
})();

// ----- Profile effects fill the whole screen, even when the page is zoomed -----
(function () {
  const fit = () => {
    const c = document.getElementById('lc-fx-screen');
    if (!c || !c.offsetWidth) return;
    const r = c.getBoundingClientRect(), zoom = r.width / c.offsetWidth || 1;
    if (Math.abs(r.width - innerWidth) < 2 && Math.abs(r.height - innerHeight) < 2) return;
    c.style.setProperty('width', (innerWidth / zoom) + 'px', 'important');
    c.style.setProperty('height', (innerHeight / zoom) + 'px', 'important');
  };
  setInterval(fit, 300);
  addEventListener('resize', fit);
})();

// ----- Every gear emoji becomes the same gear icon as the one by your name -----
(function () {
  const source = document.querySelector('#lc-dock-settings svg');
  if (!source) return;
  const SKIP = '#messages,textarea,input,option,select,script,style,[contenteditable="true"]';   // never touch what people typed
  const GEAR = /\u2699\uFE0F?/;
  const swap = node => {
    const parent = node.parentElement;
    if (!parent || parent.closest(SKIP) || parent.closest('svg')) return;
    let text = node, m;
    while ((m = GEAR.exec(text.nodeValue))) {
      const rest = text.splitText(m.index);
      rest.nodeValue = rest.nodeValue.slice(m[0].length);
      const icon = source.cloneNode(true);
      icon.removeAttribute('style'); icon.setAttribute('class', 'lc-gear');
      rest.parentNode.insertBefore(icon, rest);
      text = rest;
    }
  };
  const scan = root => {
    if (root.nodeType === 3) return swap(root);
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), found = [];
    while (w.nextNode()) if (GEAR.test(w.currentNode.nodeValue)) found.push(w.currentNode);
    found.forEach(swap);
  };
  scan(document.body);
  new LcWatch(list => list.forEach(x => x.type === 'characterData' ? swap(x.target) : x.addedNodes.forEach(n => { if (n.nodeType === 1 || n.nodeType === 3) scan(n); })), true)
    .observe(document.body, { childList: true, subtree: true, characterData: true });
})();

// ----- Bottom links bar: only on the login screen -----
(function () {
  const st = document.createElement('style');
  st.textContent = ':root body:has(#app-screen:not(.hidden)){height:var(--app-height,100dvh)!important}'
    + 'body:has(#app-screen:not(.hidden)) #lc-livechat-legal-footer{display:none!important}';
  document.head.appendChild(st);
})();

// ----- "No messages yet" goes away, server search and drag to reorder, Pause LiveChat -----
(function () {
  const messages = document.getElementById('messages');
  if (messages) new LcWatch(() => {
    if (messages.querySelector('.msg')) messages.querySelectorAll('.chat-empty-state').forEach(e => e.remove());
  }).observe(messages, { childList: true, subtree: true });

  const list = document.getElementById('groups-list');
  if (list) {
    const find = document.createElement('input');
    const other = document.getElementById('sidebar-search');
    find.id = 'lc-server-search'; find.type = 'search'; find.placeholder = 'Search servers…'; find.autocomplete = 'off';
    if (other) find.className = other.className;
    find.style.cssText = 'display:block;width:calc(100% - 22px);box-sizing:border-box;margin:6px 11px;padding:8px 11px;font-size:13px;border-radius:10px;border:1px solid var(--line,#c9d0de);background:var(--lc-light-soft,#f6f8fc);color:inherit';
    const dark = document.createElement('style');
    dark.textContent = 'body.dark #lc-server-search{background:#232735!important;border-color:#333a55!important;color:#e7e9f0!important}';
    document.head.appendChild(dark);
    list.parentNode.insertBefore(find, list);
    const key = () => 'lc:serverOrder:' + (currentUser && currentUser.uid);
    const saved = () => { try { return JSON.parse(localStorage.getItem(key())) || []; } catch (e) { return []; } };
    let dragged = null;
    const items = () => [...list.querySelectorAll(':scope>[data-lc-group]')];
    const arrange = () => {
      const order = saved(), now = items(), rank = e => { const i = order.indexOf(e.dataset.lcGroup); return i < 0 ? 1e6 : i; };
      const want = [...now].sort((a, b) => rank(a) - rank(b));
      if (want.some((e, i) => e !== now[i])) want.forEach(e => list.appendChild(e));
      const q = find.value.trim().toLowerCase();
      items().forEach(e => { e.draggable = !q; e.style.display = !q || e.textContent.toLowerCase().includes(q) ? '' : 'none'; });
    };
    find.oninput = arrange;
    list.addEventListener('dragstart', e => { dragged = e.target.closest('[data-lc-group]'); if (dragged) e.dataTransfer.setData('text/plain', 'server'); });
    list.addEventListener('dragover', e => {
      const over = e.target.closest('[data-lc-group]');
      if (!dragged || !over || over === dragged) return;
      e.preventDefault();
      const r = over.getBoundingClientRect();
      list.insertBefore(dragged, e.clientY > r.top + r.height / 2 ? over.nextSibling : over);
    });
    list.addEventListener('drop', e => e.preventDefault());
    list.addEventListener('dragend', () => {
      if (!dragged) return;
      try { localStorage.setItem(key(), JSON.stringify(items().map(e => e.dataset.lcGroup))); } catch (e) {}
      dragged = null;
    });
    new LcWatch(() => { if (!dragged) arrange(); }).observe(list, { childList: true });
  }

  // Pause: a maintenance screen for everyone except the owner (who keeps a small "reopen" button).
  let watching = null;
  const show = v => {
    let cover = document.getElementById('lc-paused'); if (cover) cover.remove();
    if (!v || !v.on) return;
    cover = document.createElement('div'); cover.id = 'lc-paused';
    if (isAdminAccount()) {
      cover.style.cssText = 'position:fixed;top:8px;left:50%;transform:translateX(-50%);z-index:2147482000;background:#b45309;color:#fff;border-radius:999px;padding:6px 14px;font-weight:700';
      cover.textContent = 'Site is paused for everyone else ';
      const b = cover.appendChild(document.createElement('button')); b.type = 'button'; b.textContent = 'Reopen';
      b.onclick = () => db.ref('appConfig/lcPause').remove().catch(e => showToast(e.message));
    } else {
      cover.style.cssText = 'position:fixed;inset:0;z-index:2147482000;background:#141721;color:#e7e9f0;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:24px;font-family:Inter,system-ui,sans-serif';
      cover.innerHTML = '<div style="font-size:52px">🛠️</div><h2>LiveChat is under maintenance</h2><p>We will be back soon.</p>';
    }
    document.body.appendChild(cover);
  };
  setInterval(() => {
    const id = currentUser && currentUser.uid;
    if (!id || watching === id) return;
    watching = id;
    db.ref('appConfig/lcPause').on('value', s => show(s.val()), () => { watching = null; });
  }, 1000);
  document.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b || b.textContent !== 'Pause LiveChat') return;
    e.preventDefault(); e.stopImmediatePropagation();
    if (confirm('Pause LiveChat for everyone except you?')) db.ref('appConfig/lcPause').set({ on: true }).then(() => { window.closeAdminHub(); showToast('Site paused.'); }).catch(x => showToast(x.message));
  }, true);
})();

// ----- One search style, one scroll in the admin panel, theme checkboxes, panel edges, no jumping menu -----
(function () {
  const st = document.createElement('style');
  st.textContent = [
    'input[type=checkbox],input[type=radio]{color-scheme:light;accent-color:var(--brand,#4f46e5)}',
    'body.dark input[type=checkbox],body.dark input[type=radio]{color-scheme:dark;accent-color:var(--brand,#6366f1)}',
    '#admin-modal#admin-modal .settings-scroll{max-height:none!important;overflow:visible!important}',
    '.lc-note{margin-bottom:12px!important}',
    '#reaction-menu{animation:none!important;transition:none!important}',
    '#lc-original-settings-shortcut{display:none!important}',
    '#sidebar#sidebar input[type=text]{background:var(--lc-field,#282d45)!important}',
    'body:not(.dark) #sidebar#sidebar input[type=text]{background:#f5f8fd!important}'
  ].join('\n');
  document.head.appendChild(st);


  const align = () => {
    const head = document.getElementById('chat-header'), panel = document.getElementById('lc-members-panel');
    const area = document.getElementById('chat-area'), bar = document.getElementById('chat-input-area');
    if (!head || !panel || !area || !bar || !bar.offsetWidth || !panel.offsetWidth || innerWidth < 769) return;
    panel.style.setProperty('top', head.offsetHeight + 'px', 'important');
    const width = area.offsetWidth - bar.offsetWidth;
  };
  setInterval(align, 500);
})();

// ----- Owner is in every server, show-password box, tidy banner buttons, clearer settings icons, server drag, typing check -----
(function () {
  const st = document.createElement('style');
  st.textContent = [
    '#admin-server-sidebar-section{display:none!important}',
    '#cpw-current~button,#cpw-new~button,#cpw-confirm~button{display:none!important}',
    '.lc-showpw{display:flex;align-items:center;gap:8px;margin:8px 0}.lc-showpw input{width:auto!important;margin:0!important}',
    '.lc-banner-box{display:flex!important;flex-direction:column;gap:10px}',
    '.lc-banner-box>button{width:100%!important;margin:0!important;text-align:center!important;justify-content:center}',
    'svg.lc-tab{width:18px;height:18px;vertical-align:-4px;fill:none;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}'
  ].join('\n');
  document.head.appendChild(st);

  const ICONS = {
    '\u2659': '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',                                   // My Account: head and body
    '\u2727': '<path d="M18.4 3.6a2 2 0 0 1 2.8 2.8L12 15.6 8.4 12Z"/><path d="M7 14c-2 0-3 1.5-3 3.5 0 1.2-.6 2-1.5 2.5 3.5 1 7.5 0 7.5-3 0-1.7-1.3-3-3-3Z"/>', // Profiles: paint brush
    '\u2664': '<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4Z"/><path d="M10 21h4"/>'                                  // Notifications: bell
  };
  const decorate = () => {
    const walker = lcTexts(document.body), found = [];
    while (walker.nextNode()) { const t = walker.currentNode; if (ICONS[t.nodeValue.trim()[0]] && !t.parentElement.closest('#messages,textarea,script,style')) found.push(t); }
    found.forEach(t => {
      const glyph = t.nodeValue.trim()[0], holder = document.createElement('span');
      holder.innerHTML = '<svg class="lc-tab" viewBox="0 0 24 24">' + ICONS[glyph] + '</svg>';
      t.nodeValue = t.nodeValue.replace(glyph, '');
      t.parentNode.insertBefore(holder.firstChild, t);
    });
    const first = document.getElementById('cpw-current'), last = document.getElementById('cpw-confirm');
    if (first && last && !document.getElementById('lc-showpw')) {
      const label = document.createElement('label'); label.className = 'lc-showpw';
      label.innerHTML = '<input type="checkbox" id="lc-showpw"> Show passwords';
      (last.closest('.pw-field') || last).insertAdjacentElement('afterend', label);
      label.firstChild.onchange = e => ['cpw-current', 'cpw-new', 'cpw-confirm'].forEach(id => { document.getElementById(id).type = e.target.checked ? 'text' : 'password'; });
    }
    document.querySelectorAll('input[type=color]').forEach(c => { if (/Banner color/.test(c.parentElement.textContent)) c.parentElement.classList.add('lc-banner-box'); });
  };
  let queued = false;
  new LcWatch(() => decorate(), true).observe(document.body, { childList: true, subtree: true });
  decorate();

  // Servers: sort menu. Dragging keeps what you see, moves one server, and switches to Custom order.
  const list = document.getElementById('groups-list');
  if (list) {
    const key = el => ((el.querySelector('.lc-sidebar-name') || el).textContent || '').trim();
    const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) || d; } catch (e) { return d; } };
    const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
    const idOf = el => Object.keys(myGroupsData || {}).find(g => (myGroupsData[g].name || '').trim() === key(el)) || '';
    const size = el => Object.keys(((serverData || {})[idOf(el)] || {}).members || {}).length;
    const pick = document.createElement('select');
    pick.id = 'lc-server-sort';
    pick.innerHTML = '<option value="custom">Custom order</option><option value="az">A to Z</option><option value="za">Z to A</option><option value="new">Newest first</option><option value="old">Oldest first</option><option value="popular">Most members</option>';
    pick.value = read('lc-server-sort2', 'popular');
    list.parentNode.insertBefore(pick, list);
    let drag = null;
    const rows = () => [...list.children].filter(c => c.dataset.gid && !c.classList.contains('lc-copy'));
    // The list asks for its order while it is being drawn, so nothing jumps around afterwards.
    let lockSig = '', locked = [];
    window.lcOrderServers = ids => {
      const order = read('lc-server-order', []), mode = pick.value;
      const known = read('lc-server-names', {});
      ids.forEach(g => { const n = (serverData[g] && serverData[g].name) || known[g] || (myGroupsData[g] || {}).name; if (n) known[g] = n; });   // the real name, remembered for next time
      write('lc-server-names', known);
      const name = g => String((serverData[g] && serverData[g].name) || known[g] || '').replace(/^[^\p{L}\p{N}]+/u, '').trim().toLowerCase();   // emoji and symbols at the start do not count
      const sizes = read('lc-server-sizes', {});
      ids.forEach(g => { const c = Object.keys((serverData[g] || {}).members || {}).length; if (c) sizes[g] = c; });
      write('lc-server-sizes', sizes);
      const size = g => sizes[g] || 0;
      const rank = g => { const n = order.indexOf(g); return n < 0 ? 9999 : n; };
      const by = { custom: (a, b) => rank(a) - rank(b), az: (a, b) => name(a).localeCompare(name(b)), za: (a, b) => name(b).localeCompare(name(a)), new: (a, b) => b.localeCompare(a), old: (a, b) => a.localeCompare(b), popular: (a, b) => size(b) - size(a) };
      // Once sorted, stay put until you add or leave a server, drag one, or change the sort.
      const sig = JSON.stringify([mode, order, [...ids].sort()]);
      if (sig !== lockSig) { lockSig = sig; locked = [...ids].sort(by[mode]); }
      return [...locked];
    };
    // If anything else moves a row, put it back before the screen redraws (not while you are dragging).
    new MutationObserver(() => {
      if (drag && drag.moving) return;
      const now = rows(), have = now.map(r => r.dataset.gid);
      const want = [...have].sort((a, b) => locked.indexOf(a) - locked.indexOf(b));
      if (want.join() !== have.join()) want.forEach(g => list.appendChild(now[have.indexOf(g)]));
    }).observe(list, { childList: true });
    const apply = () => { if (!(drag && drag.moving)) { lockSig = ''; delete list.dataset.lcSig; renderGroupsList(); } };   // same full rebuild a drag does
    // Rebuild once, four seconds after your servers first appear. No repeating timer.
    let watcher = null;
    const firstLoad = () => {
      if (!rows().length) return false;
      if (watcher) watcher.disconnect();
      setTimeout(apply, 4000);
      return true;
    };
    if (!firstLoad()) { watcher = new MutationObserver(firstLoad); watcher.observe(list, { childList: true }); }
    pick.onchange = () => { write('lc-server-sort2', pick.value); apply(); };
    list.addEventListener('dragstart', e => e.preventDefault(), true);
    list.addEventListener('pointerdown', e => {
      const row = rows().find(c => c.contains(e.target));
      if (e.button !== 0 || e.pointerType !== 'mouse' || !row || e.target.closest('.server-gear,button')) return;
      drag = { row, x: e.clientX, y: e.clientY, moving: false };
    });
    document.addEventListener('pointermove', e => {
      if (!drag) return;
      if (!(e.buttons & 1)) return drop();   // the mouse button is not held, so this is not a drag
      if (!drag.moving) {
        if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 6) return;
        const r = drag.row.getBoundingClientRect(), zoom = r.width / drag.row.offsetWidth || 1;
        const copy = drag.row.cloneNode(true), look = getComputedStyle(drag.row);
        copy.classList.add('lc-copy'); copy.style.cssText += ';opacity:1!important;background:' + look.backgroundColor + ' ' + look.backgroundImage + '!important';
        copy.style.cssText += ';position:fixed!important;z-index:2147483000;margin:0!important;pointer-events:none;box-sizing:border-box;width:' + drag.row.offsetWidth + 'px!important;height:' + drag.row.offsetHeight + 'px!important';
        list.appendChild(copy);
        const holder = copy;
        Object.assign(drag, { moving: true, copy, holder, zoom, dx: drag.x - r.left, dy: drag.y - r.top });
        drag.row.classList.add('lc-drop-slot'); drag.was = rows().map(r => r.dataset.gid).join();
      }
      e.preventDefault();
      const place = () => {
        drag.copy.style.left = '0px'; drag.copy.style.top = '0px';
        const zero = drag.copy.getBoundingClientRect();
        drag.copy.style.left = (e.clientX - drag.dx - zero.left) / drag.zoom + 'px';
        drag.copy.style.top = (e.clientY - drag.dy - zero.top) / drag.zoom + 'px';
      };
      place();
      const over = rows().find(c => { const r = c.getBoundingClientRect(); return c !== drag.row && e.clientY >= r.top && e.clientY <= r.bottom; });
      if (over) { const r = over.getBoundingClientRect(); list.insertBefore(drag.row, e.clientY > r.top + r.height / 2 ? over.nextSibling : over); }
    });
    const drop = () => {
      if (!drag) return;
      const d = drag; drag = null;
      if (!d.moving) return;
      d.holder.remove(); d.row.classList.remove('lc-drop-slot');
      // only a real change of position switches you to Custom order
      if (rows().map(r => r.dataset.gid).join() !== d.was) { write('lc-server-order', rows().map(r => r.dataset.gid)); pick.value = 'custom'; write('lc-server-sort2', 'custom'); }
      const stop = ev => { ev.stopPropagation(); ev.preventDefault(); };
      window.addEventListener('click', stop, true); setTimeout(() => window.removeEventListener('click', stop, true), 0);
      apply();
    };
    document.addEventListener('pointerup', drop);
    document.addEventListener('pointercancel', drop);
    if (Object.keys(myGroupsData || {}).length) apply();
  }

  // Typing for 10 minutes without sending: stop the "typing…" note and ask.
  let since = 0, lastKey = 0;
  document.addEventListener('input', e => {
    if (e.target.id !== 'message-input') return;
    const t = Date.now();
    if (!e.target.value) { since = 0; return; }
    if (!since || t - lastKey > 60000) since = t;
    lastKey = t;
  }, true);
  setInterval(() => {
    if (!since || Date.now() - since < 600000 || Date.now() - lastKey > 60000) return;
    since = 0;
    try { db.ref('typing/' + currentChatData.chatId + '/' + currentUser.uid).remove(); } catch (e) {}
    alert('Are you still there?');
  }, 5000);
})();

// ----- One blue everywhere, friend boxes above the friends list, search in Discover -----
(function () {
  const st = document.createElement('style');
  st.textContent = '#sidebar#sidebar button:is(.action-btn,[class*="filter"],[onclick*="FriendRequest"],[onclick*="Filter"]),#chat-input-area .action-btn{background:var(--brand,#4f46e5)!important;color:#fff!important}'
    + '#sidebar#sidebar button[class*="filter"]:not(.active){background:rgba(79,70,229,.25)!important;color:inherit!important}'
    + '#lc-server-sort,#lc-discover-search{width:100%;box-sizing:border-box;margin:6px 0}';
  document.head.appendChild(st);

  const section = title => { const h = [...document.querySelectorAll('#sidebar h4')].find(x => x.textContent.trim().startsWith(title)); return h && h.parentElement; };
  const add = section('Add Friend'), req = section('Friend Requests'), friends = section('Friends List');
  if (add && req && friends) { friends.parentNode.insertBefore(add, friends); friends.parentNode.insertBefore(req, friends); }

  const results = document.getElementById('discover-list');
  if (results) {
    const box = document.createElement('input');
    box.id = 'lc-discover-search'; box.type = 'text'; box.placeholder = 'Search servers…';
    results.parentNode.insertBefore(box, results);
    const filter = () => [...results.children].forEach(c => { c.style.display = c.textContent.toLowerCase().includes(box.value.trim().toLowerCase()) ? '' : 'none'; });
    box.oninput = filter;
    new LcWatch(filter).observe(results, { childList: true });
  }
})();

// ----- Private calls: once a relay is set up on the Pi, calls only go through it -----
(function () {
  let relay = [];
  const load = async () => {
    if (!window.LCApi || !auth.currentUser) return;
    try { relay = ((await window.LCApi('/api/ice')).iceServers || []).filter(x => /^turns?:/.test(String([].concat(x.urls)[0]))); } catch (e) {}
  };
  setInterval(() => { if (!relay.length) load(); }, 15000);
  setInterval(load, 30 * 60000);
  setTimeout(load, 4000);
  const direct = window.getIceConfig;
  window.getIceConfig = function (group) {
    const config = direct(group);
    if (relay.length) { config.iceServers = relay; config.iceTransportPolicy = 'relay'; }
    return config;
  };
})();

// ----- Classic Settings opens inside Settings, as its last row, looking like the other tabs -----
(function () {
  const st = document.createElement('style');
  st.textContent = ':root{--lcx-box:#f2f3f5}:root:has(body.dark){--lcx-box:#232428}'
    + 'body.lc-moving #app-settings-modal{visibility:hidden!important}'
    + '#lc-settings-body .lc-classic-inside{background:transparent!important;border:0!important;box-shadow:none!important;width:100%!important;max-width:100%!important;max-height:none!important;overflow:visible!important;padding:0!important;margin:0!important;color:inherit!important;text-align:left}'
    + '#lc-settings-body .lc-classic-inside :is(h2,h3,h4,label,p,span,div,b){color:inherit!important}'
    + '#lc-settings-body .lc-classic-inside .settings-scroll{max-height:none!important;overflow:visible!important;background:var(--lcx-box)!important;border-radius:8px!important;padding:16px!important;margin:0 0 16px!important}'
    + '#lc-settings-body .lc-classic-inside .set-section{background:var(--lcx-box)!important;border:0!important;border-radius:8px!important;padding:16px!important;margin:0 0 16px!important}'
    + '#lc-settings-body .lc-classic-inside :is(input:not([type=checkbox]):not([type=radio]):not([type=range]),select,textarea){background:rgba(127,127,160,.14)!important;color:inherit!important;border:1px solid rgba(127,127,160,.35)!important}'
    + '#lc-settings-body .lc-classic-inside select option{color:#111}'
    + '#lc-settings-body .lc-classic-inside [onclick*="closeAppSettings"]{display:none!important}';
  document.head.appendChild(st);
  let card = null, home = null;
  const putBack = () => { if (card && home) { card.classList.remove('lc-classic-inside'); home.appendChild(card); } card = home = null; };
  window.addEventListener('click', e => {
    const tab = e.target.closest('#lc-settings-menu button, #lc-settings-close');
    if (!tab || (tab.classList.contains('lc-moved') && /AI/.test(tab.textContent))) return;
    putBack();
    if (tab.dataset.lcTab !== 'advanced') return;
    const modal = document.getElementById('app-settings-modal'), body = document.getElementById('lc-settings-body'), settings = document.getElementById('lc-discord-settings');
    if (!modal || !body || !window.livechatOpenLegacySettings) return;
    e.stopImmediatePropagation(); e.preventDefault();   // the old handler would flash the old pop-up
    document.body.classList.add('lc-moving');
    document.querySelectorAll('#lc-settings-menu button').forEach(b => b.classList.toggle('lc-selected', b === tab));
    const sample = body.querySelector('h1') || body.querySelector('h2');
    const show = () => {
      card = modal.querySelector('.choice-card') || modal.firstElementChild; home = modal;
      if (!card) return;
      card.classList.add('lc-classic-inside');
      const old = card.querySelector('h1,h2,h3');
      if (old && !card.querySelector('.lc-classic-title')) {   // same kind of title as the other tabs
        const title = document.createElement(sample ? sample.tagName : 'h1'); title.className = ((sample && sample.className) || '') + ' lc-classic-title'; title.textContent = 'Classic Settings';
        old.style.display = 'none'; card.prepend(title);
      }
      body.replaceChildren(card);
      modal.classList.add('hidden'); settings.classList.add('lc-show');
      const main = document.getElementById('lc-settings-main'); if (main) main.scrollTop = 0;
      setTimeout(() => document.body.classList.remove('lc-moving'), 100);
    };
    const opened = window.livechatOpenLegacySettings();
    settings.classList.add('lc-show');
    if (opened && opened.then) opened.then(show, show); else show();
  }, true);
})();

// ----- Sidebar tidy-up, owner buttons, matching symbols, settings scroll, drag slot, call bar -----
(function () {
  const st = document.createElement('style');
  st.textContent = [
    '#sidebar#sidebar .header-actions,#sidebar#sidebar #my-status-pill{display:none!important}',
    '#lc-owner-row{display:flex;gap:8px;justify-content:center;margin-top:8px}',
    '#lc-owner-row#lc-owner-row>button:not(.hidden){width:auto!important;height:30px!important;flex:0 0 auto!important;padding:0 12px!important;font-size:12px!important;font-weight:700;color:#fff!important;border:0;border-radius:8px;display:inline-flex!important;align-items:center;gap:6px}',
    '#lc-owner-row #admin-servers-btn{background:#d97706!important}#lc-owner-row #admin-hub-btn{background:#dc2626!important}',
    '#groups-list img,#groups-list [class*="icon"],#groups-list [class*="avatar"],#groups-list [class*="-av"]{border-radius:50%!important}',
    '#sidebar#sidebar #lc-server-sort{background:var(--lc-field,#282d45)!important;color:#e7e9f0!important;border:1px solid #3a3f55!important;border-radius:10px;padding:8px 10px}',
    'body:not(.dark) #sidebar#sidebar #lc-server-sort{background:#f5f8fd!important;color:#1c2030!important;border-color:#c4cfe0!important}',
    '#groups-list .lc-drop-slot{background:rgba(127,127,160,.25)!important;border:1px dashed rgba(127,127,160,.6)!important;border-radius:10px;box-shadow:none!important}',
    '#groups-list .lc-drop-slot>*{visibility:hidden}',
    '#server-call-bar{background:linear-gradient(135deg,#4f46e5,#4338ca)!important}#server-call-bar .scb-join{color:#4338ca!important}',
    '#lc-settings-body :is(.gc-primary,button.gc-primary){background:var(--brand,#4f46e5)!important;color:#fff!important;border:0!important}',
    'svg.lc-sym{width:18px;height:18px;vertical-align:-4px;display:inline-block;fill:none;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}'
  ].join('\n');
  document.head.appendChild(st);

  // Owner: two clear buttons under your name.
  const orange = document.getElementById('admin-servers-btn'), red = document.getElementById('admin-hub-btn'), me = document.getElementById('my-avatar');
  if (orange && red && me) {
    const row = document.createElement('div'); row.id = 'lc-owner-row';
    me.parentElement.insertAdjacentElement('afterend', row);
    row.append(orange, red);
    orange.textContent = 'Owner'; red.textContent = 'Admin Panel';
    orange.title = 'You are the owner'; orange.onclick = () => window.openProfileModal && window.openProfileModal();
  }

  // One style of symbol everywhere in buttons and titles (never in messages or names).
  const P = {
    '\uD83D\uDCDE': '<path d="M5 3h4l2 5-2.5 1.5a11 11 0 0 0 6 6L16 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 5a2 2 0 0 1 2-2Z"/>',
    '\uD83D\uDCF9': '<rect x="3" y="6" width="13" height="12" rx="2"/><path d="m16 10 5-3v10l-5-3"/>',
    '\uD83D\uDCF7': '<path d="M4 7h3l2-3h6l2 3h3v13H4Z"/><circle cx="12" cy="13" r="3.5"/>',
    '\uD83D\uDCCE': '<path d="m20 11-8.5 8.5a5 5 0 0 1-7-7L13 4a3.3 3.3 0 0 1 4.7 4.7L9.2 17a1.7 1.7 0 0 1-2.4-2.4L14.5 7"/>',
    '\uD83C\uDFA4': '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
    '\uD83D\uDD0D': '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
    '\uD83D\uDC65': '<circle cx="9" cy="8" r="3.5"/><path d="M2 20a7 7 0 0 1 14 0M16 5a3.5 3.5 0 0 1 0 7M18 14a7 7 0 0 1 4 6"/>',
    '\uD83C\uDF10': '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18"/>',
    '\uD83E\uDD16': '<rect x="4" y="8" width="16" height="11" rx="3"/><path d="M12 4v4M9 13h.01M15 13h.01"/>',
    '\uD83D\uDDD3': '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M8 3v4M16 3v4"/>',
    '\uD83D\uDDD1': '<path d="M4 7h16M10 3h4M6 7l1 14h10l1-14M10 11v6M14 11v6"/>',
    '\u270F': '<path d="m4 20 4-1L20 7l-3-3L5 16Z"/>',
    '\uD83D\uDCCB': '<rect x="6" y="5" width="12" height="16" rx="2"/><path d="M9 5V3h6v2"/>',
    '\u21A9': '<path d="M9 7 4 12l5 5M4 12h10a6 6 0 0 1 6 6"/>',
    '\uD83D\uDCCC': '<path d="M9 3h6l-1 6 4 4H6l4-4ZM12 13v8"/>',
    '\uD83D\uDEE1': '<path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6Z"/>'
  };
  P['\u2659'] = '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>';
  P['\u2727'] = '<path d="M18.4 3.6a2 2 0 0 1 2.8 2.8L12 15.6 8.4 12ZM7 14c-2 0-3 1.5-3 3.5 0 1.2-.6 2-1.5 2.5 3.5 1 7.5 0 7.5-3 0-1.7-1.3-3-3-3Z"/>';
  P['\u2667'] = P['\uD83D\uDEE1'];   // Privacy & Safety: shield
  P['\u2664'] = '<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4ZM10 21h4"/>';
  P['\u25D0'] = '<circle cx="12" cy="12" r="9"/><path d="M12 3v18a9 9 0 0 0 0-18Z" fill="currentColor"/>';
  P['\u266C'] = '<path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/>';
  P['\u25A6'] = '<rect x="4" y="4" width="7" height="7"/><rect x="13" y="4" width="7" height="7"/><rect x="4" y="13" width="7" height="7"/><rect x="13" y="13" width="7" height="7"/>';
  P['\u2709'] = P['\uD83D\uDCE7'] = P['\uD83D\uDCE8'] = P['\uD83D\uDCE9'] = '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 7 9-7"/>';
  P['\uD83E\uDDE9'] = '<path d="M5 8h4a2.5 2.5 0 1 1 5 0h5v4a2.5 2.5 0 1 1 0 5v3H5Z"/>';
  P['\u2328'] = '<rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10"/>';
  P['\u2694'] = '<path d="M4 4l12 12M20 4 8 16M5 15l4 4M19 15l-4 4"/>';
  P['\u265F'] = '<circle cx="12" cy="6" r="3"/><path d="M9 20h6l-2-9h-2ZM6 21h12"/>';
  P['\uD83D\uDCCA'] = '<path d="M5 20V10M12 20V4M19 20v-7"/>';
  P['\uD83C\uDFAE'] = '<rect x="2" y="8" width="20" height="10" rx="5"/><path d="M7 11v4M5 13h4M16 12h.01M18 14h.01"/>';
  P['\u25B6'] = '<path d="M7 5v14l12-7Z"/>';
  P['\uD83D\uDD14'] = P['\u2664']; P['\uD83D\uDC64'] = P['\u2659']; P['\uD83D\uDCAC'] = '<path d="M4 5h16v11H9l-5 4Z"/>';
  P['\uD83D\uDD12'] = '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>';
  P['\uD83C\uDFA8'] = P['\u2727']; P['\uD83D\uDD0A'] = '<path d="M4 9v6h4l5 4V5L8 9ZM17 9a4 4 0 0 1 0 6"/>';
  P['\uD83C\uDFAD'] = '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>';
  P['\uD83D\uDEAB'] = '<circle cx="12" cy="12" r="9"/><path d="m6 6 12 12"/>';
  P['\u23F1'] = '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l3 2M9 2h6"/>';
  P['\u2705'] = '<path d="m4 12 5 5L20 6"/>';
  P['\uD83D\uDCF8'] = P['\uD83D\uDCF7'];
  P['\uD83D\uDD07'] = '<path d="M4 9v6h4l5 4V5L8 9ZM17 9l5 6M22 9l-5 6"/>';
  P['\uD83D\uDDBC'] = '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 16 5-4 4 3 3-3 6 5"/>';
  P['\uD83D\uDEAA'] = '<path d="M10 4H5v16h5M14 8l5 4-5 4M19 12H9"/>';
  P['\uD83D\uDCBE'] = '<path d="M5 4h11l3 3v13H5ZM8 4v5h7M8 20v-6h8v6"/>';
  const WHERE = 'button,h1,h2,h3,h4,label,[role="button"],#chat-header,.lc-classic-inside,#lc-discord-settings,#app-settings-modal,#lc-grade-side', SKIP = '.msg:not(.msg-system),.msg-container:not(.msg-system),#groups-list,#friends-list,textarea,input,option,select,script,style,svg,#admin-modal';
  const find = new RegExp('(' + Object.keys(P).join('|') + ')\uFE0F?');
  const swap = () => {
    const walker = lcTexts(document.body), found = [];
    while (walker.nextNode()) { const t = walker.currentNode, el = t.parentElement; if (find.test(t.nodeValue) && el && el.closest(WHERE) && !el.closest(SKIP)) found.push(t); }
    found.forEach(node => {
      let t = node, m;
      while ((m = find.exec(t.nodeValue))) {
        const rest = t.splitText(m.index); rest.nodeValue = rest.nodeValue.slice(m[0].length);
        const holder = document.createElement('span'); holder.innerHTML = '<svg class="lc-sym" viewBox="0 0 24 24" aria-hidden="true">' + P[m[1]] + '</svg>';
        rest.parentNode.insertBefore(holder.firstChild, rest); t = rest;
      }
    });
    document.querySelectorAll('#chat-header button').forEach(b => { const two = b.querySelectorAll('svg.lc-sym'); if (two.length > 1 && /call|video|voice/i.test(b.title + b.getAttribute('onclick'))) two[two.length - 1].remove(); });
    // no divider line under the relay recovery setting
    document.querySelectorAll('#lc-settings-body label,#lc-settings-body b,#lc-settings-body strong,#lc-settings-body span,#lc-settings-body div').forEach(e => {
      if (e.childElementCount === 0 && e.textContent.trim() === 'Relayed call recovery window') {
        for (let row = e.parentElement, i = 0; row && i < 3 && row.id !== 'lc-settings-body'; row = row.parentElement, i++) row.style.setProperty('border-bottom', '0', 'important');
      }
    });
  };
  let queued = false;
  const later = () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; swap(); }); } };
  new LcWatch(() => swap(), true).observe(document.body, { childList: true, subtree: true, characterData: true });
  later();

  // Settings: every tab starts at the top; Calendar & Tasks and AI Assistant are part of the menu from the start.
  const extras = () => {
      const menu = document.getElementById('lc-settings-menu');
      if (!menu || menu.querySelector('.lc-moved')) return;
      const last = menu.querySelector('[data-lc-tab="apps"]');
      [['Calendar & Tasks', () => [...document.querySelectorAll('#lc-classic-widgets button')].find(b => /Calendar/.test(b.textContent))],].reverse().forEach(([name, original]) => {
        if (!original()) return;
        const b = document.createElement('button'); b.type = 'button'; b.className = 'lc-moved ' + (last ? last.className.replace('lc-selected', '') : ''); b.textContent = name;
        b.onclick = () => { const o = original(); if (name !== 'AI Assistant') document.getElementById('lc-settings-close').click(); if (o) o.click(); };
        b.insertAdjacentHTML('afterbegin', '<svg class="lc-tab" viewBox="0 0 24 24">' + (name === 'AI Assistant' ? '<rect x="4" y="8" width="16" height="11" rx="3"/><path d="M12 4v4M9 13h.01M15 13h.01"/>' : '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M8 3v4M16 3v4"/>') + '</svg> ');
        if (last) last.insertAdjacentElement('afterend', b); else menu.append(b);
      });
  };
  new LcWatch(extras, true).observe(document.body, { childList: true, subtree: true });
  extras();
  document.addEventListener('click', e => {
    if (e.target.closest('#lc-settings-menu button') || e.target.closest('#lc-dock-settings')) setTimeout(() => {
      const main = document.getElementById('lc-settings-main'); if (main) main.scrollTop = 0;
      const body = document.getElementById('lc-settings-body'); if (body) body.scrollTop = 0;
    }, 0);
  }, true);

  const same = document.createElement('style');   // server search and sort box as wide as everything else
  same.textContent = '#sidebar#sidebar #lc-server-sort,#sidebar#sidebar input[placeholder^="Search servers"]{margin-left:0!important;margin-right:0!important;width:100%!important;max-width:100%!important;box-sizing:border-box!important}';
  document.head.appendChild(same);
})();

// ----- Everything follows the theme (light, dark and the others) -----
(function () {
  const root = document.documentElement;
  const solid = (el, fallback) => { for (; el; el = el.parentElement) { const c = getComputedStyle(el).backgroundColor; if (c && !/rgba\(.*, 0\)|transparent/.test(c)) return c; } return fallback; };
  const colours = () => {
    const dark = document.body.classList.contains('dark') || /theme-(rose|slate)/.test(document.body.className);
    const head = document.getElementById('chat-header'), side = document.getElementById('sidebar');
    const panel = solid(side, dark ? '#1c203a' : '#dce4ef');
    const set = (k, v) => root.style.setProperty(k, v);
    set('--lcx-panel', panel);
    set('--lcx-text', head ? getComputedStyle(head).color : (dark ? '#e7e9f0' : '#1c2030'));
    if (dark) { set('--lcx-text', '#e7e9f0'); set('--lcx-card', 'rgba(255,255,255,.07)'); set('--lcx-line', 'rgba(255,255,255,.14)'); set('--lcx-menu', '#1e2235'); set('--lcx-field', '#232735'); }
    else { set('--lcx-text', '#1c2030'); set('--lcx-card', 'rgba(30,40,90,.07)'); set('--lcx-line', 'rgba(30,40,90,.16)'); set('--lcx-menu', '#ffffff'); set('--lcx-field', '#f5f8fd'); }
  };
  new LcWatch(colours).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  colours();
  const st = document.createElement('style');
  st.textContent = [
    '#chat-header button,#chat-header button svg{color:var(--lcx-text)!important}',
    '#messages .msg-system .sys-body:not(.announce){background:var(--lcx-card)!important;color:var(--lcx-text)!important;border:1px solid var(--lcx-line)!important}',
    '.server-ctx-menu,#lc-sys-menu{background:var(--lcx-menu)!important;color:var(--lcx-text)!important;border:1px solid var(--lcx-line)!important;border-radius:14px!important}',
    '.server-ctx-menu button{color:var(--lcx-text)!important}.server-ctx-menu button:hover{background:var(--lcx-card)!important}',
    '#lc-sys-menu{position:fixed;z-index:2147483000;padding:6px;box-shadow:0 8px 30px rgba(0,0,0,.35)}#lc-sys-menu button{background:transparent!important;color:#e5484d!important;border:0;padding:9px 16px;font-weight:700}',
    '#groups-list .role-badge:not([class*=lc-role-]),.role-badge.admin,.role-badge.owner{background:#d5a12b!important;background-image:none!important;color:#fff!important}',
    'input:-webkit-autofill,input:-webkit-autofill:hover,input:-webkit-autofill:focus{-webkit-box-shadow:0 0 0 1000px var(--lcx-field) inset!important;-webkit-text-fill-color:var(--lcx-text)!important}',
    // settings pages
    '#lc-settings-body button[class*="preview"],#lc-settings-body button[class*="secondary"],#lc-settings-body audio+button{background:var(--lcx-card)!important;color:var(--lcx-text)!important;border:0!important}',
    '#lc-settings-body .lc-settings-row{border-bottom:0!important}',
    '#lc-settings-body .lc-settings-row span,#lc-settings-body .lc-settings-row small{display:block}',
    '#lc-settings-body :is(.lc-device-box,[class*="permission"]){background:var(--lcx-card)!important;color:var(--lcx-text)!important;border:0!important}',
    '#lc-settings-body .lc-classic-inside .set-section{background:var(--lcx-card)!important;border:0!important;border-radius:8px!important;padding:16px!important;margin:0 0 16px!important}',
    '#lc-settings-body .lc-classic-inside :is(label,.set-row,.widget-row,div){border-bottom:0!important;border-top:0!important;text-transform:none!important}',
    '#lc-settings-body .lc-classic-inside :is(small,.set-desc){display:block;opacity:.75;font-weight:400}',
    '#lc-settings-body .lc-hide-row{display:none!important}',
    'body.lc-moving #app-settings-modal{visibility:hidden!important}'
  ].join('\n');
  document.head.appendChild(st);

  window.lcSystemMenu = (at, remove) => {
    document.getElementById('lc-sys-menu')?.remove();
    const owner = (typeof isOwnerAccount === 'function' && isOwnerAccount()) || getMyRole(currentChatData.groupId) === 'owner';
    if (!owner) return;
    const m = document.createElement('div'); m.id = 'lc-sys-menu';
    const b = m.appendChild(document.createElement('button')); b.type = 'button'; b.textContent = 'Delete for everyone';
    b.onclick = () => { m.remove(); remove(); };
    document.body.appendChild(m);
    m.style.left = Math.max(8, Math.min(at.clientX, innerWidth - m.offsetWidth - 8)) + 'px';
    m.style.top = Math.max(8, Math.min(at.clientY, innerHeight - m.offsetHeight - 8)) + 'px';
    setTimeout(() => document.addEventListener('click', () => m.remove(), { once: true }), 0);
  };

  // Member panel lines up at once, "admin" is capitalised, setting descriptions sit under their titles.
  let waiting = false;
  const tidy = () => {
    waiting = false;
    const head = document.getElementById('chat-header'), panel = document.getElementById('lc-members-panel');
    if (head && panel && panel.offsetWidth && innerWidth >= 769) panel.style.setProperty('top', head.offsetHeight + 'px', 'important');
    document.querySelectorAll('#app-screen span,#app-screen div,#app-screen small').forEach(e => {
      if (!e.childElementCount && /[·•]\s*admin\b/.test(e.textContent) && !e.closest('#messages')) e.textContent = e.textContent.replace(/([·•]\s*)admin\b/g, '$1Admin');
    });
    document.querySelectorAll('#lc-settings-body .lc-settings-row').forEach(r => { if (/App switcher shortcut/.test(r.textContent)) r.classList.add('lc-hide-row'); });
    document.querySelectorAll('#lc-settings-body b,#lc-settings-body strong').forEach(e => { if (/recovery (grace|window)/i.test(e.textContent)) e.style.display = 'block'; });
  };
  new LcWatch(() => { if (!waiting) { waiting = true; requestAnimationFrame(tidy); } }).observe(document.getElementById('app-screen'), { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });

  // Classic Settings: no flash of the old pop-up.
  window.addEventListener('click', e => {
    if (!e.target.closest('#lc-settings-menu [data-lc-tab="advanced"]')) return;
    document.body.classList.add('lc-moving');
    setTimeout(() => document.body.classList.remove('lc-moving'), 900);
  }, true);

})();

// ----- Server tag, header buttons -----
(function () {
  const st = document.createElement('style');
  st.textContent = [
    '#chat-header button:hover{background:rgba(127,127,170,.28)!important;color:var(--lcx-text)!important;filter:none!important}',
    '#lc-server-header-tag.lc-tag-adopted{border-color:var(--brand,#4f46e5)!important;box-shadow:none!important;outline:0!important}',
    '#lc-server-header-tag:focus,#lc-server-header-tag:active{outline:0!important;box-shadow:none!important}',
    '#chat-header.lc-settling :is(#lc-server-header-tag,#lc-server-quick-invite){visibility:hidden!important}'
  ].join('\n');
  document.head.appendChild(st);
})();

// ----- Conversation tools and the windows it opens -----
(function () {
  const st = document.createElement('style');
  st.textContent = [
    'dialog:not(#lc-centered-announcement),dialog:not(#lc-centered-announcement)[open]{background:var(--lcx-menu)!important;color:var(--lcx-text)!important;border:1px solid var(--lcx-line)!important;border-radius:14px!important}',
    'dialog:not(#lc-centered-announcement) :is(h1,h2,h3,h4,p,label,span,strong,small,legend){color:var(--lcx-text)!important}',
    'dialog:not(#lc-centered-announcement) :is(input:not([type=checkbox]):not([type=radio]):not([type=range]),select,textarea){background:var(--lcx-field)!important;color:var(--lcx-text)!important;border:1px solid var(--lcx-line)!important;border-radius:8px!important;padding:8px 10px!important;margin:4px 0;box-sizing:border-box}',
    'dialog:not(#lc-centered-announcement) :is(div,section,fieldset,article){background-color:transparent!important;border-color:var(--lcx-line)!important}',
    'dialog:not(#lc-centered-announcement) button{margin:4px 8px 4px 0!important}'
  ].join('\n');
  document.head.appendChild(st);
})();

// ----- White buttons in dark mode get theme colours; tall pop-ups can scroll -----
(function () {
  const fix = () => {
    if (/[?&]safe\b/.test(location.search)) return;
    const dark = document.body.classList.contains('dark') || /theme-(rose|slate)/.test(document.body.className);
    document.querySelectorAll('button').forEach(b => {
      if (!dark || !b.offsetWidth || b.closest('#messages,#lc-discord-settings,#app-settings-modal,#lc-centered-announcement,#livechat-email-modal')) return;
      const c = (getComputedStyle(b).backgroundColor.match(/[\d.]+/g) || []).map(Number);
      if (c.length >= 3 && c[0] > 215 && c[1] > 215 && c[2] > 215 && (c[3] === undefined || c[3] > 0.6)) {
        b.style.setProperty('background', 'rgba(127,127,170,.25)', 'important'); b.style.setProperty('color', '#e7e9f0', 'important');
      }
    });
  };
  document.addEventListener('click', () => { setTimeout(fix, 150); setTimeout(fix, 600); }, true);
})();

// ----- Hover colours, steady icons, readable setting rows, search boxes, grades panel, in-site question -----
(function () {
  const st = document.createElement('style');
  st.textContent = [
    '#chat-input-area button.icon-btn:hover{background:rgba(127,127,170,.28)!important;filter:none!important}',
    '#ai-workspace{z-index:2147483100!important}',
    '#lc-dock-settings,#lc-dock-settings *,#lc-settings-menu button,#lc-settings-menu button *,.server-gear,.server-gear *{transition:none!important;animation:none!important;transform:none!important}',
    '#lc-discord-settings :is(.so-title,.so-sub),#lc-discord-settings .so-info>*,#lc-discord-settings .lc-plus-setting :is(strong,small),#lc-discord-settings .lc-plus-setting span>*{display:block!important}',
    '#lc-discord-settings .so-sub{margin-top:4px}',
    '#sidebar#sidebar #lc-server-sort:focus{outline:0!important;border-color:#6366f1!important;box-shadow:0 0 0 3px rgba(99,102,241,.35)!important}',
    '#sidebar#sidebar #sidebar-search{padding-left:34px!important;background-image:url("data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 viewBox=%270 0 24 24%27 fill=%27none%27 stroke=%27%238b93b0%27 stroke-width=%272%27 stroke-linecap=%27round%27%3E%3Ccircle cx=%2711%27 cy=%2711%27 r=%277%27/%3E%3Cpath d=%27m20 20-4-4%27/%3E%3C/svg%3E")!important;background-repeat:no-repeat!important;background-position:11px 50%!important;background-size:15px!important}',
    '#lc-ask{position:fixed;inset:0;z-index:2147483200;background:rgba(0,0,0,.6);display:flex;align-items:center;justify-content:center}',
    '#lc-ask>div{background:var(--lcx-menu);color:var(--lcx-text);border:1px solid var(--lcx-line);border-radius:14px;padding:20px;width:min(320px,90vw)}',
    '#lc-ask p{margin:0 0 16px;font-weight:700}#lc-ask span{display:flex;justify-content:flex-end;gap:8px}',
    '#lc-ask button{border:0;border-radius:8px;padding:9px 16px;font-weight:700;background:var(--lcx-card);color:var(--lcx-text)}#lc-ask button.lc-yes{background:#dc2626;color:#fff}'
  ].join('\n');
  document.head.appendChild(st);

  window.lcAsk = (question, yesLabel, yes) => {
    document.getElementById('lc-ask')?.remove();
    const back = document.createElement('div'); back.id = 'lc-ask';
    back.innerHTML = '<div><p></p><span><button type="button">Cancel</button><button type="button" class="lc-yes"></button></span></div>';
    back.querySelector('p').textContent = question;
    const [no, ok] = back.querySelectorAll('button'); ok.textContent = yesLabel;
    no.onclick = () => back.remove(); ok.onclick = () => { back.remove(); yes(); };
    back.onclick = e => { if (e.target === back) back.remove(); };
    document.body.appendChild(back);
  };

  const app = document.getElementById('app-screen');
  const align = () => {
    const head = document.getElementById('chat-header'), side = document.getElementById('lc-grade-side');
    if (head && side && side.offsetWidth && innerWidth >= 769) side.style.setProperty('top', head.offsetHeight + 'px', 'important');
  };
  if (app) new LcWatch(align, true).observe(app, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
  addEventListener('resize', align);
})();

// ----- Owner and admin tags, plain server gear, one search box, matching outlines, settings layout, themes -----
(function () {
  const st = document.createElement('style');
  st.textContent = [
    '#groups-list .role-badge.owner{background:#d5a12b!important}#groups-list .role-badge.admin{background:#dc2626!important;color:#fff!important}',
    '#groups-list .server-gear,#groups-list .server-gear:hover{background:transparent!important;border:0!important;box-shadow:none!important}',
    '#sidebar input[placeholder^="Search servers"]{display:none!important}',
    // every box lights up the same way as "Search friends & servers"
    '#sidebar#sidebar :is(input[type=text],select):focus,dialog:not(#lc-centered-announcement) :is(input,textarea,select):focus,#lc-discord-settings :is(input[type=text],input[type=password],textarea,select):focus{outline:0!important;border-color:var(--brand)!important;box-shadow:0 0 0 3px rgba(99,102,241,.3)!important}',
    'body:not(.dark):not(.theme-rose):not(.theme-slate) :is(#sidebar#sidebar,#lc-discord-settings,dialog) :is(input[type=text],input[type=password],textarea,select):focus{border-color:#7871dc!important;box-shadow:0 0 0 3px #b8c9f1!important}',
    '#groups-list .lc-drop-slot,#groups-list .lc-drop-slot:hover{background:rgba(127,127,160,.35)!important;border-color:transparent!important;background-image:none!important}',
    '#groups-list .lc-drop-slot>*{visibility:hidden}',
    '#lc-drag-holder .lc-drop-slot>*{visibility:visible}',
    '#lc-settings-body .lc-classic-inside,#lc-settings-body .lc-classic-inside *{animation:none!important;transition:none!important}',
    '#lc-discord-settings .settings-option{display:block!important;width:100%!important;box-sizing:border-box;writing-mode:horizontal-tb}',
    '#lc-discord-settings .settings-option .so-info{display:block!important;width:100%!important;flex:none!important;min-width:0}',
    '#lc-discord-settings .settings-option .so-info *{white-space:normal!important;writing-mode:horizontal-tb!important}',
    '#lc-discord-settings .settings-option select{display:block;width:100%!important;max-width:100%!important;min-width:0!important;box-sizing:border-box;margin:8px 0 0!important}',
    '#lc-discord-settings .theme-swatch{border:2px solid rgba(127,127,160,.5)!important}',
    '#lc-discord-settings .theme-swatch.sel,.theme-swatch.sel{border:3px solid var(--lcx-text,#fff)!important;box-shadow:0 0 0 4px #6366f1!important}',
    '.theme-swatch.sel::after{content:"\\2713";margin-left:6px;font-weight:900}'
  ].join('\n');
  document.head.appendChild(st);

  // "Search friends & servers" sits under the Servers title, unchanged.
  const search = document.getElementById('sidebar-search'), sort = document.getElementById('lc-server-sort');
  if (search && sort) { const old = search.parentElement; sort.parentNode.insertBefore(search, sort); if (old && !old.children.length) old.style.display = 'none'; }
})();

// ----- No hover wiggle, theme-coloured pictures, neat spacing, dark setting boxes, checkboxes for switches -----
(function () {
  const st = document.createElement('style');
  st.textContent = [
    '#groups-list>*,#groups-list>*:hover{transform:none!important;transition:none!important;animation:none!important}',
'#lc-discord-settings .lc-classic-inside [onclick*="applyFavicon"]{background:var(--brand,#4f46e5)!important;color:#fff!important;border:0!important}',
    '#lc-discord-settings .lc-showpw{display:flex!important;flex-direction:row!important;align-items:center!important;justify-content:flex-start!important;gap:8px;text-align:left;margin:10px 0!important;padding:0!important;text-transform:none!important}',
    '.lc-showpw input{width:16px!important;height:16px!important;min-width:16px;flex:0 0 16px;margin:0!important;padding:0!important}',
    '#lc-settings-body .lc-tile{background:var(--lcx-box)!important;border:0!important;border-radius:8px!important;padding:16px!important;box-sizing:border-box}',
    '#lc-settings-body#lc-settings-body .lc-classic-inside .set-section{background:var(--lcx-box)!important;border:0!important;box-shadow:none!important}',
    '#lc-settings-body#lc-settings-body .lc-classic-inside .settings-scroll .set-section{background:transparent!important}',
    '#lc-settings-body#lc-settings-body .lc-classic-inside .set-section :is(div,label){background-color:transparent!important;border-color:transparent!important;box-shadow:none!important}',
    '#lc-discord-settings#lc-discord-settings .settings-option:has(.toggle){display:flex!important;flex-direction:row;align-items:flex-start;gap:10px}',
    '#lc-discord-settings .settings-option .toggle{order:2;margin-left:auto!important;display:block!important;width:18px!important;height:18px!important;min-width:18px;flex:0 0 18px;margin:2px 0 0!important}',
    '#lc-discord-settings .settings-option .toggle input{opacity:1!important;position:static!important;width:18px!important;height:18px!important;margin:0!important;appearance:auto!important;display:block!important}',
    '#lc-discord-settings .settings-option .toggle .slider{display:none!important}',
    '.theme-swatch .tdot[style*="255, 255, 255"],.theme-swatch .tdot[style*="#fff"]{box-shadow:0 0 0 2px #8b8fa8 inset!important}'
  ].join('\n');
  document.head.appendChild(st);

  const paint = () => {
    const name = document.getElementById('lc-field-displayName');
    if (name) { let column = name.parentElement; if (column && column.parentElement && column.parentElement.id !== 'lc-settings-body' && !column.querySelector('textarea')) column = column.parentElement; if (column && column.id !== 'lc-settings-body') column.classList.add('lc-tile'); }
    document.querySelectorAll('#lc-settings-body h2,#lc-settings-body h3').forEach(h => { if (/server tag/i.test(h.textContent) && h.parentElement.id !== 'lc-settings-body') h.parentElement.classList.add('lc-tile'); });
    const sort = document.getElementById('lc-server-sort'), search = document.getElementById('sidebar-search'), row = document.querySelector('#groups-list .lc-sidebar-name');
    if (sort && search && search.offsetHeight) {
      let item = row; while (item && item.parentElement.id !== 'groups-list') item = item.parentElement;
      const gap = item ? (parseFloat(getComputedStyle(item).marginBottom) || 0) + (parseFloat(getComputedStyle(item).marginTop) || 0) || 6 : 6;
      const set = (el, k, v) => { if (el.style.getPropertyValue(k) !== v) el.style.setProperty(k, v, 'important'); };
      set(sort, 'height', '28px'); set(sort, 'min-height', '28px'); set(sort, 'font-size', '12px'); set(sort, 'border-radius', '8px'); set(sort, 'padding-top', '0px'); set(sort, 'padding-bottom', '0px');
      set(sort, 'margin-top', '0px'); set(sort, 'margin-bottom', gap + 'px'); set(search, 'margin-top', '10px'); set(search, 'margin-bottom', (gap + 6) + 'px');
    }
  };
  new LcWatch(paint, true).observe(document.body, { childList: true, subtree: true });
  setTimeout(paint, 1500);
})();

// ----- No wiggles, centred Send, no faint box round the widgets -----
(function () {
  const st = document.createElement('style');
  st.textContent = [
    '#sidebar .list-item,#sidebar .list-item:hover,#friends-list>*,#friends-list>*:hover{animation:none!important;transform:none!important}',
    '#friends-list>*,#friends-list>*:hover{transition:none!important}',
    '#chat-input-area .action-btn{display:inline-flex!important;align-items:center!important;justify-content:center!important;padding:0 20px!important;line-height:1!important;text-align:center!important}',
    '#lc-settings-body#lc-settings-body #lc-widget-picker{border:0!important;box-shadow:none!important;padding-left:0!important;padding-right:0!important}',
    '#lc-discord-settings .settings-option .so-info{flex:1 1 auto!important;width:auto!important}'
  ].join('\n');
  document.head.appendChild(st);
})();

// ----- Status dots: the same clear colours everywhere -----
(function () {
  const st = document.createElement('style');
  st.textContent = ['online:#31c489', 'idle:#f0b232', 'dnd:#ed4245', 'sleep:#8b5cf6'].map(x => {
    const [name, colour] = x.split(':');
    return '#app-screen#app-screen .lc-presence-dot.lc-' + name + ',#app-screen#app-screen .status-dot.' + name + '{background-color:' + colour + '!important}';
  }).join('');
  document.head.appendChild(st);
})();

// ----- Owner tags use the same gold as the owner crown -----
(function () {
  const st = document.createElement('style');
  st.textContent = '#app-screen#app-screen#app-screen .role-badge.owner,#app-screen#app-screen#app-screen #lc-owner-row #admin-servers-btn{background:#d5a12b!important;background-image:none!important;color:#fff!important}';
  document.head.appendChild(st);
})();

// ----- Classic Settings text: same sizes as the other tabs, small print in light gray -----
(function () {
  const c = '#lc-settings-body#lc-settings-body .lc-classic-inside ';
  const st = document.createElement('style');
  st.textContent = [
    c + ':is(.so-title,label){font-size:14px!important;font-weight:700!important;letter-spacing:0!important}',
    c + '#lc-widget-picker h3{font-size:18px!important;font-weight:700!important}',
    c + ':is(.so-sub,small,#lc-widget-picker p){font-size:12px!important;font-weight:400!important;line-height:1.5;color:#949ba4!important;opacity:1!important}',
    c + ':is(.so-sub,small) *{color:#949ba4!important;font-size:12px!important}',
    'body:not(.dark) ' + c + ':is(.so-sub,small,#lc-widget-picker p),body:not(.dark) ' + c + ':is(.so-sub,small) *{color:#6b7280!important}'
  ].join('\n');
  document.head.appendChild(st);
})();

// ----- User card, gold owner tag, headings, moon and minus on status dots, light themes, X buttons -----
window.LC_GEAR = document.querySelector('#lc-dock-settings svg')?.outerHTML.replace('<svg', '<svg class="lc-gear"') || '';
(function () {
  const st = document.createElement('style');
  const light = 'body:not(.dark):not(.theme-rose):not(.theme-slate)';
  const moon = "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='white'%3E%3Cpath d='M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5Z'/%3E%3C/svg%3E\")";
  st.textContent = [
    '#lc-user-card>div{width:min(420px,94vw)!important;background:var(--lcx-menu)!important;color:var(--lcx-text)!important;border:1px solid var(--lcx-line);padding:22px!important}',
    '#lc-user-card button{border:0!important;border-radius:8px!important;padding:9px 12px!important;font-weight:700}',
    '#lc-user-card .lc-tools{display:flex;flex-wrap:wrap;gap:6px;margin-top:10px}#lc-user-card .lc-tools>*{display:flex;flex-wrap:wrap;gap:6px}#lc-user-card .lc-tools button{width:auto!important;margin:0!important}',
    '#app-screen#app-screen#app-screen .role-badge.owner{border:0!important;box-shadow:none!important;text-shadow:none!important;outline:0!important}',
    '#lc-settings-body#lc-settings-body .lc-classic-inside .set-section{font-size:18px!important;font-weight:700!important;text-transform:none!important;letter-spacing:0!important;background:transparent!important;color:var(--lcx-text)!important;padding:6px 0!important}',
    light + ' #lc-settings-body{--lcx-box:#f2f3f5}',
    light + ' #lc-settings-body .lc-classic-inside .settings-scroll{background:#f2f3f5!important}',
    light + ' dialog:not(#lc-centered-announcement),' + light + ' dialog:not(#lc-centered-announcement)[open]{background:#e9edf5!important}',
    '.server-ctx-menu{background:var(--lcx-menu)!important}.server-ctx-menu button{background:transparent!important}',
    'button.lc-x{position:absolute!important;top:10px;right:10px;width:30px!important;height:30px!important;min-width:0!important;padding:0!important;margin:0!important;border-radius:50%!important;background:var(--lcx-card)!important;color:var(--lcx-text)!important;border:0!important;font-size:18px!important;line-height:1!important}'
  ].join('\n');
  document.head.appendChild(st);
  document.addEventListener('click', () => setTimeout(() => document.querySelectorAll('dialog:not(#lc-centered-announcement)[open] button').forEach(b => {
    if (b.textContent.trim() !== 'Close') return;
    b.textContent = '\u00d7'; b.classList.add('lc-x'); b.setAttribute('aria-label', 'Close');
    const d = b.closest('dialog:not(#lc-centered-announcement)'); if (getComputedStyle(d).position === 'static') d.style.position = 'relative';
  }), 120), true);
})();

// ----- User card buttons: two neat columns -----
(function () {
  const st = document.createElement('style');
  st.textContent = '#lc-user-card .lc-tools{display:grid!important;grid-template-columns:1fr 1fr;gap:8px}#lc-user-card .lc-tools div{display:contents!important}'
    + '#lc-user-card .lc-tools button{width:100%!important;background:var(--lcx-card)!important;background-image:none!important;color:var(--lcx-text)!important;box-shadow:none!important;text-align:center}'
    + '#lc-user-card .lc-tools button[class*="danger"],#lc-user-card .lc-tools button[class*="del"]{background:#b3261e!important;color:#fff!important;grid-column:1/-1}';
  document.head.appendChild(st);
})();

// ----- Sidebars without scroll bars, tag button like the call buttons, same spacing in every theme -----
(function () {
  const st = document.createElement('style');
  const moon = '"\\1F319"';
  st.textContent = [
    '#sidebar,#sidebar *,#lc-members-panel,#lc-members-panel *,#lc-grade-side,#lc-grade-side *{scrollbar-width:none!important}',
    '#sidebar::-webkit-scrollbar,#sidebar ::-webkit-scrollbar,#lc-members-panel::-webkit-scrollbar,#lc-members-panel ::-webkit-scrollbar,#lc-grade-side::-webkit-scrollbar,#lc-grade-side ::-webkit-scrollbar{display:none!important;width:0!important}',
    '#chat-header #lc-server-header-tag{height:36px!important;min-width:36px!important;box-sizing:border-box;border-radius:999px!important;padding:0 12px!important;display:inline-flex;align-items:center;justify-content:center;gap:6px;box-shadow:none!important;outline:0!important}',
    '#chat-header #lc-server-header-tag.hidden{display:none!important}',
    '#chat-header #lc-server-header-tag.lc-tag-adopted{background:var(--lcx-call,rgba(127,127,170,.2))!important;border:1px solid var(--lcx-call-line,transparent)!important;color:var(--lcx-text)!important}',
    '#sidebar#sidebar .sidebar-header{padding:14px 10px!important}',
    '#sidebar#sidebar #sidebar-search{margin-top:10px!important}',
    '#lc-one-tab{position:fixed;inset:0;z-index:2147483600;background:var(--lcx-menu,#1e2235);color:var(--lcx-text,#fff);display:flex;flex-direction:column;gap:14px;align-items:center;justify-content:center;font-weight:700;text-align:center;padding:20px}',
    '#lc-one-tab button{background:var(--brand,#4f46e5);color:#fff;border:0;border-radius:8px;padding:10px 18px;font-weight:700}'
  ].join('\n');
  document.head.appendChild(st);

  // The adopted tag copies the look of the call button, in whatever theme is on.
  const copyCall = () => {
    const call = document.querySelector('#chat-header .call-header-btn:not(#lc-server-header-tag)');
    if (!call || !call.offsetWidth) return;
    const c = getComputedStyle(call), root = document.documentElement.style;
    root.setProperty('--lcx-call', c.backgroundColor); root.setProperty('--lcx-call-line', c.borderTopColor);
  };
  setInterval(copyCall, 1000);
  // The "remove tag" box uses the same background as the tag invite box.
  document.addEventListener('click', () => setTimeout(() => {
    const ask = document.querySelector('#lc-ask>div'), invite = document.querySelector('#lc-adopt-modal>div');
    if (ask && invite) { const c = getComputedStyle(invite); ask.style.background = c.backgroundColor + ' ' + c.backgroundImage; ask.style.color = c.color; }
  }, 30));

  // One open tab per account in this browser: the newest one wins, the old one waits.
  if (!('BroadcastChannel' in window)) return;
  const channel = new BroadcastChannel('lc-one-tab'), me = Math.random().toString(36).slice(2);
  let announced = '';
  const say = () => channel.postMessage({ me, uid: currentUser.uid });
  setInterval(() => {
    const uid = typeof currentUser !== 'undefined' && currentUser ? currentUser.uid : '';
    if (uid && uid !== announced && !document.getElementById('lc-one-tab')) say();
    announced = uid;
  }, 700);
  channel.onmessage = e => {
    if (e.data.me === me || typeof currentUser === 'undefined' || !currentUser || e.data.uid !== currentUser.uid || document.getElementById('lc-one-tab')) return;
    const cover = document.createElement('div'); cover.id = 'lc-one-tab';
    cover.innerHTML = '<div>LiveChat is open in another tab.</div><button type="button">Use it here</button>';
    cover.querySelector('button').onclick = () => location.reload();
    document.body.appendChild(cover);
    try { firebase.database().goOffline(); } catch (x) {}
  };
})();

// ----- No red edge under the Owner tag; sort arrow moved in from the edge -----
(function () {
  const st = document.createElement('style');
  st.textContent = '#app-screen#app-screen#app-screen#app-screen .role-badge.owner{border:0!important;box-shadow:none!important;outline:0!important;background:#d5a12b!important;background-image:none!important}'
    + '#app-screen#app-screen .role-badge.owner::before,#app-screen#app-screen .role-badge.owner::after{box-shadow:none!important;background:transparent!important}'
    + '#sidebar#sidebar#sidebar #lc-server-sort{-webkit-appearance:none;appearance:none;padding-right:30px!important;background-image:url("data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 viewBox=%270 0 24 24%27 fill=%27none%27 stroke=%27%238b93b0%27 stroke-width=%273%27 stroke-linecap=%27round%27%3E%3Cpath d=%27m6 9 6 6 6-6%27/%3E%3C/svg%3E")!important;background-repeat:no-repeat!important;background-position:right 12px center!important;background-size:12px!important}';
  document.head.appendChild(st);
})();

// ----- Search and calls leave the member list alone; light mode for sounds and games; tool buttons react to the mouse -----
(function () {
  const st = document.createElement('style');
  const light = 'body:not(.dark):not(.theme-rose):not(.theme-slate)';
  st.textContent = [
    '@media(min-width:769px){'
      + '#chat-area:is(.lc-show-members,.lc-side-grades) #msg-search-bar,#chat-area:is(.lc-show-members,.lc-side-grades) #msg-search-all-results{margin-right:var(--lcx-panel-w,236px)!important}'
      + 'body:has(#chat-area.lc-show-members) #call-overlay:not(.minimized){right:var(--lcx-panel-w,236px)!important;width:auto!important}}',
    light + ' .lc-audio-settings{background:#f2f3f5!important;border-color:#dfe3ec!important;color:#1c2030!important}',
    light + ' .lc-audio-settings :is(h2,.lc-audio-header,label,span,strong,b){color:#1c2030!important}',
    light + ' .lc-audio-settings .lc-audio-desc{color:#5f6675!important}',
    light + ' .lc-audio-settings .lc-audio-row{border-color:#dfe3ec!important}',
    light + ' .lc-audio-settings :is(select,button){background:#fff!important;color:#1c2030!important;border:1px solid #c7cfde!important}',
    light + ' .games-card{background:#f7f8fb!important;color:#1c2030!important;border-color:#dfe3ec!important}',
    light + ' .games-card :is(header,div,li){background-color:transparent!important;border-color:#dfe3ec!important;color:#1c2030!important}',
    light + ' .games-card :is(h2,h3,h4,p,span,label,strong,small){color:#1c2030!important}',
    light + ' .games-card :is(input,select,textarea){background:#fff!important;color:#1c2030!important;border:1px solid #c7cfde!important}',
    'dialog:not(#lc-centered-announcement) button,.games-card button{transition:filter .15s ease,background-color .15s ease!important}',
    'dialog:not(#lc-centered-announcement) button:hover,.games-card button:hover{filter:brightness(1.18) saturate(1.05)!important}'
  ].join('\n');
  document.head.appendChild(st);

  const measure = () => {
    const panel = document.getElementById('lc-members-panel') , side = document.getElementById('lc-grade-side');
    const open = panel && panel.offsetWidth ? panel : side && side.offsetWidth ? side : null;
    if (open) document.documentElement.style.setProperty('--lcx-panel-w', open.offsetWidth + 'px');
  };
  setInterval(measure, 500);

  // Closing the games menu goes back to the Admin Panel if you opened it from there.
  const games = document.getElementById('games-modal');
  if (games) new MutationObserver(() => {
    if (!games.classList.contains('show') && window.lcGamesFromAdmin) { window.lcGamesFromAdmin = false; window.openAdminHub(); }
  }).observe(games, { attributes: true, attributeFilter: ['class'] });
})();

// ----- Game pictures: symbols as big as the other pictures -----
(function () {
  const st = document.createElement('style');
  st.textContent = '#games-modal .games-card button:not([aria-label="Close"]) div svg.lc-sym{width:30px!important;height:30px!important;color:#fff!important}';
  document.head.appendChild(st);
})();

// ----- Status dots like the status menu, announce box, steady admin tabs, alts list, bars touching -----
(function () {
  const st = document.createElement('style');
  const dot = '#app-screen#app-screen#app-screen .lc-presence-dot';
  const look = { online: ['#34d399', '52,211,153'], idle: ['#f5b301', '245,179,1'], dnd: ['#ef4444', '239,68,68'], sleep: ['#8b5cf6', '139,92,246'], offline: ['#7a8699', '122,134,153'] };
  st.textContent = [
    '#lc-all-text{background:var(--lcx-field,#232735)!important;color:var(--lcx-text,#e7e9f0)!important;border:1px solid var(--lcx-line,#3a3f55)!important;border-radius:8px;padding:10px;font:inherit}',
    '#admin-modal#admin-modal{align-items:flex-start!important;justify-content:center}',
    '#admin-modal#admin-modal .choice-card{margin:12px auto!important;align-self:flex-start!important;min-height:calc(100% - 24px)}',
    '#admin-alts-groups .admin-row{display:flex;align-items:center;gap:10px;padding:10px 4px;cursor:pointer}',
    '.admin-monitor-tag{background:#d5a12b!important;color:#fff!important}'
  ].join('\n');
  document.head.appendChild(st);

  // Alts: a list of names like the Users tab. Clicking one opens the same box, with its possible alts.
  if (typeof renderAdminAlts === 'function') {
    const original = renderAdminAlts;
    window.renderAdminAlts = function () {
      original();
      const box = document.getElementById('admin-alts-groups'); if (!box) return;
      const byDevice = {};
      Object.entries(adminAllUsers || {}).forEach(([uid, u]) => { if (u && u.lastDeviceId) (byDevice[u.lastDeviceId] = byDevice[u.lastDeviceId] || []).push({ uid, name: u.username }); });
      const people = Object.values(byDevice).filter(g => g.length > 1).flat().sort((a, b) => String(a.name).localeCompare(String(b.name)));
      box.textContent = people.length ? '' : 'No possible alt accounts right now.';
      people.forEach(p => {
        const row = box.appendChild(document.createElement('div')); row.className = 'admin-row';
        const av = row.appendChild(document.createElement('div')); av.className = 'admin-av'; av.textContent = String(p.name || '?').charAt(0).toUpperCase();
        const nm = row.appendChild(document.createElement('div')); nm.className = 'admin-uname'; nm.textContent = p.name;
        row.onclick = () => { const tag = document.querySelector('#admin-list [data-site-role-uid="' + CSS.escape(p.uid) + '"]'); if (tag) tag.click(); };
      });
    };
  }

  const touch = document.createElement('style');
  touch.textContent = '@media(min-width:769px){#chat-area.lc-show-members #chat-input-area{margin-right:232px!important}}@media(min-width:769px) and (max-width:1100px){#chat-area.lc-show-members #chat-input-area{margin-right:194px!important}}';
  document.head.appendChild(touch);
})();

// ----- Default pictures in the theme colour, steady windows, tags, AI returns to where you were -----
(function () {
  const st = document.createElement('style');
  st.textContent = [
    '#app-screen .status-dot.lc-member-status{position:absolute!important;right:-1px;bottom:-1px;margin:0!important}',
    '#app-screen#app-screen .role-badge.admin{background:#dc2626!important;background-image:none!important;color:#fff!important;border:0!important}',
    '#app-screen#app-screen .role-badge.owner{background:#d5a12b!important;background-image:none!important;color:#fff!important}',
    '#lc-settings-close,.lc-x,button.lc-x{display:flex!important;align-items:center!important;justify-content:center!important;padding:0!important;line-height:1!important;text-indent:0!important}',
    '.lc-audio-settings .lc-audio-row button{flex:0 0 170px!important;width:170px!important;box-sizing:border-box}.lc-audio-settings .lc-audio-row select{flex:1 1 0!important;min-width:0}',
    '#admin-modal#admin-modal{overflow-y:scroll!important}',
    '#admin-calls>*:nth-child(n+51){display:none!important}',
    '.modal-overlay:has(.settings-tabbar){align-items:flex-start!important}.modal-overlay:has(.settings-tabbar)>*{margin-top:5vh!important}',
    '.settings-tabbar button.active{background:var(--brand,#4f46e5)!important;color:#fff!important}',
    '.modal-overlay:has(#lc-avatar-picker-status){overflow-y:auto!important;align-items:flex-start!important}',
    '.modal-overlay:has(#lc-avatar-picker-status) *{max-height:none!important}.modal-overlay:has(#lc-avatar-picker-status) div{overflow:visible!important}'
  ].join('\n');
  document.head.appendChild(st);

  // AI opened from Settings brings you back to Apps & Connections; from a pinned widget it just closes.
  const ai = document.getElementById('ai-workspace');
  let back = false;
  document.addEventListener('click', e => { if (e.target.closest('#lc-discord-settings') && /AI/.test((e.target.closest('button') || {}).textContent || '')) back = true; }, true);
  if (ai) new MutationObserver(() => {
    if (back && ai.classList.contains('hidden')) { back = false; window.livechatOpenSettings?.('apps'); }
  }).observe(ai, { attributes: true, attributeFilter: ['class'] });

  // Gear icon next to "Settings" in the welcome tour.
  new MutationObserver(() => {
    const title = document.querySelector('#lc-welcome-tour .lc-tour-card h2, #lc-welcome-tour h2');
    if (title && /Settings/.test(title.textContent) && !title.querySelector('svg') && window.LC_GEAR) title.insertAdjacentHTML('beforeend', ' ' + window.LC_GEAR);
  }).observe(document.documentElement, { childList: true, subtree: true });
})();

// ----- Email code window covers the whole screen and sits in the middle -----
(function () {
  const st = document.createElement('style');
  st.textContent = '#livechat-email-modal#livechat-email-modal{position:fixed!important;top:0!important;left:0!important;right:0!important;bottom:0!important;width:auto!important;height:auto!important;max-width:none!important;max-height:none!important;margin:0!important}';
  document.head.appendChild(st);
})();

// ----- Owner and admin tags coloured everywhere, including server settings -----
(function () {
  const st = document.createElement('style');
  st.textContent = 'html body .role-badge.role-badge.admin{background:#dc2626!important;background-image:none!important;color:#fff!important;border:0!important}'
    + 'html body .role-badge.role-badge.owner{background:#d5a12b!important;background-image:none!important;color:#fff!important;border:0!important}';
  document.head.appendChild(st);
})();

// ----- The LiveChat announcement keeps its original blurred background -----
(function () {
  const st = document.createElement('style');
  st.textContent = '#livechat-email-modal#livechat-email-modal>*{border-color:var(--lcx-line)!important;outline:0!important}'
    + '#lc-centered-announcement#lc-centered-announcement::backdrop{-webkit-backdrop-filter:blur(3px)!important;backdrop-filter:blur(3px)!important}';
  document.head.appendChild(st);
})();
