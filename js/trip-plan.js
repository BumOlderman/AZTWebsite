/*
 * Day plan: calculator + day-by-day segments and camps on the map.
 *
 * Stored in AZT.store.data:
 *   settings: { direction: 'nobo'|'sobo', startDate, solveFor: 'days'|'miles', avg, totalDays, restDays,
 *               route: '33' when the Flagstaff urban route is chosen (absent = main line) }
 *   days:     [ { end: <miles hiked when camping that night>, note } | { rest: true } ]  (one entry per calendar day)
 *
 * "end" is progress in the hiking direction (0 = start terminus, route.total = finish),
 * so the plan is the same data whichever way you hike. Rest (zero) days stay
 * where the previous day ended.
 */
window.AZT = window.AZT || {};
AZT.initTripPlan = function initTripPlan() {
  'use strict';
  const { map, route, dates } = AZT;
  const esc = AZT.escapeHtml;
  const S = AZT.store.data;
  const save = () => AZT.store.save();
  const TOTAL = route.total;
  const DAY_COLORS = ['#0b7285', '#1d3557'];
  const $ = (id) => document.getElementById(id);

  const group = L.featureGroup().addTo(map);
  AZT.layerControl.addOverlay(group, 'Daily plan');

  // progress (miles hiked) <-> official trail mile from the Mexico border
  const trailMile = (p) => (S.settings.direction === 'sobo' ? TOTAL - p : p);
  const progressOf = (m) => (S.settings.direction === 'sobo' ? TOTAL - m : m);
  const latlngAt = (p) => { const q = route.pointAt(trailMile(p)); return [q[0], q[1]]; };
  const sliceLL = (p0, p1) => route.slice(trailMile(p0), trailMile(p1)).map((q) => [q[0], q[1]]);
  const r1 = (n) => (Math.round(n * 10) / 10).toFixed(1);
  // A day's miles, rounded along the cumulative total so all days add up to the trail length exactly
  const dayMi = (a, b) => r1(Math.round(b * 10) / 10 - Math.round(a * 10) / 10);
  const dateOf = (dayNum) => dates.addDays(S.settings.startDate, dayNum - 1);
  const passageLabel = (p) => { const x = route.passageAt(trailMile(p)).props; return `P${Number(x.passage)} ${x.name}`; };
  // Resupply stops (js/resupply.js) passed while hiking from progress p0 to p1
  const resupplyIn = (p0, p1) => (AZT.resupply ? AZT.resupply.between(trailMile(p0), trailMile(p1)) : []);

  // ---------- Calculator ----------
  const f = {
    start: $('calcStart'), avg: $('calcAvg'), days: $('calcDays'), rest: $('calcRest'),
    result: $('calcResult'), solve: document.querySelectorAll('input[name="solveFor"]')
  };

  function calc(TOTAL = route.total) {
    const st = S.settings;
    const R = Math.max(0, Math.floor(Number(st.restDays) || 0));
    if (st.solveFor === 'days') {
      const avg = Number(st.avg);
      if (!(avg > 0)) return { error: 'Enter an average of more than 0 miles per day.' };
      const H = Math.ceil(TOTAL / avg - 1e-9);
      return { H, R, T: H + R, avg: TOTAL / H };
    }
    const T = Math.floor(Number(st.totalDays) || 0);
    const H = T - R;
    if (H < 1) return { error: 'Total days must be more than the number of zero days.' };
    return { H, R, T, avg: TOTAL / H };
  }

  function syncForm() {
    const st = S.settings;
    f.start.value = st.startDate;
    f.rest.value = st.restDays;
    f.solve.forEach((r) => { r.checked = r.value === st.solveFor; });
    document.querySelectorAll('#dirSeg [data-dir]').forEach((b) => b.classList.toggle('on', b.dataset.dir === st.direction));
    document.querySelectorAll('#routeSeg [data-route]').forEach((b) => b.classList.toggle('on', b.dataset.route === route.variant));
    const c = calc();
    const solvingDays = st.solveFor === 'days';
    f.avg.disabled = !solvingDays;
    f.days.disabled = solvingDays;
    if (solvingDays) { f.avg.value = st.avg; f.days.value = c.error ? '' : c.T; }
    else { f.days.value = st.totalDays; f.avg.value = c.error ? '' : r1(c.avg); }
    if (c.error) { f.result.innerHTML = `<span class="warn">${esc(c.error)}</span>`; return; }
    f.result.innerHTML = `<b>${c.H}</b> hiking + <b>${c.R}</b> zero = <b>${c.T}</b> days · ` +
      `<b>${r1(c.avg)}</b> mi/day over ${TOTAL} mi<br>Finish <b>${dates.long(dateOf(c.T))}</b> ` +
      `(${st.direction === 'sobo' ? 'Utah → Mexico' : 'Mexico → Utah'})`;
  }

  f.start.addEventListener('change', () => { if (f.start.value) { S.settings.startDate = f.start.value; save(); syncForm(); render(); } });
  f.avg.addEventListener('input', () => { S.settings.avg = f.avg.value; save(); syncForm(); });
  f.days.addEventListener('input', () => { S.settings.totalDays = f.days.value; save(); syncForm(); });
  f.rest.addEventListener('input', () => { S.settings.restDays = f.rest.value; save(); syncForm(); });
  f.solve.forEach((r) => r.addEventListener('change', () => {
    const c = calc();
    // carry the current numbers over so switching modes doesn't jump
    if (!c.error) { S.settings.totalDays = c.T; S.settings.avg = Number(r1(c.avg)); }
    S.settings.solveFor = r.value; save(); syncForm();
  }));
  document.querySelectorAll('#dirSeg [data-dir]').forEach((b) => b.addEventListener('click', () => {
    if (S.settings.direction === b.dataset.dir) return;
    if (S.days.length) S.days = reversePlan();
    S.settings.direction = b.dataset.dir;
    save(); syncForm(); render();
  }));

  /*
   * Which way through Flagstaff. The other route has a different length, so the plan
   * is moved onto it (a plan that was never adjusted by hand is simply charted again)
   * and the page reloads to rebuild the map on the new line.
   */
  document.querySelectorAll('#routeSeg [data-route]').forEach((b) => b.addEventListener('click', () => {
    const next = b.dataset.route;
    const from = route.splits[route.variant], to = route.splits[next];
    if (next === route.variant || !to) return;
    const sobo = S.settings.direction === 'sobo';
    const conv = (m) => AZT.convertMile(m, from, to);
    if (S.days.length && !S.edited) {
      const c = calc(to.total);
      if (!c.error) S.days = evenDays(c, to.total);
    } else if (S.days.length) {
      const lastHike = S.days.filter((d) => !d.rest).pop();
      S.days.forEach((d) => {
        if (d.rest) return;
        const m = conv(sobo ? from.total - d.end : d.end);
        d.end = d === lastHike ? to.total : (sobo ? to.total - m : m);
      });
    }
    const fix = (c) => { if (c && Number.isFinite(c.mile)) c.mile = +conv(c.mile).toFixed(2); };
    fix(S.progress.current);
    S.progress.checkins.forEach((c) => { if (c !== S.progress.current) fix(c); });
    if (next === 'main') delete S.settings.route; else S.settings.route = next;
    AZT.store.flush();
    location.reload();
  }));

  $('calcGo').addEventListener('click', generate);
  $('calcClear').addEventListener('click', () => {
    if (S.days.length && !confirm('Remove the day plan from the map?')) return;
    S.days = []; S.edited = false; save(); render();
  });

  function generate() {
    const c = calc();
    if (c.error) return;
    if (S.days.length && S.edited && !confirm('Re-chart the plan? This replaces the camps you adjusted by hand.')) return;
    S.days = evenDays(c, TOTAL);
    S.edited = false;
    save();
    render();
    if (group.getLayers().length) map.fitBounds(group.getBounds(), { padding: [30, 30] });
  }

  /** Equal hiking days over a trail of the given length, zero days spread evenly between them (never after the last day). */
  function evenDays(c, TOTAL) {
    const restAfter = new Map();
    for (let j = 1; j <= c.R; j++) {
      const k = Math.min(Math.max(1, Math.round((c.H * j) / (c.R + 1))), Math.max(1, c.H - 1));
      restAfter.set(k, (restAfter.get(k) || 0) + 1);
    }
    const days = [];
    for (let k = 1; k <= c.H; k++) {
      days.push({ end: (TOTAL * k) / c.H });
      for (let n = 0; n < (restAfter.get(k) || 0); n++) days.push({ rest: true });
    }
    return days;
  }

  /**
   * Same camps, hiked the other way. Camp locations stay put on the ground,
   * the order reverses, zero days stay with their campsite, and each day's
   * note stays with the stretch of trail it described.
   */
  function reversePlan() {
    const { hikes, leadRest } = buildHikes();
    const H = hikes.length;
    const rests = (n) => Array.from({ length: n }, () => ({ rest: true }));
    const out = rests(hikes[H - 1].restAfter);          // zero days at the old finish = new start
    for (let j = H - 2; j >= 0; j--) {                  // old camp j becomes a new camp
      out.push({ end: TOTAL - hikes[j].end, note: hikes[j + 1].d.note });
      out.push(...rests(hikes[j].restAfter));
    }
    out.push({ end: TOTAL, note: hikes[0].d.note });    // new finish = old start terminus
    out.push(...rests(leadRest));
    out.forEach((d) => { if (!d.note) delete d.note; });
    S.edited = true;
    return out;
  }

  // ---------- Plan model ----------
  function buildHikes() {
    const hikes = [];
    let prev = 0, cal = 0, leadRest = 0;
    S.days.forEach((d, i) => {
      cal++;
      if (d.rest) { if (hikes.length) hikes[hikes.length - 1].restAfter++; else leadRest++; return; }
      hikes.push({ d, i, day: cal, start: prev, end: Math.min(d.end, TOTAL), restAfter: 0 });
      prev = d.end;
    });
    return { hikes, leadRest, totalDays: cal };
  }

  // ---------- Map rendering ----------
  let model = { hikes: [] };
  let markers = [], segs = [];

  function campIcon(h, isLast) {
    const z = h.restAfter ? `<span class="zb">+${h.restAfter}z</span>` : '';
    return L.divIcon({
      className: 'camp-icon',
      html: `<div class="camp${isLast ? ' finish' : ''}${h.restAfter ? ' has-rest' : ''}">${isLast ? '🏁' : h.day}${z}</div>`,
      iconSize: [26, 26], iconAnchor: [13, 13], popupAnchor: [0, -12]
    });
  }

  function render() {
    group.clearLayers();
    markers = []; segs = [];
    model = buildHikes();
    AZT.setPlanOverlay(S.days.length > 0);
    const { hikes } = model;

    hikes.forEach((h, k) => {
      const seg = L.polyline(sliceLL(h.start, h.end), {
        color: DAY_COLORS[k % 2], weight: 4, opacity: 1, lineCap: 'butt'
      }).addTo(group);
      seg.bindTooltip(() => `Day ${h.day} · ${r1(h.end - h.start)} mi`, { sticky: true });
      seg.on('click', (e) => { L.DomEvent.stop(e); openHike(h.d); });
      seg.on('mouseover', () => seg.setStyle({ weight: 7 }));
      seg.on('mouseout', () => seg.setStyle({ weight: 4 }));
      segs.push(seg);
    });

    if (hikes.length) {
      const startIcon = L.divIcon({
        className: 'camp-icon',
        html: `<div class="camp start">S${model.leadRest ? `<span class="zb">+${model.leadRest}z</span>` : ''}</div>`,
        iconSize: [26, 26], iconAnchor: [13, 13]
      });
      L.marker(latlngAt(0), { icon: startIcon, keyboard: false })
        .bindTooltip(`Start · ${dates.long(S.settings.startDate)} · ${S.settings.direction === 'sobo' ? 'Utah border' : 'Mexico border'}`)
        .addTo(group);
    }

    hikes.forEach((h, k) => {
      const isLast = k === hikes.length - 1;
      const m = L.marker(latlngAt(h.end), {
        icon: campIcon(h, isLast), draggable: !isLast && AZT.EDIT, autoPan: true, zIndexOffset: 500
      }).addTo(group);
      m.hike = h;
      m.bindTooltip(() => `Day ${h.day} camp · ${dates.short(dateOf(h.day))} · trail mile ${r1(trailMile(h.end))}`);
      m.bindPopup(() => campPopup(h, k), { minWidth: 250, maxWidth: 290 });
      if (!isLast && AZT.EDIT) wireDrag(m, h, k);
      markers.push(m);
    });

    renderList();
    AZT.plan?.onChange.forEach((fn) => fn());
  }

  function wireDrag(m, h, k) {
    const next = model.hikes[k + 1];
    let live = h.end;
    m.on('dragstart', () => { m.closeTooltip(); m.closePopup(); });
    m.on('drag', (e) => {
      // snap to the trail, between the previous and next camps
      const lo = h.start + 0.1, hi = next.end - 0.1;
      const r = route.nearest(e.latlng, trailMile(lo), trailMile(hi));
      live = Math.min(hi, Math.max(lo, progressOf(r.mile)));
      m.setLatLng(latlngAt(live));
      segs[k].setLatLngs(sliceLL(h.start, live));
      segs[k + 1].setLatLngs(sliceLL(live, next.end));
      m.setTooltipContent(`Day ${h.day}: ${r1(live - h.start)} mi · Day ${next.day}: ${r1(next.end - live)} mi`);
      m.openTooltip();
    });
    m.on('dragend', () => {
      h.d.end = live;
      S.edited = true;
      save();
      render();
    });
  }

  function openHike(dObj) {
    const m = markers.find((x) => x.hike.d === dObj);
    if (m) m.openPopup();
  }

  // ---------- Camp popup ----------
  function campPopup(h, k) {
    const isLast = k === model.hikes.length - 1;
    const el = document.createElement('div');
    el.className = 'camp-popup';
    const miles = h.end - h.start;
    const ele = route.elevation(trailMile(h.start), trailMile(h.end));
    const from = passageLabel(h.start + 0.01), to = passageLabel(h.end - 0.01);
    const zeros = h.restAfter
      ? `<div class="zero-note">+ ${h.restAfter} zero day${h.restAfter > 1 ? 's' : ''} here: ` +
        `${dates.short(dateOf(h.day + 1))}${h.restAfter > 1 ? ` to ${dates.short(dateOf(h.day + h.restAfter))}` : ''}</div>` : '';
    el.innerHTML = `
      <h4>Day ${h.day} · ${dates.short(dateOf(h.day))}${isLast ? ' · Finish 🏁' : ''}</h4>
      <div class="kv"><b>${r1(miles)} mi</b> today · ≈ +${ele.gain.toLocaleString()} / −${ele.loss.toLocaleString()} ft</div>
      <div class="kv muted">Trail mile ${r1(trailMile(h.start))} → ${r1(trailMile(h.end))} · ${r1(h.end)} of ${TOTAL} mi hiked</div>
      <div class="kv muted">${esc(from)}${from !== to ? ` → ${esc(to)}` : ''}</div>
      ${zeros}
      ${resupplyIn(h.start, h.end).map((s) => `<div class="kv resupply-note">${esc(AZT.resupply.line(s, dateOf(h.day)))}</div>`).join('')}
      ${AZT.EDIT ? '<textarea rows="2" placeholder="Notes for this day (camp, water, resupply…)"></textarea>'
        : (h.d.note ? `<div class="note-view">${esc(h.d.note)}</div>` : '')}
      <div class="popup-actions edit-only">
        <button class="btn" data-a="zero-add" title="Take a zero day after this day">+ Zero day</button>
        <button class="btn" data-a="zero-rm" ${h.restAfter ? '' : 'disabled'} title="Remove one zero day">− Zero day</button>
        <button class="btn" data-a="split" title="Split this day into two shorter days">Split day</button>
        <button class="btn" data-a="merge" ${isLast ? 'disabled' : ''} title="Remove this camp; the next day starts here instead">Remove camp</button>
      </div>`;
    if (!AZT.EDIT) { stopMapKeys(el); return el; }   // visitors: read-only popup
    const ta = el.querySelector('textarea');
    ta.value = h.d.note || '';
    ta.addEventListener('input', () => { h.d.note = ta.value; save(); renderList(); });
    el.querySelector('.popup-actions').addEventListener('click', (e) => {
      const a = e.target.closest('[data-a]')?.dataset.a;
      if (!a) return;
      const dObj = h.d;
      if (a === 'zero-add') S.days.splice(h.i + 1, 0, { rest: true });
      if (a === 'zero-rm' && h.restAfter) S.days.splice(h.i + 1, 1);
      if (a === 'split') S.days.splice(h.i, 0, { end: (h.start + h.end) / 2 });
      if (a === 'merge' && !isLast) {
        const next = model.hikes[k + 1].d;
        const rests = S.days.splice(h.i + 1, h.restAfter);
        S.days.splice(h.i, 1);
        S.days.splice(S.days.indexOf(next) + 1, 0, ...rests);
        if (dObj.note) next.note = [dObj.note, next.note].filter(Boolean).join('\n');
        S.edited = true; save(); render(); openHike(next);
        return;
      }
      S.edited = true; save(); render(); openHike(dObj);
    });
    stopMapKeys(el);
    return el;
  }

  // keep typing in popups from zooming/panning the map
  function stopMapKeys(el) {
    L.DomEvent.disableClickPropagation(el);
    L.DomEvent.disableScrollPropagation(el);
    L.DomEvent.on(el, 'keydown keyup keypress', L.DomEvent.stopPropagation);
  }
  AZT.stopMapKeys = stopMapKeys;

  // ---------- Sidebar day list ----------
  function renderList() {
    const list = $('dayList');
    const { hikes, totalDays, leadRest } = model;
    $('planHint').hidden = !hikes.length;
    $('sendRow').hidden = !hikes.length;
    if (!hikes.length) {
      $('planSummary').innerHTML = AZT.EDIT
        ? '<p class="muted">No days charted yet. Set your numbers above and press “Chart days on map”.</p>'
        : `<p class="muted">${esc(AZT.auth?.owner || 'The owner')} hasn’t published a day plan yet.</p>`;
      list.innerHTML = '';
      return;
    }
    const lens = hikes.map((h) => h.end - h.start);
    const maxI = lens.indexOf(Math.max(...lens)), minI = lens.indexOf(Math.min(...lens));
    const zeros = totalDays - hikes.length;
    const covered = hikes[hikes.length - 1].end;
    $('planSummary').innerHTML = `
      <div><b>${totalDays}</b> days (${hikes.length} hiking, ${zeros} zero)</div>
      <div>${dates.long(S.settings.startDate)} → <b>${dates.long(dateOf(totalDays))}</b></div>
      <div>${TOTAL} mi${route.variant !== 'main' ? ' · through Flagstaff on the <b>urban route</b> (Passage 33)' : ''}</div>
      <div><b>${r1(covered / hikes.length)}</b> mi/day avg · longest <b>${r1(lens[maxI])}</b> (day ${hikes[maxI].day}) · shortest ${r1(lens[minI])}</div>
      ${S.edited && AZT.EDIT ? '<div class="muted">Adjusted by hand. “Chart days” starts over.</div>' : ''}
      ${zeros && AZT.EDIT ? `<div class="zero-tools"><button class="btn" data-a="rm-zeros" title="Take every zero day out of the list">Remove all ${zeros} zero day${zeros > 1 ? 's' : ''}</button>
        <span class="muted">Drag a zero day in the list to move it.</span></div>` : ''}`;

    const rows = [];
    for (let z = 0; z < leadRest; z++) rows.push(restRow(z + 1, 0, null, z));
    hikes.forEach((h, k) => {
      const stops = resupplyIn(h.start, h.end);
      const rs = stops.length ? ` · ${AZT.resupply.typeOf(stops[0]).icon} ${stops.map((s) => AZT.resupply.shortName(s)).join(', ')}` : '';
      rows.push(`<li data-k="${k}" data-i="${h.i}">
        <span class="dnum" style="background:${DAY_COLORS[k % 2]}">${h.day}</span>
        <span class="dmain">${dates.short(dateOf(h.day))}<small>${esc(passageLabel(h.end - 0.01))}${esc(rs)}${h.d.note ? ` · ${esc(h.d.note.split('\n')[0])}` : ''}</small></span>
        <span class="dmi">${dayMi(h.start, h.end)} mi</span></li>`);
      for (let z = 1; z <= h.restAfter; z++) rows.push(restRow(h.day + z, h.end, k, h.i + z));
    });
    list.innerHTML = rows.join('');
  }

  /** i = the zero day's place in S.days (what dragging moves). */
  function restRow(dayNum, p, k, i) {
    return `<li class="rest" data-i="${i}" ${k != null ? `data-k="${k}"` : ''}${AZT.EDIT ? ' draggable="true" title="Drag to another place in the plan"' : ''}>
      ${AZT.EDIT ? '<span class="rs-grip" aria-hidden="true">⋮⋮</span>' : ''}
      <span class="dnum">${dayNum}</span>
      <span class="dmain">${dates.short(dateOf(dayNum))}<small>Zero day · ${esc(passageLabel(Math.max(0.01, p)))}</small></span>
      <span class="dmi">0</span>
      ${AZT.EDIT ? '<button class="rs-tool zero-x" type="button" data-a="rm-zero" title="Remove this zero day" aria-label="Remove this zero day">✕</button>' : ''}</li>`;
  }

  $('dayList').addEventListener('click', (e) => {
    const x = e.target.closest('[data-a="rm-zero"]');
    if (x) {   // the ✕ on a zero day: take just that one out
      const i = Number(x.closest('li').dataset.i);
      if (AZT.EDIT && S.days[i]?.rest) { S.days.splice(i, 1); S.edited = true; save(); render(); }
      return;
    }
    const li = e.target.closest('li[data-k]');
    if (!li) return;
    const k = Number(li.dataset.k);
    map.fitBounds(segs[k].getBounds(), { padding: [60, 60], maxZoom: 13 });
    markers[k].openPopup();
  });
  $('dayList').addEventListener('mouseover', (e) => {
    const k = e.target.closest('li[data-k]')?.dataset.k;
    segs.forEach((s, i) => s.setStyle({ weight: String(i) === k ? 8 : 4 }));
  });
  $('dayList').addEventListener('mouseleave', () => segs.forEach((s) => s.setStyle({ weight: 4 })));

  // ---------- Zero days: remove them all, or drag one to another place (Cameron's zone) ----------
  $('planSummary').addEventListener('click', (e) => {
    if (e.target.closest('[data-a]')?.dataset.a !== 'rm-zeros' || !AZT.EDIT) return;
    const n = S.days.filter((d) => d.rest).length;
    if (!n || !confirm(`Remove all ${n} zero day${n > 1 ? 's' : ''} from the list?`)) return;
    // only the list changes: the start date and the calculator's numbers are left alone
    S.days = S.days.filter((d) => !d.rest);
    S.edited = true;
    save(); render();
  });

  if (AZT.EDIT) {
    const list = $('dayList');
    let from = null;   // index in S.days of the zero day being dragged
    const clearMarks = () => list.querySelectorAll('.drop-before, .drop-after').forEach((li) => li.classList.remove('drop-before', 'drop-after'));
    const after = (li, e) => { const r = li.getBoundingClientRect(); return e.clientY > r.top + r.height / 2; };
    list.addEventListener('dragstart', (e) => {
      const li = e.target.closest?.('li.rest[draggable]');
      if (!li) return;
      from = Number(li.dataset.i);
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', 'zero day');
      li.classList.add('dragging');
    });
    list.addEventListener('dragend', () => { from = null; clearMarks(); list.querySelector('.dragging')?.classList.remove('dragging'); });
    list.addEventListener('dragover', (e) => {
      const li = e.target.closest('li[data-i]');
      if (from == null || !li) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      clearMarks();
      if (Number(li.dataset.i) !== from) li.classList.add(after(li, e) ? 'drop-after' : 'drop-before');
    });
    list.addEventListener('drop', (e) => {
      const li = e.target.closest('li[data-i]');
      if (from == null || !li) return;
      e.preventDefault();
      const target = Number(li.dataset.i);
      if (target === from || !S.days[from]?.rest) return;
      let to = target + (after(li, e) ? 1 : 0);
      const [rest] = S.days.splice(from, 1);
      if (from < to) to--;
      // a zero day after the finish would only push the end date: keep it before the last hiking day
      const lastHike = S.days.reduce((acc, d, i) => (d.rest ? acc : i), -1);
      if (to > lastHike) to = lastHike;
      S.days.splice(Math.max(0, to), 0, rest);
      S.edited = true;
      save(); render();
    });
  }

  /** Camps as GPX waypoints (used by the pins export). */
  AZT.planWaypoints = () => model.hikes.map((h) => {
    const ll = latlngAt(h.end);
    return {
      lat: ll[0], lng: ll[1],
      name: `Day ${h.day} camp`,
      desc: `${dateOf(h.day)} · ${r1(h.end - h.start)} mi · trail mile ${r1(trailMile(h.end))}${h.d.note ? ` · ${h.d.note}` : ''}`
    };
  });

  // ---------- Send to itinerary ----------
  /** Name a spot: a terminus, or a pin within ~0.3 trail miles, else just the trail mile. */
  function placeName(p, pinMiles) {
    const m = trailMile(p);
    if (m < 0.05) return 'Mexico border';
    if (m > TOTAL - 0.05) return 'Utah border';
    const near = pinMiles.filter((x) => Math.abs(x.mile - m) < 0.3).sort((a, b) => Math.abs(a.mile - m) - Math.abs(b.mile - m))[0];
    return `Mile ${r1(m)}${near ? ` · ${near.title}` : ''}`;
  }
  function passageText(p0, p1) {
    const fmt = (x) => `${Number(x.passage)} – ${x.name}`;
    const a = route.passageAt(trailMile(p1 > p0 ? p0 + 0.01 : p0)).props;
    const b = route.passageAt(trailMile(p1 > p0 ? p1 - 0.01 : p1)).props;
    return a.passage === b.passage ? fmt(a) : `${fmt(a)} → ${fmt(b)}`;
  }

  /** The day-by-day values the itinerary should show: one entry per calendar day. */
  function itineraryPayload() {
    const pinMiles = S.pins.filter((x) => x.title?.trim()).map((x) => {
      const r = route.nearest(L.latLng(x.lat, x.lng));
      return { mile: r.mile, title: x.title.trim(), off: r.distMi };
    }).filter((x) => x.off < 1);
    let prev = 0;
    const days = S.days.map((d, i) => {
      if (d.rest) {
        return { passage: passageText(prev, prev), start: placeName(prev, pinMiles),
          end: `Zero day · ${placeName(prev, pinMiles)}`, miles: '0' };
      }
      const out = { passage: passageText(prev, d.end), start: placeName(prev, pinMiles),
        end: placeName(d.end, pinMiles), miles: dayMi(prev, d.end) };
      if (d.note) out.note = d.note;
      // Resupply stops reached that day (the itinerary's Resupply column)
      const rs = AZT.resupply ? AZT.resupply.dayText(trailMile(prev), trailMile(d.end), dateOf(i + 1)) : '';
      if (rs) out.resupply = rs;
      prev = d.end;
      return out;
    });
    return { v: 1, startDate: S.settings.startDate, resupply: !!AZT.resupply?.stops.length, days };
  }

  /*
   * The days travel to the itinerary page inside the link (#map-import=...), and that
   * page merges them into its own data. Going through the link, not shared storage,
   * matters: Firefox gives every file opened from disk its own separate storage, so
   * map.html cannot write into index.html's storage there.
   */
  function sendToItinerary() {
    if (!model.hikes.length) return;
    AZT.store.flush();   // save the map before leaving the page
    location.href = 'index.html#map-import=' + encodeURIComponent(JSON.stringify(itineraryPayload()));
  }
  $('sendItin').addEventListener('click', sendToItinerary);
  AZT.itineraryPayload = itineraryPayload;

  /** Read-only view of the plan for other modules (progress tracking). */
  AZT.plan = {
    onChange: [],
    total: TOTAL,
    /** Redraw the plan (and everything listening to onChange), e.g. after a resupply stop moves. */
    refresh: () => render(),
    get hikes() { return model.hikes; },
    get totalDays() { return model.totalDays || 0; },
    trailMile, progressOf, latlngAt, sliceLL, dateOf,
    /** { morning, tonight, rest } progress for calendar day n (1-based), or null outside the plan */
    day(n) {
      if (n < 1 || n > S.days.length) return null;
      let prev = 0;
      for (let i = 0; i < n - 1; i++) if (!S.days[i].rest) prev = S.days[i].end;
      const d = S.days[n - 1];
      return { morning: prev, tonight: d.rest ? prev : d.end, rest: !!d.rest };
    }
  };

  syncForm();
  render();
};
