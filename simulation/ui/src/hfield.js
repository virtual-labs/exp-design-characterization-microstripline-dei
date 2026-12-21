/* Microstripline virtual lab - Phase 5.4: schematic magnetic-field construction and rendering.
 *
 * DRAWING module (no field solver, no engine call).  It receives the geometry of the current fresh, successful result (W, h, t, er) and draws a deterministic
 * qualitative illustration of the quasi-TEM magnetic-field pattern from an APPROXIMATE strip-and-image FILAMENT model with uniform filament weights
 * (41 equal line currents across the strip width at the strip centre height, mirrored by opposite currents in the ground plane).
 * The contours are level sets of A(x,y) = mean_k 0.5 ln( ri_k^2 / r_k^2 ); they are NOT a solved microstrip field, they do not claim to satisfy every
 * finite-thickness boundary condition, and their spacing and count carry no field-strength information.  epsilon_r never enters (non-magnetic quasi-static model).
 *
 * Layers (independently testable):
 *   1. construction - pure functions, normalised units (h = 1): A, grad, direction, marchingSquares, build  (port of tools/field_rules_5_1r_reference.py build_H)
 *   2. layout/render - render(): SVG string + measurable parameters (scale, thickness, fonts and AM2-1 thin strip shared with the approved geometry module)
 *   3. state - fieldState(): which message / drawing applies (uses the approved field-availability predicate)
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) { module.exports = factory(require('./geometry.js')); } else { root.MicrostripHField = factory(root.MicrostripGeometry); }
}(typeof self !== 'undefined' ? self : this, function (G) {
  'use strict';
  var C = {
    NFIL: 41,                                 // equal filaments across the strip width (uniform weights, decision D-H2)
    RES: 400,                                 // grid resolution of the level-set tracer (cells per half window width), identical to the Python reference
    H_MAX_SEG: 0.004,                         // maximum polyline segment length of the construction (units of h)
    FRACS: [0.15, 0.35, 0.55, 0.75, 0.90],    // levels as fractions of the minimum filament-model value on the strip surface
    W_MARGIN: 4.4, AIR_FIELD: 1.9,
    SIMPLIFY: 3e-4,                           // Douglas-Peucker tolerance of the RENDERED path (units of h; <= 0.03 CSS px)
    TOL: 1e-9
  };
  var K = { VB: 700, P_MAX: 70, Y_UNITS: 205, GROUND: 9, ARROW_CSS: 9, LINE_CSS: 1.7, TXT_W: 0.6 };
  var BLUE = '#1f5fa8', INK = '#27465a', DIM = '#40596b';

  function isNum(x) { return typeof x === 'number' && isFinite(x); }
  function r6(x) { return Math.round(x * 1e6) / 1e6; }
  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function sig(x, n) { return String(Number(Number(x).toPrecision(n || 6))); }

  /* ------------------------------------------------------------------ 1. construction */
  function filaments(a) {
    var n = a > 0 ? C.NFIL : 1, f = new Float64Array(n), i;
    if (n === 1) { f[0] = 0; return f; }
    for (i = 0; i < n; i++) { f[i] = -a + (2 * a) * i / (n - 1); }
    return f;
  }
  function A(x, y, a, yc, fx) {
    fx = fx || filaments(a); var s = 0, k, dx, r2, ri2;
    for (k = 0; k < fx.length; k++) { dx = x - fx[k]; r2 = dx * dx + (y - yc) * (y - yc) + 1e-18; ri2 = dx * dx + (y + yc) * (y + yc); s += 0.5 * Math.log(ri2 / r2); }
    return s / fx.length;
  }
  function grad(x, y, a, yc, fx) {
    fx = fx || filaments(a); var gx = 0, gy = 0, k, dx, r2, ri2;
    for (k = 0; k < fx.length; k++) { dx = x - fx[k]; r2 = dx * dx + (y - yc) * (y - yc) + 1e-18; ri2 = dx * dx + (y + yc) * (y + yc); gx += dx / ri2 - dx / r2; gy += (y + yc) / ri2 - (y - yc) / r2; }
    return [gx / fx.length, gy / fx.length];
  }
  /* direction of H for the +z strip current and its -z image (right-hand rule): (A_y, -A_x), normalised */
  function hDir(x, y, a, yc, fx) {
    var g = grad(x, y, a, yc, fx), hx = g[1], hy = -g[0], L = Math.hypot(hx, hy) + 1e-300; return [hx / L, hy / L];
  }
  /* independent Biot-Savart direction of the same filament + image currents (used only by the tests) */
  function biotSavart(x, y, a, yc) {
    var fx = filaments(a), Hx = 0, Hy = 0, k, dx, dy, r2, dyi, r2i;
    for (k = 0; k < fx.length; k++) { dx = x - fx[k]; dy = y - yc; r2 = dx * dx + dy * dy; dyi = y + yc; r2i = dx * dx + dyi * dyi; Hx += -dy / r2 + dyi / r2i; Hy += dx / r2 - dx / r2i; }
    var L = Math.hypot(Hx, Hy) + 1e-300; return [Hx / L, Hy / L];
  }
  function windowFor(u) { return { xw: u / 2 + C.W_MARGIN, ymax: 1 + C.AIR_FIELD }; }
  function perimeter(a, tau, n) {
    var P = [], i, k = Math.floor(n / 4);
    if (!(tau > 0)) { for (i = 0; i < n; i++) { P.push([-a + 2 * a * i / (n - 1), 1]); } return P; }
    for (i = 0; i < k; i++) { P.push([-a + 2 * a * i / (k - 1), 1]); }
    for (i = 0; i < k; i++) { P.push([-a + 2 * a * i / (k - 1), 1 + tau]); }
    for (i = 0; i < k; i++) { P.push([-a, 1 + tau * i / (k - 1)]); }
    for (i = 0; i < k; i++) { P.push([a, 1 + tau * i / (k - 1)]); }
    return P;
  }

  /* marching squares on the regular grid xs x ys of Z; returns polylines (arrays of [x,y]) of the level c, closed ones with last == first */
  function marchingSquares(xs, ys, Z, c) {
    var nx = xs.length, ny = ys.length, segs = [], i, j;
    function ex(key) {                         // crossing point on an edge: key = 2*(j*nx+i) + (0: horizontal edge i->i+1, 1: vertical edge j->j+1)
      var d = key & 1, id = key >> 1, jj = Math.floor(id / nx), ii = id - jj * nx, v0, v1, t;
      if (d === 0) { v0 = Z[id]; v1 = Z[id + 1]; t = (c - v0) / (v1 - v0); return [xs[ii] + t * (xs[ii + 1] - xs[ii]), ys[jj]]; }
      v0 = Z[id]; v1 = Z[id + nx]; t = (c - v0) / (v1 - v0); return [xs[ii], ys[jj] + t * (ys[jj + 1] - ys[jj])];
    }
    for (j = 0; j < ny - 1; j++) {
      for (i = 0; i < nx - 1; i++) {
        var id = j * nx + i, v00 = Z[id], v10 = Z[id + 1], v01 = Z[id + nx], v11 = Z[id + nx + 1];
        var s = (v00 > c ? 1 : 0) | (v10 > c ? 2 : 0) | (v11 > c ? 4 : 0) | (v01 > c ? 8 : 0);
        if (s === 0 || s === 15) { continue; }
        var eB = 2 * id, eR = 2 * (id + 1) + 1, eT = 2 * (id + nx), eL = 2 * id + 1;
        switch (s) {
          case 1: case 14: segs.push([eL, eB]); break;
          case 2: case 13: segs.push([eB, eR]); break;
          case 3: case 12: segs.push([eL, eR]); break;
          case 4: case 11: segs.push([eR, eT]); break;
          case 6: case 9: segs.push([eB, eT]); break;
          case 7: case 8: segs.push([eL, eT]); break;
          case 5: case 10: {
            var cen = (v00 + v10 + v01 + v11) / 4 > c;
            if ((s === 5) === cen) { segs.push([eL, eT]); segs.push([eB, eR]); } else { segs.push([eL, eB]); segs.push([eR, eT]); }
            break;
          }
        }
      }
    }
    var adj = {}, k;
    segs.forEach(function (sg, q) { [sg[0], sg[1]].forEach(function (e) { (adj[e] = adj[e] || []).push(q); }); });
    var used = new Uint8Array(segs.length), out = [];
    function walk(startEdge, firstSeg) {
      var keys = [startEdge], cur = startEdge, q = firstSeg, guard = 0;
      while (q !== undefined && guard++ < 10000000) {
        used[q] = 1; var nxt = segs[q][0] === cur ? segs[q][1] : segs[q][0]; keys.push(nxt); cur = nxt;
        var cand = adj[cur], nq = undefined; for (k = 0; k < cand.length; k++) { if (!used[cand[k]]) { nq = cand[k]; break; } } q = nq;
      }
      return keys;
    }
    var edgeKeys = Object.keys(adj);
    for (k = 0; k < edgeKeys.length; k++) {                       // open polylines first: they start at an edge with a single segment
      var e = +edgeKeys[k]; if (adj[e].length === 1 && !used[adj[e][0]]) { out.push(walk(e, adj[e][0]).map(ex)); }
    }
    for (k = 0; k < segs.length; k++) { if (!used[k]) { var ks = walk(segs[k][0], k); out.push(ks.map(ex)); } }
    return out;
  }

  function refine(P, c, a, yc, fx, xw, ymax, iters) {
    var n = P.length, it, i, g, da, g2, p;
    var fixed = new Uint8Array(n);
    for (i = 0; i < n; i++) { p = P[i]; fixed[i] = (Math.abs(Math.abs(p[0]) - xw) < 1e-9 || Math.abs(p[1] - ymax) < 1e-9 || p[1] < 1e-9) ? 1 : 0; }
    for (it = 0; it < iters; it++) {
      for (i = 0; i < n; i++) {
        if (fixed[i]) { continue; } p = P[i]; g = grad(p[0], p[1], a, yc, fx); g2 = g[0] * g[0] + g[1] * g[1] + 1e-300; da = A(p[0], p[1], a, yc, fx) - c;
        if (p[0] !== 0) { p[0] -= da * g[0] / g2; } p[1] -= da * g[1] / g2;
      }
    }
  }

  /* resample an open polyline by arc length (first and last point kept) */
  function resample(P, step) {
    var seg = [0], s = 0, k; for (k = 1; k < P.length; k++) { s += Math.hypot(P[k][0] - P[k - 1][0], P[k][1] - P[k - 1][1]); seg.push(s); }
    var Q = [], pos = 0, t;
    for (t = 0; t < s; t += step) {
      while (pos < P.length - 2 && seg[pos + 1] < t) { pos++; }
      var f = (t - seg[pos]) / Math.max(1e-300, seg[pos + 1] - seg[pos]); Q.push([P[pos][0] + f * (P[pos + 1][0] - P[pos][0]), P[pos][1] + f * (P[pos + 1][1] - P[pos][1])]);
    }
    Q.push(P[P.length - 1].slice()); return Q;
  }
  function mirrorPts(P) { return P.map(function (p) { return [-p[0], p[1]]; }); }

  /* build(u, tau [, opts]): schematic H contours for the displayed (drawn) thickness tau.  er is deliberately not an argument.
   * The level sets are traced on the half window x >= 0 and mirrored, so every path set is EXACTLY mirror symmetric (deviation 0). */
  function build(u, tau, opts) {
    opts = opts || {}; var res = opts.res || C.RES, a = u / 2, yc = 1 + tau / 2, W = windowFor(u), xw = W.xw, ymax = W.ymax, fx = filaments(a);
    var per = perimeter(a, tau, 1600), Amin = 1e300, i, j, q;
    per.forEach(function (p) { var v = A(p[0], p[1], a, yc, fx); if (v < Amin) { Amin = v; } });
    var nx = res + 1, ny = res + 1, xs = new Float64Array(nx), ys = new Float64Array(ny), Z = new Float64Array(nx * ny);
    for (i = 0; i < nx; i++) { xs[i] = xw * i / (nx - 1); } for (j = 0; j < ny; j++) { ys[j] = ymax * j / (ny - 1); }
    for (j = 0; j < ny; j++) { for (i = 0; i < nx; i++) { Z[j * nx + i] = A(xs[i], ys[j], a, yc, fx); } }
    var paths = [];
    function onAxis(p) { return p[0] === 0; }
    function onBnd(p) { return Math.abs(p[0] - xw) < 1e-9 || Math.abs(p[1] - ymax) < 1e-9; }
    C.FRACS.forEach(function (f) {
      var c = f * Amin;
      marchingSquares(xs, ys, Z, c).forEach(function (P) {
        if (P.length < 3) { return; }
        var closedHalf = Math.hypot(P[0][0] - P[P.length - 1][0], P[0][1] - P[P.length - 1][1]) < 1e-12;
        refine(P, c, a, yc, fx, xw, ymax, 4); if (closedHalf) { P[P.length - 1] = P[0].slice(); }
        var Q = resample(P, C.H_MAX_SEG); refine(Q, c, a, yc, fx, xw, ymax, 5); if (closedHalf) { Q[Q.length - 1] = Q[0].slice(); }
        var s0 = onAxis(Q[0]), s1 = onAxis(Q[Q.length - 1]), full, closed = false, M;
        if (closedHalf) { full = [Q, mirrorPts(Q)]; }                                           // closed loop that does not touch the axis: it and its mirror image
        else if (s0 && s1) { M = mirrorPts(Q).reverse(); full = [Q.concat(M.slice(1))]; closed = true; }   // axis -> axis: one closed loop through both axis points
        else if (s0 || s1) { var R = s0 ? Q : Q.slice().reverse(); M = mirrorPts(R).reverse(); full = [M.concat(R.slice(1))]; }   // axis -> boundary: one open path through the axis
        else { full = [Q, mirrorPts(Q)]; }                                                       // boundary -> boundary without axis contact: it and its mirror image
        full.forEach(function (F, fi) {
          var mid = F[Math.floor(F.length / 2)], nxt = F[Math.min(F.length - 1, Math.floor(F.length / 2) + 1)], prv = F[Math.floor(F.length / 2) - 1], hd = hDir(mid[0], mid[1], a, yc, fx);
          if ((nxt[0] - prv[0]) * hd[0] + (nxt[1] - prv[1]) * hd[1] < 0) { F = F.slice().reverse(); }       // draw each path in the direction of H
          paths.push({ pts: F, level: f, closed: closed || (closedHalf && true) });
        });
      });
    });
    /* reference-style arrows: one gap arrow (+x) and one above-strip arrow (-x) per level at x = 0 (exact crossing); used by the direction tests */
    var arrows = [], seen = {};
    paths.forEach(function (p) {
      var P = p.pts;
      for (q = 0; q < P.length - 1; q++) {
        if (P[q][0] === 0 || P[q][0] * P[q + 1][0] < 0) {
          var pt = [0, P[q][0] === 0 ? P[q][1] : P[q][1] + (P[q][0] / (P[q][0] - P[q + 1][0])) * (P[q + 1][1] - P[q][1])];
          if (pt[1] < 1 || pt[1] > 1 + tau) { var key = p.level + '|' + (pt[1] < 1); if (!seen[key]) { seen[key] = 1; arrows.push({ pt: pt, d: hDir(0, pt[1], a, yc, fx), level: p.level }); } }
        }
      }
    });
    return { u: u, tau: tau, a: a, yc: yc, xw: xw, ymax: ymax, Amin: Amin, paths: paths, arrows: arrows, center: [0, yc] };
  }

  /* Douglas-Peucker (iterative) on an open polyline; closed loops keep their closing point */
  function simplify(P, tol) {
    var n = P.length; if (n < 3) { return P.map(function (p) { return p.slice(); }); }
    var keep = new Uint8Array(n), stack = [[0, n - 1]]; keep[0] = keep[n - 1] = 1;
    while (stack.length) {
      var s = stack.pop(), i0 = s[0], i1 = s[1], dmax = 0, im = -1, k, ax = P[i0][0], ay = P[i0][1], bx = P[i1][0], by = P[i1][1], vx = bx - ax, vy = by - ay, L2 = vx * vx + vy * vy;
      for (k = i0 + 1; k < i1; k++) {
        var t = L2 ? Math.max(0, Math.min(1, ((P[k][0] - ax) * vx + (P[k][1] - ay) * vy) / L2)) : 0, d = Math.hypot(P[k][0] - (ax + t * vx), P[k][1] - (ay + t * vy));
        if (d > dmax) { dmax = d; im = k; }
      }
      if (dmax > tol && im > 0) { keep[im] = 1; stack.push([i0, im], [im, i1]); }
    }
    var out = []; for (var q = 0; q < n; q++) { if (keep[q]) { out.push(P[q].slice()); } }
    return out;
  }

  /* ------------------------------------------------------------------ cache (keyed on the geometry that determines the contours; er is NOT part of the key) */
  var cache = {};
  var stats = { builds: 0, hits: 0 };
  function cached(u, tau, opts) {
    var key = r6(u) + '|' + r6(tau) + '|' + ((opts && opts.res) || C.RES);
    if (cache[key]) { stats.hits++; return cache[key]; }
    var keys = Object.keys(cache); if (keys.length > 8) { delete cache[keys[0]]; }
    stats.builds++; cache[key] = build(u, tau, opts); return cache[key];
  }
  var renderCache = new WeakMap();
  function clearCache() { cache = {}; renderCache = new WeakMap(); }

  /* ------------------------------------------------------------------ 2. layout and SVG rendering */
  function T(x, y, str, o) {
    return '<text x="' + r6(x) + '" y="' + r6(y) + '" font-size="' + r6(o.size) + '"' + (o.bold ? ' font-weight="700"' : '') + ' text-anchor="' + (o.anchor || 'middle') + '" fill="' + (o.fill || INK) +
      '" stroke="#f9fbfd" stroke-width="' + r6(o.size * 0.22) + '" paint-order="stroke" stroke-linejoin="round" data-role="' + o.role + '">' + esc(str) + '</text>';
  }
  function textBox(x, y, str, size, anchor) {
    var w = K.TXT_W * size * str.length, x0 = anchor === 'end' ? x - w : anchor === 'start' ? x : x - w / 2;
    return { x0: x0, x1: x0 + w, y0: y - size * 0.95, y1: y + size * 0.3 };
  }
  function boxHitsPts(b, pts, pad) { for (var i = 0; i < pts.length; i++) { if (pts[i][0] > b.x0 - pad && pts[i][0] < b.x1 + pad && pts[i][1] > b.y0 - pad && pts[i][1] < b.y1 + pad) { return true; } } return false; }
  function boxesOverlap(a, b) { return !(a.x1 < b.x0 || b.x1 < a.x0 || a.y1 < b.y0 || b.y1 < a.y0); }
  function segDist(px, py, p0, p1) { var vx = p1[0] - p0[0], vy = p1[1] - p0[1], L2 = vx * vx + vy * vy, t = L2 ? Math.max(0, Math.min(1, ((px - p0[0]) * vx + (py - p0[1]) * vy) / L2)) : 0; return Math.hypot(px - (p0[0] + t * vx), py - (p0[1] + t * vy)); }
  function polyDist(px, py, P) { var d = 1e9, q; for (q = 0; q < P.length - 1; q++) { var t = segDist(px, py, P[q], P[q + 1]); if (t < d) { d = t; } } return d; }
  function cumLen(P) { var L = [0], k; for (k = 1; k < P.length; k++) { L.push(L[k - 1] + Math.hypot(P[k][0] - P[k - 1][0], P[k][1] - P[k - 1][1])); } return L; }
  function pathD(P, closed) {
    var d = 'M' + r6(P[0][0]) + ' ' + r6(P[0][1]), i; for (i = 1; i < P.length; i++) { d += 'L' + r6(P[i][0]) + ' ' + r6(P[i][1]); } return d + (closed ? 'Z' : '');
  }

  /* model: { u: W/h, tau: true t/h, er }.  opts: { cssWidth | kappa }.  Pure: no DOM, no engine call. */
  function render(model, opts) {
    opts = opts || {};
    var k = isNum(opts.kappa) ? opts.kappa : G.kappaFromWidth(opts.cssWidth), F = G.fonts(k), VB = K.VB, u = model.u, er = model.er, a = u / 2;
    var Ml = 16, Mr = F.sym * 0.9 + 34, Mt = F.sym * 1.3 + 26 + 26 * k, gh = K.GROUND;
    var xw = a + C.W_MARGIN, ymax = 1 + C.AIR_FIELD, plotW = VB - Ml - Mr;
    var ppu = Math.min(K.P_MAX, plotW / (2 * xw), K.Y_UNITS / ymax), th = G.thickness(u, model.tau, ppu, k), tau = th.tauDraw;
    var x0 = Ml + (plotW - 2 * xw * ppu) / 2, x1 = x0 + 2 * xw * ppu, cx = (x0 + x1) / 2, yTop = Mt, yI = Mt + (ymax - 1) * ppu, yG = yI + ppu;
    var rsG0 = 0.38 * F.sym, H = Math.ceil(yG + Math.max(gh, gh / 2 + rsG0) + F.name * 1.35 + 10);
    function tx(p) { return [cx + p[0] * ppu, yG - p[1] * ppu]; }
    var M = opts.noCache ? build(u, tau) : cached(u, tau), b = '', i;
    b += '<rect x="' + r6(x0) + '" y="' + r6(yTop) + '" width="' + r6(x1 - x0) + '" height="' + r6(yI - yTop) + '" fill="var(--air,#f2f7fb)" stroke="none" data-role="air"/>';
    b += '<rect x="' + r6(x0) + '" y="' + r6(yI) + '" width="' + r6(x1 - x0) + '" height="' + r6(ppu) + '" fill="var(--sub)" stroke="none" data-role="substrate"/>';
    b += '<rect x="' + r6(x0) + '" y="' + r6(yG) + '" width="' + r6(x1 - x0) + '" height="' + r6(gh) + '" fill="var(--gnd)" stroke="var(--gnd-e)" stroke-width="1" data-role="ground"/>';
    b += '<rect x="' + r6(x0) + '" y="' + r6(yTop) + '" width="' + r6(x1 - x0) + '" height="' + r6(yG + gh - yTop) + '" fill="none" stroke="#9fb3c2" stroke-width="1" stroke-dasharray="4 3" data-role="window"/>';
    var wS = u * ppu, tS = tau * ppu, xl = cx - wS / 2, xr = cx + wS / 2, sw = Math.max(1, 1.5 * k), thin = wS / k < 6, how = th.zero ? 'line' : 'normal', strip = '', yTopS = yI - tS;
    var rsNom = 0.38 * F.sym, rs = rsNom, symY = 13 * k, symX = x0 + rs + 5 * k;
    var yW = Mt - 10, dimA = 'stroke="' + DIM + '" stroke-width="' + r6(1.3 * Math.max(1, Math.min(k, 1.8))) + '" fill="none"';
    b += '<path d="M' + r6(xl) + ' ' + r6(yTopS - 2) + 'V' + r6(yW - 4) + 'M' + r6(xr) + ' ' + r6(yTopS - 2) + 'V' + r6(yW - 4) + '" stroke="' + DIM + '" stroke-width="' + r6(Math.max(0.8, 0.9 * Math.min(k, 1.8))) + '" stroke-dasharray="3 3" opacity="0.65" fill="none" data-role="dim-ext"/>';
    /* contours: the RENDERED polyline is the construction simplified within C.SIMPLIFY (<= 0.03 CSS px); the construction itself is never altered */
    // Display-only selection: preserve full original paths in M; only choose whole levels.
    var strokeW = r6(K.LINE_CSS * Math.min(k, 1.8));
    var scr = [], paths = '', indices = [], wanted = Math.max(strokeW + 0.65 * k, (k > 1.65 ? 2.6 : 1.0) * k);
    function pathSep(P, Q) { var d = 1e9; P.forEach(function(p){ d = Math.min(d, polyDist(p[0], p[1], Q)); }); Q.forEach(function(p){ d = Math.min(d, polyDist(p[0], p[1], P)); }); return d; }
    // Cache presentation geometry separately; do not change M.paths or the analytic model.
    var display = renderCache.get(M);
    if (!display) {
      var simplified = M.paths.map(function(p){return simplify(p.pts,C.SIMPLIFY);}), ds=[];
      simplified.forEach(function(P,i){ds[i]=[];for(var j=0;j<i;j++)ds[i][j]=pathSep(P,simplified[j]);});
      display={paths:simplified,ds:ds};renderCache.set(M,display);
    }
    var allScr=display.paths.map(function(P){return P.map(tx);}), pairSep=display.ds.map(function(row){return row.map(function(v){return v*ppu;});});
    var best = null;
    for (var mask=1; mask < (1 << allScr.length); mask++) {
      var ix=[], md=1e9; for(var ii=0;ii<allScr.length;ii++) if(mask & (1 << ii)) { ix.forEach(function(j){md=Math.min(md,pairSep[ii][j]);}); ix.push(ii); }
      if(md + 1e-8 < wanted) continue;
      var score = ix.length*1000 + (ix[ix.length-1]-ix[0])*10 + Math.min(md/k,9);
      if(!best || score>best.score) best={ix:ix,score:score,sep:md};
    }
    indices=best.ix; var minSep=best.sep;
    indices.forEach(function(i){ var p=M.paths[i]; scr.push(allScr[i]); paths += '<path d="' + pathD(allScr[i], false) + '" fill="none" stroke="' + BLUE + '" stroke-width="' + strokeW + '" stroke-linecap="round" stroke-linejoin="round" data-role="hfield-line" data-level="' + p.level + '" data-closed="' + (p.closed ? 1 : 0) + '"/>'; });
    /* arrowheads (presentation only).  Candidates lie along each path where the path runs mainly horizontally (|tx| >= 0.6): leftward (-x, above the strip) and rightward (+x, in the gap).
     * Each head is sized from its clearance to the other contours / heads (nominal 9 CSS px long) and must stay out of the strip, above the ground plane and inside the window. */
    var fxM = filaments(M.a), hwNom = 0.38 * K.ARROW_CSS * k, lenNom = hwNom / 0.38, minEff = 5 / K.ARROW_CSS, lens = scr.map(cumLen), placed = [], noArrow = [];
    function headBad(pp, dx, dy, scale) {
      var len = scale * lenNom, hw = scale * hwNom, nx = -dy, ny = dx, m = 0.6, j3, i3;
      var V = [[pp[0] + dx * len * 0.5, pp[1] + dy * len * 0.5], [pp[0] - dx * len * 0.5 + nx * hw, pp[1] - dy * len * 0.5 + ny * hw], [pp[0] - dx * len * 0.5 - nx * hw, pp[1] - dy * len * 0.5 - ny * hw]];
      for (i3 = 0; i3 < 3; i3++) {
        for (j3 = 0; j3 <= 12; j3++) {
          var f = j3 / 12, A0 = V[i3], B0 = V[(i3 + 1) % 3], x = A0[0] + (B0[0] - A0[0]) * f, y = A0[1] + (B0[1] - A0[1]) * f;
          if (y > yG - m || y < yTop + m || x < x0 + m || x > x1 - m) { return true; }
          if (x > xl - m && x < xr + m && y > yTopS - m && y < yI + m) { return true; }
        }
      }
      return false;
    }
    function clearance(px, py, own) { var dm = Math.max(0, Math.hypot(px - symX, py - symY) - rs), i2; for (i2 = 0; i2 < scr.length; i2++) { if (i2 === own) { continue; } var d = polyDist(px, py, scr[i2]); if (d < dm) { dm = d; } } return dm; }
    function ownClear(px, py, own, s0) {                       // distance to the OWN path away from the arrow position (a head must not touch another stretch of its own contour)
      var P = scr[own], L = lens[own], dm = 1e9, q; for (q = 0; q < P.length - 1; q++) { if (Math.abs(L[q] - s0) < 2.5 * lenNom && Math.abs(L[q + 1] - s0) < 2.5 * lenNom) { continue; } var d = segDist(px, py, P[q], P[q + 1]); if (d < dm) { dm = d; } } return dm;
    }
    function candidatesFor(pi, sign) {
      var P = scr[pi], L = lens[pi], tot = L[L.length - 1], out = [], n = 36, q, f, s, j, dx, dy, pt;
      for (q = 1; q < n; q++) {
        f = q / n; s = tot * f; j = 1; while (j < L.length - 1 && L[j] < s) { j++; }
        var seg = Math.max(1e-9, L[j] - L[j - 1]), ff = (s - L[j - 1]) / seg; pt = [P[j - 1][0] + ff * (P[j][0] - P[j - 1][0]), P[j - 1][1] + ff * (P[j][1] - P[j - 1][1])];
        // the contour is a level set of A, so its tangent IS the H direction: use the analytic direction at the arrow position (no chord approximation on tight loops)
        var hd = hDir((pt[0] - cx) / ppu, (yG - pt[1]) / ppu, M.a, M.yc, fxM); dx = hd[0]; dy = -hd[1];
        if (Math.abs(dx) < (sign < 0 ? 0.24 : 0.6) || Math.sign(dx) !== sign) { continue; }
        out.push({ pt: pt, dx: dx, dy: dy, s: s });
      }
      return out;
    }
    function scoreCand(c, pi) {
      var sC = 1, lo = 0, hi = 1, it;
      if (headBad(c.pt, c.dx, c.dy, 1)) { for (it = 0; it < 9; it++) { var mid = 0.5 * (lo + hi); if (headBad(c.pt, c.dx, c.dy, mid)) { hi = mid; } else { lo = mid; } } sC = lo; }
      var cl = Math.min(clearance(c.pt[0], c.pt[1], pi), clearance(c.pt[0] + c.dx * lenNom * 0.5, c.pt[1] + c.dy * lenNom * 0.5, pi), clearance(c.pt[0] - c.dx * lenNom * 0.5, c.pt[1] - c.dy * lenNom * 0.5, pi));
      cl = Math.min(cl, ownClear(c.pt[0], c.pt[1], pi, c.s));
      placed.forEach(function (q) { var d = 0.5 * Math.hypot(q.x - c.pt[0], q.y - c.pt[1]); if (d < cl) { cl = d; } });
      cl = Math.min(cl, hwNom / 0.7);
      return Math.min(sC, 0.7 * Math.max(0,cl - strokeW * 0.5) / hwNom);
    }
    function placeFor(pi, sign) {
      var best = null; candidatesFor(pi, sign).forEach(function (c) { var e = scoreCand(c, pi); if (!best || e > best.eff + 1e-9) { best = { x: c.pt[0], y: c.pt[1], dx: c.dx, dy: c.dy, eff: e, pi: pi, sign: sign, s: c.s }; } });
      return best;
    }
    var order = []; [1, -1].forEach(function(sg){ scr.forEach(function(p,pi){order.push([pi,sg]);}); });
    // Reserve the best feasible arrow in each direction before filling remaining paths.
    [1,-1].forEach(function(sg){var best=null; scr.forEach(function(p,pi){var r=placeFor(pi,sg);if(r && (!best || r.eff>best.eff))best=r;});if(best && best.eff>=minEff)placed.push(best);});
    order.forEach(function (o) { if(placed.some(function(q){return q.pi===o[0] && q.sign===o[1];})) return; var r = placeFor(o[0], o[1]); if (r && r.eff >= minEff) { placed.push(r); } });
    order.forEach(function (o) { if (!placed.some(function (q) { return q.pi === o[0] && q.sign === o[1]; })) { noArrow.push(o); } });
    var arrowSvg = '', emin = 1;
    placed.forEach(function (q) {
      var e = Math.min(1, q.eff), hw = e * hwNom, len = hw / 0.38, nx = -q.dy, ny = q.dx, tipX = q.x + q.dx * len * 0.5, tipY = q.y + q.dy * len * 0.5, bx = q.x - q.dx * len * 0.5, by = q.y - q.dy * len * 0.5;
      q.poly = [[tipX, tipY], [bx + nx * hw, by + ny * hw], [bx - nx * hw, by - ny * hw]]; q.hw = hw; q.len = len; if (e < emin) { emin = e; }
      arrowSvg += '<path d="M' + r6(q.poly[0][0]) + ' ' + r6(q.poly[0][1]) + 'L' + r6(q.poly[1][0]) + ' ' + r6(q.poly[1][1]) + 'L' + r6(q.poly[2][0]) + ' ' + r6(q.poly[2][1]) + 'Z" fill="' + BLUE + '" stroke="none" data-role="hfield-arrow" data-dir="' + r6(q.dx) + ',' + r6(-q.dy) + '"/>';
    });
    b += '<g data-role="hfield-lines">' + paths + '</g><g data-role="hfield-arrows">' + arrowSvg + '</g>';
    /* strip (drawn after the contours; it is the real conductor, never a mask) */
    if (th.zero) { strip = '<path d="M' + r6(xl) + ' ' + r6(yI) + 'H' + r6(xr) + '" stroke="var(--strip-e)" stroke-width="' + r6(Math.max(2.5, 1.5 * k * 1.5)) + '" data-role="strip" data-zero="1"/>'; }
    else if (thin) {
      var d1 = sw / 2, d2 = sw / 2 + 0.25 * k, fits1 = wS > 2 * d1 && tS > 2 * d1, fits2 = wS > 2 * d2 && tS > 2 * d2;
      if (fits1 && fits2) { strip = '<rect x="' + r6(xl) + '" y="' + r6(yTopS) + '" width="' + r6(wS) + '" height="' + r6(tS) + '" fill="var(--strip)" stroke="none" data-role="strip"/><rect x="' + r6(xl + d1) + '" y="' + r6(yTopS + d1) + '" width="' + r6(wS - 2 * d1) + '" height="' + r6(tS - 2 * d1) + '" fill="none" stroke="var(--strip-e)" stroke-width="' + r6(sw) + '" data-role="strip-outline"/>'; }
      else { strip = '<rect x="' + r6(xl) + '" y="' + r6(yTopS) + '" width="' + r6(wS) + '" height="' + r6(tS) + '" fill="var(--strip-e)" stroke="none" data-role="strip" data-outline="solid"/>'; how = 'solid'; }
    } else { strip = '<rect x="' + r6(xl) + '" y="' + r6(yTopS) + '" width="' + r6(wS) + '" height="' + r6(tS) + '" fill="var(--strip)" stroke="var(--strip-e)" stroke-width="' + r6(Math.min(sw, Math.max(0.5, tS / 3))) + '" data-role="strip"/>'; }
    b += strip;
    /* Explicit current-direction callouts in a separate annotation row; neither symbol masks contours. */
    var symA = 'stroke="' + INK + '" stroke-width="' + r6(1.2 * Math.min(k, 1.8)) + '" fill="none"', gy = symY, gx = x1 - rs - 5*k, rsG = rs, symOverlap = false;
    b += '<g data-role="sym-strip"><circle cx="' + r6(symX) + '" cy="' + r6(symY) + '" r="' + r6(rs) + '" ' + symA + '/><circle cx="' + r6(symX) + '" cy="' + r6(symY) + '" r="' + r6(rs * 0.28) + '" fill="' + INK + '"/></g>';
    b += T(symX+rs+4*k, symY+F.name*0.35, 'Strip +z', {size:F.name,anchor:'start',fill:INK,role:'lbl-strip-current'});
    var xo = rsG * 0.62;
    b += '<g data-role="sym-ground"><circle cx="' + r6(gx) + '" cy="' + r6(gy) + '" r="' + r6(rsG) + '" ' + symA + '/><path d="M' + r6(gx - xo) + ' ' + r6(gy - xo) + 'L' + r6(gx + xo) + ' ' + r6(gy + xo) + 'M' + r6(gx - xo) + ' ' + r6(gy + xo) + 'L' + r6(gx + xo) + ' ' + r6(gy - xo) + '" stroke="' + INK + '" stroke-width="' + r6(1.4 * Math.min(k, 1.8)) + '" stroke-linecap="round"/></g>';
    b += T(gx-rs-4*k, gy+F.name*0.35, 'Ground −z', {size:F.name,anchor:'end',fill:INK,role:'lbl-return-current'});
    var gBot = gh;
    /* dimension W and h */
    if (wS >= 2.4 * F.sym) { b += '<path d="M' + r6(xl) + ' ' + r6(yW) + 'H' + r6(xr) + '" ' + dimA + ' marker-start="url(#ha)" marker-end="url(#ha)" data-role="dim-W"/>'; }
    else { b += '<path d="M' + r6(xl - 3 * F.sym) + ' ' + r6(yW) + 'H' + r6(xl) + '" ' + dimA + ' marker-end="url(#ha)" data-role="dim-W"/><path d="M' + r6(xr + 3 * F.sym) + ' ' + r6(yW) + 'H' + r6(xr) + '" ' + dimA + ' marker-end="url(#ha)" data-role="dim-W"/>'; }
    b += T(cx, yW - 9, 'W', { size: F.sym, bold: 1, role: 'lbl-W' });
    var xh = x1 + 14;
    b += '<path d="M' + r6(x1) + ' ' + r6(yI) + 'H' + r6(xh + 6) + 'M' + r6(x1) + ' ' + r6(yG) + 'H' + r6(xh + 6) + '" ' + dimA + ' data-role="dim-ext-h"/><path d="M' + r6(xh) + ' ' + r6(yI) + 'V' + r6(yG) + '" ' + dimA + ' marker-start="url(#ha)" marker-end="url(#ha)" data-role="dim-h"/>';
    b += T(xh + 9, (yI + yG) / 2 + F.sym * 0.35, 'h', { size: F.sym, bold: 1, anchor: 'start', role: 'lbl-h' });
    /* labels: only where the (conservatively estimated) box avoids every contour, arrowhead, symbol and earlier label */
    var envPts = []; scr.forEach(function (P) { P.forEach(function (p) { envPts.push(p); }); }); placed.forEach(function (q) { q.poly.forEach(function (p) { envPts.push(p); }); });
    envPts.push([xl, yI], [xr, yI], [xl, yTopS], [xr, yTopS], [symX - rs, symY - rs], [symX + rs, symY + rs], [gx - rsG, gy - rsG], [gx + rsG, gy + rsG]);
    var placedBoxes = [], labels = {}, epsStr = 'εr = ' + sig(er, 6);
    function tryLabel(name, variants, cands, size, fill, role) {
      for (var vi = 0; vi < variants.length; vi++) for (var ci = 0; ci < cands.length; ci++) {
        var c = cands[ci], bx = textBox(c.x, c.y, variants[vi], size, c.anchor);
        if (bx.x0 < x0 + 2 || bx.x1 > x1 - 2 || bx.y0 < yTop) { continue; }
        if (boxHitsPts(bx, envPts, 2)) { continue; }
        if (placedBoxes.some(function (q) { return boxesOverlap(bx, q); })) { continue; }
        placedBoxes.push(bx); labels[name] = { placed: true, text: variants[vi] }; b += T(c.x, c.y, variants[vi], { size: size, anchor: c.anchor, fill: fill, role: role }); return;
      }
      labels[name] = { placed: false };
    }
    var nm = F.name;
    tryLabel('air', ['Air (εr = 1)', 'Air'], [{ x: x1 - 8, y: yTop + nm + 6, anchor: 'end' }, { x: x0 + 8, y: yTop + nm + 6, anchor: 'start' }], nm, '#5d7385', 'lbl-air');
    tryLabel('substrate', ['Dielectric substrate · ' + epsStr, 'Substrate · ' + epsStr, epsStr], [{ x: x1 - 8, y: yI + ppu / 2 + nm * 0.35, anchor: 'end' }, { x: x0 + 8, y: yI + ppu / 2 + nm * 0.35, anchor: 'start' }], nm, '#1f5547', 'lbl-substrate');
    b += T(cx, yG + gBot + nm * 1.05, 'Ground plane (−)', { size: nm, fill: '#5a3a17', role: 'lbl-ground' }); labels.ground = { placed: true, text: 'Ground plane (−)' };
    tryLabel('strip', ['Strip (+)'], [{ x: xr + 8, y: yI - tS - 4, anchor: 'start' }, { x: xl - 8, y: yI - tS - 4, anchor: 'end' }], nm, '#5b3d16', 'lbl-strip');
    var disc = ['Cross-section preserves the W:h proportion.'];
    if (th.zero) { disc.push('Zero-thickness strip drawn as a line.'); } else if (th.exaggerated) { disc.push('Conductor thickness exaggerated ×' + sig(th.k, 3) + ' for visibility (true t/h = ' + sig(model.tau, 3) + ').'); }
    if (thin && !th.zero) { disc.push('Thin conductor shown schematically.'); }
    if (indices.length < M.paths.length) disc.push('Selected contours are shown for readability; line count does not represent field strength.');
    var svg = '<svg viewBox="0 0 ' + VB + ' ' + H + '" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Schematic magnetic field loops around the microstrip and its ground-plane return current" data-view="hfield" data-kappa="' + r6(k) + '">' +
      '<defs><marker id="ha" markerUnits="userSpaceOnUse" markerWidth="9" markerHeight="9" refX="4.5" refY="4.5" orient="auto-start-reverse"><path d="M0 0L9 4.5L0 9Z" fill="' + DIM + '"/></marker></defs>' + b + '</svg>';
    return {
      svg: svg, disclosures: disc, kappa: k, viewBoxHeight: H, model: M,
      screen: { paths: scr, strip: { xl: xl, xr: xr, yTop: yTopS, yBot: yI, zero: th.zero }, groundTop: yG, window: { x0: x0, x1: x1, yTop: yTop }, arrows: placed },
      params: { ppu: ppu, xw: xw, ymax: ymax, tauTrue: model.tau, tauDraw: tau, exaggerated: th.exaggerated, k: th.k, zero: th.zero, thin: thin, outline: how, wDraw: wS, tDraw: tS, paths: scr.length, constructedPaths: M.paths.length, selectedIndices: indices,
        arrows: placed.length, noArrow: noArrow.length, pathsNoArrow: scr.filter(function (pp, ii) { return !placed.some(function (q) { return q.pi === ii; }); }).length, arrowsRight: placed.filter(function (q) { return q.dx > 0; }).length, arrowsLeft: placed.filter(function (q) { return q.dx < 0; }).length, arrowMinEff: emin, arrowHalfWidth: emin * hwNom, minSepUnits: minSep, minSepCss: minSep / k, labels: labels, strokeCss: strokeW / k, paintedGapCss: (minSep - strokeW) / k,
        origin: { cx: cx, yI: yI, yG: yG, x0: x0, x1: x1, yTop: yTop }, symbols: { strip: { cx: symX, cy: symY, r: rs }, ground: { cx: gx, cy: gy, r: rsG, overlap: symOverlap } }, arrowList: placed.map(function (q) { return { x: q.x, y: q.y, dx: q.dx, dy: -q.dy, eff: q.eff, poly: q.poly, pi: q.pi }; }) }
    };
  }

  /* static E/H/S direction triad (decision D-F4): central-gap forward-wave convention; no animation */
  function triad(opts) {
    var k = opts && isNum(opts.kappa) ? opts.kappa : 1, f = 12.5 * k, w = 190 * k, h = 80 * k, x = 22 * k, y = 16 * k, L = 32 * k, hd = 6 * k, sw = 1.8 * k, s = '';
    function arrow(x0, y0, x1, y1, col, role) {
      var dx = x1 - x0, dy = y1 - y0, n = Math.hypot(dx, dy), ux = dx / n, uy = dy / n, nx = -uy, ny = ux;
      return '<path d="M' + r6(x0) + ' ' + r6(y0) + 'L' + r6(x1 - ux * hd) + ' ' + r6(y1 - uy * hd) + '" stroke="' + col + '" stroke-width="' + r6(sw) + '" stroke-linecap="round" fill="none" data-role="' + role + '"/><path d="M' + r6(x1) + ' ' + r6(y1) + 'L' + r6(x1 - ux * hd * 1.7 + nx * hd * 0.75) + ' ' + r6(y1 - uy * hd * 1.7 + ny * hd * 0.75) + 'L' + r6(x1 - ux * hd * 1.7 - nx * hd * 0.75) + ' ' + r6(y1 - uy * hd * 1.7 - ny * hd * 0.75) + 'Z" fill="' + col + '" data-role="' + role + '-head"/>';
    }
    s += arrow(x, y, x, y + L, '#c0392b', 'triad-E') + '<text x="' + r6(x + 7 * k) + '" y="' + r6(y + L * 0.62) + '" font-size="' + r6(f) + '" font-weight="700" fill="#c0392b" data-role="triad-label-E">E</text>';
    var x2 = x + 52 * k; s += arrow(x2, y + L / 2, x2 + L, y + L / 2, BLUE, 'triad-H') + '<text x="' + r6(x2 + L * 0.42) + '" y="' + r6(y + L / 2 - 6 * k) + '" font-size="' + r6(f) + '" font-weight="700" fill="' + BLUE + '" data-role="triad-label-H">H</text>';
    var x3 = x2 + L + 36 * k, r = 9 * k; s += '<circle cx="' + r6(x3) + '" cy="' + r6(y + L / 2) + '" r="' + r6(r) + '" fill="none" stroke="' + INK + '" stroke-width="' + r6(sw * 0.8) + '" data-role="triad-S"/><circle cx="' + r6(x3) + '" cy="' + r6(y + L / 2) + '" r="' + r6(r * 0.3) + '" fill="' + INK + '" data-role="triad-S-dot"/><text x="' + r6(x3 + r + 5 * k) + '" y="' + r6(y + L / 2 + 4.5 * k) + '" font-size="' + r6(f) + '" font-weight="700" fill="' + INK + '" data-role="triad-label-S">S</text>';
    s += '<text x="' + r6(x) + '" y="' + r6(h - 6 * k) + '" font-size="' + r6(f * 0.92) + '" fill="#5d7385" data-role="triad-caption">E × H → S (+z, out of the page)</text>';
    return '<svg viewBox="0 0 ' + r6(w + 70 * k) + ' ' + r6(h) + '" width="' + r6((w + 70 * k) / k) + '" height="' + r6(h / k) + '" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Direction illustration for the idealized forward wave in the gap: E points down, H points right, the Poynting direction S points out of the page" data-view="triad">' + s + '</svg>';
  }

  /* ------------------------------------------------------------------ 3. state and texts */
  var TEXT = {
    explanation: 'The current in the microstrip conductor returns through the ground plane in the opposite direction. The magnetic field circulates around the current according to the right-hand rule. The contributions from the strip and return currents reinforce each other in the gap.',
    disclaimer: 'Qualitative illustration of the quasi-TEM magnetic field pattern, generated using an approximate filament model. This is not a solved electromagnetic field. Line spacing and count do not represent field strength.',
    polarity: 'Idealized forward-wave snapshot: the strip current flows in +z (out of the page, ⊙) and the ground return current flows in −z (into the page, ⊗). H circulates counter-clockwise around the strip current and points in +x in the gap, where E points in −y, so E × H points in +z. Direction pattern only; this is not the instantaneous field of a mismatched line.',
    returnNote: 'The return current is distributed along the ground conductor; its ⊗ symbol is an illustrative direction indicator, not a claim that all the return current flows through one filament.',
    model: 'The contours come from an approximate strip-and-image filament model with equal filament weights. They do not satisfy every finite-thickness conductor boundary condition and they do not show current crowding. In this non-magnetic quasi-static filament approximation, the pattern does not depend on εr; this is not a general statement about full-wave fields.',
    spacing: 'Line spacing and count are schematic: they do not show field strength.',
    window: 'Dashed box = display window only, not a physical boundary; the ground plane and substrate continue beyond it.'
  };
  var MSG = {
    no_fresh_result: ['Run Simulation to see the magnetic field illustration', 'The illustration is drawn from the geometry of the most recent successful run. Enter values and press Run Simulation.'],
    unavailable: ['Magnetic field illustration unavailable for this case', 'The most recent run did not produce a supported result at the operating frequency, so no field illustration is drawn.']
  };
  function fieldState(avail) {
    if (avail && avail.available) { return { kind: 'field', reason: avail.reason }; }
    var r = avail ? avail.reason : 'no_fresh_result';
    if (r === 'no_fresh_result') { return { kind: 'empty', title: MSG.no_fresh_result[0], text: MSG.no_fresh_result[1], reason: r }; }
    return { kind: 'unavailable', title: MSG.unavailable[0], text: MSG.unavailable[1], reason: r };
  }

  return {
    C: C, K: K, filaments: filaments, A: A, grad: grad, hDir: hDir, biotSavart: biotSavart, windowFor: windowFor, marchingSquares: marchingSquares,
    build: build, cached: cached, clearCache: clearCache, stats: stats, simplify: simplify, render: render, triad: triad, fieldState: fieldState, TEXT: TEXT, resample: resample, _G: G
  };
}));
