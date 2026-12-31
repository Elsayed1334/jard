/* جرد — طبقة الحساب والمزامنة: نفس نظام الحساب الموحّد (Firebase REST على مشروع itqan-ifrs).
   الواجهة: JardAuth.user / onChange / signUp / signIn / google / reset / signOut / pull / push / msg
   الضيف شغال بالكامل بدون حساب؛ الحساب بيحفظ نسخة على Firestore في jard/{uid}. */
(function (g) {
  "use strict";
  var CFG = (typeof window !== 'undefined' && window.FIREBASE_CFG) || {};
  var FB = { k: CFG.apiKey || '', p: CFG.projectId || 'itqan-ifrs' };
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
  /* صفحة الرجوع للتطبيق: بتظهر في المتصفح الخارجي بعد الدخول */
  function appReturnPage(gid, nc, err) {
    var EN = document.documentElement.lang === 'en';
    var link = gid ? ('jardapp://auth?id_token=' + encodeURIComponent(gid) + '&nonce=' + encodeURIComponent(nc || '')) : '';
    var t = EN ? 'Signed in - go back to Jard' : 'تم تسجيل الدخول — ارجع لتطبيق جرد';
    var h = EN ? 'Tap the button to return to the app. Your account is ready there.' : 'اضغط الزرار ترجع للتطبيق، وحسابك هيكون جاهز جواه.';
    var b = EN ? 'Back to the app' : 'ارجع لتطبيق جرد';
    var e1 = EN ? 'Google sign-in did not complete. Close this page and try again.' : 'الدخول بجوجل مكملش. اقفل الصفحة وجرب تاني.';
    document.title = t;
    document.body.innerHTML = '<div style="max-width:420px;margin:12vh auto;padding:0 22px;text-align:center;font-family:system-ui,-apple-system,Segoe UI,Tahoma,sans-serif">' +
      '<div style="font-size:44px;margin-bottom:14px">' + (gid ? '✅' : '⚠️') + '</div>' +
      '<h1 style="font-size:20px;color:#0B1F3A;margin:0 0 10px">' + (gid ? t : (EN ? 'Sign-in not completed' : 'الدخول مكتملش')) + '</h1>' +
      '<p style="color:#5B6B7C;font-size:15px;line-height:1.6;margin:0 0 22px">' + (gid ? h : e1) + '</p>' +
      (gid ? '<a href="' + link + '" style="display:block;padding:15px 20px;border-radius:14px;background:#14B8A6;color:#fff;font-weight:800;text-decoration:none;font-size:16px">' + b + '</a>' : '') +
      '</div>';
    if (gid) { try { setTimeout(function () { location.href = link; }, 700); } catch (e) {} }
  }

  /* التطبيق بينده الدالة دي بعد ما يستقبل الـid_token من الـdeep link */
  g.__jardAppSignIn = function (gid, nc) {
    try {
      if (!gid) return;
      var want = sessionStorage.getItem('jard-gnonce');
      if (want && nc && want !== nc) return;
      var pl = JSON.parse(atob(gid.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
      if (want && pl.nonce && pl.nonce !== want) { document.dispatchEvent(new CustomEvent('jard-app-signin', { detail: { ok: false, code: 'NONCE' } })); return; }
      sessionStorage.removeItem('jard-gnonce');
      idt('accounts:signInWithIdp', {
        postBody: 'id_token=' + encodeURIComponent(gid) + '&providerId=google.com',
        requestUri: location.origin + '/', returnSecureToken: true
      }).then(function (j) {
        A = null; setAuth(j); A.ver = true; A.name = pl.name || ''; persist(); emit();
        document.dispatchEvent(new CustomEvent('jard-app-signin', { detail: { ok: true } }));
      }).catch(function (e) {
        document.dispatchEvent(new CustomEvent('jard-app-signin', { detail: { ok: false, code: (e && e.message) || 'ERR' } }));
      });
    } catch (e) {}
  };

  (function googleReturn() {
    try {
      var h = new URLSearchParams(location.hash.slice(1)), gid = h.get('id_token');
      var st = h.get('state') || '';
      if (st.indexOf('app.') === 0) {
        history.replaceState(null, '', location.pathname + location.search);
        appReturnPage(gid, st.slice(4), h.get('error'));
        return;
      }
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

  /* مسح مستند السحابة نفسه (DELETE) — بيتأكد إن مفيش نسخة قديمة ترجع مع أول مزامنة */
  async function wipeDoc() {
    if (!A) return { ok: true, status: 0, signedIn: false };
    var t = await token();
    var r = await fetch(docUrl(), { method: 'DELETE', headers: { Authorization: 'Bearer ' + t } });
    if (r.status === 401) {
      t = await token(true);
      r = await fetch(docUrl(), { method: 'DELETE', headers: { Authorization: 'Bearer ' + t } });
    }
    return { ok: r.ok || r.status === 404, status: r.status, signedIn: true };
  }

  g.JardAuth = {
    get user() { return A ? { uid: A.uid, email: A.email, verified: !!A.ver, name: A.name || '' } : null; },
    onChange: function (cb) { subs.push(cb); if (A) cb(this.user); return function () { subs = subs.filter(function (x) { return x !== cb; }); }; },
    ready: function () { return Promise.resolve(this.user); },
    wipe: wipeDoc,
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
      var url = 'https://accounts.google.com/o/oauth2/v2/auth?client_id=270743202291-s9aovkdugp269eb92dg2fdu6j9pg4rki.apps.googleusercontent.com' +
        '&redirect_uri=' + encodeURIComponent(location.origin + location.pathname.replace(/index\.html$/, '')) +
        '&response_type=id_token&scope=openid%20email%20profile&nonce=' + nc + '&prompt=select_account';
      /* جوه تطبيق الأندرويد: جوجل بترفض OAuth جوه WebView — بنفتحه في المتصفح ونرجع بالـdeep link */
      if (g.JardApp && typeof g.JardApp.openGoogle === 'function') {
        try { g.JardApp.openGoogle(url + '&state=' + encodeURIComponent('app.' + nc)); return; } catch (e) {}
      }
      location.href = url;
    },
    async reset(email) { await idt('accounts:sendOobCode', { requestType: 'PASSWORD_RESET', email: email }); },
    signOut() { A = null; persist(); emit(); },
    pull: pull,
    push: push,
    msg: msg
  };
})(window);
