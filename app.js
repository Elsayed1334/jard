/* جرد JARD — تطبيق جرد المخزون والبضائع
   بيانات محلية (IndexedDB) + مزامنة اختيارية على حساب المستخدم. بدون أي مكتبة خارجية. */
(function () {
"use strict";

/* ================= i18n ================= */
var LANG = (localStorage.getItem("jard.lang") || "ar");
var TABS = { tab_home: ["الرئيسية", "Home"], tab_items: ["الأصناف", "Items"], tab_sessions: ["الجرد", "Counts"], tab_reports: ["التقارير", "Reports"], tab_more: ["المزيد", "More"] };
function L(ar, en) { return LANG === "en" ? en : ar; }
function isEn() { return LANG === "en"; }
function applyLang() {
  document.documentElement.lang = LANG;
  document.documentElement.dir = isEn() ? "ltr" : "rtl";
  var lb = document.getElementById("langBtn"); if (lb) lb.textContent = isEn() ? "ع" : "EN";
  var b = document.getElementById("brandAr");
  if (b) b.textContent = isEn() ? "JARD" : "جرد";
  Object.keys(TABS).forEach(function (k) {
    var n = document.querySelector('[data-i18n="' + k + '"]');
    if (n) n.textContent = L(TABS[k][0], TABS[k][1]);
  });
}

/* ================= utils ================= */
function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]; }); }
function uid(p) { return (p || "") + Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
function num(v) {
  if (typeof v === "number") return isFinite(v) ? v : 0;
  var s = String(v == null ? "" : v).trim();
  if (!s) return 0;
  s = s.replace(/[٠-٩]/g, function (d) { return "٠١٢٣٤٥٦٧٨٩".indexOf(d); })
       .replace(/[۰-۹]/g, function (d) { return "۰۱۲۳۴۵۶۷۸۹".indexOf(d); })
       .replace(/[٬\s\u00A0]/g, "").replace(/[−–]/g, "-");
  var hasDot = s.indexOf(".") >= 0, hasComma = s.indexOf(",") >= 0;
  if (hasDot && hasComma) {
    if (s.lastIndexOf(",") > s.lastIndexOf(".")) s = s.replace(/\./g, "").replace(",", ".");
    else s = s.replace(/,/g, "");
  } else if (hasComma) {
    var parts = s.split(",");
    if (parts.length === 2) {
      var after = parts[1].length, before = parts[0].replace(/[^0-9]/g, "");
      var decimal = after > 0 && after <= 2;
      if (after === 3 && /^0$/.test(before)) decimal = true;
      s = decimal ? parts[0] + "." + parts[1] : parts.join("");
    } else s = s.replace(/,/g, "");
  }
  s = s.replace(/[^0-9.\-]/g, "");
  var n = parseFloat(s);
  return isFinite(n) ? n : 0;
}
function fmt(n, d) {
  var v = Number(n) || 0;
  var s = (Math.round(v * Math.pow(10, d == null ? 2 : d)) / Math.pow(10, d == null ? 2 : d));
  var neg = s < 0; s = Math.abs(s);
  var parts = s.toFixed(d == null ? 2 : d).split(".");
  parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return (neg ? "-" : "") + parts.join(".");
}
function fmtQ(n) { var v = Number(n) || 0; return (Math.round(v * 1000) / 1000).toString(); }
function money(n) { return fmt(n, 2) + " " + (S.meta.cur || "ر.س"); }
function nb(s) { return "<bdi>" + s + "</bdi>"; }
function pad(n) { return n < 10 ? "0" + n : "" + n; }
function todayISO() { var d = new Date(); return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
function fmtDate(iso) {
  if (!iso) return "";
  var p = String(iso).slice(0, 10).split("-");
  if (p.length !== 3) return String(iso);
  return p[2] + "/" + p[1] + "/" + p[0];
}
function fmtTime(ts) { var d = new Date(ts); return pad(d.getHours()) + ":" + pad(d.getMinutes()); }
function fmtDT(ts) { var d = new Date(ts); return fmtDate(d.toISOString().slice(0, 10)) + " " + fmtTime(ts); }
function nowMs() { return Date.now(); }
function $(s, r) { return (r || document).querySelector(s); }
function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
function debounce(fn, ms) { var t; return function () { var a = arguments, c = this; clearTimeout(t); t = setTimeout(function () { fn.apply(c, a); }, ms); }; }

/* ================= state + storage ================= */
var S = { items: [], sessions: [], lines: [], audit: [], meta: {} };
var DEF_META = { cur: "ر.س", me: { name: "", role: "admin" }, seq: 0, seeded: false, upd: 0, stores: [], gone: { i: {}, s: {} } };
var DB_NAME = "jard", DB_VER = 1, db = null;

function openDB() {
  return new Promise(function (res, rej) {
    var r = indexedDB.open(DB_NAME, DB_VER);
    r.onupgradeneeded = function (e) { var d = e.target.result; if (!d.objectStoreNames.contains("kv")) d.createObjectStore("kv"); };
    r.onsuccess = function () { db = r.result; res(db); };
    r.onerror = function () { rej(r.error); };
  });
}
function idbGet(k) { return new Promise(function (res) { try { var t = db.transaction("kv", "readonly").objectStore("kv").get(k); t.onsuccess = function () { res(t.result); }; t.onerror = function () { res(null); }; } catch (e) { res(null); } }); }
function idbSet(k, v) { return new Promise(function (res) { try { var t = db.transaction("kv", "readwrite").objectStore("kv").put(v, k); t.onsuccess = function () { res(true); }; t.onerror = function () { res(false); }; } catch (e) { res(false); } }); }

async function loadAll() {
  await openDB();
  var items = await idbGet("items"), sessions = await idbGet("sessions"), lines = await idbGet("lines"), audit = await idbGet("audit"), meta = await idbGet("meta");
  S.items = Array.isArray(items) ? items : [];
  S.sessions = Array.isArray(sessions) ? sessions : [];
  S.lines = Array.isArray(lines) ? lines : [];
  S.audit = Array.isArray(audit) ? audit : [];
  S.meta = Object.assign({}, DEF_META, meta || {});
  S.meta.me = Object.assign({ name: "", role: "admin" }, S.meta.me || {});
  S.meta.upd = S.meta.upd || 0;
  if (!Array.isArray(S.meta.stores)) S.meta.stores = [];
  /* شواهد الحذف: أي صنف/جلسة اتمسحت بتفضل علامتها عشان المزامنة ما ترجّعهاش */
  if (!S.meta.gone || typeof S.meta.gone !== "object") S.meta.gone = { i: {}, s: {} };
  if (!S.meta.gone.i) S.meta.gone.i = {};
  if (!S.meta.gone.s) S.meta.gone.s = {};
}

var saveTimer = null, pendingPush = false, localDirty = false;
var wipeGuard = false;   /* مسح كل حاجة: بنوقف المزامنة تمامًا لحد ما الصفحة تعيد التحميل */
function writeLocal() {
  return Promise.all([idbSet("items", S.items), idbSet("sessions", S.sessions), idbSet("lines", S.lines), idbSet("audit", S.audit), idbSet("meta", S.meta)]);
}
function flushPendingPush() {
  if (pendingPush) { pendingPush = false; syncPush(); }
}
function save(touch) {
  if (touch !== false) { S.meta.upd = nowMs(); localDirty = true; }
  clearTimeout(saveTimer);
  saveTimer = setTimeout(function () { saveTimer = null; writeLocal(); flushPendingPush(); }, 120);
}
/* حفظ فوري عند إخفاء الصفحة أو قفل التطبيق — مش بنستنى الـdebounce */
function flushSave() {
  if (!saveTimer) return;
  clearTimeout(saveTimer); saveTimer = null;
  writeLocal(); flushPendingPush();
}
function saveNow(opts) {
  S.meta.upd = nowMs();
  if (!(opts && opts.merge)) localDirty = true;
  return writeLocal();
}

/* ====== مين عدّ إيه: كل عدّية بتتحفظ باسم صاحبها ======
   الجهاز ده = شخص واحد (pid ثابت على الجهاز)، عشان لو أكتر من واحد شغالين على نفس الحساب
   عدّياتهم تتحفظ كل واحدة لوحدها بدل ما تمسح بعض. */
function pid() {
  var k = "jard.pid", v = "";
  try { v = localStorage.getItem(k) || ""; } catch (e) {}
  if (!v) {
    v = "p" + Math.random().toString(36).slice(2, 9) + nowMs().toString(36).slice(-4);
    try { localStorage.setItem(k, v); } catch (e) {}
  }
  return v;
}
function whoName() { return S.meta.me.name || L("بدون اسم", "Unnamed"); }
/* نص خانة «عدّه» — بيوري كل اللي عدّوا الصنف لو أكتر من واحد */
function byLabel(l) {
  if (!l) return "";
  var c = l.by2 || {}, ks = Object.keys(c);
  if (ks.length > 1) {
    ks.sort(function (x, y) { return (c[x].at || 0) - (c[y].at || 0); });
    return ks.map(function (k) { return (c[k].n || L("بدون اسم", "Unnamed")) + " " + fmtQ(c[k].q); }).join(" · ") + (l.conflict ? " ⚠️" : "");
  }
  return byLabel(l);
}
/* المسجّل = آخر عدّية، والتنبيه بيظهر لو القيم مختلفة */
function recomputeLine(l) {
  var c = l.by2 || {}, ks = Object.keys(c);
  if (!ks.length) { l.conflict = false; l.byList = []; return l; }
  ks.sort(function (x, y) { return (c[y].at || 0) - (c[x].at || 0); });
  var latest = c[ks[0]], vals = ks.map(function (k) { return num(c[k].q); }), same = true;
  for (var i = 1; i < vals.length; i++) { if (Math.abs(vals[i] - vals[0]) > 1e-9) { same = false; break; } }
  l.qty = latest.q;
  l.by = latest.n || "";
  if (latest.at) l.at = latest.at;
  l.conflict = ks.length > 1 && !same;
  l.byList = ks.map(function (k) { return { n: c[k].n || "", q: c[k].q, at: c[k].at || 0 }; });
  return l;
}
function addContrib(l, q) {
  l.by2 = l.by2 || {};
  l.by2[pid()] = { n: whoName(), q: q, at: nowMs() };
  return recomputeLine(l);
}
/* دمج عدّيتين لنفس الصنف من جهازين: بنجمع مشاركات الأشخاص، مفيش حد بيمسح التاني */
function mergeLine(a, b) {
  if (!a) return b;
  if (!b) return a;
  var m = Object.assign({}, (b.upd || 0) > (a.upd || 0) ? b : a);
  var c = {};
  [a, b].forEach(function (x) {
    var y = x.by2 || {};
    Object.keys(y).forEach(function (k) { if (!c[k] || (y[k].at || 0) > (c[k].at || 0)) c[k] = y[k]; });
    /* عدّية قديمة اتسجلت قبل التحديث: بنحوّلها لمشاركة باسم صاحبها */
    if (!x.by2 && x.qty != null && x.qty !== "" && x.at) {
      var lk = "old:" + (x.by || "?");
      if (!c[lk] || (x.at || 0) > (c[lk].at || 0)) c[lk] = { n: x.by || L("بدون اسم", "Unnamed"), q: x.qty, at: x.at };
    }
  });
  if (Object.keys(c).length) { m.by2 = c; recomputeLine(m); }
  m.upd = Math.max(a.upd || 0, b.upd || 0);
  return m;
}

/* ====== نسخة أمان محلية قبل أي عملية خطرة ======
   بتتخزن في قاعدة IndexedDB منفصلة (jard-bak) عشان تفضل موجودة حتى بعد «مسح كل حاجة». */
var BAK_DB = "jard-bak";
function bakOpen() {
  return new Promise(function (res) {
    try {
      var r = indexedDB.open(BAK_DB, 1);
      r.onupgradeneeded = function (e) { var d = e.target.result; if (!d.objectStoreNames.contains("b")) d.createObjectStore("b"); };
      r.onsuccess = function () { res(r.result); };
      r.onerror = function () { res(null); };
    } catch (e) { res(null); }
  });
}
function bakGet() {
  return bakOpen().then(function (d) {
    if (!d) return [];
    return new Promise(function (res) {
      try {
        var t = d.transaction("b", "readonly").objectStore("b").get("last");
        t.onsuccess = function () { res(t.result || []); };
        t.onerror = function () { res([]); };
      } catch (e) { res([]); }
    });
  });
}
function bakPut(list) {
  return bakOpen().then(function (d) {
    if (!d) return false;
    return new Promise(function (res) {
      try {
        var t = d.transaction("b", "readwrite").objectStore("b").put(list, "last");
        t.onsuccess = function () { res(true); };
        t.onerror = function () { res(false); };
      } catch (e) { res(false); }
    });
  });
}
function snapState() {
  return JSON.parse(JSON.stringify({ items: S.items, sessions: S.sessions, lines: S.lines, audit: S.audit, meta: S.meta }));
}
async function autoBackup(reason) {
  /* بناخد الصورة فورًا قبل أي await — وإلا الاستيراد/المسح بيلحق يغيّر البيانات قبل النسخة */
  var snap = snapState();
  try {
    var list = await bakGet();
    list.unshift({ at: nowMs(), reason: reason || "", data: snap });
    await bakPut(list.slice(0, 3));
    return true;
  } catch (e) { return false; }
}
/* استرجاع نسخة: أي حاجة موجودة دلوقتي ومش في النسخة بتتعلّم كشاهد حذف
   عشان المزامنة ما ترجّعهاش من السحابة بعد الاسترجاع */
function applyRestore(data, reason) {
  var bakI = {}, bakS = {};
  (data.items || []).forEach(function (i) { bakI[i.id] = 1; });
  (data.sessions || []).forEach(function (x) { bakS[x.id] = 1; });
  var keepGone = JSON.parse(JSON.stringify(S.meta.gone || { i: {}, s: {} }));
  S.items.forEach(function (i) { if (!bakI[i.id]) { markGone("i", i.id); } });
  S.sessions.forEach(function (x) { if (!bakS[x.id]) { markGone("s", x.id); } });
  var newGone = JSON.parse(JSON.stringify(S.meta.gone || { i: {}, s: {} }));
  S.items = data.items || []; S.sessions = data.sessions || []; S.lines = data.lines || []; S.audit = data.audit || [];
  S.meta = Object.assign({}, DEF_META, data.meta || {});
  var g = { i: {}, s: {} };
  ["i", "s"].forEach(function (k) {
    [keepGone, newGone, (data.meta || {}).gone || {}].forEach(function (src) {
      var m = src[k] || {};
      Object.keys(m).forEach(function (id) { if (!g[k][id] || m[id] > g[k][id]) g[k][id] = m[id]; });
    });
  });
  S.meta.gone = g;
  log("data.restore", reason || "");
  pendingPush = true; localDirty = true; saveNow();
  syncPush();
}

async function restoreLastBackup() {
  var list = await bakGet(), b = list[0];
  if (!b) { toast(L("مفيش نسخة أمان محفوظة", "No safety copy saved"), "err"); return false; }
  var ok = await confirmBox(L("هترجع نسخة " + fmtDT(b.at) + " (" + (b.reason || "") + "). البيانات الحالية هتتستبدل. تكمل؟",
                              "Restore the copy from " + fmtDT(b.at) + " (" + (b.reason || "") + ")? Current data will be replaced."), L("رجّع النسخة", "Restore"));
  if (!ok) return false;
  await autoBackup("قبل الاسترجاع");
  applyRestore(b.data, L("نسخة أمان ", "safety copy ") + fmtDT(b.at));
  toast(L("اترجعت النسخة", "Copy restored"), "ok");
  setTimeout(function () { location.reload(); }, 600);
  return true;
}

/* ================= audit ================= */
function log(act, det) {
  S.audit.unshift({ id: uid("a"), ts: nowMs(), who: S.meta.me.name || L("بدون اسم", "Unnamed"), role: S.meta.me.role || "admin", act: act, det: det || "" });
  if (S.audit.length > 3000) S.audit.length = 3000;
}
function isAdmin() { return (S.meta.me.role || "admin") === "admin"; }

/* ================= sync ================= */
var syncState = { on: false, busy: false, last: 0, err: "", tries: 0 };
function snapshot() {
  return { v: 1, app: "jard", upd: S.meta.upd, items: S.items, sessions: S.sessions, lines: S.lines, audit: S.audit.slice(0, 600), meta: { cur: S.meta.cur, me: S.meta.me, seq: S.meta.seq, stores: S.meta.stores || [], gone: S.meta.gone || { i: {}, s: {} } } };
}
/* بنشيل أي حاجة متسجلة في شواهد الحذف — بعد أي دمج مع السحابة */
function purgeGone() {
  var g = S.meta.gone || { i: {}, s: {} }, gi = g.i || {}, gs = g.s || {};
  var n0 = S.items.length + S.sessions.length + S.lines.length;
  S.items = S.items.filter(function (x) { return !gi[x.id]; });
  S.sessions = S.sessions.filter(function (x) { return !gs[x.id]; });
  S.lines = S.lines.filter(function (l) { return !gs[l.sid]; });
  return n0 !== (S.items.length + S.sessions.length + S.lines.length);
}
function markGone(kind, id) {
  if (!S.meta.gone) S.meta.gone = { i: {}, s: {} };
  if (!S.meta.gone[kind]) S.meta.gone[kind] = {};
  S.meta.gone[kind][id] = nowMs();
}
function mergeSnap(remote) {
  if (!remote || !remote.v) return 0;
  var changed = 0, map = {};
  S.items.forEach(function (i) { map[i.id] = i; });
  (remote.items || []).forEach(function (r) {
    var l = map[r.id];
    if (!l || (r.upd || 0) > (l.upd || 0)) { map[r.id] = r; changed++; }
  });
  S.items = Object.keys(map).map(function (k) { return map[k]; });
  var sm = {}; S.sessions.forEach(function (s) { sm[s.id] = s; });
  (remote.sessions || []).forEach(function (r) { var l = sm[r.id]; if (!l || (r.upd || 0) > (l.upd || 0)) { sm[r.id] = r; changed++; } });
  S.sessions = Object.keys(sm).map(function (k) { return sm[k]; });
  var lm = {}; S.lines.forEach(function (s) { lm[s.id] = s; });
  (remote.lines || []).forEach(function (r) {
    var l = lm[r.id];
    if (!l) { lm[r.id] = r; changed++; return; }
    var before = JSON.stringify(l);
    lm[r.id] = mergeLine(l, r);
    if (JSON.stringify(lm[r.id]) !== before) changed++;
  });
  S.lines = Object.keys(lm).map(function (k) { return lm[k]; });
  var seen = {}; S.audit.forEach(function (a) { seen[a.id] = 1; });
  (remote.audit || []).forEach(function (a) { if (!seen[a.id]) { S.audit.push(a); seen[a.id] = 1; changed++; } });
  S.audit.sort(function (a, b) { return b.ts - a.ts; });
  if (remote.meta && remote.meta.cur && !S.meta.cur) S.meta.cur = remote.meta.cur;
  if (remote.meta && Array.isArray(remote.meta.stores)) {
    if (!Array.isArray(S.meta.stores)) S.meta.stores = [];
    remote.meta.stores.forEach(function (n) { if (n && S.meta.stores.indexOf(n) < 0) { S.meta.stores.push(n); changed++; } });
  }
  if (remote.meta && remote.meta.gone) {
    if (!S.meta.gone) S.meta.gone = { i: {}, s: {} };
    ["i", "s"].forEach(function (k) {
      var r = remote.meta.gone[k] || {};
      if (!S.meta.gone[k]) S.meta.gone[k] = {};
      Object.keys(r).forEach(function (id) { if (!S.meta.gone[k][id] || r[id] > S.meta.gone[k][id]) { S.meta.gone[k][id] = r[id]; changed++; } });
    });
  }
  if (purgeGone()) changed++;
  return changed;
}
/* قفل: مزامنة واحدة في المرة — مفيش سحب ورفع متداخلين */
var syncChain = Promise.resolve();
function withSyncLock(fn) {
  var next = syncChain.then(function () { return fn(); }, function () { return fn(); });
  syncChain = next.then(function () {}, function () {});
  return next;
}
function syncPending() {
  if (!window.JardAuth || !JardAuth.user) return false;
  return !!localDirty;
}
async function syncPull(silent) {
  if (wipeGuard) return 0;
  if (!window.JardAuth || !JardAuth.user) return 0;
  return withSyncLock(async function () {
    try {
      var r = await JardAuth.pull();
      var n = mergeSnap(r);
      if (n) {
        await saveNow({ merge: true });
        /* الدمج غيّر حاجة (زي شاهد حذف رجع من جهاز قديم) — بنرفع النسخة الصح تاني */
        pendingPush = true; localDirty = true; syncPush();
      } else if ((S.meta.upd || 0) > ((r && r.upd) || 0)) {
        /* عندنا تعديلات محلية أحدث من السحابة (شغل أوفلاين أو الصفحة اتقفلت قبل الرفع) */
        pendingPush = true; localDirty = true; syncPush();
      }
      syncState.on = true; syncState.last = nowMs(); syncState.err = "";
      paintNet();
      return n;
    } catch (e) {
      syncState.err = String(e.message || e);
      if (!silent) toast(L("المزامنة مش متاحة دلوقتي — شغلك محفوظ على الجهاز", "Sync unavailable right now — your work is saved on this device"), "err");
      paintNet();
      return 0;
    }
  });
}
/* السحب أولًا ثم الدمج ثم الرفع — عشان مفيش جهاز يكتب فوق بيانات أحدث من جهاز تاني */
async function doSync() {
  if (wipeGuard) return false;
  if (!window.JardAuth || !JardAuth.user) return false;
  if (!navigator.onLine) { paintNet(); return false; }
  return withSyncLock(async function () {
    syncState.busy = true; paintNet();
    var ok = false;
    try {
      var remote, pulled = true;
      try { remote = await JardAuth.pull(); }
      catch (e) { pulled = false; syncState.err = String(e.message || e); }
      if (!pulled) {
        ok = false;                    /* مقدرناش نسحب: منرفعش أعمى فوق بيانات ممكن تكون أحدث */
      } else {
        var n = mergeSnap(remote);
        if (n) { await saveNow({ merge: true }); }
        var upAt = S.meta.upd || 0;
        ok = await JardAuth.push(snapshot(), true);
        if (ok) {
          syncState.last = nowMs(); syncState.err = ""; syncState.tries = 0;
          if ((S.meta.upd || 0) === upAt) localDirty = false;
        } else { syncState.err = "push"; }
      }
    } catch (e) { syncState.err = String(e.message || e); ok = false; }
    syncState.busy = false;
    if (!ok) scheduleRetry();
    paintNet();
    return ok;
  });
}
/* إعادة محاولة تلقائية بتباعد متزايد لحد دقيقتين */
var retryTimer = null;
function scheduleRetry() {
  if (retryTimer) return;
  syncState.tries = (syncState.tries || 0) + 1;
  if (syncState.tries > 6) return;
  var wait = Math.min(120000, 15000 * syncState.tries);
  retryTimer = setTimeout(function () { retryTimer = null; if (navigator.onLine) doSync(); }, wait);
}
var syncPush = debounce(function () { doSync(); }, 900);

/* ================= ui helpers ================= */
function toast(msg, kind) {
  var t = document.getElementById("toast");
  t.textContent = msg; t.className = "toast " + (kind || ""); t.hidden = false;
  clearTimeout(t._h); t._h = setTimeout(function () { t.hidden = true; }, 2600);
}
function sheet(html, opts) {
  opts = opts || {};
  var host = document.getElementById("sheetHost");
  host.innerHTML = '<div class="sheet-wrap"><div class="sheet' + (opts.full ? " full" : "") + '">' +
    (opts.title === false ? "" : '<div class="sheet-h"><h3>' + (opts.title || "") + '</h3><button class="x" data-close="1" aria-label="close">✕</button></div>') +
    html + '</div></div>';
  host.hidden = false;
  if (opts.full) document.body.style.overflow = "hidden";
  return host.firstChild;
}
function closeSheet() {
  var host = document.getElementById("sheetHost");
  host.innerHTML = ""; host.hidden = true;
  document.body.style.overflow = "";
}
document.addEventListener("click", function (e) {
  var t = e.target;
  if (t.closest("[data-close]")) { closeSheet(); return; }
  var wrap = t.closest(".sheet-wrap");
  if (wrap && t === wrap) { closeSheet(); }
});
function confirmBox(msg, okLabel) {
  return new Promise(function (res) {
    var w = sheet('<p style="margin:0 0 14px">' + esc(msg) + '</p>' +
      '<div class="row"><button class="btn grow" data-c="0">' + L("إلغاء", "Cancel") + '</button>' +
      '<button class="btn p grow" data-c="1">' + esc(okLabel || L("تأكيد", "Confirm")) + '</button></div>', { title: L("تأكيد", "Confirm") });
    w.addEventListener("click", function (e) {
      var b = e.target.closest("[data-c]");
      if (!b) return;
      closeSheet(); res(b.getAttribute("data-c") === "1");
    });
  });
}
/* إدخال نص في شيت داخلي — مش window.prompt (اللي مش بيشتغل جوه WebView) */
function askText(title, value, okLabel, hint) {
  return new Promise(function (res) {
    var w = sheet('<div class="stack">' +
      (hint ? '<p class="muted" style="margin:0;font-size:13px">' + esc(hint) + '</p>' : '') +
      '<label class="fld">' + esc(title) + '<input id="pt_in" type="text" autocomplete="off" autocorrect="off" spellcheck="false" placeholder="' + esc(hint || "") + '" value="' + esc(value || "") + '"></label>' +
      '<div class="row"><button class="btn grow" id="ptCancel">' + L("إلغاء", "Cancel") + '</button>' +
      '<button class="btn p grow" id="ptOk">' + esc(okLabel || L("حفظ", "Save")) + '</button></div></div>',
      { title: title });
    var fin = function (v) { closeSheet(); res(v); };
    $("#ptCancel", w).onclick = function () { fin(null); };
    $("#ptOk", w).onclick = function () { fin($("#pt_in", w).value); };
    /* مفيش focus تلقائي: الفوكس أثناء أنيميشن الشيت بيكسر لوحة المفاتيح في WebView أندرويد */
  });
}
function copyText(txt) {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(txt); }
    else { var ta = document.createElement("textarea"); ta.value = txt; document.body.appendChild(ta); ta.select(); document.execCommand("copy"); ta.remove(); }
    toast(L("اتنسخ", "Copied"), "ok");
  } catch (e) { toast(L("مش قادر أنسخ", "Copy failed"), "err"); }
}
function download(name, blob) {
  var a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click();
  setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
}

/* ================= models ================= */
function liveItems() { return S.items.filter(function (i) { return !i.del; }); }
/* ================= مخازن ================= */
/* مفتاح موحّد لاسم المخزن: مسافات زيادة، تشكيل، همزات، تاء مربوطة/هاء، ى/ي، أرقام عربية، حالة الحروف */
function normStore(s) {
  var t = String(s == null ? "" : s);
  t = t.replace(/[\u064B-\u0652\u0670\u0640]/g, "");                 /* تشكيل + تطويل */
  t = t.replace(/[أإآٱ]/g, "ا").replace(/ى/g, "ي").replace(/ؤ/g, "و").replace(/ئ/g, "ي").replace(/ة/g, "ه");
  t = t.replace(/[٠-٩]/g, function (d) { return String("٠١٢٣٤٥٦٧٨٩".indexOf(d)); });
  t = t.replace(/[۰-۹]/g, function (d) { return String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)); });
  t = t.replace(/\s+/g, " ").trim().toLowerCase();
  return t;
}
/* بيرجّع الاسم المخزّن عندنا لو موجود بمطابقة مرنة، وإلا بيعمل مخزن جديد بالاسم ده */
function resolveStore(name) {
  var n = String(name == null ? "" : name).replace(/\s+/g, " ").trim();
  if (!n) return "";
  if (!Array.isArray(S.meta.stores)) S.meta.stores = [];
  var k = normStore(n);
  var hit = S.meta.stores.filter(function (x) { return normStore(x) === k; })[0];
  if (!hit) hit = S.items.filter(function (i) { return !i.del && i.loc && normStore(i.loc) === k; }).map(function (i) { return i.loc; })[0];
  if (hit) return hit;
  S.meta.stores.push(n);
  S.meta.upd = nowMs(); pendingPush = true; save();
  return n;
}
/* تنظيف مرة واحدة: أسماء مخازن متكررة بفروق بسيطة بتتوحّد على اسم واحد */
function dedupeStores() {
  if (!Array.isArray(S.meta.stores)) S.meta.stores = [];
  var canon = {}, changed = 0;
  S.meta.stores.forEach(function (n) {
    var k = normStore(n);
    if (!k) return;
    if (!canon[k]) canon[k] = String(n).replace(/\s+/g, " ").trim();
  });
  var keep = Object.keys(canon).map(function (k) { return canon[k]; });
  if (keep.length !== S.meta.stores.length) { S.meta.stores = keep; changed++; }
  S.items.forEach(function (i) {
    if (!i.loc) return;
    var k = normStore(i.loc), c = canon[k];
    if (c && i.loc !== c) { i.loc = c; i.upd = nowMs(); changed++; }
  });
  if (changed) { pendingPush = true; save(); }
  return changed;
}

function storeNames() {
  var out = [], seen = {};
  function add(n) {
    var name = String(n == null ? "" : n).replace(/\s+/g, " ").trim();
    if (!name) return;
    var k = normStore(name);
    if (!k || seen[k]) return;
    seen[k] = 1; out.push(name);
  }
  (S.meta.stores || []).forEach(add);
  S.items.forEach(function (i) { if (!i.del && i.loc) add(i.loc); });
  return out.sort(function (a, b) { return String(a).localeCompare(String(b), "ar"); });
}
function addStore(n) { return resolveStore(n); }
function renameStore(from, to) {
  to = String(to == null ? "" : to).trim();
  if (!from || !to || from === to) return false;
  if (!Array.isArray(S.meta.stores)) S.meta.stores = [];
  var ix = S.meta.stores.indexOf(from);
  if (ix >= 0) S.meta.stores[ix] = to; else S.meta.stores.push(to);
  S.items.forEach(function (i) { if (i.loc === from) { i.loc = to; i.upd = nowMs(); } });
  S.lines.forEach(function (l) { if (l.loc === from) { l.loc = to; l.upd = nowMs(); } });
  S.meta.upd = nowMs(); pendingPush = true; save();
  return true;
}
function delStore(n) {
  S.meta.stores = (S.meta.stores || []).filter(function (x) { return x !== n; });
  S.items.forEach(function (i) { if (i.loc === n && !i.del) { i.loc = ""; i.upd = nowMs(); } });
  S.meta.upd = nowMs(); pendingPush = true; save();
}
function storeChips(active) {
  var stores = storeNames();
  if (!stores.length) return "";
  return '<div class="chips" id="storeChips">' +
    '<button class="chip' + (normStore(active) ? "" : " on") + '" data-st="">' + L("كل المخازن", "All warehouses") + '</button>' +
    stores.map(function (n) { return '<button class="chip' + (normStore(active) === normStore(n) ? " on" : "") + '" data-st="' + esc(n) + '">📍 ' + esc(n) + '</button>'; }).join("") +
    '</div>';
}
function itemById(id) { return S.items.filter(function (i) { return i.id === id; })[0]; }
function norm(s) { return String(s == null ? "" : s).trim().toLowerCase(); }
function findByCode(v) {
  var q = norm(v);
  if (!q) return null;
  return liveItems().filter(function (i) { return norm(i.code) === q || norm(i.barcode) === q; })[0] || null;
}
function searchItems(q) {
  q = norm(q);
  var arr = liveItems();
  if (!q) return arr;
  return arr.filter(function (i) {
    return norm(i.name).indexOf(q) >= 0 || norm(i.code).indexOf(q) >= 0 || norm(i.barcode) === q || norm(i.loc).indexOf(q) >= 0;
  });
}
function upsertItem(o) {
  var it = o.id ? itemById(o.id) : null;
  if (!it) { it = { id: uid("i"), upd: 0 }; S.items.push(it); }
  ["code", "name", "barcode", "unit", "loc"].forEach(function (k) { it[k] = String(o[k] == null ? "" : o[k]).trim(); });
  it.bookQty = num(o.bookQty); it.cost = num(o.cost);
  it.upd = nowMs(); it.del = false;
  pendingPush = true; save();
  return it;
}
function sessById(id) { return S.sessions.filter(function (s) { return s.id === id; })[0]; }
function linesOf(sid) { return S.lines.filter(function (l) { return l.sid === sid; }); }
function lineOf(sid, iid) { return S.lines.filter(function (l) { return l.sid === sid && l.iid === iid; })[0]; }
function openSessions() { return S.sessions.filter(function (s) { return s.status === "open"; }).sort(function (a, b) { return b.createdAt - a.createdAt; }); }
function sessStats(sid) {
  var ls = linesOf(sid), counted = 0, diffs = 0, shortage = 0, excess = 0, matched = 0;
  ls.forEach(function (l) {
    if (l.qty == null || l.qty === "") return;
    counted++;
    var d = (Number(l.qty) || 0) - (Number(l.book) || 0);
    if (Math.abs(d) < 1e-9) { matched++; return; }
    diffs++;
    var val = d * (Number(l.cost) || 0);
    if (val < 0) shortage += -val; else excess += val;
  });
  return { total: ls.length, counted: counted, left: ls.length - counted, diffs: diffs, matched: matched, shortage: shortage, excess: excess, net: excess - shortage, pct: ls.length ? Math.round(counted / ls.length * 100) : 0 };
}

/* ================= header / chrome ================= */
function paintNet() {
  var bar = document.getElementById("netBar");
  var u = window.JardAuth && JardAuth.user;
  if (!navigator.onLine) {
    bar.hidden = false; bar.className = "netbar";
    bar.textContent = (window.JardAuth && JardAuth.user && localDirty)
      ? L("أوفلاين — شغلك بيتحفظ على الجهاز، وفيه تعديلات مستنية الرفع أول ما النت يرجع", "Offline — your work is saved on this device; changes will upload when you are back online")
      : L("أوفلاين — كل الشغل بيتحفظ على الجهاز، وهيتزامن أول ما النت يرجع", "Offline — everything is saved on this device and syncs when you are back online");
    return;
  }
  if (u && syncState.busy) { bar.hidden = false; bar.className = "netbar on"; bar.textContent = L("بيتم الحفظ على حسابك…", "Saving to your account…"); return; }
  if (u && syncState.err) { bar.hidden = false; bar.className = "netbar"; bar.textContent = L("الحفظ السحابي مش متاح دلوقتي — شغلك محفوظ على الجهاز، وهنحاول تلقائي", "Cloud save unavailable — your work is saved on this device; retrying automatically"); return; }
  if (u && localDirty) { bar.hidden = false; bar.className = "netbar"; bar.textContent = L("فيه تعديلات مستنية الرفع على حسابك…", "Changes waiting to be saved to your account…"); return; }
  if (u && syncState.last) { bar.hidden = false; bar.className = "netbar on"; bar.textContent = L("محفوظ على حسابك · آخر مزامنة ", "Saved to your account · last sync ") + fmtTime(syncState.last); return; }
  bar.hidden = true;
}
window.addEventListener("online", function () { paintNet(); doSync(); });
window.addEventListener("offline", paintNet);
document.addEventListener("visibilitychange", function () {
  if (document.visibilityState === "hidden") { flushSave(); return; }
  if (navigator.onLine && (syncState.err || localDirty)) doSync();
});
window.addEventListener("pagehide", flushSave);
window.addEventListener("beforeunload", flushSave);

/* ================= router ================= */
var app = null;
function go(hash) { location.hash = hash; }
function route() {
  var h = (location.hash || "").replace(/^#\/?/, "");
  var p = h.split("/").filter(function (x) { return x !== ""; });
  var v = p[0] || "home";
  closeSheet();
  $$(".tabbar a").forEach(function (a) { a.classList.toggle("on", a.getAttribute("data-tab") === v || (v === "session" && a.getAttribute("data-tab") === "sessions") || (v === "count" && a.getAttribute("data-tab") === "sessions") || (v === "audit" && a.getAttribute("data-tab") === "more") || (v === "stores" && a.getAttribute("data-tab") === "more")); });
  document.body.classList.toggle("focus-mode", v === "count");
  app.scrollTop = 0; window.scrollTo(0, 0);
  if (v === "home") return viewHome();
  if (v === "items") return viewItems(p[1]);
  if (v === "sessions") return viewSessions();
  if (v === "session") return viewSession(p[1], p[2] || "count");
  if (v === "count") return viewCount(p[1], p[2] || "");
  if (v === "reports") return viewReports(p[1]);
  if (v === "more") return viewMore();
  if (v === "audit") return viewAudit();
  if (v === "settings") return viewSettings();
  if (v === "stores") return viewStores();
  if (v === "store") return viewStore(decodeURIComponent(p.slice(1).join("/")));
  if (v === "about") return viewAbout();
  return viewHome();
}

/* ================= home ================= */
function viewHome() {
  var items = liveItems(), opens = openSessions();
  var cur = opens[0] ? sessById(opens[0].id) : null;
  var st = cur ? sessStats(cur.id) : null;
  var countedToday = S.lines.filter(function (l) { return l.at && new Date(l.at).toDateString() === new Date().toDateString(); }).length;
  var html = "";
  if (!items.length) {
    html += '<div class="panel center"><div class="empty"><div class="big">📦</div>' +
      '<h2>' + L("ابدأ بجرد أول مخزن", "Start your first stocktake") + '</h2>' +
      '<p class="muted">' + L("استورد أصنافك من Excel أو CSV، أو ضيف صنف باليد، وبعدها اعمل جلسة جرد وابدأ العد.", "Import your items from Excel or CSV, or add one by hand, then create a count session and start counting.") + '</p></div>' +
      '<div class="stack"><button class="btn p block" id="hImport">📥 ' + L("استيراد أصناف من Excel/CSV", "Import items from Excel/CSV") + '</button>' +
      '<button class="btn block" id="hAdd">➕ ' + L("إضافة صنف يدوي", "Add an item") + '</button>' +
      '<button class="btn ghost block" id="hDemo">✨ ' + L("جرّب ببيانات تجريبية", "Try with sample data") + '</button></div></div>';
    app.innerHTML = html;
    $("#hImport").onclick = openImport;
    $("#hAdd").onclick = function () { openItemForm(null); };
    $("#hDemo").onclick = seedDemo;
    return;
  }
  html += '<div class="stats">' +
    '<div class="stat"><div class="k">' + L("أصناف", "Items") + '</div><div class="v">' + fmt(items.length, 0) + '</div></div>' +
    '<div class="stat teal"><div class="k">' + L("جلسات مفتوحة", "Open sessions") + '</div><div class="v">' + fmt(opens.length, 0) + '</div></div>' +
    '<div class="stat"><div class="k">' + L("عدّيات النهاردة", "Counts today") + '</div><div class="v">' + fmt(countedToday, 0) + '</div></div>' +
    '<div class="stat ' + (st && (st.shortage || st.excess) ? "bad" : "") + '"><div class="k">' + L("صافي فرق الجلسة", "Session net diff") + '</div><div class="v">' + (st ? money(st.net) : money(0)) + '</div></div>' +
    '</div>';

  if (cur) {
    html += '<div class="panel"><div class="panel-h"><h2>' + esc(cur.name) + '</h2><span class="badge open">' + L("مفتوحة", "Open") + '</span></div>' +
      '<div class="muted" style="font-size:12.5px;margin-bottom:8px">' + L("تاريخ", "Date") + " " + fmtDate(cur.date) + ' · ' + L("معدود", "counted") + " " + st.counted + "/" + st.total + '</div>' +
      '<div class="prog"><i style="width:' + st.pct + '%"></i></div>' +
      '<div class="grid3" style="margin-top:10px">' +
      '<div class="stat tight" style="box-shadow:none;padding:8px"><div class="k">' + L("فروقات", "Diffs") + '</div><div class="v" style="font-size:18px">' + st.diffs + '</div></div>' +
      '<div class="stat" style="box-shadow:none;padding:8px"><div class="k">' + L("عجز", "Short") + '</div><div class="v diff-neg" style="font-size:18px">' + fmt(st.shortage, 2) + '</div></div>' +
      '<div class="stat" style="box-shadow:none;padding:8px"><div class="k">' + L("زيادة", "Excess") + '</div><div class="v diff-pos" style="font-size:18px">' + fmt(st.excess, 2) + '</div></div>' +
      '</div>' +
      '<div class="row" style="margin-top:12px"><button class="btn p grow" id="goCount">🔢 ' + L("ابدأ العد", "Start counting") + '</button>' +
      '<button class="btn grow" id="goSess">' + L("تفاصيل الجلسة", "Session") + '</button></div></div>';
  } else {
    html += '<div class="panel"><div class="panel-h"><h2>' + L("جلسة جرد جديدة", "New count session") + '</h2></div>' +
      '<p class="muted" style="font-size:13px">' + L("الجلسة بتاخد نسخة من أرصدة الأصناف الدفترية دلوقتي، فالفرق بيفضل ثابت حتى لو عدّلت الأصناف بعدين.", "A session snapshots the current book balances, so the differences stay fixed even if you edit items later.") + '</p>' +
      '<button class="btn p block" id="newSess">➕ ' + L("ابدأ جلسة جرد", "Create a session") + '</button></div>';
  }

  html += '<div class="panel"><div class="panel-h"><h3>' + L("اختصارات", "Quick actions") + '</h3></div><div class="grid2">' +
    '<button class="btn" id="qScan">📷 ' + L("مسح باركود", "Scan barcode") + '</button>' +
    '<button class="btn" id="qImport">📥 ' + L("استيراد أصناف", "Import items") + '</button>' +
    '<button class="btn" id="qExport">📤 ' + L("تصدير الأصناف", "Export items") + '</button>' +
    '<button class="btn" id="qReports">📊 ' + L("التقارير", "Reports") + '</button></div></div>';

  app.innerHTML = html;

  var b;
  if ((b = $("#goCount"))) b.onclick = function () { go("#/session/" + cur.id + "/count"); };
  if ((b = $("#goSess"))) b.onclick = function () { go("#/session/" + cur.id + "/diff"); };
  if ((b = $("#newSess"))) b.onclick = newSessionFlow;
  $("#qScan").onclick = function () { scanFlow(null); };
  $("#qImport").onclick = openImport;
  $("#qExport").onclick = function () { exportItemsXlsx(); };
  $("#qReports").onclick = function () { go("#/reports"); };
}



/* ================= items ================= */
var itemsQuery = "", itemsFilter = "all", itemsStore = "";
function viewItems() {
  app.innerHTML =
    '<div class="searchbar"><span class="mag">🔍</span><input id="q" type="search" placeholder="' + L("ابحث بالاسم أو الكود أو الباركود", "Search by name, code or barcode") + '" value="' + esc(itemsQuery) + '"></div>' +
    storeChips(itemsStore) +
    '<div class="row" style="margin-bottom:10px"><button class="btn p grow sm" id="addItem">➕ ' + L("صنف جديد", "New item") + '</button>' +
    '<button class="btn grow sm" id="imp">📥 ' + L("استيراد", "Import") + '</button>' +
    '<button class="btn grow sm" id="exp">📤 ' + L("تصدير", "Export") + '</button></div>' +
    '<div id="itemsList"></div>';
  $("#q").addEventListener("input", debounce(function (e) { itemsQuery = e.target.value; paintItems(); }, 120));
  $("#addItem").onclick = function () { openItemForm(null); };
  $("#imp").onclick = openImport;
  $("#exp").onclick = function () { exportItemsXlsx(itemsStore); };
  var chips = $("#storeChips");
  if (chips) chips.onclick = function (e) { var b = e.target.closest("[data-st]"); if (!b) return; itemsStore = b.getAttribute("data-st") || ""; viewItems(); };
  paintItems();
}
function paintItems() {
  var box = $("#itemsList"); if (!box) return;
  var list = searchItems(itemsQuery).sort(function (a, b) { return String(a.name).localeCompare(String(b.name), "ar"); });
  if (itemsStore) list = list.filter(function (i) { return normStore(i.loc) === normStore(itemsStore); });
  if (!list.length) {
    var why = itemsQuery ? L("مفيش نتائج للبحث ده", "No matches for this search")
      : (itemsStore ? L("مفيش أصناف في مخزن «" + itemsStore + "»", "No items in warehouse \u00ab" + itemsStore + "\u00bb") : L("مفيش أصناف لسه", "No items yet"));
    box.innerHTML = '<div class="empty"><div class="big">🔍</div><p>' + esc(why) + '</p>' +
      ((itemsStore || itemsQuery) ? '<button class="btn sm" id="clrFilter">' + L("اعرض كل الأصناف", "Show all items") + '</button>' : '') + '</div>';
    var cf = $("#clrFilter");
    if (cf) cf.onclick = function () { itemsStore = ""; itemsQuery = ""; viewItems(); };
    return;
  }
  var shown = list.slice(0, 300);
  box.innerHTML = '<div class="muted" style="font-size:12px;margin-bottom:6px">' + fmt(list.length, 0) + ' ' + L("صنف", "items") + (list.length > 300 ? L(" — بيظهر أول ٣٠٠", " — showing first 300") : "") + '</div>' +
    '<div class="list">' + shown.map(function (i) {
      return '<div class="item-row" data-item="' + i.id + '">' +
        '<div class="main"><div class="nm">' + esc(i.name || "—") + '</div>' +
        '<div class="sub"><span dir="ltr">' + esc(i.code || "") + '</span>' + (i.loc ? '<span>📍 ' + esc(i.loc) + '</span>' : '') + (i.barcode ? '<span dir="ltr">' + esc(i.barcode) + '</span>' : '') + '</div></div>' +
        '<button class="qty" data-book="' + i.id + '" title="' + L("تعديل الرصيد الدفتري", "Edit book qty") + '">' + fmtQ(i.bookQty) + '<small>' + esc(i.unit || L("وحدة", "unit")) + '</small><span class="pen">✏️</span></button></div>';
    }).join("") + '</div>';
  box.onclick = function (e) {
    var q = e.target.closest("[data-book]");
    if (q) { e.stopPropagation(); var itq = itemById(q.getAttribute("data-book")); if (itq) editBookQty(itq); return; }
    var r = e.target.closest("[data-item]");
    if (r) openItemForm(itemById(r.getAttribute("data-item")));
  };
}
/* مسح كل الأصناف — الجلسات والتقارير بتفضل */
/* ============ مسح كل حاجة والبدء من جديد ============
   بيمسح: مستند Firestore نفسه (DELETE) + IndexedDB + localStorage + جلسة الدخول.
   لو مسح السحابة فشل، بنوقف قبل أي مسح محلي عشان البيانات ما ترجعش بعدين. */
async function wipeEverything() {
  wipeGuard = true;
  try { clearTimeout(saveTimer); saveTimer = null; } catch (e) {}
  try { clearTimeout(retryTimer); retryTimer = null; } catch (e) {}
  pendingPush = false;
  var signedIn = !!(window.JardAuth && JardAuth.user);
  var cloud = { tried: false, ok: true, status: 0 };
  if (signedIn) {
    cloud.tried = true;
    if (!navigator.onLine) { cloud.ok = false; cloud.status = 0; }
    else {
      try { var r = await JardAuth.wipe(); cloud.ok = !!r.ok; cloud.status = r.status || 0; }
      catch (e) { cloud.ok = false; cloud.status = 0; }
    }
    if (!cloud.ok) { wipeGuard = false; return { signedIn: true, cloud: cloud }; }
  }
  /* الجهاز */
  S.items = []; S.sessions = []; S.lines = []; S.audit = [];
  S.meta = Object.assign({}, DEF_META, { stores: [] });
  try { await writeLocal(); } catch (e) {}
  try {
    await new Promise(function (res) {
      try {
        if (db && db.close) { try { db.close(); } catch (e) {} }
        var q = indexedDB.deleteDatabase(DB_NAME);
        q.onsuccess = function () { res(true); }; q.onerror = function () { res(false); }; q.onblocked = function () { res(false); };
        setTimeout(function () { res(true); }, 2500);
      } catch (e) { res(false); }
    });
  } catch (e) {}
  try {
    var ks = []; for (var i = 0; i < localStorage.length; i++) ks.push(localStorage.key(i));
    ks.forEach(function (k) { if (k && k.indexOf('jard') === 0) localStorage.removeItem(k); });
  } catch (e) {}
  return { signedIn: signedIn, cloud: cloud };
}

function wipeAllFlow() {
  autoBackup(L("قبل مسح كل حاجة", "before deleting everything"));
  var ni = liveItems().length, ns = S.sessions.length, nst = (S.meta.stores || []).length;
  var signedIn = !!(window.JardAuth && JardAuth.user);
  var em = signedIn ? esc(JardAuth.user.email || "") : "";
  var delAr = "• كل الأصناف (" + ni + " صنف)<br>• كل جلسات الجرد (" + ns + ") وعدّياتها وفروقاتها وتقاريرها<br>• سجل التغييرات<br>• قائمة المخازن (" + nst + ")<br>• الإعدادات: الاسم، الدور، العملة" +
    (signedIn ? "<br>• النسخة السحابية على حسابك (" + em + ")<br>• جلسة الدخول على الجهاز" : "<br>• مفيش نسخة سحابية — إنت مش مسجّل دخول");
  var delEn = "• All items (" + ni + ")<br>• All count sessions (" + ns + ") with counts, differences and reports<br>• Change log<br>• Warehouse list (" + nst + ")<br>• Settings: name, role, currency" +
    (signedIn ? "<br>• The cloud copy on your account (" + em + ")<br>• The sign-in session on this device" : "<br>• No cloud copy — you are not signed in");
  var w = sheet('<div class="stack">' +
    '<div class="panel tight" style="background:var(--bad-l);border-color:#F6C9C9">' +
    '<div style="font-weight:800;color:var(--bad);margin-bottom:6px">' + L("هيتشال نهائيًا:", "Permanently deleted:") + '</div>' +
    '<div style="font-size:13.5px;line-height:1.8">' + L(delAr, delEn) + '</div></div>' +
    '<div class="panel tight">' +
    '<div style="font-weight:800;margin-bottom:6px">' + L("هيفضل:", "Stays:") + '</div>' +
    '<div style="font-size:13.5px;line-height:1.7">' + L("مفيش حاجة. البرنامج هيرجع زي أول مرة، وهتحتاج تسجّل دخول تاني لو عايز السحابة.", "Nothing. The app goes back to first run, and you will need to sign in again if you want the cloud copy.") + '</div></div>' +
    '<div class="muted" style="font-size:12.5px">' + L("مفيش رجوع بعد المسح. نزّل نسخة احتياطية الأول لو ممكن تحتاجها.", "This cannot be undone. Download a backup first if you may need it.") + '</div>' +
    '<button class="btn sm block" id="wpBk">⬇️ ' + L("خد نسخة احتياطية الأول", "Download a backup first") + '</button>' +
    '<button class="btn danger block" id="wpHold" style="position:relative;overflow:hidden">' +
      '<span id="wpFill" style="position:absolute;inset-inline-start:0;top:0;bottom:0;width:0;background:rgba(255,255,255,.28)"></span>' +
      '<span style="position:relative">🧨 ' + L("اضغط باستمرار ثانيتين للمسح", "Press and hold 2 seconds to delete") + '</span></button>' +
    '<div class="muted" style="font-size:12px;text-align:center">' + L("لو شلت إيدك قبل الثانيتين، مفيش حاجة هتتمسح.", "If you lift your finger early, nothing is deleted.") + '</div>' +
    '<div id="wpMsg" style="font-size:12.5px;text-align:center;color:var(--bad)"></div>' +
    '</div>', { title: L("مسح كل حاجة", "Delete everything") });
  var msg = $("#wpMsg", w);
  $("#wpBk", w).onclick = function () {
    var data = JSON.stringify({ app: "jard", v: 1, at: nowMs(), items: S.items, sessions: S.sessions, lines: S.lines, audit: S.audit, meta: S.meta }, null, 1);
    download("jard-backup-" + todayISO() + ".json", new Blob([data], { type: "application/json" }));
    toast(L("اتنزّلت النسخة", "Backup downloaded"), "ok");
  };
  var btn = $("#wpHold", w), fill = $("#wpFill", w), t0 = 0, timer = null, done = false;
  function stopHold() { clearInterval(timer); timer = null; if (!done && fill) fill.style.width = "0"; }
  function startHold(e) {
    if (e && e.preventDefault) e.preventDefault();
    if (timer || done) return;
    msg.textContent = "";
    t0 = nowMs();
    timer = setInterval(async function () {
      var p = Math.min(1, (nowMs() - t0) / 2000);
      if (fill) fill.style.width = Math.round(p * 100) + "%";
      if (p < 1) return;
      done = true; clearInterval(timer); timer = null;
      btn.disabled = true;
      msg.style.color = "var(--ink)";
      msg.textContent = L("بيتمسح…", "Deleting…");
      var r = await wipeEverything();
      if (r.signedIn && !r.cloud.ok) {
        done = false; btn.disabled = false;
        if (fill) fill.style.width = "0";
        msg.style.color = "var(--bad)";
        msg.innerHTML = L("مفيش حاجة اتمسحت. مقدرتش أمسح النسخة السحابية على حسابك (" + (r.cloud.status ? "خطأ " + r.cloud.status : "مشكلة نت") + "). اتأكد من النت وجرب تاني.",
                          "Nothing was deleted. I could not delete the cloud copy on your account (" + (r.cloud.status ? "error " + r.cloud.status : "network") + "). Check your connection and try again.");
        return;
      }
      msg.style.color = "var(--ink)";
      msg.textContent = L("اتمسح كل حاجة. البرنامج هيفتح زي أول مرة…", "Everything deleted. The app will open as first run…");
      setTimeout(function () { location.replace(location.origin + location.pathname + "?wiped=1#/home"); }, 1000);
    }, 60);
  }
  btn.addEventListener("pointerdown", startHold);
  btn.addEventListener("pointerup", stopHold);
  btn.addEventListener("pointercancel", stopHold);
  btn.addEventListener("pointerleave", stopHold);
  btn.addEventListener("touchstart", function (e) { e.preventDefault(); startHold(e); }, { passive: false });
  btn.addEventListener("touchend", stopHold);
  btn.addEventListener("contextmenu", function (e) { e.preventDefault(); });
}

function clearAllItemsFlow() {
  var n = liveItems().length;
  autoBackup(L("قبل مسح كل الأصناف", "before clearing all items"));
  var w = sheet('<div class="stack">' +
    '<div class="panel tight" style="background:var(--bad-l);border-color:#F6C9C9">' +
    '<div style="font-weight:800;color:var(--bad);margin-bottom:6px">' + L("هيتشال نهائيًا:", "Permanently deleted:") + '</div>' +
    '<div style="font-size:13.5px;line-height:1.7">' + L("كل الأصناف (" + n + " صنف) — الأكواد، الباركود، الوحدة، الرصيد الدفتري، التكلفة، والمخزن المرتبط بكل صنف.", "All items (" + n + ") — codes, barcodes, units, book balances, costs, and each item\'s warehouse.") + '</div></div>' +
    '<div class="panel tight">' +
    '<div style="font-weight:800;margin-bottom:6px">' + L("هيفضل زي ما هو:", "Stays as it is:") + '</div>' +
    '<div style="font-size:13.5px;line-height:1.7">' + L("جلسات الجرد القديمة وعدّياتها وتقاريرها، سجل التغييرات، قائمة المخازن، الإعدادات، والحساب.", "Past count sessions with their counts and reports, the change log, the warehouse list, settings, and your account.") + '</div></div>' +
    '<div class="muted" style="font-size:12.5px">' + L("مفيش رجوع بعد المسح. نزّل نسخة احتياطية الأول لو مش متأكد.", "This cannot be undone. Download a backup first if you are not sure.") + '</div>' +
    '<button class="btn sm block" id="clrBk">⬇️ ' + L("تنزيل نسخة احتياطية", "Download a backup") + '</button>' +
    '<button class="btn danger block" id="clrHold" style="position:relative;overflow:hidden">' +
      '<span id="clrFill" style="position:absolute;inset-inline-start:0;top:0;bottom:0;width:0;background:rgba(255,255,255,.28)"></span>' +
      '<span style="position:relative">🗑️ ' + L("اضغط باستمرار ثانيتين للمسح", "Press and hold 2 seconds to delete") + '</span></button>' +
    '<div class="muted" style="font-size:12px;text-align:center">' + L("لو شلت إيدك قبل الثانيتين، مفيش حاجة هتتمسح.", "If you lift your finger early, nothing is deleted.") + '</div>' +
    '</div>', { title: L("مسح كل الأصناف", "Delete all items") });
  $("#clrBk", w).onclick = function () {
    var data = JSON.stringify({ app: "jard", v: 1, at: nowMs(), items: S.items, sessions: S.sessions, lines: S.lines, audit: S.audit, meta: S.meta }, null, 1);
    download("jard-backup-" + todayISO() + ".json", new Blob([data], { type: "application/json" }));
    toast(L("اتنزّلت النسخة", "Backup downloaded"), "ok");
  };
  var btn = $("#clrHold", w), fill = $("#clrFill", w), t0 = 0, timer = null, done = false;
  function stopHold() {
    clearInterval(timer); timer = null;
    if (!done && fill) fill.style.width = "0";
  }
  function startHold(e) {
    if (e && e.preventDefault) e.preventDefault();
    if (timer || done) return;
    t0 = nowMs();
    timer = setInterval(function () {
      var p = Math.min(1, (nowMs() - t0) / 2000);
      if (fill) fill.style.width = Math.round(p * 100) + "%";
      if (p >= 1) {
        done = true; clearInterval(timer); timer = null;
        S.items = [];
        log("items.clear", n + " صنف");
        pendingPush = true; saveNow();
        closeSheet();
        toast(L("اتمسحت كل الأصناف — الجلسات والتقارير زي ما هي", "All items deleted — sessions and reports are unchanged"), "ok");
        go("#/items"); paintItems();
        setTimeout(function () { route(); }, 50);
        /* لو فيه حساب: نرفع الحالة الفاضية على طول، وإلا السحب بيرجّع الأصناف من السحابة */
        if (window.JardAuth && JardAuth.user) {
          localDirty = true;
          JardAuth.push(snapshot(), true).then(function (ok) {
            if (ok) { localDirty = false; syncState.last = nowMs(); syncState.err = ""; }
            else {
              syncState.err = "push";
              toast(L("اتمسحت على الجهاز — الرفع للسحابة فشل، ممكن ترجع مع أول مزامنة. جرّب تمسح تاني والنت شغال.", "Deleted on this device — the cloud upload failed, so they may come back on the next sync. Try again with a working connection."), "err");
            }
            paintNet();
          }).catch(function () { syncState.err = "push"; paintNet(); });
        }
      }
    }, 60);
  }
  btn.addEventListener("pointerdown", startHold);
  btn.addEventListener("pointerup", stopHold);
  btn.addEventListener("pointercancel", stopHold);
  btn.addEventListener("pointerleave", stopHold);
  btn.addEventListener("touchstart", function (e) { e.preventDefault(); startHold(e); }, { passive: false });
  btn.addEventListener("touchend", stopHold);
  btn.addEventListener("contextmenu", function (e) { e.preventDefault(); });
}

/* تعديل الرصيد الدفتري على طول من شاشة الأصناف (مش العدّية) */
function editBookQty(it) {
  var w = sheet('<div class="stack">' +
    '<div class="panel tight" style="box-shadow:none"><div style="font-weight:800">' + esc(it.name || "—") + '</div>' +
    '<div class="muted" style="font-size:12.5px">' + (it.code ? '<span dir="ltr">' + esc(it.code) + '</span> · ' : '') + L("الوحدة: ", "unit: ") + esc(it.unit || "-") + (it.loc ? " · 📍 " + esc(it.loc) : "") + '</div></div>' +
    '<label class="fld">' + L("الرصيد الدفتري", "Book qty") + '<input id="bkq" inputmode="decimal" autocomplete="off" value="' + fmtQ(it.bookQty) + '"></label>' +
    '<div class="muted" style="font-size:12.5px;line-height:1.7">' + L("ده الرصيد الدفتري (اللي المفروض يكون في المخزن). العدّية بتتسجل من شاشة الجرد وبتتقارن بالرصيد ده.", "This is the book quantity (what should be in stock). Counts are recorded in the count screen and compared against it.") + '</div>' +
    '<button class="btn p block" id="bkSave">' + L("حفظ الرصيد", "Save book qty") + '</button>' +
    '<div id="bkNote" class="muted" style="font-size:12px;text-align:center"></div></div>', { title: L("تعديل الرصيد الدفتري", "Edit book qty") });
  var inp = $("#bkq", w);
  setTimeout(function () { try { inp.focus(); inp.select(); } catch (e) {} }, 260);
  function commit() {
    var from = Number(it.bookQty) || 0, to = num(inp.value);
    if (inp.value.trim() === "") { toast(L("اكتب الرصيد", "Enter a quantity"), "err"); return; }
    if (Math.abs(from - to) < 1e-9) { closeSheet(); return; }
    it.bookQty = to; it.upd = nowMs();
    /* بنود الجلسات المفتوحة بتاخد الرصيد الجديد عشان الفروقات تتحسب صح */
    var n = 0;
    S.lines.forEach(function (l) {
      if (l.iid === it.id) { var ss = sessById(l.sid); if (ss && ss.status === "open") { l.book = to; l.upd = nowMs(); n++; } }
    });
    log("book.set", (it.name || "") + ": " + fmtQ(from) + " ← " + fmtQ(to) + (n ? " · " + n + " " + L("بند جرد", "count line") : ""));
    pendingPush = true; saveNow();
    closeSheet();
    toast(L("اتحفظ الرصيد الدفتري", "Book qty saved"), "ok");
    if (location.hash.indexOf("#/items") === 0) paintItems(); else route();
  }
  $("#bkSave", w).onclick = commit;
  inp.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); commit(); } });
}

function openItemForm(it) {
  if (!isAdmin() && it) { toast(L("المراجع مش بيعدّل الأصناف", "Reviewers cannot edit items"), "err"); return; }
  var isNew = !(it && it.id);
  var v = it || { code: "", name: "", barcode: "", unit: L("قطعة", "pc"), bookQty: 0, cost: 0, loc: "" };
  var w = sheet(
    '<div class="stack">' +
    '<label class="fld">' + L("كود الصنف", "Item code") + '<input id="f_code" value="' + esc(v.code) + '" inputmode="text"></label>' +
    '<label class="fld">' + L("الاسم", "Name") + '<input id="f_name" value="' + esc(v.name) + '"></label>' +
    '<div class="grid2"><label class="fld">' + L("باركود", "Barcode") + '<input id="f_bc" value="' + esc(v.barcode) + '" inputmode="numeric"></label>' +
    '<label class="fld">' + L("الوحدة", "Unit") + '<input id="f_unit" value="' + esc(v.unit) + '"></label></div>' +
    '<div class="grid2"><label class="fld">' + L("الرصيد الدفتري", "Book qty") + '<input id="f_book" inputmode="decimal" value="' + fmtQ(v.bookQty) + '"></label>' +
    '<label class="fld">' + L("تكلفة الوحدة", "Unit cost") + '<input id="f_cost" inputmode="decimal" value="' + fmtQ(v.cost) + '"></label></div>' +
    '<div class="fld"><span>' + L("المخزن", "Warehouse") + '</span><div class="row" style="gap:8px">' +
      '<select id="f_loc" style="flex:1"><option value="">' + L("— بدون مخزن —", "— no warehouse —") + '</option>' +
      storeNames().map(function (n) { return '<option value="' + esc(n) + '"' + (n === v.loc ? " selected" : "") + '>📍 ' + esc(n) + '</option>'; }).join("") + '</select>' +
      '<button type="button" class="btn sm p" id="f_locAdd" style="white-space:nowrap">＋ ' + L("مخزن جديد", "New") + '</button>' +
    '</div>' +
    '<div class="row" style="gap:8px;margin-top:6px;display:none" id="f_locNewWrap">' +
      '<input id="f_locNew" type="text" autocomplete="off" spellcheck="false" placeholder="' + L("اكتب اسم المخزن الجديد", "New warehouse name") + '" style="flex:1">' +
      '<button type="button" class="btn sm p" id="f_locNewOk" style="white-space:nowrap">' + L("إضافة", "Add") + '</button>' +
    '</div></div>' +
    '<div class="row"><button class="btn grow" id="fCancel">' + L("إلغاء", "Cancel") + '</button><button class="btn p grow" id="fSave">' + L("حفظ", "Save") + '</button></div>' +
    (isNew ? "" : '<button class="btn danger block" id="fDel">' + L("حذف الصنف", "Delete item") + '</button>') +
    '</div>', { title: isNew ? L("صنف جديد", "New item") : L("تعديل الصنف", "Edit item") });

  $("#fCancel", w).onclick = closeSheet;
  /* إضافة مخزن من غير أي شيت: خانة جوه نفس الفورم (الكتابة فيها متجرّبة وشغالة) */
  $("#f_locAdd", w).onclick = function () {
    var wrap = $("#f_locNewWrap", w);
    wrap.style.display = "flex";
    var el = $("#f_locNew", w);
    try { el.focus(); } catch (e) {}
  };
  function addFromField() {
    var n = String($("#f_locNew", w).value || "").trim();
    if (!n) { toast(L("اكتب اسم المخزن الأول", "Type the warehouse name first"), "err"); return; }
    n = addStore(n);
    var sel = $("#f_loc", w);
    var opt = document.createElement("option");
    opt.value = n; opt.textContent = "📍 " + n; opt.selected = true;
    sel.appendChild(opt); sel.value = n;
    $("#f_locNew", w).value = "";
    $("#f_locNewWrap", w).style.display = "none";
    toast(L("اتضاف المخزن واتحدد للصنف", "Warehouse added and selected"), "ok");
  }
  $("#f_locNewOk", w).onclick = addFromField;
  $("#f_locNew", w).addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); addFromField(); } });
  $("#fSave", w).onclick = function () {
    var name = $("#f_name", w).value.trim();
    if (!name) { toast(L("اكتب اسم الصنف", "Enter the item name"), "err"); return; }
    var code = $("#f_code", w).value.trim();
    if (code && liveItems().some(function (x) { return x.id !== (it && it.id) && norm(x.code) === norm(code); })) {
      toast(L("الكود ده مستخدم لصنف تاني", "That code is used by another item"), "err"); return;
    }
    var loc = $("#f_loc", w).value;
    upsertItem({ id: it && it.id ? it.id : null, code: code, name: name, barcode: $("#f_bc", w).value, unit: $("#f_unit", w).value, bookQty: $("#f_book", w).value, cost: $("#f_cost", w).value, loc: loc });
    log(isNew ? "item.add" : "item.edit", name + (code ? " · " + code : ""));
    closeSheet(); toast(L("اتحفظ", "Saved"), "ok");
    if (location.hash.indexOf("#/items") === 0) paintItems(); else route();
  };
  if (!isNew) $("#fDel", w).onclick = async function () {
    if (!(await confirmBox(L("حذف الصنف؟ الفروقات القديمة في الجلسات هتفضل زي ما هي.", "Delete this item? Past session lines stay as they are."), L("حذف", "Delete")))) return;
    it.del = true; it.delAt = nowMs(); it.upd = it.delAt;
    markGone("i", it.id);
    S.items = S.items.filter(function (x) { return x.id !== it.id; });
    pendingPush = true; save(); syncPush();
    log("item.del", it.name); closeSheet(); toast(L("اتحذف", "Deleted"), "ok"); paintItems();
  };
}

/* ================= sessions ================= */
function newSessionFlow() {
  if (!isAdmin()) { toast(L("إنشاء الجلسات للمسؤول بس", "Only the admin can create sessions"), "err"); return; }
  if (!liveItems().length) { toast(L("ضيف أصناف الأول", "Add items first"), "err"); return; }
  var stores = storeNames();
  var w = sheet('<div class="stack">' +
    '<label class="fld">' + L("اسم الجلسة", "Session name") + '<input id="s_name" value="' + L("جرد ", "Stocktake ") + fmtDate(todayISO()) + '"></label>' +
    '<label class="fld">' + L("المخزن", "Warehouse") + '<select id="s_loc"><option value="">' + L("كل المخازن", "All warehouses") + '</option>' +
      stores.map(function (n) { return '<option value="' + esc(n) + '">📍 ' + esc(n) + ' (' + liveItems().filter(function (i) { return i.loc === n; }).length + ')</option>'; }).join("") + '</select></label>' +
    '<label class="fld">' + L("التاريخ", "Date") + '<input id="s_date" type="date" value="' + todayISO() + '"></label>' +
    '<label class="fld">' + L("ملاحظة (اختياري)", "Note (optional)") + '<input id="s_note" placeholder="' + L("مثال: جرد نهاية السنة", "e.g. year-end count") + '"></label>' +
    '<div class="muted" style="font-size:12.5px" id="s_hint">' + L("هتتاخد نسخة من أرصدة ", "Book balances for ") + fmt(liveItems().length, 0) + L(" صنف دلوقتي.", " items are snapshotted now.") + '</div>' +
    '<div class="row"><button class="btn grow" data-close="1">' + L("إلغاء", "Cancel") + '</button><button class="btn p grow" id="s_ok">' + L("إنشاء", "Create") + '</button></div></div>',
    { title: L("جلسة جرد جديدة", "New count session") });
  $("#s_loc", w).onchange = function () {
    var loc = $("#s_loc", w).value;
    var n = loc ? liveItems().filter(function (i) { return i.loc === loc; }).length : liveItems().length;
    $("#s_hint", w).textContent = L("هتتاخد نسخة من أرصدة ", "Book balances for ") + fmt(n, 0) + L(" صنف دلوقتي.", " items are snapshotted now.");
  };
  $("#s_ok", w).onclick = function () {
    var loc = $("#s_loc", w).value;
    var pool = loc ? liveItems().filter(function (i) { return i.loc === loc; }) : liveItems();
    if (!pool.length) { toast(L("مفيش أصناف في المخزن ده", "No items in that warehouse"), "err"); return; }
    var name = $("#s_name", w).value.trim() || L("جرد ", "Stocktake ") + fmtDate(todayISO());
    var date = $("#s_date", w).value || todayISO();
    var note = $("#s_note", w).value.trim();
    var sid = uid("s");
    S.sessions.push({ id: sid, name: name, date: date, note: note, loc: loc || "", status: "open", createdAt: nowMs(), closedAt: 0, by: S.meta.me.name || "", upd: nowMs() });
    pool.forEach(function (i) {
      S.lines.push({ id: sid + "|" + i.id, sid: sid, iid: i.id, code: i.code, name: i.name, barcode: i.barcode || "", unit: i.unit, book: Number(i.bookQty) || 0, cost: Number(i.cost) || 0, loc: i.loc || "", qty: null, at: 0, by: "", note: "", upd: nowMs() });
    });
    log("session.new", name + " · " + date + " · " + pool.length + (loc ? " · " + loc : ""));
    pendingPush = true; save();
    closeSheet(); toast(L("اتعملت الجلسة", "Session created"), "ok");
    go("#/session/" + sid + "/count");
  };
}
function viewSessions() {
  var list = S.sessions.slice().sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); });
  var html = '<div class="panel-h"><h1>' + L("جلسات الجرد", "Count sessions") + '</h1><button class="btn p sm" id="ns">➕ ' + L("جلسة جديدة", "New") + '</button></div>';
  if (!list.length) {
    html += '<div class="empty"><div class="big">📋</div><p>' + L("مفيش جلسات لسه. اعمل جلسة وابدأ العد.", "No sessions yet. Create one and start counting.") + '</p></div>';
  } else {
    html += '<div class="list">' + list.map(function (s) {
      var st = sessStats(s.id);
      return '<div class="item-row" data-sid="' + s.id + '">' +
        '<div class="main"><div class="nm">' + esc(s.name) + '</div>' +
        '<div class="sub"><span>' + fmtDate(s.date) + '</span><span>' + st.counted + "/" + st.total + ' ' + L("معدود", "counted") + '</span>' +
        (st.diffs ? '<span class="' + (st.net < 0 ? "diff-neg" : "diff-pos") + '">' + (st.diffs) + ' ' + L("فرق", "diff") + '</span>' : "") + '</div></div>' +
        '<span class="badge ' + (s.status === "open" ? "open" : "closed") + '">' + (s.status === "open" ? L("مفتوحة", "Open") : L("مغلقة", "Closed")) + '</span></div>';
    }).join("") + '</div>';
  }
  app.innerHTML = html;
  $("#ns").onclick = newSessionFlow;
  app.onclick = function (e) { var r = e.target.closest("[data-sid]"); if (r) go("#/session/" + r.getAttribute("data-sid") + "/count"); };
}

function viewSession(sid, tab) {
  var s = sessById(sid);
  if (!s) { go("#/sessions"); return; }
  var st = sessStats(sid);
  var seg = '<div class="seg">' +
    '<button data-t="count" class="' + (tab === "count" ? "on" : "") + '">🔢 ' + L("العد", "Count") + '</button>' +
    '<button data-t="diff" class="' + (tab === "diff" ? "on" : "") + '">⚖️ ' + L("الفروقات", "Diffs") + '</button>' +
    '<button data-t="prog" class="' + (tab === "prog" ? "on" : "") + '">📈 ' + L("الإنجاز", "Progress") + '</button></div>';
  var head = '<div class="panel tight"><div class="spread"><div><h1 style="margin:0;font-size:18px">' + esc(s.name) + '</h1>' +
    '<div class="muted" style="font-size:12.5px">' + (s.loc ? '📍 ' + esc(s.loc) + ' · ' : '') + fmtDate(s.date) + ' · ' + st.counted + "/" + st.total + ' ' + L("معدود", "counted") + '</div></div>' +
    '<span class="badge ' + (s.status === "open" ? "open" : "closed") + '">' + (s.status === "open" ? L("مفتوحة", "Open") : L("مغلقة", "Closed")) + '</span></div>' +
    '<div class="prog" style="margin-top:9px"><i style="width:' + st.pct + '%"></i></div>' +
    '<div class="grid2" style="margin-top:10px;gap:8px">' +
      '<button class="btn p" id="sessXls" style="min-height:56px;font-size:14px;font-weight:800;line-height:1.25">📊 ' + L("تصدير كشف الجرد", "Export count sheet") + '</button>' +
      '<button class="btn" id="sessDiffXls" style="min-height:56px;font-size:14px;font-weight:800;line-height:1.25">📉 ' + L("تصدير كشف الفروق", "Export differences") + '</button>' +
    '</div>' +
    '<div class="grid2" style="margin-top:8px;gap:8px">' +
      '<button class="btn sm" id="sessPerStore">📦 ' + L("ملف لكل مخزن", "File per warehouse") + '</button>' +
      '<button class="btn sm" id="sessPdf">🖨️ ' + L("طباعة / PDF", "Print / PDF") + '</button>' +
    '</div>' +
    (s.status === "open" && isAdmin()
      ? '<button class="btn n block" id="sessClose" style="margin-top:10px;min-height:50px;font-size:15px;font-weight:800">🔒 ' + L("إغلاق الجلسة", "Close session") + '</button>'
      : '<button class="btn block" id="sessClosed" disabled style="margin-top:10px;min-height:50px;font-size:15px;font-weight:800;background:var(--line-2);color:var(--muted);border-color:var(--line)">✓ ' + L("الجلسة مغلقة", "Session closed") + '</button>') +
    '</div></div>';
  var body = "";
  if (tab === "count") {
    body = '<div class="row" style="margin-bottom:10px"><button class="btn p grow" id="quickCount">🔢 ' + L("عدّ سريع", "Quick count") + '</button>' +
      '<button class="btn grow" id="scanBtn">📷 ' + L("مسح باركود", "Scan") + '</button></div>' +
      '<div class="searchbar"><span class="mag">🔍</span><input id="sq" type="search" placeholder="' + L("ابحث بالاسم أو الكود أو الباركود", "Search name, code or barcode") + '"></div>' +
      '<div id="sessList"></div>';
  } else if (tab === "diff") {
    body = '<div id="diffBox"></div>';
  } else {
    body = '<div id="progBox"></div>';
  }
  app.innerHTML = head + seg + body;
  $$(".seg button").forEach(function (b) { b.onclick = function () { go("#/session/" + sid + "/" + b.getAttribute("data-t")); }; });
  $("#sessXls").onclick = function () { exportSessionXlsx(sid, "both"); };
  $("#sessDiffXls").onclick = function () { exportDiffsXlsx(sid, ""); };
  $("#sessPerStore").onclick = function () { exportPerStoreXlsx(sid); };
  var scb = $("#sessClose");
  if (scb) scb.onclick = function () { closeSessionFlow(sid); };
  $("#sessPdf").onclick = function () { printSession(sid, "both"); };

  if (tab === "count") {
    var q = "";
    var paint = function () {
      var ls = linesOf(sid).filter(function (l) { return !q || norm(l.name).indexOf(norm(q)) >= 0 || norm(l.code).indexOf(norm(q)) >= 0 || norm(l.barcode) === norm(q); });
      ls.sort(function (a, b) { return String(a.name).localeCompare(String(b.name), "ar"); });
      var box = $("#sessList");
      if (!ls.length) { box.innerHTML = '<div class="empty"><p>' + L("مفيش نتائج", "No matches") + '</p></div>'; return; }
      box.innerHTML = '<div class="muted" style="font-size:12px;margin-bottom:6px">' + ls.length + ' ' + L("صنف", "items") + '</div><div class="list">' +
        ls.slice(0, 400).map(function (l) {
          var done = l.qty != null && l.qty !== "";
          var d = done ? (Number(l.qty) - Number(l.book)) : 0;
          return '<div class="item-row' + (done ? " done" : "") + '" data-iid="' + l.iid + '">' +
            '<span class="st">' + (done ? "✓" : "") + '</span>' +
            '<div class="main"><div class="nm">' + esc(l.name) + '</div><div class="sub"><span dir="ltr">' + esc(l.code || "") + '</span>' +
            (l.loc ? '<span>📍 ' + esc(l.loc) + '</span>' : '') + '</div></div>' +
            '<div class="qty">' + (done ? fmtQ(l.qty) : "—") + '<small>' + L("دفتري ", "book ") + fmtQ(l.book) + '</small></div>' +
            (done && Math.abs(d) > 1e-9 ? '<span class="tag" style="background:' + (d < 0 ? "#FDEDED" : "#E6FBF8") + ';color:' + (d < 0 ? "#D64545" : "#0E9488") + '">' + nb((d > 0 ? "+" : "") + fmtQ(d)) + '</span>' : "") +
            '</div>';
        }).join("") + '</div>';
      box.onclick = function (e) { var r = e.target.closest("[data-iid]"); if (r) go("#/count/" + sid + "/" + r.getAttribute("data-iid")); };
    };
    $("#sq").addEventListener("input", debounce(function (e) { q = e.target.value; paint(); }, 120));
    $("#quickCount").onclick = function () {
      var next = linesOf(sid).filter(function (l) { return l.qty == null || l.qty === ""; })[0];
      go("#/count/" + sid + "/" + (next ? next.iid : ""));
    };
    $("#scanBtn").onclick = function () {
      scanFlow(function (code) {
        var l = linesOf(sid).filter(function (x) { return norm(x.code) === norm(code) || norm(x.barcode) === norm(code); })[0];
        if (!l) { toast(L("الصنف ده مش في الجلسة: ", "Not in this session: ") + code, "err"); return; }
        go("#/count/" + sid + "/" + l.iid);
      });
    };
    paint();
  } else if (tab === "diff") {
    paintDiff(sid, $("#diffBox"));
  } else {
    paintProgress(sid, $("#progBox"));
  }
}

/* ================= آلة حاسبة ================= */
function openCalc(onUse) {
  var st = { acc: 0, cur: "0", op: null, fresh: true, done: false };
  function show(v) { return String(v).replace(".", "."); }
  function disp() { var d = $("#cDisp"); if (d) d.textContent = st.cur; }
  function calc(a, b, op) {
    if (op === "+") return a + b;
    if (op === "−") return a - b;
    if (op === "×") return a * b;
    if (op === "÷") return b === 0 ? 0 : a / b;
    return b;
  }
  function press(k) {
    if (k === "C") { st.acc = 0; st.cur = "0"; st.op = null; st.fresh = true; st.done = false; return disp(); }
    if (k === "⌫") { st.cur = st.cur.length > 1 ? st.cur.slice(0, -1) : "0"; return disp(); }
    if (k === "%") { st.cur = String((parseFloat(st.cur) || 0) / 100); st.fresh = true; return disp(); }
    if (k === "+" || k === "−" || k === "×" || k === "÷") {
      if (st.op && !st.fresh) { st.acc = calc(st.acc, parseFloat(st.cur) || 0, st.op); st.cur = String(st.acc); }
      else st.acc = parseFloat(st.cur) || 0;
      st.op = k; st.fresh = true; st.done = false;
      return disp();
    }
    if (k === "=") {
      if (st.op) { st.acc = calc(st.acc, parseFloat(st.cur) || 0, st.op); st.cur = String(Math.round(st.acc * 1000) / 1000); st.op = null; }
      st.fresh = true; st.done = true;
      return disp();
    }
    if (k === ".") { if (st.cur.indexOf(".") < 0) st.cur = (st.fresh || st.cur === "0" ? "0" : st.cur) + "."; st.fresh = false; return disp(); }
    /* رقم */
    if (st.fresh || st.cur === "0") { st.cur = k; st.fresh = false; }
    else st.cur = (st.cur.length < 12 ? st.cur + k : st.cur);
    st.done = false;
    disp();
  }
  var keys = [["C", "fn"], ["⌫", "fn"], ["%", "op"], ["÷", "op"],
    ["7", ""], ["8", ""], ["9", ""], ["×", "op"],
    ["4", ""], ["5", ""], ["6", ""], ["−", "op"],
    ["1", ""], ["2", ""], ["3", ""], ["+", "op"],
    ["0", "w2"], [".", ""], ["=", "eq"]];
  var w = sheet('<div class="stack">' +
    '<div class="calc-disp" id="cDisp">0</div>' +
    '<div class="calc-grid">' + keys.map(function (k) {
      return '<button class="' + k[1] + '" data-ck="' + esc(k[0]) + '">' + esc(k[0]) + '</button>';
    }).join("") + '</div>' +
    '<button class="btn p block" id="cUse">✅ ' + L("استخدم الرقم في الكمية", "Use this number") + '</button>' +
    '<div class="muted" style="font-size:12px;text-align:center">' + L("مثال: ٣ كراتين × ٢٤ = ٧٢", "e.g. 3 boxes × 24 = 72") + '</div>' +
    '</div>', { title: L("آلة حاسبة", "Calculator") });
  $$("[data-ck]", w).forEach(function (b) { b.onclick = function () { press(b.getAttribute("data-ck")); }; });
  $("#cUse", w).onclick = function () {
    var v = Math.round((parseFloat(st.cur) || 0) * 1000) / 1000;
    closeSheet();
    if (typeof onUse === "function") onUse(v);
  };
}

/* إغلاق الجلسة: نص واضح + رسالة بعد الإغلاق */
async function closeSessionFlow(sid) {
  var s = sessById(sid);
  if (!s || s.status !== "open") return;
  var st = sessStats(sid);
  var ok = await confirmBox(
    L("إغلاق الجلسة؟ العدّ هيقف خلاص والأرقام هتثبت زي ما هي. تقدر تشوفها وتصدّرها في أي وقت، لكن مش هينفع ترجع تعدّل العدّ.",
      "Close this session? Counting stops and the numbers freeze as they are. You can still view and export them any time, but you can no longer change the counts.")
    + "\n\n" + L("معدود ", "Counted ") + st.counted + "/" + st.total + " · " + L("فروقات ", "Diffs ") + st.diffs,
    L("إغلاق الجلسة", "Close session"));
  if (!ok) return;
  s.status = "closed"; s.closedAt = nowMs(); s.upd = nowMs();
  log("session.close", s.name);
  pendingPush = true; save();
  toast(L("اتقفلت الجلسة — العدّ اتقفل والأرقام ثابتة", "Session closed — counting is locked and numbers are frozen"), "ok");
  route();
}

/* ================= counting screen ================= */
var cnt = { sid: "", iid: "", buf: "" };
function viewCount(sid, iid) {
  var s = sessById(sid);
  if (!s) { go("#/sessions"); return; }
  var ls = linesOf(sid).slice().sort(function (a, b) { return String(a.name).localeCompare(String(b.name), "ar"); });
  var idx = -1;
  if (iid) idx = ls.map(function (x) { return x.iid; }).indexOf(iid);
  if (idx < 0) {
    idx = 0;
    for (var k = 0; k < ls.length; k++) { if (ls[k].qty == null || ls[k].qty === "") { idx = k; break; } }
  }
  var l = ls[idx];
  if (!l) { app.innerHTML = '<div class="empty"><p>' + L("الجلسة دي ملهاش أصناف.", "This session has no items.") + '</p></div>'; return; }
  cnt.sid = sid; cnt.iid = l.iid; cnt.buf = (l.qty == null || l.qty === "") ? "" : String(l.qty);
  var closed = s.status !== "open";
  var done = ls.filter(function (x) { return x.qty != null && x.qty !== ""; }).length;

  app.innerHTML =
    '<div class="spread" style="margin-bottom:8px"><button class="linkbtn" id="backSess">← ' + L("الجلسة", "Session") + '</button>' +
    '<span class="muted mono" style="font-size:12.5px">' + (idx + 1) + " / " + ls.length + ' · ' + L("معدود ", "counted ") + done + '</span></div>' +
    (closed ? '<div class="panel tight" style="border-color:#F3E1BC;background:#FFF7E6;font-size:13px">' + L("الجلسة مغلقة — العد مقفول. تقدر تشوف الأرقام بس.", "Session is closed — counting is locked. You can still view numbers.") + '</div>' : '') +
    '<div class="panel"><div class="count-hero"><div class="nm">' + esc(l.name) + '</div>' +
    '<div class="meta">' + (l.code ? '<span dir="ltr">' + esc(l.code) + '</span> · ' : "") + (l.loc ? esc(l.loc) + " · " : "") + L("الوحدة: ", "unit: ") + esc(l.unit || "-") + (l.by ? " · " + L("عدّه: ", "counted by: ") + esc(l.by) : "") + '</div></div>' +
    '<div class="qty-display"><input id="qty" inputmode="decimal" value="' + esc(cnt.buf) + '" placeholder="0" aria-label="quantity"><span class="u">' + esc(l.unit || "") + '</span></div>' +
    '<div class="diff-line"><span>' + L("الرصيد الدفتري", "Book qty") + '</span><b class="mono">' + fmtQ(l.book) + '</b></div>' +
    '<div class="diff-line"><span>' + L("الفرق", "Difference") + '</span><b class="mono" id="diffNow">—</b></div>' +
    (l.conflict ? '<div class="panel tight" style="border-color:#F3E1BC;background:#FFF7E6;font-size:13px;line-height:1.7">' +
      '<b style="color:var(--bad)">⚠️ ' + L("الصنف ده عدّه أكتر من واحد بقيم مختلفة:", "More than one person counted this, with different numbers:") + '</b><br>' +
      esc((l.byList || []).map(function (c) { return (c.n || L("بدون اسم", "Unnamed")) + " — " + fmtQ(c.q); }).join(" · ")) + '<br>' +
      L("المسجّل دلوقتي هو آخر عدّية. لو مش صح، اكتب الكمية الصح واحفظ عشان تتحل.", "The recorded number is the latest count. If it is wrong, type the right quantity and save to settle it.") + '</div>' : '') +
    '<div class="quick"><button data-add="1">+1</button><button data-add="5">+5</button><button data-add="10">+10</button><button data-add="0" id="clr">' + L("تفريغ", "Clear") + '</button>' +
    '<button id="calcBtn" class="calcq" title="' + L("آلة حاسبة", "Calculator") + '">🧮</button></div>' +
    '<div class="keypad">' + [1, 2, 3, 4, 5, 6, 7, 8, 9].map(function (n) { return '<button data-k="' + n + '">' + n + '</button>'; }).join("") +
    '<button class="fn" data-k=".">.</button><button data-k="0">0</button><button class="fn" data-k="del">⌫</button></div>' +
    '<div class="row" style="margin-top:10px"><button class="btn grow" id="skip">' + L("تخطي", "Skip") + '</button>' +
    '<button class="btn p grow" id="save" style="flex:2">' + L("حفظ والتالي →", "Save & next →") + '</button></div>' +
    '<div class="row" style="margin-top:8px"><button class="btn sm grow" id="scanHere">📷 ' + L("مسح باركود", "Scan barcode") + '</button>' +
    '<button class="btn sm grow" id="prev">' + L("‹ السابق", "‹ Prev") + '</button></div>' +
    '</div>';

  var inp = $("#qty");
  function paintDiff() {
    var v = inp.value.trim();
    var el = $("#diffNow");
    if (v === "") { el.innerHTML = "—"; el.className = "mono"; return; }
    var d = num(v) - Number(l.book);
    el.innerHTML = nb((d > 0 ? "+" : "") + fmtQ(d)) + (d === 0 ? " ✓" : "");
    el.className = "mono " + (Math.abs(d) < 1e-9 ? "" : (d < 0 ? "diff-neg" : "diff-pos"));
  }
  inp.addEventListener("input", paintDiff); paintDiff();
  inp.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); saveAndNext(); } });

  $$(".keypad button").forEach(function (b) {
    b.onclick = function () {
      if (closed) return;
      var k = b.getAttribute("data-k");
      if (k === "del") inp.value = inp.value.slice(0, -1);
      else if (k === ".") { if (inp.value.indexOf(".") < 0) inp.value = (inp.value || "0") + "."; }
      else inp.value = (inp.value === "0" ? "" : inp.value) + k;
      paintDiff();
    };
  });
  $$(".quick button").forEach(function (b) {
    b.onclick = function () {
      if (closed) return;
      var a = b.getAttribute("data-add");
      if (a === "0") inp.value = "";
      else inp.value = String(num(inp.value) + Number(a));
      paintDiff();
    };
  });
  $("#backSess").onclick = function () { go("#/session/" + sid + "/count"); };
  $("#prev").onclick = function () { var p = ls[Math.max(0, idx - 1)]; go("#/count/" + sid + "/" + p.iid); };
  $("#skip").onclick = function () { var n = ls[Math.min(ls.length - 1, idx + 1)]; go("#/count/" + sid + "/" + n.iid); };
  $("#save").onclick = saveAndNext;
  $("#calcBtn").onclick = function () {
    openCalc(function (n) { inp.value = String(n); paintDiff(); });
  };
  $("#scanHere").onclick = function () {
    scanFlow(function (code) {
      var t = ls.filter(function (x) { return norm(x.code) === norm(code) || norm(x.barcode) === norm(code); })[0];
      if (!t) { toast(L("الصنف مش في الجلسة: ", "Not in session: ") + code, "err"); return; }
      go("#/count/" + sid + "/" + t.iid);
    });
  };

  function saveAndNext() {
    if (closed) { toast(L("الجلسة مغلقة", "Session is closed"), "err"); return; }
    var raw = inp.value.trim();
    if (raw === "") { toast(L("اكتب الكمية المعدودة", "Enter the counted quantity"), "err"); return; }
    var qv = num(raw);
    addContrib(l, qv); l.upd = nowMs();
    log("count.set", l.name + " · " + fmtQ(qv) + " (" + L("دفتري", "book") + " " + fmtQ(l.book) + ")");
    pendingPush = true; save();
    var nxt = null;
    for (var k = idx + 1; k < ls.length; k++) { if (ls[k].qty == null || ls[k].qty === "") { nxt = ls[k]; break; } }
    if (!nxt) for (var j = 0; j < idx; j++) { if (ls[j].qty == null || ls[j].qty === "") { nxt = ls[j]; break; } }
    if (!nxt) { toast(L("خلصت كل الأصناف ✓", "All items counted ✓"), "ok"); go("#/session/" + sid + "/diff"); return; }
    go("#/count/" + sid + "/" + nxt.iid);
  }
}

/* ================= barcode scanner ================= */
function scanFlow(onCode) {
  var w = sheet('<div id="camBox"></div>' +
    '<div class="row" style="margin-top:10px"><input id="manCode" placeholder="' + L("أو اكتب الكود/الباركود", "Or type the code / barcode") + '" inputmode="numeric">' +
    '<button class="btn p" id="manOk">' + L("بحث", "Find") + '</button></div>' +
    '<p class="muted" style="font-size:12px;margin:8px 0 0">' + L("المسح بالكاميرا محتاج متصفح حديث (Chrome على أندرويد) و HTTPS. لو مش متاح، اكتب الكود.", "Camera scanning needs a modern browser (Chrome on Android) and HTTPS. If unavailable, type the code.") + '</p>',
    { title: L("مسح باركود", "Scan barcode") });
  var box = $("#camBox", w);
  var stopped = false, stream = null;
  function stop() {
    stopped = true;
    try { if (stream) stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {}
  }
  var det = ("BarcodeDetector" in window) ? new window.BarcodeDetector({ formats: ["ean_13", "ean_8", "upc_a", "upc_e", "code_128", "code_39", "itf", "codabar", "qr_code"] }) : null;
  if (!det || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    box.innerHTML = '<div class="panel tight center" style="background:var(--bg)"><p style="margin:0;font-size:13px">' + L("كاميرا المسح مش مدعومة في المتصفح ده.", "Camera scanning is not supported in this browser.") + '</p></div>';
  } else {
    box.innerHTML = '<div class="cam-wrap"><video id="cam" playsinline muted></video><div class="cam-frame"></div><div class="cam-hint">' + L("وجّه الكاميرا على الباركود", "Point the camera at the barcode") + '</div></div>';
    navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 } }, audio: false }).then(function (st) {
      stream = st;
      var v = $("#cam", w); v.srcObject = st; v.play();
      var last = "";
      (function tick() {
        if (stopped) return;
        if (v.readyState === 4) {
          det.detect(v).then(function (codes) {
            if (codes && codes.length) {
              var val = String(codes[0].rawValue || "").trim();
              if (val && val !== last) { last = val; stop(); closeSheet(); onCode(val); return; }
            }
          }).catch(function () {}).then(function () { if (!stopped) setTimeout(tick, 220); });
        } else setTimeout(tick, 220);
      })();
    }).catch(function () {
      box.innerHTML = '<div class="panel tight center" style="background:var(--bg)"><p style="margin:0;font-size:13px">' + L("مش قادر أفتح الكاميرا — اسمح بالكاميرا من المتصفح أو اكتب الكود تحت.", "Could not open the camera — allow it in the browser, or type the code below.") + '</p></div>';
    });
  }
  $("#manOk", w).onclick = function () {
    var v = $("#manCode", w).value.trim();
    if (!v) return;
    stop(); closeSheet(); onCode(v);
  };
  w.addEventListener("click", function (e) { if (e.target.closest("[data-close]")) { stop(); } });
  return { stop: stop };
}

/* ================= diffs tab ================= */
var diffFilter = "all", diffStore = "";
function paintDiff(sid, box) {
  var s = sessById(sid), ls = linesOf(sid), st = sessStats(sid);
  var rows = ls.filter(function (l) {
    var done = l.qty != null && l.qty !== "";
    if (diffFilter === "diff") return done && Math.abs(Number(l.qty) - Number(l.book)) > 1e-9;
    if (diffFilter === "left") return !done;
    if (diffFilter === "match") return done && Math.abs(Number(l.qty) - Number(l.book)) <= 1e-9;
    return true;
  });
  if (diffStore) rows = rows.filter(function (l) { return (l.loc || "") === diffStore; });
  rows.sort(function (a, b) { var da = a.qty == null ? 0 : Math.abs(num(a.qty) - num(a.book)) * num(a.cost); var db = b.qty == null ? 0 : Math.abs(num(b.qty) - num(b.book)) * num(b.cost); return db - da; });
  box.innerHTML =
    '<div class="grid3" style="margin-bottom:10px">' +
    '<div class="stat" style="box-shadow:none;padding:9px"><div class="k">' + L("عجز", "Shortage") + '</div><div class="v diff-neg" style="font-size:17px">' + fmt(st.shortage, 2) + '</div></div>' +
    '<div class="stat" style="box-shadow:none;padding:9px"><div class="k">' + L("زيادة", "Excess") + '</div><div class="v diff-pos" style="font-size:17px">' + fmt(st.excess, 2) + '</div></div>' +
    '<div class="stat" style="box-shadow:none;padding:9px"><div class="k">' + L("صافي", "Net") + '</div><div class="v" style="font-size:17px">' + fmt(st.net, 2) + '</div></div></div>' +
    storeChips(diffStore).replace('id="storeChips"', 'id="diffChips"') +
    '<div class="chips">' +
    ["all", "diff", "left", "match"].map(function (f) {
      var lbl = { all: L("الكل", "All"), diff: L("فروقات", "Diffs"), left: L("لسه", "Not counted"), match: L("مطابق", "Matched") }[f];
      return '<button class="chip' + (diffFilter === f ? " on" : "") + '" data-f="' + f + '">' + lbl + '</button>';
    }).join("") + '</div>' +
    '<div class="tbl-wrap"><table class="tbl"><thead><tr><th>' + L("الصنف", "Item") + '</th><th>' + L("المخزن", "Warehouse") + '</th><th class="num">' + L("دفتري", "Book") + '</th><th class="num">' + L("معدود", "Counted") + '</th><th class="num">' + L("الفرق", "Diff") + '</th><th class="num">' + L("القيمة", "Value") + '</th></tr></thead><tbody>' +
    (rows.length ? rows.map(function (l) {
      var done = l.qty != null && l.qty !== "";
      var d = done ? num(l.qty) - num(l.book) : null;
      var val = d == null ? null : d * num(l.cost);
      return '<tr><td>' + esc(l.name) + (l.code ? ' <small dir="ltr">' + esc(l.code) + '</small>' : "") + '</td>' +
        '<td>' + esc(l.loc || "—") + '</td>' +
        '<td class="num">' + nb(fmtQ(l.book)) + '</td>' +
        '<td class="num">' + (done ? nb(fmtQ(l.qty)) : "—") + '</td>' +
        '<td class="num ' + (d == null ? "" : (Math.abs(d) < 1e-9 ? "" : (d < 0 ? "diff-neg" : "diff-pos"))) + '">' + (d == null ? "—" : nb((d > 0 ? "+" : "") + fmtQ(d))) + '</td>' +
        '<td class="num ' + (val == null ? "" : (Math.abs(val) < 1e-9 ? "" : (val < 0 ? "diff-neg" : "diff-pos"))) + '">' + (val == null ? "—" : nb(fmt(val, 2))) + '</td></tr>';
    }).join("") : '<tr><td colspan="6" class="center muted">' + L("مفيش صفوف في الفلتر ده", "No rows for this filter") + '</td></tr>') +
    '</tbody></table></div>' +
    '<div class="row" style="margin-top:10px"><button class="btn sm grow" id="dXlsx">📊 Excel</button><button class="btn sm grow" id="dCsv">📄 CSV</button>' +
    '<button class="btn sm grow" id="dPdf">🖨️ PDF</button></div>';
  $$(".chips .chip[data-f]", box).forEach(function (c) { c.onclick = function () { diffFilter = c.getAttribute("data-f"); paintDiff(sid, box); }; });
  var dc = $("#diffChips", box);
  if (dc) dc.onclick = function (e) { var b = e.target.closest("[data-st]"); if (!b) return; diffStore = b.getAttribute("data-st") || ""; paintDiff(sid, box); };
  $("#dXlsx", box).onclick = function () { exportDiffsXlsx(sid, diffStore); };
  $("#dCsv", box).onclick = function () { exportSessionCsv(sid, "diff"); };
  $("#dPdf", box).onclick = function () { printSession(sid, "diff"); };
}

/* ================= progress tab ================= */
function paintProgress(sid, box) {
  var s = sessById(sid), ls = linesOf(sid), st = sessStats(sid);
  var byLoc = {}, byWho = {};
  ls.forEach(function (l) {
    var k = l.loc || L("بدون مخزن", "No store");
    byLoc[k] = byLoc[k] || { t: 0, c: 0 };
    byLoc[k].t++;
    if (l.qty != null && l.qty !== "") byLoc[k].c++;
    if (l.qty != null && l.qty !== "") {
      var who = (l.byList && l.byList.length) ? l.byList.map(function (c) { return c.n; }) : (l.by ? [l.by] : []);
      who.forEach(function (n) { if (n) byWho[n] = (byWho[n] || 0) + 1; });
    }
  });
  var left = ls.filter(function (l) { return l.qty == null || l.qty === ""; });
  var first = ls.filter(function (l) { return l.at; }).map(function (l) { return l.at; }).sort(function (a, b) { return a - b; })[0];
  var last = ls.filter(function (l) { return l.at; }).map(function (l) { return l.at; }).sort(function (a, b) { return b - a; })[0];
  box.innerHTML =
    '<div class="panel tight"><div class="spread"><div><div class="k muted" style="font-size:12px">' + L("نسبة الإنجاز", "Completion") + '</div>' +
    '<div class="v" style="font-size:26px;font-weight:800">' + st.pct + '%</div></div>' +
    '<div class="center"><div class="k muted" style="font-size:12px">' + L("معدود", "Counted") + '</div><div style="font-weight:800;font-size:18px">' + st.counted + " / " + st.total + '</div></div>' +
    '<div class="center"><div class="k muted" style="font-size:12px">' + L("فروقات", "Diffs") + '</div><div style="font-weight:800;font-size:18px">' + st.diffs + '</div></div></div>' +
    '<div class="prog" style="margin-top:10px"><i style="width:' + st.pct + '%"></i></div></div>' +
    '<div class="panel tight"><h3>' + L("حسب المخزن", "By store") + '</h3>' +
    Object.keys(byLoc).map(function (k) {
      var v = byLoc[k], p = Math.round(v.c / v.t * 100);
      return '<div style="margin-bottom:8px"><div class="spread" style="font-size:13px"><span>' + esc(k) + '</span><b>' + v.c + "/" + v.t + '</b></div><div class="prog" style="height:6px"><i style="width:' + p + '%"></i></div></div>';
    }).join("") + '</div>' +
    (Object.keys(byWho).length ? '<div class="panel tight"><h3>' + L("مين عدّ إيه", "Who counted") + '</h3>' +
      Object.keys(byWho).map(function (k) { return '<div class="kv"><span>' + esc(k) + '</span><b>' + byWho[k] + ' ' + L("صنف", "items") + '</b></div>'; }).join("") + '</div>' : "") +
    '<div class="panel tight"><h3>' + L("لسه ما اتعدهاش (" + left.length + ")", "Not counted yet (" + left.length + ")") + '</h3>' +
    (left.length ? '<div class="list">' + left.slice(0, 15).map(function (l) {
      return '<div class="item-row" data-iid="' + l.iid + '"><div class="main"><div class="nm">' + esc(l.name) + '</div><div class="sub"><span dir="ltr">' + esc(l.code || "") + '</span></div></div><div class="qty">' + fmtQ(l.book) + '</div></div>';
    }).join("") + '</div>' + (left.length > 15 ? '<div class="muted center" style="font-size:12px;margin-top:6px">+ ' + (left.length - 15) + '</div>' : "") : '<p class="muted" style="font-size:13px">' + L("كل الأصناف اتعدت ✓", "Everything is counted ✓") + '</p>') + '</div>' +
    '<div class="panel tight"><h3>' + L("معلومات الجلسة", "Session info") + '</h3>' +
    '<div class="kv"><span>' + L("بدأت", "Started") + '</span><b>' + fmtDT(s.createdAt) + '</b></div>' +
    (first ? '<div class="kv"><span>' + L("أول عدّية", "First count") + '</span><b>' + fmtDT(first) + '</b></div>' : "") +
    (last ? '<div class="kv"><span>' + L("آخر عدّية", "Last count") + '</span><b>' + fmtDT(last) + '</b></div>' : "") +
    (s.closedAt ? '<div class="kv"><span>' + L("اتقفلت", "Closed") + '</span><b>' + fmtDT(s.closedAt) + '</b></div>' : "") +
    (s.note ? '<div class="kv"><span>' + L("ملاحظة", "Note") + '</span><b>' + esc(s.note) + '</b></div>' : "") + '</div>' +
    '<div class="grid2" style="margin-bottom:8px"><button class="btn sm" id="pXlsx">📊 Excel</button><button class="btn sm" id="pPdf">🖨️ PDF</button></div>' +
    (s.status === "open" && isAdmin() ? '<button class="btn n block" id="closeS">🔒 ' + L("إغلاق الجلسة", "Close session") + '</button>' : "") +
    (isAdmin() ? '<button class="btn danger block" id="delS" style="margin-top:8px">' + L("حذف الجلسة", "Delete session") + '</button>' : "");
  $$("[data-iid]", box).forEach(function (r) { r.onclick = function () { go("#/count/" + sid + "/" + r.getAttribute("data-iid")); }; });
  $("#pXlsx", box).onclick = function () { exportSessionXlsx(sid, "both"); };
  $("#pPdf", box).onclick = function () { printSession(sid, "both"); };
  var c = $("#closeS", box);
  if (c) c.onclick = function () { closeSessionFlow(sid); };
  var d = $("#delS", box);
  if (d) d.onclick = async function () {
    if (!(await confirmBox(L("حذف الجلسة وكل عدّياتها؟ مش هينفع ترجع.", "Delete this session and all its counts? This cannot be undone."), L("حذف", "Delete")))) return;
    markGone("s", sid);
    S.sessions = S.sessions.filter(function (x) { return x.id !== sid; });
    S.lines = S.lines.filter(function (x) { return x.sid !== sid; });
    syncPush();
    log("session.del", s.name); pendingPush = true; save(); toast(L("اتحذفت", "Deleted"), "ok"); go("#/sessions");
  };
}

/* ================= import / export ================= */
var HEADMAP = [
  ["code", ["كود", "الكود", "كود الصنف", "كود المادة", "رقم الصنف", "رقم المادة", "الرمز", "رمز", "code", "item code", "sku", "id"]],
  ["name", ["اسم الصنف", "اسم المادة", "اسم المنتج", "الاسم", "البيان", "المادة", "السلعة", "المنتج", "اسم", "الصنف", "name", "item name", "item", "description", "product"]],
  ["barcode", ["الباركود", "باركود", "البركود", "barcode", "ean", "upc", "gtin"]],
  ["unit", ["الوحدة", "وحدة", "وحده", "القياس", "unit", "uom", "measure"]],
  ["bookQty", ["الرصيد الدفتري", "رصيد دفتري", "الرصيد الحالي", "الرصيد الفعلي", "الكمية الحالية", "الكمية الفعلية", "الكمية", "الرصيد", "رصيد", "كمية", "العدد", "qty", "quantity", "on hand", "onhand", "stock", "balance"]],
  ["cost", ["سعر التكلفة", "تكلفة الوحدة", "سعر الشراء", "سعر الوحدة", "التكلفة", "تكلفة", "سعر", "cost", "unit cost", "price"]],
  ["loc", ["المخزن", "مخزن", "المستودع", "مستودع", "الفرع", "فرع", "المحل", "محل", "الموقع", "موقع", "القسم", "store", "location", "warehouse", "branch"]]
];
function mapHeader(row) {
  /* تطابق كامل الأول، وبعدين احتواء — والأطول بيكسب (عشان «باركود» ما تتقراش «كود») */
  var cells = row.map(function (h) { return norm(h).replace(/[()\[\]]/g, " ").replace(/\s+/g, " ").trim(); });
  var cand = [];
  cells.forEach(function (v, i) {
    if (!v) return;
    HEADMAP.forEach(function (h) {
      h[1].forEach(function (w) {
        var nw = norm(w);
        if (!nw) return;
        if (v === nw) cand.push({ k: h[0], i: i, score: 1000 + nw.length });
        else if (v.indexOf(nw) >= 0) cand.push({ k: h[0], i: i, score: nw.length });
      });
    });
  });
  cand.sort(function (a, b) { return b.score - a.score; });
  var map = {}, used = {};
  cand.forEach(function (c) {
    if (map[c.k] != null || used[c.i]) return;
    map[c.k] = c.i; used[c.i] = 1;
  });
  return map;
}
function openImport() {
  var w = sheet('<div class="stack">' +
    '<p class="muted" style="font-size:13px;margin:0">' + L("ارفع ملف Excel (xlsx) أو CSV فيه الأعمدة: كود، اسم، باركود، وحدة، رصيد دفتري، تكلفة، مخزن — بأي ترتيب وبأسماء عربية أو إنجليزية.", "Upload an Excel (xlsx) or CSV file with columns: code, name, barcode, unit, book qty, cost, store — in any order, Arabic or English headers.") + '</p>' +
    '<input type="file" id="impFile" accept=".xlsx,.csv,.txt,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet">' +
    '<div class="muted center" style="font-size:12px">' + L("أو الصق بيانات CSV هنا", "or paste CSV data here") + '</div>' +
    '<textarea id="impPaste" rows="4" placeholder="code,name,qty&#10;A-001,شاي,120"></textarea>' +
    '<button class="btn block" id="impParse">' + L("اقرأ البيانات", "Read data") + '</button>' +
    '<div id="impPrev"></div>' +
    '<div class="muted" style="font-size:12px">' + L("ملاحظة: الاستيراد بالكود — لو الكود موجود بيتحدّث الصنف، ولو مش موجود بيتضاف.", "Note: import matches on code — an existing code updates the item, a new one is added.") + '</div>' +
    '</div>', { title: L("استيراد أصناف", "Import items") });

  var parsed = null, hasHeaderRow = false;
  async function readFile(file) {
    try {
      var rows;
      if (/\.xlsx$/i.test(file.name)) {
        var buf = await file.arrayBuffer();
        rows = await SheetKit.readXlsx(buf);
      } else {
        var ab = await file.arrayBuffer();
        var txt;
        try {
          txt = new TextDecoder("utf-8", { fatal: true }).decode(ab);
        } catch (e) {
          try { txt = new TextDecoder("windows-1256").decode(ab); toast(L("الملف مش UTF-8 — اتقرأ كـWindows-1256", "File is not UTF-8 — read as Windows-1256"), "ok"); }
          catch (e2) { txt = new TextDecoder("utf-8").decode(ab); }
        }
        rows = SheetKit.parseCsv(txt);
      }
      showPreview(rows, file.name);
    } catch (e) {
      var m = String(e && e.message || e);
      if (m.indexOf("no-inflate") >= 0) toast(L("المتصفح ده مش قادر يقرأ xlsx — احفظ الملف CSV واستورده", "This browser cannot read xlsx — save as CSV and import that"), "err");
      else toast(L("مش قادر أقرأ الملف: ", "Could not read the file: ") + m, "err");
    }
  }
  function showPreview(rows, fname) {
    if (!rows || rows.length < 1) { toast(L("الملف فاضي", "The file is empty"), "err"); return; }
    var head = rows[0], map = mapHeader(head);
    var hasHeader = Object.keys(map).length >= 2;
    hasHeaderRow = hasHeader;
    var dataRows = hasHeader ? rows.slice(1) : rows;
    if (!hasHeader) {
      map = { code: 0, name: 1, barcode: 2, unit: 3, bookQty: 4, cost: 5, loc: 6 };
    }
    if (map.name == null) map.name = hasHeader ? head.findIndex(function (h) { return norm(h).indexOf("اسم") >= 0; }) : 1;
    if (map.name == null || map.name < 0) { toast(L("مش لاقي عمود الاسم في الملف", "No name column found in the file"), "err"); return; }
    parsed = { map: map, rows: dataRows, fname: fname || "" };
    var cols = Object.keys(map).filter(function (k) { return map[k] != null && map[k] >= 0; });
    /* فحص الصفوف قبل الاستيراد */
    var noName = 0, noCode = 0, dupCodes = {}, dupCount = 0;
    dataRows.forEach(function (r, ix) {
      var nm = String(r[map.name] || "").trim();
      if (!nm) noName++;
      var cd = map.code != null ? String(r[map.code] || "").trim() : "";
      if (!cd) noCode++;
      else { var k = norm(cd); if (dupCodes[k] != null) dupCount++; else dupCodes[k] = ix; }
    });
    var preview = dataRows.slice(0, 4).map(function (r) {
      return '<tr>' + cols.map(function (k) { return '<td>' + esc(r[map[k]] || "") + '</td>'; }).join("") + '</tr>';
    }).join("");
    var notes = [];
    if (noName) notes.push('⚠️ ' + noName + ' ' + L("صف من غير اسم هيتخطى", "rows without a name will be skipped"));
    if (noCode) notes.push('ℹ️ ' + noCode + ' ' + L("صف من غير كود (هيتطابق بالاسم لو موجود)", "rows with no code (matched by name if it exists)"));
    if (dupCount) notes.push('⚠️ ' + dupCount + ' ' + L("كود مكرر جوه الملف — آخر صف بيكسب", "duplicate codes in the file — the last row wins"));
    $("#impPrev", w).innerHTML = '<div class="panel tight" style="box-shadow:none">' +
      '<div class="spread" style="margin-bottom:6px"><b>' + fmt(dataRows.length, 0) + ' ' + L("صف", "rows") + '</b>' +
      '<small>' + (hasHeader ? L("فيه صف عناوين", "header row found") : L("من غير عناوين — الترتيب الافتراضي", "no header — default order")) + '</small></div>' +
      (notes.length ? '<div class="muted" style="font-size:12.5px;margin-bottom:8px;line-height:1.7">' + notes.join('<br>') + '</div>' : "") +
      '<div class="tbl-wrap"><table class="tbl"><thead><tr>' + cols.map(function (k) { return '<th>' + k + '</th>'; }).join("") + '</tr></thead><tbody>' + preview + '</tbody></table></div>' +
      (map.loc == null ? '<div class="panel tight" style="border-color:#F3E1BC;background:#FFF7E6;margin-top:10px">' +
        '<div style="font-size:13px;font-weight:700;margin-bottom:6px">' + L("الملف مفيهوش عمود مخزن — تحط كل الأصناف في أنهي مخزن؟", "This file has no warehouse column — which warehouse should all items go to?") + '</div>' +
        '<select id="impStore"><option value="">' + L("بدون مخزن", "No warehouse") + '</option>' +
        storeNames().map(function (n) { return '<option value="' + esc(n) + '">📍 ' + esc(n) + '</option>'; }).join("") +
        '<option value="__new">' + L("مخزن جديد…", "New warehouse…") + '</option></select>' +
        '<input id="impStoreNew" placeholder="' + L("اسم المخزن الجديد", "New warehouse name") + '" hidden style="margin-top:8px"></div>' : "") +
      '<div class="row" style="margin-top:10px"><button class="btn grow" id="impCancel">' + L("إلغاء", "Cancel") + '</button>' +
      '<button class="btn p grow" id="impGo">' + L("استورد ", "Import ") + fmt(dataRows.length, 0) + '</button></div></div>';
    var sel = $("#impStore", w);
    if (sel) sel.onchange = function () { var ni = $("#impStoreNew", w); if (ni) ni.hidden = sel.value !== "__new"; };
    $("#impCancel", w).onclick = closeSheet;
    $("#impGo", w).onclick = function () { commitImport(); };
  }
  function commitImport() {
    if (!parsed) return;
    autoBackup(L("قبل استيراد ", "before import ") + (parsed.fname || "CSV"));
    var map = parsed.map, added = 0, updated = 0, skipped = 0, skipRows = [], byStore = {}, noStore = 0;
    var chosenStore = "";
    if (map.loc == null) {
      var selEl = $("#impStore");
      var v = selEl ? selEl.value : "";
      if (v === "__new") { var niEl = $("#impStoreNew"); v = niEl ? String(niEl.value || "").trim() : ""; }
      chosenStore = v ? resolveStore(v) : "";
    }
    parsed.rows.forEach(function (r, ix) {
      var name = String(r[map.name] || "").trim();
      if (!name) { skipped++; if (skipRows.length < 10) skipRows.push(ix + (hasHeaderRow ? 2 : 1)); return; }
      var code = map.code != null ? String(r[map.code] || "").trim() : "";
      var bc = map.barcode != null ? String(r[map.barcode] || "").trim() : "";
      var ex = null;
      if (code) ex = liveItems().filter(function (i) { return norm(i.code) === norm(code); })[0] || null;
      if (!ex && bc) ex = liveItems().filter(function (i) { return norm(i.barcode) === norm(bc); })[0] || null;
      if (!ex && !code && !bc) ex = liveItems().filter(function (i) { return norm(i.name) === norm(name); })[0] || null;
      var locVal = map.loc != null ? String(r[map.loc] == null ? "" : r[map.loc]).trim() : (chosenStore || (ex ? ex.loc : ""));
      if (locVal) locVal = resolveStore(locVal);
      if (locVal) byStore[locVal] = (byStore[locVal] || 0) + 1; else noStore++;
      upsertItem({
        id: ex && ex.id, code: code, name: name, barcode: bc,
        unit: map.unit != null ? r[map.unit] : (ex ? ex.unit : ""),
        bookQty: map.bookQty != null ? r[map.bookQty] : (ex ? ex.bookQty : 0),
        cost: map.cost != null ? r[map.cost] : (ex ? ex.cost : 0),
        loc: locVal
      });
      if (ex) updated++; else added++;
    });
    log("items.import", (parsed.fname || "CSV") + " · +" + added + " / ↻" + updated + (skipped ? " / ✕" + skipped : ""));
    pendingPush = true; saveNow();
    closeSheet();
    showImportResult({ added: added, updated: updated, skipped: skipped, skipRows: skipRows, total: parsed.rows.length, fname: parsed.fname, byStore: byStore, noStore: noStore, hadStoreCol: map.loc != null });
    if (location.hash.indexOf("#/items") === 0) { viewItems(); } else { go("#/items"); }
  }
  function showImportResult(r) {
    var w2 = sheet('<div class="stack">' +
      '<div class="kv"><span>' + L("إجمالي الصفوف", "Total rows") + '</span><b>' + fmt(r.total, 0) + '</b></div>' +
      '<div class="kv"><span>' + L("اتضاف جديد", "Added") + '</span><b class="diff-pos">' + fmt(r.added, 0) + '</b></div>' +
      '<div class="kv"><span>' + L("اتحدّث (كود موجود)", "Updated (existing code)") + '</span><b>' + fmt(r.updated, 0) + '</b></div>' +
      '<div class="kv"><span>' + L("اتخطى", "Skipped") + '</span><b class="' + (r.skipped ? "diff-neg" : "") + '">' + fmt(r.skipped, 0) + '</b></div>' +
      (r.skipped ? '<div class="muted" style="font-size:12.5px">' + L("السبب: صفوف من غير اسم صنف. أرقام الصفوف في الملف: ", "Reason: rows without an item name. Row numbers in the file: ") + r.skipRows.join("، ") + (r.skipped > r.skipRows.length ? " …" : "") + '</div>' : "") +
      '<div class="muted" style="font-size:12.5px">' + L("الأصناف اللي اتخطت مش موجودة في البرنامج. صحّح الملف واستورده تاني لو محتاجها.", "Skipped rows are not in the app. Fix the file and import it again if you need them.") + '</div>' +
      '<div style="font-weight:800;margin-top:6px">' + L("التوزيع على المخازن", "Distribution by warehouse") + '</div>' +
      (Object.keys(r.byStore || {}).length ? Object.keys(r.byStore).sort(function (a, b) { return String(a).localeCompare(String(b), "ar"); }).map(function (k) {
        return '<div class="kv"><span>📍 ' + esc(k) + '</span><b>' + fmt(r.byStore[k], 0) + '</b></div>';
      }).join("") : "") +
      '<div class="kv"><span>' + L("من غير مخزن", "No warehouse") + '</span><b class="' + ((r.noStore || 0) ? "diff-neg" : "") + '">' + fmt(r.noStore || 0, 0) + '</b></div>' +
      ((r.noStore || 0) && r.hadStoreCol ? '<div class="muted" style="font-size:12.5px;color:var(--bad)">' + L("فيه صفوف مخزنها فاضي في الملف — افتح الصنف وحدّد مخزنه.", "Some rows have an empty warehouse in the file — open the item and set its warehouse.") + '</div>' : "") +
      '<button class="btn p block" id="impDone">' + L("تمام", "Done") + '</button></div>', { title: L("نتيجة الاستيراد", "Import result") });
    $("#impDone", w2).onclick = closeSheet;
  }

  $("#impFile", w).addEventListener("change", function (e) { if (e.target.files && e.target.files[0]) readFile(e.target.files[0]); });
  $("#impParse", w).onclick = function () {
    var t = $("#impPaste", w).value.trim();
    if (!t) { toast(L("الصق بيانات أو ارفع ملف", "Paste data or pick a file"), "err"); return; }
    showPreview(SheetKit.parseCsv(t), "paste.csv");
  };
}

function itemRowsForExport(store) {
  var arr = liveItems().filter(function (i) { return !store || normStore(i.loc) === normStore(store); });
  return [["كود", "اسم الصنف", "باركود", "وحدة", "رصيد دفتري", "تكلفة الوحدة", "قيمة الرصيد", "مخزن"]].concat(
    arr.map(function (i) { return [i.code, i.name, i.barcode, i.unit, Number(i.bookQty) || 0, Number(i.cost) || 0, (Number(i.bookQty) || 0) * (Number(i.cost) || 0), i.loc]; })
  );
}
function exportItemsXlsx(store) {
  var bytes = SheetKit.xlsxBytes([{ name: store ? String(store).slice(0, 28) : "الأصناف", rows: itemRowsForExport(store) }]);
  download("jard-items" + (store ? "-" + String(store).replace(/[^\w\u0600-\u06FF-]+/g, "_") : "") + "-" + todayISO() + ".xlsx", new Blob([bytes], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  toast(L("اتصدّر ملف Excel", "Excel file exported"), "ok");
}
function exportItemsCsv(store) {
  download("jard-items-" + todayISO() + ".csv", new Blob([SheetKit.toCsv(itemRowsForExport(store))], { type: "text/csv;charset=utf-8" }));
}
/* ملخص المخازن: من الجلسة لو موجودة، وإلا من أرصدة الأصناف */
function storeSummaryRows(sid) {
  var byLoc = {}, noWh = L("بدون مخزن", "No warehouse");
  var ls = sid ? linesOf(sid) : [];
  if (ls.length) {
    ls.forEach(function (l) {
      var k = l.loc || noWh, o = byLoc[k] || (byLoc[k] = { t: 0, c: 0, d: 0, book: 0, short: 0, exc: 0 });
      o.t++; o.book += num(l.book) * num(l.cost);
      if (l.qty != null && l.qty !== "") {
        o.c++;
        var df = (num(l.qty) - num(l.book)) * num(l.cost);
        if (Math.abs(df) > 1e-9) { o.d++; if (df < 0) o.short += -df; else o.exc += df; }
      }
    });
  } else {
    liveItems().forEach(function (i) {
      var k = i.loc || noWh, o = byLoc[k] || (byLoc[k] = { t: 0, c: 0, d: 0, book: 0, short: 0, exc: 0 });
      o.t++; o.book += (Number(i.bookQty) || 0) * (Number(i.cost) || 0);
    });
  }
  return [["المخزن", "أصناف", "قيمة الرصيد الدفتري", "معدود", "فروقات", "قيمة العجز", "قيمة الزيادة"]]
    .concat(Object.keys(byLoc).sort(function (a, b) { return String(a).localeCompare(String(b), "ar"); }).map(function (k) {
      var o = byLoc[k]; return [k, o.t, o.book, o.c, o.d, -o.short, o.exc];
    }));
}
/* ================= كشف الفروق ================= */
function diffData(sid, store) {
  return linesOf(sid).filter(function (l) {
    var done = l.qty != null && l.qty !== "";
    if (!done) return false;
    if (store && (l.loc || "") !== store) return false;
    return Math.abs(num(l.qty) - num(l.book)) > 1e-9;
  }).map(function (l) {
    var d = num(l.qty) - num(l.book);
    return { loc: l.loc || L("بدون مخزن", "No warehouse"), code: l.code || "", name: l.name || "", unit: l.unit || "",
      book: num(l.book), qty: num(l.qty), diff: d, cost: num(l.cost), val: d * num(l.cost), by: byLabel(l), at: l.at || 0 };
  }).sort(function (a, b) { return Math.abs(b.val) - Math.abs(a.val); });
}
function diffByStoreRows(sid, store) {
  var map = {};
  diffData(sid, store).forEach(function (r) {
    var o = map[r.loc] || (map[r.loc] = { n: 0, short: 0, exc: 0 });
    o.n++; if (r.val < 0) o.short += -r.val; else o.exc += r.val;
  });
  return [["المخزن", "عدد الفروقات", "قيمة العجز", "قيمة الزيادة", "الصافي"]]
    .concat(Object.keys(map).sort(function (a, b) { return String(a).localeCompare(String(b), "ar"); }).map(function (k) {
      var o = map[k]; return [k, o.n, -o.short, o.exc, o.exc - o.short];
    }));
}
function diffSheets(sid, store) {
  var rows = diffData(sid, store), short = 0, exc = 0;
  rows.forEach(function (r) { if (r.val < 0) short += -r.val; else exc += r.val; });
  var head = [["المخزن", "كود", "اسم الصنف", "وحدة", "الرصيد الدفتري", "الكمية المجرودة", "الفرق", "تكلفة الوحدة", "قيمة الفرق", "عدّه", "وقت العد"]];
  var body = rows.map(function (r) {
    return [r.loc, r.code, r.name, r.unit, r.book, r.qty, r.diff, r.cost, r.val, r.by, r.at ? fmtDT(r.at) : ""];
  });
  var s = sessById(sid);
  var meta = [["الجلسة", s ? s.name : ""], ["المخزن", store || "كل المخازن"], ["التاريخ", s ? s.date : todayISO()],
    ["عدد الفروقات", rows.length], ["قيمة العجز", -short], ["قيمة الزيادة", exc], ["صافي الفرق", exc - short]];
  return [{ name: "كشف الفروق", rows: head.concat(body).concat([[""]]).concat(meta) },
          { name: "الفروق حسب المخزن", rows: diffByStoreRows(sid, store) }];
}
function exportDiffsXlsx(sid, store) {
  var bytes = SheetKit.xlsxBytes(diffSheets(sid, store));
  download("jard-diffs-" + todayISO() + (store ? "-" + String(store).replace(/[^\w\u0600-\u06FF-]+/g, "_") : "") + ".xlsx",
    new Blob([bytes], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  toast(L("اتصدّر كشف الفروق", "Difference sheet exported"), "ok");
}
/* ملف إكسل لكل مخزن لوحده: أصنافه وكمياته وفروقه */
function latestSessionForStore(name) {
  var list = S.sessions.slice().sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); });
  for (var i = 0; i < list.length; i++) {
    var ls = linesOf(list[i].id);
    for (var j = 0; j < ls.length; j++) if ((ls[j].loc || "") === name) return list[i].id;
  }
  return "";
}
function storeFileRows(sid, store) {
  var s = sid ? sessById(sid) : null;
  var head = [["المخزن", store], ["الجلسة", s ? s.name : "أرصدة الأصناف"], ["التاريخ", s ? s.date : todayISO()], [""]];
  var cols = [["كود", "اسم الصنف", "وحدة", "الرصيد الدفتري", "الكمية المجرودة", "الفرق", "تكلفة الوحدة", "قيمة الفرق"]];
  var body = [];
  if (sid) {
    linesOf(sid).filter(function (l) { return (l.loc || "") === store; })
      .sort(function (a, b) { return String(a.name).localeCompare(String(b.name), "ar"); })
      .forEach(function (l) {
        var done = l.qty != null && l.qty !== "";
        var d = done ? num(l.qty) - num(l.book) : "";
        body.push([l.code || "", l.name || "", l.unit || "", num(l.book), done ? num(l.qty) : "", d, num(l.cost), done ? d * num(l.cost) : ""]);
      });
  } else {
    liveItems().filter(function (i) { return (i.loc || "") === store; })
      .sort(function (a, b) { return String(a.name).localeCompare(String(b.name), "ar"); })
      .forEach(function (i) {
        body.push([i.code || "", i.name || "", i.unit || "", Number(i.bookQty) || 0, "", "", Number(i.cost) || 0, ""]);
      });
  }
  return head.concat(cols).concat(body);
}
function storeFileList(sid) {
  var names = {};
  if (sid) linesOf(sid).forEach(function (l) { names[l.loc || L("بدون مخزن", "No warehouse")] = 1; });
  else liveItems().forEach(function (i) { names[i.loc || L("بدون مخزن", "No warehouse")] = 1; });
  return Object.keys(names).sort(function (a, b) { return String(a).localeCompare(String(b), "ar"); });
}
function exportPerStoreXlsx(sid) {
  var list = storeFileList(sid);
  if (!list.length) { toast(L("مفيش مخازن تتصدّر", "No warehouses to export"), "err"); return; }
  list.forEach(function (n, i) {
    setTimeout(function () {
      var rows = storeFileRows(sid, n);
      var bytes = SheetKit.xlsxBytes([{ name: String(n).slice(0, 28) || "store", rows: rows }]);
      download("jard-" + String(n).replace(/[^\w\u0600-\u06FF-]+/g, "_") + "-" + todayISO() + ".xlsx",
        new Blob([bytes], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
    }, i * 600);
  });
  toast(L("بيتصدّر ملف لكل مخزن: ", "Exporting one file per warehouse: ") + list.length + " " + L("ملف", "files"), "ok");
}
function exportStoresXlsx(sid) {
  var bytes = SheetKit.xlsxBytes([{ name: "المخازن", rows: storeSummaryRows(sid) }]);
  download("jard-stores-" + todayISO() + ".xlsx", new Blob([bytes], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  toast(L("اتصدّر كشف المخازن", "Warehouse sheet exported"), "ok");
}
function sessionSheets(sid, kind) {
  var s = sessById(sid), ls = linesOf(sid), st = sessStats(sid);
  var diffRows = [["كود", "اسم الصنف", "مخزن", "دفتري", "معدود", "الفرق", "تكلفة الوحدة", "قيمة الفرق", "عدّه"]]
    .concat(ls.filter(function (l) { return l.qty != null && l.qty !== "" && Math.abs(num(l.qty) - num(l.book)) > 1e-9; })
      .map(function (l) { var d = num(l.qty) - num(l.book); return [l.code, l.name, l.loc, num(l.book), num(l.qty), d, num(l.cost), d * num(l.cost), byLabel(l)]; }));
  var progRows = [["البند", "القيمة"], ["اسم الجلسة", s.name], ["المخزن", s.loc || "كل المخازن"], ["التاريخ", s.date], ["الحالة", s.status === "open" ? "مفتوحة" : "مغلقة"],
    ["عدد الأصناف", st.total], ["المعدود", st.counted], ["اللي لسه", st.left], ["نسبة الإنجاز", st.pct + "%"],
    ["عدد الفروقات", st.diffs], ["قيمة العجز", -st.shortage], ["قيمة الزيادة", st.excess], ["الصافي", st.net]];
  var leftRows = [["كود", "اسم الصنف", "مخزن", "الرصيد الدفتري"]]
    .concat(ls.filter(function (l) { return l.qty == null || l.qty === ""; }).map(function (l) { return [l.code, l.name, l.loc, num(l.book)]; }));
  var allRows = [["كود", "اسم الصنف", "مخزن", "دفتري", "معدود", "الفرق", "قيمة الفرق", "عدّه", "وقت العد"]]
    .concat(ls.map(function (l) { var done = l.qty != null && l.qty !== ""; var d = done ? num(l.qty) - num(l.book) : ""; return [l.code, l.name, l.loc, num(l.book), done ? num(l.qty) : "", d, done ? d * num(l.cost) : "", byLabel(l), l.at ? fmtDT(l.at) : ""]; }));
  if (kind === "diff") return [{ name: "الفروقات", rows: diffRows }, { name: "الإنجاز", rows: progRows }];
  return [{ name: "الفروقات", rows: diffRows }, { name: "الإنجاز", rows: progRows }, { name: "اللي لسه", rows: leftRows }, { name: "كل الأصناف", rows: allRows }, { name: "المخازن", rows: storeSummaryRows(sid) }];
}
function exportSessionXlsx(sid, kind) {
  var s = sessById(sid);
  var bytes = SheetKit.xlsxBytes(sessionSheets(sid, kind));
  download("jard-" + String(s.date || todayISO()) + (kind === "diff" ? "-diffs" : "-report") + ".xlsx",
    new Blob([bytes], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  toast(L("اتصدّر ملف Excel", "Excel file exported"), "ok");
}
function exportSessionCsv(sid, kind) {
  var s = sessById(sid), sh = sessionSheets(sid, kind || "diff");
  download("jard-" + String(s.date || todayISO()) + "-" + sh[0].name + ".csv", new Blob([SheetKit.toCsv(sh[0].rows)], { type: "text/csv;charset=utf-8" }));
  toast(L("اتصدّر ملف CSV", "CSV file exported"), "ok");
}

/* ================= print / PDF ================= */
var LOGO = '<svg viewBox="0 0 200 200" width="34" height="34" aria-hidden="true"><g stroke="#fff" stroke-width="8" stroke-linejoin="round">' +
  '<polygon points="100,20 174,61 100,102 26,61" fill="#1E3A5F"/><polygon points="26,61 100,102 100,184 26,143" fill="#0B1F3A"/>' +
  '<polygon points="174,61 100,102 100,184 174,143" fill="#14B8A6"/></g>' +
  '<path d="M121 136 L139 155 L161 112" fill="none" stroke="#fff" stroke-width="15" stroke-linecap="round" stroke-linejoin="round"/></svg>';
function printSession(sid, kind) {
  var s = sessById(sid), ls = linesOf(sid), st = sessStats(sid);
  var diffs = ls.filter(function (l) { return l.qty != null && l.qty !== "" && Math.abs(num(l.qty) - num(l.book)) > 1e-9; })
    .sort(function (a, b) { return Math.abs(num(a.qty) - num(a.book)) * num(a.cost) < Math.abs(num(b.qty) - num(b.book)) * num(b.cost) ? 1 : -1; });
  var left = ls.filter(function (l) { return l.qty == null || l.qty === ""; });
  var byLoc = {};
  ls.forEach(function (l) { var k = l.loc || "—"; byLoc[k] = byLoc[k] || { t: 0, c: 0, d: 0 }; byLoc[k].t++; if (l.qty != null && l.qty !== "") { byLoc[k].c++; if (Math.abs(num(l.qty) - num(l.book)) > 1e-9) byLoc[k].d++; } });
  var html = '<div class="ph"><img src="icon-192.png" width="34" height="34" alt=""><div><h1>جرد — تقرير ' + (kind === "diff" ? "الفروقات" : "الجرد") + '</h1>' +
    '<div style="font-size:9.5pt;color:#444">' + esc(s.name) + ' · ' + fmtDate(s.date) + ' · ' + (s.status === "open" ? "مفتوحة" : "مغلقة") + '</div></div></div>' +
    '<div class="psum"><div>عدد الأصناف<b>' + nb(st.total) + '</b></div><div>المعدود<b>' + nb(st.counted) + '</b></div>' +
    '<div>نسبة الإنجاز<b>' + nb(st.pct + '%') + '</b></div><div>عدد الفروقات<b>' + nb(st.diffs) + '</b></div></div>' +
    '<div class="psum"><div>قيمة العجز<b>' + nb(fmt(-st.shortage, 2)) + '</b></div><div>قيمة الزيادة<b>' + nb(fmt(st.excess, 2)) + '</b></div>' +
    '<div>صافي الفرق<b>' + nb(fmt(st.net, 2)) + '</b></div><div>العملة<b>' + esc(S.meta.cur || "ر.س") + '</b></div></div>';
  if (kind !== "prog") {
    html += '<h2>الفروقات (' + diffs.length + ')</h2><table class="brk"><thead><tr><th>الكود</th><th>الصنف</th><th>المخزن</th><th>دفتري</th><th>معدود</th><th>الفرق</th><th>قيمة الفرق</th><th>عدّه</th></tr></thead><tbody>' +
      (diffs.length ? diffs.map(function (l) {
        var d = num(l.qty) - num(l.book);
        return '<tr><td>' + esc(l.code || "") + '</td><td>' + esc(l.name) + '</td><td>' + esc(l.loc || "") + '</td><td>' + nb(fmtQ(l.book)) + '</td><td>' + nb(fmtQ(l.qty)) + '</td><td>' + nb((d > 0 ? "+" : "") + fmtQ(d)) + '</td><td>' + nb(fmt(d * num(l.cost), 2)) + '</td><td>' + esc(byLabel(l)) + '</td></tr>';
      }).join("") : '<tr><td colspan="8">لا توجد فروقات</td></tr>') + '</tbody></table>';
  }
  html += '<h2>الإنجاز حسب المخزن</h2><table class="brk"><thead><tr><th>المخزن</th><th>أصناف</th><th>معدود</th><th>فروقات</th><th>النسبة</th></tr></thead><tbody>' +
    Object.keys(byLoc).map(function (k) { var v = byLoc[k]; return '<tr><td>' + esc(k) + '</td><td>' + nb(v.t) + '</td><td>' + nb(v.c) + '</td><td>' + nb(v.d) + '</td><td>' + nb(Math.round(v.c / v.t * 100) + '%') + '</td></tr>'; }).join("") +
    '</tbody></table>';
  if (left.length) {
    html += '<h2>لسه ما اتعدهاش (' + left.length + ')</h2><table class="brk"><thead><tr><th>الكود</th><th>الصنف</th><th>المخزن</th><th>الرصيد الدفتري</th></tr></thead><tbody>' +
      left.slice(0, 200).map(function (l) { return '<tr><td>' + esc(l.code || "") + '</td><td>' + esc(l.name) + '</td><td>' + esc(l.loc || "") + '</td><td>' + nb(fmtQ(l.book)) + '</td></tr>'; }).join("") + '</tbody></table>';
  }
  html += '<div class="pf"><span>جرد · jard.itqan-ifrs.com</span><span>' + L("طُبع", "Printed") + ' ' + fmtDT(nowMs()) + '</span></div>';
  document.getElementById("printArea").innerHTML = html;
  setTimeout(function () { window.print(); }, 120);
}

/* ================= reports ================= */
function viewReports(sid) {
  var list = S.sessions.slice().sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); });
  if (!list.length) {
    app.innerHTML = '<h1>' + L("التقارير", "Reports") + '</h1><div class="empty"><div class="big">📊</div><p>' + L("لما تعمل جلسة جرد، التقارير هتظهر هنا.", "Once you create a count session, reports show up here.") + '</p></div>';
    return;
  }
  var sel = sid || (list[0] && list[0].id);
  var st = sessStats(sel), s = sessById(sel);
  app.innerHTML = '<h1>' + L("التقارير", "Reports") + '</h1>' +
    '<div class="chips">' + list.map(function (x) { return '<button class="chip' + (x.id === sel ? " on" : "") + '" data-rs="' + x.id + '">' + esc(x.name) + '</button>'; }).join("") + '</div>' +
    '<div class="panel"><div class="panel-h"><h2>' + esc(s.name) + '</h2><span class="badge ' + (s.status === "open" ? "open" : "closed") + '">' + (s.status === "open" ? L("مفتوحة", "Open") : L("مغلقة", "Closed")) + '</span></div>' +
    '<div class="grid2" style="margin-bottom:10px">' +
    '<div class="stat" style="box-shadow:none"><div class="k">' + L("إنجاز", "Completion") + '</div><div class="v" style="font-size:18px">' + st.pct + '%</div></div>' +
    '<div class="stat" style="box-shadow:none"><div class="k">' + L("فروقات", "Diffs") + '</div><div class="v" style="font-size:18px">' + st.diffs + '</div></div></div>' +
    '<div class="kv"><span>' + L("قيمة العجز", "Shortage value") + '</span><b class="diff-neg">' + fmt(-st.shortage, 2) + '</b></div>' +
    '<div class="kv"><span>' + L("قيمة الزيادة", "Excess value") + '</span><b class="diff-pos">' + fmt(st.excess, 2) + '</b></div>' +
    '<div class="kv"><span>' + L("صافي الفرق", "Net") + '</span><b>' + money(st.net) + '</b></div>' +
    '<div class="kv"><span>' + L("المخزن", "Warehouse") + '</span><b>' + esc(s.loc || L("كل المخازن", "All warehouses")) + '</b></div>' +
    '<div class="grid2" style="margin-top:12px"><button class="btn sm" id="rXlsx">📊 ' + L("كشف الجرد Excel", "Count sheet Excel") + '</button>' +
    '<button class="btn sm" id="rDiffs">📉 ' + L("كشف الفروق Excel", "Differences Excel") + '</button></div>' +
    '<div class="grid2" style="margin-top:8px"><button class="btn p" id="rPdf">🖨️ ' + L("طباعة / حفظ PDF", "Print / save PDF") + '</button>' +
    '<button class="btn" id="rOpen">' + L("افتح الجلسة", "Open session") + '</button></div></div>' +
    '<div class="panel"><div class="panel-h"><h3>' + L("تقرير الأصناف", "Items report") + '</h3></div>' +
    '<div class="muted" style="font-size:13px;margin-bottom:8px">' + fmt(liveItems().length, 0) + ' ' + L("صنف", "items") + ' · ' + L("قيمة المخزون ", "stock value ") + money(liveItems().reduce(function (a, i) { return a + (Number(i.bookQty) || 0) * (Number(i.cost) || 0); }, 0)) + '</div>' +
    '<div class="grid2"><button class="btn sm" id="iXlsx">📊 Excel</button><button class="btn sm" id="iCsv">📄 CSV</button></div></div>' +
    '<div class="panel"><div class="panel-h"><h3>' + L("كشف المخازن", "Warehouse sheet") + '</h3><button class="linkbtn" id="wXls">📊 Excel</button></div>' +
    '<div class="muted" style="font-size:13px;margin-bottom:6px">' + L("أصناف وقيمة كل مخزن، والمعدود والفروقات في الجلسة المختارة.", "Items and value per warehouse, with counted and differences in the selected session.") + '</div>' +
    storeSummaryRows(sel).slice(1).map(function (r) { return '<div class="kv"><span>📍 ' + esc(r[0]) + '</span><b>' + fmt(r[1], 0) + ' ' + L("صنف", "items") + ' · ' + money(r[2]) + '</b></div>'; }).join("") + '</div>' +
    '<div class="panel"><div class="panel-h"><h3>' + L("سجل التغييرات", "Change log") + '</h3><button class="linkbtn" id="rAudit">' + L("الكل", "All") + '</button></div>' +
    '<div class="muted" style="font-size:13px">' + L("آخر ", "Last ") + Math.min(4, S.audit.length) + ' ' + L("حركة", "events") + '</div>' +
    S.audit.slice(0, 4).map(function (a) { return '<div class="kv"><span>' + esc(actLabel(a.act)) + '</span><b>' + esc(a.who) + ' · ' + fmtDT(a.ts) + '</b></div>'; }).join("") + '</div>';
  $$("[data-rs]").forEach(function (c) { c.onclick = function () { viewReports(c.getAttribute("data-rs")); }; });
  $("#rXlsx").onclick = function () { exportSessionXlsx(sel, "both"); };
  $("#rDiffs").onclick = function () { exportDiffsXlsx(sel, ""); };
  $("#rPdf").onclick = function () { printSession(sel, "both"); };
  $("#rOpen").onclick = function () { go("#/session/" + sel + "/diff"); };
  $("#iXlsx").onclick = function () { exportItemsXlsx(""); };
  $("#wXls").onclick = function () { exportStoresXlsx(sel); };
  $("#iCsv").onclick = exportItemsCsv;
  $("#rAudit").onclick = function () { go("#/audit"); };
}

/* ================= audit ================= */
var ACTS = {
  "item.add": ["إضافة صنف", "Item added"], "item.edit": ["تعديل صنف", "Item edited"], "item.del": ["حذف صنف", "Item deleted"],
  "book.set": ["تعديل الرصيد الدفتري", "Book qty edited"],
  "items.import": ["استيراد أصناف", "Items imported"], "session.new": ["جلسة جديدة", "Session created"],
  "session.close": ["إغلاق جلسة", "Session closed"], "session.del": ["حذف جلسة", "Session deleted"],
  "count.set": ["تسجيل عدّية", "Count saved"], "data.clear": ["مسح البيانات", "Data cleared"],
  "data.restore": ["استرجاع نسخة", "Backup restored"], "account.in": ["تسجيل دخول", "Signed in"], "account.out": ["خروج", "Signed out"],
  "items.clear": ["مسح كل الأصناف", "All items deleted"], "store.add": ["إضافة مخزن", "Warehouse added"], "store.rename": ["تعديل مخزن", "Warehouse renamed"], "store.del": ["حذف مخزن", "Warehouse removed"]
};
function actLabel(k) { var v = ACTS[k]; return v ? L(v[0], v[1]) : k; }
var auditQ = "";
function viewAudit() {
  app.innerHTML = '<div class="spread" style="margin-bottom:10px"><h1 style="margin:0">' + L("سجل التغييرات", "Change log") + '</h1><button class="linkbtn" id="aBack">← ' + L("رجوع", "Back") + '</button></div>' +
    '<div class="searchbar"><span class="mag">🔍</span><input id="aq" type="search" placeholder="' + L("ابحث باسم أو حركة", "Search name or action") + '" value="' + esc(auditQ) + '"></div>' +
    '<div id="auditList"></div>';
  $("#aBack").onclick = function () { history.back(); };
  $("#aq").addEventListener("input", debounce(function (e) { auditQ = e.target.value; paintAudit(); }, 120));
  paintAudit();
}
function paintAudit() {
  var box = $("#auditList"); if (!box) return;
  var list = S.audit.filter(function (a) { return !auditQ || norm(a.who).indexOf(norm(auditQ)) >= 0 || norm(a.det).indexOf(norm(auditQ)) >= 0 || norm(actLabel(a.act)).indexOf(norm(auditQ)) >= 0; });
  if (!list.length) { box.innerHTML = '<div class="empty"><p>' + L("مفيش حركات مسجلة", "No recorded activity") + '</p></div>'; return; }
  var byDay = {};
  list.slice(0, 300).forEach(function (a) { var d = new Date(a.ts).toDateString(); (byDay[d] = byDay[d] || []).push(a); });
  box.innerHTML = Object.keys(byDay).map(function (d) {
    return '<div class="panel tight"><div class="muted" style="font-size:12px;margin-bottom:6px">' + fmtDate(new Date(d).toISOString().slice(0, 10)) + '</div>' +
      byDay[d].map(function (a) {
        return '<div class="kv"><span>' + esc(actLabel(a.act)) + (a.det ? ' <small>· ' + esc(a.det) + '</small>' : "") + '</span>' +
          '<b style="font-weight:600;font-size:12.5px;color:var(--muted)">' + esc(a.who) + ' · ' + fmtTime(a.ts) + '</b></div>';
      }).join("") + '</div>';
  }).join("");
}

/* ================= more / settings / about ================= */
function viewMore() {
  var u = window.JardAuth && JardAuth.user;
  app.innerHTML =
    '<h1>' + L("المزيد", "More") + '</h1>' +
    '<div class="panel"><div class="spread"><div><div style="font-weight:800">' + (u ? esc(u.email || "") : L("شغال كضيف", "Working as guest")) + '</div>' +
    '<div class="muted" style="font-size:12.5px">' + (u ? (syncState.last ? L("آخر مزامنة ", "last sync ") + fmtDT(syncState.last) : L("الحساب متصل", "Account connected")) : L("بياناتك على الجهاز ده بس — اعمل حساب لحفظها", "Your data is on this device only — create an account to keep it")) + '</div></div>' +
    '<button class="btn sm p" id="mAcc">' + (u ? L("الحساب", "Account") : L("سجّل دخول", "Sign in")) + '</button></div></div>' +
    '<div class="panel tight"><div class="list">' +
    linkRow("⚙️", L("الإعدادات", "Settings"), "#/settings") +
    linkRow("🧾", L("سجل التغييرات", "Change log"), "#/audit") +
    linkRow("🏬", L("المخازن", "Warehouses"), "#/stores") +
    linkRow("📥", L("استيراد أصناف", "Import items"), "import") +
    linkRow("📤", L("تصدير الأصناف", "Export items"), "export") +
    linkRow("ℹ️", L("عن البرنامج", "About"), "#/about") +
    '</div></div>';
  $("#mAcc").onclick = openAccount;
  $$("[data-href]").forEach(function (r) {
    r.onclick = function () {
      var h = r.getAttribute("data-href");
      if (h === "import") openImport();
      else if (h === "export") exportItemsXlsx();
      else go(h);
    };
  });
}
function viewStores() {
  var stores = storeNames();
  var html = '<div class="spread" style="margin-bottom:10px"><h1 style="margin:0">' + L("المخازن", "Warehouses") + '</h1><button class="linkbtn" id="stBack">← ' + L("رجوع", "Back") + '</button></div>' +
    '<div class="panel"><div class="panel-h"><h3>' + L("مخازنك", "Your warehouses") + '</h3><button class="btn sm p" id="whAdd">➕ ' + L("مخزن جديد", "New warehouse") + '</button></div>' +
    '<div class="row" style="gap:8px;margin-bottom:10px;display:none" id="whAddWrap">' +
      '<input id="whNew" type="text" autocomplete="off" spellcheck="false" placeholder="' + L("اسم المخزن الجديد", "New warehouse name") + '" style="flex:1">' +
      '<button class="btn sm p" id="whNewOk" style="white-space:nowrap">' + L("إضافة", "Add") + '</button></div>' +
    (stores.length ? '<div class="list">' + stores.map(function (n) {
      var c = liveItems().filter(function (i) { return i.loc === n; }).length;
      return '<div class="item-row" data-wh="' + esc(n) + '"><span style="font-size:19px">📍</span>' +
        '<div class="main"><div class="nm">' + esc(n) + '</div><div class="sub">' + fmt(c, 0) + ' ' + L("صنف", "items") + '</div></div><span class="muted">›</span></div>';
    }).join("") + '</div>'
      : '<div class="empty"><div class="big">🏬</div><p>' + L("مفيش مخازن لسه. ضيف مخزن، وبعدها اختاره في الصنف وفي جلسة الجرد.", "No warehouses yet. Add one, then pick it on an item and in a count session.") + '</p></div>') +
    '<div class="muted" style="font-size:12.5px;margin-top:10px">' + L("كل صنف بيتسجل على مخزن، وجلسة الجرد بتتقفل على مخزن واحد أو على الكل. تقدر تغيّر اسم المخزن من هنا وبيتغير في الأصناف والجلسات كلها.", "Each item belongs to a warehouse, and a count session can cover one warehouse or all. Renaming here updates items and sessions too.") + '</div></div>' +
    '<div class="panel"><div class="panel-h"><h3>' + L("كشف المخازن", "Warehouse sheet") + '</h3></div>' +
    '<div class="grid2"><button class="btn sm" id="whXls">📊 ملخص Excel</button><button class="btn sm" id="whCsv">📄 CSV</button></div>' +
    '<div style="margin-top:8px"><button class="btn sm block" id="whPerStore">📦 ' + L("ملف إكسل لكل مخزن", "One Excel file per warehouse") + '</button></div></div>';
  app.innerHTML = html;
  $("#stBack").onclick = function () { go("#/more"); };
  $("#whAdd").onclick = function () {
    $("#whAddWrap").style.display = "flex";
    try { $("#whNew").focus(); } catch (e) {}
  };
  function whAddNow() {
    var n = String(($("#whNew") || {}).value || "").trim();
    if (!n) { toast(L("اكتب اسم المخزن الأول", "Type the warehouse name first"), "err"); return; }
    addStore(n); log("store.add", n); toast(L("اتضاف المخزن", "Warehouse added"), "ok");
    viewStores();
  }
  $("#whNewOk").onclick = whAddNow;
  $("#whNew").addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); whAddNow(); } });
  $("#whXls").onclick = function () { exportStoresXlsx(""); };
  $("#whPerStore").onclick = function () { exportPerStoreXlsx(""); };
  $("#whCsv").onclick = function () { download("jard-stores-" + todayISO() + ".csv", new Blob([SheetKit.toCsv(storeSummaryRows(""))], { type: "text/csv;charset=utf-8" })); };
  $$("[data-wh]").forEach(function (r) {
    r.onclick = function () { go("#/store/" + encodeURIComponent(r.getAttribute("data-wh"))); };
  });
}
function viewStore(name) {
  var items = liveItems().filter(function (i) { return (i.loc || "") === name; });
  var value = items.reduce(function (a, i) { return a + (Number(i.bookQty) || 0) * (Number(i.cost) || 0); }, 0);
  var sid = latestSessionForStore(name);
  var st = sid ? sessStats(sid) : null;
  var ses = sid ? sessById(sid) : null;
  var html = '<div class="spread" style="margin-bottom:10px"><h1 style="margin:0">📍 ' + esc(name) + '</h1><button class="linkbtn" id="swBack">← ' + L("رجوع", "Back") + '</button></div>' +
    '<div class="panel"><div class="grid2">' +
    '<div class="stat" style="box-shadow:none"><div class="k">' + L("أصناف", "Items") + '</div><div class="v">' + fmt(items.length, 0) + '</div></div>' +
    '<div class="stat" style="box-shadow:none"><div class="k">' + L("قيمة الرصيد", "Book value") + '</div><div class="v" style="font-size:17px">' + money(value) + '</div></div></div>' +
    (ses ? '<div class="muted" style="font-size:12.5px;margin-top:6px">' + L("آخر جلسة للمخزن ده: ", "Latest session for this warehouse: ") + esc(ses.name) + ' · ' + fmtDate(ses.date) + (st ? ' · ' + st.counted + '/' + st.total + ' ' + L("معدود", "counted") : '') + '</div>'
      : '<div class="muted" style="font-size:12.5px;margin-top:6px">' + L("مفيش جلسة جرد على المخزن ده لسه — التصدير هيطلع الأرصدة الدفترية بس.", "No count session for this warehouse yet — the export will contain book balances only.") + '</div>') +
    '<div class="stack" style="margin-top:12px">' +
    '<button class="btn p block" id="swItems">📦 ' + L("تصدير أصناف المخزن (Excel)", "Export this warehouse items (Excel)") + '</button>' +
    '<button class="btn block" id="swDiffs"' + (sid ? '' : ' disabled style="opacity:.5"') + '>📉 ' + L("تصدير فروق المخزن (Excel)", "Export this warehouse differences (Excel)") + '</button>' +
    '</div>' +
    '<div class="row" style="margin-top:10px"><button class="btn sm grow" id="swRename">✏️ ' + L("تعديل الاسم", "Rename") + '</button>' +
    '<button class="btn sm grow danger" id="swDel">🗑️ ' + L("شيل المخزن", "Remove") + '</button></div></div>' +
    '<div class="panel"><div class="panel-h"><h3>' + L("أصناف المخزن", "Warehouse items") + '</h3></div>' +
    (items.length ? '<div class="list">' + items.slice(0, 300).map(function (i) {
      return '<div class="item-row" data-si="' + i.id + '"><div class="main"><div class="nm">' + esc(i.name || "—") + '</div>' +
        '<div class="sub"><span dir="ltr">' + esc(i.code || "") + '</span></div></div><div class="qty">' + fmtQ(i.bookQty) + '<small>' + esc(i.unit || "") + '</small></div></div>';
    }).join("") + '</div>' : '<div class="empty"><p>' + L("مفيش أصناف في المخزن ده", "No items in this warehouse") + '</p></div>') +
    '</div>';
  app.innerHTML = html;
  $("#swBack").onclick = function () { go("#/stores"); };
  $("#swItems").onclick = function () {
    var rows = storeFileRows(sid, name);
    var bytes = SheetKit.xlsxBytes([{ name: String(name).slice(0, 28) || "store", rows: rows }]);
    download("jard-" + String(name).replace(/[^\w\u0600-\u06FF-]+/g, "_") + "-" + todayISO() + ".xlsx",
      new Blob([bytes], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
    toast(L("اتصدّرت أصناف المخزن", "Warehouse items exported"), "ok");
  };
  $("#swDiffs").onclick = function () {
    if (!sid) { toast(L("مفيش جلسة جرد على المخزن ده لسه", "No count session for this warehouse yet"), "err"); return; }
    exportDiffsXlsx(sid, name);
  };
  $("#swRename").onclick = function () {
    var wrap = document.createElement("div");
    wrap.className = "row";
    wrap.style.cssText = "gap:8px;margin-top:10px";
    wrap.innerHTML = '<input id="swName" type="text" autocomplete="off" spellcheck="false" value="' + esc(name) + '" style="flex:1">' +
      '<button class="btn sm p" id="swNameOk" style="white-space:nowrap">' + L("حفظ", "Save") + '</button>';
    var host = $("#swRename").parentNode;
    if (document.getElementById("swName")) return;
    host.parentNode.insertBefore(wrap, host.nextSibling);
    try { $("#swName").focus(); } catch (e) {}
    $("#swNameOk").onclick = function () {
      var pick = String($("#swName").value || "").trim();
      if (!pick) { toast(L("اكتب اسم المخزن الأول", "Type the warehouse name first"), "err"); return; }
      if (pick !== name) { renameStore(name, pick); log("store.rename", name + " → " + pick); }
      go("#/store/" + encodeURIComponent(pick));
    };
  };
  $("#swDel").onclick = async function () {
    if (!(await confirmBox(L("تشيل المخزن «" + name + "» من القائمة؟ أصنافه هتفضل زي ما هي بدون مخزن.", "Remove warehouse \"" + name + "\"? Its items stay, with no warehouse."), L("شيل", "Remove")))) return;
    delStore(name); log("store.del", name); toast(L("اتشال المخزن", "Warehouse removed"), "ok"); go("#/stores");
  };
  $$("[data-si]").forEach(function (r) { r.onclick = function () { openItemForm(itemById(r.getAttribute("data-si"))); }; });
}
function linkRow(ic, label, href) {
  return '<div class="item-row" data-href="' + href + '"><span style="font-size:19px">' + ic + '</span><div class="main"><div class="nm">' + label + '</div></div><span class="muted">›</span></div>';
}
function viewSettings() {
  app.innerHTML = '<div class="spread" style="margin-bottom:10px"><h1 style="margin:0">' + L("الإعدادات", "Settings") + '</h1><button class="linkbtn" id="sBack">← ' + L("رجوع", "Back") + '</button></div>' +
    '<div class="panel"><h3>' + L("مين بيعدّ", "Who is counting") + '</h3>' +
    '<div class="stack"><label class="fld">' + L("الاسم", "Name") + '<input id="st_name" value="' + esc(S.meta.me.name) + '" placeholder="' + L("اسمك", "Your name") + '"></label>' +
    '<label class="fld">' + L("الدور", "Role") + '<select id="st_role"><option value="admin"' + (S.meta.me.role === "admin" ? " selected" : "") + '>' + L("مسؤول جرد (كل الصلاحيات)", "Stocktake admin (full access)") + '</option>' +
    '<option value="reviewer"' + (S.meta.me.role === "reviewer" ? " selected" : "") + '>' + L("مراجع (يعدّ ويشوف التقارير بس)", "Reviewer (count + reports only)") + '</option></select></label>' +
    '<label class="fld">' + L("العملة", "Currency") + '<input id="st_cur" value="' + esc(S.meta.cur) + '"></label>' +
    '<button class="btn p" id="st_save">' + L("حفظ", "Save") + '</button></div>' +
    '<div class="muted" style="font-size:12px;margin-top:8px">' + L("الاسم والدور بيتسجلوا مع كل عدّية في سجل التغييرات.", "Name and role are recorded with every count in the change log.") + '</div></div>' +
    '<div class="panel"><h3>' + L("اللغة", "Language") + '</h3><div class="row"><button class="btn grow' + (LANG === "ar" ? " p" : "") + '" id="langAr">العربية</button><button class="btn grow' + (isEn() ? " p" : "") + '" id="langEn">English</button></div></div>' +
    '<div class="panel"><h3>' + L("نسخة الأمان المحلية", "Local safety copy") + '</h3>' +
    '<div class="muted" style="font-size:13px;margin-bottom:8px">' + L("قبل أي عملية خطرة (استيراد، مسح، استرجاع) بنعمل نسخة محلية على الجهاز ده — وبتفضل موجودة حتى بعد «مسح كل حاجة».", "Before any risky step (import, delete, restore) a local safety copy is kept on this device — it survives «delete everything».") + '</div>' +
    '<div id="bakInfo" class="muted" style="font-size:12.5px;margin-bottom:8px">' + L("بتحميل…", "Loading…") + '</div>' +
    '<button class="btn block" id="bakRestore">↩️ ' + L("رجّع آخر نسخة", "Restore last copy") + '</button></div>' +
    '<div class="panel"><h3>' + L("النسخ الاحتياطي", "Backup") + '</h3>' +
    '<div class="muted" style="font-size:13px;margin-bottom:8px">' + L("نزّل نسخة من كل بياناتك (أصناف، جلسات، عدّيات، سجل) كملف واحد، أو استرجعها على جهاز تاني.", "Download everything (items, sessions, counts, log) as one file, or restore it on another device.") + '</div>' +
    '<div class="grid2"><button class="btn sm" id="bkDown">⬇️ ' + L("تنزيل نسخة", "Download") + '</button><button class="btn sm" id="bkUp">⬆️ ' + L("استرجاع", "Restore") + '</button></div>' +
    '<div class="muted" style="font-size:12.5px;margin-top:8px;color:var(--bad)">' + L("وضع الضيف: مفيش نسخة سحابية — بياناتك على الجهاز ده بس. نزّل نسخة احتياطية بانتظام، ولو شلت التطبيق أو مسحت بياناته هتضيع.", "Guest mode: there is no cloud copy — your data is only on this device. Download a backup regularly; uninstalling the app or clearing its data loses everything.") + '</div>' +
    '<input type="file" id="bkFile" accept=".json" hidden></div>' +
    '<div class="panel"><h3>' + L("التطبيق", "App") + '</h3>' +
    '<div class="muted" style="font-size:13px;margin-bottom:8px">' + L("ثبّت جرد على الشاشة الرئيسية عشان يفتح بسرعة ويشتغل أوفلاين.", "Install JARD on your home screen so it opens fast and works offline.") + '</div>' +
    '<button class="btn block" id="instBtn">📲 ' + L("تثبيت التطبيق", "Install app") + '</button></div>' +
    '<div class="panel"><h3 style="color:var(--bad)">' + L("منطقة الخطر", "Danger zone") + '</h3>' +
    '<div class="muted" style="font-size:13px;margin-bottom:8px">' + L("مسح كل الأصناف بس — الجلسات والتقارير هتفضل زي ما هي.", "Delete all items only — sessions and reports stay as they are.") + '</div>' +
    '<button class="btn block" id="clrItems" style="margin-bottom:18px">🗑️ ' + L("مسح كل الأصناف", "Delete all items") + '</button>' +
    '<div class="muted" style="font-size:13px;margin-bottom:8px">' + L("مسح كل حاجة والبدء من جديد — كل البيانات على الجهاز وعلى حسابك تتشال، والبرنامج يرجع زي أول مرة.", "Delete everything and start over — all data on this device and on your account is removed, and the app goes back to first run.") + '</div>' +
    '<button class="btn danger block" id="wipeAll">🧨 ' + L("مسح كل حاجة والبدء من جديد", "Delete everything and start over") + '</button>' +
    '</div>';
  $("#sBack").onclick = function () { go("#/more"); };
  $("#st_save").onclick = function () {
    S.meta.me.name = $("#st_name").value.trim();
    S.meta.me.role = $("#st_role").value;
    S.meta.cur = $("#st_cur").value.trim() || "ر.س";
    pendingPush = true; saveNow(); toast(L("اتحفظ", "Saved"), "ok"); go("#/more");
  };
  $("#langAr").onclick = function () { setLang("ar"); };
  $("#langEn").onclick = function () { setLang("en"); };
  $("#bkDown").onclick = function () {
    var data = JSON.stringify({ app: "jard", v: 1, at: nowMs(), items: S.items, sessions: S.sessions, lines: S.lines, audit: S.audit, meta: S.meta }, null, 1);
    download("jard-backup-" + todayISO() + ".json", new Blob([data], { type: "application/json" }));
    toast(L("اتنزّلت النسخة", "Backup downloaded"), "ok");
  };
  $("#bkUp").onclick = function () { $("#bkFile").click(); };
  $("#bkFile").onchange = async function (e) {
    var f = e.target.files[0]; if (!f) return;
    try {
      var obj = JSON.parse(await f.text());
      if (!obj || obj.app !== "jard" || !Array.isArray(obj.items)) throw new Error("bad");
      if (!(await confirmBox(L("استرجاع النسخة هيستبدل البيانات الحالية على الجهاز. تكمل؟", "Restoring replaces the current data on this device. Continue?"), L("استرجاع", "Restore")))) return;
      await autoBackup(L("قبل استرجاع نسخة", "before restoring a copy"));
      applyRestore(obj, f.name);
      toast(L("اترجعت البيانات", "Data restored"), "ok"); go("#/home");
    } catch (err) { toast(L("الملف مش نسخة صحيحة", "That file is not a valid backup"), "err"); }
  };
  $("#instBtn").onclick = function () { doInstall(); };
  $("#clrItems").onclick = clearAllItemsFlow;
  $("#wipeAll").onclick = wipeAllFlow;
  $("#bakRestore").onclick = function () { restoreLastBackup(); };
  bakGet().then(function (list) {
    var el = $("#bakInfo"); if (!el) return;
    if (!list.length) { el.textContent = L("مفيش نسخة أمان لسه — بتتعمل تلقائي قبل أي عملية خطرة.", "No safety copy yet — one is made automatically before any risky step."); return; }
    el.innerHTML = L("آخر نسخة: ", "Last copy: ") + '<b>' + fmtDT(list[0].at) + '</b>' + (list[0].reason ? " · " + esc(list[0].reason) : "") +
      (list[0].data ? L(" · ", " · ") + fmt((list[0].data.items || []).length, 0) + L(" صنف", " items") + " · " + fmt((list[0].data.sessions || []).length, 0) + L(" جلسة", " sessions") : "");
  });
}
function viewAbout() {
  app.innerHTML = '<div class="spread" style="margin-bottom:10px"><h1 style="margin:0">' + L("عن البرنامج", "About") + '</h1><button class="linkbtn" id="abBack">← ' + L("رجوع", "Back") + '</button></div>' +
    '<div class="panel center"><div style="width:74px;margin:0 auto 8px">' + LOGO + '</div>' +
    '<h2 style="margin-bottom:2px">جرد · JARD</h2><div class="muted" style="font-size:13px">' + L("جرد المخزون والبضائع", "Inventory & stocktaking") + '</div>' +
    '<div class="badge" style="margin-top:8px">v1.0</div></div>' +
    '<div class="panel"><h3>' + L("إيه اللي بيعمله", "What it does") + '</h3>' +
    '<ul class="notes" style="font-size:13.5px;line-height:1.9;padding-inline-start:18px;margin:0">' +
    '<li>' + L("أصناف بالكود والباركود والوحدة والرصيد الدفتري والمخزن.", "Items with code, barcode, unit, book balance and store.") + '</li>' +
    '<li>' + L("جلسات جرد متعددة، وكل جلسة بتاخد نسخة من الأرصدة وقت إنشائها.", "Multiple count sessions, each snapshotting balances at creation.") + '</li>' +
    '<li>' + L("عدّ سريع بكيباد كبير أو مسح باركود، والفرق بيبان فورًا.", "Fast counting with a big keypad or barcode scan, with the difference shown instantly.") + '</li>' +
    '<li>' + L("فروقات بالكمية والقيمة، وتقارير إنجاز، وتصدير Excel/CSV وPDF للطباعة.", "Quantity and value differences, completion reports, Excel/CSV export and print-ready PDF.") + '</li>' +
    '<li>' + L("شغل أوفلاين كامل، ومزامنة على حسابك لما النت يرجع.", "Full offline work, syncing to your account when you are back online.") + '</li>' +
    '<li>' + L("أدوار: مسؤول جرد ومراجع، وسجل بكل تعديل.", "Roles: stocktake admin and reviewer, with a full change log.") + '</li></ul></div>' +
    '<div class="panel"><h3>' + L("خصوصيتك", "Your privacy") + '</h3><p class="muted" style="font-size:13px">' +
    L("بياناتك محفوظة على جهازك. لو عملت حساب، بتتحفظ كمان في حسابك على Firebase (وثيقة واحدة لكل مستخدم، ومفيش حد تاني بيقراها).", "Your data lives on your device. With an account it is also stored in your own Firebase document (one per user, private to you).") + '</p></div>';
  $("#abBack").onclick = function () { go("#/more"); };
}

/* ================= account ================= */
function paintAuth() {
  var slot = document.getElementById("authSlot");
  var u = window.JardAuth && JardAuth.user;
  slot.innerHTML = '<button class="au-pill" id="authBtn">' + (u ? '<span>👤 ' + esc((u.email || "").split("@")[0]) + '</span>' : '<span>👤 ' + L("ضيف", "Guest") + '</span>') + '</button>';
  $("#authBtn").onclick = openAccount;
}
function openAccount() {
  var A = window.JardAuth;
  var u = A && A.user;
  if (u) {
    var w = sheet('<div class="stack">' +
      '<div class="kv"><span>' + L("الإيميل", "Email") + '</span><b>' + esc(u.email || "") + '</b></div>' +
      '<div class="kv"><span>' + L("حالة المزامنة", "Sync") + '</span><b>' + (syncState.err ? L("مش متاحة دلوقتي", "Unavailable now") : (syncState.last ? L("متزامن", "Synced") : L("جاهز", "Ready"))) + '</b></div>' +
      '<div class="kv"><span>' + L("الأصناف", "Items") + '</span><b>' + liveItems().length + '</b></div>' +
      '<div class="kv"><span>' + L("الجلسات", "Sessions") + '</span><b>' + S.sessions.length + '</b></div>' +
      '<button class="btn p" id="acSync">🔄 ' + L("مزامنة الآن", "Sync now") + '</button>' +
      '<button class="btn" id="acOut">' + L("خروج", "Sign out") + '</button>' +
      '</div>', { title: L("حسابك", "Your account") });
    $("#acSync", w).onclick = async function () {
      toast(L("بيزامن…", "Syncing…"));
      var ok = await doSync();
      paintNet();
      toast(ok ? L("كله متزامن", "Everything is synced") : L("المزامنة مش متاحة دلوقتي — شغلك محفوظ على الجهاز", "Sync unavailable right now — your work is saved on this device"), ok ? "ok" : "err");
    };
    $("#acOut", w).onclick = function () { JardAuth.signOut(); log("account.out", ""); closeSheet(); toast(L("خرجت", "Signed out"), "ok"); paintAuth(); paintNet(); };
    return;
  }
  var w2 = sheet('<div class="stack">' +
    '<p class="muted" style="font-size:13px;margin:0">' + L("الحساب بيحفظ جلسات الجرد على السحابة ويفتحها من أي جهاز. الشغل كضيف شغال بالكامل برضه.", "An account keeps your sessions in the cloud and opens them on any device. Guest mode works fully too.") + '</p>' +
    '<label class="fld">' + L("الاسم (اختياري)", "Name (optional)") + '<input id="acName" value="' + esc(S.meta.me.name) + '"></label>' +
    '<label class="fld">' + L("الإيميل", "Email") + '<input id="acEmail" type="email" inputmode="email" autocomplete="email"></label>' +
    '<label class="fld">' + L("كلمة السر", "Password") + '<input id="acPass" type="password" autocomplete="current-password"></label>' +
    '<div class="row"><button class="btn grow p" id="acIn">' + L("دخول", "Sign in") + '</button>' +
    '<button class="btn grow" id="acUp">' + L("حساب جديد", "Create account") + '</button></div>' +
    '<button class="btn g block" id="acGoogle" style="background:#fff;color:#0B1F3A;border-color:#DFE7EF">G  ' + L("الدخول بحساب Google", "Continue with Google") + '</button>' +
    '<div class="muted" id="acNote" style="font-size:12px;margin:-4px 0 2px"></div>' +
    '<button class="linkbtn" id="acReset">' + L("نسيت كلمة السر؟", "Forgot password?") + '</button>' +
    '<div id="acMsg" class="muted" style="font-size:12.5px"></div></div>', { title: L("الحساب", "Account") });
  function say(t, ok) { var m = $("#acMsg", w2); m.textContent = t; m.style.color = ok ? "var(--teal-d)" : "var(--bad)"; }
  (function appGoogleNote() {
    var bridge = !!(window.JardApp && typeof window.JardApp.openGoogle === "function");
    var inApp = /JardApp/i.test(navigator.userAgent);
    var note = $("#acNote", w2), gb = $("#acGoogle", w2);
    if (bridge) {
      note.textContent = L("جوجل هيفتح في المتصفح ويرجع للتطبيق تلقائيًا.", "Google opens in your browser and comes back to the app.");
    } else if (inApp) {
      if (gb) gb.style.display = "none";
      note.textContent = L("سجّل بالإيميل، أو افتح الموقع في المتصفح للدخول بجوجل.", "Sign in with email, or open the site in your browser to use Google.");
    }
  })();
  document.addEventListener("jard-app-signin", function (ev) {
    var d = ev.detail || {};
    if (d.ok) { afterAuth(); } else { say(JardAuth.msg(d.code || "ERR")); }
  });
  function creds() { return { email: $("#acEmail", w2).value.trim(), pass: $("#acPass", w2).value, name: $("#acName", w2).value.trim() }; }
  async function afterAuth() {
    closeSheet(); paintAuth();
    toast(L("اتصلت — بيتم جلب بيانات حسابك…", "Signed in — pulling your data…"), "ok");
    log("account.in", (JardAuth.user && JardAuth.user.email) || "");
    await doSync();
    paintNet(); route();
  }
  $("#acIn", w2).onclick = async function () {
    var c = creds(); if (!c.email || !c.pass) { say(L("اكتب الإيميل وكلمة السر", "Enter email and password")); return; }
    try { await JardAuth.signIn(c.email, c.pass); await afterAuth(); }
    catch (e) { say(JardAuth.msg(e.message)); }
  };
  $("#acUp", w2).onclick = async function () {
    var c = creds(); if (!c.email || !c.pass) { say(L("اكتب الإيميل وكلمة السر", "Enter email and password")); return; }
    if (c.pass.length < 6) { say(L("كلمة السر ٦ حروف على الأقل", "Password must be at least 6 characters")); return; }
    try { await JardAuth.signUp(c.email, c.pass, c.name || S.meta.me.name); await afterAuth(); say(L("اتعمل الحساب — اتحقق من إيميلك لو محتاج", "Account created — check your email if needed"), true); }
    catch (e) { say(JardAuth.msg(e.message)); }
  };
  $("#acGoogle", w2).onclick = function () { JardAuth.google(); };
  $("#acReset", w2).onclick = async function () {
    var e = $("#acEmail", w2).value.trim();
    if (!e) { say(L("اكتب الإيميل الأول", "Enter your email first")); return; }
    try { await JardAuth.reset(e); say(L("اتبعت لينك تغيير كلمة السر على الإيميل", "Password reset link sent"), true); }
    catch (err) { say(JardAuth.msg(err.message)); }
  };
}

/* ================= demo ================= */
function seedDemo() {
  var demo = [
    ["A-1001", "كرتون شاي أحمر 250 جم", "6281000010011", "كرتون", 120, 14.5, "المخزن الرئيسي"],
    ["A-1002", "زيت زيتون بكر 1 لتر", "6281000010028", "زجاجة", 60, 32, "المخزن الرئيسي"],
    ["A-1003", "سكر ناعم 5 كجم", "6281000010035", "كيس", 45, 21.75, "المخزن الرئيسي"],
    ["A-1004", "أرز بسمتي 10 كجم", "6281000010042", "كيس", 30, 58, "المخزن الرئيسي"],
    ["A-1005", "حليب مجفف 900 جم", "6281000010059", "علبة", 80, 26.5, "مخزن الفرع"],
    ["B-2001", "مياه معدنية 40×600 مل", "6281000020017", "كرتون", 200, 9.25, "فرع ٢"],
    ["B-2002", "عصير برتقال 1 لتر", "6281000020024", "عبوة", 96, 6.5, "فرع ٢"],
    ["B-2003", "شوكولاتة ألبان 100 جم", "6281000020031", "قطعة", 150, 4.75, "فرع ٢"],
    ["B-2004", "بسكويت شاي 400 جم", "6281000020048", "علبة", 75, 7.9, "فرع ٢"],
    ["C-3001", "منظف أرضيات 3 لتر", "6281000030015", "جالون", 40, 18.25, "مخزن الفرع"],
    ["C-3002", "صابون سائل 500 مل", "6281000030022", "عبوة", 110, 11.5, "المخزن الرئيسي"],
    ["C-3003", "مناديل ورقية 200", "6281000030039", "علبة", 220, 3.25, "فرع ٢"]
  ];
  demo.forEach(function (d) {
    upsertItem({ code: d[0], name: d[1], barcode: d[2], unit: d[3], bookQty: d[4], cost: d[5], loc: d[6] });
  });
  var sid = uid("s");
  S.sessions.push({ id: sid, name: L("جرد تجريبي", "Sample count"), date: todayISO(), note: L("بيانات تجريبية للتجربة", "Sample data"), status: "open", createdAt: nowMs(), closedAt: 0, by: S.meta.me.name || "", upd: nowMs() });
  liveItems().forEach(function (i) {
    S.lines.push({ id: sid + "|" + i.id, sid: sid, iid: i.id, code: i.code, name: i.name, barcode: i.barcode || "", unit: i.unit, book: Number(i.bookQty) || 0, cost: Number(i.cost) || 0, loc: i.loc || "", qty: null, at: 0, by: "", note: "", upd: nowMs() });
  });
  var ls = linesOf(sid);
  [0, 1, 2, 5, 7, 9].forEach(function (k) {
    if (!ls[k]) return;
    ls[k].qty = Number(ls[k].book) + (k === 1 ? -2 : (k === 5 ? -8 : (k === 9 ? 3 : 0)));
    ls[k].at = nowMs(); ls[k].by = S.meta.me.name || L("تجريبي", "Demo");
  });
  log("items.import", L("بيانات تجريبية", "Sample data"));
  pendingPush = true; saveNow();
  toast(L("جاهز — دي بيانات تجريبية", "Ready — sample data loaded"), "ok");
  go("#/session/" + sid + "/count");
}

/* ================= language / install / boot ================= */
function setLang(l) {
  LANG = l; localStorage.setItem("jard.lang", l);
  applyLang(); paintAuth(); route();
}
var deferredInstall = null;
window.addEventListener("beforeinstallprompt", function (e) { e.preventDefault(); deferredInstall = e; });
function doInstall() {
  if (deferredInstall) { deferredInstall.prompt(); deferredInstall = null; return; }
  toast(L("من قائمة المتصفح اختار «تثبيت التطبيق» أو «إضافة إلى الشاشة الرئيسية».", "From the browser menu choose “Install app” or “Add to Home screen”."));
}

async function boot() {
  app = document.getElementById("app");
  await loadAll();
  try { purgeGone(); } catch (e) {}
  try { dedupeStores(); } catch (e) {}
  if (!S.meta.lang) S.meta.lang = LANG;
  applyLang();
  document.getElementById("langBtn").onclick = function () { setLang(isEn() ? "ar" : "en"); };
  paintAuth();
  paintNet();
  route();
  window.addEventListener("hashchange", route);
  if ("serviceWorker" in navigator) {
    try { navigator.serviceWorker.register("sw.js"); } catch (e) {}
  }
  if (window.JardAuth) {
    JardAuth.onChange(function (u) {
      paintAuth();
      if (u) { syncPull(true).then(function () { paintNet(); if (location.hash.indexOf("#/session") === 0 || location.hash.indexOf("#/home") === 0) route(); }); }
      else paintNet();
    });
  }
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "visible" && window.JardAuth && JardAuth.user && navigator.onLine) syncPull(true).then(paintNet);
  });
  window.addEventListener("jard-sync", function () { paintNet(); });
}
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
else boot();
})();
