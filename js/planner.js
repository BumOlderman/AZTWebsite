/*
 * AZT Planner — itinerary page
 *
 * Data model (saved to localStorage and exported as JSON):
 *   plan = {
 *     version, title, startDate: 'YYYY-MM-DD',
 *     columns: [{ id, name, type: 'text'|'number'|'total', width, source? }],
 *     rows:    [{ id, cells: { [columnId]: { v: 'text', f: { b, i, bg, fg } } } }]
 *   }
 *
 * Dates are never stored per row: a row's date is startDate + its position.
 * Changing the start date, inserting/deleting days, or dragging rows moves
 * dates around while every cell keeps its own text and formatting.
 */
(() => {
  'use strict';

  const STORE_KEY = 'azt-planner-v1';
  const VIEW_KEY = 'azt-planner-view-2';   // 'trail' (the default) | 'grid' | 'month'
  const FIXED_W = { day: 64, date: 118 };
  const $ = (s) => document.querySelector(s);
  const uid = () => Math.random().toString(36).slice(2, 10);

  // ---------- Dates (UTC math avoids daylight-saving off-by-one bugs) ----------
  const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const MONTH_FULL = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
    'August', 'September', 'October', 'November', 'December'];
  const parseISO = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); };
  const toISO = (d) => d.toISOString().slice(0, 10);
  const addDays = (iso, n) => { const d = parseISO(iso); d.setUTCDate(d.getUTCDate() + n); return toISO(d); };
  const dayDiff = (a, b) => Math.round((parseISO(b) - parseISO(a)) / 86400000);
  const fmtDate = (iso) => { const d = parseISO(iso); return `${MON[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`; };
  const rowDate = (i) => addDays(plan.startDate, i);

  // ---------- State ----------
  // View-only by default: visitors see the published itinerary (data/itinerary-data.js).
  // Logged in to Cameron's zone (js/auth.js): edit a draft saved in this browser.
  const EDIT = !!window.AZT?.auth?.isAdmin;
  const published = (() => {
    try { return window.AZT_ITINERARY ? normalize(JSON.parse(JSON.stringify(window.AZT_ITINERARY))) : null; }
    catch { return null; }
  })();
  // Admin works on the draft. Visitors get the published plan, except in test mode, where
  // Visitor view previews this browser's draft (AZT.auth.useDraft).
  let plan = EDIT
    ? (load() || (published && JSON.parse(JSON.stringify(published))) || defaultPlan())
    : ((window.AZT?.auth?.useDraft && load()) || published || { ...defaultPlan(), rows: [] });
  let view = ['trail', 'grid', 'month'].includes(localStorage.getItem(VIEW_KEY)) ? localStorage.getItem(VIEW_KEY) : 'trail';
  if (!EDIT) view = 'trail';   // Table and Calendar are for Cameron's zone only
  let sel = null;            // { anchor: {r, c}, focus: {r, c} } — indices into rows/columns
  let editing = null;        // the element currently being typed in (one undo step per edit session)
  const undoStack = [];
  const redoStack = [];

  function defaultPlan() {
    const col = (name, type, width, extra) => ({ id: uid(), name, type, width, ...extra });
    const miles = col('Miles', 'number', 80);
    const columns = [
      col('Passage', 'text', 170),
      col('Start', 'text', 160),
      col('End / Camp', 'text', 160),
      miles,
      col('Total Miles', 'total', 112, { source: miles.id }),
      col('Water', 'text', 170),
      col('Resupply', 'text', 140),
      col('Notes', 'text', 260)
    ];
    const rows = Array.from({ length: 10 }, () => ({ id: uid(), cells: {} }));
    rows[0].cells[columns[0].id] = { v: '1 – Huachuca Mountains', f: { b: true } };
    rows[0].cells[columns[1].id] = { v: 'Mexico border' };
    rows[0].cells[columns[7].id] = { v: 'Example row: edit or delete it', f: { bg: '#fff3b0' } };
    return { version: 1, title: 'Arizona Trail Thru-Hike', startDate: nextMarch15(), columns, rows };
  }

  function nextMarch15() {
    const now = new Date();
    const y = now.getMonth() > 2 ? now.getFullYear() + 1 : now.getFullYear();
    return `${y}-03-15`;
  }

  function normalize(p) {
    if (!p || !Array.isArray(p.columns) || !Array.isArray(p.rows)) throw new Error('Not a planner file');
    p.title = p.title || 'Arizona Trail Thru-Hike';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(p.startDate || '')) p.startDate = nextMarch15();
    p.columns.forEach((c) => {
      c.id = c.id || uid();
      c.name = c.name ?? 'Column';
      c.type = ['text', 'number', 'total'].includes(c.type) ? c.type : 'text';
      c.width = Math.max(50, Number(c.width) || 140);
    });
    p.rows.forEach((r) => { r.id = r.id || uid(); r.cells = r.cells || {}; });
    p.version = 1;
    return p;
  }

  function load() {
    try { const raw = localStorage.getItem(STORE_KEY); return raw ? normalize(JSON.parse(raw)) : null; }
    catch { return null; }
  }

  let saveTimer = null;
  function save() {
    if (!EDIT) return;   // view-only: never touch the draft
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => localStorage.setItem(STORE_KEY, JSON.stringify(plan)), 150);
  }

  // ---------- Undo / redo ----------
  function pushHistory() {
    undoStack.push(JSON.stringify(plan));
    if (undoStack.length > 200) undoStack.shift();
    redoStack.length = 0;
    updateUndoButtons();
  }
  function undo() {
    if (!EDIT || !undoStack.length) return;
    redoStack.push(JSON.stringify(plan));
    plan = JSON.parse(undoStack.pop());
    save(); render();
  }
  function redo() {
    if (!EDIT || !redoStack.length) return;
    undoStack.push(JSON.stringify(plan));
    plan = JSON.parse(redoStack.pop());
    save(); render();
  }
  function updateUndoButtons() {
    $('#undo').disabled = !undoStack.length;
    $('#redo').disabled = !redoStack.length;
  }

  /** Structural change: snapshot, apply, save, re-render. */
  function mutate(fn) {
    if (!EDIT) return;
    pushHistory();
    fn();
    save();
    render();
  }

  // ---------- Helpers ----------
  const getCell = (r, c) => plan.rows[r]?.cells[plan.columns[c]?.id];
  function ensureCell(r, c) {
    const row = plan.rows[r], id = plan.columns[c].id;
    return row.cells[id] || (row.cells[id] = { v: '' });
  }
  const num = (v) => { const n = parseFloat(String(v ?? '').replace(/,/g, '')); return isFinite(n) ? n : 0; };
  const round1 = (n) => String(Math.round(n * 10) / 10);
  const editableCols = () => plan.columns.map((c, i) => (c.type === 'total' ? -1 : i)).filter((i) => i >= 0);

  /** Running totals for each 'total' column: { [colId]: number[] } */
  function computeTotals() {
    const out = {};
    plan.columns.forEach((col) => {
      if (col.type !== 'total') return;
      const src = plan.columns.find((c) => c.id === col.source);
      if (!src) { out[col.id] = null; return; }
      let sum = 0;
      out[col.id] = plan.rows.map((row) => (sum += num(row.cells[src.id]?.v)));
    });
    return out;
  }

  /** Text for a running-total cell: blank on rows where the source is empty. */
  function totalText(totals, col, r) {
    const t = totals[col.id];
    if (!t) return '—';
    const srcVal = plan.rows[r]?.cells[col.source]?.v;
    return String(srcVal ?? '').trim() ? (Math.round(t[r] * 10) / 10).toFixed(1) : '';
  }

  function milesColumn() {
    const nums = plan.columns.filter((c) => c.type === 'number');
    return nums.find((c) => /mile/i.test(c.name)) || nums[0];
  }

  function selRange() {
    if (!sel) return null;
    return {
      r0: Math.min(sel.anchor.r, sel.focus.r), r1: Math.max(sel.anchor.r, sel.focus.r),
      c0: Math.min(sel.anchor.c, sel.focus.c), c1: Math.max(sel.anchor.c, sel.focus.c)
    };
  }
  function forEachSelected(fn) {
    const g = selRange();
    if (!g) return;
    for (let r = g.r0; r <= g.r1; r++) for (let c = g.c0; c <= g.c1; c++) {
      if (plan.rows[r] && plan.columns[c]) fn(r, c);
    }
  }

  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => t.classList.remove('show'), 2200);
  }

  // ---------- Rendering ----------
  function render() {
    editing = null;
    closeMenu();
    $('#planTitle').value = plan.title;
    $('#startDate').value = plan.startDate;
    $('#viewTrail').classList.toggle('on', view === 'trail');
    $('#viewGrid').classList.toggle('on', view === 'grid');
    $('#viewMonth').classList.toggle('on', view === 'month');
    $('#fmtGroup').style.opacity = view === 'grid' ? '' : '0.4';
    if (sel && (!plan.rows[sel.anchor.r] || !plan.columns[sel.anchor.c])) sel = null;
    $('#planTitle').readOnly = !EDIT;
    $('#startDate').disabled = !EDIT;
    const area = $('#viewArea');
    area.innerHTML = '';
    area.classList.toggle('trail-mode', view === 'trail' && (EDIT || plan.rows.length > 0));
    document.documentElement.classList.toggle('itin-trail', view === 'trail');
    if (!EDIT && !plan.rows.length) {
      area.innerHTML = `<div class="empty-state"><h2>No itinerary published yet</h2>
        <p class="muted">${window.AZT?.auth?.owner || 'The owner'} hasn’t published an itinerary yet. Check back soon.</p></div>`;
    } else {
      area.append(view === 'trail' ? renderTrail() : view === 'grid' ? renderGrid() : renderMonths());
    }
    renderSummary();
    updateUndoButtons();
    paintSelection();
    window.AZT?.itinerary?.onRender.forEach((fn) => fn());   // e.g. volunteer buttons (js/itinerary-volunteers.js)
  }

  function renderSummary() {
    const n = plan.rows.length;
    const mc = milesColumn();
    let html = `<span><b>${n}</b> day${n === 1 ? '' : 's'}</span>`;
    if (n) html += `<span><b>${fmtDate(plan.startDate)}</b> → <b>${fmtDate(rowDate(n - 1))}</b></span>`;
    if (mc) {
      const vals = plan.rows.map((r) => r.cells[mc.id]?.v).filter((v) => v !== undefined && String(v).trim() !== '');
      const total = vals.reduce((s, v) => s + num(v), 0);
      const zeros = vals.filter((v) => num(v) === 0).length;
      html += `<span><b>${round1(total)}</b> ${mc.name.toLowerCase()} planned</span>`;
      html += `<span><b>${zeros}</b> zero day${zeros === 1 ? '' : 's'}</span>`;
      const hiking = vals.length - zeros;
      if (hiking) html += `<span><b>${round1(total / hiking)}</b> avg per hiking day</span>`;
    }
    $('#summary').innerHTML = html;
  }

  function styleCell(td, cell) {
    const f = cell?.f || {};
    const inner = td.querySelector('.cell-edit') || td;
    inner.style.fontWeight = f.b ? '700' : '';
    inner.style.fontStyle = f.i ? 'italic' : '';
    inner.style.color = f.fg || '';
    td.style.backgroundColor = f.bg || '';
  }

  function renderGrid() {
    const totals = computeTotals();
    const table = document.createElement('table');
    table.className = 'grid';
    table.style.tableLayout = 'fixed';
    table.style.width = gridWidth() + 'px';

    const cg = document.createElement('colgroup');
    cg.innerHTML = `<col style="width:${FIXED_W.day}px"><col style="width:${FIXED_W.date}px">` +
      plan.columns.map((c) => `<col style="width:${c.width}px">`).join('');
    table.append(cg);

    // Header
    const thead = table.createTHead();
    const hr = thead.insertRow();
    hr.innerHTML = '<th class="fixed"><div class="col-head">Day</div></th><th class="fixed"><div class="col-head">Date</div></th>';
    plan.columns.forEach((col, c) => {
      const th = document.createElement('th');
      th.dataset.c = c;
      th.innerHTML = `<div class="col-head">
          <input class="col-name" value="" spellcheck="false" aria-label="Column name" ${EDIT ? '' : 'readonly tabindex="-1"'}>
          <button class="menu-btn col-menu edit-only" title="Column options">▾</button>
          <div class="col-resize edit-only" title="Drag to resize"></div>
        </div>`;
      th.querySelector('.col-name').value = col.name;
      if (col.type === 'total') th.title = 'Running total (calculated)';
      hr.append(th);
    });

    // Body
    const tbody = table.createTBody();
    plan.rows.forEach((row, r) => {
      const tr = tbody.insertRow();
      tr.dataset.r = r;
      const iso = rowDate(r);
      const dow = parseISO(iso).getUTCDay();
      if (dow === 0 || dow === 6) tr.classList.add('weekend-row');
      tr.innerHTML = `
        <th class="fixed row-head"><div class="rh">
          <span class="drag-handle edit-only" title="Drag to reorder">⋮⋮</span>
          <span class="day-num">${r + 1}</span>
          <button class="menu-btn row-menu edit-only" title="Day options">⋯</button>
        </div></th>
        <td class="fixed date-cell">${fmtDate(iso).replace(/, \d{4}$/, '')}<span class="dow">${DOW[dow]} · ${iso.slice(0, 4)}</span></td>`;
      plan.columns.forEach((col, c) => {
        const td = document.createElement('td');
        td.className = 'cell';
        td.dataset.r = r;
        td.dataset.c = c;
        const div = document.createElement('div');
        div.className = 'cell-edit';
        if (col.type === 'total') {
          td.classList.add('num', 'total');
          div.textContent = totalText(totals, col, r);
        } else {
          if (col.type === 'number') td.classList.add('num');
          if (EDIT) div.contentEditable = 'plaintext-only';
          div.spellcheck = col.type === 'text';
          div.textContent = row.cells[col.id]?.v ?? '';
        }
        td.append(div);
        styleCell(td, row.cells[col.id]);
        tr.append(td);
      });
    });

    // Footer totals
    const tfoot = table.createTFoot();
    const fr = tfoot.insertRow();
    fr.innerHTML = '<td colspan="2">Totals</td>' + plan.columns.map((col, c) =>
      `<td class="${col.type !== 'text' ? 'num' : ''}" data-foot="${c}" style="text-align:${col.type !== 'text' ? 'right' : 'left'}"></td>`).join('');
    fillFooter(fr);

    const wrap = document.createElement('div');
    wrap.append(table);
    const bar = document.createElement('div');
    bar.className = 'add-row-bar edit-only';
    bar.innerHTML = '<button class="btn" data-act="add-row">+ Add day</button><button class="btn" data-act="add-5">+ Add 5 days</button>';
    wrap.append(bar);
    return wrap;
  }

  function gridWidth() {
    return FIXED_W.day + FIXED_W.date + plan.columns.reduce((s, c) => s + c.width, 0);
  }

  function fillFooter(fr) {
    plan.columns.forEach((col, c) => {
      const td = fr.querySelector(`[data-foot="${c}"]`);
      if (!td) return;
      if (col.type === 'number') {
        td.textContent = round1(plan.rows.reduce((s, row) => s + num(row.cells[col.id]?.v), 0));
      } else if (col.type === 'text') {
        const filled = plan.rows.filter((row) => String(row.cells[col.id]?.v ?? '').trim()).length;
        td.textContent = filled ? `${filled} filled` : '';
        td.style.color = 'var(--muted)';
        td.style.fontWeight = '400';
      } else td.textContent = '';
    });
  }

  /** Update calculated bits in place after typing, without stealing focus. */
  function refreshComputed() {
    renderSummary();
    if (view !== 'grid') return;
    const totals = computeTotals();
    document.querySelectorAll('td.cell.total').forEach((td) => {
      const col = plan.columns[td.dataset.c];
      td.querySelector('.cell-edit').textContent = totalText(totals, col, Number(td.dataset.r));
    });
    const fr = document.querySelector('.grid tfoot tr');
    if (fr) fillFooter(fr);
  }

  function paintSelection() {
    document.querySelectorAll('td.cell.selected, td.cell.anchor').forEach((td) => td.classList.remove('selected', 'anchor'));
    if (!sel || view !== 'grid') return;
    forEachSelected((r, c) => tdAt(r, c)?.classList.add('selected'));
    tdAt(sel.anchor.r, sel.anchor.c)?.classList.add('anchor');
  }
  const tdAt = (r, c) => document.querySelector(`td.cell[data-r="${r}"][data-c="${c}"]`);

  function focusCell(r, c) {
    const td = tdAt(r, c);
    if (!td) return;
    sel = { anchor: { r, c }, focus: { r, c } };
    paintSelection();
    const div = td.querySelector('.cell-edit');
    if (div.isContentEditable) {
      div.focus();
      const range = document.createRange();
      range.selectNodeContents(div);
      range.collapse(false);
      const s = window.getSelection();
      s.removeAllRanges();
      s.addRange(range);
    }
    td.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  // ---------- Trail view: one stop per day down a scrolling trail ----------
  /*
   * Read-only. It opens with the whole trip at a glance: title, dates, totals and the
   * elevation profile of the route. Below that, each day is a tile; tiles step across three
   * lanes so the trail drawn between them snakes down the page, and the gap above a tile
   * is as long as that day's walk. A bar stays at the top with the current day and a small
   * profile filled in as far as that day. The wheel moves a tile at a time, or spins (see
   * "wheel scrolling" below). The sky behind (contours from js/topo.js) slides from night
   * to sunset as the page scrolls. Editing is done in the Table view.
   *
   * Which column means what is worked out from the column names, so renamed or added
   * columns still show (anything unrecognised is listed at the bottom of the tile).
   */
  const escH = (s) => String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const DOW_FULL = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

  function trailRoles() {
    const by = (re) => plan.columns.find((c) => c.type !== 'total' && re.test(c.name));
    const miles = milesColumn();
    const roles = {
      place: by(/end|camp|finish|destination/i), start: by(/^\s*(start|from)/i), passage: by(/passage|section/i),
      miles, resupply: by(/resupply/i), water: by(/water/i), notes: by(/note/i)
    };
    const used = new Set(Object.values(roles).filter(Boolean).map((c) => c.id));
    roles.other = plan.columns.filter((c) => c.type !== 'total' && !used.has(c.id));
    return roles;
  }

  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  /** Text without emoji: the trail view uses type, not pictures. */
  const noEmoji = (t) => String(t).replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, '').replace(/\s{2,}/g, ' ').trim();
  const fmtInt = (n) => Math.round(n).toLocaleString('en-US');

  function renderTrail() {
    const roles = trailRoles();
    const n = plan.rows.length;
    const text = (row, col) => (col ? String(row.cells[col.id]?.v ?? '').trim() : '');
    /** A cell's text as HTML, keeping its bold / italic from the table. */
    const html = (row, col) => {
      const t = text(row, col);
      if (!t) return '';
      const f = row.cells[col.id]?.f || {};
      const css = [f.b ? 'font-weight:650' : '', f.i ? 'font-style:italic' : ''].filter(Boolean).join(';');
      return `<span${css ? ` style="${css}"` : ''}>${escH(t)}</span>`;
    };
    // miles walked by the end of each day
    let sum = 0;
    const dayMiles = plan.rows.map((row) => (roles.miles ? num(text(row, roles.miles)) : 0));
    const cum = dayMiles.map((m) => (sum += m));
    const grand = sum;
    // The gap above a tile is as long as that day's walk; days without miles get the average gap.
    const withMiles = dayMiles.filter((m) => m > 0);
    const avgMiles = withMiles.length ? withMiles.reduce((a, b) => a + b, 0) / withMiles.length : 0;
    const LANES = [0, 1, 2, 1];   // tiles step left, middle, right, middle: the trail snakes between them
    const isZero = (row, r) => (text(row, roles.miles) !== '' && dayMiles[r] === 0) || /zero day/i.test(text(row, roles.place));
    const zeros = plan.rows.filter(isZero).length;

    const root = document.createElement('div');
    root.className = 'trail-view';
    const topo = document.createElement('div');
    topo.className = 'topo';
    const sky = document.createElement('div');   // taller than the window: night sky at the top, sunset at the bottom
    sky.className = 'topo-sky';
    if (window.AZT?.topoSvg) sky.append(AZT.topoSvg({ cols: 84, rows: 190 }));
    topo.append(sky);
    root.append(topo);

    // ----- opening: the whole trip at a glance -----
    const from = n ? noEmoji(text(plan.rows[0], roles.start)) : '';
    const to = n ? noEmoji(text(plan.rows[n - 1], roles.place)).replace(/^zero day\s*[·:,-]?\s*/i, '') : '';
    const d0 = parseISO(plan.startDate), d1 = parseISO(n ? rowDate(n - 1) : plan.startDate);
    const range = n > 1
      ? `${MONTHS[d0.getUTCMonth()]} ${d0.getUTCDate()}${d0.getUTCFullYear() !== d1.getUTCFullYear() ? `, ${d0.getUTCFullYear()}` : ''} – ${MONTHS[d1.getUTCMonth()]} ${d1.getUTCDate()}, ${d1.getUTCFullYear()}`
      : `${MONTHS[d0.getUTCMonth()]} ${d0.getUTCDate()}, ${d0.getUTCFullYear()}`;
    const stat = (cls, label, value, unit) => `<div class="t-stat ${cls}"><dt>${label}</dt><dd>${value}${unit ? `<small>${unit}</small>` : ''}</dd></div>`;
    const hero = document.createElement('header');
    hero.className = 't-hero';
    hero.innerHTML = `
      <p class="t-eyebrow">${from && to ? `${escH(from)} <span>to</span> ${escH(to)}` : 'Day by day'}</p>
      <h1 class="t-title">${escH(plan.title || 'Itinerary')}</h1>
      <p class="t-dates">${range}</p>
      <dl class="t-stats">
        ${grand > 0 ? stat('', 'Distance', escH(String(round1(grand))), 'mi') : ''}
        ${stat('', 'Days', n, zeros ? `${n - zeros} hiking · ${zeros} zero` : '')}
        ${withMiles.length ? stat('', 'Daily average', escH(String(round1(avgMiles))), 'mi') : ''}
        ${stat('t-climb', 'Total climb', '', 'ft')}
        ${stat('t-high', 'High point', '', 'ft')}
      </dl>
      <p class="t-visits" data-visit-count hidden></p>
      <div class="t-asks" hidden></div>
      <figure class="t-profile" hidden></figure>`;
    root.append(hero);
    AZT.visits?.show();   // the visitor counter (js/visits.js) fills in its line

    // ----- the bar that stays at the top: where you are on the trail -----
    const today = (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; })();
    const todayRow = n ? dayDiff(plan.startDate, today) : -1;
    const bar = document.createElement('div');
    bar.className = 'trail-progress';
    bar.innerHTML = `
      <div class="tp-row">
        <span class="tp-day"><b></b><i></i></span>
        <span class="tp-place"></span>
        <span class="tp-stat tp-miles"><b></b><small>mi</small></span>
        <span class="tp-stat tp-elev" hidden><b></b><small>ft</small></span>
        ${todayRow >= 0 && todayRow < n ? '<button class="tp-today" type="button">Today</button>' : ''}
      </div>
      <div class="tp-mini" hidden title="Elevation along the whole route. Click to jump to that day."></div>
      <div class="tp-track" role="progressbar" aria-label="How far along the plan" aria-valuemin="0" aria-valuemax="100"><div class="tp-fill"></div></div>`;
    root.append(bar);

    // ----- the trail: one tile per day -----
    const list = document.createElement('ol');
    list.className = 'trail';
    list._grand = grand;
    list._days = plan.rows.map((row, r) => ({ walked: cum[r], zero: isZero(row, r) }));
    const section = (cls, label, body) => `<section class="sc-sec ${cls}"><h4>${label}</h4>${body}</section>`;
    list.innerHTML = `<li class="trail-start" style="--lane:1"><span><b>Start</b>${from ? escH(from) : ''}<i>${escH(fmtDate(plan.startDate))}</i></span></li>` +
    plan.rows.map((row, r) => {
      const d = parseISO(rowDate(r));
      const place = text(row, roles.place), mi = text(row, roles.miles);
      const zero = list._days[r].zero;
      const start = text(row, roles.start), passage = text(row, roles.passage);
      // a bare mile marker ("Mile 90.8") is not a name: call the day by the passage it ends in
      const rawPlace = place.replace(/^zero day\s*[·:,-]?\s*/i, '');
      const bareMile = /^mile\s*[\d.,]+$/i.test(rawPlace);
      const endPassage = passage.split(/→|->/).pop().replace(/^\s*\d+\s*[–-]\s*/, '').trim();
      const placeName = (bareMile && endPassage ? endPassage : rawPlace) || endPassage || '';
      const lines = (col) => text(row, col).split('\n').map((l) => noEmoji(l)).filter(Boolean);
      const resupply = roles.resupply ? lines(roles.resupply) : [];
      const water = text(row, roles.water), notes = text(row, roles.notes);
      const other = roles.other.map((c) => ({ c, h: html(row, c) })).filter((x) => x.h);
      const empty = !place && !mi && !passage && !start && !resupply.length && !water && !notes && !other.length;
      const f = grand > 0 ? cum[r] / grand : (r + 1) / n;
      const gapMiles = zero ? 0 : (dayMiles[r] > 0 ? dayMiles[r] : avgMiles);
      const dateLabel = `${DOW[d.getUTCDay()]}, ${MON[d.getUTCMonth()]} ${d.getUTCDate()}`;
      return `<li class="stop${zero ? ' zero' : ''}${empty ? ' empty' : ''}${r === todayRow ? ' today' : ''}${r === n - 1 ? ' finish' : ''}" style="--lane:${LANES[(r + 2) % 4]};--mi:${Math.round(gapMiles * 10) / 10}"
          data-r="${r}" data-f="${f}" data-pct="${Math.round(f * 100)}" data-mi="${grand > 0 ? round1(cum[r]) : ''}" data-leg="${dayMiles[r] > 0 ? round1(dayMiles[r]) : ''}" data-place="${escH(noEmoji(placeName))}" data-date="${escH(dateLabel)}">
        <span class="stop-dot">${r + 1}</span>
        <article class="stop-card">
          <header class="sc-top">
            <span class="sc-day">Day ${r + 1}${r === todayRow ? '<em>Today</em>' : ''}${r === n - 1 ? '<em>Finish</em>' : ''}${zero ? '<em>Zero</em>' : ''}</span>
            <span class="sc-date">${dateLabel}</span>
          </header>
          ${empty ? '<p class="sc-none">Nothing planned for this day yet.</p>' : `
          <h3 class="sc-title">${zero ? (placeName ? `Rest day at ${escH(noEmoji(placeName))}` : 'Rest day') : (!bareMile && roles.place ? html(row, roles.place) : '') || escH(placeName) || `Day ${r + 1}`}</h3>
          ${passage ? `<p class="sc-sub">${html(row, roles.passage)}</p>` : ''}
          <div class="sc-spark" hidden></div>
          <dl class="sc-metrics">
            ${mi !== '' && !zero ? `<div><dt>Distance</dt><dd>${escH(mi)}<small>mi</small></dd></div>` : ''}
            <div class="m-elev" hidden><dt>${zero ? 'Elevation' : 'Ends at'}</dt><dd></dd></div>
            <div class="m-climb" hidden><dt>Up / down</dt><dd></dd></div>
          </dl>
          ${grand > 0 ? `<p class="sc-run">${start && !zero ? `From ${html(row, roles.start)} · ` : ''}Mile ${round1(cum[r])} of ${round1(grand)}${grand - cum[r] > 0.05 ? ` · ${round1(grand - cum[r])} to go` : ''}</p>` : ''}
          ${resupply.length ? section('resupply', 'Resupply', resupply.map((l) => { const [name, ...rest] = l.split(' · '); return `<p><b>${escH(name)}</b>${rest.length ? `<span>${escH(rest.join(' · '))}</span>` : ''}</p>`; }).join('')) : ''}
          ${water ? section('water', 'Water', `<p>${escH(noEmoji(water))}</p>`) : ''}
          ${notes ? section('notes', 'Notes', `<p>${html(row, roles.notes)}</p>`) : ''}
          ${other.length ? `<dl class="sc-other">${other.map((x) => `<div><dt>${escH(x.c.name)}</dt><dd>${x.h}</dd></div>`).join('')}</dl>` : ''}`}
          <div class="stop-vol"></div>
          ${EDIT ? `<button class="sc-edit" type="button" data-edit="${r}">Edit this day in the table</button>` : ''}
        </article>
      </li>`;
    }).join('');
    // the trail itself: a curve drawn from tile to tile (trailDraw)
    const NS = 'http://www.w3.org/2000/svg';
    const path = document.createElementNS(NS, 'svg');
    path.setAttribute('class', 'trail-path');
    path.setAttribute('aria-hidden', 'true');
    list.prepend(path);
    root.append(list);

    // ----- the close -----
    if (n) {
      const end = document.createElement('footer');
      end.className = 't-end';
      end.innerHTML = `
        <p class="t-eyebrow">The finish</p>
        <p class="t-end-line">${to ? `${escH(to)}, ` : ''}${MONTHS[d1.getUTCMonth()]} ${d1.getUTCDate()}.</p>
        <p class="t-end-sub">${grand > 0 ? `${escH(String(round1(grand)))} miles in ${n} days.` : `${n} days.`}</p>
        <p class="t-end-links"><button type="button" class="t-link" data-top>Back to the start</button><a class="t-link" href="map.html">See the route on the map</a></p>`;
      end.querySelector('[data-top]').addEventListener('click', () => { const a = $('#viewArea'); a.classList.add('wheel-driven'); a.scrollTo({ top: 0, behavior: 'smooth' }); });
      root.append(end);
    }

    list.addEventListener('click', (e) => {
      const b = e.target.closest('[data-edit]');
      if (!b) return;
      const r = Number(b.dataset.edit);
      setView('grid');
      focusCell(r, editableCols()[0] ?? 0);
    });
    bar.querySelector('.tp-today')?.addEventListener('click', () => trailGoto(todayRow));
    // tiles fade in as they come into view
    if ('IntersectionObserver' in window) {
      const io = new IntersectionObserver((es) => es.forEach((x) => { if (x.isIntersecting) { x.target.classList.add('in'); io.unobserve(x.target); } }),
        { root: $('#viewArea'), rootMargin: '0px 0px -6% 0px' });
      list.querySelectorAll('.stop').forEach((s) => io.observe(s));
    } else list.querySelectorAll('.stop').forEach((s) => s.classList.add('in'));
    // draw the trail once the tiles are laid out, and again whenever their sizes change
    if ('ResizeObserver' in window) new ResizeObserver(() => { trailDraw(); trailSync(); }).observe(list);
    requestAnimationFrame(() => { trailDraw(); trailSync(); });
    return root;
  }

  /** Scroll so that day r's tile sits just under the bar. */
  function trailGoto(r) {
    const area = $('#viewArea');
    const s = area.querySelector(`.stop[data-r="${r}"]`), bar = area.querySelector('.trail-progress');
    if (!s) return;
    area.classList.add('wheel-driven');   // the browser's own snapping would fight this
    area.scrollTo({ top: Math.max(0, s.getBoundingClientRect().top - area.getBoundingClientRect().top + area.scrollTop - (bar?.offsetHeight || 0) - 28), behavior: 'smooth' });
  }

  /** Draw the trail: an S-curve from the bottom of each tile to the top of the next, with that leg's miles on it. */
  function trailDraw() {
    const list = $('#viewArea .trail');
    const svg = list?.querySelector('.trail-path');
    if (!svg) return;
    const W = list.clientWidth, H = list.scrollHeight;
    svg.setAttribute('width', W); svg.setAttribute('height', H); svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    list.querySelectorAll('.leg-mi').forEach((x) => x.remove());
    const nodes = [list.querySelector('.trail-start'), ...list.querySelectorAll('.stop')];
    const parts = [];
    for (let i = 1; i < nodes.length; i++) {
      const a = nodes[i - 1], b = nodes[i];
      const x1 = Math.round(a.offsetLeft + a.offsetWidth / 2), y1 = a.offsetTop + a.offsetHeight;
      const x2 = Math.round(b.offsetLeft + b.offsetWidth / 2), y2 = b.offsetTop;
      const k = Math.max(12, (y2 - y1) * 0.5);
      parts.push(`<path class="leg" data-i="${i - 1}" d="M${x1} ${y1}C${x1} ${y1 + k} ${x2} ${y2 - k} ${x2} ${y2}"/>`);
      // the leg's miles, halfway along it (only where there is room)
      if (b.dataset.leg && y2 - y1 >= 54) {
        const tag = document.createElement('span');
        tag.className = 'leg-mi';
        tag.dataset.i = i - 1;
        tag.textContent = `${b.dataset.leg} mi`;
        tag.style.left = `${Math.round((x1 + x2) / 2)}px`;
        tag.style.top = `${Math.round((y1 + y2) / 2)}px`;
        list.append(tag);
      }
    }
    svg.innerHTML = parts.join('');
    trailElev(list);
  }

  // ---------- Trail view: elevation ----------
  /*
   * The trail data carries an elevation (feet) for every point. The plan's running miles
   * place each day on the trail, which gives: the profile of the whole route (in the
   * opening and, small, in the bar at the top), each day's own profile on its tile, where
   * the day ends, and how much it climbs and drops. Needs js/route.js and the trail data
   * (loaded after this file), so it is applied from trailDraw once they are there; until
   * then, and for a plan without miles, the view simply shows no elevations.
   */
  let trailRoute = null;   // { key, route }: built once per route variant
  function trailElev(list) {
    const root = list.closest('.trail-view');
    const stops = [...list.querySelectorAll('.stop')];
    const grand = list._grand;
    if (!root || list._elev || !stops.length || !(grand > 0) || !window.AZT?.buildRoute || !window.AZT_TRAIL) return;
    const set = window.AZT.store?.data?.settings || {};
    const key = set.route || 'main';
    if (!trailRoute || trailRoute.key !== key) trailRoute = { key, route: AZT.buildRoute(window.AZT_TRAIL, key) };
    const route = trailRoute.route, sobo = set.direction === 'sobo';
    const mileOf = (walked) => Math.max(0, Math.min(route.total, sobo ? route.total - walked : walked));
    const ftAt = (walked) => route.pointAt(mileOf(walked))[2];
    if (!Number.isFinite(ftAt(0))) return;
    list._elev = true;

    // the profile: one sample every half mile of the plan
    const N = Math.max(2, Math.round(grand / 0.5));
    const samples = Array.from({ length: N + 1 }, (_, i) => ftAt((grand * i) / N));
    let iLo = 0, iHi = 0;
    samples.forEach((ft, i) => { if (ft < samples[iLo]) iLo = i; if (ft > samples[iHi]) iHi = i; });
    const yLo = Math.floor((samples[iLo] - 300) / 500) * 500, yHi = Math.ceil((samples[iHi] + 300) / 500) * 500;
    const n1 = (v) => Math.round(v * 10) / 10;
    /** Line and filled-area paths for samples i0..i1 in a w x h box, between elevations lo and hi. */
    const paths = (i0, i1, w, h, lo = yLo, hi = yHi) => {
      let line = '';
      for (let i = i0; i <= i1; i++) line += `${i === i0 ? 'M' : 'L'}${n1(((i - i0) / Math.max(1, i1 - i0)) * w)} ${n1(h - ((samples[i] - lo) / (hi - lo)) * h)}`;
      return { line, area: `${line}L${w} ${h}L0 ${h}Z` };
    };
    const yPct = (ft) => 100 - ((ft - yLo) / (yHi - yLo)) * 100;
    const days = list._days;
    const dayAt = (walked) => { const i = days.findIndex((d) => d.walked >= walked - 0.05); return i < 0 ? days.length - 1 : i; };

    // each tile: its own stretch of the profile, where it ends, and the climbing
    let prev = 0, gainAll = 0;
    stops.forEach((s, r) => {
      const walked = days[r].walked, ft = ftAt(walked);
      const climb = walked > prev ? route.elevation(mileOf(prev), mileOf(walked)) : null;
      const up = climb ? (sobo ? climb.gain : climb.gain) : 0;
      gainAll += up;
      s.dataset.elev = Math.round(ft);
      const el = s.querySelector('.m-elev');
      if (el) { el.hidden = false; el.querySelector('dd').innerHTML = `${fmtInt(ft)}<small>ft</small>`; }
      const cl = s.querySelector('.m-climb');
      if (cl && climb) { cl.hidden = false; cl.querySelector('dd').innerHTML = `<span class="up">+${fmtInt(climb.gain)}</span><span class="down">−${fmtInt(climb.loss)}</span><small>ft</small>`; }
      const sp = s.querySelector('.sc-spark');
      if (sp && walked > prev) {
        // each day is drawn to its own height range (at least 1,500 ft, so a flat day still looks flat)
        const i0 = Math.round((prev / grand) * N), i1 = Math.round((walked / grand) * N);
        const part = samples.slice(i0, i1 + 1), dLo = Math.min(...part), dHi = Math.max(...part);
        const pad = Math.max(0, 1500 - (dHi - dLo)) / 2 + (dHi - dLo) * 0.12;
        const p = paths(i0, i1, 100, 36, dLo - pad, dHi + pad);
        sp.hidden = false;
        sp.innerHTML = `<svg viewBox="0 0 100 36" preserveAspectRatio="none" aria-hidden="true"><path class="sp-area" d="${p.area}"/><path class="sp-line" d="${p.line}"/></svg>`;
      }
      prev = walked;
    });

    // the opening: totals and the profile of the whole route
    const put = (sel, v) => { const el = root.querySelector(sel); if (el) { el.classList.add('on'); el.querySelector('dd').firstChild ? el.querySelector('dd').insertAdjacentText('afterbegin', v) : (el.querySelector('dd').textContent = v); } };
    put('.t-climb', fmtInt(gainAll));
    put('.t-high', fmtInt(samples[iHi]));
    const whole = paths(0, N, 1000, 200);
    const grid = [];
    for (let ft = Math.ceil((yLo + 1) / 2000) * 2000; ft < yHi; ft += 2000) grid.push(ft);
    const ticks = [];
    for (let m = 0; m <= grand; m += 100) ticks.push(m);
    const resupplyAt = stops.filter((s) => s.querySelector('.sc-sec.resupply')).map((s) => ({ f: Number(s.dataset.f), ft: Number(s.dataset.elev) }));
    const fig = root.querySelector('.t-profile');
    fig.hidden = false;
    fig.innerHTML = `
      <div class="tpf-plot">
        <svg viewBox="0 0 1000 200" preserveAspectRatio="none" aria-hidden="true">
          <defs><linearGradient id="tpfFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ff8a4a" stop-opacity=".5"/><stop offset="1" stop-color="#ff8a4a" stop-opacity="0"/></linearGradient></defs>
          ${grid.map((ft) => `<line class="tpf-grid" x1="0" x2="1000" y1="${n1(yPct(ft) * 2)}" y2="${n1(yPct(ft) * 2)}"/>`).join('')}
          <path class="tpf-area" d="${whole.area}"/><path class="tpf-line" d="${whole.line}"/>
        </svg>
        ${grid.map((ft) => `<span class="tpf-y" style="top:${n1(yPct(ft))}%">${fmtInt(ft)}</span>`).join('')}
        ${resupplyAt.map((x) => `<i class="tpf-rs" style="left:${n1(x.f * 100)}%;top:${n1(yPct(x.ft))}%"></i>`).join('')}
        <span class="tpf-pin${iHi / N > 0.8 ? ' flip' : ''}" style="left:${n1((iHi / N) * 100)}%;top:${n1(yPct(samples[iHi]))}%"><i></i><b>${fmtInt(samples[iHi])} ft</b> highest</span>
        <span class="tpf-pin low${iLo / N > 0.8 ? ' flip' : ''}" style="left:${n1((iLo / N) * 100)}%;top:${n1(yPct(samples[iLo]))}%"><i></i><b>${fmtInt(samples[iLo])} ft</b> lowest</span>
        <i class="tpf-here"></i>
        <i class="tpf-cursor" hidden></i>
        <div class="tpf-tip" hidden></div>
      </div>
      <div class="tpf-x">${ticks.map((m) => `<span style="left:${n1((m / grand) * 100)}%">${m === 0 ? 'Mile 0' : m}</span>`).join('')}</div>
      <figcaption>Elevation along the route, in feet${resupplyAt.length ? '. Diamonds are resupply days' : ''}. Point at the profile to read it; click to go to that day.</figcaption>`;
    // reading the profile: point at it for the day, mile and elevation there; click to go to that day
    const plot = fig.querySelector('.tpf-plot'), cursor = fig.querySelector('.tpf-cursor'), tip = fig.querySelector('.tpf-tip');
    const fracOf = (e, el) => { const b = el.getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - b.left) / b.width)); };
    plot.addEventListener('pointermove', (e) => {
      const f = fracOf(e, plot), r = dayAt(f * grand), s = stops[r];
      cursor.hidden = tip.hidden = false;
      cursor.style.left = tip.style.left = `${n1(f * 100)}%`;
      tip.classList.toggle('flip', f > 0.78);
      tip.innerHTML = `<b>Day ${r + 1}</b> ${escH(s.dataset.date)}<br>Mile ${round1(f * grand)} · ${fmtInt(samples[Math.round(f * N)])} ft`;
    });
    plot.addEventListener('pointerleave', () => { cursor.hidden = tip.hidden = true; });
    plot.addEventListener('click', (e) => trailGoto(dayAt(fracOf(e, plot) * grand)));

    // the bar at the top: the same profile, small, filled in as far as the current tile
    const mini = root.querySelector('.tp-mini');
    const m = paths(0, N, 1000, 100);
    const miniSvg = `<svg viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true"><path class="mini-area" d="${m.area}"/><path class="mini-line" d="${m.line}"/></svg>`;
    mini.hidden = false;
    mini.innerHTML = `<div class="tp-mini-in">${miniSvg}<div class="tp-mini-done">${miniSvg}</div><i class="tp-mini-cur"></i></div>`;
    const miniIn = mini.firstElementChild;
    mini.addEventListener('click', (e) => trailGoto(dayAt(fracOf(e, miniIn) * grand)));
    root.classList.add('has-elev');
    trailSync();
  }
  // scripts are started by AZT.boot, which may be after the page's load event
  if (document.readyState === 'complete') requestAnimationFrame(() => { trailDraw(); trailSync(); });
  else window.addEventListener('load', () => { trailDraw(); trailSync(); });

  /** Mark the tile at the top as the current one and bring the bar, the profiles, the trail and the sky along. */
  function trailSync() {
    const area = $('#viewArea'), root = area.querySelector('.trail-view');
    if (!root) return;
    const stops = [...root.querySelectorAll('.stop')];
    if (!stops.length) return;
    const bar = root.querySelector('.trail-progress');
    const line = area.getBoundingClientRect().top + bar.offsetHeight + 60;
    let cur = 0;
    stops.forEach((s, i) => { if (s.getBoundingClientRect().top <= line) cur = i; });
    if (area.scrollTop + area.clientHeight >= area.scrollHeight - 2) cur = stops.length - 1;   // the end of the trail
    stops.forEach((s, i) => { s.classList.toggle('current', i === cur); s.classList.toggle('passed', i < cur); });
    root.querySelectorAll('.leg, .leg-mi').forEach((x) => x.classList.toggle('passed', Number(x.dataset.i) <= cur));
    const s = stops[cur], pct = `${Math.round(Number(s.dataset.f) * 1000) / 10}%`;
    bar.querySelector('.tp-day b').textContent = `Day ${cur + 1}`;
    bar.querySelector('.tp-day i').textContent = `of ${stops.length}`;
    bar.querySelector('.tp-place').textContent = [s.dataset.date, s.dataset.place].filter(Boolean).join(' · ');
    bar.querySelector('.tp-miles b').textContent = s.dataset.mi || s.dataset.pct;
    bar.querySelector('.tp-miles small').textContent = s.dataset.mi ? 'mi' : '%';
    const el = bar.querySelector('.tp-elev');
    el.hidden = !s.dataset.elev;
    if (s.dataset.elev) el.querySelector('b').textContent = fmtInt(Number(s.dataset.elev));
    bar.querySelector('.tp-fill').style.width = pct;
    bar.querySelector('.tp-track').setAttribute('aria-valuenow', s.dataset.pct);
    const done = bar.querySelector('.tp-mini-done');
    if (done) {
      done.style.clipPath = `inset(0 ${100 - parseFloat(pct)}% 0 0)`;
      bar.querySelector('.tp-mini-cur').style.left = pct;
      const here = root.querySelector('.tpf-here');
      if (here) here.style.left = pct;
    }
    // The sky is taller than the window and slides up as the page scrolls, from night to sunset.
    // Whole pixels only: a half-pixel offset would blur every line in it.
    const sky = root.querySelector('.topo-sky');
    if (sky) {
      const max = Math.max(1, area.scrollHeight - area.clientHeight);
      sky.style.top = `${-Math.round((area.scrollTop / max) * (sky.offsetHeight - area.clientHeight))}px`;
    }
  }
  {
    let queued = false;
    const onScroll = () => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; trailSync(); }); };
    $('#viewArea').addEventListener('scroll', onScroll, { passive: true });
  }

  // ---------- Trail view: wheel scrolling ----------
  /*
   * The mouse wheel is driven by hand here instead of by the browser:
   *   - turned slowly, each notch moves exactly one tile;
   *   - spun quickly, the page runs freely and coasts, and as it runs out of speed it eases
   *     onto the tile nearest to where it would have stopped.
   * Touch, the scrollbar and the keyboard are left to the browser (with its gentle snap
   * until the wheel is first used). It runs even when the device asks for reduced motion
   * (Windows with animation effects off reports that), because without it one wheel notch
   * is too small to leave a tile and the browser's snap pulls the page back.
   */
  {
    const area = $('#viewArea');
    const WINDOW = 320;      // ms: wheel movement is judged over this long
    const FAST_SUM = 260;    // more wheel than this within WINDOW counts as a spin (about three notches)
    const IMPULSE = 0.011;   // px/ms of speed per unit of wheel
    const V_MAX = 9;         // top speed, px/ms
    const V_EASE = 0.9;      // below this speed a spin eases onto a tile
    const TAU = 650;         // ms: how quickly a spin loses speed
    const STEP_MS = 380;     // one slow notch
    let mode = 'idle', raf = 0, v = 0, dir = 1, last = 0, recent = [], acc = 0, lockUntil = 0, anim = null;

    /** Scroll positions that put each tile just under the progress bar. */
    const tops = () => {
      const bar = area.querySelector('.trail-progress'), a = area.getBoundingClientRect().top;
      const max = area.scrollHeight - area.clientHeight;
      const out = [0];
      area.querySelectorAll('.stop').forEach((s) => {
        const t = Math.min(max, Math.max(0, Math.round(s.getBoundingClientRect().top - a + area.scrollTop - (bar?.offsetHeight || 0) - 28)));
        if (t > out[out.length - 1] + 4) out.push(t);
      });
      return out;
    };
    const nextTop = (from, d) => {
      const t = tops();
      if (d > 0) return t.find((y) => y > from + 3) ?? null;
      for (let i = t.length - 1; i >= 0; i--) if (t[i] < from - 3) return t[i];
      return null;
    };
    const halt = () => { cancelAnimationFrame(raf); raf = 0; mode = 'idle'; v = 0; anim = null; };
    const run = () => { if (!raf) { last = performance.now(); raf = requestAnimationFrame(tick); } };
    const ease = (p) => 1 - Math.pow(1 - p, 3);   // quick away, gentle arrival
    const glide = (to, ms, kind) => { anim = { from: area.scrollTop, to, t0: performance.now(), ms }; mode = kind; run(); };

    /** End a spin on a tile: the one nearest to where the page would have coasted to, never back the way it came. */
    function settle() {
      const y = area.scrollTop, rest = y + v * TAU, d = Math.sign(v) || dir;
      const ahead = tops().filter((t) => (d > 0 ? t > y + 3 : t < y - 3));
      if (!ahead.length) return halt();
      const to = ahead.reduce((best, t) => (Math.abs(t - rest) < Math.abs(best - rest) ? t : best));
      // the ease starts at speed 3 x distance / time, so this time carries the spin's speed straight into it
      glide(to, Math.min(1500, Math.max(260, (3 * Math.abs(to - y)) / Math.max(0.2, Math.abs(v)))), 'settle');
    }

    function tick(now) {
      raf = 0;
      if (!area.classList.contains('trail-mode')) return halt();
      const dt = Math.min(48, now - last);
      last = now;
      if (mode === 'spin') {
        const max = area.scrollHeight - area.clientHeight;
        const y = area.scrollTop + v * dt;
        area.scrollTop = y;
        if (y <= 0 || y >= max) return halt();
        v *= Math.exp(-dt / TAU);
        if (Math.abs(v) < V_EASE) return settle();
      } else if ((mode === 'step' || mode === 'settle') && anim) {
        const p = Math.min(1, (now - anim.t0) / anim.ms);
        area.scrollTop = Math.round(anim.from + (anim.to - anim.from) * ease(p));
        if (p >= 1) {
          area.scrollTop = anim.to;
          return halt();
        }
      } else return halt();
      raf = requestAnimationFrame(tick);
    }

    area.addEventListener('wheel', (e) => {
      if (e.ctrlKey || !area.classList.contains('trail-mode')) return;
      const dy = e.deltaY * (e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? area.clientHeight : 1);
      if (!dy) return;
      e.preventDefault();
      area.classList.add('wheel-driven');   // turns the browser's own snapping off (see style.css)
      const now = performance.now(), d = Math.sign(dy);
      recent = recent.filter((x) => now - x.t < WINDOW && x.d === d);
      recent.push({ t: now, d, a: Math.abs(dy) });
      const sum = recent.reduce((s, x) => s + x.a, 0);

      if (sum >= FAST_SUM) {                       // a spin: run freely
        v = mode === 'spin' && d === dir ? v + dy * IMPULSE : d * sum * IMPULSE;
        v = Math.max(-V_MAX, Math.min(V_MAX, v));
        dir = d; mode = 'spin'; anim = null; acc = 0;
        return run();
      }
      if (mode === 'spin' && d === dir) { v += dy * IMPULSE * 0.5; return; }   // a late notch keeps the spin going a little
      // a slow turn: one tile per notch
      acc = d === dir ? acc + Math.abs(dy) : Math.abs(dy);
      const sameWay = d === dir && mode === 'step' && anim;
      dir = d;
      if (sameWay && now < lockUntil) return;   // the tail of the same notch (touchpads)
      if (acc < 40) return;
      acc = 0;
      const to = nextTop(sameWay ? anim.to : area.scrollTop, d);
      if (to == null) { if (!sameWay) halt(); return; }
      v = 0;
      lockUntil = now + 140;
      glide(to, STEP_MS, 'step');
    }, { passive: false });
    // anything else the visitor does takes over at once
    ['pointerdown', 'touchstart', 'keydown'].forEach((ev) => area.addEventListener(ev, halt, { passive: true }));
  }

  // ---------- Month calendar view ----------
  function renderMonths() {
    const wrap = document.createElement('div');
    wrap.className = 'months';
    const n = plan.rows.length;
    if (!n) { wrap.textContent = 'No days planned yet. Use “+ Day” to add one.'; return wrap; }
    const totals = computeTotals();
    const first = parseISO(plan.startDate);
    const last = parseISO(rowDate(n - 1));
    let y = first.getUTCFullYear(), m = first.getUTCMonth();

    while (y < last.getUTCFullYear() || (y === last.getUTCFullYear() && m <= last.getUTCMonth())) {
      const month = document.createElement('section');
      month.className = 'month';
      month.innerHTML = `<h3>${MONTH_FULL[m]} ${y}</h3>`;
      const grid = document.createElement('div');
      grid.className = 'month-grid';
      grid.innerHTML = DOW.map((d) => `<div class="dow-head">${d}</div>`).join('');
      const lead = new Date(Date.UTC(y, m, 1)).getUTCDay();
      const daysIn = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
      for (let i = 0; i < lead; i++) grid.insertAdjacentHTML('beforeend', '<div class="day empty"></div>');
      for (let d = 1; d <= daysIn; d++) {
        const iso = toISO(new Date(Date.UTC(y, m, d)));
        const idx = dayDiff(plan.startDate, iso);
        const cellEl = document.createElement('div');
        cellEl.innerHTML = `<span class="dnum">${d}</span>`;
        if (idx >= 0 && idx < n) {
          cellEl.className = 'day plan';
          cellEl.dataset.r = idx;
          cellEl.title = 'Open this day in the table';
          cellEl.insertAdjacentHTML('afterbegin', `<span class="dtag">Day ${idx + 1}</span>`);
          let shown = 0;
          plan.columns.forEach((col) => {
            if (shown >= 4) return;
            const cell = plan.rows[idx].cells[col.id];
            let v = col.type === 'total' ? (totals[col.id] ? round1(totals[col.id][idx]) : '') : (cell?.v ?? '');
            if (col.type === 'total' && !String(plan.rows[idx].cells[col.source]?.v ?? '').trim()) v = '';
            if (!String(v).trim()) return;
            shown++;
            const line = document.createElement('div');
            line.className = 'line';
            line.innerHTML = '<span class="k"></span> <span class="v"></span>';
            line.querySelector('.k').textContent = col.name + ':';
            const vEl = line.querySelector('.v');
            vEl.textContent = v;
            const f = cell?.f || {};
            if (f.b) vEl.style.fontWeight = '700';
            if (f.i) vEl.style.fontStyle = 'italic';
            if (f.fg) vEl.style.color = f.fg;
            if (f.bg) { vEl.style.background = f.bg; vEl.style.padding = '0 3px'; vEl.style.borderRadius = '3px'; }
            cellEl.append(line);
          });
        } else {
          cellEl.className = 'day out';
        }
        grid.append(cellEl);
      }
      const trail = (7 - ((lead + daysIn) % 7)) % 7;
      for (let i = 0; i < trail; i++) grid.insertAdjacentHTML('beforeend', '<div class="day empty"></div>');
      month.append(grid);
      wrap.append(month);
      if (++m > 11) { m = 0; y++; }
    }
    return wrap;
  }

  // ---------- Row / column operations ----------
  const newRow = () => ({ id: uid(), cells: {} });

  function insertRows(at, count = 1) {
    mutate(() => plan.rows.splice(at, 0, ...Array.from({ length: count }, newRow)));
  }
  function deleteRow(r) {
    mutate(() => plan.rows.splice(r, 1));
    toast('Day deleted. Later dates moved up (Ctrl+Z to undo)');
  }
  function moveRow(from, to) {
    if (to < 0 || to >= plan.rows.length || from === to) return;
    mutate(() => { const [row] = plan.rows.splice(from, 1); plan.rows.splice(to, 0, row); });
  }
  function duplicateRow(r) {
    mutate(() => {
      const copy = JSON.parse(JSON.stringify(plan.rows[r]));
      copy.id = uid();
      plan.rows.splice(r + 1, 0, copy);
    });
  }

  function insertColumn(at) {
    const name = 'New column';
    mutate(() => plan.columns.splice(at, 0, { id: uid(), name, type: 'text', width: 140 }));
    const input = document.querySelector(`th[data-c="${at}"] .col-name`);
    if (input) { input.focus(); input.select(); }
  }
  function deleteColumn(c) {
    const name = plan.columns[c].name;
    mutate(() => {
      const [col] = plan.columns.splice(c, 1);
      plan.rows.forEach((row) => delete row.cells[col.id]);
    });
    toast(`Deleted column “${name}” (Ctrl+Z to undo)`);
  }
  function moveColumn(c, to) {
    if (to < 0 || to >= plan.columns.length) return;
    mutate(() => { const [col] = plan.columns.splice(c, 1); plan.columns.splice(to, 0, col); });
  }
  function setColumnType(c, type, source) {
    mutate(() => {
      const col = plan.columns[c];
      col.type = type;
      if (type === 'total') col.source = source; else delete col.source;
    });
  }

  function clearCells(cells) {
    if (!EDIT) return;
    pushHistory();
    cells.forEach(([r, c]) => { const cell = getCell(r, c); if (cell) cell.v = ''; });
    save(); render();
  }

  // ---------- Formatting ----------
  function applyFormat(mutator) {
    if (!EDIT) return;
    if (!sel) { toast('Select a cell first'); return; }
    pushHistory();
    forEachSelected((r, c) => {
      const cell = ensureCell(r, c);
      cell.f = cell.f || {};
      mutator(cell.f);
      Object.keys(cell.f).forEach((k) => { if (!cell.f[k]) delete cell.f[k]; });
      if (!Object.keys(cell.f).length) delete cell.f;
      const td = tdAt(r, c);
      if (td) styleCell(td, cell);
    });
    save();
  }
  function toggleFormat(key) {
    const a = sel && getCell(sel.anchor.r, sel.anchor.c);
    const on = !(a?.f?.[key]);
    applyFormat((f) => { f[key] = on; });
  }

  // ---------- Popup menu ----------
  let menuEl = null;
  function openMenu(anchorEl, items) {
    closeMenu();
    const m = document.createElement('div');
    m.className = 'popmenu';
    items.forEach((it) => {
      if (it === '-') { m.append(document.createElement('hr')); return; }
      if (it.label) { const l = document.createElement('div'); l.className = 'label'; l.textContent = it.label; m.append(l); return; }
      const b = document.createElement('button');
      b.textContent = it.text;
      if (it.danger) b.className = 'danger';
      if (it.disabled) b.disabled = true, b.style.opacity = '0.4';
      b.addEventListener('click', () => { closeMenu(); it.action(); });
      m.append(b);
    });
    document.body.append(m);
    const r = anchorEl.getBoundingClientRect();
    const mw = m.offsetWidth, mh = m.offsetHeight;
    m.style.left = Math.min(r.left, innerWidth - mw - 8) + 'px';
    m.style.top = (r.bottom + mh + 8 > innerHeight ? Math.max(8, r.top - mh - 4) : r.bottom + 4) + 'px';
    menuEl = m;
  }
  function closeMenu() { menuEl?.remove(); menuEl = null; }

  function rowMenu(btn, r) {
    openMenu(btn, [
      { label: `Day ${r + 1} · ${fmtDate(rowDate(r))}` },
      { text: 'Insert day above', action: () => insertRows(r) },
      { text: 'Insert day below', action: () => insertRows(r + 1) },
      { text: 'Duplicate day', action: () => duplicateRow(r) },
      '-',
      { text: 'Move up', disabled: r === 0, action: () => moveRow(r, r - 1) },
      { text: 'Move down', disabled: r === plan.rows.length - 1, action: () => moveRow(r, r + 1) },
      '-',
      { text: 'Select row', action: () => { sel = { anchor: { r, c: 0 }, focus: { r, c: plan.columns.length - 1 } }; paintSelection(); } },
      { text: 'Clear contents', action: () => clearCells(plan.columns.map((_, c) => [r, c])) },
      { text: 'Delete day', danger: true, action: () => deleteRow(r) }
    ]);
  }

  function colMenu(btn, c) {
    const col = plan.columns[c];
    const check = (yes) => (yes ? '✓ ' : '\u2003 ');
    const sources = plan.columns.filter((x) => x.type === 'number' && x.id !== col.id);
    openMenu(btn, [
      { label: col.name || 'Column' },
      { text: 'Rename', action: () => { const i = document.querySelector(`th[data-c="${c}"] .col-name`); i.focus(); i.select(); } },
      { text: 'Insert column left', action: () => insertColumn(c) },
      { text: 'Insert column right', action: () => insertColumn(c + 1) },
      { text: 'Move left', disabled: c === 0, action: () => moveColumn(c, c - 1) },
      { text: 'Move right', disabled: c === plan.columns.length - 1, action: () => moveColumn(c, c + 1) },
      '-',
      { label: 'Column type' },
      { text: check(col.type === 'text') + 'Text', action: () => setColumnType(c, 'text') },
      { text: check(col.type === 'number') + 'Number (totals in footer)', action: () => setColumnType(c, 'number') },
      ...sources.map((s) => ({
        text: check(col.type === 'total' && col.source === s.id) + `Running total of “${s.name}”`,
        action: () => setColumnType(c, 'total', s.id)
      })),
      '-',
      { text: 'Select column', action: () => { sel = { anchor: { r: 0, c }, focus: { r: plan.rows.length - 1, c } }; paintSelection(); } },
      { text: 'Clear contents', action: () => clearCells(plan.rows.map((_, r) => [r, c])) },
      { text: 'Delete column', danger: true, action: () => deleteColumn(c) }
    ]);
  }

  // ---------- Grid events (delegated) ----------
  const area = $('#viewArea');
  let dragSelecting = false;
  let dragRowFrom = null;

  area.addEventListener('mousedown', (e) => {
    const handle = e.target.closest('.drag-handle');
    if (handle) { handle.closest('tr').draggable = true; return; }

    const rz = e.target.closest('.col-resize');
    if (rz) { startResize(e, Number(rz.closest('th').dataset.c)); return; }

    const td = e.target.closest('td.cell');
    if (!td) return;
    const r = Number(td.dataset.r), c = Number(td.dataset.c);
    if (e.shiftKey && sel) {
      e.preventDefault();
      sel.focus = { r, c };
    } else {
      sel = { anchor: { r, c }, focus: { r, c } };
      dragSelecting = true;
    }
    paintSelection();
  });

  area.addEventListener('mouseover', (e) => {
    if (!dragSelecting || !sel) return;
    const td = e.target.closest('td.cell');
    if (!td) return;
    const r = Number(td.dataset.r), c = Number(td.dataset.c);
    if (r === sel.focus.r && c === sel.focus.c) return;
    sel.focus = { r, c };
    if (r !== sel.anchor.r || c !== sel.anchor.c) window.getSelection().removeAllRanges();
    paintSelection();
  });
  document.addEventListener('mouseup', () => { dragSelecting = false; });

  area.addEventListener('click', (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'add-row') return addRowsAtEnd(1);
    if (act === 'add-5') return addRowsAtEnd(5);

    const rm = e.target.closest('.row-menu');
    if (rm) return rowMenu(rm, Number(rm.closest('tr').dataset.r));
    const cm = e.target.closest('.col-menu');
    if (cm) return colMenu(cm, Number(cm.closest('th').dataset.c));

    const rh = e.target.closest('.row-head');
    if (rh && !e.target.closest('.drag-handle')) {
      const r = Number(rh.closest('tr').dataset.r);
      sel = { anchor: { r, c: 0 }, focus: { r, c: plan.columns.length - 1 } };
      paintSelection();
      return;
    }

    const day = e.target.closest('.day.plan');
    if (day) {
      const r = Number(day.dataset.r);
      view = 'grid';
      localStorage.setItem(VIEW_KEY, view);
      render();
      focusCell(r, editableCols()[0] ?? 0);
    }
  });

  // Typing in cells / column names
  area.addEventListener('input', (e) => {
    const el = e.target;
    if (editing !== el) { pushHistory(); editing = el; }
    if (el.classList.contains('cell-edit')) {
      const td = el.closest('td');
      const cell = ensureCell(Number(td.dataset.r), Number(td.dataset.c));
      cell.v = el.innerText.replace(/\n$/, '');
    } else if (el.classList.contains('col-name')) {
      plan.columns[Number(el.closest('th').dataset.c)].name = el.value;
    }
    save();
    refreshComputed();
  });
  area.addEventListener('focusout', (e) => { if (e.target === editing) editing = null; });

  area.addEventListener('keydown', (e) => {
    const el = e.target;
    if (el.classList.contains('col-name')) {
      if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); el.blur(); }
      return;
    }
    if (!el.classList.contains('cell-edit')) return;
    const td = el.closest('td');
    const r = Number(td.dataset.r), c = Number(td.dataset.c);
    const mod = e.ctrlKey || e.metaKey;

    if (mod && (e.key === 'b' || e.key === 'B')) { e.preventDefault(); toggleFormat('b'); return; }
    if (mod && (e.key === 'i' || e.key === 'I')) { e.preventDefault(); toggleFormat('i'); return; }
    if (e.key === 'Escape') { el.blur(); return; }
    if (e.key === 'Enter' && !e.shiftKey && !e.altKey) {
      e.preventDefault();
      if (r + 1 < plan.rows.length) focusCell(r + 1, c);
      return;
    }
    if (e.key === 'Tab') {
      e.preventDefault();
      const cols = editableCols();
      let i = cols.indexOf(c) + (e.shiftKey ? -1 : 1), nr = r;
      if (i >= cols.length) { i = 0; nr++; }
      if (i < 0) { i = cols.length - 1; nr--; }
      if (nr >= 0 && nr < plan.rows.length) focusCell(nr, cols[i]);
    }
  });

  // Row drag & drop
  area.addEventListener('dragstart', (e) => {
    if (!EDIT) { e.preventDefault(); return; }
    const tr = e.target.closest?.('tbody tr');
    if (!tr) return;
    dragRowFrom = Number(tr.dataset.r);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', String(dragRowFrom));
    tr.classList.add('dragging');
  });
  area.addEventListener('dragover', (e) => {
    if (dragRowFrom === null) return;
    const tr = e.target.closest('tbody tr');
    if (!tr) return;
    e.preventDefault();
    const rect = tr.getBoundingClientRect();
    const before = e.clientY < rect.top + rect.height / 2;
    document.querySelectorAll('.drag-over-top, .drag-over-bottom').forEach((x) => x.classList.remove('drag-over-top', 'drag-over-bottom'));
    tr.classList.add(before ? 'drag-over-top' : 'drag-over-bottom');
  });
  area.addEventListener('drop', (e) => {
    if (dragRowFrom === null) return;
    const tr = e.target.closest('tbody tr');
    if (!tr) return;
    e.preventDefault();
    const target = Number(tr.dataset.r);
    const before = tr.classList.contains('drag-over-top');
    let to = before ? target : target + 1;
    if (dragRowFrom < to) to--;
    const from = dragRowFrom;
    dragRowFrom = null;
    moveRow(from, to);
  });
  area.addEventListener('dragend', (e) => {
    const tr = e.target.closest?.('tr');
    if (tr) { tr.draggable = false; tr.classList.remove('dragging'); }
    dragRowFrom = null;
    document.querySelectorAll('.drag-over-top, .drag-over-bottom').forEach((x) => x.classList.remove('drag-over-top', 'drag-over-bottom'));
  });

  // Column resize
  function startResize(e, c) {
    e.preventDefault();
    if (!EDIT) return;
    const startX = e.clientX, startW = plan.columns[c].width;
    const snapshot = JSON.stringify(plan);
    const colEl = document.querySelectorAll('.grid col')[c + 2];
    const table = document.querySelector('.grid');
    const onMove = (ev) => {
      plan.columns[c].width = Math.max(50, Math.round(startW + ev.clientX - startX));
      colEl.style.width = plan.columns[c].width + 'px';
      table.style.width = gridWidth() + 'px';
    };
    const onUp = () => {
      removeEventListener('mousemove', onMove);
      removeEventListener('mouseup', onUp);
      if (plan.columns[c].width !== startW) {
        undoStack.push(snapshot); redoStack.length = 0; updateUndoButtons(); save();
      }
    };
    addEventListener('mousemove', onMove);
    addEventListener('mouseup', onUp);
  }

  function addRowsAtEnd(n) {
    insertRows(plan.rows.length, n);
    const last = plan.rows.length - n;
    focusCell(last, editableCols()[0] ?? 0);
  }

  // ---------- Toolbar ----------
  const keepFocus = (id) => $(id).addEventListener('mousedown', (e) => e.preventDefault());
  ['#fmtBold', '#fmtItalic', '#fmtClear', '#fmtFillApply', '#fmtTextApply'].forEach((id) => $(id) && keepFocus(id));

  $('#planTitle').addEventListener('input', (e) => {
    if (editing !== e.target) { pushHistory(); editing = e.target; }
    plan.title = e.target.value;
    save();
  });
  $('#planTitle').addEventListener('blur', () => { editing = null; });

  $('#startDate').addEventListener('change', (e) => {
    if (!e.target.value) { e.target.value = plan.startDate; return; }
    mutate(() => { plan.startDate = e.target.value; });
  });
  $('#shiftBack').addEventListener('click', () => mutate(() => { plan.startDate = addDays(plan.startDate, -1); }));
  $('#shiftFwd').addEventListener('click', () => mutate(() => { plan.startDate = addDays(plan.startDate, 1); }));

  $('#addRow').addEventListener('click', () => { if (view !== 'grid') setView('grid'); addRowsAtEnd(1); });
  $('#addCol').addEventListener('click', () => { if (view !== 'grid') setView('grid'); insertColumn(plan.columns.length); });

  $('#fmtBold').addEventListener('click', () => toggleFormat('b'));
  $('#fmtItalic').addEventListener('click', () => toggleFormat('i'));
  $('#fmtClear').addEventListener('click', () => applyFormat((f) => { Object.keys(f).forEach((k) => delete f[k]); }));
  $('#fmtFillApply').addEventListener('click', () => { const v = $('#fmtFill').value; applyFormat((f) => { f.bg = v; }); });
  $('#fmtTextApply').addEventListener('click', () => { const v = $('#fmtText').value; applyFormat((f) => { f.fg = v; }); });
  $('#fmtFill').addEventListener('change', (e) => { $('#fillSwatch').style.background = e.target.value; applyFormat((f) => { f.bg = e.target.value; }); });
  $('#fmtText').addEventListener('change', (e) => { $('#textSwatch').style.background = e.target.value; applyFormat((f) => { f.fg = e.target.value; }); });

  $('#undo').addEventListener('click', undo);
  $('#redo').addEventListener('click', redo);

  function setView(v) { if (!EDIT) return; view = v; localStorage.setItem(VIEW_KEY, v); render(); }   // visitors only have the Trail view
  $('#viewTrail').addEventListener('click', () => setView('trail'));
  $('#viewGrid').addEventListener('click', () => setView('grid'));
  $('#viewMonth').addEventListener('click', () => setView('month'));

  // Import / export
  function download(name, text, type) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type }));
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  const fileBase = () => (plan.title || 'azt-plan').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').toLowerCase();

  $('#exportJson').addEventListener('click', () => download(fileBase() + '.json', JSON.stringify(plan, null, 2), 'application/json'));
  $('#importJson').addEventListener('click', () => $('#importFile').click());
  $('#importFile').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      const data = normalize(JSON.parse(await file.text()));
      pushHistory();
      plan = data;
      sel = null;
      save(); render();
      toast(`Loaded “${plan.title}” (Ctrl+Z to undo)`);
    } catch (err) {
      toast('Could not read that file: ' + err.message);
    }
  });
  $('#exportCsv').addEventListener('click', () => {
    const totals = computeTotals();
    const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = [['Day', 'Date', ...plan.columns.map((c) => c.name)].map(q).join(',')];
    plan.rows.forEach((row, r) => {
      lines.push([r + 1, rowDate(r), ...plan.columns.map((c) =>
        c.type === 'total' ? (totals[c.id] ? round1(totals[c.id][r]) : '') : row.cells[c.id]?.v)].map(q).join(','));
    });
    download(fileBase() + '.csv', '\ufeff' + lines.join('\r\n'), 'text/csv');
  });

  // Global keys
  document.addEventListener('keydown', (e) => {
    const mod = e.ctrlKey || e.metaKey;
    if (mod && !e.altKey && e.key.toLowerCase() === 'z' && !e.shiftKey) { e.preventDefault(); undo(); return; }
    if (mod && (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z'))) { e.preventDefault(); redo(); return; }
    if (e.key === 'Escape') closeMenu();
    // Delete/Backspace with a multi-cell selection clears all selected cells
    const g = selRange();
    if ((e.key === 'Delete' || e.key === 'Backspace') && g && (g.r0 !== g.r1 || g.c0 !== g.c1)
        && !e.target.matches?.('input, textarea, .col-name')) {
      e.preventDefault();
      const cells = [];
      forEachSelected((r, c) => cells.push([r, c]));
      clearCells(cells);
    }
  });
  document.addEventListener('mousedown', (e) => { if (menuEl && !menuEl.contains(e.target)) closeMenu(); });
  window.addEventListener('beforeunload', () => { if (EDIT) localStorage.setItem(STORE_KEY, JSON.stringify(plan)); });

  // ---------- Days sent from the map page ----------
  /*
   * The map opens index.html#map-import=<days>. The days come in the link, not in
   * shared storage, because Firefox gives each file opened from disk its own storage.
   * Merging: fills Passage / Start / End / Camp / Miles (adding missing columns),
   * copies map notes into empty Notes cells, keeps every other column and all formatting.
   *
   * Resupply column: the map sends the resupply stops reached each day. Those lines
   * start with a stop icon, which is how a cell the map filled in is told apart from
   * one you typed: the map's cells are refreshed, yours are left alone.
   */
  const fromMapResupply = (v) => {
    const t = String(v ?? '').trim();
    return !t || t.split('\n').every((l) => /^(🛒|📦|⚠️)/u.test(l.trim()));
  };
  function importFromMap(payload) {
    if (!payload || !Array.isArray(payload.days) || !payload.days.length) throw new Error('No days in the link');
    pushHistory();
    const findOrAdd = (re, name, type, width) => {
      let c = plan.columns.find((x) => re.test(String(x.name).trim()));
      if (!c) { c = { id: uid(), name, type, width }; plan.columns.push(c); }
      return c;
    };
    const cP = findOrAdd(/^passages?$/i, 'Passage', 'text', 200);
    const cS = findOrAdd(/^start/i, 'Start', 'text', 170);
    const cE = findOrAdd(/^(end|camp)/i, 'End / Camp', 'text', 190);
    const cM = plan.columns.find((x) => x.type === 'number' && /mile/i.test(x.name)) || findOrAdd(/^miles?$/i, 'Miles', 'number', 80);
    cM.type = 'number';
    if (!plan.columns.some((x) => x.type === 'total' && x.source === cM.id)) {
      plan.columns.splice(plan.columns.indexOf(cM) + 1, 0, { id: uid(), name: 'Total Miles', type: 'total', source: cM.id, width: 112 });
    }
    const cN = findOrAdd(/^notes?$/i, 'Notes', 'text', 260);
    const cR = payload.resupply ? findOrAdd(/^resuppl/i, 'Resupply', 'text', 220) : null;
    const generated = [cP, cS, cE, cM];

    if (/^\d{4}-\d{2}-\d{2}$/.test(payload.startDate || '')) plan.startDate = payload.startDate;
    const n = payload.days.length;
    payload.days.forEach((d, i) => {
      const row = plan.rows[i] || (plan.rows[i] = { id: uid(), cells: {} });
      const set = (c, v) => { (row.cells[c.id] || (row.cells[c.id] = { v: '' })).v = String(v ?? ''); };
      set(cP, d.passage); set(cS, d.start); set(cE, d.end); set(cM, d.miles);
      if (d.note && !String(row.cells[cN.id]?.v ?? '').trim()) set(cN, d.note);
      if (cR && fromMapResupply(row.cells[cR.id]?.v) && (d.resupply || row.cells[cR.id])) set(cR, d.resupply);
    });
    // Rows past the end of the plan: drop empty ones; keep ones with your own content (filled-in cells cleared)
    const own = (row, c) => !generated.includes(c) && c.type !== 'total' && !(c === cR && fromMapResupply(row.cells[c.id]?.v));
    const extra = plan.rows.slice(n).filter((row) =>
      plan.columns.some((c) => own(row, c) && String(row.cells[c.id]?.v ?? '').trim()));
    extra.forEach((row) => plan.columns.forEach((c) => { if (!own(row, c) && c.type !== 'total' && row.cells[c.id]) row.cells[c.id].v = ''; }));
    plan.rows = plan.rows.slice(0, n).concat(extra);
    sel = null;
    localStorage.setItem(STORE_KEY, JSON.stringify(plan));
    return { n, kept: extra.length };
  }

  function checkMapImport() {
    const m = location.hash.match(/^#map-import=(.*)$/);
    if (!m) return;
    if (!EDIT) {
      // Keep the days in the link: logging in reloads the page and imports them then
      toast(`Log in to ${window.AZT?.auth?.zoneName || 'edit'} to load these days from the map`);
      window.AZT?.auth?.openLogin();
      return;
    }
    // Drop the days from the address bar so a reload doesn't import them again
    history.replaceState(null, '', location.pathname + location.search);
    try {
      const r = importFromMap(JSON.parse(decodeURIComponent(m[1])));
      if (view !== 'grid') { view = 'grid'; localStorage.setItem(VIEW_KEY, view); }
      render();
      toast(`Loaded ${r.n} days from the map${r.kept ? ` (${r.kept} extra row${r.kept > 1 ? 's' : ''} with your notes kept at the end)` : ''}. Ctrl+Z to undo`);
    } catch (err) {
      toast('Could not load the days from the map: ' + err.message);
    }
  }

  // Itinerary also open in another tab (same browser storage): pick up its changes
  window.addEventListener('storage', (e) => {
    if (!EDIT || e.key !== STORE_KEY || !e.newValue) return;
    try {
      const next = normalize(JSON.parse(e.newValue));
      pushHistory();
      plan = next;
      sel = null;
      render();
      toast('Updated from another tab (Ctrl+Z to undo)');
    } catch { /* ignore bad data */ }
  });
  window.addEventListener('hashchange', checkMapImport);

  // For Cameron's zone (js/auth.js): what "Publish" writes to data/itinerary-data.js
  if (window.AZT) {
    AZT.page = {
      label: 'Itinerary', file: 'itinerary-data.js', varName: 'AZT_ITINERARY',
      draftKeys: [STORE_KEY], published, current: () => plan
    };
  }

  // For scripts that add to the page after each redraw
  if (window.AZT) AZT.itinerary = { onRender: [], startDate: () => plan.startDate, rows: () => plan.rows.length };

  render();
  // Opening the login box needs the page to be built (auth.js finishes on DOMContentLoaded)
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', checkMapImport);
  else checkMapImport();
})();
