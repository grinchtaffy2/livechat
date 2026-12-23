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
    if (isAdminAccount()) return window.promptTimedBan(uid, name);            // site owner gets the checkboxes
    if (!canServerModerate(groupId)) return alert('No permission.');
    if (sd.owner === uid || uid === currentUser.uid) return alert("You can't ban that person.");
    if (role !== 'owner' && role !== 'admin' && (m.role === 'admin' || livechatRoleForMember(groupId, uid)?.canModerate)) return showToast('You cannot ban admins or other moderators.');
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
  if (app) new MutationObserver(() => {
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
  new MutationObserver(match).observe(document.body, { attributes: true, attributeFilter: ['class', 'style'] });
  new MutationObserver(match).observe(bar, { attributes: true, attributeFilter: ['class'] });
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

  const menu = document.getElementById('reaction-menu');   // right-click menu: keep it on screen
  if (menu) {
    const fit = () => {
      if (menu.classList.contains('hidden')) return;
      const r = menu.getBoundingClientRect(), pad = 8;
      const left = Math.max(pad, Math.min(r.left, document.documentElement.clientWidth - r.width - pad));
      const top = Math.max(pad, Math.min(r.top, document.documentElement.clientHeight - r.height - pad));
      if (Math.abs(left - r.left) > 1) menu.style.left = (parseFloat(menu.style.left) + left - r.left) + 'px';
      if (Math.abs(top - r.top) > 1) menu.style.top = (parseFloat(menu.style.top) + top - r.top) + 'px';
    };
    new MutationObserver(() => setTimeout(fit, 60)).observe(menu, { attributes: true, attributeFilter: ['class', 'style'] });
  }

  const icon = document.querySelector('#lc-dock-settings svg');   // same gear for server settings
  const gears = () => document.querySelectorAll('.server-gear').forEach(g => {
    if (!icon || g.querySelector('svg')) return;
    const c = icon.cloneNode(true); c.removeAttribute('style'); g.textContent = ''; g.appendChild(c);
  });
  new MutationObserver(gears).observe(document.body, { childList: true, subtree: true });
  gears();

  const list = document.getElementById('admin-list');   // Admin Hub: click a name to see who it is
  if (list) list.addEventListener('click', async e => {
    const row = e.target.closest('.admin-row');
    if (!row || e.target.closest('button,select,input,a')) return;
    const tag = row.querySelector('[data-site-role-uid]'); if (!tag) return;
    const uid = tag.dataset.siteRoleUid;
    let info; try { info = await window.LCApi('/api/admin/user', { uid }); } catch (x) { return window.showToast(x.message); }
    const old = document.getElementById('lc-user-card'); if (old) old.remove();
    const card = document.createElement('div'); card.id = 'lc-user-card';
    const box = card.appendChild(document.createElement('div'));
    const line = (t, strong) => { const p = box.appendChild(document.createElement(strong ? 'h3' : 'p')); p.textContent = t; p.style.margin = '4px 0'; };
    line(info.username, true); line('Email: ' + info.email); line('IP: ' + (info.ip || 'not known'));
    if (info.sameIp.length) line('⚠ Same IP as: ' + info.sameIp.join(', ') + '. An IP ban would affect them too.');
    if (info.sameDevice.length) line('⚠ Same device as: ' + info.sameDevice.join(', '));
    const button = (t, fn) => { const b = box.appendChild(document.createElement('button')); b.type = 'button'; b.textContent = t; b.onclick = () => { card.remove(); fn(); }; };
    button('View profile', () => { window.closeAdminHub(); window.openPublicProfile(uid, info.username); });
    button('Ban or mute', () => window.promptTimedBan(uid, info.username));
    button('Remove bans and mutes', () => window.LCApi('/api/admin/unpunish', { uid }).then(() => window.showToast('Bans and mutes removed.')).catch(x => window.showToast(x.message)));
    button('More tools', () => row.classList.add('lc-more'));
    button('Close', () => {});
    card.onclick = ev => { if (ev.target === card) card.remove(); };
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
  new MutationObserver(list => list.forEach(x => x.type === 'characterData' ? swap(x.target) : x.addedNodes.forEach(n => { if (n.nodeType === 1 || n.nodeType === 3) scan(n); })))
    .observe(document.body, { childList: true, subtree: true, characterData: true });
})();

// ----- Bottom links bar: only on the login screen -----
(function () {
  const st = document.createElement('style');
  st.textContent = ':root body:has(#app-screen:not(.hidden)){height:var(--app-height,100dvh)!important}'
    + 'body:has(#app-screen:not(.hidden)) #lc-livechat-legal-footer{display:none!important}';
  document.head.appendChild(st);
})();
