/*
 * Paths: lines drawn by hand on the map, e.g. a side trail from the AZT to a spring or a town.
 * Stored in AZT.store.data.paths: [{ id, name, color, pts: [[lat, lng, link?]] }]
 *   link (optional, on any point): what that point is connected to
 *     'pin:<pin id>'  a pin (js/pins.js). The point sits on the pin and follows it when the pin is dragged.
 *     'trail'         the trail. The point sits on the trail line.
 * A point gets its link by being clicked or dropped on a pin or on the trail. The measuring tool
 * (js/measure.js) uses the links to measure from one line onto another.
 *
 * The list and the "Draw path" button are in the Pins box (map.html #pinsBox).
 */
window.AZT = window.AZT || {};

AZT.initPaths = function initPaths() {
  'use strict';
  const { map, route } = AZT;
  const esc = AZT.escapeHtml;
  const S = AZT.store.data;
  const save = () => AZT.store.save();
  const $ = (id) => document.getElementById(id);
  const uid = () => Math.random().toString(36).slice(2, 10);
  const COLORS = ['#0f766e', '#2563eb', '#7c3aed', '#db2777', '#b45309', '#1f2937'];
  const MI = 1609.344;   // metres in a mile
  const PIN_PX = 16, TRAIL_PX = 12;   // how close (on screen) a click has to be to connect

  const r6 = (n) => +Number(n).toFixed(6);
  const ll = (p) => L.latLng(p[0], p[1]);
  const lengthOf = (path) => path.pts.reduce((s, p, i) => (i ? s + ll(path.pts[i - 1]).distanceTo(ll(p)) / MI : 0), 0);
  const fmt = (mi) => (mi < 10 ? mi.toFixed(2) : mi.toFixed(1));
  const nameOf = (path) => path.name?.trim() || 'Path';
  const colorOf = (path) => (COLORS.includes(path.color) ? path.color : COLORS[0]);
  const pinOf = (link) => (typeof link === 'string' && link.startsWith('pin:') ? S.pins.find((p) => p.id === link.slice(4)) : null);

  // drop anything that is not a usable path (a hand-edited data file, say)
  for (let i = S.paths.length - 1; i >= 0; i--) {
    const p = S.paths[i];
    if (!p || !Array.isArray(p.pts) || p.pts.length < 2 || p.pts.some((q) => !Array.isArray(q) || !Number.isFinite(q[0]) || !Number.isFinite(q[1]))) S.paths.splice(i, 1);
    else if (!p.id) p.id = uid();
  }

  /** What a path is connected to, as words: pin names and "the trail at mile …". */
  function connections(path) {
    const out = [];
    path.pts.forEach((p) => {
      let label = null;
      if (p[2] === 'trail') label = `the trail at mile ${route.nearest(ll(p)).mile.toFixed(1)}`;
      else { const pin = pinOf(p[2]); if (pin) label = AZT.pinsBox.name(pin); }
      if (label && !out.includes(label)) out.push(label);
    });
    return out;
  }

  /**
   * Where a click or a dropped point really goes: onto a pin if it is on one, else onto the
   * trail if it is close to it, else where it is. Returns [lat, lng, link?].
   */
  function snap(latlng) {
    const cp = map.latLngToContainerPoint(latlng);
    let pin = null, best = Infinity;
    S.pins.forEach((p) => {
      const tip = map.latLngToContainerPoint([p.lat, p.lng]);   // the pin's point; its round head is above it
      const dx = Math.abs(cp.x - tip.x), dy = cp.y - tip.y;
      const d = dx <= PIN_PX && dy >= -40 && dy <= 8 ? Math.hypot(dx, dy + 16) : Infinity;
      if (d < best) { best = d; pin = p; }
    });
    if (pin) return [pin.lat, pin.lng, `pin:${pin.id}`];
    const r = route.nearest(latlng);
    if (cp.distanceTo(map.latLngToContainerPoint([r.point[0], r.point[1]])) <= TRAIL_PX) return [r6(r.point[0]), r6(r.point[1]), 'trail'];
    return [r6(latlng.lat), r6(latlng.lng)];
  }
  const linkWord = (p) => (p[2] === 'trail' ? 'the trail' : pinOf(p[2]) ? AZT.pinsBox.name(pinOf(p[2])) : '');

  // ---------- Lines on the map ----------
  const group = L.featureGroup().addTo(map);
  AZT.layerControl.addOverlay(group, 'My paths');
  const layers = new Map();   // path.id -> { layer, parts: [casing, hit, line] }
  const lineStyle = (path) => ({ color: colorOf(path), weight: 3.5, dashArray: '8 6', lineCap: 'round' });

  function addLayer(path) {
    const pts = path.pts.map((p) => [p[0], p[1]]);
    const casing = L.polyline(pts, { color: '#fff', weight: 7, opacity: 0.9, interactive: false });
    const hit = L.polyline(pts, { color: '#000', opacity: 0, weight: 16 });   // wide and invisible: easy to hover and click
    const line = L.polyline(pts, lineStyle(path));
    const layer = L.featureGroup([casing, hit, line]).addTo(group);
    layer.bindTooltip(() => `${esc(nameOf(path))} · ${fmt(lengthOf(path))} mi`, { sticky: true });
    layer.bindPopup(() => (AZT.EDIT ? editor(path) : viewer(path)), { minWidth: 240, maxWidth: 300 });
    layers.set(path.id, { layer, parts: [casing, hit, line] });
  }
  function redraw(path) {
    const l = layers.get(path.id);
    if (!l) return;
    const pts = path.pts.map((p) => [p[0], p[1]]);
    l.parts.forEach((part) => part.setLatLngs(pts));
    l.parts[2].setStyle(lineStyle(path));
  }
  function removePath(path) {
    const l = layers.get(path.id);
    if (l) group.removeLayer(l.layer);
    layers.delete(path.id);
    S.paths.splice(S.paths.indexOf(path), 1);
    save(); renderList(); AZT.pinsBox.setTitle();
  }
  function openPath(path) {
    const l = layers.get(path.id);
    if (!l) return;
    map.fitBounds(l.parts[2].getBounds(), { padding: [60, 60], maxZoom: 15 });
    l.layer.openPopup(ll(path.pts[Math.floor(path.pts.length / 2)]));
  }

  // ---------- Popups ----------
  const infoHtml = (path) => {
    const c = connections(path);
    return `${fmt(lengthOf(path))} mi${c.length ? ` · connects ${esc(c.join(' and '))}` : ''}`;
  };

  /** Read-only popup for visitors. */
  function viewer(path) {
    const el = document.createElement('div');
    el.className = 'pin-popup';
    el.innerHTML = `<h4>${esc(nameOf(path))}</h4><div class="kv muted">Path · ${infoHtml(path)}</div>`;
    return el;
  }

  function editor(path) {
    const el = document.createElement('div');
    el.className = 'pin-popup';
    el.innerHTML = `
      <input type="text" placeholder="Name (e.g. Side trail to the spring)" maxlength="80">
      <div class="swatches">${COLORS.map((c) =>
        `<button type="button" data-color="${c}" style="--c:${c}" class="${c === colorOf(path) ? 'on' : ''}" aria-label="Line colour"></button>`).join('')}</div>
      <div class="kv muted" data-k="info">${infoHtml(path)}</div>
      ${connections(path).length ? '' : '<div class="kv muted">Not connected yet. Use “Edit shape” and drop a point on a pin or on the trail.</div>'}
      <div class="popup-actions">
        <button class="btn primary" data-a="done">Done</button>
        <button class="btn" data-a="shape">Edit shape</button>
        <button class="btn danger" data-a="delete">Delete path</button>
      </div>`;
    const name = el.querySelector('input');
    name.value = path.name || '';
    name.addEventListener('input', () => { path.name = name.value; save(); renderList(); });
    name.addEventListener('keydown', (e) => { if (e.key === 'Enter') map.closePopup(); });
    el.querySelector('.swatches').addEventListener('click', (e) => {
      const b = e.target.closest('[data-color]');
      if (!b) return;
      path.color = b.dataset.color;
      el.querySelectorAll('.swatches button').forEach((x) => x.classList.toggle('on', x === b));
      redraw(path); save(); renderList();
    });
    el.querySelector('[data-a="done"]').addEventListener('click', () => map.closePopup());
    el.querySelector('[data-a="shape"]').addEventListener('click', () => { map.closePopup(); editShape(path); });
    el.querySelector('[data-a="delete"]').addEventListener('click', () => {
      if (!confirm(`Delete “${nameOf(path)}”?`)) return;
      map.closePopup();
      removePath(path);
    });
    AZT.stopMapKeys(el);
    return el;
  }

  // ---------- Drawing a new path ----------
  let draw = null;   // { pts, line, rubber, dots }
  const typing = (e) => /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);

  function drawStatus() {
    const n = draw.pts.length;
    if (!n) return AZT.mapTool.text('<b>Draw a path:</b> click the map to start. Click a pin or the trail to connect to it.');
    const mi = lengthOf(draw), link = linkWord(draw.pts[n - 1]);
    AZT.mapTool.text(`<b>${n} point${n === 1 ? '' : 's'} · ${fmt(mi)} mi</b>${link ? ` · connected to ${esc(link)}` : ''}. ` +
      (n < 2 ? 'Click the next point.' : 'Keep clicking, or press Finish (or double-click) to end.'));
  }
  function drawRefresh() {
    draw.line.setLatLngs(draw.pts.map((p) => [p[0], p[1]]));
    draw.rubber.setLatLngs([]);
    draw.dots.clearLayers();
    draw.pts.forEach((p) => L.circleMarker(ll(p), {
      radius: p[2] ? 6 : 4, color: COLORS[0], weight: 2, fillColor: p[2] ? COLORS[0] : '#fff', fillOpacity: 1, interactive: false
    }).addTo(draw.dots));
    drawStatus();
  }

  function startDraw() {
    AZT.mapMode.begin(stopDraw);
    map.closePopup();
    draw = {
      pts: [],
      line: L.polyline([], { ...lineStyle({}), interactive: false }).addTo(map),
      rubber: L.polyline([], { color: COLORS[0], weight: 2, opacity: 0.6, dashArray: '2 6', interactive: false }).addTo(map),
      dots: L.layerGroup().addTo(map)
    };
    map.getContainer().classList.add('adding-pin');   // crosshair; clicks go through markers and lines to the map
    map.doubleClickZoom.disable();
    $('drawPath').textContent = 'Cancel path';
    $('drawPath').classList.remove('primary');
    AZT.pinsBox.makeRoom();
    AZT.focusMap?.();
    AZT.mapTool.show('', [
      { label: 'Finish', primary: true, fn: finishDraw },
      { label: 'Undo point', fn: undoPoint },
      { label: 'Cancel', fn: stopDraw }
    ]);
    drawStatus();
  }
  function stopDraw() {
    if (!draw) return;
    [draw.line, draw.rubber, draw.dots].forEach((l) => map.removeLayer(l));
    draw = null;
    AZT.mapMode.end(stopDraw);
    map.getContainer().classList.remove('adding-pin');
    setTimeout(() => map.doubleClickZoom.enable(), 350);   // after the double-click that may have ended the path
    $('drawPath').textContent = '+ Draw path';
    $('drawPath').classList.add('primary');
    AZT.mapTool.hide();
  }
  function undoPoint() {
    if (!draw || !draw.pts.length) return;
    draw.pts.pop();
    drawRefresh();
  }
  function finishDraw() {
    if (!draw) return;
    if (draw.pts.length < 2) { AZT.mapTool.text('A path needs at least two points. Click the map to add them, or press Cancel.'); return; }
    const path = { id: uid(), name: '', color: COLORS[0], pts: draw.pts };
    stopDraw();
    S.paths.push(path);
    save();
    addLayer(path);
    renderList();
    AZT.pinsBox.setTitle();
    layers.get(path.id).layer.openPopup(ll(path.pts[path.pts.length - 1]));
    setTimeout(() => document.querySelector('.pin-popup input')?.focus(), 50);
  }

  $('drawPath').addEventListener('click', () => (draw ? stopDraw() : startDraw()));
  map.on('click', (e) => {
    if (!draw) return;
    const p = snap(e.latlng), last = draw.pts[draw.pts.length - 1];
    // the same spot again (the second click of a double-click) adds nothing
    if (last && map.latLngToContainerPoint(ll(last)).distanceTo(map.latLngToContainerPoint(ll(p))) < 4) return;
    draw.pts.push(p);
    drawRefresh();
  });
  map.on('dblclick', () => { if (draw) finishDraw(); });
  map.on('mousemove', (e) => {
    if (draw && draw.pts.length) draw.rubber.setLatLngs([ll(draw.pts[draw.pts.length - 1]), e.latlng]);
  });
  document.addEventListener('keydown', (e) => {
    if (shape && e.key === 'Escape') { stopShape(); return; }
    if (!draw || typing(e)) return;
    if (e.key === 'Escape') stopDraw();
    else if (e.key === 'Enter') { e.preventDefault(); finishDraw(); }
    else if (e.key === 'Backspace') { e.preventDefault(); undoPoint(); }
  });

  // ---------- Editing a path's shape ----------
  let shape = null;   // { path, handles }
  const handleIcon = (cls) => L.divIcon({ className: '', html: `<div class="path-vertex ${cls}"></div>`, iconSize: [20, 20], iconAnchor: [10, 10] });

  function editShape(path) {
    stopShape();
    AZT.mapMode.begin(stopShape);
    shape = { path, handles: L.layerGroup().addTo(map) };
    buildHandles();
    AZT.focusMap?.();
    AZT.mapTool.show('<b>Edit shape:</b> drag a point to move it; drop it on a pin or the trail to connect it. Drag a small point to add one. Click a point to remove it.',
      [{ label: 'Done', primary: true, fn: stopShape }]);
  }
  function stopShape() {
    if (!shape) return;
    map.removeLayer(shape.handles);
    shape = null;
    AZT.mapMode.end(stopShape);
    AZT.mapTool.hide();
  }
  function buildHandles() {
    if (!shape) return;
    const { path, handles } = shape;
    handles.clearLayers();
    const changed = () => { redraw(path); save(); renderList(); setTimeout(buildHandles, 0); };
    /** A marker that moves point i while it is dragged, and snaps it when it is let go. */
    const wire = (m, i) => {
      m.on('drag', () => { const q = m.getLatLng(); path.pts[i] = [q.lat, q.lng]; redraw(path); });
      m.on('dragend', () => { path.pts[i] = snap(m.getLatLng()); changed(); });
    };
    path.pts.forEach((p, i) => {
      if (i) {   // a small point halfway along each stretch: dragging it makes a new point there
        const a = path.pts[i - 1];
        const mid = L.marker([(a[0] + p[0]) / 2, (a[1] + p[1]) / 2], { icon: handleIcon('mid'), draggable: true, zIndexOffset: 1900, title: 'Drag to add a point here' }).addTo(handles);
        mid.on('dragstart', () => { const q = mid.getLatLng(); path.pts.splice(i, 0, [q.lat, q.lng]); });
        wire(mid, i);
      }
      const m = L.marker(ll(p), { icon: handleIcon(p[2] ? 'linked' : ''), draggable: true, zIndexOffset: 2000,
        title: p[2] && linkWord(p) ? `Connected to ${linkWord(p)}` : 'Drag to move · click to remove' }).addTo(handles);
      wire(m, i);
      m.on('click', () => {
        if (path.pts.length <= 2) { AZT.mapTool.text('A path needs at least two points. To remove the path, press Done, click it and choose “Delete path”.'); return; }
        path.pts.splice(i, 1);
        changed();
      });
    });
  }

  // ---------- The list in the Pins box ----------
  function renderList() {
    const list = $('pathList');
    $('pathsHead').hidden = list.hidden = !S.paths.length;
    list.innerHTML = S.paths.map((path) => {
      const c = connections(path);
      return `<li data-id="${esc(path.id)}">
        <span class="path-swatch" style="--c:${colorOf(path)}"></span>
        <span class="dmain">${esc(nameOf(path))}<small>${fmt(lengthOf(path))} mi${c.length ? ` · ${esc(c.join(' ↔ '))}` : ''}</small></span></li>`;
    }).join('');
  }
  $('pathList').addEventListener('click', (e) => {
    const id = e.target.closest('li[data-id]')?.dataset.id;
    const path = id && S.paths.find((p) => p.id === id);
    if (!path) return;
    AZT.pinsBox.makeRoom();
    openPath(path);
  });

  // ---------- For js/pins.js and the GPX export ----------
  AZT.paths = {
    renderList,
    /** A pin moved (to, while it is dragged, or to its saved place): the points connected to it go with it. */
    pinMoved(pin, to) {
      S.paths.forEach((path) => {
        let hit = false;
        path.pts.forEach((p) => { if (p[2] === `pin:${pin.id}`) { p[0] = to.lat; p[1] = to.lng; hit = true; } });
        if (hit) redraw(path);
      });
      if (shape) setTimeout(buildHandles, 0);
    },
    /** A pin was deleted: the points stay where they are, connected to nothing. */
    pinRemoved(pin) {
      S.paths.forEach((path) => path.pts.forEach((p) => { if (p[2] === `pin:${pin.id}`) p.length = 2; }));
    },
    tracks: () => S.paths.map((path) => ({ name: nameOf(path), pts: path.pts }))
  };

  S.paths.forEach(addLayer);
  renderList();
  AZT.pinsBox.setTitle();
};
