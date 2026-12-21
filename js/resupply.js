/*
 * Resupply stops.
 *
 * The starting list comes from data/resupply-data.js (window.AZT_RESUPPLY).
 * In Cameron's zone the stops can be moved, edited, removed and added to, on the map and
 * on the Resupply tab. Those changes are saved with the map (AZT.store.data.resupply) and
 * published in data/map-data.js; the data file itself is never rewritten:
 *   resupply: { [stopId]: { lat, lng, mile, name, type, off, notes, hidden, custom, help } }
 *     lat/lng  where the marker is (the store or town)
 *     mile     where you leave the trail for it, as a MAIN-LINE trail mile
 *     name, type, off, notes   edited details (each only if changed)
 *     hidden   true = a stop from the data file that has been removed
 *     custom   true = a stop added here; it then carries all of the fields above
 *     help     optional "volunteers wanted" request (js/volunteer.js)
 * The tab's list is in trail order unless rows have been dragged into another order, which
 * is kept in settings.resupplyOrder (a list of stop ids). That order is for the list only:
 * the day plan and itinerary always go by where each stop is on the trail.
 *
 * Each stop therefore has two places on the map: its marker, and a small dot on
 * the trail where you leave it. The dot is what the day plan and itinerary use.
 *
 * Two parts:
 *   AZT.resupply      set up when this file loads, so the day plan can use it
 *   AZT.initResupply  map markers + the Resupply tab (called from js/map.js)
 *
 * Outside this file, "mile" is the trail mile from the Mexico border on the
 * route in use (js/route.js), which differs from the main line's numbering
 * north of Flagstaff when the urban route is chosen.
 */
window.AZT = window.AZT || {};
(() => {
  'use strict';
  const src = window.AZT_RESUPPLY && typeof window.AZT_RESUPPLY === 'object' ? window.AZT_RESUPPLY : {};
  const TYPES = {
    buy:    { icon: '🛒', label: 'Buy in town',             short: 'Buy',         color: '#b45309' },
    mail:   { icon: '📦', label: 'Mail a box',              short: 'Mail',        color: '#7c3aed' },
    either: { icon: '🛒', label: 'Mail a box or buy',       short: 'Mail or buy', color: '#b45309' },
    none:   { icon: '⚠️', label: 'Not a reliable resupply', short: 'Seasonal',    color: '#dc2626' }
  };
  const raw = (Array.isArray(src.stops) ? src.stops : []).filter((s) => s && Number.isFinite(Number(s.mile)));
  const num = (v) => (v != null && Number.isFinite(Number(v)) ? Number(v) : null);
  const typeOf = (s) => TYPES[s.type] || TYPES.buy;
  const shortName = (s) => s.short || s.name;
  const EDITABLE = ['name', 'type', 'off', 'notes'];   // details that can be edited on the Resupply tab
  let active = raw.map((s) => ({ ...s, mile: Number(s.mile), mainMile: Number(s.mile) })).sort((a, b) => a.mile - b.mile);

  /**
   * Work out the stops for the route in use.
   *   route  from AZT.buildRoute
   *   moved  { [id]: { lat, lng, mile } } positions adjusted on the map
   * A stop's "routes" entry in the data file can change it for an alternate
   * (routes: { "33": { mile, off } }) or drop it there (routes: { "33": false }).
   */
  function setup(route, moved) {
    moved = moved && typeof moved === 'object' ? moved : {};
    const from = route.splits.main, to = route.splits[route.variant];
    const base = raw.filter((s) => !moved[s.id]?.hidden).map((s) => ({ ...s, builtin: true }));
    Object.entries(moved).forEach(([id, mv]) => {   // stops added on the map
      if (mv && mv.custom && num(mv.mile) != null && !raw.some((s) => s.id === id)) base.push({ id, name: 'New stop', type: 'buy', off: '', mile: num(mv.mile), custom: true });
    });
    active = base.map((s) => {
      const mv = moved[s.id] || {};
      const edits = {};
      EDITABLE.forEach((k) => { if (typeof mv[k] === 'string') edits[k] = mv[k]; });
      if (edits.name) edits.short = undefined;                                           // the short name belonged to the old name
      if (edits.type && edits.type !== 'none') { edits.open = undefined; edits.season = undefined; }   // no longer seasonal
      const alt = route.variant !== 'main' && s.routes ? s.routes[route.variant] : undefined;
      const over = alt && typeof alt === 'object' ? alt : {};
      const mile = num(mv.mile) != null ? AZT.convertMile(num(mv.mile), from, to)
        : num(over.mile) != null ? num(over.mile) : AZT.convertMile(Number(s.mile), from, to);
      const exit = route.pointAt(mile);
      return {
        ...s, ...over, ...edits, mile,
        mainMile: AZT.convertMile(mile, to, from),
        exit: [exit[0], exit[1]],
        lat: num(mv.lat) ?? num(s.lat) ?? exit[0],
        lng: num(mv.lng) ?? num(s.lng) ?? exit[1],
        offRoute: alt === false,
        help: mv.help,
        moved: !!s.builtin && (num(mv.lat) != null || num(mv.mile) != null),
        edited: !!s.builtin && Object.keys(edits).length > 0
      };
    }).sort((a, b) => a.mile - b.mile);
  }

  /** Is a seasonal stop open on this 'YYYY-MM-DD' date? Stops without a season are always open. */
  function isOpen(s, iso) {
    if (!Array.isArray(s.open) || !iso) return true;
    const md = iso.slice(5);
    return md >= s.open[0] && md <= s.open[1];
  }

  /**
   * Stops passed when hiking from trail mile m0 to m1, in the order you reach them.
   * The stop at m0 is left out (it belongs to the day that arrived there); the one at m1 is included.
   */
  function between(m0, m1) {
    const on = active.filter((s) => !s.offRoute);
    if (m1 >= m0) return on.filter((s) => s.mile > m0 && s.mile <= m1);
    return on.filter((s) => s.mile >= m1 && s.mile < m0).reverse();
  }

  /** One line for an itinerary cell. Lines start with the stop's icon: the itinerary uses that to recognise them. */
  function line(s, iso) {
    const t = typeOf(s);
    if (s.type === 'none') {
      return `${t.icon} ${shortName(s)} · ${s.season ? `open ${s.season} only` : 'not reliable'}` +
        (iso && !isOpen(s, iso) ? ' (closed on this date)' : '');
    }
    return [`${t.icon} ${shortName(s)}`, t.short, s.off].filter(Boolean).join(' · ');
  }

  AZT.resupply = {
    source: src.source || null, TYPES, typeOf, shortName, isOpen, between, line, setup,
    /** Stops from the data file that have been removed (moved = AZT.store.data.resupply). */
    removed: (moved) => raw.filter((s) => moved && moved[s.id]?.hidden),
    get stops() { return active; },
    /** Itinerary text for a day that hikes from trail mile m0 to m1 ('' if it passes no stop). */
    dayText: (m0, m1, iso) => between(m0, m1).map((s) => line(s, iso)).join('\n')
  };
})();

AZT.initResupply = function initResupply() {
  'use strict';
  const { map, route, dates } = AZT;
  const R = AZT.resupply;
  const P = AZT.plan;
  const esc = AZT.escapeHtml;
  const S = AZT.store.data;
  const $ = (id) => document.getElementById(id);
  const TOTAL = route.total;
  const r1 = (n) => (Math.round(n * 10) / 10).toFixed(1);
  const toR = Math.PI / 180;
  const miles = (a, b) => {
    const h = Math.sin((b[0] - a[0]) * toR / 2) ** 2 + Math.cos(a[0] * toR) * Math.cos(b[0] * toR) * Math.sin((b[1] - a[1]) * toR / 2) ** 2;
    return 2 * 3958.8 * Math.asin(Math.sqrt(h));
  };

  const group = L.featureGroup().addTo(map);
  AZT.layerControl.addOverlay(group, 'Resupply stops');
  let markers = new Map();   // stop.id -> marker

  // ---------- The stops against the day plan ----------
  /** Stops on the route in the order you reach them, with miles hiked (progress) for the current direction. */
  const ordered = () => R.stops.filter((s) => !s.offRoute).map((s) => ({ s, p: P.progressOf(s.mile) })).sort((a, b) => a.p - b.p);

  /** Calendar day (1-based) on which the plan reaches progress p, or null without a plan. */
  function dayAt(p) {
    const hikes = P.hikes;
    if (!hikes.length) return null;
    if (p <= 0) return 1;
    const h = hikes.find((x) => p > x.start && p <= x.end + 1e-9);
    return h ? h.day : null;
  }

  /** The next place to resupply after progress p: a reliable stop, or the finish. */
  function nextAfter(p) {
    const n = ordered().find((x) => x.p > p + 0.05 && x.s.type !== 'none');
    return n ? { name: R.shortName(n.s), p: n.p } : { name: 'the finish', p: TOTAL };
  }

  function carryText(p) {
    const n = nextAfter(p);
    const d0 = dayAt(p), d1 = dayAt(n.p);
    const days = d0 != null && d1 != null ? d1 - d0 : null;
    return `${r1(n.p - p)} mi to ${n.name}` +
      `${days == null ? '' : days === 0 ? ' (same day in the plan)' : ` (${days} day${days === 1 ? '' : 's'} later in the plan)`}`;
  }

  function whenText(s) {
    const day = dayAt(P.progressOf(s.mile));
    if (day == null) return '';
    const iso = P.dateOf(day);
    return `Day ${day} · ${dates.short(iso)}${R.isOpen(s, iso) ? '' : ' · closed on this date'}`;
  }

  // ---------- Moving stops (Cameron's zone) ----------
  const moved = () => (S.resupply && typeof S.resupply === 'object' ? S.resupply : (S.resupply = {}));
  const round6 = (n) => +Number(n).toFixed(6);

  /** Save, then redraw everything that depends on the stops. */
  function redraw() {
    AZT.store.save();
    R.setup(route, moved());
    draw();
    P.refresh();   // day list, camp popups and this tab's list
  }
  /** Save a change to one stop (null = put it back where the data file has it; edits and requests are kept). */
  function commit(id, change) {
    const e = moved()[id];
    if (change) moved()[id] = { ...e, ...change };
    else if (e) { delete e.lat; delete e.lng; delete e.mile; if (!Object.keys(e).length) delete moved()[id]; }
    redraw();
  }

  // ---------- Edit, add, remove (Cameron's zone; the forms are in the tab's list) ----------
  let editing = null;      // id of the stop whose form is open
  let editingNew = false;  // that stop was just added: Cancel removes it again
  const uid = () => Math.random().toString(36).slice(2, 9);

  function openEditor(id, isNew) {
    editing = id; editingNew = !!isNew;
    AZT.showTab('resupply');
    renderList();
    const li = $('resupplyList').querySelector('li.rs-editing');
    li?.scrollIntoView({ block: 'nearest' });
    const name = li?.querySelector('[name="name"]');
    name?.focus({ preventScroll: true }); if (isNew) name?.select();
  }
  function closeEditor() { editing = null; editingNew = false; renderList(); }

  function saveEditor(form) {
    const s = R.stops.find((x) => x.id === editing);
    if (!s) { closeEditor(); return; }
    const val = { name: form.elements.name.value.trim(), type: form.elements.type.value, off: form.elements.off.value.trim(), notes: form.elements.notes.value.trim() };
    if (!val.name) { form.elements.name.focus(); return; }
    const e = moved()[s.id] || (moved()[s.id] = {});
    // a stop from the data file keeps only what was changed; an added stop keeps everything
    Object.keys(val).forEach((k) => { if (s.custom || val[k] !== (s[k] || '')) e[k] = val[k]; });
    if (!Object.keys(e).length) delete moved()[s.id];
    editing = null; editingNew = false;
    redraw();
  }

  function removeStop(id) {
    const s = R.stops.find((x) => x.id === id);
    if (!s) return;
    if (!(editingNew && editing === id) && !confirm(`Remove “${R.shortName(s)}” from the resupply stops?${s.custom ? '' : ' You can restore it later from this tab.'}`)) return;
    if (s.custom) delete moved()[id];
    else moved()[id] = { hidden: true };
    if (Array.isArray(S.settings.resupplyOrder)) S.settings.resupplyOrder = S.settings.resupplyOrder.filter((x) => x !== id);
    if (editing === id) { editing = null; editingNew = false; }
    redraw();
  }

  // "+ Add stop": the next click on the map places it
  let adding = false;
  const stopAdding = () => setAdding(false);
  function setAdding(on) {
    adding = on;
    if (on) AZT.mapMode.begin(stopAdding); else AZT.mapMode.end(stopAdding);
    map.getContainer().classList.toggle('placing', on);
    const btn = $('addStop');
    if (btn) { btn.textContent = on ? 'Cancel' : '+ Add stop'; btn.classList.toggle('primary', !on); }
    if ($('stopHint')) $('stopHint').textContent = on ? 'Now click the map where the store or town is.' : '';
    if (on) AZT.focusMap?.();
  }
  $('addStop')?.addEventListener('click', () => setAdding(!adding));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && adding) setAdding(false); });
  map.on('click', (e) => {
    if (!adding || !AZT.EDIT) return;
    setAdding(false);
    const near = route.nearest(e.latlng);
    const id = `c-${uid()}`;
    moved()[id] = {
      custom: true, name: 'New stop', type: 'buy', notes: '',
      off: near.distMi < 0.15 ? 'on trail' : `${near.distMi.toFixed(1)} mi off trail`,
      lat: round6(e.latlng.lat), lng: round6(e.latlng.lng),
      mile: +AZT.convertMile(near.mile, route.splits[route.variant], route.splits.main).toFixed(2)
    };
    redraw();
    openEditor(id, true);
  });

  // ---------- Markers ----------
  function popup(s) {
    const t = R.typeOf(s);
    const pas = route.passageAt(s.mile).props;
    const when = s.offRoute ? '' : whenText(s);
    const el = document.createElement('div');
    el.className = 'rs-popup';
    el.innerHTML = `<h4>${t.icon} ${esc(s.name)}</h4>
      ${s.offRoute ? '<div class="kv warn-note">Not on the route chosen in the day plan.</div>' : ''}
      <div class="kv"><b>${esc(t.label)}</b>${s.off ? ` · ${esc(s.off)}` : ''}</div>
      ${s.at && AZT.store.data.resupply?.[s.id]?.lat == null ? `<div class="kv muted">Marker is on: ${esc(s.at)}${s.approx ? ' (approximate)' : ''}</div>` : ''}
      <div class="kv muted">Leave the trail near mile ${r1(s.mile)} (Passage ${Number(pas.passage)}: ${esc(pas.name)})` +
        `${s.guideMile != null ? ` · guide mile ${r1(s.guideMile)}` : ''}</div>
      ${when ? `<div class="kv"><b>${esc(when)}</b></div>` : ''}
      ${s.offRoute ? '' : `<div class="kv muted">Next resupply: ${esc(carryText(P.progressOf(s.mile)))}</div>`}
      ${s.notes ? `<div class="rs-notes">${esc(s.notes)}</div>` : ''}
      ${AZT.EDIT ? `<div class="rs-edit">
        <div class="muted">Drag this marker to the store or town. Drag the small dot on the trail to where you leave the trail.</div>
        <div class="popup-actions">
          <button class="btn" data-a="edit">Edit details</button>
          ${s.builtin ? `<button class="btn" data-a="reset" ${s.moved ? '' : 'disabled'}>Reset position</button>` : ''}
          <button class="btn" data-a="remove">Remove</button>
        </div>
      </div>` : ''}`;
    el.querySelector('[data-a="reset"]')?.addEventListener('click', () => commit(s.id, null));
    el.querySelector('[data-a="edit"]')?.addEventListener('click', () => { map.closePopup(); openEditor(s.id); });
    el.querySelector('[data-a="remove"]')?.addEventListener('click', () => removeStop(s.id));
    if (AZT.EDIT) {
      // Volunteers wanted here? Saved beside the stop's position; the popup stays open while typing.
      el.querySelector('.rs-edit').before(AZT.volunteer.admin(
        () => moved()[s.id]?.help,
        (h) => {
          const e = moved()[s.id] || (moved()[s.id] = {});
          if (h) e.help = h; else delete e.help;
          if (!Object.keys(e).length) delete moved()[s.id];
          s.help = h;
          AZT.store.save();
        },
        () => { markers.get(s.id)?.setIcon(icon(s)); renderList(); }
      ));
    } else {
      const vol = AZT.volunteer.view(s.help, { name: s.name, where: `leave the trail near mile ${r1(s.mile)} (${round6(s.lat)}, ${round6(s.lng)})`,
        resized: () => AZT.refitPopup(markers.get(s.id)?.getPopup()) });
      if (vol) el.append(vol);
    }
    AZT.stopMapKeys(el);
    return el;
  }

  const icon = (s) => L.divIcon({
    className: 'rs-icon',
    html: `<div class="rs${s.offRoute ? ' off' : ''}" style="--c:${R.typeOf(s).color}"><span>${R.typeOf(s).icon}</span></div>${AZT.volunteer.badgeHtml(s.help)}`,
    iconSize: [26, 26], iconAnchor: [13, 13], popupAnchor: [0, -12], tooltipAnchor: [14, 0]
  });

  function draw() {
    group.clearLayers();
    markers = new Map();
    R.stops.forEach((s) => {
      const t = R.typeOf(s);
      const place = [s.lat, s.lng];
      const apart = miles(place, s.exit) > 0.05;

      // Dashed link from the marker to where you leave the trail
      const link = L.polyline([place, s.exit], {
        color: t.color, weight: 2, dashArray: '4 5', opacity: s.offRoute ? 0.4 : 0.9, interactive: false
      });
      if (apart) link.addTo(group);

      // The dot on the trail. Visitors only need it when the marker is somewhere else.
      let dot = null;
      if (!s.offRoute && (apart || AZT.EDIT)) {
        dot = L.marker(s.exit, {
          icon: L.divIcon({
            className: 'rs-icon', html: `<div class="rs-dot" style="--c:${t.color}"></div>`,
            iconSize: [16, 16], iconAnchor: [8, 8], tooltipAnchor: [10, 0]
          }),
          draggable: AZT.EDIT, autoPan: true, zIndexOffset: 700, keyboard: false
        }).addTo(group);
        dot.bindTooltip(() => `Leave the trail for ${esc(R.shortName(s))} · mile ${r1(s.mile)}${AZT.EDIT ? ' · drag along the trail' : ''}`);
      }

      const m = L.marker(place, {
        icon: icon(s),
        draggable: AZT.EDIT, autoPan: true, zIndexOffset: 800, keyboard: false
      }).addTo(group);
      m.bindTooltip(() => `${esc(R.shortName(s))} · ${esc(t.short)} · ${s.offRoute ? 'not on your route' : `mile ${r1(s.mile)}`}`);
      m.bindPopup(() => popup(s), { minWidth: 220, maxWidth: 310, maxHeight: 340 });
      markers.set(s.id, m);
      if (!AZT.EDIT) return;

      // Marker: goes anywhere. Dot: snaps to the trail.
      m.on('dragstart', () => { m.closeTooltip(); m.closePopup(); });
      m.on('drag', () => { const ll = m.getLatLng(); link.setLatLngs([[ll.lat, ll.lng], s.exit]); if (!group.hasLayer(link)) link.addTo(group); });
      m.on('dragend', () => { const ll = m.getLatLng(); commit(s.id, { lat: round6(ll.lat), lng: round6(ll.lng) }); });
      if (!dot) return;
      let live = s.mile;
      dot.on('dragstart', () => dot.closeTooltip());
      dot.on('drag', (e) => {
        const r = route.nearest(e.latlng);
        live = r.mile;
        dot.setLatLng([r.point[0], r.point[1]]);
        link.setLatLngs([place, [r.point[0], r.point[1]]]);
        if (!group.hasLayer(link)) link.addTo(group);
        dot.setTooltipContent(`Leave the trail at mile ${r1(live)}`);
        dot.openTooltip();
      });
      // Saved as a main-line mile, so it means the same whichever route is chosen
      dot.on('dragend', () => commit(s.id, {
        mile: +AZT.convertMile(live, route.splits[route.variant], route.splits.main).toFixed(2)
      }));
    });
  }

  // ---------- Sidebar tab ----------
  /** The tab's rows: trail order, or the order the rows were dragged into. */
  function listRows() {
    const rows = ordered();
    const order = Array.isArray(S.settings.resupplyOrder) ? S.settings.resupplyOrder : null;
    if (!order) return rows;
    const at = (id) => { const i = order.indexOf(id); return i < 0 ? Infinity : i; };
    return rows.map((x, i) => ({ x, i })).sort((a, b) => (at(a.x.s.id) - at(b.x.s.id)) || (a.i - b.i)).map((y) => y.x);
  }

  function editorHtml(s) {
    return `<li class="rs-editing" data-id="${esc(s.id)}"><form class="rs-form">
      <label class="field">Name<input type="text" name="name" maxlength="80" required value="${esc(s.name)}"></label>
      <label class="field">Kind<select name="type">${Object.entries(R.TYPES).map(([k, t]) => `<option value="${k}"${k === (R.TYPES[s.type] ? s.type : 'buy') ? ' selected' : ''}>${t.icon} ${esc(t.label)}</option>`).join('')}</select></label>
      <label class="field">Getting there<input type="text" name="off" maxlength="120" placeholder="e.g. 3 mi off trail (hitch)" value="${esc(s.off || '')}"></label>
      <label class="field">Notes<textarea name="notes" rows="3" maxlength="1500" placeholder="Mailing address, hours, what’s there…">${esc(s.notes || '')}</textarea></label>
      <div class="popup-actions">
        <button class="btn primary" type="submit">Save</button>
        <button class="btn" type="button" data-a="cancel">Cancel</button>
        ${s.edited ? '<button class="btn" type="button" data-a="restore">Restore original details</button>' : ''}
      </div>
      <p class="muted small">To move it, drag its marker on the map (or drag this stop from the list onto the map). Drag its small dot along the trail to change where you leave the trail.</p>
    </form></li>`;
  }

  function renderList() {
    const list = $('resupplyList');
    const rows = listRows();
    const gone = AZT.EDIT ? R.removed(moved()) : [];
    const restore = gone.length ? `<div class="muted">${gone.length} stop${gone.length > 1 ? 's' : ''} removed (${esc(gone.map((s) => R.shortName(s)).join(', '))}). <button class="btn" data-a="restore-removed">Restore</button></div>` : '';
    if (!rows.length) {
      $('resupplySummary').innerHTML = `<p class="muted">No resupply stops${AZT.EDIT ? ' yet. Use “+ Add stop”.' : '.'}</p>${restore}`;
      list.innerHTML = R.stops.filter((s) => s.offRoute).map((s) => `<li class="off"><span class="dmain">${esc(R.shortName(s))}<small>Not on your route</small></span></li>`).join('');
      return;
    }
    // Longest stretch without a reliable resupply, start and finish included
    const pts = [{ name: 'Start', p: 0 }, ...rows.filter((x) => x.s.type !== 'none').map((x) => ({ name: R.shortName(x.s), p: x.p })),
      { name: 'Finish', p: TOTAL }];
    let far = { d: 0 };
    for (let i = 1; i < pts.length; i++) {
      const d = pts[i].p - pts[i - 1].p;
      if (d > far.d) far = { d, a: pts[i - 1], b: pts[i] };
    }
    const farDays = dayAt(far.a.p) != null && dayAt(far.b.p) != null ? dayAt(far.b.p) - dayAt(far.a.p) : null;
    $('resupplySummary').innerHTML = `
      <div><b>${rows.length}</b> stops, ${S.settings.direction === 'sobo' ? 'Utah → Mexico' : 'Mexico → Utah'}</div>
      <div>Longest carry: <b>${r1(far.d)} mi</b>${farDays != null ? ` (${farDays} days)` : ''} · ${esc(far.a.name)} → ${esc(far.b.name)}</div>
      ${P.hikes.length ? '' : '<div class="muted">Chart a day plan to see which day you reach each stop.</div>'}
      ${AZT.EDIT ? '<div class="muted">Drag a row to reorder the list, or drop it on the map to move its marker there. On the map, drag a marker or its trail dot.</div>' : ''}
      ${AZT.EDIT && Array.isArray(S.settings.resupplyOrder) ? '<div class="muted">The list is in your own order. <button class="btn" data-a="mile-order">Back to trail order</button></div>' : ''}
      ${restore}`;

    const item = (s, p) => {
      const t = R.typeOf(s);
      const day = s.offRoute ? null : dayAt(p);
      const closed = day != null && !R.isOpen(s, P.dateOf(day));
      if (AZT.EDIT && s.id === editing) return editorHtml(s);
      return `<li data-id="${esc(s.id)}"${s.offRoute ? ' class="off"' : ''}${AZT.EDIT && !editing ? ' draggable="true"' : ''}>
        ${AZT.EDIT ? '<span class="rs-grip" title="Drag to reorder the list, or drop on the map to move the marker" aria-hidden="true">⋮⋮</span>' : ''}
        <span class="picon" style="border-color:${t.color}">${t.icon}</span>
        <span class="dmain">${esc(R.shortName(s))}
          <small>${[s.offRoute ? 'Not on your route' : `Mile ${r1(s.mile)}`, t.short, s.off].filter(Boolean).map(esc).join(' · ')}</small>
          ${s.offRoute ? '' : `<small>${closed ? 'Closed on this date · ' : ''}Next: ${esc(carryText(p))}</small>`}
          ${AZT.volunteer.listText(s.help) ? `<small class="vol-line ${AZT.volunteer.state(s.help)}">${esc(AZT.volunteer.listText(s.help))}</small>` : ''}</span>
        <span class="dmi">${day != null ? `Day ${day}<br>${esc(dates.short(P.dateOf(day)).split(', ')[1])}` : ''}</span>
        ${AZT.EDIT ? `<span class="rs-tools"><button class="rs-tool" type="button" data-a="edit" title="Edit ${esc(R.shortName(s))}" aria-label="Edit ${esc(R.shortName(s))}">✎</button><button class="rs-tool" type="button" data-a="remove" title="Remove ${esc(R.shortName(s))}" aria-label="Remove ${esc(R.shortName(s))}">✕</button></span>` : ''}</li>`;
    };
    list.innerHTML = rows.map(({ s, p }) => item(s, p)).join('') +
      R.stops.filter((s) => s.offRoute).map((s) => item(s, 0)).join('');
  }

  $('resupplyList').addEventListener('click', (e) => {
    const id = e.target.closest('li[data-id]')?.dataset.id;
    const a = e.target.closest('[data-a]')?.dataset.a;
    if (a === 'edit') { openEditor(id); return; }
    if (a === 'remove') { removeStop(id); return; }
    if (a === 'cancel') { if (editingNew) removeStop(id); else closeEditor(); return; }
    if (a === 'restore') {   // back to the data file's name, kind, text and notes
      const e2 = moved()[id];
      if (e2) { ['name', 'type', 'off', 'notes'].forEach((k) => delete e2[k]); if (!Object.keys(e2).length) delete moved()[id]; }
      editing = null;
      redraw();
      return;
    }
    if (e.target.closest('.rs-form')) return;
    const m = markers.get(id);
    if (!m) return;
    AZT.focusMap?.();
    map.setView(m.getLatLng(), Math.max(map.getZoom(), 12));
    m.openPopup();
  });

  $('resupplyList').addEventListener('submit', (e) => { e.preventDefault(); if (e.target.matches('.rs-form')) saveEditor(e.target); });
  $('resupplySummary').addEventListener('click', (e) => {
    const a = e.target.closest('[data-a]')?.dataset.a;
    if (a === 'mile-order') { delete S.settings.resupplyOrder; AZT.store.save(); renderList(); }
    if (a === 'restore-removed') { R.removed(moved()).forEach((s) => delete moved()[s.id]); redraw(); }
  });

  // ---------- Drag and drop (Cameron's zone): reorder the list, or drop a row on the map ----------
  if (AZT.EDIT) {
    const list = $('resupplyList');
    let dragId = null;
    const clearMarks = () => list.querySelectorAll('.drop-before, .drop-after').forEach((li) => li.classList.remove('drop-before', 'drop-after'));
    const after = (li, e) => { const r = li.getBoundingClientRect(); return e.clientY > r.top + r.height / 2; };
    list.addEventListener('dragstart', (e) => {
      const li = e.target.closest?.('li[data-id][draggable]');
      if (!li) return;
      dragId = li.dataset.id;
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', dragId);
      li.classList.add('dragging');
      map.getContainer().classList.add('drop-target');
    });
    list.addEventListener('dragend', () => {
      dragId = null;
      clearMarks();
      list.querySelector('.dragging')?.classList.remove('dragging');
      map.getContainer().classList.remove('drop-target');
    });
    list.addEventListener('dragover', (e) => {
      const li = e.target.closest('li[data-id]:not(.off)');
      if (!dragId || !li) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      clearMarks();
      if (li.dataset.id !== dragId) li.classList.add(after(li, e) ? 'drop-after' : 'drop-before');
    });
    list.addEventListener('drop', (e) => {
      const li = e.target.closest('li[data-id]:not(.off)');
      if (!dragId || !li) return;
      e.preventDefault();
      const ids = listRows().map((x) => x.s.id);
      if (li.dataset.id === dragId || !ids.includes(dragId)) return;
      ids.splice(ids.indexOf(dragId), 1);
      ids.splice(ids.indexOf(li.dataset.id) + (after(li, e) ? 1 : 0), 0, dragId);
      // back in trail order: no need to remember an order
      if (ids.join('|') === ordered().map((x) => x.s.id).join('|')) delete S.settings.resupplyOrder;
      else S.settings.resupplyOrder = ids;
      AZT.store.save();
      renderList();
    });
    // dropped on the map: the stop's marker goes there
    const box = map.getContainer();
    box.addEventListener('dragover', (e) => { if (dragId) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; } });
    box.addEventListener('drop', (e) => {
      if (!dragId) return;
      e.preventDefault();
      const ll = map.mouseEventToLatLng(e);
      const id = dragId;
      commit(id, { lat: round6(ll.lat), lng: round6(ll.lng) });
      markers.get(id)?.openPopup();
    });
  }

  if (R.source?.url) {
    $('resupplySource').innerHTML = `Source: <a href="${encodeURI(R.source.url)}" target="_blank" rel="noopener">${esc(R.source.name || R.source.url)}</a>. ` +
      'Services change, so check each stop before you rely on it. Trail miles are this map’s; guidebook and app miles differ by a few miles. ' +
      'Each marker sits on the place named in its popup.';
  }

  /** Stops as GPX waypoints (used by the pins export). */
  AZT.resupplyWaypoints = () => R.stops.filter((s) => !s.offRoute).map((s) => ({
    lat: round6(s.lat), lng: round6(s.lng),
    name: `Resupply: ${R.shortName(s)}`,
    desc: `${[R.typeOf(s).label, s.off].filter(Boolean).join(' · ')} · leave the trail near mile ${r1(s.mile)}${s.notes ? `\n${s.notes}` : ''}`,
    type: 'Resupply'
  }));

  P.onChange.push(renderList);   // plan or direction changes move the days
  draw();
  renderList();
};
