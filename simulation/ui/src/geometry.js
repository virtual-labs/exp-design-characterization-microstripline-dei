/* geometry.js -- Phase 5.2 dynamic geometry module (PURE: no DOM, no engine or validation calls, no unit conversion, no input validation).
 * It receives SI values that the approved pipeline already produced (result.geometry, or validateStudentInputs().engine) and turns them into
 * drawing parameters and SVG text.  Drawing units = user units of the SVG viewBox (700 wide).  CSS px = rendered pixels; kappa = drawing units
 * per CSS px (kappa = 700 / measured container width).  Normalised lengths are in units of h (u = W/h, tau = t/h, lam = L/h).
 * Rules: Phase 5.1 revision 2 sections 3, 4, 9 and P5-G10 (continuous length mapping). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) { module.exports = factory(); } else { root.MicrostripGeometry = factory(); }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var K = {
    VB_W: 700, P_MAX: 70, T_MIN_CSS: 3, TAU_CAP: 0.25, STROKE_MIN_CSS: 1.5, THIN_CSS: 6, NAME_CSS: 12.5, SYM_CSS: 14.5,
    CROSS_MARGIN: 3.6, TOP_H_MAX: 150, L_MIN_TOP: 160, L_MIN_3D: 120, ANG_FACTOR: 0.5, ANG_DEG: 30, GROUND_UNITS: 9, KAPPA_MIN: 0.7, KAPPA_MAX: 3
  };
  var NEUTRAL_MODEL = { u: 2.0, tau: 0.04, lam: 8.0 };       // generic proportions of the neutral schematic (not derived from any entered or calculated value)

  /* ------------------------------------------------------------------ basic helpers */
  function isNum(x) { return typeof x === 'number' && isFinite(x); }
  function r6(x) { return Math.round(x * 1e6) / 1e6; }
  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function sig(x, n) { var v = Number(Number(x).toPrecision(n || 6)); return String(v); }
  function kappaFromWidth(cssWidth) {
    if (!isNum(cssWidth) || cssWidth <= 0) { return 1; }
    return Math.min(K.KAPPA_MAX, Math.max(K.KAPPA_MIN, K.VB_W / cssWidth));
  }
  function viewBoxHeight(kappa) { return Math.round(Math.max(250, 120 + 80 * kappa)); }
  function fonts(kappa) { return { name: K.NAME_CSS * kappa, sym: K.SYM_CSS * kappa }; }

  /* ------------------------------------------------------------------ geometry source (pure state selection) */
  function drawable(g) {
    return !!g && isNum(g.W) && isNum(g.L) && isNum(g.h) && isNum(g.t) && isNum(g.er) && g.W > 0 && g.L > 0 && g.h > 0 && g.t >= 0 && g.er > 0;
  }
  function pick(g) { return { W: g.W, L: g.L, h: g.h, t: g.t, er: g.er }; }
  /* previewGate: Analysis input preview. Takes the SI engine inputs produced by the approved validation pathway and the engine POLICY constants
   * (read, never copied). Compares only; it does not calculate any microwave quantity. */
  function previewGate(mode, engine, policy) {
    if (mode !== 'analysis') { return { ok: false, geometry: null, reason: 'design_mode' }; }
    if (!engine || !drawable(engine) ) { return { ok: false, geometry: null, reason: 'entered_invalid' }; }
    var rt = policy && isNum(policy.rel_tol) ? policy.rel_tol : 0;
    var tn = engine.t / engine.h, tw = engine.t / engine.W;
    if (policy && isNum(policy.tn_max) && !(tn <= policy.tn_max * (1 + rt))) { return { ok: false, geometry: null, reason: 'entered_unsupported' }; }
    if (policy && isNum(policy.tw_max) && engine.t > 0 && !(tw <= policy.tw_max * (1 + rt))) { return { ok: false, geometry: null, reason: 'entered_unsupported' }; }
    return { ok: true, geometry: pick(engine), reason: null };
  }
  /* selectSource: a = { mode, run: {status, geometry}|null (FRESH run only), entered: previewGate() result|null } */
  function selectSource(a) {
    var run = a && a.run, mode = a && a.mode;
    if (run) {
      if (run.status === 'ok' && drawable(run.geometry)) { return { kind: 'result', geo: pick(run.geometry), reason: null }; }
      return { kind: 'neutral', geo: null, reason: run.status === 'ok' ? 'not_drawable' : 'run_not_supported' };
    }
    if (mode === 'analysis') {
      var e = a.entered;
      if (e && e.ok && drawable(e.geometry)) { return { kind: 'entered', geo: pick(e.geometry), reason: null }; }
      return { kind: 'neutral', geo: null, reason: (e && e.reason) || 'entered_invalid' };
    }
    return { kind: 'neutral', geo: null, reason: 'design_before_run' };
  }
  function model(src) {
    if (src.kind === 'neutral') { return { kind: 'neutral', u: NEUTRAL_MODEL.u, tau: NEUTRAL_MODEL.tau, lam: NEUTRAL_MODEL.lam, er: null, geo: null }; }
    var g = src.geo;
    return { kind: src.kind, u: g.W / g.h, tau: g.t / g.h, lam: g.L / g.h, er: g.er, geo: g };
  }
  /* P5-09: field availability predicate for the future E/H views (no field is drawn in Phase 5.2). fresh = { out: {status, result} } or null */
  function fieldAvailability(fresh) {
    if (!fresh || !fresh.out) { return { available: false, reason: 'no_fresh_result' }; }
    var o = fresh.out;
    if (o.status !== 'ok' || !o.result) { return { available: false, reason: 'unsupported_' + String(o.status) }; }
    var a = o.result.at_f0;
    if (!a || a.status !== 'ok') { return { available: false, reason: 'f0_not_supported' }; }
    if (!drawable(o.result.geometry)) { return { available: false, reason: 'geometry_not_drawable' }; }
    return { available: true, reason: a.loss_status === 'conductor_loss_unavailable' ? 'ok_loss_unavailable' : a.loss_status === 'ideal_lossless' ? 'ok_ideal_lossless' : 'ok' };
  }

  /* ------------------------------------------------------------------ scale rules */
  /* thickness (normalised): tau_draw = max(tau, min(max(tau, tauLo), u/2, TAU_CAP)); tauLo = T_MIN_CSS*kappa/ppu */
  function thickness(u, tau, ppu, kappa) {
    var tauLo = K.T_MIN_CSS * kappa / ppu, zero = !(tau > 0), td = 0, exaggerated = false, k = 1;
    if (!zero) {
      td = Math.max(tau, Math.min(Math.max(tau, tauLo), 0.5 * u, K.TAU_CAP));
      exaggerated = td > tau * (1 + 1e-9); k = exaggerated ? td / tau : 1;
    }
    return { tauDraw: td, exaggerated: exaggerated, k: k, zero: zero, tauLo: tauLo };
  }
  /* continuous, non-decreasing length mapping (P5-G10) */
  function lengthMap(Ltrue, Lmin, Lmax) {
    var Ld = Math.min(Lmax, Math.max(Lmin, Ltrue));
    return { Ldraw: Ld, mode: Ltrue < Lmin ? 'expanded' : Ltrue > Lmax ? 'compressed' : 'true' };
  }
  function lengthNote(mode) {
    return mode === 'expanded' ? 'Length expanded for visibility; not to scale.' : mode === 'compressed' ? 'Length compressed; not to scale.' : 'Length drawn to scale.';
  }

  /* ------------------------------------------------------------------ SVG primitives */
  var INK = '#27465a', DIM = '#40596b';
  function T(x, y, s, o) {
    o = o || {};
    return '<text x="' + r6(x) + '" y="' + r6(y) + '" font-size="' + r6(o.size) + '"' + (o.bold ? ' font-weight="700"' : '') + (o.italic ? ' font-style="italic"' : '') +
      ' text-anchor="' + (o.anchor || 'middle') + '" fill="' + (o.fill || INK) + '"' + (o.halo === false ? '' : ' stroke="#f9fbfd" stroke-width="' + r6(o.size * 0.22) + '" paint-order="stroke" stroke-linejoin="round"') +
      (o.role ? ' data-role="' + o.role + '"' : '') + '>' + esc(s) + '</text>';
  }
  function dimAttr(kappa) { return 'stroke="' + DIM + '" stroke-width="' + r6(1.3 * Math.max(1, Math.min(kappa, 1.8))) + '" fill="none"'; }
  function line(d, kappa) { return '<path d="' + d + '" ' + dimAttr(kappa) + '/>'; }
  function arrow2(d, kappa) { return '<path d="' + d + '" ' + dimAttr(kappa) + ' marker-start="url(#ga)" marker-end="url(#ga)"/>'; }
  function arrow1(d, kappa) { return '<path d="' + d + '" ' + dimAttr(kappa) + ' marker-end="url(#ga)"/>'; }
  function defs() { return '<defs><marker id="ga" markerUnits="userSpaceOnUse" markerWidth="9" markerHeight="9" refX="4.5" refY="4.5" orient="auto-start-reverse"><path d="M0 0L9 4.5L0 9Z" fill="' + DIM + '"/></marker></defs>'; }
  function rect(x, y, w, h, fill, stroke, role, sw) {
    return '<rect x="' + r6(x) + '" y="' + r6(y) + '" width="' + r6(w) + '" height="' + r6(h) + '" fill="' + fill + '" stroke="' + stroke + '" stroke-width="' + r6(sw || 1) + '"' + (role ? ' data-role="' + role + '"' : '') + '/>';
  }
  function poly(pts, fill, stroke, role, sw) {
    return '<path d="M' + pts.map(function (p) { return r6(p[0]) + ' ' + r6(p[1]); }).join('L') + 'Z" fill="' + fill + '" stroke="' + stroke + '" stroke-width="' + r6(sw || 1) + '" stroke-linejoin="round"' + (role ? ' data-role="' + role + '"' : '') + '/>';
  }
  /* Inset of a convex polygon by d (miter offset of every edge towards the interior); null when it collapses. */
  function insetConvex(P, d) {
    var n = P.length, A = 0, i, E = [], N = [], Q = [];
    for (i = 0; i < n; i++) { var a = P[i], b = P[(i + 1) % n]; A += a[0] * b[1] - b[0] * a[1]; }
    if (Math.abs(A) < 1e-9) { return null; }
    var sg = A > 0 ? 1 : -1;
    for (i = 0; i < n; i++) {
      var p0 = P[i], p1 = P[(i + 1) % n], dx = p1[0] - p0[0], dy = p1[1] - p0[1], L = Math.hypot(dx, dy);
      if (L < 1e-9) { return null; }
      E.push([dx / L, dy / L]); N.push([-sg * dy / L, sg * dx / L]);
    }
    for (i = 0; i < n; i++) {
      var j = (i + n - 1) % n, pj = [P[j][0] + N[j][0] * d, P[j][1] + N[j][1] * d], pi = [P[i][0] + N[i][0] * d, P[i][1] + N[i][1] * d], ej = E[j], ei = E[i], cr = ej[0] * ei[1] - ej[1] * ei[0];
      if (Math.abs(cr) < 1e-9) { return null; }
      var t = ((pi[0] - pj[0]) * ei[1] - (pi[1] - pj[1]) * ei[0]) / cr;
      Q.push([pj[0] + ej[0] * t, pj[1] + ej[1] * t]);
    }
    var A2 = 0;
    for (i = 0; i < n; i++) { var c = Q[i], e = Q[(i + 1) % n]; A2 += c[0] * e[1] - e[0] * c[1]; if ((e[0] - c[0]) * E[i][0] + (e[1] - c[1]) * E[i][1] <= 0) { return null; } }
    return A2 * A > 0 ? Q : null;
  }
  /* Thin-conductor outline (G52-S3 / P52-C01): the fill keeps the true outline; the >= 1.5 CSS px edge stroke is drawn INSIDE it so the strip is never widened. */
  function outlinePath(Q, edge, sw, role, how) {
    return '<path d="M' + Q.map(function (q) { return r6(q[0]) + ' ' + r6(q[1]); }).join('L') + 'Z" fill="none" stroke="' + edge + '" stroke-width="' + r6(sw) + '" stroke-linejoin="miter" stroke-miterlimit="8" data-role="' + role + '-outline" data-outline="' + how + '"/>';
  }
  function thinFace(pts, fill, edge, role, k, asRect) {
    /* inset outline of K.STROKE_MIN_CSS when it fits and still leaves a >= 0.25 CSS px inner band; otherwise the face is smaller than two outline widths and is drawn SOLID in the edge colour at its
       true extent (P52-C01, proposed amendment AM2-1): a 1.5 CSS px stroke can neither be inset nor be centred without widening the strip. */
    var sw = K.STROKE_MIN_CSS * k, ins = insetConvex(pts, sw / 2), ins2 = insetConvex(pts, sw / 2 + 0.25 * k), mk = function (f) { return asRect ? rect(pts[0][0], pts[0][1], pts[1][0] - pts[0][0], pts[2][1] - pts[1][1], f, 'none', role, 0) : poly(pts, f, 'none', role, 0); };
    if (ins && ins2) { return { svg: mk(fill) + outlinePath(ins, edge, sw, role, 'inset'), how: 'inset', sw: sw }; }
    return { svg: mk(edge).replace('/>', ' data-outline="solid"/>'), how: 'solid', sw: 0 };
  }
  function breakGlyph(cx, y0, y1, kappa) {
    var s = 6 * kappa, w = 'var(--geo-card,#f9fbfd)';
    return '<path d="M' + r6(cx - s) + ' ' + r6(y0) + 'L' + r6(cx - s * 0.1) + ' ' + r6(y1) + 'L' + r6(cx + s * 1.1) + ' ' + r6(y1) + 'L' + r6(cx + s * 0.2) + ' ' + r6(y0) + 'Z" fill="' + w + '" stroke="none" data-role="break-gap"/>' +
      '<path d="M' + r6(cx - s) + ' ' + r6(y0) + 'L' + r6(cx - s * 0.1) + ' ' + r6(y1) + 'M' + r6(cx + s * 0.2) + ' ' + r6(y0) + 'L' + r6(cx + s * 1.1) + ' ' + r6(y1) + '" stroke="' + INK + '" stroke-width="' + r6(1.6 * Math.min(kappa, 1.8)) + '" fill="none" data-role="break-glyph"/>';
  }
  function epsText(er, kind) { return kind === 'neutral' || er === null ? 'εr' : 'εr = ' + sig(er, 6); }

  function centred(body, contentH, H) { var oy = Math.max(0, (H - contentH) / 2); return oy > 0.01 ? '<g transform="translate(0 ' + r6(oy) + ')" data-role="content">' + body + '</g>' : body; }

  /* ------------------------------------------------------------------ CROSS-SECTION (x-y plane) */
  function drawCross(M, o) {
    var k = o.kappa, F = fonts(k), H = o.H, VB = K.VB_W, narrow = k > 1.5;
    var Ml = 16, Mr = F.sym * 0.9 + 34, Mt = F.sym * 1.3 + 26, Mb = K.GROUND_UNITS + F.name * 1.35 + 10;
    var plotW = VB - Ml - Mr, plotH = H - Mt - Mb, airMin = 3.4 * F.name, xw = M.u / 2 + K.CROSS_MARGIN;
    var ppu = Math.min(K.P_MAX, plotW / (2 * xw), plotH - airMin), th = thickness(M.u, M.tau, ppu, k);
    var airH = Math.min(Math.max(ppu, airMin), plotH - ppu), x0 = Ml + (plotW - 2 * xw * ppu) / 2, x1 = x0 + 2 * xw * ppu, cx = (x0 + x1) / 2;
    var yT = Mt, yI = Mt + airH, yG = yI + ppu, gh = K.GROUND_UNITS, wS = M.u * ppu, tS = th.tauDraw * ppu, xl = cx - wS / 2, xr = cx + wS / 2;
    var sw = r6(Math.max(1, K.STROKE_MIN_CSS * k)), wCss = wS / k, thin = wCss < K.THIN_CSS, b = '', outl = th.zero ? 'line' : 'normal', outW = 0;
    b += rect(x0, yT, x1 - x0, airH, 'var(--air,#f2f7fb)', '#dbe6ee', 'air', 1);
    b += rect(x0, yI, x1 - x0, ppu, 'var(--sub)', 'var(--sub-e)', 'substrate', 1);
    b += rect(x0, yG, x1 - x0, gh, 'var(--gnd)', 'var(--gnd-e)', 'ground', 1);
    if (th.zero) { outW = Math.max(2.5, K.STROKE_MIN_CSS * k * 1.5); b += '<path d="M' + r6(xl) + ' ' + r6(yI) + 'H' + r6(xr) + '" stroke="var(--strip-e)" stroke-width="' + r6(outW) + '" data-role="strip" data-zero="1"/>'; }
    else if (thin) { var tf = thinFace([[xl, yI - tS], [xl + wS, yI - tS], [xl + wS, yI], [xl, yI]], 'var(--strip)', 'var(--strip-e)', 'strip', k, true); b += tf.svg; outl = tf.how; outW = tf.sw; }
    else { b += rect(xl, yI - tS, wS, tS, 'var(--strip)', 'var(--strip-e)', 'strip', Math.min(sw, Math.max(0.5, tS / 3))); }
    var yW = Mt - 10, tickTop = yW - 4, tickBot = yI - tS - 3;
    b += line('M' + r6(xl) + ' ' + r6(tickBot) + 'V' + r6(tickTop) + 'M' + r6(xr) + ' ' + r6(tickBot) + 'V' + r6(tickTop), k);
    if (wS >= 2.4 * F.sym) { b += arrow2('M' + r6(xl) + ' ' + r6(yW) + 'H' + r6(xr), k); }
    else { b += arrow1('M' + r6(xl - 3 * F.sym) + ' ' + r6(yW) + 'H' + r6(xl), k) + arrow1('M' + r6(xr + 3 * F.sym) + ' ' + r6(yW) + 'H' + r6(xr), k); }
    b += T(cx, yW - 9, 'W', { size: F.sym, bold: 1, role: 'lbl-W' });
    var xh = x1 + 14;
    b += line('M' + r6(x1) + ' ' + r6(yI) + 'H' + r6(xh + 6) + 'M' + r6(x1) + ' ' + r6(yG) + 'H' + r6(xh + 6), k) + arrow2('M' + r6(xh) + ' ' + r6(yI) + 'V' + r6(yG), k);
    b += T(xh + 9, (yI + yG) / 2 + F.sym * 0.35, 'h', { size: F.sym, bold: 1, anchor: 'start', role: 'lbl-h' });
    var yMid = yI - tS / 2, ex = 0.8 * F.sym + 10, ey = 0.6 * F.sym + 8;
    if (th.zero) {
      b += line('M' + r6(xl) + ' ' + r6(yI) + 'L' + r6(xl - ex) + ' ' + r6(yI - ey), k) + T(xl - ex - 3, yI - ey - 2, 't = 0', { size: F.sym, bold: 1, anchor: 'end', role: 'lbl-t' });
    } else {
      b += line('M' + r6(xl) + ' ' + r6(yMid) + 'L' + r6(xl - ex) + ' ' + r6(yMid - ey), k) + T(xl - ex - 3, yMid - ey - 2, 't', { size: F.sym, bold: 1, anchor: 'end', role: 'lbl-t' });
    }
    b += T(x1 - 8, yT + F.name + 6, 'Air (εr = 1)', { size: F.name, anchor: 'end', fill: '#5d7385', role: 'lbl-air' });
    b += T(xr + 8, yI - 4, 'Strip', { size: F.name, anchor: 'start', fill: '#5b3d16', role: 'lbl-strip' });
    var subTxt = (narrow ? 'Substrate · ' : 'Dielectric substrate · ') + epsText(M.er, M.kind);
    b += T(cx, yI + ppu / 2 + F.name * 0.35, subTxt, { size: F.name, fill: '#1f5547', role: 'lbl-substrate' });
    b += T(cx, yG + gh + F.name * 1.05, narrow ? 'Ground' : 'Ground plane', { size: F.name, fill: '#5a3a17', role: 'lbl-ground' });
    var disc = ['Cross-section preserves the W:h proportion.'];
    if (th.zero) { disc.push('Zero-thickness strip drawn as a line.'); }
    else if (th.exaggerated) { disc.push('Conductor thickness exaggerated ×' + sig(th.k, 3) + ' for visibility.'); }
    if (thin) { disc.push('Thin conductor shown schematically.'); }
    return { body: centred(b, Mt + airH + ppu + gh + F.name * 1.35 + 10, H), disclosures: disc, params: { ppu: ppu, xw: xw, wDraw: wS, hDraw: ppu, tDraw: tS, tauDraw: th.tauDraw, exaggerated: th.exaggerated, k: th.k, zero: th.zero, thin: thin, wCss: wCss, outline: outl, outlineCss: outW / k } };
  }

  /* ------------------------------------------------------------------ TOP VIEW (x-z plane) */
  function drawTop(M, o) {
    var k = o.kappa, F = fonts(k), H = o.H, VB = K.VB_W, narrow = k > 1.5;
    var Mt = F.sym * 1.3 + 26, Mb = F.name * 1.35 + 14, plotH = H - Mt - Mb, TOPH = Math.min(K.TOP_H_MAX, plotH);
    var ppu = TOPH / (M.u + 2), Wd = M.u * ppu, Hs = (M.u + 2) * ppu, Ltrue = M.lam * ppu;
    var m = 32 + 1.2 * F.sym, Lmax = VB - 2 * m, Lmin = Math.min(K.L_MIN_TOP, Lmax), lm = lengthMap(Ltrue, Lmin, Lmax), Ld = lm.Ldraw;
    var x0 = (VB - Ld) / 2, x1 = x0 + Ld, yS = Mt, cy = yS + Hs / 2, yA = cy - Wd / 2, yB = cy + Wd / 2, b = '';
    b += rect(x0, yS, Ld, Hs, 'var(--sub)', 'var(--sub-e)', 'substrate', 1);
    var thinT = Wd / k < K.THIN_CSS, outl = 'normal', outW = 0;
    if (thinT) { var tf = thinFace([[x0, yA], [x1, yA], [x1, yB], [x0, yB]], 'var(--strip)', 'var(--strip-e)', 'strip', k, true); b += tf.svg; outl = tf.how; outW = tf.sw; }
    else { b += rect(x0, yA, Ld, Wd, 'var(--strip)', 'var(--strip-e)', 'strip', Math.min(1.5 * k, Math.max(0.5, Wd / 3))); }
    var yL = yS - 14;
    b += line('M' + r6(x0) + ' ' + r6(yS - 2) + 'V' + r6(yL - 6) + 'M' + r6(x1) + ' ' + r6(yS - 2) + 'V' + r6(yL - 6), k) + arrow2('M' + r6(x0) + ' ' + r6(yL) + 'H' + r6(x1), k);
    b += T((x0 + x1) / 2 + (lm.mode === 'compressed' ? 0 : 0), yL - 8, 'L', { size: F.sym, bold: 1, role: 'lbl-L' });
    if (lm.mode === 'compressed') { b += breakGlyph((x0 + x1) / 2, yS - 2, yS + Hs + 2, k); b += breakGlyph((x0 + x1) / 2, yL - 7, yL + 7, k); }
    var inside = Wd >= 1.5 * F.sym + 6, xW = x0 + Ld * 0.7;
    if (inside) {
      b += arrow2('M' + r6(xW) + ' ' + r6(yA) + 'V' + r6(yB), k) + T(xW + 8, cy + F.sym * 0.35, 'W', { size: F.sym, bold: 1, anchor: 'start', fill: '#4a3010', role: 'lbl-W' });
      b += T(x0 + 8, cy + F.name * 0.35, narrow ? 'Strip' : 'Signal strip', { size: F.name, anchor: 'start', fill: '#4a3010', role: 'lbl-strip' });
    } else {
      var al = Math.min(14, (yA - yS) * 0.5);
      b += arrow1('M' + r6(xW) + ' ' + r6(yA - al) + 'V' + r6(yA), k) + arrow1('M' + r6(xW) + ' ' + r6(yB + al) + 'V' + r6(yB), k);
      b += T(xW + 8, yA - al + F.sym * 0.35 + 2, 'W', { size: F.sym, bold: 1, anchor: 'start', fill: '#4a3010', role: 'lbl-W' });
      b += T(x0 + 8, yA - 5, narrow ? 'Strip' : 'Signal strip', { size: F.name, anchor: 'start', fill: '#4a3010', role: 'lbl-strip' });
    }
    var pl = Math.min(26, x0 - 8 - 4);
    b += arrow1('M' + r6(x0 - 4 - pl) + ' ' + r6(cy) + 'H' + r6(x0 - 3), k) + arrow1('M' + r6(x1 + 4 + pl) + ' ' + r6(cy) + 'H' + r6(x1 + 3), k);
    b += T(x0 - 6, cy - 8, 'P1', { size: F.sym, bold: 1, anchor: 'end', role: 'lbl-P1' }) + T(x1 + 6, cy - 8, 'P2', { size: F.sym, bold: 1, anchor: 'start', role: 'lbl-P2' });
    var yBt = yS + Hs + F.name * 1.15 + 6;
    b += T(16, yBt, narrow ? 'Substrate display window' : 'Substrate display window · ground plane below', { size: F.name, anchor: 'start', fill: '#1f5547', role: 'lbl-substrate' });
    b += arrow1('M' + r6(VB - 16 - 2.2 * F.name - 6 - 34) + ' ' + r6(yBt - F.name * 0.35) + 'H' + r6(VB - 16 - 2.2 * F.name - 6), k) + T(VB - 16, yBt, '+z', { size: F.name, bold: 1, anchor: 'end', role: 'lbl-z' });
    var disc = [lm.mode === 'true' ? 'Width and length are drawn to the same scale.' : lengthNote(lm.mode), 'Substrate edges are a display window, not dimensions.'];
    if (thinT) { disc.push('Thin conductor shown schematically.'); }
    return { body: centred(b, Mt + Hs + Mb, H), disclosures: disc, params: { thin: thinT, outline: outl, outlineCss: outW / k, wCss: Wd / k, ppu: ppu, wDraw: Wd, hsDraw: Hs, Ltrue: Ltrue, Lmin: Lmin, Lmax: Lmax, Ldraw: Ld, mode: lm.mode, x0: x0, x1: x1 } };
  }

  /* ------------------------------------------------------------------ 3D VIEW (oblique, z horizontal, width receding) */
  function draw3D(M, o) {
    var k = o.kappa, F = fonts(k), H = o.H, VB = K.VB_W, narrow = k > 1.5, a = K.ANG_DEG * Math.PI / 180, ex = K.ANG_FACTOR * Math.cos(a), ey = K.ANG_FACTOR * Math.sin(a);
    var D = M.u + 2, gh = K.GROUND_UNITS, Mt = 14 + F.sym * 0.9, Mb = 14 + F.sym * 1.25 + 8;
    var p = Math.min(50, (H - Mt - Mb - gh) / (1 + ey * D));
    var th = thickness(M.u, M.tau, p, k), tS = th.tauDraw * p;
    var mL = 22 + F.sym, mR = 44 + F.sym + (th.zero ? Math.max(0, 5 * F.sym - 72) : 0), Lmax = VB - mL - mR - D * p * ex /* zero thickness: room for the wider 't = 0' note */, Lmin = Math.min(K.L_MIN_3D, Lmax), Ltrue = M.lam * p, lm = lengthMap(Ltrue, Lmin, Lmax), Ld = lm.Ldraw;
    var dxT = D * p * ex, dyT = D * p * ey, xf0 = (VB - Ld - dxT) / 2 + 0, yb = Mt + dyT + p;          // yb = front ground-top line
    var S = function (z, yh, d) { return [xf0 + z + d * p * ex, yb - yh * p - d * p * ey]; };
    var b = '', g = 'var(--sub-e)';
    /* ground plane (illustrative thickness) */
    b += poly([[xf0, yb], [xf0 + Ld, yb], [xf0 + Ld, yb + gh], [xf0, yb + gh]], 'var(--gnd)', 'var(--gnd-e)', 'ground');
    b += poly([[xf0 + Ld, yb], [xf0 + Ld + dxT, yb - dyT], [xf0 + Ld + dxT, yb - dyT + gh], [xf0 + Ld, yb + gh]], 'var(--gnd-s)', 'var(--gnd-e)', 'ground-side');
    /* substrate: front, top, right */
    b += poly([[xf0, yb], [xf0 + Ld, yb], [xf0 + Ld, yb - p], [xf0, yb - p]], 'var(--sub)', g, 'substrate-front');
    b += poly([S(0, 1, 0), S(Ld, 1, 0), S(Ld, 1, D), S(0, 1, D)], 'var(--sub-top)', g, 'substrate-top');
    b += poly([S(Ld, 0, 0), S(Ld, 0, D), S(Ld, 1, D), S(Ld, 1, 0)], 'var(--sub-side)', g, 'substrate-side');
    /* strip on the top face: depth 1 .. 1+u, raised by tS */
    var d1 = 1, d2 = 1 + M.u, yv = function (z, d, up) { var q = S(z, 1, d); return [q[0], q[1] - up]; };
    var thin3 = M.u * p * ey / k < K.THIN_CSS, out3 = 'normal', ow3 = 0;           /* projected (foreshortened) strip width; see proposed clarification PC-1 */
    var face = function (pts, fill, role, swN) { if (thin3) { var tf = thinFace(pts, fill, 'var(--strip-e)', role, k, false); if (out3.indexOf(tf.how) < 0) { out3 = out3 === 'normal' ? tf.how : out3 + '+' + tf.how; } if (tf.sw) { ow3 = tf.sw; } return tf.svg; } return poly(pts, fill, 'var(--strip-e)', role, swN); };
    var stripTop = [yv(0, d1, th.zero ? 0 : tS), yv(Ld, d1, th.zero ? 0 : tS), yv(Ld, d2, th.zero ? 0 : tS), yv(0, d2, th.zero ? 0 : tS)];
    if (th.zero) { b += face(stripTop, 'var(--strip)', 'strip-top', 1.2 * Math.min(k, 1.8)); }
    else {
      var sws = Math.min(1.2 * k, Math.max(0.5, tS / 3));
      b += face([yv(0, d1, 0), yv(Ld, d1, 0), yv(Ld, d1, tS), yv(0, d1, tS)], 'var(--strip-s)', 'strip-front', sws);
      b += face([yv(Ld, d1, 0), yv(Ld, d2, 0), yv(Ld, d2, tS), yv(Ld, d1, tS)], 'var(--strip-s)', 'strip-end', sws);
      b += face(stripTop, 'var(--strip)', 'strip-top', sws);
    }
    /* port reference planes (P52-C02): dashed frames of the planes z = 0 and z = L through the strip end faces, spanning ground to just above the strip */
    var yTop = 1 + (th.zero ? 0 : th.tauDraw) + 0.14, yBot = -gh / p, kk = Math.min(k, 1.8), planes = '';
    [[0, 'port-plane-1'], [Ld, 'port-plane-2']].forEach(function (pl) {
      planes += '<path d="M' + [S(pl[0], yBot, 0), S(pl[0], yBot, D), S(pl[0], yTop, D), S(pl[0], yTop, 0)].map(function (q) { return r6(q[0]) + ' ' + r6(q[1]); }).join('L') + 'Z" fill="none" stroke="' + DIM + '" stroke-width="' + r6(1.1 * kk) + '" stroke-dasharray="' + r6(5 * kk) + ' ' + r6(4 * kk) + '" stroke-linejoin="round" data-role="' + pl[1] + '"/>';
    });
    b += planes;
    /* W dimension: along the depth direction at the z = 0 end of the strip, offset left */
    var wa = yv(0, d1, tS), wb = yv(0, d2, tS), off = 12 + 0.3 * F.sym, dl = Math.hypot(wb[0] - wa[0], wb[1] - wa[1]);
    var wa2 = [wa[0] - off, wa[1]], wb2 = [wb[0] - off, wb[1]];
    b += line('M' + r6(wa[0] - 2) + ' ' + r6(wa[1]) + 'H' + r6(wa2[0] - 4) + 'M' + r6(wb[0] - 2) + ' ' + r6(wb[1]) + 'H' + r6(wb2[0] - 4), k);
    if (dl >= 2.2 * F.sym) { b += arrow2('M' + r6(wa2[0]) + ' ' + r6(wa2[1]) + 'L' + r6(wb2[0]) + ' ' + r6(wb2[1]), k); }
    else {
      var ux = (wb[0] - wa[0]) / (dl || 1), uy = (wb[1] - wa[1]) / (dl || 1), ll = 2.2 * F.sym;
      var llA = ux > 1e-9 ? Math.min(ll, Math.max(0, (wa2[0] - 4) / ux)) : ll;          /* outside stub must stay inside the drawing (left edge) */
      b += arrow1('M' + r6(wa2[0] - ux * llA) + ' ' + r6(wa2[1] - uy * llA) + 'L' + r6(wa2[0]) + ' ' + r6(wa2[1]), k) + arrow1('M' + r6(wb2[0] + ux * ll) + ' ' + r6(wb2[1] + uy * ll) + 'L' + r6(wb2[0]) + ' ' + r6(wb2[1]), k);
    }
    b += T(wb2[0] - 6, wb2[1] - 3, 'W', { size: F.sym, bold: 1, anchor: 'end', role: 'lbl-W' });
    /* h dimension at the far right */
    var xh = xf0 + Ld + dxT + 16, hTop = S(Ld, 1, D), hBot = S(Ld, 0, D);
    b += line('M' + r6(xf0 + Ld + 2) + ' ' + r6(yb - p) + 'H' + r6(xh + 6) + 'M' + r6(xf0 + Ld + 2) + ' ' + r6(yb) + 'H' + r6(xh + 6), k);
    b += arrow2('M' + r6(xh) + ' ' + r6(yb - p) + 'V' + r6(yb), k) + T(xh + 9, yb - p / 2 + F.sym * 0.35, 'h', { size: F.sym, bold: 1, anchor: 'start', role: 'lbl-h' });
    /* t annotation at the right end of the strip */
    var tq = yv(Ld, (d1 + d2) / 2, th.zero ? 0 : tS / 2), tx = 14 + 0.5 * F.sym, ty = 10 + 0.6 * F.sym;
    b += line('M' + r6(tq[0]) + ' ' + r6(tq[1]) + 'L' + r6(tq[0] + tx) + ' ' + r6(tq[1] - ty), k) + T(tq[0] + tx + 3, tq[1] - ty - 2, th.zero ? 't = 0' : 't', { size: F.sym, bold: 1, anchor: 'start', role: 'lbl-t' });
    /* propagation arrow above the back edge */
    var zf = 0.38 - 0.30 * Math.min(1, Math.max(0, (300 - Ld) / 140)), zl = Math.max(0.24 * Ld, 40), za = S(Ld * zf, 1, D), zb = S(Ld * zf + zl, 1, D), yz = za[1] - 12;   /* short line: arrow moves left so '+z' clears the t annotation (continuous in Ld) */
    var zw = 1.3 * F.name, tw = (th.zero ? 3.1 : 0.75) * F.sym, tlx = tq[0] + tx + 3, tly = tq[1] - ty - 2, zx = zb[0] + 8;
    var zClash = zx < tlx + tw + 4 && zx + zw > tlx - 4 && Math.abs((yz + F.name * 0.35) - tly) < 0.5 * (F.sym + F.name) + 3;     /* '+z' would touch the t annotation: put it left of the arrow instead */
    b += arrow1('M' + r6(za[0]) + ' ' + r6(yz) + 'H' + r6(zb[0]) + '', k).replace('stroke-width="', 'stroke-width="').replace('/>', ' />') + (zClash ? T(za[0] - 8, yz + F.name * 0.35, '+z', { size: F.name, bold: 1, anchor: 'end', role: 'lbl-z' }) : T(zx, yz + F.name * 0.35, '+z', { size: F.name, bold: 1, anchor: 'start', role: 'lbl-z' }));
    /* L dimension with port reference ticks below the ground plane */
    var yLd = yb + gh + 14 + 4, xa = xf0, xb = xf0 + Ld, brk = lm.mode === 'compressed', gB = 5 * kk, alpha = 0.22, xs1 = xf0 + Ld / 2 - gB - alpha * gh, xs2 = xf0 + Ld / 2 + gB - alpha * gh;
    b += line('M' + r6(xa) + ' ' + r6(yb + gh + 2) + 'V' + r6(yLd + 6) + 'M' + r6(xb) + ' ' + r6(yb + gh + 2) + 'V' + r6(yLd + 6), k);
    if (!brk) { b += arrow2('M' + r6(xa) + ' ' + r6(yLd) + 'H' + r6(xb), k); }
    else {      /* length-axis break (P52-C03): the dimension line is interrupted between two slashes at the same z as the cut-plane belts below */
      var hh = 6 * kk;
      b += '<path d="M' + r6(xa) + ' ' + r6(yLd) + 'H' + r6(xs1 - 2) + '" ' + dimAttr(k) + ' marker-start="url(#ga)"/><path d="M' + r6(xs2 + 2) + ' ' + r6(yLd) + 'H' + r6(xb) + '" ' + dimAttr(k) + ' marker-end="url(#ga)"/>' +
        [xs1, xs2].map(function (x) { return '<path d="M' + r6(x - alpha * hh) + ' ' + r6(yLd + hh) + 'L' + r6(x + alpha * hh) + ' ' + r6(yLd - hh) + '" stroke="' + INK + '" stroke-width="' + r6(1.6 * kk) + '" fill="none" stroke-linecap="round" data-role="break-axis"/>'; }).join('');
    }
    b += T((xa + xb) / 2, yLd + F.sym * 0.95 + 4, 'L', { size: F.sym, bold: 1, role: 'lbl-L' });
    b += T(xa - 7, yLd + F.sym * 0.35, 'P1', { size: F.sym, bold: 1, anchor: 'end', role: 'lbl-P1' }) + T(xb + 7, yLd + F.sym * 0.35, 'P2', { size: F.sym, bold: 1, anchor: 'start', role: 'lbl-P2' });
    if (brk) {      /* symbolic break (P52-C03): two slanted cut-plane belts (stroke only, nothing is erased) across the front face, the substrate top and over the signal strip */
      [-gB, gB].forEach(function (o) {
        var zf = function (yh) { return Ld / 2 + o + alpha * yh * p; }, pts = [S(zf(yBot), yBot, 0), S(zf(1), 1, 0), S(zf(1), 1, d1)];
        if (!th.zero) { pts.push(S(zf(1 + th.tauDraw), 1 + th.tauDraw, d1), S(zf(1 + th.tauDraw), 1 + th.tauDraw, d2), S(zf(1), 1, d2)); } else { pts.push(S(zf(1), 1, d2)); }
        pts.push(S(zf(1), 1, D));
        b += '<path d="M' + pts.map(function (q) { return r6(q[0]) + ' ' + r6(q[1]); }).join('L') + '" fill="none" stroke="' + INK + '" stroke-width="' + r6(1.4 * kk) + '" stroke-linejoin="round" stroke-linecap="round" data-role="break-glyph"/>';
      });
    }
    if (p >= 1.5 * F.name && !narrow) {
      var sub3 = 'Substrate · ' + epsText(M.er, M.kind), halfW = Ld / 2 - gB - 14 - alpha * p, lw = 0.56 * F.name * sub3.length, lcx = brk ? xf0 + halfW / 2 : xf0 + Ld / 2;     /* compressed: keep the label clear of the break belts */
      if (!brk || lw <= halfW - 8) { b += T(lcx, yb - p / 2 + F.name * 0.35, sub3, { size: F.name, fill: '#1f5547', role: 'lbl-substrate' }); }
    }
    var disc = ['Oblique projection: heights true, width foreshortened.', 'Dashed frames: port reference planes at z = 0 and z = L.'];
    if (thin3) { disc.push('Thin conductor shown schematically.'); }
    if (brk) { disc.push('Slanted lines mark the length break; the line is continuous.'); }
    if (th.zero) { disc.push('Zero-thickness strip drawn as a flat sheet.'); } else if (th.exaggerated) { disc.push('Conductor thickness exaggerated ×' + sig(th.k, 3) + ' for visibility.'); }
    if (lm.mode !== 'true') { disc.push(lengthNote(lm.mode)); }
    return { body: centred(b, Mt + dyT + p + gh + Mb, H), disclosures: disc, params: { thin: thin3, outline: out3, outlineCss: ow3 / k, planes: 2, yTop: yTop, yBot: yBot, p: p, Ltrue: Ltrue, Lmin: Lmin, Lmax: Lmax, Ldraw: Ld, mode: lm.mode, tauDraw: th.tauDraw, exaggerated: th.exaggerated, k: th.k, zero: th.zero, xf0: xf0, ex: ex, ey: ey } };
  }

  /* ------------------------------------------------------------------ public render */
  var VIEW = { '3d': draw3D, cross: drawCross, top: drawTop };
  var NAMES = { '3d': 'Three-dimensional view', cross: 'Cross-section', top: 'Top view' };
  function render(view, src, opts) {
    opts = opts || {};
    var kappa = isNum(opts.kappa) ? opts.kappa : kappaFromWidth(opts.cssWidth), H = viewBoxHeight(kappa), M = model(src), fn = VIEW[view] || VIEW['3d'];
    var r = fn(M, { kappa: kappa, H: H });
    var kindTxt = src.kind === 'result' ? 'calculated geometry' : src.kind === 'entered' ? 'input preview, not calculated or verified' : 'illustrative schematic with no calculated dimensions';
    var aria = NAMES[view] + ' of the microstrip line (' + kindTxt + '). ' + (VIEWDESC[view] || '') + ' ' + r.disclosures.join(' ');
    var disc = r.disclosures.slice();
    if (src.kind === 'neutral') { disc = ['Illustrative schematic; not to scale.'].concat(disc.filter(function (d) { return /display window|Oblique/.test(d); })); }
    var svg = '<svg viewBox="0 0 ' + K.VB_W + ' ' + H + '" role="img" aria-label="' + esc(aria) + '" data-view="' + view + '" data-kind="' + src.kind + '" data-kappa="' + r6(kappa) + '">' + defs() + r.body + '</svg>';
    return { svg: svg, disclosures: disc, params: r.params, kappa: kappa, viewBoxHeight: H, model: M, kind: src.kind };
  }
  var VIEWDESC = {
    '3d': 'Copper strip on a dielectric substrate above a ground plane, with width W, length L, substrate height h, thickness t and ports P1 and P2 at the strip ends; forward direction +z.',
    cross: 'Strip width W and thickness t on a dielectric substrate of height h with air above and a ground plane below.',
    top: 'Strip width W and length L between port P1 at z = 0 and port P2 at z = L; forward direction +z.'
  };

  return {
    K: K, NEUTRAL_MODEL: NEUTRAL_MODEL,
    kappaFromWidth: kappaFromWidth, viewBoxHeight: viewBoxHeight, fonts: fonts,
    previewGate: previewGate, selectSource: selectSource, model: model, fieldAvailability: fieldAvailability, drawable: drawable,
    thickness: thickness, lengthMap: lengthMap, lengthNote: lengthNote, render: render
  };
}));
