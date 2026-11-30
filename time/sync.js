// DarSync: keeps one app's records the same on every device, through Supabase.
//
// The app carries on saving to this device exactly as before. This sits beside it:
// it notices what changed, sends that up, and brings down what changed elsewhere.
// With config.js empty, or signed out, or offline, the app still works on this
// device alone and catches up the next time it can.
//
// The same file is used by each of the personal apps. Each one passes its own `app` name.
//
// How a clash is settled: every record carries the time it was last changed, and the
// newer change wins. Deleting marks the record as deleted but leaves its contents in
// the database, so a mistaken delete can be recovered from Supabase.
(function () {
  'use strict';

  var CFG = window.DAR_CONFIG || {};
  var CONFIGURED = !!(CFG.supabaseUrl && CFG.supabaseKey);
  var TABLE = 'records';

  var opt = null;        // { app, read, write, onStatus, firstConflict, incremental }
  var FULL_EVERY = 7 * 86400000; // an incremental app still re-reads everything once a week
  var sb = null;         // Supabase client
  var user = null;
  var busy = false, again = false, timer = null;
  var state = { mode: CONFIGURED ? 'signedout' : 'off', status: 'idle', email: '', last: 0, pending: 0, msg: '' };

  // ---------- small helpers ----------
  function stable(v) {
    if (v === null || typeof v !== 'object') return JSON.stringify(v === undefined ? null : v);
    if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
    return '{' + Object.keys(v).sort().filter(function (k) { return v[k] !== undefined; })
      .map(function (k) { return JSON.stringify(k) + ':' + stable(v[k]); }).join(',') + '}';
  }
  function hash(v) {
    var s = stable(v), h1 = 5381, h2 = 52711;
    for (var i = 0; i < s.length; i++) { var c = s.charCodeAt(i); h1 = (h1 * 33) ^ c; h2 = (h2 * 33) ^ c; }
    return (h1 >>> 0).toString(36) + (h2 >>> 0).toString(36) + s.length.toString(36);
  }
  function metaKey() { return 'darsync:' + opt.app + ':meta'; }
  // meta.ids[id] = [changedAt, hash, dirty, deleted, knownInDatabase]
  // meta.cur = the newest database timestamp seen, so the next pull asks only for what changed since
  function loadMeta() {
    try { var m = JSON.parse(localStorage.getItem(metaKey())); if (m && m.ids) return m; } catch (e) {}
    return { init: 0, user: '', last: 0, cur: '', full: 0, ids: {} };
  }
  function saveMeta(m) { try { localStorage.setItem(metaKey(), JSON.stringify(m)); } catch (e) {} }
  function pendingCount(m) { var n = 0; for (var id in m.ids) if (m.ids[id][2]) n++; return n; }
  function emit(patch) {
    for (var k in patch) state[k] = patch[k];
    if (opt && opt.onStatus) { try { opt.onStatus(state); } catch (e) {} }
  }

  // ---------- noticing local changes ----------
  // Compares what the app holds now with what was last seen, and stamps anything
  // new, changed or removed with the current time so it gets sent.
  function stamp() {
    var cur = opt.read(), m = loadMeta(), now = Date.now(), first = !m.init, id, e, h;
    for (id in cur) {
      h = hash(cur[id]); e = m.ids[id];
      // First ever look: we cannot know how old these are, so they are stamped 0
      // and lose to anything already in the database.
      if (!e) m.ids[id] = [first ? 0 : now, h, 1, 0];
      else if (e[1] !== h || e[3]) m.ids[id] = [now, h, 1, 0, e[4] || 0];
    }
    for (id in m.ids) if (!(id in cur) && !m.ids[id][3]) m.ids[id] = [now, m.ids[id][1], 1, 1, m.ids[id][4] || 0];
    m.init = 1; saveMeta(m);
    return m;
  }

  // The app calls this after every save.
  function touch() {
    if (!opt) return;
    var m = stamp();
    emit({ pending: pendingCount(m) });
    if (state.mode !== 'ready') return;
    clearTimeout(timer); timer = setTimeout(sync, 800);
  }

  // ---------- talking to the database ----------
  // Everything for this app, or (given a cursor) only rows changed since then.
  async function fetchRows(since) {
    var rows = [], from = 0, size = 1000;
    for (;;) {
      var q = sb.from(TABLE).select('id,data,t,deleted,updated_at').eq('app', opt.app);
      if (since) q = q.gt('updated_at', since);
      var r = await q.order('updated_at').order('id').range(from, from + size - 1);
      if (r.error) throw r.error;
      rows = rows.concat(r.data || []);
      if (!r.data || r.data.length < size) break;
      from += size;
    }
    return rows;
  }
  async function upsert(list) {
    for (var i = 0; i < list.length; i += 200) {
      var r = await sb.from(TABLE).upsert(list.slice(i, i + 200), { onConflict: 'user_id,app,id' });
      if (r.error) throw r.error;
    }
  }

  async function sync() {
    if (!opt || state.mode !== 'ready') return;
    if (busy) { again = true; return; }
    busy = true; clearTimeout(timer);
    emit({ status: 'syncing', msg: '' });
    try {
      var m0 = loadMeta();
      var full = !opt.incremental || !m0.cur || m0.user !== user.id || (Date.now() - (m0.full || 0)) > FULL_EVERY;
      // Ask from a few seconds before the cursor: a change saved elsewhere at the same
      // moment as the last pull is then never missed. Re-reading a row is harmless.
      var rows = await fetchRows(full ? '' : new Date(Date.parse(m0.cur) - 5000).toISOString());

      // Everything from here to the write is one uninterrupted step, so a save made
      // while the download was in flight is seen and stamped before merging.
      var m = stamp(), cur = opt.read(), changed = false, remote = {}, now0 = Date.now();
      if (m.user !== user.id) {
        // A different account on this device: treat what is here as unknown age.
        for (var x in m.ids) { m.ids[x][0] = 0; m.ids[x][2] = 1; m.ids[x][4] = 0; }
        m.user = user.id;
      }
      var newest = full ? '' : m.cur;
      rows.forEach(function (r) {
        remote[r.id] = 1;
        if (r.updated_at && (!newest || Date.parse(r.updated_at) > Date.parse(newest))) newest = r.updated_at;
        var rt = Number(r.t) || 0, rh = hash(r.data), e = m.ids[r.id];
        if (e) e[4] = 1;
        if (e && e[2] && e[0] > rt) return;                       // this device has the newer change
        // A copy that has never been synced has no known age. The database copy wins,
        // unless the app says otherwise (opt.firstConflict returns 'local').
        if (e && e[2] && e[0] === 0 && !e[3] && !r.deleted && (r.id in cur) && e[1] !== rh &&
            opt.firstConflict && opt.firstConflict(r.id, cur[r.id], r.data) === 'local') { e[0] = now0; return; }
        var same = e && (!!e[3] === !!r.deleted) && (r.deleted || e[1] === rh);
        if (!same) {
          if (r.deleted) { if (r.id in cur) { delete cur[r.id]; changed = true; } }
          else { cur[r.id] = r.data; changed = true; }
        }
        m.ids[r.id] = [rt, rh, 0, r.deleted ? 1 : 0, 1];
      });

      var ups = [], dels = [], sent = {}, now = Date.now();
      for (var id in m.ids) {
        var e = m.ids[id];
        if (!e[2]) continue;
        if (e[3] && !e[4]) { delete m.ids[id]; continue; }        // never reached the database, nothing to delete
        if (!e[0]) e[0] = now;
        sent[id] = [e[0], e[1]];
        if (e[3]) dels.push({ app: opt.app, id: id, t: e[0], deleted: true });
        else if (id in cur) ups.push({ app: opt.app, id: id, data: cur[id], t: e[0], deleted: false });
      }

      // Meta first: if writing makes the app save again, that save must compare
      // against the merged state, not the old one.
      saveMeta(m);
      if (changed) opt.write(cur);

      if (ups.length) await upsert(ups);
      if (dels.length) await upsert(dels);   // no `data` sent, so the last contents stay in the database

      // Clear the "needs sending" mark, unless the record changed again while sending.
      m = loadMeta();
      for (var s in sent) {
        var f = m.ids[s];
        if (f) f[4] = 1;
        if (f && f[0] === sent[s][0] && f[1] === sent[s][1]) f[2] = 0;
      }
      m.last = Date.now(); m.cur = newest; if (full) m.full = m.last; saveMeta(m);
      emit({ status: 'ok', last: m.last, pending: pendingCount(m), msg: '' });
    } catch (err) {
      var offline = typeof navigator !== 'undefined' && navigator.onLine === false;
      emit({
        status: offline ? 'offline' : 'error', pending: pendingCount(loadMeta()),
        msg: offline ? '' : String((err && err.message) || err)
      });
    } finally {
      busy = false;
      if (again) { again = false; setTimeout(sync, 50); }
    }
  }

  // ---------- signing in ----------
  function setUser(session) {
    user = session && session.user ? session.user : null;
    if (user) {
      emit({ mode: 'ready', email: user.email || '' });
      setTimeout(sync, 0);
    } else {
      emit({ mode: 'signedout', email: '', status: 'idle' });
    }
  }
  async function signIn(email, password) {
    if (!sb) return 'Sync is not set up.';
    var r = await sb.auth.signInWithPassword({ email: String(email || '').trim(), password: password });
    return r.error ? r.error.message : '';
  }
  // Emails a one-tap sign-in link, for a forgotten password.
  async function sendLink(email) {
    if (!sb) return 'Sync is not set up.';
    var r = await sb.auth.signInWithOtp({
      email: String(email || '').trim(),
      options: { shouldCreateUser: false, emailRedirectTo: location.origin + location.pathname }
    });
    return r.error ? r.error.message : '';
  }
  async function setPassword(password) {
    if (!sb) return 'Sync is not set up.';
    var r = await sb.auth.updateUser({ password: password });
    return r.error ? r.error.message : '';
  }
  async function signOut() { if (sb) await sb.auth.signOut(); }

  function start(options) {
    opt = options;
    var m = loadMeta();
    state.last = m.last || 0; state.pending = pendingCount(m);
    if (!CONFIGURED) { emit({ mode: 'off' }); return; }
    if (!window.supabase) {
      emit({ mode: 'signedout', status: 'error', msg: 'Could not load the sign-in library. Check your connection and reload.' });
      return;
    }
    sb = window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseKey);
    sb.auth.onAuthStateChange(function (ev, session) {
      // Supabase asks that nothing is awaited inside this callback.
      setTimeout(function () { setUser(session); }, 0);
    });
    sb.auth.getSession().then(function (r) { setUser(r.data && r.data.session); });
    document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') sync(); });
    window.addEventListener('online', sync);
    emit({});
  }

  window.DarSync = {
    start: start, touch: touch, sync: sync,
    signIn: signIn, sendLink: sendLink, setPassword: setPassword, signOut: signOut,
    state: function () { return state; },
    same: function (a, b) { return stable(a) === stable(b); },
    size: function (a) { return stable(a).length; },
    configured: CONFIGURED
  };
})();
