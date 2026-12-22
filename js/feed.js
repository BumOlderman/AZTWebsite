/*
 * Feed page (feed.html): a simple social feed.
 *
 * Posts are saved as a draft in this browser (localStorage 'azt-feed-v1') and published in
 * data/feed-data.js (window.AZT_FEED = { posts: [...] }, oldest first):
 *   { id, time, kind: 'post' | 'msg', text, from, img, mile, lock, enc }
 *     post  written by Cameron in Cameron's zone; may carry a photo (img)
 *     msg   a visitor's post. from = their name ('' = anonymous).
 *           lock = passage number: the message stays sealed until a check-in reaches that passage.
 *           enc  = the text of a sealed message, base64 (see "Sealed messages")
 *
 * GPS check-ins are not stored here. They are read from the map's data (the Progress tab's
 * check-in history) and shown as posts, so a check-in appears in the feed by itself. The
 * map's data also says how far the hike has got, which is what opens sealed messages.
 * js/map-store.js loads that data read-only on this page.
 *
 * Who can post, react and comment (there is no server)
 *   The page has one way in: the Post box (and, under each post, reactions and comments).
 *     - Cameron, and anyone while test mode is on, writes straight into the feed's draft
 *       in this browser; publishing the feed shows the result to everyone.
 *     - A real visitor has nowhere to send a post, so theirs is kept on their own device
 *       (localStorage 'azt-feed-local': posts and comments; 'azt-feed-mine': reactions) and
 *       shown back to them marked "only on this device". Nobody else sees it. Sharing
 *       visitors' posts needs a backend; this is the place to plug one in (see canWrite).
 *   Private notes and sealed messages are sent from the Messages page, by email.
 *
 * Likes, emoji reactions and comments
 *   Kept beside the posts:  reactions: { [postId]: { '🤙': 3, ... } },
 *   comments: { [postId]: [{ id, time, from, text, owner }] }  (owner = written by Cameron).
 *   The like is the 🤙 reaction. Which reactions this browser has given is remembered in
 *   localStorage 'azt-feed-mine', so a second click takes one back.
 *
 * Sealed messages
 *   Written on the Messages page. Once one has opened in the inbox, Cameron can post it to
 *   the feed from there; it then shows here like any post, with "Opened at Passage N".
 *   Older feeds may still hold sealed posts of their own (lock + enc); those stay covered
 *   until a check-in reaches the passage. That cover is not encryption.
 *
 * Photos (framework)
 *   A photo is shrunk in the browser and kept in this browser's IndexedDB while it is a draft.
 *   The post stores only a file name. To publish, "Download new photos" saves the files; they
 *   go in the site's images/feed/ folder. A photo is shown from images/feed/ when it is there,
 *   otherwise from this browser's draft copy.
 *
 * With a backend (js/backend.js; LIVE below)
 *   Visitors' posts, everyone's comments and all reactions go to the server and show for
 *   everyone straight away; they are not part of the draft and need no publishing. Cameron
 *   can delete any of them (✕), at once. Cameron's own posts are still a draft until the
 *   feed is published, so they can be written with no signal. Photos are uploaded to the
 *   server's storage when posted, or when the feed is published if there was no signal.
 */
(() => {
  'use strict';
  const AZT = window.AZT;
  const KEY = 'azt-feed-v1';
  const BE = AZT.backend;
  const LIVE = !!BE?.on;
  const EDIT = !!AZT.auth?.isAdmin;
  const esc = AZT.escapeHtml;
  const M = AZT.store.data;   // the map's data, read-only here: settings, day plan, check-ins
  const $ = (id) => document.getElementById(id);
  const OWNER = AZT.auth?.owner || 'The hiker';
  const IMG_DIR = 'images/feed/';
  const MAX_TEXT = 500;
  const HONEYPOT = AZT.botTrap?.html || '';
  const isBot = (form) => !!AZT.botTrap?.caught(form);
  const r1 = (n) => (Math.round(n * 10) / 10).toFixed(1);
  const uid = () => Math.random().toString(36).slice(2, 10);
  const when = (t) => new Date(t).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

  // ---------- The feed's own data ----------
  const published = window.AZT_FEED && Array.isArray(window.AZT_FEED.posts) ? window.AZT_FEED : null;
  let posts = null, draft = null;
  if (AZT.auth?.useDraft) { try { draft = JSON.parse(localStorage.getItem(KEY)); posts = draft?.posts; } catch { draft = null; posts = null; } }   // admin, or visitor preview in test mode
  if (!Array.isArray(posts)) { draft = null; posts = published ? JSON.parse(JSON.stringify(published.posts)) : []; }
  // likes / emoji reactions and comments, by post id (see "Likes, emoji reactions and comments" above)
  const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? JSON.parse(JSON.stringify(v)) : {});
  const reactions = obj((draft || published)?.reactions);
  const comments = obj((draft || published)?.comments);
  const TEST = !!AZT.auth?.testMode;
  const canWrite = EDIT || TEST;   // may add to the feed's draft: Cameron, or anyone in test mode
  // posts written while the feed was a tab on the map page were kept with the map
  if (!posts.length && Array.isArray(M.feed) && M.feed.length) posts = M.feed.filter((p) => p.kind !== 'checkin');
  /** The feed as it is saved and published. Reactions and comments are left out while there are none. */
  const state = () => {
    const out = { posts };
    if (Object.keys(reactions).length) out.reactions = reactions;
    if (Object.keys(comments).length) out.comments = comments;
    return out;
  };
  const save = () => { if (canWrite) localStorage.setItem(KEY, JSON.stringify(state())); };
  AZT.page = { label: 'Feed', file: 'feed-data.js', varName: 'AZT_FEED', draftKeys: [KEY], published, current: state };

  // ---------- Trail position (for sealed messages and check-in posts) ----------
  const trail = window.AZT_TRAIL;
  const route = trail ? AZT.buildRoute(trail, M.settings.route) : null;
  const TOTAL = route ? route.total : 0;
  const sobo = () => M.settings.direction === 'sobo';
  const progressOf = (mile) => (sobo() ? TOTAL - mile : mile);
  const passageProps = (n) => trail?.features.map((f) => f.properties).find((p) => Number(p.passage) === Number(n));
  const passageLabel = (n) => { const p = passageProps(n); return p ? `Passage ${Number(p.passage)}: ${p.name}` : `Passage ${n}`; };

  /** Miles hiked at which a message locked to passage n opens: where the hike enters that passage. */
  function lockProgress(n) {
    if (!route) return Infinity;
    n = Number(n);
    if (sobo()) {
      const p = [...route.passages].reverse().find((x) => Number(x.props.passage) <= n);
      return p ? TOTAL - p.o1 : TOTAL;
    }
    const p = route.passages.find((x) => Number(x.props.passage) >= n);   // a passage off this route opens at the next one on it
    return p ? p.o0 : TOTAL;
  }
  /** Furthest point reached by any check-in, in miles hiked. */
  function reached() {
    const all = [M.progress.current, ...M.progress.checkins].filter((c) => c && Number.isFinite(c.mile));
    return all.length ? Math.max(...all.map((c) => progressOf(c.mile))) : -1;
  }
  const isLocked = (post) => post.lock != null && reached() < lockProgress(post.lock) - 0.05;

  /** GPS check-ins from the map's Progress tab, as posts. */
  function checkinPosts() {
    return M.progress.checkins.filter((c) => c && c.source === 'gps' && Number.isFinite(c.mile)).map((c) => {
      const pas = route ? route.passageAt(c.mile).props : null;
      const d = new Date(c.time);
      const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const day = AZT.dates.diff(M.settings.startDate, iso) + 1;
      const inPlan = M.days.length && day >= 1 && day <= M.days.length;
      return {
        id: `ci-${c.time}`, kind: 'checkin', time: c.time, mile: c.mile, lat: c.lat, lng: c.lng,
        text: `Checked in at trail mile ${r1(c.mile)}${inPlan ? ` on day ${day}` : ''}.` +
          (pas ? ` Passage ${Number(pas.passage)}: ${pas.name}. ${r1(progressOf(c.mile))} miles hiked, ${r1(TOTAL - progressOf(c.mile))} to go.` : '')
      };
    });
  }

  // ---------- Text <-> code ----------
  const b64 = (str) => { let s = ''; new TextEncoder().encode(str).forEach((b) => { s += String.fromCharCode(b); }); return btoa(s); };
  const unb64 = (str) => new TextDecoder().decode(Uint8Array.from(atob(str), (c) => c.charCodeAt(0)));

  // ---------- Photos ----------
  const idb = (() => {
    let dbp = null;
    const open = () => dbp || (dbp = new Promise((res, rej) => {
      const rq = indexedDB.open('azt-feed-images', 1);
      rq.onupgradeneeded = () => rq.result.createObjectStore('img');
      rq.onsuccess = () => res(rq.result);
      rq.onerror = () => rej(rq.error);
    }));
    const tx = async (mode, fn) => {
      const db = await open();
      return new Promise((res, rej) => { const rq = fn(db.transaction('img', mode).objectStore('img')); rq.onsuccess = () => res(rq.result); rq.onerror = () => rej(rq.error); });
    };
    return {
      put: (name, blob) => tx('readwrite', (s) => s.put(blob, name)),
      get: (name) => tx('readonly', (s) => s.get(name)),
      del: (name) => tx('readwrite', (s) => s.delete(name))
    };
  })();

  /** Shrink a picked image to a JPEG no larger than 1280 px on its long side. */
  function shrink(file) {
    return new Promise((res, rej) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const k = Math.min(1, 1280 / Math.max(img.naturalWidth, img.naturalHeight));
        const c = document.createElement('canvas');
        c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        c.toBlob((b) => (b ? res(b) : rej(new Error('Could not read that image.'))), 'image/jpeg', 0.82);
      };
      img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('Could not read that image.')); };
      img.src = url;
    });
  }
  const blobToDataUrl = (blob) => new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = () => rej(fr.error); fr.readAsDataURL(blob); });

  /** Keep a photo for a post. Returns what to store in post.img: a file name, or (if this browser has no IndexedDB) the image itself. */
  async function keepPhoto(file) {
    const blob = await shrink(file);
    const d = new Date();
    const name = `feed-${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}-${uid()}.jpg`;
    try { await idb.put(name, blob); return name; } catch { return blobToDataUrl(blob); }
  }
  const photoUrl = (name) => (LIVE ? BE.fileUrl(name) : IMG_DIR + name);
  const onSite = (name) => new Promise((res) => { const i = new Image(); i.onload = () => res(true); i.onerror = () => res(false); i.src = photoUrl(name); });

  /** Point an <img> at a post's photo: the published file if it is there, else this browser's draft copy. */
  function showPhoto(imgEl, name) {
    if (name.startsWith('data:')) { imgEl.src = name; return; }
    imgEl.onerror = async () => {
      imgEl.onerror = null;
      try { const b = await idb.get(name); if (b) { imgEl.src = URL.createObjectURL(b); return; } } catch { /* fall through */ }
      imgEl.replaceWith(Object.assign(document.createElement('div'), { className: 'feed-noimg muted', textContent: 'Photo not uploaded yet' }));
    };
    imgEl.src = photoUrl(name);
  }
  /** Draft photos used by a post that are not in the site's images/feed/ folder yet. */
  async function unpublishedPhotos() {
    const names = posts.map((p) => p.img).filter((n) => n && !n.startsWith('data:'));
    const out = [];
    for (const n of names) { if (!(await onSite(n))) { try { const b = await idb.get(n); if (b) out.push({ name: n, blob: b }); } catch { /* skip */ } } }
    return out;
  }
  /** Backend: send the draft photos to the server. Throws if one can't be sent. */
  async function uploadPhotos() {
    for (const { name, blob } of await unpublishedPhotos()) await BE.upload(name, blob);
  }
  if (LIVE) AZT.page.beforePublish = uploadPhotos;   // publishing the feed sends any photos still waiting

  // ---------- Compose: Cameron ----------
  function adminCompose(box) {
    box.innerHTML = `
      <textarea id="feedText" rows="3" maxlength="2000" placeholder="Post an update…"></textarea>
      <div class="field-row">
        <label class="btn" for="feedPhoto">📷 Add photo</label>
        <input type="file" id="feedPhoto" accept="image/*" hidden>
        <span class="muted grow" id="feedPhotoName"></span>
        <button class="btn primary" id="feedPost">Post</button>
      </div>
      <p class="calc-result" id="feedMsg"></p>
      <div class="feed-photos" id="feedPhotos" hidden>
        <button class="btn" id="feedDownload"></button>
        <p class="muted">${LIVE ? 'Not on the server yet (there was no connection). They are sent when you publish the feed, or now with this button.' : 'Put the downloaded files in the site’s <code>images/feed</code> folder and upload them with the site.'}</p>
      </div>
      <p class="muted small">GPS check-ins from the Map page’s Progress tab show up here by themselves.</p>
      ${LIVE ? `<div class="feed-mod">
        <h4>Visitors’ posts</h4>
        <div class="field-row">
          <span class="grow" id="modState">Checking…</span>
          <button class="btn" type="button" id="modPause" disabled>Pause</button>
        </div>
        <div class="field-row">
          <select id="modSince" aria-label="Which visitor posts to delete">
            <option value="1">From the last hour</option>
            <option value="24">From the last 24 hours</option>
            <option value="168">From the last 7 days</option>
            <option value="all">All of them</option>
          </select>
          <button class="btn danger" type="button" id="modClean">Delete…</button>
        </div>
        <p class="calc-result" id="modMsg" role="status"></p>
        <p class="muted small">Pausing stops visitors posting and commenting, at once, until you turn it back on. Reactions and private messages still work. Delete removes visitors’ posts and comments (not yours) for everyone, for good.</p>
      </div>` : ''}`;
    if (LIVE) moderationControls();
    const msg = (t, warn) => { $('feedMsg').innerHTML = warn ? `<span class="warn">${esc(t)}</span>` : esc(t); };
    let photo = null;
    $('feedPhoto').addEventListener('change', (e) => {
      photo = e.target.files[0] || null;
      $('feedPhotoName').textContent = photo ? photo.name : '';
    });
    $('feedPost').addEventListener('click', async () => {
      const text = $('feedText').value.trim();
      if (!text && !photo) { msg('Write something or add a photo first.', true); return; }
      const post = { id: uid(), time: Date.now(), kind: 'post', text };
      if (photo) {
        msg('Preparing the photo…');
        try { post.img = await keepPhoto(photo); } catch (ex) { msg(ex.message, true); return; }
        if (LIVE && !post.img.startsWith('data:')) {
          msg('Uploading the photo…');
          try { await BE.upload(post.img, await idb.get(post.img)); } catch { /* no signal: it stays in this browser and goes up when the feed is published */ }
        }
      }
      // tag the post with where you were, if you have checked in
      if (M.progress.current && Number.isFinite(M.progress.current.mile)) post.mile = M.progress.current.mile;
      posts.push(post);
      save(); render();
      $('feedText').value = ''; $('feedPhoto').value = ''; $('feedPhotoName').textContent = ''; photo = null;
      msg(LIVE ? 'Posted to your draft. Press “Publish now” at the top so visitors see it.' : 'Posted. Publish the feed so visitors see it.');
    });
    $('feedDownload').addEventListener('click', async () => {
      if (LIVE) {
        msg('Uploading…');
        try { await uploadPhotos(); msg('Photos uploaded.'); } catch (ex) { msg(`Not uploaded: ${ex.message}`, true); }
        refreshPhotoButton();
        return;
      }
      (await unpublishedPhotos()).forEach(({ name, blob }, i) => setTimeout(() => {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob); a.download = name;
        document.body.append(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      }, i * 400));   // spaced out: browsers drop downloads fired all at once
    });
  }
  // ---------- Cameron: pause visitors, delete visitor posts in bulk (backend only) ----------
  let modLoaded = false;   // the pause switch's state has come from the server
  function refreshModeration() {
    if (!EDIT || !$('modState')) return;
    $('modState').innerHTML = !modLoaded ? 'Can’t reach the server.'
      : remote.paused ? '<b class="warn">Paused:</b> visitors can’t post or comment.' : 'Visitors can post and comment.';
    $('modPause').disabled = !modLoaded;
    $('modPause').textContent = remote.paused ? 'Turn back on' : 'Pause';
    $('modPause').classList.toggle('primary', remote.paused);
  }
  /** Visitor posts and comments now on the page, made at or after `since` (ms; 0 = all). */
  function visitorCounts(since) {
    const posts = remote.posts.filter((p) => p.time >= since).length;
    const comments = Object.values(remote.comments).flat().filter((c) => !c.owner && c.time >= since).length;
    return { posts, comments };
  }
  function moderationControls() {
    const say = (t, warn) => { $('modMsg').innerHTML = warn ? `<span class="warn">${esc(t)}</span>` : esc(t); };
    $('modPause').addEventListener('click', async () => {
      const want = !remote.paused;
      $('modPause').disabled = true; say(want ? 'Pausing…' : 'Turning back on…');
      try {
        remote.paused = await BE.feed.setPaused(want);
        say(remote.paused ? 'Paused. Visitors see a note instead of the Post box.' : 'Visitors can post and comment again.');
      } catch (ex) { say(`Not changed: ${ex.message}`, true); }
      refreshModeration();
    });
    $('modClean').addEventListener('click', async () => {
      const v = $('modSince').value;
      const since = v === 'all' ? 0 : Date.now() - Number(v) * 3600e3;
      const n = visitorCounts(since);
      const what = `${n.posts} visitor post${n.posts === 1 ? '' : 's'} and ${n.comments} comment${n.comments === 1 ? '' : 's'}`;
      const range = $('modSince').selectedOptions[0].textContent.toLowerCase();   // "from the last hour"…
      if (!n.posts && !n.comments) { say(`No visitor posts or comments ${v === 'all' ? 'on the feed' : range}.`); return; }
      if (!confirm(`Delete ${what} ${v === 'all' ? '(all of them)' : range} for everyone?\n\nYour own posts and comments are kept. This can’t be undone.`)) return;
      $('modClean').disabled = true; say('Deleting…');
      try {
        const got = await BE.feed.removeVisitorsSince(since ? new Date(since).toISOString() : null);
        say(`Deleted ${got.posts} post${got.posts === 1 ? '' : 's'} and ${got.comments} comment${got.comments === 1 ? '' : 's'}.`);
        await loadRemote();
      } catch (ex) { say(`Not deleted: ${ex.message}`, true); }
      $('modClean').disabled = false;
    });
  }

  async function refreshPhotoButton() {
    if (!EDIT) return;
    const n = (await unpublishedPhotos()).length;
    $('feedPhotos').hidden = !n;
    $('feedDownload').textContent = LIVE ? `⬆ Upload ${n} waiting photo${n === 1 ? '' : 's'}` : `⬇ Download ${n} new photo${n === 1 ? '' : 's'}`;
  }

  // ---------- Compose: visitors ----------
  function visitorCompose(box) {
    box.innerHTML = `
      <p class="feed-paused" id="feedPaused" hidden>Posting and comments are paused for now. Please check back later. You can still send ${esc(OWNER)} a private note on <a href="messages.html">Messages</a>.</p>
      <form id="feedForm">
        ${HONEYPOT}
        <textarea name="text" rows="3" maxlength="${MAX_TEXT}" placeholder="Write a public post: cheer ${esc(OWNER)} on, share a tip…" required></textarea>
        <div class="field-row">
          <input type="text" name="from" class="grow" maxlength="60" autocomplete="name" placeholder="Your name (optional)" aria-label="Your name (optional)" value="${esc(localStorage.getItem(NAME) || '')}">
          <button class="btn primary" type="submit">Post</button>
        </div>
        <p class="calc-result" id="feedMsg" role="status"></p>
        <p class="muted small">Posts here are public. Without a name, yours shows as “Anonymous”. For a private note to ${esc(OWNER)}, use <a href="messages.html">Messages</a>.</p>
        ${LIVE ? '' : `<p class="muted small">${canWrite ? '🧪 Test mode: posts, reactions and comments you add here are saved in this browser’s feed draft.' : esc(LOCAL_NOTE)}</p>`}
      </form>`;
    const form = $('feedForm');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const text = form.elements.text.value.trim();
      if (!text) { $('feedMsg').innerHTML = '<span class="warn">Write something first.</span>'; return; }
      const from = form.elements.from.value.trim();
      if (isBot(form)) { form.elements.text.value = ''; $('feedMsg').textContent = 'Posted.'; return; }   // the bot trap: looks sent, isn't
      localStorage.setItem(NAME, from);
      if (LIVE) {
        const btn = form.querySelector('button[type="submit"]');
        btn.disabled = true; $('feedMsg').textContent = 'Posting…';
        try {
          const row = await BE.feed.add({ kind: 'post', author: from.slice(0, 60), body: text.slice(0, MAX_TEXT) });
          if (row) remote.posts.push(remotePost(row));
          form.elements.text.value = '';
          $('feedMsg').textContent = 'Posted.';
          render();
        } catch (ex) { $('feedMsg').innerHTML = `<span class="warn">Not posted: ${esc(ex.message)}</span>`; }
        btn.disabled = false;
        return;
      }
      const post = { id: uid(), time: Date.now(), kind: 'msg', from, text: text.slice(0, MAX_TEXT) };
      if (canWrite) { posts.push(post); save(); }
      else { local.posts.push(post); saveLocal(); }
      form.elements.text.value = '';
      $('feedMsg').textContent = canWrite ? 'Posted.' : 'Posted on this device.';
      render();
    });
  }

  // ---------- Likes, emoji reactions, comments ----------
  const LIKE = '🤙';   // the like: a hang-ten / shaka
  const EMOJIS = [LIKE, '❤️', '😂', '🔥', '👏', '🥾', '🌵', '😮'];
  const MAX_COMMENT = 300;
  const LOCAL_NOTE = 'This site can’t share visitors’ posts yet: what you post, comment or react stays on this device, where only you see it.';
  const MINE = 'azt-feed-mine', NAME = 'azt-feed-name';
  let mine = {};
  try { mine = obj(JSON.parse(localStorage.getItem(MINE))); } catch { mine = {}; }
  const openThreads = new Set();   // posts whose comments are showing
  // A real visitor's own posts and comments: this device only (there is no server to send them to)
  const LOCAL = 'azt-feed-local';
  let local = { posts: [], comments: {} };
  if (!canWrite) {
    try { const l = JSON.parse(localStorage.getItem(LOCAL)); if (l && Array.isArray(l.posts)) local = { posts: l.posts, comments: obj(l.comments) }; } catch { /* none */ }
  }
  const saveLocal = () => localStorage.setItem(LOCAL, JSON.stringify(local));
  // Backend: what is on the server (visitors' posts, comments, reaction counts). Not part of the draft.
  const remote = { posts: [], comments: {}, reactions: {}, paused: false };   // paused: Cameron has paused visitors' posts and comments
  const remotePost = (r) => ({ id: `v-${r.id}`, rid: r.id, remote: true, kind: 'msg', time: Date.parse(r.created_at) || Date.now(), from: r.author || '', text: r.body || '' });
  const remoteComment = (r) => ({ id: `v-${r.id}`, rid: r.id, remote: true, time: Date.parse(r.created_at) || Date.now(), from: r.author || '', text: r.body || '', owner: !!r.owner });
  async function loadRemote() {
    if (!LIVE) return;
    let got;
    try { got = await BE.feed.load(); } catch { refreshModeration(); return; }   // no connection: the published feed still shows
    modLoaded = true;
    remote.posts = got.items.filter((r) => r.kind === 'post').map(remotePost);
    remote.comments = {};
    got.items.filter((r) => r.kind === 'comment').forEach((r) => { (remote.comments[r.post_id] || (remote.comments[r.post_id] = [])).push(remoteComment(r)); });
    remote.reactions = {};
    got.reactions.forEach((r) => { (remote.reactions[r.post_id] || (remote.reactions[r.post_id] = {}))[r.emoji] = Number(r.count) || 0; });
    remote.paused = got.paused;
    showPaused();
    render();
  }
  /** Visitors: hide the Post box while Cameron has paused posting (comment boxes follow on the next render). */
  function showPaused() {
    if (EDIT) { refreshModeration(); return; }
    if ($('feedForm')) $('feedForm').hidden = remote.paused;
    if ($('feedPaused')) $('feedPaused').hidden = !remote.paused;
  }
  const allPosts = () => [...posts, ...remote.posts, ...local.posts.map((x) => ({ ...x, local: true })), ...checkinPosts()];
  const commentsOf = (pid) => [...(comments[pid] || []), ...(remote.comments[pid] || []), ...(local.comments[pid] || []).map((c) => ({ ...c, local: true }))]
    .sort((a, b) => a.time - b.time);
  const iReacted = (pid, em) => Array.isArray(mine[pid]) && mine[pid].includes(em);
  /** How many of one reaction to show. A real visitor's own tap is added on top: it is not in the data. */
  const countOf = (pid, em) => (Number(reactions[pid]?.[em]) || 0) + (Number(remote.reactions[pid]?.[em]) || 0) + (!LIVE && !canWrite && iReacted(pid, em) ? 1 : 0);

  function toggleReaction(pid, em) {
    if (!EMOJIS.includes(em)) return;
    const had = iReacted(pid, em);
    if (LIVE) {
      // shown at once, then sent; put back if the server can't be reached
      const r = remote.reactions[pid] || (remote.reactions[pid] = {});
      const bump = (d) => { r[em] = Math.max(0, (Number(r[em]) || 0) + d); };
      bump(had ? -1 : 1);
      BE.feed.react(pid, em, had ? -1 : 1).then((n) => { if (Number.isFinite(n)) { r[em] = Math.max(0, n); refreshSocial(pid); } })
        .catch(() => {
          bump(had ? 1 : -1);
          mine[pid] = had ? [...(mine[pid] || []), em] : (mine[pid] || []).filter((x) => x !== em);
          if (!mine[pid].length) delete mine[pid];
          localStorage.setItem(MINE, JSON.stringify(mine));
          refreshSocial(pid);
        });
    } else if (canWrite) {
      const r = reactions[pid] || (reactions[pid] = {});
      r[em] = Math.max(0, (Number(r[em]) || 0) + (had ? -1 : 1));
      if (!r[em]) delete r[em];
      if (!Object.keys(r).length) delete reactions[pid];
      save();
    }
    mine[pid] = had ? mine[pid].filter((x) => x !== em) : [...(mine[pid] || []), em];
    if (!mine[pid].length) delete mine[pid];
    localStorage.setItem(MINE, JSON.stringify(mine));
  }

  /** The row of reactions and the comment thread under a post. */
  function socialEl(post) {
    const pid = post.id;
    const el = document.createElement('div');
    el.className = 'feed-social';
    const list = commentsOf(pid);
    const shown = EMOJIS.filter((em) => em !== LIKE && countOf(pid, em) > 0);
    const chip = (em, cls) => {
      const n = countOf(pid, em);
      return `<button type="button" class="react ${cls}${iReacted(pid, em) ? ' on' : ''}" data-react="${em}" aria-pressed="${iReacted(pid, em)}" title="${em === LIKE ? 'Like' : 'React'}${iReacted(pid, em) ? ' (tap to take it back)' : ''}">${em}${n ? `<span>${n}</span>` : ''}</button>`;
    };
    const open = openThreads.has(pid);
    el.innerHTML = `
      <div class="feed-reacts">
        ${chip(LIKE, 'like')}${shown.map((em) => chip(em, '')).join('')}
        <button type="button" class="react add" data-a="picker" title="Add a reaction" aria-label="Add a reaction" aria-expanded="false">☺<small>+</small></button>
        <button type="button" class="react cmt${open ? ' on' : ''}" data-a="comments" aria-expanded="${open}" title="Comments">💬${list.length ? `<span>${list.length}</span>` : ''}</button>
      </div>
      <div class="feed-picker" hidden>${EMOJIS.map((em) => `<button type="button" data-react="${em}" class="${iReacted(pid, em) ? 'on' : ''}">${em}</button>`).join('')}</div>
      ${open ? `<div class="feed-comments">
        <ul>${list.map((c) => `<li data-c="${esc(c.id)}"><b>${esc(c.owner ? OWNER : (c.from || 'Anonymous'))}</b>${c.owner ? '<span class="feed-owner">🥾</span>' : ''}
          <span class="muted">${esc(when(c.time))}${c.local ? ' · only on this device' : ''}</span>${EDIT || c.local ? '<button class="menu-btn" type="button" data-a="del-comment" title="Delete this comment">✕</button>' : ''}
          <div class="feed-text">${esc(c.text)}</div></li>`).join('')}</ul>
        ${remote.paused && !EDIT ? '<p class="feed-paused small">Comments are paused for now.</p>' : `<form class="feed-cform">
          ${EDIT ? '' : `${HONEYPOT}<input type="text" name="from" maxlength="60" placeholder="Your name (optional)" autocomplete="name" value="${esc(localStorage.getItem(NAME) || '')}">`}
          <textarea name="text" rows="2" maxlength="${MAX_COMMENT}" placeholder="Add a comment…" required></textarea>
          <div class="field-row">
            <button class="btn primary" type="submit">Comment</button>
          </div>
          <p class="calc-result" role="status"></p>
        </form>`}
      </div>` : ''}`;
    return el;
  }
  /** Redraw one post's reactions and comments, leaving the rest of the page (and other open forms) alone. */
  function refreshSocial(pid) {
    const li = [...$('feedList').children].find((x) => x.dataset.id === pid);
    const post = allPosts().find((p) => p.id === pid);
    if (li && post) li.querySelector('.feed-social')?.replaceWith(socialEl(post));
  }

  async function submitComment(form, pid) {
    const post = allPosts().find((p) => p.id === pid);
    const status = form.querySelector('.calc-result');
    const text = form.elements.text.value.trim();
    const from = EDIT ? '' : (form.elements.from?.value.trim() || '');
    if (!post) return;
    if (!text) { status.innerHTML = '<span class="warn">Write a comment first.</span>'; return; }
    if (isBot(form)) { form.elements.text.value = ''; return; }   // the bot trap: looks sent, isn't
    if (!EDIT) localStorage.setItem(NAME, from);
    if (LIVE) {
      const btn = form.querySelector('button[type="submit"]');
      btn.disabled = true;
      try {
        const row = await BE.feed.add({ kind: 'comment', post_id: pid, author: from.slice(0, 60), body: text.slice(0, MAX_COMMENT) });
        if (row) (remote.comments[pid] || (remote.comments[pid] = [])).push(remoteComment(row));
        refreshSocial(pid);
      } catch (ex) { status.innerHTML = `<span class="warn">Not posted: ${esc(ex.message)}</span>`; btn.disabled = false; }
      return;
    }
    const c = { id: uid(), time: Date.now(), from, text: text.slice(0, MAX_COMMENT) };
    if (EDIT) c.owner = true;
    if (canWrite) { (comments[pid] || (comments[pid] = [])).push(c); save(); }
    else { (local.comments[pid] || (local.comments[pid] = [])).push(c); saveLocal(); }   // a real visitor: this device only
    refreshSocial(pid);
  }

  // ---------- The list ----------
  // Sealed messages Cameron has already seen open, so a newly opened one can be pointed out
  const SEEN = 'azt-feed-opened';
  let seen = [];
  try { seen = JSON.parse(localStorage.getItem(SEEN)) || []; } catch { seen = []; }

  function postEl(post) {
    const li = document.createElement('li');
    li.className = `feed-post ${post.kind}`;
    li.dataset.id = post.id;
    const locked = isLocked(post);
    const fresh = EDIT && post.lock != null && !locked && !seen.includes(post.id);
    if (fresh) li.classList.add('just-opened');
    const who = post.kind === 'msg' ? (post.from || 'Anonymous') : OWNER;
    const icon = post.kind === 'checkin' ? '📍' : post.kind === 'msg' ? (locked ? '🔒' : '💬') : '🥾';
    let text = post.text || '';
    if (post.enc && !locked) { try { text = unb64(post.enc); } catch { text = ''; } }
    li.innerHTML = `
      <div class="feed-head">
        <span class="feed-icon">${icon}</span>
        <b>${esc(who)}</b><span class="muted">${esc(when(post.time))}${post.local ? ' · only on this device' : ''}</span>
        ${(EDIT || post.local) && post.kind !== 'checkin' ? '<button class="menu-btn" data-del title="Delete this post">✕</button>' : ''}
      </div>
      ${locked ? `<div class="feed-sealed">Sealed message. It opens when ${esc(OWNER)} checks in at ${esc(passageLabel(post.lock))}.</div>`
        : `<div class="feed-text">${esc(text)}</div>`}
      ${post.lock != null && !locked ? `<div class="muted small">🔓 ${fresh ? '<b>Just opened</b> at' : 'Opened at'} ${esc(passageLabel(post.lock))}</div>` : ''}
      ${post.img && !locked ? '<img class="feed-img" alt="Photo from the trail" loading="lazy">' : ''}
      ${post.kind === 'checkin' && post.lat != null ? `<a class="btn feed-where" href="map.html#at=${Number(post.lat)},${Number(post.lng)}">Show on map</a>`
        : (post.kind === 'post' && post.mile != null ? `<div class="muted small">Near trail mile ${r1(post.mile)}</div>` : '')}`;
    const img = li.querySelector('.feed-img');
    if (img) showPhoto(img, post.img);
    if (!locked) li.append(socialEl(post));
    return li;
  }

  function render() {
    const list = $('feedList');
    const all = allPosts().sort((a, b) => b.time - a.time);
    list.replaceChildren(...all.map(postEl));
    if (!all.length) list.innerHTML = `<li class="empty muted">${EDIT ? 'Nothing posted yet.' : `${esc(OWNER)} hasn’t posted anything yet.`}</li>`;
    if (EDIT) {
      const open = posts.filter((p) => p.lock != null && !isLocked(p)).map((p) => p.id);
      if (open.some((id) => !seen.includes(id))) localStorage.setItem(SEEN, JSON.stringify(open));   // pointed out once, on this visit
    }
    refreshPhotoButton();
  }

  $('feedList').addEventListener('click', (e) => {
    const pid = e.target.closest('li.feed-post')?.dataset.id;
    if (!pid) return;
    const react = e.target.closest('[data-react]');
    const a = e.target.closest('[data-a]')?.dataset.a;
    if (react) { toggleReaction(pid, react.dataset.react); refreshSocial(pid); return; }
    if (a === 'picker') {
      const li = e.target.closest('li.feed-post'), pick = li.querySelector('.feed-picker');
      pick.hidden = !pick.hidden;
      e.target.closest('[data-a]').setAttribute('aria-expanded', String(!pick.hidden));
      return;
    }
    if (a === 'comments') {
      if (openThreads.has(pid)) openThreads.delete(pid); else openThreads.add(pid);
      refreshSocial(pid);
      if (openThreads.has(pid)) [...$('feedList').children].find((x) => x.dataset.id === pid)?.querySelector('.feed-cform textarea')?.focus({ preventScroll: true });
      return;
    }
    if (a === 'del-comment' && (remote.comments[pid] || []).some((c) => c.id === e.target.closest('li[data-c]')?.dataset.c)) {
      // on the server: Cameron deletes it there, at once
      const c = remote.comments[pid].find((x) => x.id === e.target.closest('li[data-c]').dataset.c);
      if (!EDIT || !confirm('Delete this comment for everyone?')) return;
      BE.feed.remove(c.rid).then(() => {
        remote.comments[pid] = remote.comments[pid].filter((x) => x !== c);
        refreshSocial(pid);
      }).catch((ex) => alert(`Not deleted: ${ex.message}`));
      return;
    }
    if (a === 'del-comment') {
      const cid = e.target.closest('li[data-c]')?.dataset.c;
      const mineHere = (local.comments[pid] || []).some((c) => c.id === cid);   // a visitor may delete their own
      if ((!EDIT && !mineHere) || !confirm('Delete this comment?')) return;
      const drop = (store) => { store[pid] = (store[pid] || []).filter((c) => c.id !== cid); if (!store[pid].length) delete store[pid]; };
      if (mineHere) { drop(local.comments); saveLocal(); } else { drop(comments); save(); }
      refreshSocial(pid);
      return;
    }
    if (!e.target.closest('[data-del]')) return;
    const own = local.posts.find((x) => x.id === pid);   // a visitor's own post, on this device
    if (own) {
      if (!confirm('Delete your post?')) return;
      local.posts.splice(local.posts.indexOf(own), 1);
      delete local.comments[pid];
      saveLocal(); render();
      return;
    }
    if (!EDIT) return;
    const theirs = remote.posts.find((x) => x.id === pid);   // a visitor's post, on the server
    if (theirs) {
      if (!confirm('Delete this post for everyone? This can’t be undone.')) return;
      BE.feed.remove(theirs.rid).then(() => {
        remote.posts.splice(remote.posts.indexOf(theirs), 1);
        render();
      }).catch((ex) => alert(`Not deleted: ${ex.message}`));
      return;
    }
    const post = posts.find((p) => p.id === pid);
    if (!post || !confirm('Delete this post from the feed?')) return;
    posts.splice(posts.indexOf(post), 1);
    delete reactions[pid]; delete comments[pid];
    if (post.img && !post.img.startsWith('data:')) idb.del(post.img).catch(() => {});
    save(); render();
  });
  $('feedList').addEventListener('submit', (e) => {
    if (!e.target.matches('.feed-cform')) return;
    e.preventDefault();
    submitComment(e.target, e.target.closest('li.feed-post').dataset.id);
  });

  if (EDIT) adminCompose($('feedCompose')); else visitorCompose($('feedCompose'));
  render();
  loadRemote();
})();
