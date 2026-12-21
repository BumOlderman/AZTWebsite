/*
 * Topographic-looking background: contour lines drawn from a made-up height field.
 *
 * It is decoration, not a real map of the trail. A smooth noise field is sampled on a
 * grid and each contour level is traced with marching squares; every fifth line is drawn
 * heavier, like index contours on a topo map. The same seed always gives the same picture.
 *
 *   AZT.topoSvg({ cols, rows, levels, seed })  ->  an <svg> element that fills its box
 */
window.AZT = window.AZT || {};
AZT.topoSvg = function topoSvg(opts) {
  'use strict';
  const { cols = 84, rows = 132, levels = 15, seed = 11 } = opts || {};

  // --- smooth value noise ---
  const hash = (x, y) => { let h = (x * 374761393 + y * 668265263 + seed * 1442695041) | 0; h = (h ^ (h >>> 13)) * 1274126177 | 0; return ((h ^ (h >>> 16)) >>> 0) / 4294967295; };
  const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
  const noise = (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y), u = fade(x - xi), v = fade(y - yi);
    const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
  // a few broad "ranges" plus finer wrinkles
  const height = (x, y) => noise(x * 0.045, y * 0.045) + 0.5 * noise(x * 0.1 + 40, y * 0.1 + 17) + 0.2 * noise(x * 0.23 + 9, y * 0.23 + 71);

  const f = [];
  let lo = Infinity, hi = -Infinity;
  for (let y = 0; y <= rows; y++) {
    const row = [];
    for (let x = 0; x <= cols; x++) { const h = height(x, y); row.push(h); if (h < lo) lo = h; if (h > hi) hi = h; }
    f.push(row);
  }

  // --- marching squares: line segments where the field crosses each level ---
  const n1 = (v) => Math.round(v * 10) / 10;
  const minor = [], major = [];
  for (let k = 1; k <= levels; k++) {
    const L = lo + ((hi - lo) * k) / (levels + 1);
    const out = k % 5 === 0 ? major : minor;
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const a = f[y][x], b = f[y][x + 1], c = f[y + 1][x + 1], d = f[y + 1][x];
        const idx = (a > L ? 8 : 0) | (b > L ? 4 : 0) | (c > L ? 2 : 0) | (d > L ? 1 : 0);
        if (idx === 0 || idx === 15) continue;
        const T = [x + (L - a) / (b - a), y], R = [x + 1, y + (L - b) / (c - b)], B = [x + (L - d) / (c - d), y + 1], Lf = [x, y + (L - a) / (d - a)];
        const seg = (p, q) => out.push(`M${n1(p[0])} ${n1(p[1])}L${n1(q[0])} ${n1(q[1])}`);
        switch (idx) {
          case 1: case 14: seg(Lf, B); break;
          case 2: case 13: seg(B, R); break;
          case 3: case 12: seg(Lf, R); break;
          case 4: case 11: seg(T, R); break;
          case 6: case 9: seg(T, B); break;
          case 7: case 8: seg(Lf, T); break;
          case 5: seg(Lf, T); seg(B, R); break;
          case 10: seg(Lf, B); seg(T, R); break;
        }
      }
    }
  }

  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${cols} ${rows}`);
  svg.setAttribute('preserveAspectRatio', 'xMidYMid slice');
  svg.setAttribute('aria-hidden', 'true');
  [['topo-minor', minor], ['topo-major', major]].forEach(([cls, segs]) => {
    const p = document.createElementNS(NS, 'path');
    p.setAttribute('class', cls);
    p.setAttribute('d', segs.join(''));
    svg.append(p);
  });
  return svg;
};

/*
 * The dark-blue-to-sunset backdrop for a scrolling page area (Feed, Donate, Messages).
 * Any element marked data-sky gets its contents wrapped so that a fade runs from the top
 * of the content to the bottom, with the contour lines held still over it while the page
 * scrolls. Styles: "Sky backdrop" in css/style.css. This file must load after that element.
 */
document.querySelectorAll('[data-sky]').forEach((scroller) => {
  const wrap = document.createElement('div');
  wrap.className = 'sky-wrap';
  while (scroller.firstChild) wrap.append(scroller.firstChild);
  const lines = document.createElement('div');
  lines.className = 'sky-lines';
  const hold = document.createElement('div');
  hold.append(AZT.topoSvg({ cols: 84, rows: 84, seed: 23 }));
  lines.append(hold);
  wrap.prepend(lines);
  scroller.append(wrap);
});
