/*
 * Route model: one continuous line of the trail, measured in OFFICIAL trail
 * miles (each passage's published mileage).
 *
 * The drawn geometry is a little shorter than the official mileage, so each
 * passage is stretched to its official length: "mile 100" lands in the
 * passage the guidebook says it should.
 *
 * Miles are always measured from the Mexico border (NOBO frame).
 *
 * Route variants
 *   'main'  the main line; alternates are left out
 *   '33'    (an alternate's passage number) the main line with that alternate
 *           meshed in: the main line is followed to the point where the
 *           alternate leaves it, then the alternate, then the main line again
 *           from where the alternate rejoins. Passage 33, the Flagstaff urban
 *           route, leaves in Passage 31 and rejoins in Passage 34, so it
 *           replaces the end of 31, all of 32 and the start of 34.
 *
 * A variant has its own length, so trail miles north of the alternate differ
 * between variants. route.splits[variant] = { a, b, total } gives the miles
 * where the two lines part (a) and meet again (b); AZT.convertMile() uses
 * them to move a mile from one variant's numbering to another's.
 */
window.AZT = window.AZT || {};

/** Move trail mile m from one variant's numbering to another's (from/to are route.splits entries). */
AZT.convertMile = function convertMile(m, from, to) {
  'use strict';
  if (!from || !to || from === to) return m;
  if (m <= from.a) return m;
  if (m >= from.b) return m - from.b + to.b;
  // On the stretch that differs: keep the same fraction of the way through it
  return to.a + ((m - from.a) / (from.b - from.a || 1)) * (to.b - to.a);
};

AZT.buildRoute = function buildRoute(trail, variant) {
  'use strict';
  const toR = Math.PI / 180;
  const hav = (a, b) => {   // [lat, lon] pairs -> miles
    const dLat = (b[0] - a[0]) * toR, dLon = (b[1] - a[1]) * toR;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * toR) * Math.cos(b[0] * toR) * Math.sin(dLon / 2) ** 2;
    return 2 * 3958.8 * Math.asin(Math.sqrt(h));
  };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const coordsOf = (f) => (f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.coordinates)
    .flat().map(([lon, lat, ele]) => [lat, lon, ele || 0]);

  /** Build a route from pieces [{ props, pts: [[lat, lon, eleFt]], miles }] laid end to end. */
  function assemble(pieces) {
    const pts = [];      // [lat, lon, eleFt]
    const cum = [];      // geometric miles along pts
    const passages = []; // { props, miles, o0, o1 (official), g0, g1 (geometric) }
    let o = 0;

    pieces.forEach((pc) => {
      const i0 = Math.max(0, pts.length - 1);
      pc.pts.forEach((p) => {
        if (pts.length) {
          const d = hav(pts[pts.length - 1], p);
          if (d < 1e-6) return;
          cum.push(cum[cum.length - 1] + d);
        } else cum.push(0);
        pts.push(p);
      });
      const miles = pc.miles || 0;
      passages.push({ props: pc.props, miles, o0: o, o1: o + miles, g0: cum[i0], g1: cum[cum.length - 1] });
      o += miles;
    });

    const total = Math.round(o * 10) / 10;
    const last = pts.length - 1;

    function passageAt(m) {
      m = clamp(m, 0, total);
      return passages.find((p) => m <= p.o1 + 1e-9) || passages[passages.length - 1];
    }
    function toGeo(m) {
      const p = passageAt(m);
      if (p.o1 === p.o0) return p.g0;
      return p.g0 + ((clamp(m, 0, total) - p.o0) / (p.o1 - p.o0)) * (p.g1 - p.g0);
    }
    function toMile(g) {
      const p = passages.find((x) => g <= x.g1 + 1e-9) || passages[passages.length - 1];
      if (p.g1 === p.g0) return p.o0;
      return p.o0 + ((g - p.g0) / (p.g1 - p.g0)) * (p.o1 - p.o0);
    }
    function idxAt(g) {
      if (g <= 0) return 0;
      if (g >= cum[last]) return last;
      let lo = 0, hi = last;
      while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (cum[mid] <= g) lo = mid; else hi = mid; }
      return lo;
    }
    function pointAtGeo(g) {
      const i = idxAt(g);
      if (i >= last) return pts[last].slice();
      const a = pts[i], b = pts[i + 1], t = (g - cum[i]) / (cum[i + 1] - cum[i] || 1);
      return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
    }
    function sliceGeo(g0, g1) {
      const out = [pointAtGeo(g0)];
      for (let i = idxAt(g0) + 1; i <= last && cum[i] < g1; i++) out.push(pts[i]);
      out.push(pointAtGeo(g1));
      return out;
    }

    /** [lat, lon, ele] at an official trail mile */
    const pointAt = (m) => pointAtGeo(toGeo(m));

    /** Points along the trail between two miles, in the order given (m0 > m1 = southbound). */
    function slice(m0, m1) {
      if (m0 > m1) return slice(m1, m0).reverse();
      return sliceGeo(toGeo(m0), toGeo(m1));
    }

    /** Nearest point on the line, as geometric miles, searching only between gMin and gMax. */
    function nearestGeo(latlng, gMin = 0, gMax = cum[last]) {
      const kx = Math.cos(latlng.lat * toR);
      const px = latlng.lng * kx, py = latlng.lat;
      let best = Infinity, bestG = gMin;
      const i1 = Math.min(idxAt(gMax) + 1, last);
      for (let i = idxAt(gMin); i < i1; i++) {
        const ax = pts[i][1] * kx, ay = pts[i][0], bx = pts[i + 1][1] * kx, by = pts[i + 1][0];
        const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy || 1e-18;
        const t = clamp(((px - ax) * dx + (py - ay) * dy) / len2, 0, 1);
        const ex = ax + t * dx - px, ey = ay + t * dy - py, d = ex * ex + ey * ey;
        if (d < best) { best = d; bestG = cum[i] + t * (cum[i + 1] - cum[i]); }
      }
      return clamp(bestG, gMin, gMax);
    }

    /** Nearest trail mile to a LatLng, searching only between mMin and mMax. */
    function nearest(latlng, mMin = 0, mMax = total) {
      const g = nearestGeo(latlng, toGeo(Math.min(mMin, mMax)), toGeo(Math.max(mMin, mMax)));
      const p = pointAtGeo(g);
      return { mile: toMile(g), point: p, distMi: hav([latlng.lat, latlng.lng], p) };
    }

    /** Approximate climb/descent in feet along the slice (20 ft hysteresis filters noise). */
    function elevation(m0, m1) {
      const s = slice(m0, m1);
      let gain = 0, loss = 0, ref = s[0][2];
      s.forEach((p) => {
        const d = p[2] - ref;
        if (d >= 20) { gain += d; ref = p[2]; } else if (d <= -20) { loss -= d; ref = p[2]; }
      });
      return { gain: Math.round(gain), loss: Math.round(loss) };
    }

    return { total, passages, passageAt, pointAt, slice, nearest, elevation, _: { nearestGeo, sliceGeo, toMile } };
  }

  // ---------- Main line ----------
  const main = assemble(trail.features.filter((f) => !f.properties.alternate)
    .map((f) => ({ props: f.properties, pts: coordsOf(f), miles: f.properties.miles || 0 })));

  // ---------- Main line with an alternate meshed in ----------
  function withAlternate(f) {
    const apts = coordsOf(f);
    if (apts.length < 2) return null;
    const ll = (p) => ({ lat: p[0], lng: p[1] });
    const gA = main._.nearestGeo(ll(apts[0])), gB = main._.nearestGeo(ll(apts[apts.length - 1]));
    if (!(gB > gA)) return null;
    const pieces = [];
    let placed = false;
    main.passages.forEach((p) => {
      const len = p.g1 - p.g0 || 1;
      if (p.g0 < gA) {              // the part of this passage before the alternate leaves
        const e = Math.min(p.g1, gA);
        pieces.push({ props: p.props, pts: main._.sliceGeo(p.g0, e), miles: p.miles * (e - p.g0) / len });
      }
      if (!placed && p.g1 >= gA) { pieces.push({ props: f.properties, pts: apts, miles: f.properties.miles || 0 }); placed = true; }
      if (p.g1 > gB) {              // the part after it rejoins
        const s = Math.max(p.g0, gB);
        pieces.push({ props: p.props, pts: main._.sliceGeo(s, p.g1), miles: p.miles * (p.g1 - s) / len });
      }
    });
    const route = assemble(pieces);
    const alt = route.passages.find((p) => p.props === f.properties);
    return {
      route,
      split: { a: alt.o0, b: alt.o1, total: route.total },
      mainSplit: { a: main._.toMile(gA), b: main._.toMile(gB), total: main.total },
      // main-line passages the alternate replaces completely
      replaces: main.passages.filter((p) => p.g0 >= gA - 1e-6 && p.g1 <= gB + 1e-6).map((p) => p.props.passage)
    };
  }

  const variants = { main: { route: main, split: { a: main.total, b: main.total, total: main.total }, replaces: [] } };
  trail.features.filter((f) => f.properties.alternate).forEach((f) => {
    const v = withAlternate(f);
    if (!v) return;
    variants[f.properties.passage] = v;
    variants.main.split = v.mainSplit;   // one alternate in the data today; the main line's split is where it leaves and rejoins
  });

  const key = variants[variant] ? variant : 'main';
  const out = variants[key].route;
  delete out._;
  out.variant = key;
  out.replaces = variants[key].replaces;
  out.splits = Object.fromEntries(Object.entries(variants).map(([k, v]) => [k, v.split]));
  return out;
};
