/* Microstripline virtual lab - Phase 5.3: schematic electric-field construction and rendering.
 *
 * This file is a DRAWING module.  It does not solve any field problem and calls no engine function: it receives the geometry of the current fresh,
 * successful result (W, h, t, er) and draws a deterministic geometric illustration of the quasi-TEM electric-field pattern.
 *
 * Layers (independently testable, no cross-dependency upward):
 *   1. construction  - pure functions in normalised units (h = 1): countsFor, allocateTopX, build, sampleLine, pathData, tangents, arrowSpec
 *   2. scaling/layout - layout(): drawing-unit scale shared with the approved geometry module (thickness rule, kappa, fonts, AM2-1 thin strip)
 *   3. rendering     - render(): SVG string + measurable parameters
 *   4. state         - fieldState(): which message / drawing applies to the current application state (uses the approved field-availability predicate)
 *
 * Construction rules are the Phase 5.1 revision-2 rules (tools/field_rules_5_1_ORIGINAL.py) with ONE documented correction, P5-E10:
 * the allocation of top-surface fringe attachment offsets (see allocateTopX).  tools/field_rules_5_3.py is the Python reference of the corrected rule.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) { module.exports = factory(require('./geometry.js')); } else { root.MicrostripEField = factory(root.MicrostripGeometry); }
}(typeof self !== 'undefined' ? self : this, function (G) {
  'use strict';
  var C = {
    T_D: [0.5, 1.0, 1.5, 2.0],            // tan(theta_dielectric) targets (chosen); theta_air derived from the interface law
    REACH: [0.45, 1.00, 1.60, 2.30],      // interface reach beyond the strip edge (units of h)
    HEIGHT: [0.45, 0.80, 1.10, 1.30],     // upper limit of the arch rise above the strip (units of h)
    ARCH_K: 4.5,                          // arch rise <= ARCH_K * (half span)^2, which keeps the apex curvature near 1/(ARCH_K*rx^2)*ry <= ~8/h
    RUN: 0.62,                            // dielectric run to the ground = RUN * tan(theta_d): the line turns monotonically towards the normal
    L1: 0.45, TURN: 0.8,                  // dielectric piece: start handle length along theta_d; TURN < 1 keeps the middle handle direction between theta_d and the vertical (monotone turning)
    ND_MAX: 9, W_MARGIN: 4.4, AIR_FIELD: 1.9,
    S_MIN: 0.01,                          // registered minimum separation between distinct line starts (units of h)
    S_ALLOC: 0.02,                        // allocation clearance used by the corrected rule (2 x S_MIN)
    TOL: 1e-9
  };

  /* ------------------------------------------------------------------ helpers */
  function isNum(x) { return typeof x === 'number' && isFinite(x); }
  function r6(x) { return Math.round(x * 1e6) / 1e6; }
  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function sig(x, n) { return String(Number(Number(x).toPrecision(n || 6))); }
  /* Python's round() is round-half-to-even; the reference rule uses it for the interior line count, so the port does too. */
  function roundHalfEven(x) {
    var f = Math.floor(x), d = x - f;
    if (d < 0.5) { return f; }
    if (d > 0.5) { return f + 1; }
    return f % 2 === 0 ? f : f + 1;
  }
  function countsFor(u) {
    return { nAir: u < 0.25 ? 1 : u < 1 ? 2 : u < 4 ? 3 : 4, nBe: u < 1 ? 0 : u < 3 ? 1 : 2 };
  }
  function mirrorCtrl(c) { return c.map(function (p) { return [-p[0], p[1]]; }); }
  function piece(region, c) { return { region: region, ctrl: c.map(function (p) { return [p[0], p[1]]; }) }; }

  /* ------------------------------------------------------------------ P5-E10: attachment allocation of the top-surface fringe starts */
  /* dOrig[m]: original offsets from the strip edge; occupiedAbs: |x| of bottom-face starts (direct and edge lines); tau: drawn thickness.
   * Outermost first.  A start is moved inwards only when it lies within w = sqrt(S_ALLOC^2 - tau^2) of an occupied bottom-face start (both faces coincide
   * when tau = 0) or within S_ALLOC of the previous (outer) top start.  Cases that already satisfy S_ALLOC are returned unchanged. */
  function allocateTopX(a, tau, nTop, dOrig, occupiedAbs) {
    var w = Math.sqrt(Math.max(0, C.S_ALLOC * C.S_ALLOC - tau * tau)), occ = [], seen = {}, i, xs = [], moved = [];
    for (i = 0; i < occupiedAbs.length; i++) { var k = Math.abs(occupiedAbs[i]).toFixed(12); if (!seen[k]) { seen[k] = 1; occ.push(Math.abs(occupiedAbs[i])); } }
    occ.sort(function (p, q) { return q - p; });
    for (var m = 0; m < nTop; m++) {
      var x = a - dOrig[m], x0 = x;
      for (var it = 0; it < 200; it++) {
        var changed = false;
        if (w > 0) { for (i = 0; i < occ.length; i++) { if (Math.abs(x - occ[i]) < w - 1e-12) { x = occ[i] - w; changed = true; } } }
        if (m > 0 && x > xs[m - 1] - C.S_ALLOC + 1e-12) { x = xs[m - 1] - C.S_ALLOC; changed = true; }
        if (!changed) { break; }
      }
      xs.push(x); if (x !== x0) { moved.push(m); }
    }
    return { xs: xs, moved: moved };
  }
  /* the ORIGINAL (Phase 5.1) allocation, kept ONLY so that the unit tests can demonstrate that they detect the P5-E10 defect (negative control) */
  function allocateTopXOriginal(a, tau, nTop, dOrig) {
    var xs = []; for (var m = 0; m < nTop; m++) { xs.push(a - dOrig[m]); } return { xs: xs, moved: [] };
  }

  /* ------------------------------------------------------------------ construction */
  /* u = W/h, tau = DRAWN thickness / h (0 = zero thickness), er.  opts.allocate (tests only) replaces the allocation rule. */
  function build(u, tau, er, opts) {
    var a = u / 2, cnt = countsFor(u), nAir = cnt.nAir, nBe = cnt.nBe, lines = [], i, j;
    /* bottom-face starts: the outermost edge line starts 0.12 h inside the strip edge; consecutive starts are SIG apart (<= 0.60 h, reduced for narrow strips so that the direct block keeps its count) */
    var SIG = nBe === 0 ? 0 : Math.min(0.60, 0.5 * (a - 0.12) / nBe), be = [], bi;
    for (bi = 0; bi < nBe; bi++) { be.push([a - 0.12 - SIG * (nBe - 1 - bi), 0]); }
    var xDmax = nBe === 0 ? 0.92 * a : a - 0.12 - SIG * nBe;
    var nD = Math.min(C.ND_MAX, Math.max(1, roundHalfEven(2 * u) + 1));
    nD = Math.max(1, Math.min(nD, Math.floor(2 * xDmax / 0.12) + 1));
    var xs = [];
    if (nD === 1) { xs = [0]; } else { var step = (2 * xDmax) / (nD - 1); for (i = 0; i < nD; i++) { xs.push(i === nD - 1 ? xDmax : -xDmax + i * step); } }
    function add(kind, side, family, pcs) { lines.push({ kind: kind, side: side, family: family, pieces: pcs }); }
    for (i = 0; i < xs.length; i++) { var x = xs[i]; add('direct', 0, 'direct', [piece('diel', [[x, 1], [x, 2 / 3], [x, 1 / 3], [x, 0]])]); }
    var xg0 = a + C.REACH[0] + C.RUN * C.T_D[0];   /* ground end of the first fringing line */
    for (i = 0; i < be.length; i++) {
      var eEnd = xs[xs.length - 1] + (xg0 - xs[xs.length - 1]) * (i + 1) / (be.length + 1);
      var c = [[be[i][0], 1], [be[i][0], 0.70], [eEnd, 0.30], [eEnd, 0]];
      add('direct', 1, 'edge', [piece('diel', c)]); add('direct', -1, 'edge', [piece('diel', mirrorCtrl(c))]);
    }
    var top = 1 + tau, nTop = nAir, dOrig = [];
    for (i = 0; i < Math.max(nTop, 0); i++) { dOrig.push(Math.min(0.10 + 0.22 * i, 0.8 * a * (i + 1) / Math.max(nTop, 1), Math.max(0, a - 2 * C.S_ALLOC))); }
    var occupied = xs.map(Math.abs).concat(be.map(function (b) { return b[0]; }));
    var alloc = nTop > 0 ? ((opts && opts.allocate) ? opts.allocate(a, tau, nTop, dOrig, occupied) : allocateTopX(a, tau, nTop, dOrig, occupied)) : { xs: [], moved: [] };
    for (j = 0; j < nAir; j++) {
      var xi = a + C.REACH[j], td = C.T_D[j], thd = Math.atan(td), tha = Math.atan(td / er), xg = xi + C.RUN * td, x0 = alloc.xs[j];
      var rx = 0.5 * (xi - x0), ry = Math.min(C.HEIGHT[j], C.ARCH_K * rx * rx, 0.75 * (1 + C.AIR_FIELD - top - 0.02)), hh = (4 / 3) * ry;
      var P0 = [x0, top], P1 = [x0, top + hh], P3 = [xi, 1];
      var hh2 = Math.min(hh, 0.6 * (xi - x0) / Math.max(Math.sin(tha), 1e-9));   /* geometric safety only: keeps the end handle between the start and the landing point */
      var P2 = [xi - hh2 * Math.sin(tha), 1 + hh2 * Math.cos(tha)];
      var L2 = 1 - C.L1 * Math.cos(thd) - (C.RUN * td - C.L1 * Math.sin(thd)) / (C.TURN * td);   /* height of the end handle above the ground: handle P1->P2 leans by TURN*theta_d from the vertical */
      var air = piece('air', [P0, P1, P2, P3]), dl = piece('diel', [P3, [xi + C.L1 * Math.sin(thd), 1 - C.L1 * Math.cos(thd)], [xg, L2], [xg, 0]]);
      add('fringe', 1, 'top', [air, dl]); add('fringe', -1, 'top', [piece('air', mirrorCtrl(air.ctrl)), piece('diel', mirrorCtrl(dl.ctrl))]);
    }
    for (i = 0; i < lines.length; i++) {
      var f = lines[i].pieces[0].ctrl[0], l = lines[i].pieces[lines[i].pieces.length - 1].ctrl[3]; lines[i].start = [f[0], f[1]]; lines[i].end = [l[0], l[1]];
    }
    return { u: u, a: a, tau: tau, er: er, xw: a + C.W_MARGIN, ymax: 1 + C.AIR_FIELD, lines: lines, movedTop: alloc.moved, counts: { nAir: nAir, nBe: nBe, nD: xs.length } };
  }

  /* ------------------------------------------------------------------ curve utilities */
  function bez(c, t) {
    var s = 1 - t, b0 = s * s * s, b1 = 3 * s * s * t, b2 = 3 * s * t * t, b3 = t * t * t;
    return [b0 * c[0][0] + b1 * c[1][0] + b2 * c[2][0] + b3 * c[3][0], b0 * c[0][1] + b1 * c[1][1] + b2 * c[2][1] + b3 * c[3][1]];
  }
  function dbez(c, t) {
    var s = 1 - t, a0 = 3 * s * s, a1 = 6 * s * t, a2 = 3 * t * t;
    return [a0 * (c[1][0] - c[0][0]) + a1 * (c[2][0] - c[1][0]) + a2 * (c[3][0] - c[2][0]), a0 * (c[1][1] - c[0][1]) + a1 * (c[2][1] - c[1][1]) + a2 * (c[3][1] - c[2][1])];
  }
  /* polyline of a line: n samples per piece; returns {pts, jn} (jn = index of the interface junction for two-piece lines) */
  function sampleLine(line, n) {
    n = n || 160; var pts = [], jn = null;
    for (var k = 0; k < line.pieces.length; k++) {
      for (var i = (k === 0 ? 0 : 1); i < n; i++) { pts.push(bez(line.pieces[k].ctrl, i / (n - 1))); }
      if (k === 0 && line.pieces.length > 1) { jn = pts.length - 1; }
    }
    return { pts: pts, jn: jn };
  }
  function unit(v) { var L = Math.hypot(v[0], v[1]); return L > 0 ? [v[0] / L, v[1] / L] : [0, 0]; }
  function startTangent(line) { return unit(dbez(line.pieces[0].ctrl, 0)); }
  function endTangent(line) { return unit(dbez(line.pieces[line.pieces.length - 1].ctrl, 1)); }
  /* arrowhead placement: on the dielectric piece (the last piece), pointing in the direction of travel strip -> ground */
  function arrowSpec(line, tFrac) {
    var pc = line.pieces[line.pieces.length - 1], t = isNum(tFrac) ? tFrac : (line.pieces.length === 1 ? 0.5 : 0.62), p = bez(pc.ctrl, t), d = unit(dbez(pc.ctrl, t));
    return { x: p[0], y: p[1], dx: d[0], dy: d[1] };
  }
  /* SVG path data of a line in drawing units: M x y C ...  (exact cubic pieces, no sampling) */
  function pathData(line, tx) {
    var d = '';
    for (var k = 0; k < line.pieces.length; k++) {
      var c = line.pieces[k].ctrl.map(tx);
      if (k === 0) { d += 'M' + r6(c[0][0]) + ' ' + r6(c[0][1]); }
      d += 'C' + r6(c[1][0]) + ' ' + r6(c[1][1]) + ' ' + r6(c[2][0]) + ' ' + r6(c[2][1]) + ' ' + r6(c[3][0]) + ' ' + r6(c[3][1]);
    }
    return d;
  }

  /* ------------------------------------------------------------------ 2/3. scaling, layout and SVG rendering */
  var K = { VB: 700, P_MAX: 70, Y_UNITS: 205, GROUND: 9, ARROW_CSS: 9, TXT_W: 0.6, LINE_CSS: 1.7 };
  var RED = '#c0392b', INK = '#27465a', DIM = '#40596b';
  function T(x, y, str, o) {
    return '<text x="' + r6(x) + '" y="' + r6(y) + '" font-size="' + r6(o.size) + '"' + (o.bold ? ' font-weight="700"' : '') + ' text-anchor="' + (o.anchor || 'middle') + '" fill="' + (o.fill || INK) +
      '" stroke="#f9fbfd" stroke-width="' + r6(o.size * 0.22) + '" paint-order="stroke" stroke-linejoin="round" data-role="' + o.role + '">' + esc(str) + '</text>';
  }
  function textBox(x, y, str, size, anchor) {      /* conservative estimate of a text box (drawing units): width 0.6 em per character, height 1.2 em */
    var w = K.TXT_W * size * str.length, x0 = anchor === 'end' ? x - w : anchor === 'start' ? x : x - w / 2;
    return { x0: x0, x1: x0 + w, y0: y - size * 0.95, y1: y + size * 0.3 };
  }
  function boxHitsPts(b, pts, pad) { for (var i = 0; i < pts.length; i++) { if (pts[i][0] > b.x0 - pad && pts[i][0] < b.x1 + pad && pts[i][1] > b.y0 - pad && pts[i][1] < b.y1 + pad) { return true; } } return false; }
  function boxesOverlap(a, b) { return !(a.x1 < b.x0 || b.x1 < a.x0 || a.y1 < b.y0 || b.y1 < a.y0); }

  /* model: { u: W/h, tau: true t/h, er }.  opts: { cssWidth | kappa }.  Pure: no DOM, no engine call. */
  function render(model, opts) {
    opts = opts || {};
    var k = isNum(opts.kappa) ? opts.kappa : G.kappaFromWidth(opts.cssWidth), F = G.fonts(k), VB = K.VB, u = model.u, er = model.er, a = u / 2;
    var Ml = 16, Mr = F.sym * 0.9 + 34, Mt = F.sym * 1.3 + 26, gh = K.GROUND, Mb = gh + F.name * 1.35 + 10;
    var xw = a + C.W_MARGIN, ymax = 1 + C.AIR_FIELD, plotW = VB - Ml - Mr;
    var ppu = Math.min(K.P_MAX, plotW / (2 * xw), K.Y_UNITS / ymax), th = G.thickness(u, model.tau, ppu, k), tau = th.tauDraw;
    var x0 = Ml + (plotW - 2 * xw * ppu) / 2, x1 = x0 + 2 * xw * ppu, cx = (x0 + x1) / 2, yTop = Mt, yI = Mt + (ymax - 1) * ppu, yG = yI + ppu;
    var H = Math.ceil(yG + gh + F.name * 1.35 + 10);
    function tx(p) { return [cx + p[0] * ppu, yG - p[1] * ppu]; }
    var M = build(u, tau, er), b = '', i, j, parts = [];
    /* regions */
    b += '<rect x="' + r6(x0) + '" y="' + r6(yTop) + '" width="' + r6(x1 - x0) + '" height="' + r6(yI - yTop) + '" fill="var(--air,#f2f7fb)" stroke="none" data-role="air"/>';
    b += '<rect x="' + r6(x0) + '" y="' + r6(yI) + '" width="' + r6(x1 - x0) + '" height="' + r6(ppu) + '" fill="var(--sub)" stroke="none" data-role="substrate"/>';
    b += '<rect x="' + r6(x0) + '" y="' + r6(yG) + '" width="' + r6(x1 - x0) + '" height="' + r6(gh) + '" fill="var(--gnd)" stroke="var(--gnd-e)" stroke-width="1" data-role="ground"/>';
    b += '<rect x="' + r6(x0) + '" y="' + r6(yTop) + '" width="' + r6(x1 - x0) + '" height="' + r6(yG + gh - yTop) + '" fill="none" stroke="#9fb3c2" stroke-width="1" stroke-dasharray="4 3" data-role="window"/>';
    /* geometry of the displayed strip (the attachment surfaces) */
    var wS = u * ppu, tS = tau * ppu, xl = cx - wS / 2, xr = cx + wS / 2, sw = Math.max(1, 1.5 * k), thin = wS / k < 6, how = th.zero ? 'line' : 'normal', strip = '';
    var yTopS = yI - tS;
    /* dimension W (above the plot) with extension lines drawn BEHIND the field lines; h on the right */
    var yW = Mt - 10, dimA = 'stroke="' + DIM + '" stroke-width="' + r6(1.3 * Math.max(1, Math.min(k, 1.8))) + '" fill="none"';
    b += '<path d="M' + r6(xl) + ' ' + r6(yTopS - 2) + 'V' + r6(yW - 4) + 'M' + r6(xr) + ' ' + r6(yTopS - 2) + 'V' + r6(yW - 4) + '" stroke="' + DIM + '" stroke-width="' + r6(Math.max(0.8, 0.9 * Math.min(k, 1.8))) + '" stroke-dasharray="3 3" opacity="0.65" fill="none" data-role="dim-ext"/>';
    /* field lines */
    var strokeW = r6(K.LINE_CSS * Math.min(k, 1.8)), paths = '', arrows = [], ar = [];
    M.lines.forEach(function (l) { var d = pathData(l, tx); paths += '<path d="' + d + '" fill="none" stroke="' + RED + '" stroke-width="' + strokeW + '" stroke-linecap="round" data-role="efield-line" data-kind="' + l.kind + '" data-family="' + l.family + '"/>'; });
    /* arrowhead placement (presentation only; the lines are not changed).  Each line takes the candidate position along its dielectric piece with the largest clearance to the OTHER lines
     * and to the arrowheads already placed; the arrowhead is then sized from the smallest clearance (nominal 9 CSS px long, reduced only where lines are closer). */
    var CAND = [0.62, 0.45, 0.78, 0.30, 0.90, 0.55, 0.70, 0.38, 0.84, 0.52, 0.66, 0.34, 0.74, 0.58, 0.48, 0.42, 0.82, 0.87, 0.26, 0.94], hwNom = 0.38 * K.ARROW_CSS * k, capC = hwNom / 0.7;
    var scr = M.lines.map(function (l) { return sampleLine(l, 80).pts.map(tx); });
    function segD(px, py, p0, p1) { var vx = p1[0] - p0[0], vy = p1[1] - p0[1], L2 = vx * vx + vy * vy, t = L2 ? Math.max(0, Math.min(1, ((px - p0[0]) * vx + (py - p0[1]) * vy) / L2)) : 0; return Math.hypot(px - (p0[0] + t * vx), py - (p0[1] + t * vy)); }
    function clearance(px, py, own) {
      var dm = 1e9, i2, q;
      for (i2 = 0; i2 < scr.length; i2++) { if (i2 === own) { continue; } var P = scr[i2]; for (q = 0; q < P.length - 1; q++) { var d = segD(px, py, P[q], P[q + 1]); if (d < dm) { dm = d; } } }
      return dm;
    }
    /* P53-V02: an arrowhead must stay out of the strip interior and above the ground-plane top (tested on the nominal size; the final, possibly smaller, head is a scaled copy about its centre and therefore inside it) */
    function headBad(pp, sp, scale) {
      var len = scale * hwNom / 0.38, hw = scale * hwNom, dx = sp.dx, dy = -sp.dy, nx = -dy, ny = dx, m = 0.6, i3, j3;
      var V = [[pp[0] + dx * len * 0.5, pp[1] + dy * len * 0.5], [pp[0] - dx * len * 0.5 + nx * hw, pp[1] - dy * len * 0.5 + ny * hw], [pp[0] - dx * len * 0.5 - nx * hw, pp[1] - dy * len * 0.5 - ny * hw]];
      for (i3 = 0; i3 < 3; i3++) {
        for (j3 = 0; j3 <= 12; j3++) {
          var f = j3 / 12, A = V[i3], B2 = V[(i3 + 1) % 3], x = A[0] + (B2[0] - A[0]) * f, y = A[1] + (B2[1] - A[1]) * f;
          if (y > yG - m) { return true; }
          if (x > xl - m && x < xr + m && y > yTopS - m && y < yI + m) { return true; }
        }
      }
      return false;
    }
    function place(l, li) {
      var single = l.pieces.length === 1, cands = single ? [0.5, 0.4, 0.6, 0.35, 0.7, 0.45, 0.55, 0.65, 0.75, 0.8, 0.3, 0.85] : CAND, best = null;
      cands.forEach(function (tc) {
        var sp = arrowSpec(l, tc), pp = tx([sp.x, sp.y]), lenN = hwNom / 0.38, c, sC = 1, lo = 0, hi = 1, it;
        if (headBad(pp, sp, 1)) { for (it = 0; it < 9; it++) { var mid = 0.5 * (lo + hi); if (headBad(pp, sp, mid)) { hi = mid; } else { lo = mid; } } sC = lo; }   /* largest head scale that stays out of the strip and above the ground plane at this position */
        c = clearance(pp[0], pp[1], li);
        c = Math.min(c, clearance(pp[0] + sp.dx * lenN * 0.5, pp[1] - sp.dy * lenN * 0.5, li), clearance(pp[0] - sp.dx * lenN * 0.5, pp[1] + sp.dy * lenN * 0.5, li));
        ar.forEach(function (q) { if (q.li === li) { return; } var d = 0.5 * Math.hypot(q.x - pp[0], q.y - pp[1]); if (d < c) { c = d; } });
        c = Math.min(c, capC);
        var eff = Math.min(sC, 0.7 * c / hwNom);
        if (!best || eff > best.eff + 1e-9 || (Math.abs(eff - best.eff) <= 1e-9 && c > best.c)) { best = { c: c, eff: eff, sp: sp, pp: pp }; }
      });
      return { x: best.pp[0], y: best.pp[1], dx: best.sp.dx, dy: -best.sp.dy, line: l, c: best.c, eff: best.eff, li: li };
    }
    M.lines.forEach(function (l, li) { ar.push(place(l, li)); });
    /* refinement: each arrowhead is re-placed once more against all the others (staggering neighbouring heads vertically opens up the room) */
    for (var pass = 0; pass < 3; pass++) { M.lines.forEach(function (l, li) { ar[li] = place(l, li); }); }

    var emin = 1; ar.forEach(function (q) { if (q.eff < emin) { emin = q.eff; } });
    var hw = emin * hwNom, len = hw / 0.38, arrowSvg = '';
    ar.forEach(function (q) {
      var nx = -q.dy, ny = q.dx, tipX = q.x + q.dx * len * 0.5, tipY = q.y + q.dy * len * 0.5, bx = q.x - q.dx * len * 0.5, by = q.y - q.dy * len * 0.5;
      q.poly = [[tipX, tipY], [bx + nx * hw, by + ny * hw], [bx - nx * hw, by - ny * hw]];
      arrowSvg += '<path d="M' + r6(q.poly[0][0]) + ' ' + r6(q.poly[0][1]) + 'L' + r6(q.poly[1][0]) + ' ' + r6(q.poly[1][1]) + 'L' + r6(q.poly[2][0]) + ' ' + r6(q.poly[2][1]) + 'Z" fill="' + RED + '" stroke="none" data-role="efield-arrow" data-dir="' + r6(q.dx) + ',' + r6(q.dy) + '"/>';
    });
    b += '<g data-role="efield-lines">' + paths + '</g><g data-role="efield-arrows">' + arrowSvg + '</g>';
    /* strip (drawn after the lines so every line visibly starts on its surface) */
    if (th.zero) { strip = '<path d="M' + r6(xl) + ' ' + r6(yI) + 'H' + r6(xr) + '" stroke="var(--strip-e)" stroke-width="' + r6(Math.max(2.5, 1.5 * k * 1.5)) + '" data-role="strip" data-zero="1"/>'; }
    else if (thin) {
      var d1 = sw / 2, d2 = sw / 2 + 0.25 * k, fitsIns = wS > 2 * d1 && tS > 2 * d1, fitsIns2 = wS > 2 * d2 && tS > 2 * d2;
      if (fitsIns && fitsIns2) { strip = '<rect x="' + r6(xl) + '" y="' + r6(yTopS) + '" width="' + r6(wS) + '" height="' + r6(tS) + '" fill="var(--strip)" stroke="none" data-role="strip"/><rect x="' + r6(xl + d1) + '" y="' + r6(yTopS + d1) + '" width="' + r6(wS - 2 * d1) + '" height="' + r6(tS - 2 * d1) + '" fill="none" stroke="var(--strip-e)" stroke-width="' + r6(sw) + '" data-role="strip-outline" data-outline="inset"/>'; how = 'inset'; }
      else { strip = '<rect x="' + r6(xl) + '" y="' + r6(yTopS) + '" width="' + r6(wS) + '" height="' + r6(tS) + '" fill="var(--strip-e)" stroke="none" data-role="strip" data-outline="solid"/>'; how = 'solid'; }
    } else { strip = '<rect x="' + r6(xl) + '" y="' + r6(yTopS) + '" width="' + r6(wS) + '" height="' + r6(tS) + '" fill="var(--strip)" stroke="var(--strip-e)" stroke-width="' + r6(Math.min(sw, Math.max(0.5, tS / 3))) + '" data-role="strip"/>'; }
    b += strip;
    /* dimension W */
    if (wS >= 2.4 * F.sym) { b += '<path d="M' + r6(xl) + ' ' + r6(yW) + 'H' + r6(xr) + '" ' + dimA + ' marker-start="url(#ga)" marker-end="url(#ga)" data-role="dim-W"/>'; }
    else { b += '<path d="M' + r6(xl - 3 * F.sym) + ' ' + r6(yW) + 'H' + r6(xl) + '" ' + dimA + ' marker-end="url(#ga)" data-role="dim-W"/><path d="M' + r6(xr + 3 * F.sym) + ' ' + r6(yW) + 'H' + r6(xr) + '" ' + dimA + ' marker-end="url(#ga)" data-role="dim-W"/>'; }
    b += T(cx, yW - 9, 'W', { size: F.sym, bold: 1, role: 'lbl-W' });
    var xh = x1 + 14;
    b += '<path d="M' + r6(x1) + ' ' + r6(yI) + 'H' + r6(xh + 6) + 'M' + r6(x1) + ' ' + r6(yG) + 'H' + r6(xh + 6) + '" ' + dimA + ' data-role="dim-ext-h"/><path d="M' + r6(xh) + ' ' + r6(yI) + 'V' + r6(yG) + '" ' + dimA + ' marker-start="url(#ga)" marker-end="url(#ga)" data-role="dim-h"/>';
    b += T(xh + 9, (yI + yG) / 2 + F.sym * 0.35, 'h', { size: F.sym, bold: 1, anchor: 'start', role: 'lbl-h' });
    /* labels: placed only where their (conservatively estimated) box avoids every field line, arrowhead and earlier label; otherwise listed in the key */
    var envPts = []; M.lines.forEach(function (l) { sampleLine(l, 40).pts.forEach(function (p) { envPts.push(tx(p)); }); });
    ar.forEach(function (q) { q.poly.forEach(function (p) { envPts.push(p); }); }); envPts.push([xl, yI], [xr, yI], [xl, yTopS], [xr, yTopS]);
    var placed = [], labels = {}, epsStr = 'εr = ' + sig(er, 6);
    function tryLabel(name, variants, cands, size, fill, role, allowOverLines) {
      for (var vi = 0; vi < variants.length; vi++) for (var ci = 0; ci < cands.length; ci++) {
        var c = cands[ci], bx = textBox(c.x, c.y, variants[vi], size, c.anchor);
        if (bx.x0 < x0 + 2 || bx.x1 > x1 - 2 + (c.outside ? 1e9 : 0) || bx.y0 < yTop - (c.outside ? 1e9 : 0)) { continue; }
        if (!allowOverLines && boxHitsPts(bx, envPts, 2)) { continue; }
        if (placed.some(function (q) { return boxesOverlap(bx, q); })) { continue; }
        placed.push(bx); labels[name] = { placed: true, text: variants[vi] }; b += T(c.x, c.y, variants[vi], { size: size, anchor: c.anchor, fill: fill, role: role }); return;
      }
      labels[name] = { placed: false };
    }
    var nm = F.name;
    tryLabel('air', ['Air (εr = 1)', 'Air'], [{ x: x1 - 8, y: yTop + nm + 6, anchor: 'end' }, { x: x0 + 8, y: yTop + nm + 6, anchor: 'start' }], nm, '#5d7385', 'lbl-air', false);
    tryLabel('substrate', ['Dielectric substrate · ' + epsStr, 'Substrate · ' + epsStr, epsStr], [{ x: x1 - 8, y: yI + ppu / 2 + nm * 0.35, anchor: 'end' }, { x: x0 + 8, y: yI + ppu / 2 + nm * 0.35, anchor: 'start' }], nm, '#1f5547', 'lbl-substrate', false);
    b += T(cx, yG + gh + nm * 1.05, 'Ground plane (−)', { size: nm, fill: '#5a3a17', role: 'lbl-ground' }); labels.ground = { placed: true, text: 'Ground plane (−)' };
    tryLabel('strip', ['Strip (+)'], [{ x: xr + 8, y: yI - tS - 4, anchor: 'start' }, { x: xl - 8, y: yI - tS - 4, anchor: 'end' }], nm, '#5b3d16', 'lbl-strip', false);
    var disc = ['Cross-section preserves the W:h proportion.'];
    if (th.zero) { disc.push('Zero-thickness strip drawn as a line.'); } else if (th.exaggerated) { disc.push('Conductor thickness exaggerated ×' + sig(th.k, 3) + ' for visibility (true t/h = ' + sig(model.tau, 3) + ').'); }
    if (thin && !th.zero) { disc.push('Thin conductor shown schematically.'); }
    var svg = '<svg viewBox="0 0 ' + VB + ' ' + H + '" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Schematic electric field lines between the microstrip and the ground plane" data-view="efield" data-kappa="' + r6(k) + '">' +
      '<defs><marker id="ga" markerUnits="userSpaceOnUse" markerWidth="9" markerHeight="9" refX="4.5" refY="4.5" orient="auto-start-reverse"><path d="M0 0L9 4.5L0 9Z" fill="' + DIM + '"/></marker></defs>' + b + '</svg>';
    return {
      svg: svg, disclosures: disc, kappa: k, viewBoxHeight: H, model: M,
      params: { ppu: ppu, xw: xw, ymax: ymax, tauTrue: model.tau, tauDraw: tau, exaggerated: th.exaggerated, k: th.k, zero: th.zero, thin: thin, outline: how, wDraw: wS, tDraw: tS, lines: M.lines.length, arrowHalfWidth: hw, arrowLength: len, arrowLimiter: (function () { var m = null; ar.forEach(function (q) { if (!m || q.eff < m.eff) { m = q; } }); return m ? { kind: m.line.kind, family: m.line.family, side: m.line.side, c: m.c, eff: m.eff, x0: m.line.start[0] } : null; })(),
        counts: M.counts, movedTop: M.movedTop, labels: labels, origin: { cx: cx, yI: yI, yG: yG, x0: x0, x1: x1, yTop: yTop } }
    };
  }

  /* ------------------------------------------------------------------ 4. state */
  var TEXT = {
    explanation: 'The electric field extends from the strip to the ground plane. It occupies both the dielectric substrate and the surrounding air. Near the strip edges, the field spreads outward, producing fringing fields. Microstrip therefore supports a quasi-TEM mode.',
    disclaimer: 'Qualitative illustration of the quasi-TEM electric field pattern. The lines are generated by geometric rules, not by an electromagnetic field solver. Their spacing and count do not represent field strength.',
    polarity: 'Idealized forward-wave snapshot: the strip is at higher potential and the ground plane is at the reference potential, carrying opposite charge. E points from the strip to the ground plane (downward under the strip). Direction pattern only; this is not the instantaneous field of a mismatched line.',
    spacing: 'Line spacing and count are schematic: they do not show field strength.',
    window: 'Dashed box = display window only, not a physical boundary; the ground plane and substrate continue beyond it.'
  };
  var MSG = {
    no_fresh_result: ['Run Simulation to see the electric field illustration', 'The illustration is drawn from the geometry of the most recent successful run. Enter values and press Run Simulation.'],
    unavailable: ['Electric field illustration unavailable for this case', 'The most recent run did not produce a supported result at the operating frequency, so no field illustration is drawn.']
  };
  /* avail: result of the approved G.fieldAvailability(fresh run).  Returns { kind: 'empty' | 'unavailable' | 'field', title, text, reason } */
  function fieldState(avail) {
    if (avail && avail.available) { return { kind: 'field', reason: avail.reason }; }
    var r = avail ? avail.reason : 'no_fresh_result';
    if (r === 'no_fresh_result') { return { kind: 'empty', title: MSG.no_fresh_result[0], text: MSG.no_fresh_result[1], reason: r }; }
    return { kind: 'unavailable', title: MSG.unavailable[0], text: MSG.unavailable[1], reason: r };
  }

  return {
    C: C, roundHalfEven: roundHalfEven, countsFor: countsFor, allocateTopX: allocateTopX, allocateTopXOriginal: allocateTopXOriginal, build: build,
    render: render, fieldState: fieldState, TEXT: TEXT, K: K,
    bez: bez, dbez: dbez, sampleLine: sampleLine, startTangent: startTangent, endTangent: endTangent, arrowSpec: arrowSpec, pathData: pathData,
    _G: G
  };
}));
