/*
 * Messages page (messages.html).
 *   Visitors: a form to send Cameron a private message.
 *   Cameron (admin): the inbox. Private messages and volunteers' offers, with unread marks,
 *   reply, delete, and a box to file a message from an email.
 *
 * How a message gets from the form to the inbox, and where the inbox is kept: js/inbox-store.js.
 * Nothing on this page is published.
 */
(() => {
  'use strict';
  const AZT = window.AZT;
  const EDIT = !!AZT.auth?.isAdmin;
  const TEST = !!AZT.auth?.testMode;
  const OWNER = AZT.auth?.owner || 'The hiker';
  const esc = AZT.escapeHtml;
  const inbox = AZT.inbox;
  const root = document.getElementById('msgRoot');
  const MAX_TEXT = 600;   // keeps the email link short enough for every email app
  const to = String(AZT.store.data.settings.volunteerEmail || '').trim();
  const validEmail = (s) => /^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+$/.test(s);
  const when = (t) => new Date(t).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const mailto = (addr, subject, body) => `mailto:${encodeURIComponent(addr).replace(/%40/g, '@')}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;

  // Passages in the order they are hiked, for "seal it until..."
  const passages = [];
  if (window.AZT_TRAIL && AZT.buildRoute) {
    const M = AZT.store.data, route = AZT.buildRoute(window.AZT_TRAIL, M.settings.route);
    (M.settings.direction === 'sobo' ? [...route.passages].reverse() : route.passages).forEach((p) => { if (!passages.includes(p.props)) passages.push(p.props); });
  }

  // ---------- Visitors: write a message ----------
  function visitor() {
    root.classList.add('msg-compose');
    root.innerHTML = `
      <h1 class="msg-title">Message ${esc(OWNER)}</h1>
      <p class="muted">A private note: only ${esc(OWNER)} reads it. For something everyone can see, use the <a href="feed.html">Feed</a>.</p>
      <form id="msgForm">
        ${AZT.botTrap?.html || ''}
        <label class="field">Your name<input type="text" name="from" maxlength="80" autocomplete="name" required></label>
        <label class="field">How to reach you, if you’d like a reply (phone or email)<input type="text" name="contact" maxlength="120"></label>
        <label class="field">Message<textarea name="text" rows="6" maxlength="${MAX_TEXT}" required></textarea></label>
        ${passages.length > 1 ? `<label class="check-row"><input type="checkbox" name="sealed"> Seal it until ${esc(OWNER)} reaches…</label>
        <select name="lock" hidden aria-label="Passage where the message opens">
          ${passages.slice(1).map((p) => `<option value="${Number(p.passage)}">Passage ${Number(p.passage)}: ${esc(p.name)}</option>`).join('')}
        </select>
        <p class="muted small" id="sealNote" hidden>A sealed message waits in ${esc(OWNER)}’s inbox, closed, and opens when ${esc(OWNER)} checks in at that passage.</p>` : ''}
        <div class="field-row">
          ${inbox.live ? `<button class="btn primary grow" type="submit">Send to ${esc(OWNER)}</button>`
            : `<button class="btn primary grow" type="submit" ${validEmail(to) ? '' : 'hidden'}>Write email to ${esc(OWNER)}</button>
          <button class="btn" type="button" data-a="copy">Copy message</button>`}
        </div>
        ${TEST ? '<button class="btn test-send" type="button" data-a="test">🧪 Send to inbox (test mode)</button>' : ''}
        <p class="calc-result" id="msgStatus" role="status"></p>
        <p class="muted small">${inbox.live ? `Your message goes straight to ${esc(OWNER)}’s inbox on this site.` : 'This site has no server, so your message goes by email: it opens in your own email app, ready to send.'}</p>
      </form>`;
    const form = document.getElementById('msgForm');
    const status = (html) => { document.getElementById('msgStatus').innerHTML = html; };
    form.elements.sealed?.addEventListener('change', () => {
      const on = form.elements.sealed.checked;
      form.elements.lock.hidden = !on;
      document.getElementById('sealNote').hidden = !on;
    });

    function build() {
      const from = form.elements.from.value.trim(), contact = form.elements.contact.value.trim(), text = form.elements.text.value.trim();
      if (!from || !text) { status('<span class="warn">Please add your name and a message.</span>'); return null; }
      const lock = form.elements.sealed?.checked ? form.elements.lock.value : null;
      if (lock) {
        // sealed: the email shows who it is from and where it opens, not the words
        const msg = { v: 1, id: inbox.newId(), t: Date.now(), kind: 'sealed', from, contact, text, lock };
        const body = [`A sealed message for you, from ${from}.`, `It opens when you check in at ${inbox.passageLabel(lock)}. No peeking!`, '',
          inbox.codeNote(OWNER), inbox.encode(msg)].join('\n');
        return { msg, sealed: true, subject: `Sealed trail message from ${from}`, body };
      }
      const msg = { v: 1, id: inbox.newId(), t: Date.now(), kind: 'msg', from, contact, text };
      const body = [`Hi ${OWNER},`, '', text, '', `From: ${from}`, contact ? `Contact: ${contact}` : null, '',
        inbox.codeNote(OWNER), inbox.encode(msg)].filter((l) => l != null).join('\n');
      return { msg, subject: `Message from ${from}`, body };
    }
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const m = build();
      if (m && inbox.live && AZT.botTrap?.caught(form)) { form.elements.text.value = ''; status(`Sent. ${esc(OWNER)} will see it in the inbox.`); return; }   // the bot trap: looks sent, isn't
      if (m && inbox.live) {
        const btn = form.querySelector('button[type="submit"]');
        btn.disabled = true; status('Sending…');
        try {
          await inbox.send(m.msg);
          form.elements.text.value = '';
          status(m.sealed ? `Sent, sealed. It opens when ${esc(OWNER)} checks in at ${esc(inbox.passageLabel(m.msg.lock))}.` : `Sent. ${esc(OWNER)} will see it in the inbox.`);
        } catch (ex) { status(`<span class="warn">Not sent: ${esc(ex.message)}</span>`); }
        btn.disabled = false;
        return;
      }
      if (!m || !validEmail(to)) return;
      location.href = mailto(to, m.subject, m.body);
      status('Your email app should open with the message ready. It isn’t sent until you press send there.');
    });
    form.addEventListener('click', async (e) => {
      const a = e.target.closest('[data-a]')?.dataset.a;
      if (!a) return;
      const m = build();
      if (!m) return;
      if (a === 'test') {
        inbox.add([m.msg]);
        form.elements.text.value = '';
        status(m.sealed ? '🧪 Filed in this browser’s inbox, sealed. Switch to <b>Admin</b>; it opens after a check-in at that passage.'
          : '🧪 Filed in this browser’s inbox. Switch to <b>Admin</b> to read it.');
        return;
      }
      const text = `${validEmail(to) ? `To: ${to}\n` : ''}Subject: ${m.subject}\n\n${m.body}`;
      try {
        await navigator.clipboard.writeText(text);
        status(validEmail(to) ? `Copied. Paste it into an email to ${esc(to)}.` : `Copied. Send it to ${esc(OWNER)} however you usually reach them.`);
      } catch {
        status('<textarea class="vol-copy" rows="6" readonly></textarea>');
        const ta = document.querySelector('#msgStatus textarea');
        ta.value = text; ta.focus(); ta.select();
      }
    });
  }

  // ---------- Cameron: the inbox ----------
  function admin() {
    let filter = 'all';
    let openId = null;
    root.innerHTML = `
      <div class="inbox-head">
        <h1 class="msg-title">Inbox</h1>
        <span class="muted" id="inboxCount"></span>
        <div class="seg inbox-filter" role="group" aria-label="Show">
          <button type="button" data-f="all" class="on">All</button>
          <button type="button" data-f="unread">Unread</button>
          <button type="button" data-f="offer">Offers</button>
          <button type="button" data-f="sealed">Sealed</button>
        </div>
      </div>
      <details class="feed-import inbox-import" ${inbox.live ? 'hidden' : ''}>
        <summary>Add a message from an email</summary>
        <p class="muted">Paste the whole email (or just its AZT-INBOX line). Messages, volunteer offers and sealed messages all work.</p>
        <textarea id="inboxPaste" rows="3" placeholder="AZT-INBOX:…:END"></textarea>
        <button class="btn" id="inboxImport">Add to inbox</button>
        <p class="calc-result" id="inboxMsg" role="status"></p>
      </details>
      <p class="calc-result inbox-note" id="inboxMsg2" role="status"></p>
      <ul class="inbox-list" id="inboxList"></ul>
      <p class="muted small inbox-foot">${inbox.live ? 'Private: only your login can read these. They are kept on the server until you delete them; read marks are remembered per browser.' : 'Private: the inbox is kept only in this browser and is never published. Deleting your browser’s site data empties it, so keep the emails.'}</p>`;
    const list = document.getElementById('inboxList');

    /** Copy an opened sealed message into the feed's draft (the Feed page publishes it). */
    function postToFeed(m) {
      const FEED = 'azt-feed-v1';
      // the feed's draft also holds reactions and comments: keep whatever else is in it
      let feed = null;
      try { feed = JSON.parse(localStorage.getItem(FEED)); } catch { feed = null; }
      if (!feed || !Array.isArray(feed.posts)) feed = JSON.parse(JSON.stringify(window.AZT_FEED || { posts: [] }));
      const posts = Array.isArray(feed.posts) ? feed.posts : (feed.posts = []);
      if (!posts.some((p) => p.id === m.id)) {
        posts.push({ id: m.id, time: m.time, kind: 'msg', from: m.from === 'Anonymous' ? '' : m.from, text: m.text, lock: m.lock });
        posts.sort((a, b) => a.time - b.time);
        localStorage.setItem(FEED, JSON.stringify(feed));
      }
    }

    function render() {
      const justOpened = inbox.sync();   // a check-in since the last visit may have opened sealed messages
      const all = inbox.load().sort((a, b) => b.time - a.time);
      const unread = all.filter((m) => !m.read && !m.sealed).length;
      const closed = all.filter((m) => m.sealed).length;
      if (justOpened) document.getElementById('inboxMsg2').textContent = `🔓 ${justOpened} sealed message${justOpened > 1 ? 's' : ''} just opened.`;
      document.getElementById('inboxCount').textContent = all.length ? `${all.length} message${all.length > 1 ? 's' : ''}, ${unread} unread${closed ? `, ${closed} sealed` : ''}` : '';
      const shown = all.filter((m) => filter === 'all' || (filter === 'unread' ? (!m.read && !m.sealed) || m.id === openId : m.kind === filter));
      list.replaceChildren(...shown.map((m) => {
        const li = document.createElement('li');
        const open = m.id === openId;
        li.className = `inbox-item${m.read || m.sealed ? '' : ' unread'}${open ? ' open' : ''}${m.sealed ? ' sealed' : ''}`;
        const place = m.kind === 'sealed' ? inbox.passageLabel(m.lock) : '';
        li.dataset.id = m.id;
        const replyTo = validEmail(m.contact) ? m.contact : null;
        li.innerHTML = `
          <button class="inbox-row" type="button" aria-expanded="${open}">
            <span class="inbox-dot" aria-hidden="true"></span>
            <span class="inbox-from">${esc(m.from || 'No name')}</span>
            ${m.kind === 'offer' ? '<span class="inbox-tag">🙋 Offer</span>' : ''}
            ${m.kind === 'sealed' ? `<span class="inbox-tag sealed">${m.sealed ? '🔒 Sealed' : '🔓 Opened'}</span>` : ''}
            <span class="inbox-preview">${esc(m.sealed ? `Opens at ${place}` : m.kind === 'offer' ? `${m.about}${m.text ? ' · ' + m.text : ''}` : m.text)}</span>
            <span class="inbox-time muted">${esc(when(m.time))}</span>
          </button>
          ${open && m.sealed ? `<div class="inbox-body">
            <div class="feed-sealed">Sealed message from ${esc(m.from || 'someone')}. It opens when you check in at ${esc(place)}.</div>
            <div class="field-row"><button class="btn" type="button" data-a="delete">Delete</button></div>
          </div>` : ''}
          ${open && !m.sealed ? `<div class="inbox-body">
            ${m.kind === 'sealed' ? `<div class="muted small">🔓 Opened at ${esc(place)}</div>` : ''}
            ${m.kind === 'offer' ? `<div class="inbox-about"><b>Offers to help with: ${esc(m.about)}</b>${m.need ? `<div>You asked for: ${esc(m.need)}</div>` : ''}${m.where ? `<div class="muted">${esc(m.where)}</div>` : ''}</div>` : ''}
            <div class="inbox-text">${esc(m.text) || '<span class="muted">(no message)</span>'}</div>
            <div class="inbox-contact" ${m.kind === 'sealed' && !m.contact ? 'hidden' : ''}>${m.contact ? `Reach ${esc(m.from || 'them')} at <b>${esc(m.contact)}</b>` : '<span class="muted">No contact details given.</span>'}</div>
            <div class="field-row">
              ${replyTo ? `<a class="btn primary" href="${esc(mailto(replyTo, m.kind === 'offer' ? `Re: your offer to help (${m.about})` : 'Re: your message', `Hi ${m.from},\n\n`))}">Reply by email</a>` : ''}
              ${m.kind === 'sealed' ? (m.shared ? '<span class="muted">✓ Posted to the feed. Publish the feed so visitors see it.</span>' : '<button class="btn" type="button" data-a="share">Post to the feed</button>') : ''}
              <button class="btn" type="button" data-a="unread">Mark unread</button>
              <button class="btn" type="button" data-a="delete">Delete</button>
            </div>
          </div>` : ''}`;
        return li;
      }));
      if (!shown.length) {
        list.innerHTML = `<li class="empty muted">${all.length ? 'Nothing here.' : inbox.live ? 'No messages yet.' : `No messages yet. When someone emails you from the site, paste the email into “Add a message from an email” above.`}</li>`;
      }
      AZT.auth.refreshInboxBadge?.();
    }

    const change = (id, fn) => { const l = inbox.load(); fn(l, l.findIndex((m) => m.id === id)); inbox.save(l); };
    list.addEventListener('click', (e) => {
      const id = e.target.closest('li[data-id]')?.dataset.id;
      if (!id) return;
      const a = e.target.closest('[data-a]')?.dataset.a;
      if (a === 'delete') {
        if (!confirm('Delete this message from the inbox?')) return;
        change(id, (l, i) => { if (i >= 0) l.splice(i, 1); });
        inbox.removeRemote(id);   // backend: off the server too
        openId = null;
      } else if (a === 'share') {
        const m = inbox.load().find((x) => x.id === id);
        if (!m || m.sealed || !confirm(`Post this message from ${m.from || 'Anonymous'} to the public feed?`)) return;
        postToFeed(m);
        change(id, (l, i) => { if (i >= 0) l[i].shared = true; });
      } else if (a === 'unread') {
        change(id, (l, i) => { if (i >= 0) l[i].read = false; });
        openId = null;
      } else if (e.target.closest('.inbox-row')) {
        openId = openId === id ? null : id;
        if (openId) change(id, (l, i) => { if (i >= 0 && !l[i].sealed) l[i].read = true; });   // opening it reads it (a sealed one has nothing to read yet)
      } else return;
      render();
    });
    root.querySelector('.inbox-filter').addEventListener('click', (e) => {
      const f = e.target.closest('[data-f]')?.dataset.f;
      if (!f) return;
      filter = f; openId = null;
      root.querySelectorAll('.inbox-filter button').forEach((b) => b.classList.toggle('on', b.dataset.f === f));
      render();
    });
    document.getElementById('inboxImport').addEventListener('click', () => {
      const out = document.getElementById('inboxMsg');
      const found = inbox.decode(document.getElementById('inboxPaste').value);
      if (!found.length) { out.innerHTML = '<span class="warn">No message code found in that text. It starts with AZT-INBOX: and ends with :END.</span>'; return; }
      const added = inbox.add(found);
      document.getElementById('inboxPaste').value = '';
      out.textContent = added ? `Added ${added} message${added > 1 ? 's' : ''}.` : 'That message is already in the inbox.';
      render();
    });
    window.addEventListener('storage', (e) => { if (e.key === inbox.KEY) render(); });   // filed from another tab
    render();
    if (inbox.live) {
      inbox.pull().then((n) => { if (n) render(); })
        .catch((ex) => { document.getElementById('inboxMsg2').innerHTML = `<span class="warn">Couldn’t check for new messages: ${esc(ex.message)}</span>`; });
    }
  }

  if (EDIT) admin(); else visitor();
})();
