/*
 * Shared state + helpers for the map page.
 *   AZT.store.data = { settings, days, pins, progress, resupply, paths }  (saved to localStorage)
 *     settings.route: which way through Flagstaff ('33' = urban route; absent = main line)
 *   AZT.dates      = small UTC date helpers
 */
window.AZT = window.AZT || {};
(() => {
  'use strict';
  const KEY = 'azt-map-v1';

  // ---- Dates (UTC math avoids daylight-saving off-by-one bugs) ----
  const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const parse = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); };
  AZT.dates = {
    addDays(iso, n) { const d = parse(iso); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); },
    short(iso) { const d = parse(iso); return `${DOW[d.getUTCDay()]}, ${MON[d.getUTCMonth()]} ${d.getUTCDate()}`; },
    long(iso) { const d = parse(iso); return `${MON[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`; },
    /** whole days from a to b (both 'YYYY-MM-DD') */
    diff(a, b) { return Math.round((parse(b) - parse(a)) / 86400000); },
    /** today's local date as 'YYYY-MM-DD' */
    today() { const n = new Date(); return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`; }
  };

  // Default start date: the itinerary page's start date if one exists
  function plannerStart() {
    try {
      const p = JSON.parse(localStorage.getItem('azt-planner-v1'));
      if (p && /^\d{4}-\d{2}-\d{2}$/.test(p.startDate)) return p.startDate;
    } catch { /* ignore */ }
    const now = new Date();
    return `${now.getMonth() > 2 ? now.getFullYear() + 1 : now.getFullYear()}-03-15`;
  }

  // View-only by default: visitors see the published data (data/map-data.js).
  // Logged in to Cameron's zone (js/auth.js): edit a draft saved in this browser.
  const EDIT = !!AZT.auth?.isAdmin;
  AZT.EDIT = EDIT;
  // Other pages (itinerary, feed) load this file to READ the map's data: they set
  // window.AZT_MAP_READONLY first, and then nothing is saved and the page keeps its own AZT.page.
  const READONLY = !!window.AZT_MAP_READONLY;
  const published = window.AZT_MAPDATA && typeof window.AZT_MAPDATA === 'object' ? window.AZT_MAPDATA : null;
  const copy = (x) => JSON.parse(JSON.stringify(x));

  let data = null;
  if (AZT.auth?.useDraft) { try { data = JSON.parse(localStorage.getItem(KEY)); } catch { data = null; } }   // admin, or visitor preview in test mode
  if ((!data || typeof data !== 'object') && published) data = copy(published);
  if (!data || typeof data !== 'object') data = {};
  data.settings = Object.assign({
    direction: 'nobo', startDate: plannerStart(), solveFor: 'days', avg: 15, totalDays: 60, restDays: 6
  }, data.settings);
  data.days = Array.isArray(data.days) ? data.days : [];
  data.pins = Array.isArray(data.pins) ? data.pins : [];
  // progress.current = latest position; checkins = history  [{ lat, lng, mile, off, accuracy, source, time }]
  data.progress = Object.assign({ current: null, checkins: [], live: false }, data.progress);
  // resupply stops moved, edited, removed or added on the map: { [stopId]: { ... } }  (see js/resupply.js)
  data.resupply = data.resupply && typeof data.resupply === 'object' && !Array.isArray(data.resupply) ? data.resupply : {};

  // paths drawn on the map: [{ id, name, color, pts: [[lat, lng, link?]] }]  (see js/paths.js)
  data.paths = Array.isArray(data.paths) ? data.paths : [];

  let timer = null;
  const flush = () => { if (EDIT && !READONLY) localStorage.setItem(KEY, JSON.stringify(data)); };
  AZT.store = {
    data,
    save() { if (!EDIT || READONLY) return; clearTimeout(timer); timer = setTimeout(flush, 150); },
    flush
  };
  if (!READONLY) window.addEventListener('beforeunload', flush);

  // For Cameron's zone: what "Publish" writes to data/map-data.js (live-tracking switch stays private)
  if (!READONLY) AZT.page = {
    label: 'Map', file: 'map-data.js', varName: 'AZT_MAPDATA', draftKeys: [KEY], published,
    current: () => ({
      settings: data.settings, days: data.days, pins: data.pins,
      progress: { current: data.progress.current, checkins: data.progress.checkins },
      edited: !!data.edited,
      resupply: Object.keys(data.resupply).length ? data.resupply : undefined,   // left out until a stop is moved
      paths: data.paths.length ? data.paths : undefined                          // left out until a path is drawn
    })
  };

  AZT.escapeHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (ch) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
})();
