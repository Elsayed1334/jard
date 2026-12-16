/* جرد — طبقة الحساب والمزامنة: نفس نظام الحساب الموحّد (Firebase REST على مشروع itqan-ifrs).
   الواجهة: JardAuth.user / onChange / signUp / signIn / google / reset / signOut / pull / push / msg
   الضيف شغال بالكامل بدون حساب؛ الحساب بيحفظ نسخة على Firestore في jard/{uid}. */
(function (g) {
  "use strict";
  var FB = { k: 'AIzaSyCWFxI-jWaO6XjdHCC8AAb780wjeWThg8U', p: 'itqan-ifrs' };
  var AK = 'jard-auth';          /* مفتاح الجلسة على الجهاز */
  var COLL = 'jard';             /* Firestore: jard/{uid} */
  var A = null, subs = [];
  try { A = JSON.parse(localStorage.getItem(AK) || 'null'); } catch (e) { A = null; }

  function persist() { try { if (A) localStorage.setItem(AK, JSON.stringify(A)); else localStorage.removeItem(AK); } catch (e) {} }
  function emit() { var u = A ? { uid: A.uid, email: A.email, verified: !!A.ver, name: A.name || '' } : null;
    subs.forEach(function (cb) { try { cb(u); } catch (e) {} }); }

  async function idt(path, body) {
    var r = await fetch('https://identitytoolkit.googleapis.com/v1/' + path + '?key=' + FB.k, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    });
    var j = await r.json();
    if (!r.ok) throw new Error((j.error && j.error.message) || 'ERR');
    return j;
  }
  function setAuth(j) {
    A = Object.assign(A || {}, {
      email: j.email || (A && A.email), uid: j.localId || (A && A.uid),
      idToken: j.idToken, refreshToken: j.refreshToken,
      exp: Date.now() + (+j.expiresIn || 3600) * 1000 - 60000
    });
    persist();
  }
  async function token(force) {
    if (!A) return null;
    if (!force && Date.now() < A.exp) return A.idToken;
    var r = await fetch('https://securetoken.googleapis.com/v1/token?key=' + FB.k, {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'grant_type=refresh_token&refresh_token=' + encodeURIComponent(A.refreshToken)
    });
    var j = await r.json();
    if (!r.ok) throw new Error('REFRESH');
   الواجهة: JardAuth.user / onChange / signUp / signIn / google / reset / signOut / pull / push / msg
   الضيف شغال بالكامل بدون حساب؛ الحساب بيحفظ نسخة على Firestore في jard/{uid}. */
(function (g) {
  "use strict";
  var FB = { k: 'AIzaSyDMgFwNHLEght81AcSMFAnEQ4EqQHxz5u0', p: 'itqan-ifrs' };
  var AK = 'jard-auth';          /* مفتاح الجلسة على الجهاز */
  var COLL = 'jard';             /* Firestore: jard/{uid} */
  var A = null, subs = [];
  try { A = JSON.parse(localStorage.getItem(AK) || 'null'); } catch (e) { A = null; }

  function persist() { try { if (A) localStorage.setItem(AK, JSON.stringify(A)); else localStorage.removeItem(AK); } catch (e) {} }
  function emit() { var u = A ? { uid: A.uid, email: A.email, verified: !!A.ver, name: A.name || '' } : null;
    subs.forEach(function (cb) { try { cb(u); } catch (e) {} }); }

  async function idt(path, body) {
    var r = await fetch('https://identitytoolkit.googleapis.com/v1/' + path + '?key=' + FB.k, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    });
    var j = await r.json();
    if (!r.ok) throw new Error((j.error && j.error.message) || 'ERR');
    return j;
  }
  function setAuth(j) {
    A = Object.assign(A || {}, {
      email: j.email || (A && A.email), uid: j.localId || (A && A.uid),
      idToken: j.idToken, refreshToken: j.refreshToken,
      exp: Date.now() + (+j.expiresIn || 3600) * 1000 - 60000
    });
    persist();
  }
  async function token(force) {
    if (!A) return null;
    if (!force && Date.now() < A.exp) return A.idToken;
    var r = await fetch('https://securetoken.googleapis.com/v1/token?key=' + FB.k, {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'grant_type=refresh_token&refresh_token=' + encodeURIComponent(A.refreshToken)
    });
    var j = await r.json();
    if (!r.ok) throw new Error('REFRESH');
    A.idToken = j.id_token; A.refreshToken = j.refresh_token;
    A.exp = Date.now() + (+j.expires_in || 3600) * 1000 - 60000;
    persist(); return A.idToken;
  }
  async function checkVer() {
    try {
      var t = await token(true);
      var j = await idt('accounts:lookup', { idToken: t });
      var u = j.users && j.users[0];
      A.ver = !!(u && u.emailVerified);
      A.name = (u && u.displayName) || A.name || '';
      persist();
    } catch (e) { A.ver = false; }
    return !!A.ver;
  }
  function docUrl() {
    return 'https://firestore.googleapis.com/v1/projects/' + FB.p + '/databases/(default)/documents/' + COLL + '/' + A.uid;
  }
  async function pull() {
    if (!A) return null;
    var t = await token(), r = await fetch(docUrl(), { headers: { Authorization: 'Bearer ' + t } });
    if (r.status === 404) return null;
    if (!r.ok) throw new Error('PULL ' + r.status);
    var j = await r.json();
    if (j.fields && j.fields.data && j.fields.data.stringValue) {
      try { return JSON.parse(j.fields.data.stringValue); } catch (e) { return null; }
    }
    return null;
  }
  var pt = null;
  function push(data, immediate) {
    if (!A) return Promise.resolve(false);
    clearTimeout(pt);
    var doIt = async function () {
      try {
        var t = await token();
        var r = await fetch(docUrl(), {
          method: 'PATCH', headers: { Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' },
          body: JSON.stringify({ fields: {
            data: { stringValue: JSON.stringify(data) },
            updated: { integerValue: String(Date.now()) },
            app: { stringValue: 'jard' }
          } })
        });
        var ok = r.ok;
        g.dispatchEvent(new CustomEvent('jard-sync', { detail: { ok: ok, status: r.status } }));
        return ok;
      } catch (e) {
        g.dispatchEvent(new CustomEvent('jard-sync', { detail: { ok: false, status: 0 } }));
        return false;
      }
    };
    if (immediate) return doIt();
    return new Promise(function (res) { pt = setTimeout(function () { res(doIt()); }, 1500); });
  }
  function msg(code) {
    var EN = document.documentElement.lang === 'en';
    var M = {
      EMAIL_EXISTS: ['الإيميل مسجل قبل كده — سجّل دخول', 'Email already registered — sign in'],
      INVALID_LOGIN_CREDENTIALS: ['الإيميل أو كلمة السر غلط', 'Wrong email or password'],
      EMAIL_NOT_FOUND: ['الإيميل مش مسجل', 'Email not registered'],
      WEAK_PASSWORD: ['كلمة السر قصيرة (٦ حروف على الأقل)', 'Password too short (min 6)'],
      INVALID_EMAIL: ['الإيميل غير صحيح', 'Invalid email'],
      MISSING_PASSWORD: ['اكتب كلمة السر', 'Enter a password'],
      TOO_MANY_ATTEMPTS_TRY_LATER: ['محاولات كتير — جرب بعد شوية', 'Too many attempts — try later'],
      PERMISSION_DENIED: ['الحفظ السحابي مش مفعّل للدومين ده لسه — شغلك محفوظ على الجهاز', 'Cloud save is not enabled for this domain yet — your work is saved on this device'],
      REFRESH: ['انتهت الجلسة — سجّل دخول تاني', 'Session expired — sign in again']
    };
    var k = String(code || '').split(' ')[0], v = M[k];
    return v ? v[EN ? 1 : 0] : ((EN ? 'Something went wrong (' : 'حصل خطأ (') + k + ')');
  }

  /* جوجل: نفس مسار الشبكة (OAuth redirect → id_token في الهاش) */
  (function googleReturn() {
    try {
      var h = new URLSearchParams(location.hash.slice(1)), gid = h.get('id_token');
      if (!gid) { if (h.get('error')) history.replaceState(null, '', location.pathname + location.search); return; }
      history.replaceState(null, '', location.pathname + location.search);
      var pl = JSON.parse(atob(gid.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
      var nc = sessionStorage.getItem('jard-gnonce');
      if (!pl.nonce || pl.nonce !== nc) { emit(); return; }
      sessionStorage.removeItem('jard-gnonce');
      idt('accounts:signInWithIdp', {
        postBody: 'id_token=' + encodeURIComponent(gid) + '&providerId=google.com',
        requestUri: location.origin + '/', returnSecureToken: true
      }).then(function (j) { A = null; setAuth(j); A.ver = true; A.name = pl.name || ''; persist(); emit(); })
        .catch(function () { emit(); });
    } catch (e) {}
  })();

  g.JardAuth = {
    get user() { return A ? { uid: A.uid, email: A.email, verified: !!A.ver, name: A.name || '' } : null; },
    onChange: function (cb) { subs.push(cb); if (A) cb(this.user); return function () { subs = subs.filter(function (x) { return x !== cb; }); }; },
    ready: function () { return Promise.resolve(this.user); },
    async signUp(email, pw, name) {
      var j = await idt('accounts:signUp', { email: email, password: pw, returnSecureToken: true });
      A = null; setAuth(j); A.ver = false; A.name = name || ''; persist();
      try { await idt('accounts:update', { idToken: j.idToken, displayName: name || '', returnSecureToken: false }); } catch (e) {}
      try { await idt('accounts:sendOobCode', { requestType: 'VERIFY_EMAIL', idToken: j.idToken }); } catch (e) {}
      emit(); return this.user;
    },
    async signIn(email, pw) {
      var j = await idt('accounts:signInWithPassword', { email: email, password: pw, returnSecureToken: true });
      A = null; setAuth(j); persist(); await checkVer(); emit(); return this.user;
    },
    google() {
      var nc = Math.random().toString(36).slice(2) + Date.now().toString(36);
      sessionStorage.setItem('jard-gnonce', nc);
      location.href = 'https://accounts.google.com/o/oauth2/v2/auth?client_id=270743202291-s9aovkdugp269eb92dg2fdu6j9pg4rki.apps.googleusercontent.com' +
        '&redirect_uri=' + encodeURIComponent(location.origin + location.pathname.replace(/index\.html$/, '')) +
        '&response_type=id_token&scope=openid%20email%20profile&nonce=' + nc + '&prompt=select_account';
    },
    async reset(email) { await idt('accounts:sendOobCode', { requestType: 'PASSWORD_RESET', email: email }); },
    signOut() { A = null; persist(); emit(); },
    pull: pull,
    push: push,
    msg: msg
  };
})(window);
