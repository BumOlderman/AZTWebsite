/*
 * Pins: user markers with an icon, title and description.
 * Stored in AZT.store.data.pins: [{ id, type, title, desc, lat, lng, help }]
 *   help: optional "volunteers wanted" request (js/volunteer.js)
 */
window.AZT = window.AZT || {};

AZT.PIN_TYPES = [
  { id: 'water',     icon: '💧', label: 'Water',        color: '#0284c7' },
  { id: 'resupply',  icon: '🛒', label: 'Resupply',     color: '#b45309' },
  { id: 'mail',      icon: '📦', label: 'Mail drop',    color: '#b45309' },
  { id: 'town',      icon: '🏘️', label: 'Town',         color: '#7c3aed' },
  { id: 'lodging',   icon: '🛏️', label: 'Lodging',      color: '#7c3aed' },
  { id: 'camp',      icon: '⛺', label: 'Campsite',     color: '#15803d' },
  { id: 'trailhead', icon: '🥾', label: 'Trailhead',    color: '#92400e' },
  { id: 'road',      icon: '🚗', label: 'Road / access', color: '#475569' },
  { id: 'hazard',    icon: '⚠️', label: 'Hazard',       color: '#dc2626' },
  { id: 'view',      icon: '📷', label: 'Viewpoint',    color: '#0d9488' },
  { id: 'note',      icon: '📝', label: 'Note',         color: '#334155' },
  { id: 'other',     icon: '📍', label: 'Other',        color: '#b4532a' }
];

AZT.initPins = function initPins() {
  'use strict';
  const { map, route } = AZT;
  const esc = AZT.escapeHtml;
  const S = AZT.store.data;
  const save = () => AZT.store.save();
  const $ = (id) => document.getElementById(id);
  const typeOf = (id) => AZT.PIN_TYPES.find((t) => t.id === id) || AZT.PIN_TYPES[AZT.PIN_TYPES.length - 1];
  const uid = () => Math.random().toString(36).slice(2, 10);

  const group = L.featureGroup().addTo(map);
  AZT.layerControl.addOverlay(group, 'My pins');
  const markers = new Map();   // pin.id -> marker

  const pinIcon = (pin) => {
    const t = typeOf(pin.type);
    return L.divIcon({
      className: 'pin-icon',
      html: `<div class="pin" style="--c:${t.color}"><span>${t.icon}</span></div>${AZT.volunteer.badgeHtml(pin.help)}`,
      iconSize: [30, 38], iconAnchor: [15, 38], popupAnchor: [0, -34], tooltipAnchor: [12, -22]
    });
  };
  const pinName = (pin) => pin.title?.trim() || typeOf(pin.type).label;

  // ---------- The Pins box ----------
  // The markup is in map.html (#pinsBox). Here it becomes a map control in the top-right corner,
  // under the layers button: a header that is always there, and a body that opens and closes.
  const box = $('pinsBox'), boxBody = $('pinsBody'), boxToggle = $('pinsToggle');
  const OPEN_KEY = 'azt-map-pins-open';
  const isPhone = () => window.matchMedia('(max-width: 760px)').matches;
  /** Keep the open box inside the map: its body scrolls when the list is longer than the room there is. */
  function fitBox() {
    if (boxBody.hidden) return;
    const top = box.getBoundingClientRect().top - map.getContainer().getBoundingClientRect().top;
    boxBody.style.maxHeight = Math.max(120, map.getSize().y - top - boxToggle.offsetHeight - 34) + 'px';
  }
  function setBox(open, remember = true) {
    boxBody.hidden = !open;
    box.classList.toggle('open', open);
    boxToggle.setAttribute('aria-expanded', String(open));
    if (remember) localStorage.setItem(OPEN_KEY, open ? '1' : '0');
    fitBox();
  }
  const PinsBox = L.Control.extend({
    options: { position: 'topright' },
    onAdd() {
      box.hidden = false;
      // clicks, scrolling and typing in the box are not for the map underneath
      L.DomEvent.disableClickPropagation(box);
      L.DomEvent.disableScrollPropagation(box);
      // Escape still gets out, so it can cancel "Add pin" while the button has the focus
      L.DomEvent.on(box, 'keydown keyup keypress', (e) => { if (e.key !== 'Escape') L.DomEvent.stopPropagation(e); });
      return box;
    }
  });
  new PinsBox().addTo(map);
  boxToggle.addEventListener('click', () => setBox(boxBody.hidden));
  map.on('resize', fitBox);
  setBox(localStorage.getItem(OPEN_KEY) === '1' && !isPhone(), false);   // phones start closed: the map is small there
  const setTitle = () => {
    const n = S.pins.length, k = S.paths.length;
    $('pinsTitle').textContent = adding ? 'Pins · click the map'
      : n || k ? [n && `${n} pin${n === 1 ? '' : 's'}`, k && `${k} path${k === 1 ? '' : 's'}`].filter(Boolean).join(' · ')
      : 'Pins & paths';
  };
  // for js/paths.js, which shares the box
  AZT.pinsBox = { setTitle, name: pinName, makeRoom: () => { if (isPhone()) setBox(false, false); } };

  // ---------- Add-pin mode ----------
  let adding = false;
  const stopAdding = () => setAdding(false);
  function setAdding(on) {
    adding = on;
    if (on) AZT.mapMode.begin(stopAdding); else AZT.mapMode.end(stopAdding);
    setTitle();
    if (on && isPhone()) setBox(false, false);   // phones: the open box would cover the map
    map.getContainer().classList.toggle('adding-pin', on);
    $('addPin').textContent = on ? 'Cancel' : '+ Add pin';
    $('addPin').classList.toggle('primary', !on);
    $('pinHint').textContent = on
      ? 'Click anywhere on the map to drop the pin (Esc to cancel).'
      : 'Click “Add pin”, then click the map. Drag a pin to move it, or click it to edit its icon and notes.';
  }
  $('addPin').addEventListener('click', () => setAdding(!adding));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && adding) setAdding(false); });

  map.on('click', (e) => {
    if (!adding) return;
    setAdding(false);
    const pin = { id: uid(), type: 'water', title: '', desc: '', lat: +e.latlng.lat.toFixed(6), lng: +e.latlng.lng.toFixed(6) };
    S.pins.push(pin);
    save();
    addMarker(pin);
    renderList();
    markers.get(pin.id).openPopup();
    setTimeout(() => document.querySelector('.pin-popup input')?.focus(), 50);
  });

  // ---------- Markers ----------
  function addMarker(pin) {
    const m = L.marker([pin.lat, pin.lng], { icon: pinIcon(pin), draggable: AZT.EDIT, autoPan: true, zIndexOffset: 1000 })
      .addTo(group);
    m.bindTooltip(() => esc(pinName(pin)));
    m.bindPopup(() => (AZT.EDIT ? editor(pin, m) : viewer(pin, m)), { minWidth: 240, maxWidth: 300, maxHeight: 460 });
    m.on('dragstart', () => m.closePopup());
    // paths connected to this pin (js/paths.js) follow it
    m.on('drag', () => AZT.paths?.pinMoved(pin, m.getLatLng()));
    m.on('dragend', () => {
      const ll = m.getLatLng();
      pin.lat = +ll.lat.toFixed(6); pin.lng = +ll.lng.toFixed(6);
      AZT.paths?.pinMoved(pin, pin);
      save(); renderList();
    });
    markers.set(pin.id, m);
  }

  function trailInfo(pin) {
    const r = route.nearest(L.latLng(pin.lat, pin.lng));
    const p = route.passageAt(r.mile).props;
    const where = `trail mile ${r.mile.toFixed(1)} (Passage ${Number(p.passage)}: ${p.name})`;
    return r.distMi < 0.15 ? `On the trail at ${where}` : `${r.distMi.toFixed(1)} mi from the trail · nearest ${where}`;
  }

  /** Read-only popup for visitors. */
  function viewer(pin, m) {
    const t = typeOf(pin.type);
    const el = document.createElement('div');
    el.className = 'pin-popup';
    el.innerHTML = `<h4>${t.icon} ${esc(pinName(pin))}</h4>
      ${pin.desc ? `<div class="note-view">${esc(pin.desc)}</div>` : ''}
      <div class="kv muted">${esc(t.label)} · ${esc(trailInfo(pin))}</div>`;
    const vol = AZT.volunteer.view(pin.help, { name: pinName(pin), where: `${trailInfo(pin)} (${pin.lat}, ${pin.lng})`,
      resized: () => AZT.refitPopup(m.getPopup()) });
    if (vol) el.append(vol);
    AZT.stopMapKeys(el);
    return el;
  }

  function editor(pin, m) {
    const el = document.createElement('div');
    el.className = 'pin-popup';
    el.innerHTML = `
      <div class="icon-grid">${AZT.PIN_TYPES.map((t) =>
        `<button type="button" data-type="${t.id}" title="${t.label}" class="${t.id === pin.type ? 'on' : ''}">${t.icon}</button>`).join('')}</div>
      <input type="text" placeholder="Title (e.g. Kentucky Camp)" maxlength="80">
      <textarea rows="3" placeholder="Description: water reliability, hours, phone, tips…"></textarea>
      <div class="kv muted">${esc(trailInfo(pin))}</div>
      <div class="popup-actions">
        <button class="btn primary" data-a="done">Done</button>
        <button class="btn danger" data-a="delete">Delete pin</button>
      </div>`;
    const title = el.querySelector('input'), desc = el.querySelector('textarea');
    title.value = pin.title || '';
    desc.value = pin.desc || '';
    title.addEventListener('input', () => { pin.title = title.value; save(); renderList(); });
    desc.addEventListener('input', () => { pin.desc = desc.value; save(); renderList(); });
    title.addEventListener('keydown', (e) => { if (e.key === 'Enter') m.closePopup(); });
    el.querySelector('.icon-grid').addEventListener('click', (e) => {
      const b = e.target.closest('[data-type]');
      if (!b) return;
      pin.type = b.dataset.type;
      el.querySelectorAll('.icon-grid button').forEach((x) => x.classList.toggle('on', x === b));
      m.setIcon(pinIcon(pin));
      save(); renderList();
    });
    // Volunteers wanted here?
    el.querySelector('.popup-actions').before(AZT.volunteer.admin(
      () => pin.help,
      (h) => { if (h) pin.help = h; else delete pin.help; save(); },
      () => { m.setIcon(pinIcon(pin)); renderList(); }
    ));
    el.querySelector('[data-a="done"]').addEventListener('click', () => m.closePopup());
    el.querySelector('[data-a="delete"]').addEventListener('click', () => {
      S.pins.splice(S.pins.indexOf(pin), 1);
      group.removeLayer(m);
      markers.delete(pin.id);
      AZT.paths?.pinRemoved(pin);   // its paths stay where they are, no longer connected
      save(); renderList();
    });
    AZT.stopMapKeys(el);
    return el;
  }

  // ---------- The list in the Pins box ----------
  function renderList() {
    const list = $('pinList');
    setTitle();
    AZT.paths?.renderList();   // a path's row names the pins it connects
    if (!S.pins.length) { list.innerHTML = `<li class="empty muted">No pins ${AZT.EDIT ? 'yet' : 'published yet'}.</li>`; return; }
    list.innerHTML = S.pins.map((pin) => {
      const t = typeOf(pin.type);
      return `<li data-id="${esc(pin.id)}">
        <span class="picon" style="border-color:${t.color}">${t.icon}</span>
        <span class="dmain">${esc(pinName(pin))}<small>${esc((pin.desc || t.label).split('\n')[0])}</small>
          ${AZT.volunteer.listText(pin.help) ? `<small class="vol-line ${AZT.volunteer.state(pin.help)}">${esc(AZT.volunteer.listText(pin.help))}</small>` : ''}</span></li>`;
    }).join('');
  }
  $('pinList').addEventListener('click', (e) => {
    const id = e.target.closest('li[data-id]')?.dataset.id;
    const m = id && markers.get(id);
    if (!m) return;
    if (isPhone()) setBox(false, false);   // make room for the pin's popup
    map.setView(m.getLatLng(), Math.max(map.getZoom(), 12));
    m.openPopup();
  });

  // ---------- GPX export (pins + day-plan camps + resupply stops) ----------
  $('exportGpx').addEventListener('click', () => {
    const x = (s) => String(s ?? '').replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }[c]));
    const wpts = [
      ...S.pins.map((p) => ({ lat: p.lat, lng: p.lng, name: pinName(p), desc: p.desc, type: typeOf(p.type).label })),
      ...(AZT.planWaypoints ? AZT.planWaypoints().map((w) => ({ ...w, type: 'Camp' })) : []),
      ...(AZT.resupplyWaypoints ? AZT.resupplyWaypoints() : [])
    ];
    const trks = AZT.paths ? AZT.paths.tracks() : [];   // drawn paths go out as tracks
    if (!wpts.length && !trks.length) { alert('Nothing to export yet. Add pins or chart a day plan first.'); return; }
    const gpx = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="AZT Planner" xmlns="http://www.topografix.com/GPX/1/1">
${[...wpts.map((w) => `  <wpt lat="${w.lat}" lon="${w.lng}"><name>${x(w.name)}</name>${w.desc ? `<desc>${x(w.desc)}</desc>` : ''}<type>${x(w.type)}</type></wpt>`),
    ...trks.map((t) => `  <trk><name>${x(t.name)}</name><trkseg>${t.pts.map((p) => `<trkpt lat="${p[0]}" lon="${p[1]}"/>`).join('')}</trkseg></trk>`)].join('\n')}
</gpx>
`;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([gpx], { type: 'application/gpx+xml' }));
    a.download = 'azt-waypoints.gpx';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });

  AZT.volunteer.initEmailField($('volEmail'), $('volEmailNote'));
  S.pins.forEach(addMarker);
  renderList();
};
