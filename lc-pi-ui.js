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
    const username = $('auth-username').value.trim().toLowerCase();
    let prefix = $('auth-email-prefix').value.trim().toLowerCase();
    const pw = $('auth-password').value, pw2 = $('auth-password2').value;
    showErr('');
    if (prefix.includes('@')) {                         // they typed the whole address: keep just the first part
      const [a, b] = prefix.split('@');
      if ('@' + b !== DOMAIN) return showErr('Your email must end with ' + DOMAIN);
      prefix = a;
    }
    if (!/^[a-z0-9_-]{2,32}$/.test(username)) return showErr('Username must be 2-32 letters, numbers, _ or -.');
    if (!/^[a-z0-9._+-]{1,64}$/.test(prefix)) return showErr('Type only the first part of your school email, like jk4860.');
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
  window.livechatShowEmailVerification = function (user, message) {
    $('livechat-email-hint').textContent = 'We sent a 6-digit code to ' + (user && user.email || 'your school email') + '. Type it below.';
    $('livechat-email-error').textContent = message || '';
    $('livechat-email-modal').classList.remove('hidden');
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
    try { await window.LCAuth._api('/api/resend', {}); out.style.color = '#15803d'; out.textContent = 'A new code was sent.'; }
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
