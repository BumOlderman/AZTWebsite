/*
 * AZT Planner — map page (base map, passages, sidebar tabs).
 * Trail geometry comes from data/azt-trail.js (window.AZT_TRAIL), generated
 * from the project's KMZ by tools/kml-to-trail-data.js.
 * The day plan (js/trip-plan.js), resupply stops (js/resupply.js), pins (js/pins.js)
 * and progress (js/progress.js) are started at the end.
 */
(() => {
  'use strict';

  const trail = window.AZT_TRAIL;
  const esc = AZT.escapeHtml;
  const COLORS = ['#e4572e', '#6d28d9'];   // alternate so passage boundaries are visible
  const ALT_COLOR = '#64748b';
  const HILITE = '#facc15';

  // ---------- Base map + layers ----------
  const map = L.map('map', { zoomControl: true, minZoom: 5, maxZoom: 18, zoomSnap: 0.25, zoomDelta: 0.5 });
  AZT.map = map;

  const baseLayers = {
    'USGS Topo': L.tileLayer('https://basemap.nationalmap.gov/arcgis/rest/services/USGSTopo/MapServer/tile/{z}/{y}/{x}', {
      maxNativeZoom: 16, maxZoom: 18,
      attribution: 'Tiles courtesy of the <a href="https://www.usgs.gov/">U.S. Geological Survey</a>'
    }),
    'OpenTopoMap': L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', {
      maxNativeZoom: 17, maxZoom: 18,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors, SRTM | &copy; <a href="https://opentopomap.org">OpenTopoMap</a> (CC-BY-SA)'
    }),
    'Satellite': L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
      maxNativeZoom: 18, maxZoom: 18,
      attribution: 'Imagery &copy; Esri, Maxar, Earthstar Geographics'
    }),
    'Streets': L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 18,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
    })
  };
  baseLayers['USGS Topo'].addTo(map);
  L.control.scale({ imperial: true, metric: true, position: 'bottomleft' }).addTo(map);

  // ---------- Sidebar tabs ----------
  document.querySelectorAll('.tabs [data-tab]').forEach((btn) => {
    btn.addEventListener('click', () => AZT.showTab(btn.dataset.tab));
  });
  AZT.showTab = (name) => {
    // a tab remembered from before that is no longer in the row (Pins is now a box on the map)
    if (!document.querySelector(`.tabs [data-tab="${name}"]`)) name = 'plan';
    document.querySelectorAll('.tabs [data-tab]').forEach((b) => b.classList.toggle('on', b.dataset.tab === name));
    document.querySelectorAll('.tab-panel').forEach((p) => { p.hidden = p.dataset.panel !== name; });
    localStorage.setItem('azt-map-tab', name);
  };
  AZT.showTab(localStorage.getItem('azt-map-tab') || 'plan');

  // Phones (see the max-width: 760px rules in css/style.css): the tabs sit in a panel under
  // the map. It folds down to just the tab row, and folds by itself when you pick something
  // from a list so the map has room to show it.
  const sidebar = document.querySelector('.map-sidebar');
  const sheetToggle = document.getElementById('sheetToggle');
  const isPhone = () => window.matchMedia('(max-width: 760px)').matches;
  function setSheet(open) {
    sidebar.classList.toggle('collapsed', !open);
    sheetToggle.textContent = open ? '▾' : '▴';
    sheetToggle.setAttribute('aria-expanded', String(open));
    map.invalidateSize({ animate: false });
  }
  /** Phones: fold the panel away so the map (and a popup on it) gets the whole screen. */
  AZT.focusMap = () => { if (isPhone() && !sidebar.classList.contains('collapsed')) setSheet(false); };
  /**
   * A popup's content grew (a form opened): size it again and pan so it is all on screen.
   * popup.update() can't be used: it would rebuild the content and lose what was typed.
   * These are Leaflet 1.9 internals; the page loads exactly 1.9.4.
   */
  AZT.refitPopup = (popup) => {
    AZT.focusMap();
    if (!popup || !popup.isOpen()) return;
    popup._updateLayout?.();
    popup._updatePosition?.();
    popup._adjustPan?.();
  };
  // Phones: the map's own buttons would sit on top of an open popup
  map.on('popupopen', () => map.getContainer().classList.add('popup-open'));
  map.on('popupclose', () => map.getContainer().classList.remove('popup-open'));
  sheetToggle.addEventListener('click', () => setSheet(sidebar.classList.contains('collapsed')));
  document.querySelectorAll('.tabs [data-tab]').forEach((btn) => btn.addEventListener('click', () => {
    if (sidebar.classList.contains('collapsed')) setSheet(true);
  }));
  // capture: runs before the list's own handler, so the map is already full size when that zooms to the item
  sidebar.addEventListener('click', (e) => {
    if (isPhone() && e.target.closest('.tab-panel li') && !e.target.closest('button, form')) setSheet(false);
  }, true);
  window.addEventListener('resize', () => { if (!isPhone() && sidebar.classList.contains('collapsed')) setSheet(true); });

  if (!trail) {
    document.getElementById('trailStats').textContent = 'Trail data not found (data/azt-trail.js).';
    map.setView([34.2, -111.6], 7);
    L.control.layers(baseLayers).addTo(map);
    return;
  }

  // ---------- Route ----------
  // The line the day plan follows: the main line, or with the Flagstaff urban route meshed in
  const route = AZT.route = AZT.buildRoute(trail, AZT.store.data.settings.route);
  AZT.resupply?.setup(route, AZT.store.data.resupply);
  const onAlt = route.variant !== 'main';
  /** Is this passage left out of the route in use? */
  const off = (p) => (onAlt ? route.replaces.includes(p.passage) || (p.alternate && p.passage !== route.variant) : !!p.alternate);
  const routeNote = (p) => {
    if (p.alternate && !off(p)) return 'alternate, chosen as your route';
    if (p.alternate) return `alternate to Passage ${Number(p.alternateTo)}`;
    return off(p) ? `main route, replaced by Passage ${Number(route.variant)} on your route` : '';
  };

  // ---------- Passages ----------
  const lineSets = (g) => (g.type === 'LineString' ? [g.coordinates] : g.coordinates);
  const passageLayers = [];
  const trailGroup = L.featureGroup().addTo(map);
  const boundaryGroup = L.featureGroup().addTo(map);
  let selected = null;
  let planOverlay = false;   // when a day plan is shown, passages become a wide pale "halo"

  const baseStyle = (layer) => {
    const p = layer.props;
    if (planOverlay) return { weight: 10, opacity: 0.35, color: p.color };
    return { weight: off(p) ? 3 : 4, opacity: 0.95, color: p.color };
  };

  let mainIndex = 0;
  trail.features.forEach((f) => {
    const p = f.properties;
    const latlngs = lineSets(f.geometry).map((line) => line.map(([lon, lat]) => [lat, lon]));
    const elev = lineSets(f.geometry).flat().map((c) => c[2]).filter((e) => e > 0);
    p.minEle = elev.length ? Math.min(...elev) : null;
    p.maxEle = elev.length ? Math.max(...elev) : null;
    p.color = off(p) ? ALT_COLOR : COLORS[mainIndex++ % 2];

    // Wide transparent line underneath makes the thin trail easy to hover/click
    const hit = L.polyline(latlngs, { color: '#000', opacity: 0, weight: 16 });
    const line = L.polyline(latlngs, { lineCap: 'round', dashArray: off(p) ? '6 8' : null });
    const layer = L.featureGroup([hit, line]).addTo(trailGroup);
    layer.line = line;
    layer.props = p;
    line.setStyle(baseStyle(layer));

    const label = `Passage ${Number(p.passage)}: ${esc(p.name)}${routeNote(p) ? ` (${routeNote(p)})` : ''}`;
    layer.bindTooltip(label, { sticky: true });
    layer.bindPopup(popupHtml(p));
    layer.on('mouseover', () => highlight(layer, true));
    layer.on('mouseout', () => highlight(layer, false));
    layer.on('click', () => select(layer, false));
    passageLayers.push(layer);

    if (off(p)) return;
    const first = latlngs[0][0];
    boundaryGroup.addLayer(L.circleMarker(first, boundaryStyle()).bindTooltip(
      Number(p.passage) === 1 ? 'Southern terminus: Mexico border' : `Start of Passage ${Number(p.passage)}`));
  });
  {
    const lastMain = passageLayers.filter((l) => !l.props.alternate).pop();
    const ll = lastMain.line.getLatLngs();
    const lastLine = Array.isArray(ll[0]) ? ll[ll.length - 1] : ll;
    boundaryGroup.addLayer(L.circleMarker(lastLine[lastLine.length - 1], boundaryStyle())
      .bindTooltip('Northern terminus: Utah border'));
  }

  function boundaryStyle() {
    return { radius: 4, color: '#2b2622', weight: 1.5, fillColor: '#fff', fillOpacity: 1 };
  }

  function popupHtml(p) {
    const ele = p.minEle != null
      ? `<br>Elevation: ${p.minEle.toLocaleString()}–${p.maxEle.toLocaleString()} ft` : '';
    const note = routeNote(p);
    const alt = note ? `<br><i>${note[0].toUpperCase()}${note.slice(1)}${off(p) ? ' (not used by the day plan)' : ''}</i>` : '';
    const link = p.link ? `<br><a href="${encodeURI(p.link)}" target="_blank" rel="noopener">Passage page on aztrail.org ↗</a>` : '';
    return `<h4>Passage ${Number(p.passage)}: ${esc(p.name)}</h4>${p.miles ?? '?'} miles${ele}${alt}${link}`;
  }

  function highlight(layer, on) {
    if (layer === selected) return;
    const s = baseStyle(layer);
    layer.line.setStyle(on ? { ...s, weight: s.weight + 3 } : s);
    listItem(layer)?.classList.toggle('active', on);
  }

  function select(layer, zoom) {
    if (selected && selected !== layer) {
      selected.line.setStyle(baseStyle(selected));
      listItem(selected)?.classList.remove('active');
    }
    selected = layer;
    layer.line.setStyle({ ...baseStyle(layer), color: HILITE, opacity: 0.9 });
    const li = listItem(layer);
    li?.classList.add('active');
    li?.scrollIntoView({ block: 'nearest' });
    // From the sidebar: zoom to it and open its popup. From a map click, Leaflet
    // has already opened the popup where the user clicked.
    if (zoom) {
      map.fitBounds(layer.getBounds(), { padding: [40, 40] });
      layer.openPopup(layer.getBounds().getCenter());
    }
  }

  map.on('popupclose', (e) => {
    if (!selected || e.popup !== selected.getPopup()) return;
    selected.line.setStyle(baseStyle(selected));
    listItem(selected)?.classList.remove('active');
    selected = null;
  });

  /** Called by the day plan: show passages as a pale halo under the day segments. */
  AZT.setPlanOverlay = (on) => {
    planOverlay = on;
    passageLayers.forEach((l) => { if (l !== selected) l.line.setStyle(baseStyle(l)); });
  };

  map.fitBounds(trailGroup.getBounds(), { padding: [20, 20] });

  AZT.layerControl = L.control.layers(baseLayers,
    { 'Trail passages': trailGroup, 'Passage boundaries': boundaryGroup }, { collapsed: true }).addTo(map);

  // ---------- Extra map buttons ----------
  const ButtonBar = L.Control.extend({
    options: { position: 'topleft' },
    onAdd() {
      const bar = L.DomUtil.create('div', 'leaflet-bar');
      const add = (label, title, fn) => {
        const b = L.DomUtil.create('button', 'map-btn', bar);
        b.innerHTML = label;
        b.title = title;
        b.setAttribute('aria-label', title);
        L.DomEvent.on(b, 'click', (e) => { L.DomEvent.stop(e); fn(); });
      };
      add('⤢', 'Zoom to whole trail', () => map.fitBounds(trailGroup.getBounds(), { padding: [20, 20] }));
      add('◎', 'Show my location', () => map.locate({ setView: true, maxZoom: 13 }));
      add('📏', 'Measure a distance along the trail or a path', () => AZT.measure?.toggle());
      add('⛶', 'Full screen', () => {
        const el = document.getElementById('map');
        if (document.fullscreenElement) document.exitFullscreen(); else el.requestFullscreen?.();
      });
      L.DomEvent.disableClickPropagation(bar);
      return bar;
    }
  });
  new ButtonBar().addTo(map);
  document.addEventListener('fullscreenchange', () => setTimeout(() => map.invalidateSize(), 100));

  let locMarker = null;
  map.on('locationfound', (e) => {
    if (locMarker) map.removeLayer(locMarker);
    locMarker = L.circleMarker(e.latlng, { radius: 7, color: '#fff', weight: 2, fillColor: '#2f6fdf', fillOpacity: 1 })
      .addTo(map).bindTooltip('You are here');
  });
  map.on('locationerror', () => alert('Could not get your location.'));

  // Cursor coordinates readout
  const MousePos = L.Control.extend({
    options: { position: 'bottomright' },
    onAdd() { this._div = L.DomUtil.create('div', 'map-mouse-pos'); return this._div; }
  });
  const mousePos = new MousePos().addTo(map);
  map.on('mousemove', (e) => { mousePos._div.textContent = `${e.latlng.lat.toFixed(5)}, ${e.latlng.lng.toFixed(5)}`; });
  map.on('mouseout', () => { mousePos._div.textContent = ''; });

  // ---------- Passages tab ----------
  const list = document.getElementById('passageList');
  document.getElementById('trailStats').textContent =
    `${trail.features.filter((f) => !off(f.properties)).length} passages · ` +
    `${route.total.toLocaleString()} miles · Mexico to Utah ` +
    (onAlt ? '(via the Flagstaff urban route)' : '(+ Flagstaff alternate)');

  passageLayers.forEach((layer) => {
    const p = layer.props;
    const li = document.createElement('li');
    li.dataset.passage = p.passage;
    li.innerHTML = `<span class="pnum" style="background:${p.color}">${Number(p.passage)}</span>
      <span class="pname"></span><span class="pmi">${p.miles ?? ''} mi</span>`;
    li.querySelector('.pname').textContent = p.name + (off(p) ? (p.alternate ? ' (alt.)' : ' (not on your route)') : (p.alternate ? ' (alt., your route)' : ''));
    li.addEventListener('click', () => select(layer, true));
    li.addEventListener('mouseenter', () => highlight(layer, true));
    li.addEventListener('mouseleave', () => highlight(layer, false));
    list.append(li);
  });

  function listItem(layer) { return list.querySelector(`li[data-passage="${layer.props.passage}"]`); }

  document.getElementById('passageFilter').addEventListener('input', (e) => {
    const q = e.target.value.trim().toLowerCase();
    list.querySelectorAll('li').forEach((li) => {
      const text = li.textContent.toLowerCase();
      li.hidden = q && !text.includes(q) && Number(li.dataset.passage) !== Number(q);
    });
  });

  // ---------- Jobs that take over clicks on the map ----------
  // Add pin, add stop, pick a position, draw a path, measure: only one at a time.
  // A job calls begin(off) when it starts, where off() stops it, and end(off) when it stops.
  let modeOff = null;
  AZT.mapMode = {
    begin(off) { const prev = modeOff; modeOff = null; if (prev && prev !== off) prev(); modeOff = off; },
    end(off) { if (modeOff === off) modeOff = null; }
  };

  // A strip along the bottom of the map that says what a job wants next, with its buttons
  // (drawing a path, measuring). It is inside the map, so it is there in full screen too.
  const toolEl = L.DomUtil.create('div', 'map-tool', map.getContainer());
  toolEl.hidden = true;
  toolEl.setAttribute('role', 'status');
  L.DomEvent.disableClickPropagation(toolEl);
  L.DomEvent.disableScrollPropagation(toolEl);
  AZT.mapTool = {
    /** buttons: [{ label, primary, fn }] */
    show(html, buttons = []) {
      toolEl.innerHTML = '<div class="map-tool-text"></div><div class="map-tool-btns"></div>';
      toolEl.hidden = false;
      this.text(html);
      buttons.forEach((b) => {
        const el = L.DomUtil.create('button', `btn${b.primary ? ' primary' : ''}`, toolEl.lastChild);
        el.type = 'button';
        el.textContent = b.label;
        el.addEventListener('click', b.fn);
      });
    },
    text(html) { const t = toolEl.querySelector('.map-tool-text'); if (t) t.innerHTML = html; },
    hide() { toolEl.hidden = true; toolEl.innerHTML = ''; }
  };

  // ---------- Feature modules ----------
  AZT.initTripPlan();
  AZT.initResupply();
  AZT.initPins();
  AZT.initPaths();
  AZT.initProgress();
  AZT.initMeasure();

  // Links from other pages: map.html#at=<lat>,<lng> opens the map at that spot
  const at = location.hash.match(/^#at=(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/);
  if (at) map.setView([Number(at[1]), Number(at[2])], 13, { animate: false });
})();
