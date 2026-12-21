/*
 * Itinerary page: show the "volunteers wanted" requests from the map.
 *
 * Requests are made on the Map page, on pins and resupply stops (js/volunteer.js).
 * Here each one gets a button:
 *   - in a bar above the itinerary (table and calendar views), and
 *   - in the table, on the row for the day the day plan reaches that place.
 * A button opens the request, with the same "I can help" form as on the map.
 *
 * The map's data is loaded read-only on this page (js/map-store.js). A request is
 * matched to a day by where it is on the trail: trail mile -> day in the map's day
 * plan -> that day's date -> the itinerary row with the same date.
 */
(() => {
  'use strict';
  const AZT = window.AZT;
  const it = AZT?.itinerary;
  if (!it || !AZT.store || !AZT.volunteer || !window.AZT_TRAIL) return;
  const M = AZT.store.data;
  const V = AZT.volunteer;
  const esc = AZT.escapeHtml;
  const dates = AZT.dates;
  const EDIT = !!AZT.auth?.isAdmin;
  const route = AZT.buildRoute(window.AZT_TRAIL, M.settings.route);
  AZT.resupply?.setup(route, M.resupply);
  const sobo = M.settings.direction === 'sobo';
  const progressOf = (mile) => (sobo ? route.total - mile : mile);
  const r1 = (n) => (Math.round(n * 10) / 10).toFixed(1);
  const pinType = (id) => (AZT.PIN_TYPES || []).find((t) => t.id === id) || { icon: '📍', label: 'Pin' };

  /** Calendar day (1-based) of the map's day plan that reaches progress p, or null. */
  function dayFor(p) {
    let prev = 0, first = true;
    for (let i = 0; i < M.days.length; i++) {
      const d = M.days[i];
      if (d.rest) continue;
      if (p <= d.end + 1e-9 && (p > prev || first)) return i + 1;
      prev = d.end; first = false;
    }
    return null;
  }

  /** Every pin and resupply stop that asks for a volunteer (or has one), in the order they are reached. */
  function requests() {
    const out = [];
    M.pins.forEach((pin) => {
      if (V.state(pin.help) === 'off') return;
      const t = pinType(pin.type);
      const r = route.nearest({ lat: pin.lat, lng: pin.lng });
      const pas = route.passageAt(r.mile).props;
      out.push({
        key: `pin-${pin.id}`, icon: t.icon, name: pin.title?.trim() || t.label, desc: pin.desc || '', help: pin.help,
        mile: r.mile, lat: pin.lat, lng: pin.lng,
        where: `${r.distMi < 0.15 ? 'On the trail at' : `${r.distMi.toFixed(1)} mi from the trail, nearest`} trail mile ${r1(r.mile)} (Passage ${Number(pas.passage)}: ${pas.name})`
      });
    });
    (AZT.resupply?.stops || []).forEach((s) => {
      if (s.offRoute || V.state(s.help) === 'off') return;
      const t = AZT.resupply.typeOf(s);
      out.push({
        key: `stop-${s.id}`, icon: t.icon, name: s.name, desc: `${t.label} · ${s.off}`, help: s.help,
        mile: s.mile, lat: s.lat, lng: s.lng, where: `Leave the trail near mile ${r1(s.mile)}`
      });
    });
    out.forEach((q) => {
      q.day = dayFor(progressOf(q.mile));
      q.date = q.day ? dates.addDays(M.settings.startDate, q.day - 1) : null;
      const row = q.date ? dates.diff(it.startDate(), q.date) : -1;
      q.row = row >= 0 && row < it.rows() ? row : null;   // itinerary row with that date
    });
    return out.sort((a, b) => progressOf(a.mile) - progressOf(b.mile));
  }

  // ---------- The request, in a dialog ----------
  let backdrop = null;
  const close = () => { backdrop?.remove(); backdrop = null; };
  function open(q) {
    close();
    backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';
    const m = document.createElement('div');
    m.className = 'modal vol-modal';
    m.setAttribute('role', 'dialog');
    m.setAttribute('aria-modal', 'true');
    m.innerHTML = `<button class="modal-x" aria-label="Close">✕</button>
      <h2>${q.icon} ${esc(q.name)}</h2>
      <p class="muted">${q.date ? `Day ${q.row != null ? q.row + 1 : q.day} · ${esc(dates.short(q.date))} · ` : ''}${esc(q.where)}</p>
      ${q.desc ? `<p class="vol-desc">${esc(q.desc)}</p>` : ''}
      <div class="vol-slot"></div>
      <p><a class="btn" href="map.html#at=${Number(q.lat)},${Number(q.lng)}">Show on the map</a></p>`;
    const slot = m.querySelector('.vol-slot');
    if (EDIT && V.state(q.help) === 'wanted') {
      // Cameron sees his own request, not the form to answer it
      slot.innerHTML = `<div class="vol-view wanted"><div><b>🙋 Volunteer wanted</b>${q.help.need ? `<div class="vol-need">${esc(q.help.need)}</div>` : ''}</div>
        <div class="muted">Visitors see an “I can help” button here. Change or close this request on the Map page.</div></div>`;
    } else {
      const view = V.view(q.help, { name: q.name, where: q.where });
      if (view) slot.append(view);
    }
    m.querySelector('.modal-x').addEventListener('click', close);
    m.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
    backdrop.addEventListener('mousedown', (e) => { if (e.target === backdrop) close(); });
    backdrop.append(m);
    document.body.append(backdrop);
    m.querySelector('[data-a="open"], .modal-x').focus();
  }

  // ---------- Buttons ----------
  function button(q, label, cls) {
    const st = V.state(q.help);
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `${cls} ${st}`;
    b.textContent = label;
    b.title = `${q.name}: ${V.listText(q.help)}`;
    // mousedown too: keeps the table from starting a cell selection or row drag under the button
    b.addEventListener('mousedown', (e) => e.stopPropagation());
    b.addEventListener('click', (e) => { e.stopPropagation(); open(q); });
    return b;
  }

  function paint() {
    const bar = document.getElementById('volBar');
    if (!bar) return;
    const list = requests();
    const wanted = list.filter((q) => V.state(q.help) === 'wanted');
    bar.hidden = !list.length;
    bar.replaceChildren();
    if (!list.length) return;
    const title = document.createElement('span');
    title.className = 'vol-bar-title';
    title.textContent = wanted.length ? `🙋 ${wanted.length} place${wanted.length > 1 ? 's' : ''} where ${AZT.auth?.owner || 'the hiker'} needs a volunteer` : '✅ All volunteer requests are covered';
    bar.append(title);
    [...wanted, ...list.filter((q) => V.state(q.help) === 'covered')].forEach((q) => {
      const covered = V.state(q.help) === 'covered';
      const day = q.date ? `${q.row != null ? `Day ${q.row + 1} · ` : ''}${dates.short(q.date).split(', ')[1]} · ` : '';
      bar.append(button(q, `${covered ? '✅' : '🙋'} ${day}${q.name}${covered ? ' (covered)' : ''}`, 'vol-chip'));
    });
    // in the trail view's opening: the open requests, in words
    const asks = document.querySelector('#viewArea .t-asks');
    if (asks) {
      asks.hidden = !wanted.length;
      asks.replaceChildren();
      if (wanted.length) {
        const label = document.createElement('span');
        label.className = 'ask-label';
        label.textContent = `${AZT.auth?.owner || 'The hiker'} needs a hand`;
        asks.append(label);
        wanted.forEach((q) => asks.append(button(q, `${q.row != null ? `Day ${q.row + 1} · ` : ''}${q.name}`, 't-ask')));
      }
    }
    // on each day: the row in the table, or the stop's card in the trail view
    list.forEach((q) => {
      if (q.row == null) return;
      const covered = V.state(q.help) === 'covered';
      const cell = document.querySelector(`#viewArea .grid tbody tr[data-r="${q.row}"] .date-cell`);
      if (cell) cell.append(button(q, covered ? '✅ Covered' : '🙋 Help wanted', 'vol-row-btn'));
      const stop = document.querySelector(`#viewArea .trail .stop[data-r="${q.row}"]`);
      if (!stop) return;
      stop.classList.add(covered ? 'vol-covered' : 'vol-wanted');
      const box = document.createElement('div');
      box.className = `stop-ask ${covered ? 'covered' : 'wanted'}`;
      box.innerHTML = `<div><span class="ask-label">${covered ? 'Covered' : 'Volunteer wanted'}</span><b>${esc(q.name)}</b>${q.help.need ? `<div class="stop-need">${esc(q.help.need)}</div>` : ''}</div>`;
      box.append(button(q, covered ? 'See details' : 'I can help', 'vol-chip'));
      stop.querySelector('.stop-vol').append(box);
    });
  }

  it.onRender.push(paint);
  paint();
})();
