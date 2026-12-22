/*
 * AZT Planner — the visitor counter. Needs the backend (js/backend.js); with it off this does nothing.
 *
 * Counting: each browser makes up a random id once and keeps it (localStorage 'azt-visitor-id').
 * Opening a page tells the server that id, the page, "phone" or "computer", and the site the
 * visitor came from (its name only, e.g. facebook.com). No name, no internet address. A page
 * counts once per browser tab session, so reloading does not add visits. Cameron's own visits
 * (logged in) and automated browsers are not counted.
 *
 * Showing: the Itinerary page has one line with the number of visitors so far (any element with
 * data-visit-count, written by js/planner.js). The detail is for Cameron only: Cameron's zone >
 * Visitor statistics, which the server answers only for the owner's login.
 *
 * Server side: backend/visitor-counter.sql (tables visitors and visit_days, functions log_visit
 * and visit_stats). Until that file has been run in Supabase the counter stays hidden.
 */
window.AZT = window.AZT || {};
(() => {
  'use strict';
  const B = AZT.backend;
  const ID = 'azt-visitor-id', LAST = 'azt-visit-count';
  const PAGES = { '': 'itinerary', 'index.html': 'itinerary', 'map.html': 'map', 'feed.html': 'feed', 'donate.html': 'donate', 'messages.html': 'messages' };
  const PAGE_NAMES = { itinerary: 'Itinerary', map: 'Map', feed: 'Feed', donate: 'Donate', messages: 'Messages' };
  const page = PAGES[location.pathname.split('/').pop().toLowerCase()];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const num = (n) => (Number(n) || 0).toLocaleString();

  let count = null;
  try { const c = Number(localStorage.getItem(LAST)); if (c > 0) count = c; } catch { /* no storage */ }

  /** Fill in the counter line wherever the page has one. Called again each time the Itinerary redraws. */
  function show() {
    document.querySelectorAll('[data-visit-count]').forEach((el) => {
      el.hidden = !(count > 0);
      if (count > 0) el.textContent = `${num(count)} ${count === 1 ? 'visitor' : 'visitors'} so far`;
    });
  }

  function visitorId() {
    const ok = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
    let id = localStorage.getItem(ID);
    if (!ok.test(id || '')) {
      if (crypto.randomUUID) id = crypto.randomUUID();
      else {   // pages not on https have no randomUUID
        const b = crypto.getRandomValues(new Uint8Array(16));
        b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
        const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
        id = `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
      }
      localStorage.setItem(ID, id);
    }
    return id;
  }

  async function record() {
    if (!B?.on || !page) return;
    const seen = `azt-visit-${page}`;
    let id = null;
    try {
      const robot = navigator.webdriver || /bot|crawl|spider|headless|preview|lighthouse/i.test(navigator.userAgent);
      if (!AZT.auth?.isAdmin && !robot && !sessionStorage.getItem(seen)) id = visitorId();
    } catch { id = null; }   // storage blocked: this browser is not counted
    if (!id && page !== 'itinerary') return;   // nothing to record, and no counter to fill in here
    let from = '';
    try { const h = new URL(document.referrer).hostname.replace(/^www\./, ''); if (h && h !== location.hostname) from = h; } catch { /* came directly */ }
    const device = window.matchMedia('(max-width: 760px), (pointer: coarse)').matches ? 'phone' : 'computer';
    try {
      const n = Number(await B.visits.log(id, page, device, from));
      if (id) sessionStorage.setItem(seen, '1');
      if (n > 0) { count = n; try { localStorage.setItem(LAST, String(n)); } catch { /* no storage */ } }
      show();
    } catch { /* offline, or the counter is not set up on the server: the page works without it */ }
  }

  // ---------- Cameron's zone: the statistics ----------
  const shortDay = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

  function statsHtml(s) {
    const periods = s.periods || [], days = s.days || [], pages = s.pages || [];
    const max = Math.max(1, ...days.map((d) => d.visitors));
    const best = days.reduce((a, d) => (d.visitors > (a?.visitors || 0) ? d : a), null);
    const total = Number(s.visitors) || 0;
    const devices = (s.devices || []).filter((d) => d.device);
    const devTotal = devices.reduce((a, d) => a + d.n, 0);
    const since = s.since ? new Date(s.since).toLocaleDateString(undefined, { dateStyle: 'medium' }) : '';
    return `
      <p class="muted small">${since ? `Counting since ${since}. ` : ''}Your own visits while logged in are not counted.</p>
      <div class="vs-tiles">
        <div class="vs-tile"><b>${num(total)}</b><span>visitors in all</span><small>${num(s.returning)} came back on another day</small></div>
        ${periods.map((p) => `<div class="vs-tile"><b>${num(p.visitors)}</b><span>${esc(p.label).toLowerCase()}</span><small>${num(p.new)} new · ${num(p.views)} page visits</small></div>`).join('')}
      </div>
      <h3>Visitors per day, last 30 days</h3>
      <div class="vs-days" role="img" aria-label="Visitors per day for the last 30 days. ${best ? `The busiest day was ${shortDay(best.day)} with ${num(best.visitors)}.` : 'No visits yet.'}">
        ${days.map((d) => `<i style="height:${Math.max(d.visitors ? 4 : 0, Math.round((d.visitors / max) * 100))}%" title="${shortDay(d.day)}: ${num(d.visitors)} visitors, ${num(d.views)} page visits"></i>`).join('')}
      </div>
      <p class="vs-axis muted small"><span>${days.length ? shortDay(days[0].day) : ''}</span><span>${best ? `Busiest: ${shortDay(best.day)}, ${num(best.visitors)}` : 'No visits yet'}</span><span>today</span></p>
      <h3>By page</h3>
      <table class="vs-table">
        <thead><tr><th>Page</th><th>Visitors, 30 days</th><th>Page visits, 30 days</th><th>Visitors, all</th><th>Page visits, all</th></tr></thead>
        <tbody>${pages.length ? pages.map((p) => `<tr><th>${esc(PAGE_NAMES[p.page] || p.page)}</th><td>${num(p.visitors30)}</td><td>${num(p.views30)}</td><td>${num(p.visitors)}</td><td>${num(p.views)}</td></tr>`).join('')
          : '<tr><td colspan="5">No visits yet.</td></tr>'}</tbody>
      </table>
      ${devTotal ? `<h3>Devices</h3><p>${devices.map((d) => `${d.device === 'phone' ? 'Phone or tablet' : 'Computer'} ${Math.round((d.n / devTotal) * 100)}% (${num(d.n)})`).join(' · ')}</p>` : ''}
      <h3>Where visitors came from</h3>
      ${(s.referrers || []).length ? `<ul class="vs-list">${s.referrers.map((r) => `<li><span>${esc(r.referrer)}</span><b>${num(r.n)}</b></li>`).join('')}</ul>` : ''}
      <p class="muted small">${(s.referrers || []).length ? 'Counted on a visitor’s first visit only. ' : ''}Visitors who typed the address, used a bookmark, or tapped a link in a text message or most apps leave no trace of where they came from.</p>
      <p class="muted small">A “visitor” is one browser. The same person on a phone and a computer counts as two, and someone who clears their browser’s data counts again. A “page visit” is a page opened in a browser tab; reloading it does not add one. Days are in Arizona time. Page visits are kept for 400 days.</p>`;
  }

  /** Fill the zone's dialog (m) with the statistics. back() returns to the zone, close() shuts the dialog. */
  async function openStats(m, back, close) {
    m.innerHTML = `<button class="modal-x" aria-label="Close">✕</button><h2 id="zoneTitle">📊 Visitors</h2>
      <div class="vs" aria-live="polite"><p class="muted">Loading…</p></div>
      <div class="modal-section modal-row"><button class="btn" data-vs="back">← Back</button><button class="btn" data-vs="again">Refresh</button></div>`;
    m.classList.add('modal-wide');
    const box = m.querySelector('.vs');
    m.querySelector('.modal-x').addEventListener('click', close);
    m.querySelector('[data-vs="back"]').addEventListener('click', () => { m.classList.remove('modal-wide'); back(); });
    const load = async () => {
      box.innerHTML = '<p class="muted">Loading…</p>';
      try { box.innerHTML = statsHtml(await B.visits.stats() || {}); }
      catch (e) {
        box.innerHTML = `<p class="modal-err">${e.status === 404
          ? 'The server has no visitor counter yet: run backend/visitor-counter.sql in Supabase (SQL Editor) first.'
          : esc(e.message)}</p>`;
      }
    };
    m.querySelector('[data-vs="again"]').addEventListener('click', load);
    await load();
  }

  AZT.visits = { show, openStats, get count() { return count; } };
  show();
  record();
})();
