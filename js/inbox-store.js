/*
 * Cameron's inbox: shared helpers (used by the Messages page and the volunteer form).
 *
 * The site has no server, so a message cannot travel from a visitor's browser to Cameron's
 * by itself. It travels by email: the visitor's email app opens with the message written
 * out and a line of code at the end (AZT-INBOX:...:END). Cameron pastes the email into the
 * inbox on the Messages page, and the message is filed there.
 *
 * The inbox is private. It is kept only in Cameron's browser (localStorage 'azt-inbox-v1')
 * and is never published with the site.
 *   [{ id, time, kind: 'msg' | 'offer' | 'sealed', from, contact, text, about, need, where, lock, sealed, shared, read }]
 *     msg     a private message
 *     offer   a volunteer's offer; about / need / where describe the request it answers
 *     sealed  a message written on the Feed page and sealed until a passage. lock = the passage
 *             number. sealed = true while it is still closed: the inbox then shows who it is
 *             from and where it opens, not the words, and it does not count as unread.
 *             sync() opens it (sealed = false, unread) once a check-in reaches that passage;
 *             after that it stays open. shared = true once Cameron has posted it to the feed.
 *             The cover is in the page, not in the storage: the words sit in this browser.
 *
 * With a backend (js/backend.js): the forms send the message to the server instead of by
 * email, and pull() files what is on the server into this browser's inbox each time one of
 * Cameron's pages opens. The server keeps the lasting copy, so a second device or a cleared
 * browser gets the messages again (read marks are per browser). Deleting a message deletes it
 * on the server too; ids deleted while offline wait in localStorage 'azt-inbox-deleted'.
 *
 * Test mode (data/site-config.js "testMode": true): forms also get a "Send to inbox" button
 * that files the message straight into this browser's inbox, so the whole exchange can be
 * tried on one computer.
 */
(() => {
  'use strict';
  const AZT = window.AZT = window.AZT || {};
  const KEY = 'azt-inbox-v1';
  const b64 = (str) => { let s = ''; new TextEncoder().encode(str).forEach((b) => { s += String.fromCharCode(b); }); return btoa(s); };
  const unb64 = (str) => new TextDecoder().decode(Uint8Array.from(atob(str), (c) => c.charCodeAt(0)));
  const cut = (v, n) => String(v ?? '').slice(0, n);

  function load() {
    try { const l = JSON.parse(localStorage.getItem(KEY)); return Array.isArray(l) ? l : []; } catch { return []; }
  }
  const save = (list) => localStorage.setItem(KEY, JSON.stringify(list));

  /** A message as the visitor's form builds it -> a tidy inbox entry. */
  function clean(o) {
    if (!o || typeof o.text !== 'string') return null;
    const m = {
      id: cut(o.id, 20) || Math.random().toString(36).slice(2, 10),
      time: Number(o.t ?? o.time) || Date.now(),
      kind: ['offer', 'sealed'].includes(o.kind) ? o.kind : 'msg',
      from: cut(o.from, 80), contact: cut(o.contact, 120), text: cut(o.text, 2000)
    };
    if (m.kind === 'offer') { m.about = cut(o.about, 120); m.need = cut(o.need, 300); m.where = cut(o.where, 200); }
    if (m.kind === 'sealed') {
      if (!/^\d{1,2}$/.test(String(o.lock))) m.kind = 'msg';   // no passage to wait for: an ordinary message
      else { m.lock = String(Number(o.lock)); m.sealed = true; }
    }
    return m.text.trim() || m.kind === 'offer' ? m : null;
  }

  // ---------- Sealed messages: where the hike has got to ----------
  // Needs the trail, js/route.js and the map's data (js/map-store.js) on the page; without them nothing opens.
  let trailInfo;
  function info() {
    if (trailInfo !== undefined) return trailInfo;
    const trail = window.AZT_TRAIL, M = AZT.store?.data;
    if (!trail || !M || !AZT.buildRoute) return (trailInfo = null);
    const route = AZT.route || AZT.buildRoute(trail, M.settings.route);
    return (trailInfo = { trail, M, route });
  }
  /** "Passage 5: Santa Rita Mountains" */
  function passageLabel(n) {
    const p = info()?.trail.features.map((f) => f.properties).find((x) => Number(x.passage) === Number(n));
    return p ? `Passage ${Number(p.passage)}: ${p.name}` : `Passage ${n}`;
  }
  /** Has any check-in reached the start of passage n (in the direction of the hike)? */
  function reachedPassage(n) {
    const t = info();
    if (!t) return false;
    const { M, route } = t, TOTAL = route.total, sobo = M.settings.direction === 'sobo';
    const progressOf = (mile) => (sobo ? TOTAL - mile : mile);
    const all = [M.progress.current, ...M.progress.checkins].filter((c) => c && Number.isFinite(c.mile));
    if (!all.length) return false;
    const reached = Math.max(...all.map((c) => progressOf(c.mile)));
    let opensAt;
    if (sobo) { const p = [...route.passages].reverse().find((x) => Number(x.props.passage) <= Number(n)); opensAt = p ? TOTAL - p.o1 : TOTAL; }
    else { const p = route.passages.find((x) => Number(x.props.passage) >= Number(n)); opensAt = p ? p.o0 : TOTAL; }
    return reached >= opensAt - 0.05;
  }
  /** Open the sealed messages whose passage has been reached. Returns how many opened just now. */
  function sync() {
    const list = load();
    let opened = 0;
    list.forEach((m) => { if (m.sealed && reachedPassage(m.lock)) { m.sealed = false; m.read = false; opened++; } });
    if (opened) save(list);
    return opened;
  }

  /** File messages in the inbox. Returns how many were new (one pasted twice is kept once). */
  function add(msgs) {
    const list = load();
    let added = 0;
    msgs.map(clean).forEach((m) => {
      if (!m || list.some((x) => x.id === m.id)) return;
      list.push({ ...m, read: false });   // a sealed one is not counted as unread until it opens
      added++;
    });
    if (added) save(list);
    return added;
  }

  // ---------- Backend ----------
  const BE = AZT.backend;
  const LIVE = !!BE?.on;
  const GONE = 'azt-inbox-deleted';
  const gone = () => { try { const l = JSON.parse(localStorage.getItem(GONE)); return Array.isArray(l) ? l : []; } catch { return []; } };
  /** Delete a message on the server as well (the caller removes it from the local list). */
  function removeRemote(id) {
    if (!LIVE) return;
    localStorage.setItem(GONE, JSON.stringify([...new Set([...gone(), id])]));
    BE.deleteMessage(id).then(() => localStorage.setItem(GONE, JSON.stringify(gone().filter((x) => x !== id)))).catch(() => { /* tried again on the next pull */ });
  }
  /** Fetch the messages on the server into this inbox. Returns how many were new. */
  async function pull() {
    if (!LIVE || !AZT.auth?.isAdmin) return 0;
    const rows = await BE.listMessages();
    const dead = gone();
    dead.forEach((id) => { if (rows.some((r) => r.body?.id === id)) removeRemote(id); });
    const fresh = (rows || []).filter((r) => r.body && !dead.includes(r.body.id))
      .map((r) => ({ ...r.body, t: Date.parse(r.created_at) || r.body.t }));   // the server's clock, not the sender's
    const added = add(fresh);
    if (added) AZT.auth.refreshInboxBadge?.();
    return added;
  }

  AZT.inbox = {
    KEY, load, save, add, sync, passageLabel, pull, removeRemote, live: LIVE,
    /** Visitor: send a message to the server. */
    send: (msg) => BE.sendMessage(msg),
    newId: () => Math.random().toString(36).slice(2, 10),
    /** The line of code that carries a message inside an email. */
    encode: (m) => `AZT-INBOX:${b64(JSON.stringify(m))}:END`,
    /** Find message codes in pasted text (email apps may wrap or quote the line). */
    decode(text) {
      const out = [];
      const re = /AZT-INBOX:([A-Za-z0-9+/=\s>]+?):END/g;
      let m;
      while ((m = re.exec(text))) {
        try { const o = JSON.parse(unb64(m[1].replace(/[\s>]/g, ''))); if (clean(o)) out.push(o); } catch { /* not a message code */ }
      }
      return out;
    },
    unread: () => load().filter((m) => !m.read && !m.sealed).length,
    /** The note that goes above the code line in an email. */
    codeNote: (owner) => `--- ${owner}: paste this email into your inbox on the site's Messages page ---`
  };
  // Cameron's pages: check for new messages as the page opens (the Messages page does its own, and redraws)
  if (LIVE && AZT.auth?.isAdmin && !document.getElementById('msgRoot')) pull().catch(() => { /* no connection */ });
})();
