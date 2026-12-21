/*
 * Measuring tool: click two points on the trail or on drawn paths (js/paths.js) and read the
 * distance between them, measured along the lines.
 *
 * The 📏 button on the map turns it on and off (AZT.measure.toggle). Everyone can use it;
 * nothing is saved.
 *
 * Two points on the same line: the distance along that line. On the trail that is official trail
 * miles, with the climb and descent. Two points on different lines: the shortest way from one to
 * the other through the places where lines are connected, i.e. a path point that sits on the
 * trail, or a pin that two paths (or a path and the trail) share. If the lines are not connected
 * the straight-line distance is given instead, and says so.
 */
window.AZT = window.AZT || {};

AZT.initMeasure = function initMeasure() {
  'use strict';
  const { map, route } = AZT;
  const esc = AZT.escapeHtml;
  const S = AZT.store.data;
  const MI = 1609.344;        // metres in a mile
  const REACH_PX = 22;        // how close (on screen) a click has to be to a line
  const ON_TRAIL_MI = 0.05;   // a pin this close to the trail counts as on it
  const HILITE = '#facc15';

  const fmt = (mi) => (mi < 10 ? mi.toFixed(2) : mi.toFixed(1));
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const pathById = (id) => S.paths.find((p) => p.id === id);
  const pathName = (id) => { const p = pathById(id); return p?.name?.trim() ? `“${p.name.trim()}”` : 'the path'; };

  /** Miles from a path's first point to each of its points. */
  function cumOf(path) {
    const cum = [0];
    for (let i = 1; i < path.pts.length; i++) {
      cum.push(cum[i - 1] + L.latLng(path.pts[i - 1][0], path.pts[i - 1][1]).distanceTo(L.latLng(path.pts[i][0], path.pts[i][1])) / MI);
    }
    return cum;
  }
  /** The points of a path between d0 and d1 miles from its start, in that order. */
  function slicePath(path, d0, d1) {
    if (d0 > d1) return slicePath(path, d1, d0).reverse();
    const cum = cumOf(path);
    const at = (d) => {
      let i = 0;
      while (i < cum.length - 2 && cum[i + 1] < d) i++;
      const a = path.pts[i], b = path.pts[i + 1], t = clamp((d - cum[i]) / (cum[i + 1] - cum[i] || 1), 0, 1);
      return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    };
    const out = [at(d0)];
    path.pts.forEach((p, i) => { if (cum[i] > d0 && cum[i] < d1) out.push([p[0], p[1]]); });
    out.push(at(d1));
    return out;
  }

  /** The point on a line nearest to a click: { line: 'trail' | path id, pos: miles along it, latlng }, or null if no line is near. */
  function pick(latlng) {
    const cp = map.latLngToContainerPoint(latlng);
    const r = route.nearest(latlng);
    let best = { px: cp.distanceTo(map.latLngToContainerPoint([r.point[0], r.point[1]])), line: 'trail', pos: r.mile, latlng: L.latLng(r.point[0], r.point[1]) };
    S.paths.forEach((path) => {
      const px = path.pts.map((p) => map.latLngToContainerPoint([p[0], p[1]]));
      const cum = cumOf(path);
      for (let i = 0; i < px.length - 1; i++) {
        const a = px[i], b = px[i + 1], dx = b.x - a.x, dy = b.y - a.y;
        const t = clamp(((cp.x - a.x) * dx + (cp.y - a.y) * dy) / (dx * dx + dy * dy || 1), 0, 1);
        const d = Math.hypot(a.x + t * dx - cp.x, a.y + t * dy - cp.y);
        if (d < best.px) {
          const p = path.pts[i], q = path.pts[i + 1];
          best = { px: d, line: path.id, pos: cum[i] + t * (cum[i + 1] - cum[i]), latlng: L.latLng(p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t) };
        }
      }
    });
    return best.px <= REACH_PX ? best : null;
  }

  /**
   * Shortest way from a to b along the lines: { miles, legs: [{ line, from, to }] }, or null if
   * the lines they are on are not connected.
   */
  function shortest(a, b) {
    const nodes = [];   // { line, pos, adj: [[node index, miles]] }
    const add = (line, pos) => nodes.push({ line, pos, adj: [] }) - 1;
    const join = (i, j, w) => { nodes[i].adj.push([j, w]); nodes[j].adj.push([i, w]); };
    const ia = add(a.line, a.pos), ib = add(b.line, b.pos);

    // places where one line meets another
    const atPin = new Map();   // 'pin:<id>' -> node indexes of path points on that pin
    S.paths.forEach((path) => {
      const cum = cumOf(path);
      path.pts.forEach((p, i) => {
        if (p[2] === 'trail') {
          const r = route.nearest(L.latLng(p[0], p[1]));
          if (r.distMi < 0.1) join(add(path.id, cum[i]), add('trail', r.mile), 0);
        } else if (p[2]) {
          if (!atPin.has(p[2])) atPin.set(p[2], []);
          atPin.get(p[2]).push(add(path.id, cum[i]));
        }
      });
    });
    atPin.forEach((list, key) => {
      const pin = S.pins.find((p) => `pin:${p.id}` === key);
      if (!pin) return;
      const r = route.nearest(L.latLng(pin.lat, pin.lng));
      if (r.distMi < ON_TRAIL_MI) list.push(add('trail', r.mile));   // a pin on the trail joins its paths to the trail
      for (let i = 1; i < list.length; i++) join(list[0], list[i], 0);
    });

    // along each line, neighbouring places are that many miles apart
    const byLine = new Map();
    nodes.forEach((n, i) => { if (!byLine.has(n.line)) byLine.set(n.line, []); byLine.get(n.line).push(i); });
    byLine.forEach((list) => {
      list.sort((x, y) => nodes[x].pos - nodes[y].pos);
      for (let i = 1; i < list.length; i++) join(list[i - 1], list[i], nodes[list[i]].pos - nodes[list[i - 1]].pos);
    });

    // Dijkstra; there are only a handful of places
    const dist = nodes.map(() => Infinity), prev = nodes.map(() => -1), done = nodes.map(() => false);
    dist[ia] = 0;
    for (;;) {
      let u = -1;
      for (let i = 0; i < nodes.length; i++) if (!done[i] && dist[i] < Infinity && (u < 0 || dist[i] < dist[u])) u = i;
      if (u < 0 || u === ib) break;
      done[u] = true;
      nodes[u].adj.forEach(([v, w]) => { if (dist[u] + w < dist[v]) { dist[v] = dist[u] + w; prev[v] = u; } });
    }
    if (dist[ib] === Infinity) return null;

    const chain = [];
    for (let i = ib; i >= 0; i = prev[i]) chain.unshift(nodes[i]);
    const legs = [];
    for (let i = 1; i < chain.length; i++) {
      const p = chain[i - 1], q = chain[i];
      if (p.line !== q.line || p.pos === q.pos) continue;
      const last = legs[legs.length - 1];
      if (last && last.line === p.line && last.to === p.pos) last.to = q.pos;
      else legs.push({ line: p.line, from: p.pos, to: q.pos });
    }
    return { miles: dist[ib], legs };
  }

  // ---------- On the map ----------
  const group = L.layerGroup();
  let on = false, A = null, B = null;
  const dot = (p, letter) => L.marker(p.latlng, {
    icon: L.divIcon({ className: '', html: `<div class="measure-pt">${letter}</div>`, iconSize: [24, 24], iconAnchor: [12, 12] }),
    interactive: false, zIndexOffset: 3000
  }).addTo(group);
  const where = (p) => (p.line === 'trail' ? `trail mile ${p.pos.toFixed(1)}` : `${pathName(p.line)}, ${fmt(p.pos)} mi from its start`);
  const START = '<b>Measure:</b> click a point on the trail or on a drawn path.';

  function clear() {
    A = B = null;
    group.clearLayers();
    if (on) AZT.mapTool.text(START);
  }

  function result() {
    const res = shortest(A, B);
    if (!res) {
      L.polyline([A.latlng, B.latlng], { color: HILITE, weight: 3, dashArray: '4 8', interactive: false }).addTo(group);
      return `These two lines are not connected, so there is no route to measure along. Straight line: <b>${fmt(A.latlng.distanceTo(B.latlng) / MI)} mi</b>.`;
    }
    res.legs.forEach((leg) => {
      const pts = leg.line === 'trail' ? route.slice(leg.from, leg.to).map((p) => [p[0], p[1]])
        : pathById(leg.line) ? slicePath(pathById(leg.line), leg.from, leg.to) : [];
      L.polyline(pts, { color: '#1f2937', weight: 10, opacity: 0.55, interactive: false }).addTo(group);
      L.polyline(pts, { color: HILITE, weight: 6, opacity: 0.95, interactive: false }).addTo(group);
    });
    const len = (leg) => Math.abs(leg.to - leg.from);
    if (res.legs.length === 1 && res.legs[0].line === 'trail') {
      const e = route.elevation(A.pos, B.pos);
      return `<b>${fmt(res.miles)} mi</b> along the trail · mile ${A.pos.toFixed(1)} → ${B.pos.toFixed(1)} · ↑ ${e.gain.toLocaleString()} ft ↓ ${e.loss.toLocaleString()} ft`;
    }
    if (res.legs.length <= 1) return `<b>${fmt(res.miles)} mi</b> along ${esc(pathName(A.line))}`;
    return `<b>${fmt(res.miles)} mi</b> · ${res.legs.map((leg) => `${fmt(len(leg))} mi on ${leg.line === 'trail' ? 'the trail' : esc(pathName(leg.line))}`).join(' + ')}`;
  }

  function start() {
    AZT.mapMode.begin(stop);
    on = true;
    map.closePopup();
    group.addTo(map);
    map.getContainer().classList.add('adding-pin');   // crosshair; clicks go through markers and lines to the map
    AZT.focusMap?.();
    AZT.mapTool.show(START, [{ label: 'Clear', fn: clear }, { label: 'Done', primary: true, fn: stop }]);
  }
  function stop() {
    if (!on) return;
    on = false;
    clear();
    map.removeLayer(group);
    AZT.mapMode.end(stop);
    map.getContainer().classList.remove('adding-pin');
    AZT.mapTool.hide();
  }

  map.on('click', (e) => {
    if (!on) return;
    const p = pick(e.latlng);
    if (!p) {
      AZT.mapTool.text(`That is not on a line. Click on the trail or on a drawn path${A && !B ? ' for the second point' : ''}.`);
      return;
    }
    if (!A || B) {
      clear();
      A = p;
      dot(A, 'A');
      AZT.mapTool.text(`<b>A</b> is at ${esc(where(A))}. Now click the second point.`);
    } else {
      B = p;
      dot(B, 'B');
      AZT.mapTool.text(`${result()}<br><span class="map-tool-sub">Click another point to measure again.</span>`);
    }
  });
  document.addEventListener('keydown', (e) => { if (on && e.key === 'Escape') stop(); });

  AZT.measure = { toggle: () => (on ? stop() : start()), pick, shortest };
};
