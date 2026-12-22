/*
 * The backend: a hosted Supabase project (database + login + photo storage).
 *
 * Switched on by data/site-config.js:  "backend": { "url": "https://xxxx.supabase.co", "key": "sb_publishable_..." }
 * The key is the project's PUBLISHABLE (or legacy "anon") key. It is meant to be public: what
 * anyone may do with it is decided by the rules in backend/supabase-setup.sql, on the server.
 * NEVER put the "secret" / "service_role" key in this site.
 * With no url/key the site works as it did before: static files, drafts, download-to-publish.
 *
 * What lives on the server (see backend/supabase-setup.sql)
 *   site_data       one row per published page: itinerary, map, feed, donate. Anyone reads,
 *                   only the owner writes. These replace data/*-data.js, which stay as the
 *                   fallback for when the server can't be reached and nothing is cached.
 *   messages        private messages and volunteer offers. Anyone adds, only the owner reads.
 *   feed_items      visitors' public posts and everyone's comments. Anyone reads and adds,
 *                   only the owner deletes.
 *   feed_reactions  emoji counts, changed through the react() function.
 *   visitors, visit_days  the visitor counter (backend/visitor-counter.sql), reached only
 *                   through log_visit() and, for the owner, visit_stats(). See js/visits.js.
 *   storage "feed"  feed photos. Anyone views, only the owner uploads.
 *
 * Loading: pages start their scripts through AZT.boot([...]) at the end of <body>. It waits
 * for the published rows (6 s at most; then the copy cached in this browser; then the static
 * files), sets window.AZT_ITINERARY etc. from them, and loads the scripts in order.
 *
 * Login: the owner's session is kept in localStorage 'azt-session' and renewed by itself.
 * Being "logged in" in the page only shows the editing tools; every write is checked again
 * by the server, so the tools are useless to anyone without the owner's password.
 *
 * Loaded in <head>, after data/site-config.js and before js/auth.js.
 */
window.AZT = window.AZT || {};
(() => {
  'use strict';
  const cfg = (window.AZT_CONFIG || {}).backend || {};
  const BASE = String(cfg.url || '').trim().replace(/\/+$/, '');
  const KEY = String(cfg.key || '').trim();
  const on = /^https:\/\/[^/]+$/.test(BASE) && KEY.length > 20;
  const KEY_IS_JWT = KEY.startsWith('eyJ');   // legacy anon key; the newer sb_publishable_ keys must not go in Authorization
  const SESSION = 'azt-session', CACHE = 'azt-published-cache';
  const BUCKET = 'feed';
  /** Static data file -> [server key, the global it sets] */
  const FILES = {
    'data/itinerary-data.js': ['itinerary', 'AZT_ITINERARY'],
    'data/map-data.js': ['map', 'AZT_MAPDATA'],
    'data/feed-data.js': ['feed', 'AZT_FEED'],
    'data/donate-data.js': ['donate', 'AZT_DONATE']
  };

  const fail = (message, status, extra) => Object.assign(new Error(message), { status }, extra);
  const OFFLINE = 'Can’t reach the server. Check your connection and try again.';

  // ---------- Session ----------
  function session() {
    try { const s = JSON.parse(localStorage.getItem(SESSION)); return s && s.refresh_token ? s : null; } catch { return null; }
  }
  function keep(d) {
    localStorage.setItem(SESSION, JSON.stringify({
      access_token: d.access_token, refresh_token: d.refresh_token,
      expires_at: Number(d.expires_at) || Math.floor(Date.now() / 1000) + (Number(d.expires_in) || 3600),
      email: d.user?.email || session()?.email || ''
    }));
  }
  let refreshing = null;
  /** The owner's access token, renewed first if it is about to run out. */
  async function token() {
    const s = session();
    if (!s) throw fail('Please log in again.', 401, { expired: true });
    if (s.expires_at - Date.now() / 1000 > 90) return s.access_token;
    refreshing = refreshing || (async () => {
      try {
        const d = await call('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: { refresh_token: s.refresh_token } });
        keep(d);
        return d.access_token;
      } catch (e) {
        if (e.status >= 400 && e.status < 500) {   // the server refused it: this login is over
          localStorage.removeItem(SESSION);
          throw fail('Your login has expired. Log in again.', 401, { expired: true });
        }
        throw e;
      } finally { refreshing = null; }
    })();
    return refreshing;
  }

  // ---------- Requests ----------
  /** auth: false = as a visitor; true = as the owner (required); 'if' = as the owner when logged in. */
  async function call(path, { method = 'GET', body, auth = false, headers = {}, timeout = 15000 } = {}) {
    if (!on) throw fail('No backend is set up.', 0);
    let bearer = KEY_IS_JWT ? KEY : null;
    if (auth === true) bearer = await token();
    else if (auth === 'if' && session()) { try { bearer = await token(); } catch { /* go on as a visitor */ } }
    const h = { apikey: KEY, ...headers };
    if (bearer) h.Authorization = `Bearer ${bearer}`;
    const raw = body instanceof Blob;
    if (body !== undefined && !raw) h['Content-Type'] = 'application/json';
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeout);
    let res, text;
    try {
      res = await fetch(BASE + path, { method, headers: h, body: body === undefined ? undefined : raw ? body : JSON.stringify(body), signal: ctl.signal, cache: 'no-store' });
      text = await res.text();
    } catch { throw fail(OFFLINE, 0); } finally { clearTimeout(timer); }
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = null; }
    if (!res.ok) {
      const said = data && (data.message || data.msg || data.error_description || data.error);
      if (auth === true && (res.status === 401 || res.status === 403)) throw fail(said ? `The server refused that: ${said}` : 'The server refused that. Log out and in again.', res.status);
      throw fail(said ? String(said) : `The server answered ${res.status}.`, res.status);
    }
    return data;
  }
  const q = encodeURIComponent;

  // ---------- Published pages ----------
  const published = {};   // { [key]: { value, stamp } }
  const state = { fresh: false };   // true once the rows came from the server on this page load (not the cache)
  async function loadPublished() {
    try {
      const rows = await call('/rest/v1/site_data?select=key,value,updated_at', { timeout: navigator.onLine === false ? 1500 : 6000 });
      (rows || []).forEach((r) => { published[r.key] = { value: r.value, stamp: r.updated_at }; });
      state.fresh = true;
      try { localStorage.setItem(CACHE, JSON.stringify(published)); } catch { /* storage full: no cache */ }
    } catch {
      try { Object.assign(published, JSON.parse(localStorage.getItem(CACHE)) || {}); } catch { /* no cache: the static files are used */ }
    }
  }
  const ready = on ? loadPublished() : Promise.resolve();

  /** Load a page's scripts in order, once the published data is in. Data files the server has a newer copy of are skipped. */
  function boot(list) {
    return ready.then(() => new Promise((done) => {
      const todo = list.filter((src) => {
        const f = FILES[src];
        if (f && published[f[0]]) { window[f[1]] = published[f[0]].value; return false; }
        return true;
      });
      let left = todo.length;
      if (!left) { done(); return; }
      todo.forEach((src) => {
        const s = document.createElement('script');
        s.src = src;
        s.async = false;   // run in the order listed
        s.onload = s.onerror = () => { if (!--left) done(); };
        document.body.append(s);
      });
    })).then(() => { AZT.auth?.pageReady?.(); });
  }

  AZT.boot = boot;

  /** The bot trap: a field people never see (moved off screen, skipped by Tab and screen readers),
   *  which form-filling robots fill in. A form with it filled is made to look sent, and isn't. */
  AZT.botTrap = {
    html: '<div class="hp-field" aria-hidden="true"><label>Leave this empty<input type="text" name="website" tabindex="-1" autocomplete="off"></label></div>',
    caught: (form) => !!(form?.elements?.website && form.elements.website.value.trim())
  };

  AZT.backend = {
    on, ready, published,
    get fresh() { return state.fresh; },
    session,

    // ----- login -----
    async signIn(email, password) {
      let d;
      try { d = await call('/auth/v1/token?grant_type=password', { method: 'POST', body: { email, password } }); }
      catch (e) { throw e.status === 400 || e.status === 401 ? fail('Wrong email or password.', e.status) : e; }
      keep(d);
    },
    async signOut() {
      try { await call('/auth/v1/logout', { method: 'POST', auth: true, timeout: 4000 }); } catch { /* logging out locally is enough */ }
      localStorage.removeItem(SESSION);
    },
    setPassword: (password) => call('/auth/v1/user', { method: 'PUT', auth: true, body: { password } }),

    // ----- published pages -----
    /** When this page was last published, straight from the server (null = never). */
    async stampOf(key) {
      const rows = await call(`/rest/v1/site_data?select=updated_at&key=eq.${q(key)}`);
      return rows?.[0]?.updated_at || null;
    },
    /** Publish a page. Returns the server's time stamp for it. */
    async publish(key, value) {
      const rows = await call('/rest/v1/site_data?on_conflict=key&select=updated_at', {
        method: 'POST', auth: true, body: { key, value },
        headers: { Prefer: 'resolution=merge-duplicates,return=representation' }
      });
      const stamp = rows?.[0]?.updated_at || new Date().toISOString();
      published[key] = { value, stamp };
      try { localStorage.setItem(CACHE, JSON.stringify(published)); } catch { /* no cache */ }
      return stamp;
    },

    // ----- messages (private: visitors add, the owner reads) -----
    sendMessage: (msg) => call('/rest/v1/messages', { method: 'POST', body: { body: msg }, headers: { Prefer: 'return=minimal' } }),
    listMessages: () => call('/rest/v1/messages?select=id,created_at,body&order=created_at.asc&limit=2000', { auth: true }),
    /** Delete by the message's own id (the one inside it), which is what the inbox knows. */
    deleteMessage: (msgId) => call(`/rest/v1/messages?body->>id=eq.${q(msgId)}`, { method: 'DELETE', auth: true }),

    // ----- feed (public: visitors' posts, comments, reactions) -----
    feed: {
      async load() {
        const [items, reacts, settings] = await Promise.all([
          call('/rest/v1/feed_items?select=id,created_at,kind,post_id,author,body,owner&order=created_at.asc&limit=5000'),
          call('/rest/v1/feed_reactions?select=post_id,emoji,count&count=gt.0&limit=5000'),
          // the pause switch; a database set up before it existed has no such table: then "not paused"
          call('/rest/v1/feed_settings?select=paused&id=eq.1').catch(() => null)
        ]);
        return { items: items || [], reactions: reacts || [], paused: !!settings?.[0]?.paused };
      },
      /** Owner: pause (true) or allow (false) visitors' posts and comments. */
      async setPaused(paused) {
        const rows = await call('/rest/v1/feed_settings?id=eq.1&select=paused', {
          method: 'PATCH', auth: true, body: { paused: !!paused, updated_at: new Date().toISOString() },
          headers: { Prefer: 'return=representation' }
        });
        if (!rows?.length) throw fail('The server has no pause switch yet: run the updated backend/supabase-setup.sql in Supabase first.', 0);
        return !!rows[0].paused;
      },
      /** Owner: delete every visitor post and comment made since `sinceIso` (null = all of them),
       *  and the reactions on the deleted posts. Returns { posts, comments }: how many went. */
      async removeVisitorsSince(sinceIso) {
        const rows = await call(`/rest/v1/feed_items?owner=is.false${sinceIso ? `&created_at=gte.${q(sinceIso)}` : ''}&select=id,kind`, {
          method: 'DELETE', auth: true, headers: { Prefer: 'return=representation' }
        }) || [];
        const postIds = rows.filter((r) => r.kind === 'post').map((r) => `v-${r.id}`);
        for (let i = 0; i < postIds.length; i += 80) {   // in batches, to keep each address short
          const list = postIds.slice(i, i + 80).map((id) => `"${id}"`).join(',');
          try { await call(`/rest/v1/feed_reactions?post_id=in.(${q(list)})`, { method: 'DELETE', auth: true }); } catch { /* leftover counts on a deleted post are never shown */ }
        }
        return { posts: postIds.length, comments: rows.length - postIds.length };
      },
      /** item: { kind: 'post' | 'comment', post_id?, author, body }. Returns the stored row. */
      async add(item) {
        const rows = await call('/rest/v1/feed_items?select=id,created_at,kind,post_id,author,body,owner', {
          method: 'POST', auth: 'if', body: item, headers: { Prefer: 'return=representation' }
        });
        return rows?.[0];
      },
      remove: (id) => call(`/rest/v1/feed_items?id=eq.${q(id)}`, { method: 'DELETE', auth: true }),
      /** Add (+1) or take back (-1) a reaction. Returns the new count. */
      react: (postId, emoji, delta) => call('/rest/v1/rpc/react', { method: 'POST', body: { p_post: postId, p_emoji: emoji, p_delta: delta } })
    },

    // ----- visitor counter (js/visits.js) -----
    visits: {
      /** Record a visit (visitor null = record nothing). Returns the number of visitors so far. */
      log: (visitor, page, device, referrer) => call('/rest/v1/rpc/log_visit', {
        method: 'POST', auth: 'if', timeout: 8000, body: { p_visitor: visitor, p_page: page, p_device: device, p_referrer: referrer }
      }),
      /** Owner: the figures for the statistics box. */
      stats: () => call('/rest/v1/rpc/visit_stats', { method: 'POST', auth: true, body: {} })
    },

    // ----- feed photos -----
    fileUrl: (name) => `${BASE}/storage/v1/object/public/${BUCKET}/${q(name)}`,
    async upload(name, blob) {
      try {
        await call(`/storage/v1/object/${BUCKET}/${q(name)}`, { method: 'POST', auth: true, body: blob, headers: { 'Content-Type': blob.type || 'image/jpeg' }, timeout: 60000 });
      } catch (e) {
        if (e.status === 409 || /exist|duplicate/i.test(e.message)) return;   // already uploaded
        throw e;
      }
    }
  };
})();
