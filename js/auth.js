/*
 * Cameron's zone: view-only by default, editing unlocked by a password.
 *
 * IMPORTANT: this is a lock for a static site with no server. It keeps casual
 * visitors out of the editing tools, but it is not real security: anyone who
 * knows how can read the code or change their own browser's copy. Their changes
 * only affect their own browser, though. What everyone sees is the published
 * data files, which only the person who uploads the site can change.
 *
 * Data:
 *   data/site-config.js    window.AZT_CONFIG    owner name + password hash (PBKDF2-SHA256, salted)
 *   data/itinerary-data.js window.AZT_ITINERARY published itinerary (what visitors see)
 *   data/map-data.js       window.AZT_MAPDATA   published day plan, pins, progress
 *
 * While logged in, edits are saved in this browser (a draft). "Publish" downloads
 * the page's data file, which then goes in the data folder and gets uploaded.
 *
 * Each page registers AZT.page = { label, file, varName, draftKeys, published, current() }.
 *
 * Test mode (data/site-config.js: "testMode": true)
 *   No password. The header has a Visitor / Admin switch instead, kept per browser
 *   (localStorage 'azt-test-mode'). So that the visitor side can be tried without
 *   publishing, Visitor view shows this browser's drafts (AZT.auth.useDraft) rather than
 *   the published files. On a real visitor's browser there are no drafts, so they see the
 *   published files as usual. Turn test mode off before the site goes public: with it on,
 *   anyone can switch to Admin (their changes still stay in their own browser).
 *
 * With a backend (js/backend.js, switched on in data/site-config.js)
 *   The lock is real. Logging in is an email and password checked by the server, and
 *   "Publish" saves the page to the server, where only the owner's login may write. Edits
 *   are still a draft in this browser until then, so they can be made with no signal.
 *   Test mode and the password hash in site-config.js are not used.
 *   Two devices: the browser remembers which published version its draft started from
 *   (localStorage 'azt-base-<page>'). When another device has published since, an untouched
 *   draft is replaced by the newer version; a changed one gets a bar asking which to keep.
 *
 * Pages load their scripts through AZT.boot (js/backend.js), which calls AZT.auth.pageReady()
 * once AZT.page exists.
 *
 * Loaded in <head> so the view/edit class is set before the page draws.
 */
window.AZT = window.AZT || {};
(() => {
  'use strict';
  const cfg = Object.assign({ owner: 'Cameron', salt: '', iterations: 200000, passwordHash: '' }, window.AZT_CONFIG || {});
  const LOCAL_PW = 'azt-local-password';   // a password set or changed here, not yet published
  const SESSION = 'azt-admin';             // logged-in marker
  const zoneName = `${cfg.owner}'s zone`;

  /** The password in force: a newer local one (until the config file is replaced), else the published one. */
  function effective() {
    let local = null;
    try { local = JSON.parse(localStorage.getItem(LOCAL_PW)); } catch { local = null; }
    if (local?.hash && (local.basedOn || '') === (cfg.passwordHash || '')) return { ...local, published: false };
    if (cfg.passwordHash) return { salt: cfg.salt, iterations: cfg.iterations, hash: cfg.passwordHash, published: true };
    return null;
  }
  const eff = effective();
  const B = AZT.backend || { on: false };
  const LIVE = !!B.on;                     // a backend is set up: real login, publish to the server
  const TEST = !LIVE && cfg.testMode === true;
  const TEST_KEY = 'azt-test-mode';        // 'admin' | 'visitor'
  const isAdmin = LIVE ? !!B.session() : TEST ? localStorage.getItem(TEST_KEY) === 'admin' : (!!eff && localStorage.getItem(SESSION) === eff.hash);
  document.documentElement.classList.toggle('is-admin', isAdmin);

  // useDraft: show this browser's saved drafts instead of the published files
  AZT.auth = { owner: cfg.owner, zoneName, isAdmin, testMode: TEST, live: LIVE, useDraft: isAdmin || TEST, openLogin: () => openModal(), pageReady: () => pageReady() };

  // ---------- Crypto ----------
  const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
  async function derive(password, salt, iterations) {
    if (!window.crypto?.subtle) throw new Error('This browser can’t check passwords on this page. Open the site over https, or from a file on this computer.');
    const enc = new TextEncoder();
    const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: enc.encode(salt), iterations, hash: 'SHA-256' }, key, 256);
    return hex(bits);
  }
  const newSalt = () => hex(crypto.getRandomValues(new Uint8Array(16)));

  async function setPassword(pw) {
    const salt = newSalt(), iterations = cfg.iterations || 200000;
    const hash = await derive(pw, salt, iterations);
    localStorage.setItem(LOCAL_PW, JSON.stringify({ salt, iterations, hash, basedOn: cfg.passwordHash || '' }));
    localStorage.setItem(SESSION, hash);
    return { salt, iterations, hash };
  }

  // ---------- Files ----------
  function download(name, text) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'text/javascript' }));
    a.download = name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  const stamp = () => new Date().toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

  function downloadConfig() {
    const e = effective();
    if (!e) return;
    download('site-config.js',
      `// ${zoneName} settings, saved ${stamp()}.\n` +
      '// Put this file in the website\'s "data" folder (replacing the old one), then upload the site.\n' +
      '// The password is stored only as a salted PBKDF2 hash.\n' +
      `window.AZT_CONFIG = ${JSON.stringify({ owner: cfg.owner, salt: e.salt, iterations: e.iterations, passwordHash: e.hash, backend: cfg.backend }, null, 2)};\n`);
  }

  function publishPage() {
    const p = AZT.page;
    if (!p) return;
    download(p.file,
      `// ${p.label} published from ${zoneName}, ${stamp()}.\n` +
      '// Put this file in the website\'s "data" folder (replacing the old one), then upload the site.\n' +
      `window.${p.varName} = ${JSON.stringify(p.current())};\n`);
  }

  function hasUnpublished() {
    const p = AZT.page;
    if (!p) return false;
    try { return JSON.stringify(p.current()) !== JSON.stringify(p.published ?? null); } catch { return false; }
  }

  // ---------- Backend: publish to the server, and drafts on two devices ----------
  const keyOf = (p) => p.file.replace(/-data\.js$/, '');   // 'map-data.js' -> 'map'
  const baseName = (key) => `azt-base-${key}`;
  /** The published version this browser's draft started from: { stamp, json }. */
  function getBase(key) { try { return JSON.parse(localStorage.getItem(baseName(key))); } catch { return null; } }
  function setBase(key, stamp, json) { try { localStorage.setItem(baseName(key), JSON.stringify({ stamp, json })); } catch { /* storage full */ } }

  /** Throw away this page's draft and reload. */
  function discardDraft(p) {
    const drop = () => p.draftKeys.forEach((k) => localStorage.removeItem(k));
    drop();
    p.beforeDiscard?.();
    window.addEventListener('beforeunload', drop);   // pages save their draft as they unload: take it out again after that
    location.reload();
  }

  /** Save this page to the server. Returns false if the owner backed out. */
  async function publishLive() {
    const p = AZT.page, key = keyOf(p);
    if (p.beforePublish) await p.beforePublish();
    const known = B.published[key]?.stamp || null;
    const now = await B.stampOf(key);
    if (now && now !== known && !confirm('This page was published from another device after you opened it here.\n\nPublish anyway and replace that version with yours?')) return false;
    const cur = JSON.parse(JSON.stringify(p.current()));
    const stamp = await B.publish(key, cur);
    p.published = cur;
    setBase(key, stamp, JSON.stringify(cur));
    hideConflict();
    return true;
  }
  /** A login the server no longer accepts: say so and go back to view-only. */
  function handleExpired(ex) {
    if (!ex?.expired) return false;
    alert('Your login has expired. Your draft is still saved in this browser: log in again, then publish.');
    location.reload();
    return true;
  }

  let conflictBar = null;
  function hideConflict() { conflictBar?.remove(); conflictBar = null; }
  function showConflict(p, key, server, pub) {
    hideConflict();
    conflictBar = document.createElement('div');
    conflictBar.className = 'zone-bar zone-conflict';
    const when = new Date(server.stamp).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
    conflictBar.innerHTML = `<span class="zone-status warn">⚠ A different version of this page was published on ${when}, and this browser has its own draft.</span>
      <button class="btn" data-a="theirs">Load the published version</button><button class="btn" data-a="mine">Keep my draft</button>`;
    conflictBar.addEventListener('click', (e) => {
      const a = e.target.closest('[data-a]')?.dataset.a;
      if (a === 'theirs' && confirm('Replace this browser’s draft with the published version? The draft’s changes are lost.')) { setBase(key, server.stamp, pub); discardDraft(p); }
      if (a === 'mine') { setBase(key, server.stamp, pub); hideConflict(); }   // publishing from here now replaces that version
    });
    (document.querySelector('.zone-bar') || document.querySelector('.site-header'))?.after(conflictBar);
  }

  /** Called once the page's scripts have run (AZT.boot). */
  let pageKnown = false;
  function pageReady() {
    pageKnown = true;
    refreshBar();
    const p = AZT.page;
    if (!LIVE || !isAdmin || !p || !B.fresh) return;
    const key = keyOf(p), server = B.published[key];
    if (!server) return;   // never published to the server: nothing to compare with
    let cur, pub;
    try { cur = JSON.stringify(p.current()); pub = JSON.stringify(p.published ?? null); } catch { return; }
    const base = getBase(key);
    if (cur === pub) { setBase(key, server.stamp, pub); return; }      // no draft changes
    if (base && base.stamp === server.stamp) return;                  // my own unpublished changes
    const once = `azt-adopted-${key}`;
    if (base && cur === base.json && sessionStorage.getItem(once) !== server.stamp) {
      // published from another device, nothing changed here: take the newer version
      sessionStorage.setItem(once, server.stamp);
      setBase(key, server.stamp, pub);
      discardDraft(p);
      return;
    }
    showConflict(p, key, server, pub);
  }

  // ---------- UI ----------
  let backdrop = null;
  function closeModal() { backdrop?.remove(); backdrop = null; }

  function openModal() {
    closeModal();
    backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';
    const m = document.createElement('div');
    m.className = 'modal';
    m.setAttribute('role', 'dialog');
    m.setAttribute('aria-modal', 'true');
    m.setAttribute('aria-labelledby', 'zoneTitle');
    backdrop.append(m);
    backdrop.addEventListener('mousedown', (e) => { if (e.target === backdrop) closeModal(); });
    m.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeModal(); });
    document.body.append(backdrop);
    if (isAdmin) panelView(m);
    else if (LIVE) liveLoginView(m);
    else if (eff) loginView(m);
    else setupView(m);
  }

  const head = (icon) => `<button class="modal-x" aria-label="Close">✕</button><h2 id="zoneTitle">${icon} ${zoneName}</h2>`;
  const wireClose = (m) => m.querySelector('.modal-x').addEventListener('click', closeModal);

  function loginView(m) {
    m.innerHTML = `${head('🔒')}
      <p class="muted">Log in to edit the itinerary, day plan, pins and progress.</p>
      <form>
        <label class="field">Password<input type="password" autocomplete="current-password" required></label>
        <p class="modal-err" role="alert"></p>
        <button class="btn primary" type="submit">Log in</button>
      </form>`;
    wireClose(m);
    const input = m.querySelector('input'), err = m.querySelector('.modal-err'), btn = m.querySelector('button[type="submit"]');
    input.focus();
    m.querySelector('form').addEventListener('submit', async (e) => {
      e.preventDefault();
      btn.disabled = true; btn.textContent = 'Checking…'; err.textContent = '';
      try {
        const h = await derive(input.value, eff.salt, eff.iterations);
        if (h !== eff.hash) throw new Error('Wrong password.');
        localStorage.setItem(SESSION, h);
        location.reload();
      } catch (ex) {
        err.textContent = ex.message;
        btn.disabled = false; btn.textContent = 'Log in';
        input.select();
      }
    });
  }

  /** Backend login: email and password, checked by the server. */
  function liveLoginView(m) {
    const EMAIL = 'azt-login-email';
    m.innerHTML = `${head('🔒')}
      <p class="muted">Log in to edit and publish the site.</p>
      <form>
        <label class="field">Email<input type="email" name="email" autocomplete="username" required></label>
        <label class="field">Password<input type="password" name="password" autocomplete="current-password" required></label>
        <p class="modal-err" role="alert"></p>
        <button class="btn primary" type="submit">Log in</button>
      </form>`;
    wireClose(m);
    const form = m.querySelector('form'), err = m.querySelector('.modal-err'), btn = m.querySelector('button[type="submit"]');
    form.elements.email.value = localStorage.getItem(EMAIL) || '';
    (form.elements.email.value ? form.elements.password : form.elements.email).focus();
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      btn.disabled = true; btn.textContent = 'Checking…'; err.textContent = '';
      try {
        const email = form.elements.email.value.trim();
        await B.signIn(email, form.elements.password.value);
        localStorage.setItem(EMAIL, email);
        location.reload();
      } catch (ex) {
        err.textContent = ex.message;
        btn.disabled = false; btn.textContent = 'Log in';
        form.elements.password.select();
      }
    });
  }

  function passwordForm(m, intro, submitLabel, onDone, saver = setPassword) {
    m.insertAdjacentHTML('beforeend', `
      <form>
        <p class="muted">${intro}</p>
        <label class="field">New password<input type="password" autocomplete="new-password" minlength="8" required></label>
        <label class="field">Type it again<input type="password" autocomplete="new-password" minlength="8" required></label>
        <p class="modal-err" role="alert"></p>
        <button class="btn primary" type="submit">${submitLabel}</button>
      </form>`);
    const form = m.querySelector('form:last-of-type');
    const [a, b] = form.querySelectorAll('input');
    const err = form.querySelector('.modal-err'), btn = form.querySelector('button');
    a.focus();
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (a.value.length < 8) { err.textContent = 'Use at least 8 characters.'; return; }
      if (a.value !== b.value) { err.textContent = 'The two passwords don’t match.'; return; }
      btn.disabled = true; btn.textContent = 'Saving…'; err.textContent = '';
      try { await saver(a.value); onDone(); } catch (ex) { err.textContent = ex.message; btn.disabled = false; btn.textContent = submitLabel; }
    });
  }

  function setupView(m) {
    m.innerHTML = head('🔒');
    wireClose(m);
    passwordForm(m, `No password has been set yet. Create ${cfg.owner}’s password to unlock editing.`, 'Create password and log in', () => {
      downloadConfig();
      m.innerHTML = `${head('✅')}<p>Password saved. <code>site-config.js</code> is downloading. Put it in the site’s <code>data</code> folder so the published site is locked too.</p>`;
      setTimeout(() => location.reload(), 1500);   // let the download start before the page reloads
    });
  }

  function panelView(m) {
    const p = AZT.page;
    const unpublished = hasUnpublished();
    const e = effective();
    m.innerHTML = `${head('✏️')}
      <p>${TEST ? 'You’re in Admin view and can edit.' : 'You’re logged in and can edit.'} Changes are saved in <b>this browser</b>. Visitors keep seeing the published version until you publish.</p>
      ${TEST ? '<div class="modal-warn"><b>Test mode is on: there is no password.</b> Set <code>"testMode": false</code> in <code>data/site-config.js</code> before the site goes public.</div>' : ''}
      ${!TEST && e && !e.published ? `<div class="modal-warn"><b>Your password isn’t published yet.</b> Until <code>site-config.js</code> is in the site’s <code>data</code> folder, the published site has no lock.
        <button class="btn" data-a="config">⬇ Download site-config.js</button></div>` : ''}
      ${p && LIVE ? `<div class="modal-section">
        <h3>${p.label} page</h3>
        <p class="${unpublished ? 'warn' : 'muted'}" data-r="state">${unpublished ? '● This page has changes visitors can’t see yet.' : '✓ Visitors see the same as you.'}</p>
        <button class="btn primary" data-a="publish-live">Publish ${p.label.toLowerCase()} now</button>
        <p class="modal-err" role="alert" data-r="err"></p>
        <p class="muted small">Visitors see it straight away. Needs an internet connection; with none, your draft waits in this browser.</p>
        <button class="btn" data-a="publish">⬇ Download a backup copy (${p.file})</button>
        <button class="btn" data-a="discard" ${unpublished ? '' : 'disabled'}>Discard my unpublished changes</button>
      </div>` : ''}
      ${p && !LIVE ? `<div class="modal-section">
        <h3>${p.label} page</h3>
        <p class="${unpublished ? 'warn' : 'muted'}">${unpublished ? '● This page has changes visitors can’t see yet.' : '✓ Visitors see the same as you.'}</p>
        <button class="btn primary" data-a="publish">⬇ Publish ${p.label.toLowerCase()} (download ${p.file})</button>
        <p class="muted small">Then move <code>${p.file}</code> into the website’s <code>data</code> folder, replacing the old file, and upload the site.</p>
        <button class="btn" data-a="discard" ${unpublished ? '' : 'disabled'}>Discard my unpublished changes</button>
      </div>` : ''}
      ${LIVE ? `<div class="modal-section">
        <h3>Visitors</h3>
        <p class="muted small">${AZT.visits?.count ? `${AZT.visits.count.toLocaleString()} so far. ` : ''}How many people have opened the site, day by day and page by page. Only you can see this.</p>
        <button class="btn" data-a="stats">Visitor statistics</button>
      </div>` : ''}
      ${TEST ? '' : `<div class="modal-section modal-row">
        <button class="btn" data-a="password">Change password</button>
        <button class="btn" data-a="logout">Log out</button>
      </div>`}`;
    wireClose(m);
    m.addEventListener('click', async (ev) => {
      const el = ev.target.closest('[data-a]');
      const a = el?.dataset.a;
      if (a === 'config') downloadConfig();
      if (a === 'stats') { AZT.visits?.openStats(m, openModal, closeModal); return; }   // js/visits.js; Back builds the zone's box again
      if (a === 'publish') { publishPage(); if (!LIVE) setTimeout(() => { closeModal(); refreshBar(); }, 300); }
      if (a === 'publish-live') {
        const err = m.querySelector('[data-r="err"]'), st = m.querySelector('[data-r="state"]');
        el.disabled = true; el.textContent = 'Publishing…'; err.textContent = '';
        try {
          if (await publishLive()) { st.className = 'muted'; st.textContent = '✓ Published. Visitors see the same as you.'; }
        } catch (ex) { if (!handleExpired(ex)) err.textContent = `Not published: ${ex.message}`; }
        el.disabled = false; el.textContent = `Publish ${p.label.toLowerCase()} now`;
        refreshBar();
      }
      if (a === 'discard' && confirm(`Throw away your unpublished ${p.label.toLowerCase()} changes and go back to the published version?`)) discardDraft(p);
      if (a === 'logout') {
        if (LIVE) { el.disabled = true; await B.signOut(); } else localStorage.removeItem(SESSION);
        location.reload();
      }
      if (a === 'password' && LIVE) {
        m.innerHTML = head('🔑');
        wireClose(m);
        passwordForm(m, 'Choose a new password. It takes effect straight away, on every device.', 'Save new password', () => {
          m.innerHTML = `${head('✅')}<p>Password changed.</p>`;
          wireClose(m);
        }, (pw) => B.setPassword(pw));
      } else if (a === 'password') {
        m.innerHTML = head('🔑');
        wireClose(m);
        passwordForm(m, 'Choose a new password. A new <code>site-config.js</code> will download: put it in the <code>data</code> folder and upload it to change the published lock.', 'Save new password', () => {
          downloadConfig();
          closeModal();
        });
      }
    });
  }

  // Header button + editing bar
  let barStatus = null, barBtn = null, barText = null, barNote = '';
  function refreshBar() {
    if (!barStatus || !pageKnown) return;   // the page's scripts are still loading
    const mode = TEST ? ' (test mode, no password)' : '';
    if (!AZT.page) {   // a page with nothing to publish (Messages)
      barText.innerHTML = `<b>${zoneName}</b>${mode}. This page is private and has nothing to publish.`;
      barStatus.textContent = '';
      barBtn.hidden = true;
      return;
    }
    barBtn.hidden = false;
    const u = hasUnpublished();
    if (barNote && !u) barNote = '';
    barStatus.textContent = barNote || (u ? '● Unpublished changes' : '✓ Published');
    barStatus.classList.toggle('warn', u);
    if (LIVE) barBtn.disabled = !u || barBtn.dataset.busy === '1';
  }

  /** Admin: the Messages link becomes "Inbox", with the number of unread messages (js/inbox-store.js). */
  function refreshInboxBadge() {
    const link = document.querySelector('.site-header nav a[href="messages.html"]');
    if (!link || !isAdmin) return;
    let n = 0;
    try { n = (JSON.parse(localStorage.getItem('azt-inbox-v1')) || []).filter((m) => !m.read && !m.sealed).length; } catch { n = 0; }
    link.textContent = 'Inbox';
    if (n) {
      const b = document.createElement('span');
      b.className = 'nav-badge';
      b.textContent = n > 99 ? '99+' : n;
      b.setAttribute('aria-label', `${n} unread`);
      link.append(b);
    }
  }
  AZT.auth.refreshInboxBadge = refreshInboxBadge;

  document.addEventListener('DOMContentLoaded', () => {
    const header = document.querySelector('.site-header');
    if (!header) return;
    refreshInboxBadge();
    window.addEventListener('storage', (e) => { if (e.key === 'azt-inbox-v1') refreshInboxBadge(); });
    if (TEST) {
      // Test mode: a Visitor / Admin switch in place of the login button
      const seg = document.createElement('div');
      seg.className = 'mode-switch';
      seg.setAttribute('role', 'group');
      seg.setAttribute('aria-label', 'Test mode: view the site as');
      seg.title = 'Test mode: no password. Switch between what visitors see and the editing tools.';
      seg.innerHTML = `<button type="button" data-mode="visitor" aria-pressed="${!isAdmin}" aria-label="Visitor view">👁<span> Visitor</span></button><button type="button" data-mode="admin" aria-pressed="${isAdmin}" aria-label="Admin view">✏️<span> Admin</span></button>`;
      seg.addEventListener('click', (e) => {
        const mode = e.target.closest('[data-mode]')?.dataset.mode;
        if (!mode || (mode === 'admin') === isAdmin) return;
        localStorage.setItem(TEST_KEY, mode);
        // let the page save what it is in the middle of (its own unload handlers) before it reloads
        location.reload();
      });
      header.append(seg);
    } else {
      const btn = document.createElement('button');
      btn.className = 'zone-btn' + (isAdmin ? ' on' : '');
      btn.innerHTML = `${isAdmin ? '✏️' : '🔒'}<span> ${zoneName}</span>`;
      btn.setAttribute('aria-label', zoneName);
      btn.title = isAdmin ? 'Publish, change password or log out' : `Log in to ${zoneName} to edit`;
      btn.addEventListener('click', openModal);
      header.append(btn);
    }

    if (isAdmin) {
      const bar = document.createElement('div');
      bar.className = 'zone-bar';
      bar.innerHTML = `<span>Editing in <b>${zoneName}</b>${TEST ? ' (test mode, no password)' : ''}. Visitors see the published version.</span><span class="zone-status"></span>`;
      barText = bar.querySelector('span');
      barBtn = document.createElement('button');
      barBtn.className = 'btn';
      barBtn.hidden = true;   // shown by refreshBar once the page is known to have something to publish
      barBtn.textContent = LIVE ? 'Publish now' : 'Publish…';
      barBtn.addEventListener('click', async () => {
        if (!LIVE) { openModal(); return; }
        // with a backend, one press publishes
        barBtn.dataset.busy = '1'; barBtn.disabled = true; barBtn.textContent = 'Publishing…';
        barNote = '';
        try { await publishLive(); }
        catch (ex) { if (!handleExpired(ex)) barNote = `● Not published: ${ex.message}`; }
        barBtn.dataset.busy = ''; barBtn.textContent = 'Publish now';
        refreshBar();
      });
      bar.append(barBtn);
      header.after(bar);
      barStatus = bar.querySelector('.zone-status');
      refreshBar();
      setInterval(refreshBar, 4000);
    } else {
      const tag = document.createElement('span');
      tag.className = 'view-tag';
      tag.textContent = TEST ? 'Visitor preview' : 'View only';
      if (TEST) tag.title = 'Test mode: this shows your unpublished drafts the way a visitor would see them once published.';
      header.querySelector('nav')?.after(tag);
    }
  });
})();
