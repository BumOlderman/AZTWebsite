/*
 * Progress tracking: where am I on the trail, and how am I doing against the plan?
 *
 * Stored in AZT.store.data.progress:
 *   current:  latest position { lat, lng, mile, off, accuracy, source: 'gps'|'live'|'map'|'manual', time }
 *   checkins: history of saved positions (same shape)
 *   live:     whether live GPS tracking is switched on
 *
 * "mile" is the official trail mile from the Mexico border of the nearest
 * point on the trail; "off" is how far (miles) the position was from it.
 */
window.AZT = window.AZT || {};
AZT.initProgress = function initProgress() {
  'use strict';
  const { map, route, dates } = AZT;
  const esc = AZT.escapeHtml;
  const S = AZT.store.data;
  const P = AZT.plan;
  const save = () => AZT.store.save();
  const $ = (id) => document.getElementById(id);
  const TOTAL = route.total;
  const r1 = (n) => (Math.round(n * 10) / 10).toFixed(1);
  const OWNER = AZT.auth?.owner || 'The hiker';

  map.createPane('progressPane');
  map.getPane('progressPane').style.zIndex = 450;   // above trail + day plan lines, below markers
  const group = L.featureGroup().addTo(map);
  AZT.layerControl.addOverlay(group, 'My progress');

  const youIcon = L.divIcon({
    className: 'you-icon',
    html: '<div class="you"><span class="pulse"></span><span class="face">🥾</span></div>',
    iconSize: [36, 36], iconAnchor: [18, 18], tooltipAnchor: [16, 0]
  });

  // ---------- Recording positions ----------
  function fixFrom(latlng, source, accuracy) {
    const r = route.nearest(latlng);
    const onTrail = source === 'map' || source === 'manual';   // a picked spot means "here on the trail"
    return {
      lat: +(onTrail ? r.point[0] : latlng.lat).toFixed(6),
      lng: +(onTrail ? r.point[1] : latlng.lng).toFixed(6),
      mile: +r.mile.toFixed(2),
      off: onTrail ? 0 : +r.distMi.toFixed(2),
      accuracy: accuracy ? Math.round(accuracy) : null,
      source,
      time: Date.now()
    };
  }

  function setCurrent(fix, record, zoom) {
    S.progress.current = fix;
    if (record) S.progress.checkins.push(fix);
    save();
    render();
    if (zoom) map.setView([fix.lat, fix.lng], Math.max(map.getZoom(), 12));
  }

  const msg = (html, warn) => { $('progMsg').innerHTML = warn ? `<span class="warn">${html}</span>` : html; };

  function geoError(err) {
    const why = {
      1: 'Location permission was denied. Allow location for this site in your browser settings.',
      2: 'Your position is unavailable right now. Try again with a clearer view of the sky.',
      3: 'Getting your position took too long. Try again.'
    }[err.code] || err.message;
    msg(why, true);
  }

  $('checkIn').addEventListener('click', () => {
    if (!navigator.geolocation) { msg('This browser can’t share its location. Enter a trail mile instead.', true); return; }
    msg('Getting your GPS position…');
    navigator.geolocation.getCurrentPosition((pos) => {
      const fix = fixFrom(L.latLng(pos.coords.latitude, pos.coords.longitude), 'gps', pos.coords.accuracy);
      setCurrent(fix, true, true);
      // GPS check-ins show on the Feed page by themselves (js/feed.js reads this history), and can open sealed messages there
      msg((fix.off > 0.25
        ? `Checked in. You’re ${r1(fix.off)} mi from the trail, so progress uses the nearest trail point.`
        : 'Checked in.') + ' It’s on the <a href="feed.html">Feed</a> too.' +
        (justOpened ? ` 🔓 ${justOpened} sealed message${justOpened > 1 ? 's' : ''} opened: see your <a href="messages.html">Inbox</a>.` : ''));
      justOpened = 0;
    }, geoError, { enableHighAccuracy: true, timeout: 20000, maximumAge: 60000 });
  });

  $('progSetMile').addEventListener('click', () => {
    const m = Number($('progMile').value);
    if ($('progMile').value === '' || !(m >= 0 && m <= TOTAL)) { msg(`Enter a trail mile between 0 and ${TOTAL}.`, true); return; }
    const pt = route.pointAt(m);
    setCurrent({ ...fixFrom(L.latLng(pt[0], pt[1]), 'manual'), mile: m }, true, true);
    $('progMile').value = '';
    msg(`Position set to trail mile ${r1(m)}.`);
  });

  // Pick on map
  let picking = false;
  const stopPicking = () => setPicking(false);
  function setPicking(on) {
    picking = on;
    if (on) AZT.mapMode.begin(stopPicking); else AZT.mapMode.end(stopPicking);
    map.getContainer().classList.toggle('adding-pin', on);
    $('progPick').textContent = on ? 'Cancel' : 'Pick on map';
    if (on) msg('Click your location on the map. It snaps to the nearest point on the trail.');
  }
  $('progPick').addEventListener('click', () => setPicking(!picking));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && picking) { setPicking(false); msg(''); } });
  map.on('click', (e) => {
    if (!picking) return;
    setPicking(false);
    const fix = fixFrom(e.latlng, 'map');
    setCurrent(fix, true, false);
    msg(`Position set to trail mile ${r1(fix.mile)}.`);
  });

  // Live tracking
  let watchId = null;
  function setLive(on) {
    S.progress.live = on;
    $('progLive').checked = on;
    save();
    if (watchId != null) { navigator.geolocation.clearWatch(watchId); watchId = null; }
    if (!on) return;
    if (!navigator.geolocation) { msg('This browser can’t share its location.', true); setLive(false); return; }
    msg('Live tracking on. Your marker follows your GPS while this page is open.');
    watchId = navigator.geolocation.watchPosition((pos) => {
      const fix = fixFrom(L.latLng(pos.coords.latitude, pos.coords.longitude), 'live', pos.coords.accuracy);
      // keep a breadcrumb every hour, or after moving a mile along the trail
      const last = S.progress.checkins[S.progress.checkins.length - 1];
      const record = !last || fix.time - last.time > 3600e3 || Math.abs(fix.mile - last.mile) >= 1;
      setCurrent(fix, record, false);
    }, (err) => { geoError(err); if (err.code === 1) setLive(false); },
    { enableHighAccuracy: true, maximumAge: 30000, timeout: 60000 });
  }
  $('progLive').addEventListener('change', (e) => setLive(e.target.checked));

  $('progClear').addEventListener('click', () => {
    if (!S.progress.checkins.length && !S.progress.current) return;
    if (!confirm('Clear your current position and all check-ins?')) return;
    S.progress.checkins = [];
    S.progress.current = null;
    save(); render(); msg('');
  });

  $('checkinList').addEventListener('click', (e) => {
    const del = AZT.EDIT && e.target.closest('[data-del]');
    const li = e.target.closest('li[data-i]');
    if (!li) return;
    const i = Number(li.dataset.i);
    const c = S.progress.checkins[i];
    if (del) {
      S.progress.checkins.splice(i, 1);
      if (S.progress.current && S.progress.current.time === c.time) {
        S.progress.current = S.progress.checkins[S.progress.checkins.length - 1] || null;
      }
      save(); render();
      return;
    }
    map.setView([c.lat, c.lng], Math.max(map.getZoom(), 12));
  });

  // ---------- Status vs. plan ----------
  function ago(t) {
    const m = Math.round((Date.now() - t) / 60000);
    if (m < 1) return 'just now';
    if (m < 60) return `${m} min ago`;
    const h = Math.round(m / 60);
    if (h < 36) return `${h} hr ago`;
    return new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  }
  const SOURCE = { gps: 'GPS check-in', live: 'live GPS', map: 'picked on map', manual: 'entered mile' };

  /** Compare progress p (miles hiked) with the plan for today. */
  function planCompare(p) {
    const n = P.totalDays;
    if (!P.hikes.length) return { html: '<div class="muted">Chart a day plan to compare your progress against it.</div>' };
    const dayNum = dates.diff(S.settings.startDate, dates.today()) + 1;
    if (dayNum < 1) {
      return { html: `<div>Your hike starts ${dates.long(S.settings.startDate)} (in ${1 - dayNum} day${dayNum === 0 ? '' : 's'}).</div>` };
    }
    const lines = [];
    let tick = null;
    if (dayNum > n) {
      lines.push(`<div>The plan finished on ${dates.long(P.dateOf(n))}.</div>`);
    } else {
      const d = P.day(dayNum);
      tick = d.tonight;
      lines.push(`<div><b>Day ${dayNum}</b> of ${n} · ${dates.short(dates.today())}${d.rest ? ' · planned zero day' : ''}</div>`);
      let cls, text;
      if (p >= d.tonight + 0.05) { cls = 'ahead'; text = `${r1(p - d.tonight)} mi ahead of plan`; }
      else if (p < d.morning - 0.05) { cls = 'behind'; text = `${r1(d.morning - p)} mi behind plan`; }
      else { cls = 'ontrack'; text = d.rest ? 'On plan (zero day)' : `On track · ${r1(d.tonight - p)} mi to tonight’s camp`; }
      lines.push(`<div class="pace ${cls}">${text}</div>`);
      lines.push(`<div class="muted">Tonight’s planned camp: trail mile ${r1(P.trailMile(d.tonight))}</div>`);
    }
    // Projection at the current pace (zero days included)
    const pace = p / dayNum;
    if (p > 0.5 && p < TOTAL - 0.05) {
      const finish = dates.addDays(dates.today(), Math.ceil((TOTAL - p) / pace));
      lines.push(`<div class="muted">At ${r1(pace)} mi/day so far, you’d finish around <b>${dates.long(finish)}</b> (plan: ${dates.long(P.dateOf(n))}).</div>`);
    }
    return { html: lines.join(''), tick };
  }

  function renderStatus() {
    const cur = S.progress.current;
    const bar = $('progBar');
    if (!cur) {
      $('progStatus').innerHTML = AZT.EDIT
        ? '<div class="big">No position yet</div><div class="muted">Check in with GPS, enter the trail mile you’re at, or pick your spot on the map.</div>'
        : `<div class="big">No position yet</div><div class="muted">${esc(OWNER)} hasn’t published a position yet.</div>`;
      bar.querySelector('.fill').style.width = '0';
      bar.querySelector('.tick').hidden = true;
      return;
    }
    const p = P.progressOf(cur.mile);
    const pct = Math.max(0, Math.min(100, (p / TOTAL) * 100));
    const cmp = planCompare(p);
    $('progStatus').innerHTML = `
      <div class="big">Trail mile ${r1(cur.mile)}</div>
      <div><b>${r1(p)}</b> mi hiked · <b>${r1(TOTAL - p)}</b> to go · ${pct.toFixed(0)}%</div>
      <div class="muted">${esc(passageName(cur.mile))}</div>
      <div class="muted">Updated ${ago(cur.time)} · ${SOURCE[cur.source] || cur.source}${cur.accuracy ? ` (±${cur.accuracy} m)` : ''}${cur.off > 0.25 ? ` · ${r1(cur.off)} mi off trail` : ''}</div>
      <div class="cmp">${cmp.html}</div>`;
    bar.querySelector('.fill').style.width = pct + '%';
    const tick = bar.querySelector('.tick');
    tick.hidden = cmp.tick == null;
    if (cmp.tick != null) tick.style.left = (cmp.tick / TOTAL) * 100 + '%';
  }

  function passageName(mile) {
    const x = route.passageAt(mile).props;
    return `Passage ${Number(x.passage)}: ${x.name}`;
  }

  function renderList() {
    const list = $('checkinList');
    const cs = S.progress.checkins;
    if (!cs.length) { list.innerHTML = '<li class="empty muted">No check-ins yet.</li>'; return; }
    list.innerHTML = cs.map((c, i) => ({ c, i })).reverse().map(({ c, i }) => `
      <li data-i="${i}">
        <span class="dnum ci">${i + 1}</span>
        <span class="dmain">Mile ${r1(c.mile)}<small>${new Date(c.time).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })} · ${SOURCE[c.source] || c.source}</small></span>
        ${AZT.EDIT ? '<button class="menu-btn" data-del title="Delete this check-in">✕</button>' : ''}
      </li>`).join('');
  }

  // ---------- Map ----------
  // Sealed messages in the inbox open when a check-in reaches their passage (js/inbox-store.js)
  let justOpened = 0;
  function openSealed() {
    if (!AZT.EDIT || !AZT.inbox) return;
    const n = AZT.inbox.sync();
    if (n) { justOpened += n; AZT.auth.refreshInboxBadge?.(); }
  }

  function render() {
    openSealed();
    group.clearLayers();
    const cur = S.progress.current;

    S.progress.checkins.forEach((c, i) => {
      L.circleMarker([c.lat, c.lng], {
        radius: 4, color: '#fff', weight: 1.5, fillColor: '#16a34a', fillOpacity: 1, pane: 'progressPane'
      }).bindTooltip(`Check-in ${i + 1} · mile ${r1(c.mile)} · ${new Date(c.time).toLocaleString()}`).addTo(group);
    });

    if (cur) {
      const p = P.progressOf(cur.mile);
      if (p > 0.01) {
        L.polyline(P.sliceLL(0, p), { color: '#16a34a', weight: 6, opacity: 0.85, pane: 'progressPane', interactive: false })
          .addTo(group);
      }
      const onTrail = route.pointAt(cur.mile);
      if (cur.off > 0.05) {
        L.polyline([[cur.lat, cur.lng], [onTrail[0], onTrail[1]]], {
          color: '#16a34a', weight: 2, dashArray: '4 5', pane: 'progressPane', interactive: false
        }).addTo(group);
      }
      if (cur.accuracy && cur.accuracy > 15) {
        L.circle([cur.lat, cur.lng], { radius: cur.accuracy, color: '#2f6fdf', weight: 1, fillOpacity: 0.08, interactive: false }).addTo(group);
      }
      L.marker([cur.lat, cur.lng], { icon: youIcon, zIndexOffset: 2000, keyboard: false })
        .bindTooltip(() => `<b>${AZT.EDIT ? 'You are here' : `${esc(OWNER)} is here`}</b><br>Trail mile ${r1(cur.mile)} · ${ago(cur.time)}`)
        .on('click', () => AZT.showTab('progress'))
        .addTo(group);
    }
    renderStatus();
    renderList();
  }

  P.onChange.push(render);                    // plan/direction changes affect the comparison
  setInterval(renderStatus, 60000);           // keep "x min ago" and today's day number fresh
  render();
  if (AZT.EDIT && S.progress.live) setLive(true);
};
